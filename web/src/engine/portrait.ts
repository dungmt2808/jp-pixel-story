/**
 * Portrait (9:16) framing of the 320×200 stage: what part of it a phone-shaped player shows.
 *
 * The player in portrait (`?aspect=9:16`, the exporter's `--aspect 9:16` for TikTok / Reels / Shorts) has a frame
 * taller than the stage. Each scene shows a WINDOW of the stage scaled to the frame's width:
 *  - the whole stage (`w` 320, letterboxed) when a mini-game, a title card or busts need all of it;
 *  - else the narrowest window (at least MIN_W) round the people on stage that keeps them all, their heads and the
 *    bottom of the stage, so they fill the phone screen (the sky above them is cut).
 * A scene picks its own with `portrait: { x, w, y }` (stage pixels: the window's centre x, its width, the centre y
 * when the window is cropped top and bottom).
 *
 * Pure: the same scene, frame and pixel ratio give the same window (the exporter's frames are deterministic).
 */
import { actorX, cinemaSceneKind, resolveCast, visibleActors } from "./cinemaModel";
import type { StoryData, StoryScene } from "../types/story";

export const STAGE_W = 320;
export const STAGE_H = 200;

/**
 * The part of a 9:16 video every app leaves clear, as fractions of the frame (on 1080x1920: x 120-888, y 288-1248).
 * TikTok, Reels and Shorts draw their tabs over the top, their name / caption / music line over the bottom 35 % and
 * their buttons down the right. The player keeps its caption, TIẾP TỤC and reveal notes inside it (styles.css
 * "Portrait"); the exporter fails a frame where they leave it (exporter/lib/stage.mjs keeps the same numbers).
 */
export const PORTRAIT_SAFE = { left: 120 / 1080, right: 888 / 1080, top: 288 / 1920, bottom: 1248 / 1920 } as const;
/** stage px kept round the people when the window is fitted to them */
const MARGIN = 20;
/** half the width a person takes on stage (a mascot at scale 1.4 is about 40 px wide, タヌ's tail 52) */
const PERSON_HALF = 22;
/** how far above its feet a mascot at scale 1.4 reaches (head, leaf, a hop); other people (sprites) are taller */
const MASCOT_TOP = 56;
const OTHER_TOP = 110;
const BUST_HALF = 44;
const BUST_TOP = 30;
/** the narrowest window chosen by itself: one person is not blown up past the set round them */
const MIN_W = 120;

export interface PortraitSpec {
  /** centre of the window, stage px (default: the middle of the people on stage) */
  x?: number;
  /** width of the window, stage px, 80…320 (320 = the whole stage) */
  w?: number;
  /** centre y when the window is taller than the frame allows (default: the feet stay in, the top is cut) */
  y?: number;
}

export interface PortraitBox {
  /** the stage element's box inside the frame, CSS px */
  left: number;
  top: number;
  width: number;
  height: number;
  /** CSS px per stage px */
  scale: number;
  /** the window shown, stage px */
  window: { x: number; w: number };
}

export function isPortraitMode(search: string = typeof window !== "undefined" ? window.location.search : ""): boolean {
  const p = new URLSearchParams(search);
  const a = p.get("aspect");
  return a === "9:16" || a === "9x16" || p.get("portrait") === "1";
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** the window a scene asks for, or the one that frames its people (see the module doc) */
export function portraitWindow(
  scene: StoryScene,
  story: Pick<StoryData, "cast" | "assets">,
  fillW: number
): { x: number; w: number; y?: number } {
  const spec: PortraitSpec | undefined = scene.portrait;
  const kind = cinemaSceneKind(scene.type);
  const whole = { x: STAGE_W / 2, w: STAGE_W };
  let auto: { x: number; w: number };
  if (kind !== "dialogue" || scene.interaction) auto = whole;
  else {
    const spans: [number, number][] = [];
    let top = STAGE_H;
    for (const p of Object.values(scene.people ?? {})) {
      if (!p || p.hidden || p.onlyWhileInteract || typeof p.x !== "number") continue;
      const mascot = !!p.kind?.startsWith("mascot:");
      const f = mascot ? Math.max(1, (p.scale ?? 1.4) / 1.4) : 1;
      spans.push([p.x - PERSON_HALF * f, p.x + PERSON_HALF * f]);
      top = Math.min(top, (typeof p.y === "number" ? p.y : 180) - (mascot ? MASCOT_TOP * f : OTHER_TOP));
    }
    const cast = resolveCast(story);
    for (const side of visibleActors(scene)) {
      const actor = scene.cast?.[side] ?? cast[side];
      if (actor) {
        const ax = actorX(side, actor);
        spans.push([ax - BUST_HALF, ax + BUST_HALF]);
        top = Math.min(top, BUST_TOP);
      }
    }
    if (!spans.length) auto = whole;
    else {
      const lo = Math.min(...spans.map((s) => s[0])), hi = Math.max(...spans.map((s) => s[1]));
      const needW = hi - lo + 2 * MARGIN;
      // the window keeps the bottom of the stage (portraitBox): tall enough for the highest head and a margin
      const needH = STAGE_H - top + MARGIN;
      const w = Math.max(needW, (needH * fillW) / STAGE_H, Math.min(MIN_W, fillW));
      auto = { x: (lo + hi) / 2, w: Math.min(STAGE_W, w) };
    }
  }
  const w = clamp(spec?.w ?? auto.w, 80, STAGE_W);
  return { x: spec?.x ?? auto.x, w, ...(typeof spec?.y === "number" ? { y: spec.y } : {}) };
}

/**
 * The stage element's box in a portrait frame of `frame` CSS px: the window fills the frame's width (snapped so a
 * stage pixel is a whole number of device pixels when the stage is enlarged), centred on x and kept inside the stage.
 */
export function portraitBox(
  scene: StoryScene,
  story: Pick<StoryData, "cast" | "assets">,
  frame: { w: number; h: number },
  dpr = 1
): PortraitBox {
  const fillW = (frame.w * STAGE_H) / frame.h;
  const win = portraitWindow(scene, story, fillW);
  let scale = frame.w / win.w;
  // a stage pixel as a whole number of device pixels (crisp pixel art), except the whole stage, which fills the width;
  // rounded, so the window is up to half a device pixel per stage pixel narrower or wider than asked (MARGIN covers it)
  if (win.w < STAGE_W) scale = Math.max(frame.w / STAGE_W, Math.round(scale * dpr) / dpr);
  const width = STAGE_W * scale, height = STAGE_H * scale;
  const left = width <= frame.w ? (frame.w - width) / 2 : clamp(frame.w / 2 - win.x * scale, frame.w - width, 0);
  let top: number;
  if (height <= frame.h) top = (frame.h - height) / 2;
  else {
    const y = win.y ?? STAGE_H - frame.h / scale / 2; // the bottom of the stage (the feet) stays in
    top = clamp(frame.h / 2 - y * scale, frame.h - height, 0);
  }
  return { left, top, width, height, scale, window: { x: (frame.w / 2 - left) / scale, w: frame.w / scale } };
}
