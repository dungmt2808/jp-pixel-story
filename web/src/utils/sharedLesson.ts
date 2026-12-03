/**
 * A lesson sent as a link: タヌ Studio packs the whole story.json into the URL fragment
 * (`?story=<id>#lesson=<deflate-raw, base64url>`, labs/mascot-motion/lesson.js `shareUrl`), so a teacher can send a
 * lesson that is not on the site yet. The fragment never reaches a server. What it carries is data from whoever made
 * the link: only relative media paths are kept (no request leaves for another host), and only a story with scenes
 * is played.
 */
import type { StoryData } from "../types/story";

const PREFIX = "lesson=";
/** a packed lesson larger than this (characters of the fragment) is refused */
export const MAX_SHARED_CHARS = 400_000;

export function sharedLessonParam(hash: string): string | null {
  const h = hash.startsWith("#") ? hash.slice(1) : hash;
  return h.startsWith(PREFIX) ? h.slice(PREFIX.length) : null;
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** a media path the shared lesson may load: relative, no scheme, never another host */
export function safeMediaPath(v: unknown): boolean {
  if (typeof v !== "string" || !v) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("//") || v.startsWith("\\")) return false;
  return !v.split(/[\\/]/).includes("..");
}

const MEDIA_KEYS = new Set(["audioUrl", "src", "path", "url", "image", "sheet", "href", "backHref"]);

/** drop every media reference that is not a safe relative path (deep copy) */
export function sanitizeSharedStory(v: unknown, depth = 0): unknown {
  if (depth > 40) return null;
  if (Array.isArray(v)) return v.map((x) => sanitizeSharedStory(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (MEDIA_KEYS.has(k) && typeof x === "string" && !safeMediaPath(x)) continue;
      // asset tables: { key: "path" } and { key: { path / src … } }
      if (typeof x === "string" && /\.(png|jpe?g|gif|webp|svg|mp3|wav|ogg|m4a|json)(\?.*)?$/i.test(x) && !safeMediaPath(x)) continue;
      out[k] = sanitizeSharedStory(x, depth + 1);
    }
    return out;
  }
  return v;
}

/** the story packed in `#lesson=…` (null: none, too big, broken, or not a story with scenes) */
export async function readSharedLesson(hash: string, id: string): Promise<StoryData | null> {
  const packed = sharedLessonParam(hash);
  if (!packed || packed.length > MAX_SHARED_CHARS || typeof DecompressionStream === "undefined") return null;
  try {
    const stream = new Blob([fromBase64Url(packed) as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const text = await new Response(stream).text();
    const story = sanitizeSharedStory(JSON.parse(text)) as Partial<StoryData> | null;
    if (!story || typeof story !== "object" || !Array.isArray(story.scenes) || !story.scenes.length) return null;
    if (story.id !== id) return null;
    return story as StoryData;
  } catch {
    return null;
  }
}
