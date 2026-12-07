// =============================================================
// 學生查詢．名條 ＋ 名冊部別（國中部／高中部）確認
// 依賴 script.js 的：getLoadedRoster、normalizeClassCodeText、
// readableClass、escapeHtml、customRosterStorageKey、update、
// switchTabMode、fields
// =============================================================

const divisionMapStorageKey = "nanning-division-map-v1";
const DIVISIONS = ["國中部", "高中部"];
const MAX_RESULTS_PER_QUERY = 60;

// ---------- 共用小工具 ----------

function pad2(n) {
  return String(n).padStart(2, "0");
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

// 班級分組依據：三碼數字班級用「第一碼」（如 1 字頭、7 字頭），其他寫法以班級本身為一組
function getClassGroupKey(classCode) {
  const code = String(classCode || "").trim();
  return /^\d{3}$/.test(code) ? code[0] : code;
}

function loadDivisionMap() {
  try {
    return JSON.parse(localStorage.getItem(divisionMapStorageKey) || "{}") || {};
  } catch (e) {
    return {};
  }
}

// ---------- 名冊部別確認視窗 ----------

let divisionDialogState = null;

function openDivisionDialog({ rows, hasDivisionColumn, isNewUpload }) {
  const dialog = document.querySelector("#divisionDialog");
  if (!dialog) return;

  const savedMap = loadDivisionMap();
  const groupMap = new Map();

  rows.forEach((row) => {
    const key = getClassGroupKey(row.classCode);
    if (!groupMap.has(key)) {
      groupMap.set(key, { key, classes: new Set(), count: 0, divisions: new Set(), hasBlank: false });
    }
    const g = groupMap.get(key);
    g.classes.add(row.classCode);
    g.count++;
    if (row.division) g.divisions.add(row.division);
    else g.hasBlank = true;
  });

  const groups = [...groupMap.values()]
    .sort((a, b) => a.key.localeCompare(b.key, "zh-Hant", { numeric: true }))
    .map((g) => {
      let value = "";
      if (g.divisions.size === 1 && !g.hasBlank) value = [...g.divisions][0];
      else if (g.divisions.size > 1) value = "mixed";
      else if (savedMap[g.key]) value = savedMap[g.key];
      const classList = [...g.classes].sort((a, b) => a.localeCompare(b, "zh-Hant", { numeric: true }));
      return { ...g, classList, value, initialValue: value };
    });

  divisionDialogState = { rows, groups, isNewUpload };

  const summary = document.querySelector("#divisionDialogSummary");
  summary.innerHTML = `${isNewUpload ? "已讀取" : "目前名冊共"} <strong>${rows.length}</strong> 位學生、<strong>${groupMap.size}</strong> 組班級。${
    hasDivisionColumn
      ? "已依 Excel 的「部別」欄位預先選好，請再確認一次。"
      : "Excel 沒有「部別」欄位，請為每組班級選擇國中部或高中部（系統會記住您的選擇）。"
  }`;

  // 檢查重複的班級座號（同一座號兩位學生時，後面那位會蓋掉前面那位）
  const seatOwners = new Map();
  rows.forEach((row) => {
    const key = `${normalizeClassCodeText(row.classCode)}-${pad2(Number(row.seatNumber) || 0)}`;
    if (!seatOwners.has(key)) seatOwners.set(key, []);
    seatOwners.get(key).push(row.name);
  });
  const duplicates = [...seatOwners.entries()].filter(([, names]) => names.length > 1);
  if (duplicates.length) {
    const sample = duplicates
      .slice(0, 5)
      .map(([key, names]) => `${key}（${names.join("、")}）`)
      .join("、");
    summary.innerHTML += `<span class="dialog-warn">⚠ 發現 ${duplicates.length} 個重複座號：${escapeHtml(sample)}${
      duplicates.length > 5 ? " 等" : ""
    }。輸入這些座號時只會對應到最後一位，建議先修正 Excel。</span>`;
  }

  const exportCheck = document.querySelector("#divisionExportCheck");
  exportCheck.checked = !hasDivisionColumn;

  renderDivisionGroups();
  dialog.showModal();
}

function renderDivisionGroups() {
  const container = document.querySelector("#divisionGroups");
  const confirmBtn = document.querySelector("#divisionConfirmBtn");
  if (!container || !divisionDialogState) return;

  container.innerHTML = divisionDialogState.groups
    .map((g, idx) => {
      const isDigitGroup = /^\d$/.test(g.key);
      const title = isDigitGroup ? `${g.key} 字頭班級` : readableClass(g.key);
      const preview =
        g.classList.length > 8
          ? `${g.classList.slice(0, 4).join("、")} … ${g.classList.slice(-2).join("、")}`
          : g.classList.join("、");
      const options = DIVISIONS.map(
        (d) =>
          `<button type="button" class="division-option ${g.value === d ? "active" : ""}" data-group-index="${idx}" data-division="${d}" aria-pressed="${g.value === d}">${d}</button>`
      ).join("");
      const mixedOption =
        g.initialValue === "mixed"
          ? `<button type="button" class="division-option ${g.value === "mixed" ? "active" : ""}" data-group-index="${idx}" data-division="mixed" aria-pressed="${g.value === "mixed"}">依 Excel（混合）</button>`
          : "";
      return `
        <div class="division-row ${g.value ? "" : "unset"}">
          <div class="division-row-info">
            <strong>${escapeHtml(title)}</strong>
            <span>${escapeHtml(preview)}（${g.classList.length} 班，${g.count} 人）</span>
          </div>
          <div class="division-options">${options}${mixedOption}</div>
        </div>
      `;
    })
    .join("");

  const unsetCount = divisionDialogState.groups.filter((g) => !g.value).length;
  confirmBtn.disabled = unsetCount > 0;
  confirmBtn.textContent = unsetCount > 0 ? `尚有 ${unsetCount} 組未選擇` : "確認並儲存名冊";
}

function confirmDivisionDialog() {
  if (!divisionDialogState) return;
  const { rows, groups, isNewUpload } = divisionDialogState;
  const valueByKey = new Map(groups.map((g) => [g.key, g.value]));

  const finalRows = rows.map((row) => {
    const value = valueByKey.get(getClassGroupKey(row.classCode));
    return { ...row, division: value === "mixed" ? row.division || "" : value };
  });

  const map = loadDivisionMap();
  groups.forEach((g) => {
    if (DIVISIONS.includes(g.value)) map[g.key] = g.value;
  });
  localStorage.setItem(divisionMapStorageKey, JSON.stringify(map));
  localStorage.setItem(customRosterStorageKey, JSON.stringify(finalRows));

  const shouldExport = document.querySelector("#divisionExportCheck").checked;
  document.querySelector("#divisionDialog").close();
  divisionDialogState = null;

  update();
  refreshLookup();
  if (shouldExport) exportRosterWithDivision(finalRows);
  showToast(`${isNewUpload ? "名冊匯入成功" : "部別已更新"}：共 ${finalRows.length} 位學生`);
}

function cancelDivisionDialog() {
  const wasNewUpload = divisionDialogState && divisionDialogState.isNewUpload;
  document.querySelector("#divisionDialog").close();
  divisionDialogState = null;
  if (wasNewUpload) showToast("已取消匯入，名冊未變更");
}

function exportRosterWithDivision(rows) {
  const data = (rows || getLoadedRoster().data).map((r) => ({
    學號: r.studentId || "",
    班級: r.classCode || "",
    座號: pad2(Number(r.seatNumber) || 0),
    姓名: r.name || "",
    部別: r.division || "",
  }));
  if (!data.length) {
    showToast("目前沒有名冊資料可以下載");
    return;
  }
  const sheet = XLSX.utils.json_to_sheet(data, { header: ["學號", "班級", "座號", "姓名", "部別"] });
  sheet["!cols"] = [{ wch: 10 }, { wch: 8 }, { wch: 6 }, { wch: 10 }, { wch: 8 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "學生名冊");
  XLSX.writeFile(book, "學生名冊_含部別.xlsx");
}

// ---------- 查詢 ----------

function getLookupRecords() {
  return getLoadedRoster()
    .data.map((s) => {
      const classCode = normalizeClassCodeText(s.classCode);
      const seatNumber = Number(s.seatNumber) || 0;
      const name = String(s.name || "").replace(/\s+/g, "");
      return {
        studentId: String(s.studentId || "").trim(),
        classCode,
        seatNumber,
        name,
        division: s.division || "",
        key: `${classCode}-${pad2(seatNumber)}`,
        compact: `${classCode}${pad2(seatNumber)}`,
        sortCode: Number(`${classCode}${pad2(seatNumber)}`) || 0,
      };
    })
    .filter((r) => r.name && r.classCode);
}

function parseLookupQuery(text) {
  const criteria = { division: "", classCode: "", seatNumber: 0, studentId: "", nameTerms: [] };

  const handleToken = (raw) => {
    const token = raw.replace(/[()（）]/g, "");
    if (!token) return;

    const divisionMatch = token.match(/^(國中|高中)部?(.*)$/);
    if (divisionMatch) {
      criteria.division = `${divisionMatch[1]}部`;
      if (divisionMatch[2]) handleToken(divisionMatch[2]);
      return;
    }
    let m;
    if ((m = token.match(/^(\d{3})班?$/))) {
      criteria.classCode = m[1];
    } else if ((m = token.match(/^(\d{3})(?:班|[-－])?(\d{1,2})號?$/))) {
      criteria.classCode = m[1];
      criteria.seatNumber = Number(m[2]);
    } else if ((m = token.match(/^\d{6,}$/))) {
      criteria.studentId = token;
    } else if ((m = token.match(/^(\d{1,2})號?$/))) {
      criteria.seatNumber = Number(m[1]);
    } else {
      criteria.nameTerms.push(token);
    }
  };

  text.split(/\s+/).forEach(handleToken);

  const hasAny =
    criteria.division || criteria.classCode || criteria.seatNumber || criteria.studentId || criteria.nameTerms.length;
  return hasAny ? criteria : null;
}

function searchRecords(records, c) {
  const matches = records.filter((r) => {
    if (c.division && r.division !== c.division) return false;
    if (c.classCode && r.classCode !== c.classCode) return false;
    if (c.seatNumber && r.seatNumber !== c.seatNumber) return false;
    if (c.studentId && r.studentId !== c.studentId) return false;
    return c.nameTerms.every((t) => r.name.includes(t));
  });

  // 姓名開頭符合（同姓）的排前面，其餘依班級座號排序
  const firstTerm = c.nameTerms[0];
  return matches.sort((a, b) => {
    if (firstTerm) {
      const sa = a.name.startsWith(firstTerm) ? 0 : 1;
      const sb = b.name.startsWith(firstTerm) ? 0 : 1;
      if (sa !== sb) return sa - sb;
    }
    return a.sortCode - b.sortCode;
  });
}

function highlightName(name, terms) {
  if (!terms.length) return escapeHtml(name);
  const marks = new Array(name.length).fill(false);
  terms.forEach((t) => {
    let idx = name.indexOf(t);
    while (idx !== -1) {
      for (let i = idx; i < idx + t.length; i++) marks[i] = true;
      idx = name.indexOf(t, idx + 1);
    }
  });
  let html = "";
  let open = false;
  [...name].forEach((ch, i) => {
    if (marks[i] && !open) {
      html += "<mark>";
      open = true;
    } else if (!marks[i] && open) {
      html += "</mark>";
      open = false;
    }
    html += escapeHtml(ch);
  });
  return open ? `${html}</mark>` : html;
}

// ---------- 名條狀態 ----------
// 名條 = 手動勾選的學生 ＋ 只找到一人的查詢（自動列入，可手動排除）

const manualPicks = new Map(); // key -> record
const excludedAuto = new Set(); // key
let lastAutoPicks = new Map(); // key -> record（依目前查詢計算）
let lastResultRecords = new Map(); // key -> record（目前畫面上的結果）

function getNamelist() {
  const merged = new Map(manualPicks);
  lastAutoPicks.forEach((rec, key) => {
    if (!excludedAuto.has(key)) merged.set(key, rec);
  });
  return [...merged.values()].sort((a, b) => a.sortCode - b.sortCode);
}

function isPicked(key) {
  return manualPicks.has(key) || (lastAutoPicks.has(key) && !excludedAuto.has(key));
}

function togglePick(key) {
  const rec = lastResultRecords.get(key) || manualPicks.get(key) || lastAutoPicks.get(key);
  if (!rec) return;
  if (isPicked(key)) {
    manualPicks.delete(key);
    if (lastAutoPicks.has(key)) excludedAuto.add(key);
  } else {
    manualPicks.set(key, rec);
    excludedAuto.delete(key);
  }
}

// ---------- 畫面 ----------

function renderLookupResults() {
  const input = document.querySelector("#lookupInput");
  const container = document.querySelector("#lookupResults");
  if (!input || !container) return;

  const records = getLookupRecords();
  const queries = input.value
    .split(/[\n,，、;；]+/)
    .map((q) => q.trim())
    .filter(Boolean);

  lastAutoPicks = new Map();
  lastResultRecords = new Map();

  if (!records.length) {
    container.innerHTML = '<div class="empty-state">尚未載入名冊，請先到「公假單編輯」上傳名冊 Excel。</div>';
    renderNamelist();
    return;
  }
  if (!queries.length) {
    container.innerHTML = '<div class="empty-state">輸入條件後會立即顯示結果</div>';
    renderNamelist();
    return;
  }

  // 先算完所有查詢（自動列入的名單要先確定），再畫出勾選狀態
  const computed = queries.map((q) => {
    const criteria = parseLookupQuery(q);
    if (!criteria) return null;
    const all = searchRecords(records, criteria);
    const shown = all.slice(0, MAX_RESULTS_PER_QUERY);
    shown.forEach((r) => lastResultRecords.set(r.key, r));
    if (all.length === 1) lastAutoPicks.set(all[0].key, all[0]);
    return { q, criteria, all, shown };
  });

  container.innerHTML = computed
    .map((item, qIdx) => {
      if (!item) return "";
      const { q, criteria, all, shown } = item;

      const statusText =
        all.length === 0
          ? "查無符合學生"
          : all.length === 1
          ? `找到 1 人${isPicked(all[0].key) ? "（已列入名條）" : ""}`
          : `找到 ${all.length} 人，請勾選`;
      const rows = shown
        .map((r) => {
          const checked = isPicked(r.key);
          return `
            <label class="lookup-row ${checked ? "picked" : ""}">
              <input type="checkbox" data-pick-key="${escapeHtml(r.key)}" ${checked ? "checked" : ""}>
              <span class="lookup-class">${escapeHtml(readableClass(r.classCode))}</span>
              <span class="lookup-seat">${pad2(r.seatNumber)} 號</span>
              <span class="lookup-name">${highlightName(r.name, criteria.nameTerms)}</span>
              <span class="lookup-division ${r.division ? "" : "none"}">${escapeHtml(r.division || "未設部別")}</span>
            </label>
          `;
        })
        .join("");
      const more =
        all.length > shown.length
          ? `<div class="lookup-more">僅顯示前 ${MAX_RESULTS_PER_QUERY} 筆，請加上更多條件縮小範圍</div>`
          : "";
      const groupTools =
        all.length > 1
          ? `<span class="lookup-group-tools">
              <button type="button" class="quick-btn" data-group-pick="${qIdx}" data-mode="all">全選</button>
              <button type="button" class="quick-btn clear-preset" data-group-pick="${qIdx}" data-mode="none">全不選</button>
            </span>`
          : "";

      return `
        <div class="lookup-group ${all.length === 0 ? "empty" : ""}" data-query-index="${qIdx}">
          <div class="lookup-group-head">
            <span class="lookup-query">「${escapeHtml(q)}」</span>
            <span class="lookup-status">${statusText}</span>
            ${groupTools}
          </div>
          ${rows}${more}
        </div>
      `;
    })
    .join("");

  renderNamelist();
}

function renderNamelist() {
  const body = document.querySelector("#namelistBody");
  const count = document.querySelector("#namelistCount");
  if (!body || !count) return;

  const list = getNamelist();
  count.textContent = `${list.length} 人`;
  document.querySelectorAll(".namelist-actions button").forEach((btn) => {
    btn.disabled = list.length === 0;
  });

  if (!list.length) {
    body.innerHTML = '<div class="empty-state">尚無學生</div>';
    return;
  }

  body.innerHTML = `
    <table class="student-table namelist-table">
      <thead><tr><th class="class-name">班級</th><th class="seat">座號</th><th>姓名</th><th class="namelist-remove-col"></th></tr></thead>
      <tbody>
        ${list
          .map(
            (r) => `
          <tr>
            <td class="class-name">${escapeHtml(readableClass(r.classCode))}</td>
            <td class="seat">${pad2(r.seatNumber)}</td>
            <td>${escapeHtml(r.name)}</td>
            <td class="namelist-remove-col"><button type="button" class="namelist-remove" data-remove-key="${escapeHtml(r.key)}" title="從名條移除" aria-label="從名條移除 ${escapeHtml(r.name)}">✕</button></td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>
  `;
}

function refreshLookup() {
  const info = document.querySelector("#lookupRosterInfo");
  const banner = document.querySelector("#lookupDivisionBanner");
  const loaded = getLoadedRoster();
  const total = loaded.data.length;
  const withDivision = loaded.data.filter((r) => r.division).length;

  if (info) {
    const junior = loaded.data.filter((r) => r.division === "國中部").length;
    const senior = loaded.data.filter((r) => r.division === "高中部").length;
    info.textContent = withDivision ? `（名冊：國中部 ${junior} 人．高中部 ${senior} 人）` : "";
  }
  if (banner) banner.hidden = !(total > 0 && withDivision === 0);

  renderLookupResults();
}

// 查詢區塊收合／展開（記住上次狀態）
const lookupOpenStorageKey = "nanning-lookup-open-v1";

function setLookupOpen(open, { focus = false } = {}) {
  const body = document.querySelector("#lookupBody");
  const btn = document.querySelector("#toggleLookupBtn");
  body.hidden = !open;
  btn.textContent = open ? "收合" : "展開";
  btn.setAttribute("aria-expanded", String(open));
  localStorage.setItem(lookupOpenStorageKey, String(open));
  if (open) {
    refreshLookup();
    if (focus) document.querySelector("#lookupInput").focus();
  }
}

// ---------- 名條動作 ----------

function addNamelistToPermit() {
  const list = getNamelist();
  if (!list.length) return;
  const codes = list.map((r) => r.compact).join(" ");
  const current = fields.studentInput.value.trim();
  fields.studentInput.value = current ? `${current}\n${codes}` : codes;
  switchTabMode("roster");
  update();
  document.querySelector(".list-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  showToast(`已加入 ${list.length} 人到公假名單（重複的學生會自動略過）`);
}

async function copyNamelist() {
  const list = getNamelist();
  if (!list.length) return;
  // Tab 分隔，可直接貼到 Excel 或 Word 表格
  const text = ["班級\t座號\t姓名", ...list.map((r) => `${readableClass(r.classCode)}\t${pad2(r.seatNumber)}\t${r.name}`)].join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showToast(`已複製 ${list.length} 人的名條，可直接貼到 Excel 或 Word`);
  } catch (e) {
    window.prompt("瀏覽器不允許自動複製，請手動複製以下內容：", text);
  }
}

function printNamelist() {
  const list = getNamelist();
  if (!list.length) return;
  const school = (fields.schoolName.value || "").trim() || "南寧高級中學";
  const today = new Date();
  const dateText = `${today.getFullYear() - 1911} 年 ${today.getMonth() + 1} 月 ${today.getDate()} 日`;

  const tableHtml = (rows, startNo) => `
    <table class="student-table namelist-print-table">
      <thead><tr><th class="no">序</th><th class="class-name">班級</th><th class="seat">座號</th><th>姓名</th></tr></thead>
      <tbody>${rows
        .map(
          (r, i) =>
            `<tr><td class="no">${startNo + i}</td><td class="class-name">${escapeHtml(readableClass(r.classCode))}</td><td class="seat">${pad2(r.seatNumber)}</td><td>${escapeHtml(r.name)}</td></tr>`
        )
        .join("")}</tbody>
    </table>`;

  // 人數多時改成左右兩欄，節省紙張
  const half = list.length > 30 ? Math.ceil(list.length / 2) : list.length;
  const columns =
    half < list.length
      ? `<div class="namelist-print-cols">${tableHtml(list.slice(0, half), 1)}${tableHtml(list.slice(half), half + 1)}</div>`
      : tableHtml(list, 1);

  document.querySelector("#namelistPrint").innerHTML = `
    <h2>${escapeHtml(school)}　學生名條</h2>
    <p class="namelist-print-meta">共 ${list.length} 人　｜　列印日期：${dateText}</p>
    ${columns}
  `;
  document.body.classList.add("print-namelist");
  window.print();
}

window.addEventListener("afterprint", () => {
  document.body.classList.remove("print-namelist");
});

// ---------- 事件綁定 ----------

document.querySelector("#toggleLookupBtn").addEventListener("click", () => {
  setLookupOpen(document.querySelector("#lookupBody").hidden, { focus: true });
});
setLookupOpen(localStorage.getItem(lookupOpenStorageKey) === "true");

document.querySelector("#lookupInput").addEventListener("input", renderLookupResults);

document.querySelector("#lookupResults").addEventListener("change", (e) => {
  const key = e.target.getAttribute("data-pick-key");
  if (!key) return;
  togglePick(key);
  renderLookupResults();
});

document.querySelector("#lookupResults").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-group-pick]");
  if (!btn) return;
  const group = btn.closest(".lookup-group");
  const selectAll = btn.dataset.mode === "all";
  group.querySelectorAll("input[data-pick-key]").forEach((box) => {
    const key = box.getAttribute("data-pick-key");
    if (isPicked(key) !== selectAll) togglePick(key);
  });
  renderLookupResults();
});

document.querySelector("#namelistBody").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-remove-key]");
  if (!btn) return;
  const key = btn.getAttribute("data-remove-key");
  manualPicks.delete(key);
  if (lastAutoPicks.has(key)) excludedAuto.add(key);
  renderLookupResults();
});

document.querySelector("#namelistAddBtn").addEventListener("click", addNamelistToPermit);
document.querySelector("#namelistCopyBtn").addEventListener("click", copyNamelist);
document.querySelector("#namelistPrintBtn").addEventListener("click", printNamelist);
document.querySelector("#namelistClearBtn").addEventListener("click", () => {
  manualPicks.clear();
  lastAutoPicks.forEach((_, key) => excludedAuto.add(key));
  renderLookupResults();
});

document.querySelector("#divisionGroups").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-group-index]");
  if (!btn || !divisionDialogState) return;
  const group = divisionDialogState.groups[Number(btn.dataset.groupIndex)];
  if (group) group.value = btn.dataset.division;
  renderDivisionGroups();
});
document.querySelector("#divisionConfirmBtn").addEventListener("click", confirmDivisionDialog);
document.querySelector("#divisionCancelBtn").addEventListener("click", cancelDivisionDialog);
document.querySelector("#divisionDialog").addEventListener("cancel", (e) => {
  e.preventDefault();
  cancelDivisionDialog();
});

function openDivisionSetupForCurrentRoster() {
  const loaded = getLoadedRoster();
  if (!loaded.data.length) {
    showToast("尚未載入名冊");
    return;
  }
  openDivisionDialog({
    rows: loaded.data.map((r) => ({ ...r })),
    hasDivisionColumn: loaded.data.some((r) => r.division),
    isNewUpload: false,
  });
}

document.querySelector("#divisionSetupBtn").addEventListener("click", openDivisionSetupForCurrentRoster);
document.querySelector("#lookupDivisionSetupBtn").addEventListener("click", openDivisionSetupForCurrentRoster);
document.querySelector("#exportRosterBtn").addEventListener("click", () => exportRosterWithDivision());
