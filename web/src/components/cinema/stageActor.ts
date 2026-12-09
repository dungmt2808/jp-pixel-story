import { actorX, type Side } from "../../engine/cinemaModel";
import { actorActionOffset } from "../../engine/cinemaVibe";
import { mouthAt, mouthFrame, parseMouth } from "../../engine/lipSync";
import { defaultMascotCast, defaultMotionRegistry } from "../../engine/mascot";
import { BUST_H, BUST_TOP, BUST_W, drawStackChanBust } from "../../engine/mascot/stackchan";
import { VIRTUAL_H } from "../../engine/pixelRenderer";
import { drawPixelImage } from "../../engine/pixelScale";
import { drawRig, rigHeadFrame, rigPose, type Rig } from "../../engine/rigAnimator";
import { drawSpriteFrame, frameAt, type SpriteSheet } from "../../engine/spriteAnimator";
import type { CinemaActor, SceneStamp } from "../../types/story";

export type CinemaPhase = "lines" | "interact" | "doneLine" | "ready";

export const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - Math.pow(1 - u, 3);
}

export function stampOf(stamp: string | SceneStamp | undefined): SceneStamp | null {
  if (!stamp) return null;
  return typeof stamp === "string" ? { text: stamp } : stamp;
}

/**
 * The animation of an actor: its own `rig` / `sprite`, else the expression sheet made for its
 * current portrait (`assets.rigs[portrait]` / `assets.sprites[portrait]`, see art.json
 * `characters`).
 */
export function actorAnimation(
  actor: CinemaActor,
  res: {
    sprites: Record<string, SpriteSheet>;
    rigs: Record<string, Rig>;
  }
) {
  const key = actor.portrait;
  const rig = actor.rig ? res.rigs[actor.rig] : actor.sprite ? undefined : key ? res.rigs[key] : undefined;
  const sheet = actor.sprite ? res.sprites[actor.sprite] : key ? res.sprites[key] : undefined;
  return { rig, sheet };
}

/**
 * Frameless actor standing on the bottom edge: mascot > rig (head/body) > sprite clips > static portrait.
 * Always whole-pixel scale and offsets.
 */
export function drawActor(
  ctx: CanvasRenderingContext2D,
  side: Side,
  actor: CinemaActor,
  res: {
    imgs: Record<string, HTMLImageElement>;
    sprites: Record<string, SpriteSheet>;
    rigs: Record<string, Rig>;
  },
  state: {
    talking: boolean;
    active: boolean;
    listening: boolean;
    enterProgress: number;
    t: number;
    action?: string;
    actionAge?: number;
    mood?: string;
    mouth?: string;
    lineAge?: number;
    /** brightness of a listening bust (the direction's visual hierarchy; default 0.8) */
    dim?: number;
    /** easing of the slide-in (the direction's `motion.enter`; default ease-out cubic) */
    enterEase?: (k: number) => number;
  }
): void {
  const ease = (state.enterEase ?? easeOutCubic)(state.enterProgress);
  const dir = side === "left" ? -1 : 1;
  const slide = Math.round(26 * (1 - ease)) * dir;
  const focusShift = state.active ? 0 : 4 * dir;
  const act = actorActionOffset(state.action, state.actionAge ?? 0, side);
  const x = actorX(side, actor) + slide + focusShift + act.dx;
  const groundY = VIRTUAL_H + act.dy;
  const scale = Math.max(1, Math.floor(actor.scale ?? 1));

  ctx.save();
  const dim = state.dim ?? 0.8;
  if (!state.active && dim < 1) ctx.filter = `brightness(${dim}) saturate(0.9)`;
  ctx.globalAlpha = clamp01(ease);
  const { rig, sheet } = actorAnimation(actor, res);
  if (actor.mascot === "stackchan") {
    const k = Math.max(1, Math.floor(actor.scale ?? 4));
    const w = BUST_W * k;
    const h = (BUST_TOP + BUST_H) * k;
    drawStackChanBust(ctx, x - Math.floor(w / 2), groundY - h + k, k, {
      mood: state.mood,
      t: state.t,
      talking: state.talking,
      wear: actor.wear,
      lookX: side === "left" ? 1 : -1,
    });
  } else if (actor.mascot) {
    const k = Math.max(1, Math.floor(actor.scale ?? 3));
    const cosStr = actor.costume ?? "";
    const [cosName, extra] = cosStr.split("+");
    const facing: 1 | -1 = actor.flipX ? (side === "left" ? -1 : 1) : side === "left" ? 1 : -1;
    const inst = defaultMascotCast.makeMascot(actor.mascot, x, groundY + Math.round(k * 2), {
      s: k,
      facing,
      action: actor.mascotAction ?? "idle",
      seed: side === "left" ? 0.3 : 1.9,
      costume: cosName || undefined,
      costumeOpts: extra === "kasa" ? { kasa: true } : {},
    });
    defaultMascotCast.updatePose(inst, state.t, defaultMotionRegistry);
    if (state.mood === "happy" || state.mood === "star" || state.mood === "kira") {
      inst.pose.eyes = "happy";
    } else if (state.mood === "sad") {
      inst.pose.eyes = "sad";
      inst.pose.worry = 1;
      inst.pose.tears = 0.3;
    } else if (state.mood === "cry") {
      inst.pose.eyes = "teary";
      inst.pose.worry = 1;
      inst.pose.tears = 1.1;
      if (!state.talking) inst.pose.mouth = "wail";
    } else if (state.mood === "surprise") {
      inst.pose.eyes = "wide";
      if (!state.talking) inst.pose.mouth = "o";
    } else if (state.mood === "sleep") {
      inst.pose.eyes = "closed";
    } else if (state.mood === "wink") {
      inst.pose.eyes = "squeeze";
    } else if (state.mood === "think") {
      inst.pose.lookX = 0.6;
      inst.pose.lookY = -0.3;
    }
    if (state.talking) {
      const shape = mouthAt(parseMouth(state.mouth), state.lineAge ?? 0);
      inst.pose.mouth = shape ? (shape === "n" ? "smile" : shape) : Math.floor(state.t * 8) % 2 === 0 ? "a" : "u";
    }
    defaultMascotCast.drawMascot(ctx, inst);
  } else if (rig) {
    const basePose = rigPose(state, state.t, side === "left" ? 0 : 1.3);
    const pose = { ...basePose, headDy: basePose.headDy + act.headDy };
    const shape = state.talking ? mouthAt(parseMouth(state.mouth), state.lineAge ?? 0) : null;
    const frame = shape ? mouthFrame(rig.data.head, shape) : rigHeadFrame(rig.data, state.talking, state.t, actor.talkClip, actor.idleClip);
    drawRig(ctx, rig, frame, x, groundY, pose, { scale, flipX: actor.flipX });
  } else if (sheet) {
    const clip = state.talking ? actor.talkClip ?? "talk" : actor.idleClip ?? "idle";
    const talkBob = state.talking && Math.floor(state.t * 4) % 2 === 0 ? -1 : 0;
    const shape = state.talking ? mouthAt(parseMouth(state.mouth), state.lineAge ?? 0) : null;
    const frame = shape ? mouthFrame(sheet.meta, shape) : frameAt(sheet.meta, clip, state.t);
    drawSpriteFrame(ctx, sheet, frame, x, groundY + talkBob, { scale, flipX: actor.flipX });
  } else {
    const im = actor.portrait ? res.imgs[`p:${actor.portrait}`] : undefined;
    if (im) {
      const w = im.naturalWidth * scale;
      const h = im.naturalHeight * scale;
      const breath = Math.round(Math.sin(state.t * 2.2 + (side === "left" ? 0 : 1.7)) * 0.8);
      const talkBob = state.talking ? -Math.round(Math.abs(Math.sin(state.t * 9.5)) * 2) : 0;
      if (actor.flipX) {
        ctx.translate(x * 2, 0);
        ctx.scale(-1, 1);
      }
      drawPixelImage(ctx, im, x - Math.floor(w / 2), groundY - h + breath + talkBob + 1, w, h);
    }
  }
  ctx.restore();
}
