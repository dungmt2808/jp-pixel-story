/**
 * <jp-lesson>: a jp-pixel-story lesson on any page (a blog, an LMS course page), played by the site's own player in a
 * frame. One script, no build:
 *
 *   <script src="https://<site>/jp-pixel-story/embed/jp-lesson.js"></script>
 *   <jp-lesson src="bai-cua-toi.lesson.zip"></jp-lesson>        a lesson package (📦 Xuất gói / lesson_package)
 *   <jp-lesson story="yo-hisashiburi" aspect="9:16"></jp-lesson> a lesson of the site
 *
 * Attributes: src (a .lesson.zip, relative to the page) | story (an id of the site), aspect "16:10" (default) | "9:16",
 * autoplay, scene (index to start at), height (a CSS length; default: the player's own shape), player (the player's
 * address; default: the site this script comes from), title (the frame's name for screen readers).
 *
 * A package on another site than the player's is fetched HERE (the page's own site, no CORS needed) and sent to the
 * player (`?package=message`, web/src/utils/embed.ts); one on the player's site is opened by the player itself.
 * Events (bubbling, `e.detail`): jp-lesson-loaded {id, title}, jp-lesson-scene {sceneIdx}, jp-lesson-done,
 * jp-lesson-error {message} — e.g. an LMS marks the lesson done.
 */
(() => {
  if (!window.customElements || customElements.get("jp-lesson")) return;
  const SCRIPT = document.currentScript && document.currentScript.src;
  const DEFAULT_PLAYER = SCRIPT ? new URL("../", SCRIPT).href : new URL("/jp-pixel-story/", location.href).href;
  const CSS = `
    :host { display: block; position: relative; width: 100%; max-width: 100%; aspect-ratio: 16 / 14; background: #10131f;
      border-radius: 8px; overflow: hidden; }
    :host([aspect="9:16"]) { aspect-ratio: 9 / 16; max-height: 92vh; }
    iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; display: block; }
    .err { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px;
      color: #ffd9c9; font: 14px/1.5 system-ui, sans-serif; text-align: center; background: #1b1420; }
    .err[hidden] { display: none; }`;

  class JpLesson extends HTMLElement {
    static get observedAttributes() { return ["src", "story", "player", "aspect", "autoplay", "scene", "height", "title"]; }

    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = CSS;
      this.frame = document.createElement("iframe");
      this.frame.setAttribute("allow", "autoplay; fullscreen");
      this.frame.setAttribute("allowfullscreen", "");
      this.frame.setAttribute("loading", "lazy");
      this.note = document.createElement("div");
      this.note.className = "err";
      this.note.setAttribute("role", "alert");
      this.note.hidden = true;
      root.append(style, this.frame, this.note);
      this.onMessage = this.onMessage.bind(this);
      this.pending = null;
    }

    connectedCallback() {
      window.addEventListener("message", this.onMessage);
      this.render();
    }

    disconnectedCallback() {
      window.removeEventListener("message", this.onMessage);
    }

    attributeChangedCallback() {
      if (this.isConnected) this.render();
    }

    /** where the frame goes: the player with this lesson */
    render() {
      const player = new URL(this.getAttribute("player") || DEFAULT_PLAYER, document.baseURI);
      const url = new URL(player.href);
      url.search = "";
      url.searchParams.set("embed", "1");
      const story = this.getAttribute("story");
      const src = this.getAttribute("src");
      this.pending = null;
      if (src) {
        const zip = new URL(src, document.baseURI);
        if (zip.origin === player.origin) url.searchParams.set("package", zip.href);
        else {
          url.searchParams.set("package", "message");
          this.pending = zip;
        }
      } else if (story) url.searchParams.set("story", story);
      else return this.fail("<jp-lesson> cần src (gói .lesson.zip) hoặc story (id bài của trang)");
      if (this.getAttribute("aspect") === "9:16") url.searchParams.set("aspect", "9:16");
      if (this.hasAttribute("autoplay")) url.searchParams.set("autoplay", "true");
      const scene = Number.parseInt(this.getAttribute("scene") || "", 10);
      if (scene > 0) url.searchParams.set("scene", String(scene));
      const height = this.getAttribute("height");
      this.style.aspectRatio = height ? "auto" : "";
      this.style.height = height || "";
      this.playerOrigin = player.origin;
      this.note.hidden = true;
      this.frame.title = this.getAttribute("title") || "Bài học tiếng Nhật (jp-pixel-story)";
      if (this.frame.getAttribute("src") !== url.href) this.frame.setAttribute("src", url.href);
    }

    fail(message) {
      this.note.textContent = message;
      this.note.hidden = false;
      this.emit("error", { message });
    }

    emit(type, detail) {
      this.dispatchEvent(new CustomEvent(`jp-lesson-${type}`, { detail, bubbles: true, composed: true }));
    }

    /** from the player in this element's frame only */
    onMessage(e) {
      if (e.source !== this.frame.contentWindow || e.origin !== this.playerOrigin) return;
      const d = e.data || {};
      if (d.source !== "jp-lesson" || typeof d.type !== "string") return;
      if (d.type === "ready") {
        if (this.pending) this.send(this.pending, e.source);
        return;
      }
      const { source, type, ...detail } = d;
      if (type === "error") this.fail(String(detail.message || "lỗi"));
      else if (type === "loaded" || type === "scene" || type === "done") this.emit(type, detail);
    }

    async send(zip, win) {
      try {
        const res = await fetch(zip.href, { credentials: "same-origin" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const bytes = await res.arrayBuffer();
        const name = decodeURIComponent(zip.pathname.split("/").filter(Boolean).pop() || "lesson.zip");
        win.postMessage({ type: "jp-lesson:package", name, bytes }, this.playerOrigin, [bytes]);
      } catch (err) {
        this.fail(`Không tải được gói bài ${zip.href}: ${err && err.message ? err.message : err}`);
      }
    }
  }

  customElements.define("jp-lesson", JpLesson);
})();
