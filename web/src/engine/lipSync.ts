/**
 * Lip sync from VOICEVOX mora timelines. `voicevox_generate_story_audio` writes each voiced line's
 * `mouth` ("0.10:a 0.24:i 0.31:n ..." — seconds into the clip : shape, from the engine's audio_query),
 * so a talking bust opens its mouth on あ/え/お, half-opens on い/う and closes on ん, っ, pauses and
 * on m / b / p — instead of looping its talk clip at a fixed rate.
 */
import type { SpriteMeta } from "./spriteAnimator";

export type MouthShape = "a" | "i" | "u" | "e" | "o" | "n";
export interface MouthMark {
  t: number;
  shape: MouthShape;
}

const SHAPES = new Set(["a", "i", "u", "e", "o", "n"]);
const cache = new Map<string, MouthMark[]>();

export function parseMouth(text: string | undefined | null): MouthMark[] {
  if (!text) return [];
  const hit = cache.get(text);
  if (hit) return hit;
  const out: MouthMark[] = [];
  for (const tok of text.trim().split(/\s+/)) {
    const [t, s] = tok.split(":");
    const tm = Number(t);
    if (Number.isFinite(tm) && SHAPES.has(s)) out.push({ t: tm, shape: s as MouthShape });
  }
  out.sort((a, b) => a.t - b.t);
  cache.set(text, out);
  return out;
}

/** Shape at `t` seconds into the clip; null once the timeline is over (the caller falls back). */
export function mouthAt(marks: MouthMark[], t: number): MouthShape | null {
  if (!marks.length || t < 0 || t > marks[marks.length - 1].t + 0.05) return null;
  let shape: MouthShape = "n";
  for (const m of marks) {
    if (m.t <= t) shape = m.shape;
    else break;
  }
  return shape;
}

/**
 * Bust sheets: 0 neutral (closed), 1 open mouth, 2 blink, 3 small mouth (AGENTS.md #1). A sheet can say
 * otherwise with `meta.mouths: { open, small, closed }`. Sheets without a small-mouth frame use `open`.
 */
export function mouthFrame(meta: Pick<SpriteMeta, "frameCount"> & { mouths?: Partial<Record<"open" | "small" | "closed", number>> }, shape: MouthShape): number {
  const open = meta.mouths?.open ?? 1;
  const small = meta.mouths?.small ?? (meta.frameCount > 3 ? 3 : open);
  const closed = meta.mouths?.closed ?? 0;
  if (shape === "a" || shape === "e" || shape === "o") return Math.min(open, meta.frameCount - 1);
  if (shape === "i" || shape === "u") return Math.min(small, meta.frameCount - 1);
  return closed;
}
