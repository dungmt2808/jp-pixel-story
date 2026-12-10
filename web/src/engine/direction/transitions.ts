/**
 * Scene transitions — the editing half of the direction kit.
 *
 * Which one: a scene's own `transition` (the way INTO it), else the preset's edit grammar, which reads the change
 * the viewer has to follow:
 *  - same place, time running on → `samePlace` (a cut: the eye needs no help);
 *  - another place → `newPlace` (a dissolve, a wipe…);
 *  - time passes (the scene shows a new date / place stamp, or the light changes: day → night) → `timeSkip`
 *    (a fade through black is the oldest rule of editing);
 *  - into the outro → `outro`.
 * With no direction and no `transition` every scene change is the player's long-standing dissolve.
 *
 * How it is drawn: the old scene's last frame (as it was shown, its camera crop baked in) against the new scene's
 * live frames, composed on the 320×200 pixels — Bayer dots, hard edges, blocks — so a transition is pixel art too
 * (no alpha blends, no smoothing). `composeTransition` is pure: the same progress gives the same pixels.
 */
import { cinemaSceneKind, sceneBackdropRef } from "../cinemaModel";
import { ditherDissolve } from "../cinemaUi";
import type { StoryData, StoryScene } from "../../types/story";
import data from "./directions.json";
import { resolveEasing } from "./timing";

export type TransitionName = "cut" | "dissolve" | "fade" | "wipe" | "iris" | "slide" | "pixelate";
export type TransitionDir = "left" | "right" | "up" | "down";

export const TRANSITIONS = Object.keys(data.transitions) as TransitionName[];

export interface TransitionSpec {
  type: TransitionName;
  dur: number;
  dir?: TransitionDir;
  color?: string;
  block?: number;
  ease?: string;
}

const DIRS = ["left", "right", "up", "down"];

/** a scene's `transition`: "wipe" or { type, dur, dir, color }; null when it names no transition */
export function parseTransition(v: unknown): TransitionSpec | null {
  const o = typeof v === "string" ? { type: v } : v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (!o || typeof o.type !== "string" || !(o.type in data.transitions)) return null;
  const base = data.transitions[o.type as TransitionName] as { dur: number; dir?: string; color?: string; block?: number; ease?: string };
  const spec: TransitionSpec = { type: o.type as TransitionName, dur: base.dur };
  if (typeof o.dur === "number" && o.dur >= 0 && o.dur <= 3) spec.dur = o.dur;
  const dir = typeof o.dir === "string" && DIRS.includes(o.dir) ? o.dir : base.dir;
  if (dir) spec.dir = dir as TransitionDir;
  const color = typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : base.color;
  if (color) spec.color = color;
  if (base.block) spec.block = base.block;
  if (base.ease) spec.ease = base.ease;
  return spec;
}

export interface EditGrammar {
  samePlace: string;
  newPlace: string;
  timeSkip: string;
  outro: string;
}

const stampText = (s: StoryScene) => (typeof s.stamp === "string" ? s.stamp : s.stamp ? JSON.stringify(s.stamp) : "");

/** which rule of the edit grammar a cut from `from` to `to` falls under */
export function editRule(from: StoryScene | undefined, to: StoryScene): keyof EditGrammar {
  if (cinemaSceneKind(to.type) === "outro") return "outro";
  if (!from) return "newPlace";
  if ((to.stamp && stampText(to) !== stampText(from)) || (to.light ?? "day") !== (from.light ?? "day")) return "timeSkip";
  return sceneBackdropRef(to, null) === sceneBackdropRef(from, null) ? "samePlace" : "newPlace";
}

/** the transition into scene `toIdx` coming from `fromIdx` */
export function transitionInto(story: Pick<StoryData, "scenes">, fromIdx: number, toIdx: number, edit?: EditGrammar | null): TransitionSpec {
  const to = story.scenes[toIdx];
  const own = to ? parseTransition(to.transition) : null;
  if (own) return own;
  if (edit && to) {
    const spec = parseTransition(edit[editRule(story.scenes[fromIdx], to)]);
    if (spec) return spec;
  }
  return parseTransition("dissolve")!;
}

// ---------------------------------------------------------------------------------------------------------------------
// Composition on raw RGBA pixels
// ---------------------------------------------------------------------------------------------------------------------

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const hexRgb = (hex: string | undefined): [number, number, number] => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [16, 19, 34];
};

/** cover `amount` (0..1) of the frame with a colour in a 4×4 Bayer order of `cell`-px dots */
function ditherFill(px: Uint8ClampedArray, w: number, h: number, amount: number, rgb: [number, number, number], cell = 2): void {
  if (amount <= 0) return;
  const threshold = amount * 16;
  for (let y = 0; y < h; y++) {
    const by = (Math.floor(y / cell) & 3) * 4;
    for (let x = 0; x < w; x++) {
      if (BAYER[by + (Math.floor(x / cell) & 3)] < threshold) {
        const i = (y * w + x) * 4;
        px[i] = rgb[0];
        px[i + 1] = rgb[1];
        px[i + 2] = rgb[2];
        px[i + 3] = 255;
      }
    }
  }
}

const copyPx = (dst: Uint8ClampedArray, di: number, src: Uint8ClampedArray, si: number) => {
  dst[di] = src[si];
  dst[di + 1] = src[si + 1];
  dst[di + 2] = src[si + 2];
  dst[di + 3] = src[si + 3];
};

/**
 * Compose one frame of a transition into `cur` (the new scene's frame, changed in place) from `old` (the last frame
 * of the scene before) at progress `p` (0 = all old, 1 = all new).
 */
export function composeTransition(cur: Uint8ClampedArray, old: Uint8ClampedArray, w: number, h: number, spec: TransitionSpec, p: number): void {
  if (p >= 1 || spec.type === "cut") return;
  const k = Math.max(0, p);
  const ease = resolveEasing(spec.ease ?? "linear");
  switch (spec.type) {
    case "dissolve":
      // the old frame's pixels give way in Bayer order (the player's dissolve since v2)
      ditherDissolve(cur, old, w, h, 1 - k, 2);
      return;
    case "fade": {
      // old → colour in the first half, colour → new in the second
      const rgb = hexRgb(spec.color);
      if (k < 0.5) {
        cur.set(old);
        ditherFill(cur, w, h, k * 2, rgb);
      } else ditherFill(cur, w, h, (1 - k) * 2, rgb);
      return;
    }
    case "wipe": {
      // a hard edge with a 6-px dotted band crosses the frame; the new scene is behind it
      const vertical = spec.dir === "up" || spec.dir === "down";
      const len = vertical ? h : w;
      const band = 6;
      const edge = ease(k) * (len + band) - band / 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const along = spec.dir === "left" ? w - 1 - x : spec.dir === "up" ? h - 1 - y : spec.dir === "down" ? y : x;
          const a = Math.max(0, Math.min(1, (edge - along) / band + 0.5)); // 1 = new
          if (a >= 1) continue;
          const by = (Math.floor(y / 2) & 3) * 4;
          if (a <= 0 || BAYER[by + (Math.floor(x / 2) & 3)] >= a * 16) copyPx(cur, (y * w + x) * 4, old, (y * w + x) * 4);
        }
      }
      return;
    }
    case "slide": {
      // the new scene pushes the old one out (whole pixels: no smear)
      const fresh = cur.slice();
      const vertical = spec.dir === "up" || spec.dir === "down";
      const len = vertical ? h : w;
      const s = Math.round(ease(k) * len);
      const sign = spec.dir === "right" || spec.dir === "down" ? -1 : 1; // content moves left / up by default
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const at = vertical ? y : x;
          const pos = sign > 0 ? at : len - 1 - at; // distance along the push
          const di = (y * w + x) * 4;
          if (pos < len - s) {
            const src = sign > 0 ? at + s : at - s;
            copyPx(cur, di, old, vertical ? (src * w + x) * 4 : (y * w + src) * 4);
          } else {
            const src = sign > 0 ? at - (len - s) : at + (len - s);
            copyPx(cur, di, fresh, vertical ? (src * w + x) * 4 : (y * w + src) * 4);
          }
        }
      }
      return;
    }
    case "iris": {
      // a circle closes on the old scene, then opens on the new one (2-px steps, like a sprite)
      const rgb = hexRgb(spec.color);
      const e = resolveEasing("inOutCubic");
      const R = Math.hypot(w / 2, h / 2) + 2;
      const closing = k < 0.5;
      const r = closing ? (1 - e(k * 2)) * R : e((k - 0.5) * 2) * R;
      if (closing) cur.set(old);
      const r2 = r * r;
      for (let y = 0; y < h; y++) {
        const dy = (y & ~1) + 1 - h / 2;
        for (let x = 0; x < w; x++) {
          const dx = (x & ~1) + 1 - w / 2;
          if (dx * dx + dy * dy > r2) {
            const i = (y * w + x) * 4;
            cur[i] = rgb[0];
            cur[i + 1] = rgb[1];
            cur[i + 2] = rgb[2];
            cur[i + 3] = 255;
          }
        }
      }
      return;
    }
    case "pixelate": {
      // the old frame breaks into growing blocks, the new one forms from them
      const max = spec.block ?? 16;
      const src = k < 0.5 ? old : cur.slice();
      const amount = k < 0.5 ? k * 2 : (1 - k) * 2;
      const b = Math.max(1, Math.round(1 + (max - 1) * amount));
      for (let y0 = 0; y0 < h; y0 += b) {
        for (let x0 = 0; x0 < w; x0 += b) {
          const sx = Math.min(w - 1, x0 + (b >> 1));
          const sy = Math.min(h - 1, y0 + (b >> 1));
          const si = (sy * w + sx) * 4;
          for (let y = y0; y < Math.min(h, y0 + b); y++) for (let x = x0; x < Math.min(w, x0 + b); x++) copyPx(cur, (y * w + x) * 4, src, si);
        }
      }
      return;
    }
  }
}
