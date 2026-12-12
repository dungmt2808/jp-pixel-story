/**
 * The player inside `<jp-lesson>` (web/public/embed/jp-lesson.js), the web component a blog or an LMS puts on its page:
 *
 *  - `?package=message`: the page sends the lesson package itself (it fetched it from its own site, where the player
 *    could not: another origin, no CORS). The player asks with {source: "jp-lesson", type: "ready"}; the answer is
 *    {type: "jp-lesson:package", name, bytes: ArrayBuffer} from the frame's parent, any origin (a lesson is content,
 *    played in this frame only, as 📦 Mở gói bài plays any file).
 *  - `?embed=1`: what happens is told to the page: loaded {id, title}, scene {sceneIdx}, done, error {message}.
 *    Nothing else is sent (no answers, no clips): the page shows these as DOM events of the element.
 */

export const EMBED_SOURCE = "jp-lesson";
export const EMBED_PACKAGE = "jp-lesson:package";

export type EmbedEvent =
  | { type: "ready" }
  | { type: "loaded"; id: string; title?: string }
  | { type: "scene"; sceneIdx: number }
  | { type: "done" }
  | { type: "error"; message: string };

const inFrame = () => typeof window !== "undefined" && window.parent && window.parent !== window;

export function isEmbedded(search: string = typeof window !== "undefined" ? window.location.search : ""): boolean {
  const q = new URLSearchParams(search);
  return q.get("embed") === "1" || q.get("package") === "message";
}

/** tell the page round `<jp-lesson>` (only when the app runs as its player) */
export function notifyEmbed(ev: EmbedEvent): void {
  if (!inFrame() || !isEmbedded()) return;
  // "*": the page may be any site; the message carries only what EmbedEvent lists
  window.parent.postMessage({ source: EMBED_SOURCE, ...ev }, "*");
}

/** the package the page sends: asked for once, waited for up to `timeoutMs` */
export function packageFromParent(timeoutMs = 30000): Promise<{ bytes: ArrayBuffer; name: string }> {
  return new Promise((resolve, reject) => {
    if (!inFrame()) {
      reject(new Error("?package=message: không nằm trong trang nhúng (<jp-lesson>)"));
      return;
    }
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const d = (e.data ?? {}) as { type?: unknown; bytes?: unknown; name?: unknown };
      if (d.type !== EMBED_PACKAGE || !(d.bytes instanceof ArrayBuffer)) return;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
      const name = typeof d.name === "string" && d.name ? d.name : "lesson.zip";
      resolve({ bytes: d.bytes, name });
    };
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error(`trang nhúng không gửi gói bài sau ${Math.round(timeoutMs / 1000)} giây`));
    }, timeoutMs);
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ source: EMBED_SOURCE, type: "ready" }, "*");
  });
}
