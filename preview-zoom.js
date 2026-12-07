// =============================================================
// 右側預覽縮放：－／＋ 調整，點中間百分比回到「符合寬度」
// 也支援在預覽區按住 Ctrl 滾動滑鼠滾輪縮放
// =============================================================

(function () {
  const scroller = document.querySelector("#previewScroll");
  const stage = document.querySelector("#previewStage");
  const label = document.querySelector("#zoomFitBtn");
  if (!scroller || !stage || !label) return;

  const PAPER_WIDTH = 794; // A4 寬 210mm ≈ 794px
  const MIN = 0.3;
  const MAX = 2;
  const STEP = 0.1;
  const storageKey = "nanning-preview-zoom-v1";

  // mode: "fit"（隨視窗自動符合寬度）或固定倍率數字
  let mode = localStorage.getItem(storageKey) || "fit";
  let current = 1;

  function fitZoom() {
    const style = getComputedStyle(scroller);
    const available = scroller.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return Math.min(MAX, Math.max(MIN, available / PAPER_WIDTH));
  }

  function apply() {
    const fixed = Number(mode);
    current = mode === "fit" || !fixed ? fitZoom() : Math.min(MAX, Math.max(MIN, fixed));
    stage.style.zoom = String(current);
    label.textContent = `${Math.round(current * 100)}%`;
    label.classList.toggle("is-fit", mode === "fit");
    label.title = mode === "fit" ? "目前為符合寬度" : "點一下回到符合寬度";
  }

  function setMode(next) {
    mode = next;
    localStorage.setItem(storageKey, String(mode));
    apply();
  }

  function stepZoom(direction) {
    const next = Math.round((current + direction * STEP) * 20) / 20; // 以 5% 為單位
    setMode(String(Math.min(MAX, Math.max(MIN, next))));
  }

  document.querySelector("#zoomInBtn").addEventListener("click", () => stepZoom(1));
  document.querySelector("#zoomOutBtn").addEventListener("click", () => stepZoom(-1));
  label.addEventListener("click", () => setMode("fit"));

  scroller.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false }
  );

  new ResizeObserver(() => {
    if (mode === "fit") apply();
  }).observe(scroller);

  apply();
})();
