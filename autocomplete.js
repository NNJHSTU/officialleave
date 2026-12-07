// =============================================================
// 公假名單輸入框：打姓名時即時顯示名冊建議，可勾選多位加入
// 依賴 lookup.js 的 getLookupRecords、highlightName、pad2，
// 以及 script.js 的 getStudents、readableClass、escapeHtml、fields
// =============================================================

(function () {
  const textarea = fields.studentInput;
  const wrap = document.querySelector("#useRosterMode");
  if (!textarea || !wrap) return;

  const MAX_SUGGESTIONS = 30;
  const SEPARATOR = /[\s,，、;；]/;

  const box = document.createElement("div");
  box.className = "name-suggest";
  box.hidden = true;
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", "姓名建議");
  wrap.style.position = "relative";
  wrap.appendChild(box);

  let state = null; // { tokenStart, tokenEnd, items, checked:Set, active }

  // 找出游標所在的「詞」
  function getCurrentToken() {
    const value = textarea.value;
    const caret = textarea.selectionStart;
    if (caret !== textarea.selectionEnd) return null;
    let start = caret;
    while (start > 0 && !SEPARATOR.test(value[start - 1])) start--;
    let end = caret;
    while (end < value.length && !SEPARATOR.test(value[end])) end++;
    const token = value.slice(start, end);
    // 只對含中文字的詞給建議（數字座號、班級速記不處理）
    if (!/[㐀-鿿]/.test(token) || /[\d:：#~～]/.test(token)) return null;
    return { token, start, end };
  }

  // 用游標位置的鏡像元素算出浮動清單要放的座標
  function getCaretPosition() {
    const mirror = document.createElement("div");
    const style = getComputedStyle(textarea);
    [
      "boxSizing", "width", "fontFamily", "fontSize", "fontWeight", "lineHeight",
      "letterSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
      "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    ].forEach((p) => (mirror.style[p] = style[p]));
    mirror.style.position = "absolute";
    mirror.style.visibility = "hidden";
    mirror.style.whiteSpace = "pre-wrap";
    mirror.style.overflowWrap = "break-word";
    mirror.textContent = textarea.value.slice(0, textarea.selectionStart);
    const marker = document.createElement("span");
    marker.textContent = "​";
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const top = marker.offsetTop + parseFloat(style.lineHeight || "20");
    const left = marker.offsetLeft;
    document.body.removeChild(mirror);
    return {
      top: textarea.offsetTop + top - textarea.scrollTop + 4,
      left: Math.min(textarea.offsetLeft + left, textarea.offsetLeft + textarea.clientWidth - 300),
    };
  }

  function close() {
    state = null;
    box.hidden = true;
    box.innerHTML = "";
  }

  function open() {
    if (getActiveInputMode() !== "roster") return close();
    const current = getCurrentToken();
    if (!current) return close();

    const term = current.token;
    const all = getLookupRecords()
      .filter((r) => r.name.includes(term))
      .sort((a, b) => {
        const sa = a.name.startsWith(term) ? 0 : 1;
        const sb = b.name.startsWith(term) ? 0 : 1;
        return sa - sb || a.sortCode - b.sortCode;
      });

    if (!all.length) return close();

    const inList = new Set(getStudents().students.map((s) => s.displayCode));
    const items = all.slice(0, MAX_SUGGESTIONS).map((r) => ({ ...r, already: inList.has(r.key) }));

    const sameTerm = state && state.term === term;
    const keepChecked = sameTerm ? state.checked : new Set();
    state = {
      term,
      navigated: sameTerm ? state.navigated : false,
      tokenStart: current.start,
      tokenEnd: current.end,
      items,
      total: all.length,
      checked: keepChecked,
      active: Math.max(0, items.findIndex((i) => !i.already)),
    };
    render();
  }

  function render() {
    if (!state) return;
    const { items, checked, active, total, term } = state;
    const rows = items
      .map(
        (r, idx) => `
        <div class="name-suggest-item ${idx === active ? "active" : ""} ${r.already ? "already" : ""}"
             role="option" data-index="${idx}" aria-selected="${checked.has(r.key)}">
          <input type="checkbox" tabindex="-1" ${checked.has(r.key) ? "checked" : ""} ${r.already ? "disabled" : ""}>
          <span class="ns-class">${escapeHtml(readableClass(r.classCode))}</span>
          <span class="ns-seat">${pad2(r.seatNumber)}號</span>
          <span class="ns-name">${highlightName(r.name, [term])}</span>
          <span class="ns-tag">${r.already ? "已在名單" : escapeHtml(r.division || "")}</span>
        </div>`
      )
      .join("");
    const more = total > items.length ? `<div class="name-suggest-more">共 ${total} 人符合，再多打一個字可縮小範圍</div>` : "";
    box.innerHTML = `
      ${rows}${more}
      <div class="name-suggest-foot">
        <span>點選勾選．↑↓ 後按空白鍵勾選．Enter 加入．Esc 關閉</span>
        <button type="button" class="quick-btn" data-ns-confirm>${checked.size ? `加入勾選的 ${checked.size} 人` : "加入反白的這位"}</button>
      </div>
    `;
    const pos = getCaretPosition();
    box.style.top = `${pos.top}px`;
    box.style.left = `${Math.max(0, pos.left)}px`;
    box.hidden = false;
    const activeEl = box.querySelector(".name-suggest-item.active");
    if (activeEl) activeEl.scrollIntoView({ block: "nearest" });
  }

  function toggle(idx) {
    const item = state && state.items[idx];
    if (!item || item.already) return;
    if (state.checked.has(item.key)) state.checked.delete(item.key);
    else state.checked.add(item.key);
    state.active = idx;
    render();
  }

  // 用「座號 姓名」取代目前打的字，例如「曾」→「40101 曾小明」
  function commit() {
    if (!state) return;
    let chosen = state.items.filter((i) => state.checked.has(i.key));
    if (!chosen.length) {
      const activeItem = state.items[state.active];
      if (!activeItem || activeItem.already) return close();
      chosen = [activeItem];
    }
    const insert = chosen.map((r) => `${r.compact} ${r.name}`).join(" ");
    const value = textarea.value;
    const after = value.slice(state.tokenEnd);
    const glue = after.startsWith(" ") || after.startsWith("\n") ? "" : " ";
    textarea.value = value.slice(0, state.tokenStart) + insert + glue + after;
    const caret = state.tokenStart + insert.length + 1;
    close();
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
    textarea.dispatchEvent(new Event("input")); // 觸發原本的即時預覽更新
  }

  // 中文輸入法選字期間不要跳出清單，選完字再查
  let composing = false;
  textarea.addEventListener("compositionstart", () => (composing = true));
  textarea.addEventListener("compositionend", () => {
    composing = false;
    open();
  });
  textarea.addEventListener("input", (e) => {
    if (composing || e.isComposing) return;
    open();
  });
  textarea.addEventListener("click", open);
  textarea.addEventListener("blur", () => setTimeout(() => {
    if (!box.contains(document.activeElement)) close();
  }, 150));

  textarea.addEventListener("keydown", (e) => {
    if (!state || composing || e.isComposing) return;
    const n = state.items.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.active = (state.active + 1) % n;
      state.navigated = true;
      render();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.active = (state.active - 1 + n) % n;
      state.navigated = true;
      render();
    } else if (e.key === " " && !e.shiftKey && state.navigated) {
      // 只有用方向鍵選過才把空白鍵當「勾選」，否則照常輸入空白分隔
      e.preventDefault();
      toggle(state.active);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });

  // 用 mousedown 避免點擊時輸入框先失去焦點
  box.addEventListener("mousedown", (e) => {
    e.preventDefault();
    if (e.target.closest("[data-ns-confirm]")) return commit();
    const row = e.target.closest(".name-suggest-item");
    if (row) toggle(Number(row.dataset.index));
  });
})();
