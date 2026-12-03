/*
 * The frame around a mascot episode on the website: back to the library, play / watch, full screen, and a canvas
 * that always fits the window (a phone held sideways used to scroll). Nothing here draws on the canvas, and
 * `?record=1` (record.cjs) gets none of it, so recordings are unchanged.
 */
(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  if (params.get("record") === "1") return;
  const canvas = document.getElementById("screen");
  if (!canvas) return;

  const style = document.createElement("style");
  style.textContent = `
    body { display: flex !important; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; min-height: 100dvh; gap: 6px; }
    canvas#screen { width: min(960px, 100vw, calc((100vh - 46px) * var(--ar, 1.3333))) !important; width: min(960px, 100vw, calc((100dvh - 46px) * var(--ar, 1.3333))) !important; height: auto !important; }
    :fullscreen canvas#screen { width: min(100vw, calc(100dvh * var(--ar, 1.3333))) !important; }
    .ep-bar { display: flex; gap: 6px; align-items: center; width: min(960px, 100vw); box-sizing: border-box; padding: 0 8px; font: 600 13px/1 "BeVN", system-ui, sans-serif; }
    .ep-bar a, .ep-bar button { color: #e7e9f2; background: #1f2333; border: 1px solid #343a52; border-radius: 999px; padding: 7px 12px; text-decoration: none; cursor: pointer; font: inherit; }
    .ep-bar a:hover, .ep-bar button:hover { background: #2b3043; }
    .ep-bar .grow { flex: 1; }
    .ep-bar .hint { color: #8a91a8; font-weight: 400; font-size: 12px; }
    :fullscreen .ep-bar { display: none; }
    @media (orientation: portrait) and (max-width: 600px) { .ep-bar .rotate { display: inline; } }
    .ep-bar .rotate { display: none; }
  `;
  document.head.append(style);

  const setAspect = () => { if (canvas.width && canvas.height) document.documentElement.style.setProperty("--ar", String(canvas.width / canvas.height)); };
  setAspect();
  window.addEventListener("load", setAspect);

  const bar = document.createElement("nav");
  bar.className = "ep-bar";
  bar.setAttribute("aria-label", "episode");
  const add = (el) => { bar.append(el); return el; };

  // the library: on the website the episodes live at <site>/labs/mascot-motion/
  const at = location.pathname.indexOf("/labs/mascot-motion/");
  if (at >= 0) {
    const back = add(document.createElement("a"));
    back.href = location.pathname.slice(0, at + 1);
    back.textContent = "← Thư viện";
  }
  const interactive = params.get("interactive") === "1";
  const other = new URLSearchParams(params);
  if (interactive) other.delete("interactive"); else other.set("interactive", "1");
  const mode = add(document.createElement("a"));
  mode.href = `${location.pathname}${other.toString() ? `?${other}` : ""}`;
  mode.textContent = interactive ? "▶ Xem tự chạy" : "✋ Tự chơi";

  const spacer = add(document.createElement("span"));
  spacer.className = "grow";
  const rotate = add(document.createElement("span"));
  rotate.className = "hint rotate";
  rotate.textContent = "Xoay ngang máy để xem to hơn";

  const root = document.documentElement;
  if (root.requestFullscreen || root.webkitRequestFullscreen) {
    const fs = add(document.createElement("button"));
    fs.type = "button";
    fs.textContent = "⛶ Toàn màn hình";
    fs.title = "Toàn màn hình (Esc để thoát)";
    fs.addEventListener("click", async () => {
      try {
        await (root.requestFullscreen ? root.requestFullscreen() : root.webkitRequestFullscreen());
        if (screen.orientation && screen.orientation.lock) await screen.orientation.lock("landscape").catch(() => {});
      } catch (e) { /* the browser said no */ }
    });
  }
  canvas.before(bar);
})();
