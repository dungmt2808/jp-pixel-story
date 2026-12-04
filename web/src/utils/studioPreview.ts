/**
 * `?preview=studio`: タヌ Studio's lesson tab (labs/mascot-motion/studio.html) plays its UNSAVED story.json in this
 * app, inside an iframe. The app tells its parent it is ready ({type: "jp-preview-ready", id}) and the parent answers
 * {type: "jp-story-preview", id, story, motions, characters}: the story and the studio's own unsaved motions.json /
 * characters.json (a motion edited in the studio plays that way in the preview, see setSharedMascotPack). Only the
 * parent window is listened to, and only from the same origin or when both pages are on this machine (the studio
 * server and the dev server run on different ports).
 */
export const PREVIEW_READY = "jp-preview-ready";
export const PREVIEW_STORY = "jp-story-preview";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function isStudioPreview(search: string, inFrame: boolean): boolean {
  return inFrame && new URLSearchParams(search).get("preview") === "studio";
}

/** may `origin` hand this page (at `here`, an origin) a story to play? */
export function trustedPreviewOrigin(origin: string, here: string): boolean {
  if (!origin || origin === "null") return false;
  if (origin === here) return true;
  try {
    const a = new URL(origin), b = new URL(here);
    return LOOPBACK.has(a.hostname) && LOOPBACK.has(b.hostname);
  } catch {
    return false;
  }
}

interface PreviewMessage {
  type?: unknown;
  id?: unknown;
  story?: unknown;
  motions?: unknown;
  characters?: unknown;
}

export interface StudioPreview {
  story: Record<string, unknown>;
  /** the studio's motions.json (undefined: the bundled one) */
  motions?: Record<string, unknown>;
  /** the studio's characters.json (undefined: the bundled one) */
  characters?: Record<string, unknown>;
}

const plainObject = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/**
 * Ask the parent (the studio) for story `id`; resolves with its story (+ motions / characters), or null after
 * `timeoutMs` (then the app loads the saved story.json as usual).
 */
export function waitForStudioStory(id: string, timeoutMs = 6000): Promise<StudioPreview | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: StudioPreview | null) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
      resolve(v);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || !trustedPreviewOrigin(e.origin, window.location.origin)) return;
      const msg = (e.data ?? {}) as PreviewMessage;
      if (msg.type !== PREVIEW_STORY || msg.id !== id) return;
      const story = plainObject(msg.story);
      if (story && Array.isArray(story.scenes)) {
        finish({ story, motions: plainObject(msg.motions), characters: plainObject(msg.characters) });
      }
    };
    window.addEventListener("message", onMessage);
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    // "*": the studio may sit on another loopback port; the message carries only the story id
    window.parent.postMessage({ type: PREVIEW_READY, id }, "*");
  });
}
