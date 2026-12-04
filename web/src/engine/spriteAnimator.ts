/**
 * Frame-based sprite animation driven by the `meta.json` that `pixellab_slice_spritesheet`
 * writes next to `spritesheet.png`:
 *
 *   { frameWidth, frameHeight, frameCount, pivot: {x, y}, fps,
 *     clips: { idle: { frames: [0, 2], fps: 4, loop: true }, talk: {...} } }
 *
 * The pivot (usually the feet / bottom-centre) is what gets placed at (x, y) on the stage,
 * so every frame of every clip stays registered.
 */

export interface SpriteClip {
  frames: number[];
  fps: number;
  loop: boolean;
  /** Walk / run cycles: px travelled per full cycle; frames then follow distance, not time. */
  stridePx?: number;
}

export interface SpriteMeta {
  spritesheet: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  pivot: { x: number; y: number };
  fps: number;
  clips: Record<string, SpriteClip>;
  palette?: string;
  /** Side-view sheets: the way the character looks in the source frames (default "right"). */
  facing?: "left" | "right";
  /** Key-pose sheets (art.json kind "poses"): frames of each pose, base painting first. */
  poses?: Record<string, number[]>;
  /** Bust sheets: frames for lip sync (default open 1, small 3, closed 0; engine/lipSync.ts). */
  mouths?: Partial<Record<"open" | "small" | "closed", number>>;
}

export interface SpriteSheet {
  meta: SpriteMeta;
  image: HTMLImageElement;
}

type RawClip = number[] | { frames: number[]; fps?: number; loop?: boolean; stridePx?: number };

/** Fill defaults and validate a raw meta.json object. Throws on inconsistent data. */
export function normalizeSpriteMeta(raw: Record<string, unknown>): SpriteMeta {
  const frameWidth = Number(raw.frameWidth);
  const frameHeight = Number(raw.frameHeight);
  const frameCount = Number(raw.frameCount);
  if (!(frameWidth > 0 && frameHeight > 0 && frameCount > 0)) {
    throw new Error("sprite meta needs positive frameWidth, frameHeight and frameCount");
  }
  const fps = Number(raw.fps ?? 8) || 8;
  const pivotRaw = (raw.pivot ?? {}) as { x?: number; y?: number };
  const pivot = {
    x: Number.isFinite(pivotRaw.x) ? Number(pivotRaw.x) : Math.floor(frameWidth / 2),
    y: Number.isFinite(pivotRaw.y) ? Number(pivotRaw.y) : frameHeight,
  };
  const clipsRaw = (raw.clips ?? {}) as Record<string, RawClip>;
  const clips: Record<string, SpriteClip> = {};
  for (const [name, spec] of Object.entries(clipsRaw)) {
    const obj = Array.isArray(spec) ? { frames: spec } : spec;
    const frames = (obj.frames ?? []).map(Number);
    if (frames.length === 0 || frames.some((f) => !(f >= 0 && f < frameCount))) {
      throw new Error(`clip "${name}" has frames outside 0..${frameCount - 1}`);
    }
    clips[name] = { frames, fps: Number(obj.fps ?? fps) || fps, loop: obj.loop ?? true };
    const stride = "stridePx" in obj ? Number(obj.stridePx) : NaN;
    if (stride > 0) clips[name].stridePx = stride;
  }
  if (Object.keys(clips).length === 0) {
    clips.all = { frames: Array.from({ length: frameCount }, (_, i) => i), fps, loop: true };
  }
  return {
    spritesheet: String(raw.spritesheet ?? "spritesheet.png"),
    frameWidth,
    frameHeight,
    frameCount,
    pivot,
    fps,
    clips,
    palette: raw.palette ? String(raw.palette) : undefined,
    facing: raw.facing === "left" ? "left" : raw.facing === "right" ? "right" : undefined,
    poses: normalizePoses(raw.poses, frameCount),
    mouths: normalizeMouths(raw.mouths, frameCount),
  };
}

function normalizeMouths(raw: unknown, frameCount: number): SpriteMeta["mouths"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<SpriteMeta["mouths"]> = {};
  for (const k of ["open", "small", "closed"] as const) {
    const v = Number((raw as Record<string, unknown>)[k]);
    if (Number.isInteger(v) && v >= 0 && v < frameCount) out[k] = v;
  }
  return out;
}

function normalizePoses(raw: unknown, frameCount: number): Record<string, number[]> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number[]> = {};
  for (const [name, frames] of Object.entries(raw as Record<string, unknown>)) {
    const list = Array.isArray(frames) ? frames.map(Number) : [];
    if (list.length === 0 || list.some((f) => !(f >= 0 && f < frameCount))) {
      throw new Error(`pose "${name}" has frames outside 0..${frameCount - 1}`);
    }
    out[name] = list;
  }
  return out;
}

/** Frames of a key pose: meta `poses`, else the clip `<pose>_loop`, else the clip `<pose>`. */
export function poseFrames(meta: SpriteMeta, pose: string): number[] {
  return meta.poses?.[pose] ?? meta.clips[`${pose}_loop`]?.frames ?? meta.clips[pose]?.frames ?? [0];
}

/**
 * Sheet frame index to show for `clipName` after `tSec` seconds of playing that clip.
 * Looping clips wrap; one-shot clips hold their last frame. Unknown clips fall back to the
 * first defined clip so a typo never crashes the render loop.
 */
/**
 * Walk-cycle frame for a character that has travelled `distPx` (its x on stage): a clip with
 * `stridePx` advances one cycle per stride, so the feet stay planted however fast the walk is
 * scripted; clips without it fall back to time (`tSec`).
 */
export function frameAtDistance(meta: SpriteMeta, clipName: string, distPx: number, tSec: number): number {
  const clip = meta.clips[clipName];
  if (!clip?.stridePx) return frameAt(meta, clipName, tSec);
  const n = clip.frames.length;
  const step = Math.floor((Math.abs(distPx) / clip.stridePx) * n + 1e-9);
  return clip.frames[step % n];
}

export function frameAt(meta: SpriteMeta, clipName: string, tSec: number): number {
  const clip = meta.clips[clipName] ?? Object.values(meta.clips)[0];
  const n = clip.frames.length;
  const step = Math.floor(Math.max(0, tSec) * clip.fps + 1e-9);
  const i = clip.loop ? step % n : Math.min(step, n - 1);
  return clip.frames[i];
}

/** Resolve the spritesheet image URL relative to the meta.json URL. */
export function spritesheetUrl(metaUrl: string, meta: SpriteMeta): string {
  const slash = metaUrl.lastIndexOf("/");
  return slash >= 0 ? `${metaUrl.slice(0, slash + 1)}${meta.spritesheet}` : meta.spritesheet;
}

/**
 * `metaPath` is the meta.json path as the story names it; `resolvePath` turns a path into the URL to load (resolveAssetUrl:
 * the site, or a lesson package's blob URL), so the sheet next to the meta resolves the same way.
 */
export async function loadSpriteSheet(metaPath: string, resolvePath: (path: string) => string = (p) => p): Promise<SpriteSheet> {
  const metaUrl = resolvePath(metaPath);
  const res = await fetch(metaUrl);
  if (!res.ok) throw new Error(`sprite meta ${metaUrl}: HTTP ${res.status}`);
  const meta = normalizeSpriteMeta((await res.json()) as Record<string, unknown>);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`spritesheet ${meta.spritesheet} failed to load`));
    im.src = resolvePath(spritesheetUrl(metaPath, meta));
  });
  return { meta, image };
}

/**
 * Draw one frame so that the sprite's pivot lands on (x, y). `scale` must be a whole number
 * (fractional scales would create uneven pixels) and is floored to one.
 */
export function drawSpriteFrame(
  ctx: CanvasRenderingContext2D,
  sheet: SpriteSheet,
  frameIndex: number,
  x: number,
  y: number,
  opts: { scale?: number; flipX?: boolean } = {}
): void {
  const { meta, image } = sheet;
  const k = Math.max(1, Math.floor(opts.scale ?? 1));
  const fw = meta.frameWidth;
  const fh = meta.frameHeight;
  const sx = (((frameIndex % meta.frameCount) + meta.frameCount) % meta.frameCount) * fw;
  const dx = Math.round(x - meta.pivot.x * k);
  const dy = Math.round(y - meta.pivot.y * k);
  if (opts.flipX) {
    ctx.save();
    ctx.translate(Math.round(x) * 2, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(image, sx, 0, fw, fh, dx, dy, fw * k, fh * k);
    ctx.restore();
    return;
  }
  ctx.drawImage(image, sx, 0, fw, fh, dx, dy, fw * k, fh * k);
}
