/**
 * Full-body people in a wide shot (route B, and route A/C with sprite characters).
 *
 *   scene.people = { hachi: { kind: "dog", x: 206, face: "left", pose: "sit" }, ... }
 *   scene.cues   = [{ line: 0, people: [{ who: "hachi", walkTo: 228, speed: 22, then: "sit" }] }]
 *
 * Kinds: "dog" (Akita, palette by `age`, or `bronze` for the statue), "sensei" (old professor),
 * "person" (passer-by: coat colour + seed), or "sprite:<key>" (assets.sprites meta.json with
 * clips idle / walk / sit). A person's state at time t is a pure function of its definition and
 * the moves that already started, so exported videos are deterministic.
 */
import { clamp, mixc, R, SPRF, type Ctx } from "./proc/pixelKit";
import { drawStackChanMini, MINI_H, MINI_W, type MascotWear } from "./mascot/stackchan";
import { defaultMascotCast, defaultMotionRegistry, groundShadow, playKeys } from "./mascot";
import { drawSpriteFrame, frameAt, frameAtDistance, type SpriteSheet } from "./spriteAnimator";
import type { MascotInstance } from "./mascot";
import { actionOf, drawEventHearts, drawMascotProps, duetBases, duetDist, motionEventsUntil, type PoseSpan } from "./proc/mascotProps";

/** Built-in poses; a sprite person also takes any clip of its sheet (key poses: "weave", "bow"...). */
export type Pose = "stand" | "walk" | "sit" | "run" | "jump" | "wave" | (string & {});
export type Face = "left" | "right";

export interface PersonDef {
  kind: string;
  x: number;
  /** Ground line (feet), default 150. */
  y?: number;
  face?: Face;
  pose?: Pose;
  /** dog: 0 (puppy-gold) .. 1 (old, grey); person: coat colour. */
  age?: number;
  coat?: string;
  seed?: number;
  /** Starts invisible (appears with a cue `show`). */
  hidden?: boolean;
  /** Hidden while the scene's interaction runs (the player drags a stand-in). */
  hideWhileInteract?: boolean;
  /** Shown ONLY while the scene's interaction runs (a key pose acting the action, see interaction.drive). */
  onlyWhileInteract?: boolean;
  /** An object with states (a gift box, a lever) shown as a sprite: no face, so interactions may touch it. */
  prop?: boolean;
  /** kind "stackchan": wardrobe ({ head: "nonla", neck: "scarf", shell: "sakura" }) and pixel scale (default 2). */
  wear?: MascotWear;
  /** kind "mascot:<key>": costume ("ojiisan", "ojiisan+kasa", "obaasan", "musume"). */
  costume?: string;
  scale?: number;
  /** Tap this person outside a mini-game and it reacts: an action (`do`), an action layered on what it is doing
   *  (`over`), a hop, a sound, a voiced line (`line`, a story line object; skipped while someone is speaking). */
  onTap?: PersonTap;
}

export interface PersonTap {
  do?: string;
  over?: string;
  hop?: number;
  sfx?: string;
  line?: Record<string, unknown>;
}

export interface PersonMove {
  who: string;
  /** Walk / run to this x (px per second `speed`, default 24). */
  walkTo?: number;
  /** Optional vertical destination paired with `walkTo` (ground depth change). */
  walkToY?: number;
  speed?: number;
  /** Pose once arrived (default "stand"); "exit" hides the person on arrival. */
  then?: Pose | "exit";
  /** Instant changes. */
  x?: number;
  y?: number;
  face?: Face;
  pose?: Pose;
  /** Procedural mascot action override (alias for `pose` in mascot cues). */
  do?: string;
  /** Procedural mascot costume override. */
  costume?: string;
  /** Mascots: play this action ON TOP of what the person is doing (wave while walking): a keyframe motion
   *  overrides only the fields its keys name, a code action only the upper body; it blends in and out. */
  over?: string;
  /** How long `over` lasts (default: the motion's own length, 1.2 s for a code action). */
  overSec?: number;
  show?: boolean;
  /** Fade out over N seconds (a goodbye). */
  fadeOut?: number;
  /** Fade in over N seconds (with `show`: someone steps into the shot). */
  fadeIn?: number;
  /** Hop up and down for N seconds (joy). */
  hop?: number;
  /** Shiver ±1px horizontally for N seconds (cold, startled, low battery). */
  shiver?: number;
  /** Polite Japanese bow dip for N seconds. */
  bow?: number;
}

export interface PersonState {
  x: number;
  y: number;
  face: Face;
  pose: Pose;
  costume?: string;
  visible: boolean;
  alpha: number;
  /** Vertical hop offset in px (negative = up). */
  lift: number;
  /** When the current pose started (same clock as t): a mascot's action plays from here, so a one-shot
   * `do` (bow, count_up…) cued in the middle of a scene starts at its first key instead of its end. */
  poseSince?: number;
  /** The pose before, and when it started: mascots blend from it for 0.16 s like the lab cast. */
  prevPose?: Pose;
  prevSince?: number;
  /** An action layered on top (PersonMove.over), since when and for how long. */
  over?: string;
  overSince?: number;
  overSec?: number;
  /** Every pose of the scene so far and when it started: a mascot's motion events (a cast's `release`, a hug)
   *  are drawn from it (proc/mascotProps.ts). */
  history?: PoseSpan[];
}

/** State of one person at time t, after the moves that started at `moves[i].time <= t`. */
export function personAt(def: PersonDef, moves: { move: PersonMove; time: number }[], t: number): PersonState {
  const s: PersonState = {
    x: def.x,
    y: def.y ?? 150,
    face: def.face ?? "right",
    pose: def.pose ?? "stand",
    visible: !def.hidden,
    alpha: 1,
    lift: 0,
  };
  if (def.costume !== undefined) s.costume = def.costume;
  let since = 0;
  const history: PoseSpan[] = [[s.pose, 0]];
  const setPose = (p: Pose, at: number, restart = false) => {
    if (p === s.pose) {
      if (restart) {
        since = at; // `do` the same action again: it plays from its first key (the lab's replay)
        history.push([p, at]);
      }
      return;
    }
    s.prevPose = s.pose;
    s.prevSince = since;
    s.pose = p;
    since = at;
    history.push([p, at]);
  };
  for (const { move, time } of [...moves].sort((a, b) => a.time - b.time)) {
    if (time > t) break;
    if (move.show !== undefined) s.visible = move.show;
    if (move.x !== undefined) s.x = move.x;
    if (move.y !== undefined) s.y = move.y;
    if (move.face) s.face = move.face;
    if (move.pose) setPose(move.pose, time);
    if (move.do) setPose(move.do, time, true);
    if (move.over) {
      s.over = move.over;
      s.overSince = time;
      s.overSec = move.overSec;
    }
    if (move.costume !== undefined) {
      if (move.costume) s.costume = move.costume;
      else delete s.costume;
    }
    if (move.walkTo !== undefined || move.walkToY !== undefined) {
      s.visible = true;
      const fromX = s.x;
      const fromY = s.y;
      const toX = move.walkTo ?? fromX;
      const toY = move.walkToY ?? fromY;
      const speed = Math.max(1, move.speed ?? 24);
      const dist = Math.hypot(toX - fromX, toY - fromY);
      const dur = dist / speed;
      const k = dur === 0 ? 1 : clamp((t - time) / dur, 0, 1);
      s.x = fromX + (toX - fromX) * k;
      s.y = fromY + (toY - fromY) * k;
      if (toX !== fromX) s.face = toX > fromX ? "right" : "left";
      // the walk always happened (from `time`), so an arrival pose blends out of it, not out of the pose before
      if (dur > 0) setPose(speed > 40 ? "run" : "walk", time);
      if (k >= 1) {
        if (move.then === "exit") s.visible = false;
        else setPose(move.then ?? "stand", time + dur);
      }
    }
    if (move.fadeOut) s.alpha = 1 - clamp((t - time) / move.fadeOut, 0, 1);
    if (move.fadeIn) s.alpha = clamp((t - time) / move.fadeIn, 0, 1);
    if (move.hop) {
      const age = t - time;
      if (age < move.hop) s.lift = -Math.round(Math.abs(Math.sin(age * 10)) * 4);
    }
    if (move.bow) {
      const age = t - time;
      if (age < move.bow) {
        const u = age / move.bow;
        s.lift = u < 0.2 ? Math.round((u / 0.2) * 2) : u > 0.8 ? Math.round(((1 - u) / 0.2) * 2) : 2;
      }
    }
    if (move.shiver) {
      const age = t - time;
      if (age < move.shiver) s.x += Math.floor(age * 24) % 2 === 0 ? 1 : -1;
    }
  }
  if (s.alpha <= 0) s.visible = false;
  s.poseSince = since;
  s.history = history;
  return s;
}

// ------------------------------------------------------------------ code-drawn cast (from Hachi)

const DOG_STAND = ["...........DD.D..", "...........DCDCD.", "..DD.......CCCCCC", ".D..D......CCECCn", ".D..D.....CCCCWWW", "..DCCCCCCCCCCWW..", "...CCCCCCCCCCWW..", "...CCCCCCCCCCW...", "...CC.C....CC.C..", "...CC.C....CC.C..", "...kk.k....kk.k.."];
const DOG_WALK = ["...........DD.D..", "...........DCDCD.", "..DD.......CCCCCC", ".D..D......CCECCn", ".D..D.....CCCCWWW", "..DCCCCCCCCCCWW..", "...CCCCCCCCCCWW..", "...CCCCCCCCCCW...", "....CC.C..CC.C...", "...C..C..C...C...", "..kk..k..kk..k..."];
const DOG_SIT = ["........DD.D..", "........DCDCD.", "........CCCCCC", "........CCECCn", ".......CCCCWWW", "..DD..CCCCWW..", ".D..DCCCCCWW..", ".D..CCCCCCW...", "..DCCCCCCCW...", "...CCCCCCCC...", "...CCCCC.CC...", "...kkkkk.kk..."];
export const BRONZE = { C: "#7a8f6a", D: "#55684c", W: "#9aae8a", k: "#3a4634", E: "#2a3428", n: "#2a3428" };
const dogPal = (age: number) => ({
  C: mixc("#e3b77e", "#d9cdb8", age),
  D: mixc("#b9854a", "#a89a84", age),
  W: "#f6eedd",
  k: "#2a1d16",
  E: "#1b1410",
  n: "#1b1410",
});
const PROF = ["..kkkk..", ".kkkkkk.", "kkkkkkkk", "..SSSS..", "..SESS..", "..SSSS..", "...SS...", "..SSSS..", ".GGWWGG.", "GGGWWGGG", "GGGWRGGG", "GGGWWGGG", "GGGGGGGG", "SGGGGGGS", ".GGGGGG.", ".GG..GG.", ".GG..GG.", ".GG..GG.", ".GG..GG.", ".kk..kk."];
const PPAL = { k: "#1b1c22", S: "#d9a27c", E: "#2a1d16", G: "#3b3f4a", W: "#efe6d4", R: "#8e1f18" };

/**
 * Approximate size of a person (for emotes, camera focus, tap spots). `scale` is the person's own (PersonDef.scale):
 * a mascot is drawn at max(1, scale ?? 1.4), a Stack-chan at a whole floor(scale ?? 2), as drawPerson draws them.
 */
export function personBox(kind: string, sprites?: Record<string, SpriteSheet>, scale?: number): { w: number; h: number } {
  if (kind === "dog") return { w: 17, h: 12 };
  if (kind === "sensei") return { w: 9, h: 21 };
  if (kind === "person") return { w: 8, h: 23 };
  if (kind === "stackchan") {
    const k = Math.max(1, Math.floor(scale ?? 2));
    return { w: MINI_W * k, h: MINI_H * k };
  }
  if (kind.startsWith("mascot:")) {
    const def = defaultMascotCast.get(kind.slice(7));
    const s = Math.max(1, scale ?? 1.4);
    if (def) return { w: Math.round((def.bounds[2] - def.bounds[0]) * s), h: Math.round(def.height * s) };
  }
  const sheet = kind.startsWith("sprite:") ? sprites?.[kind.slice(7)] : undefined;
  // a sprite's feet are its pivot: the figure fills the frame above it
  if (sheet) return { w: sheet.meta.frameWidth, h: sheet.meta.pivot.y };
  return { w: 24, h: 40 };
}

function drawDog(c: Ctx, s: PersonState, def: PersonDef, t: number, bronze: boolean): void {
  const walking = s.pose === "walk" || s.pose === "run";
  const fr = Math.floor(t * (s.pose === "run" ? 12 : 8));
  const rows = s.pose === "sit" ? DOG_SIT : walking && fr % 2 ? DOG_WALK : DOG_STAND;
  const w = rows[0].length;
  const x = Math.round(s.x - w / 2);
  const base = Math.round(s.y + s.lift);
  if (!bronze) R(c, x + 2, s.y, w - 3, 1, "rgba(0,0,0,.25)");
  SPRF(c, rows, x, base - rows.length, bronze ? BRONZE : dogPal(def.age ?? 0), s.face === "left");
}

function drawSensei(c: Ctx, s: PersonState, t: number): void {
  const walking = s.pose === "walk" || s.pose === "run";
  const bob = walking ? Math.round(Math.abs(Math.sin(t * 10))) : 0;
  const x = Math.round(s.x - 4);
  const base = Math.round(s.y + s.lift);
  R(c, x, s.y, 9, 1, "rgba(0,0,0,.25)");
  SPRF(c, PROF, x, base - 20 - bob, PPAL, s.face === "right");
  // briefcase in the leading hand
  R(c, s.face === "right" ? x + 8 : x - 3, base - 8 - bob, 3, 4, "#6b4428");
}

function drawPasserby(c: Ctx, s: PersonState, def: PersonDef, t: number): void {
  const walking = s.pose === "walk" || s.pose === "run";
  const seed = def.seed ?? 0.3;
  const bob = walking ? Math.round(Math.abs(Math.sin(t * 9 + seed * 4))) : 0;
  const x = Math.round(s.x);
  const y = Math.round(s.y + s.lift) - 23 - bob;
  const hat = seed < 0.5 ? "#15171c" : "#2b2420";
  R(c, x - 2, y, 6, 2, hat);
  R(c, x - 3, y + 2, 8, 1, hat);
  R(c, x - 1, y + 3, 4, 4, "#b88a6a");
  R(c, x, y + 5, 1, 1, "#7a5a44");
  R(c, x - 3, y + 7, 8, 10, def.coat ?? "#3b3f4a");
  R(c, x - 3, y + 7, 1, 10, "rgba(0,0,0,.25)");
  const step = walking ? Math.round(Math.sin(t * 9 + seed * 4)) : 0;
  R(c, x - 2 + step, y + 17, 2, 6, "#1b1c22");
  R(c, x + 1 - step, y + 17, 2, 6, "#1b1c22");
}

/**
 * Draw one person (sprite people use their meta clips: idle / walk / sit / run, or a key pose).
 * `frame`: an exact sheet frame (an interaction driving a key pose) instead of the clip's.
 */
/** Upper body: what a code action layered with `over` may change (the feet keep walking / sitting). */
const UPPER = ["armR", "armL", "armFront", "armMain", "armRLen", "armLLen", "armRX", "armRY", "armRBend", "headTilt", "headX", "headY", "lookX", "lookY", "blush", "cheek", "tears", "worry", "eyes", "mouth"];
const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** Layer `over` on the mascot's pose at `age` seconds into it, blending in and out over 0.16 s. */
export function layerOver(inst: { pose: Record<string, unknown>; facing: 1 | -1 }, name: string, age: number, overSec?: number): void {
  const motion = defaultMotionRegistry.getMotion(name);
  const dur = overSec ?? motion?.dur ?? 1.2;
  if (!(age >= 0 && age <= dur)) return;
  let fields: Record<string, unknown>;
  if (motion) {
    fields = { ...playKeys(motion, age) };
    delete fields.x;
    delete fields.gait;
    if (motion.main) fields.armMain = (motion.main === "R") === (inst.facing === 1) ? 0 : 1;
  } else {
    const fn = defaultMotionRegistry.actions[name];
    if (!fn) return;
    const full = fn(age, inst as never) as Record<string, unknown>;
    fields = Object.fromEntries(UPPER.filter((f) => f in full).map((f) => [f, full[f]]));
  }
  const k = smooth(Math.min(age, dur - age) / 0.16);
  for (const [f, v] of Object.entries(fields)) {
    const base = inst.pose[f];
    if (typeof v === "number" && typeof base === "number") inst.pose[f] = base + (v - base) * k;
    else if (v !== undefined && k > 0.5) inst.pose[f] = v;
  }
}

/** What a procedural mascot does with the line being spoken (lab behaviour, `labs/mascot-motion/demo.js`). */
export interface PersonTalk {
  /** This person is the speaker: VOICEVOX mora timeline (`"0.10:a 0.24:i …"`), seconds since the line started, length. */
  talk?: { mouth?: string; age: number; dur: number };
  /** Someone else is speaking at this x: an idle / sitting mascot glances that way. */
  lookAtX?: number;
}

const parseVv = (mouth: string | undefined, dur: number): [number, string][] => {
  const vv = (mouth ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => tok.split(":"))
    .map(([a, b]) => [Number(a), b] as [number, string])
    .filter(([a, b]) => Number.isFinite(a) && !!b);
  if (vv.length) return vv;
  const out: [number, string][] = []; // no timeline: a plain open / close every 0.13 s
  for (let k = 0; k * 0.13 < dur; k++) out.push([k * 0.13, k % 2 ? "u" : "a"]);
  return out;
};

/** Build a mascot person as it is at time t (pose, blend from the pose before, lip sync, look, `over`). */
function mascotInstance(def: PersonDef, s: PersonState, t: number, talk?: PersonTalk, place?: (m: MascotInstance) => void): MascotInstance {
  const key = def.kind.slice(7);
  const sc = Math.max(1, def.scale ?? 1.4);
  const cosStr = s.costume ?? def.costume ?? "";
  const [cosName, extra] = cosStr.split("+");
  const inst = defaultMascotCast.makeMascot(key, Math.round(s.x), Math.round(s.y + s.lift), {
    s: sc,
    facing: s.face === "left" ? -1 : 1,
    action: actionOf(s.pose),
    seed: def.seed ?? 0.5,
    costume: cosName || undefined,
    costumeOpts: extra === "kasa" ? { kasa: true } : {},
  });
  // the action's clock starts when the pose did; the pose before blends out over 0.16 s (as in the lab)
  inst.actionStart = s.poseSince ?? 0;
  if (s.prevPose !== undefined && actionOf(s.prevPose) !== inst.action) {
    inst.prevAction = actionOf(s.prevPose);
    inst.prevStart = s.prevSince ?? 0;
  }
  inst.dist = Math.abs(s.x); // gait phase = pixels walked, as the lab episodes count it
  place?.(inst);
  if (talk?.talk) {
    const { mouth, age, dur } = talk.talk;
    inst.lip = { vv: parseVv(mouth, dur), audioDur: dur, marks: [], duration: dur };
    inst.lipStart = t - age;
  }
  defaultMascotCast.updatePose(inst, t, defaultMotionRegistry);
  if (talk?.lookAtX !== undefined && (inst.action === "idle" || inst.action === "sit") && Math.abs(talk.lookAtX - s.x) > 2) {
    inst.pose.lookX = Math.sign(talk.lookAtX - s.x) * inst.facing * 0.8;
  }
  if (s.over) layerOver(inst, s.over, t - (s.overSince ?? 0), s.overSec);
  return inst;
}

/** the same person at an earlier moment, in the pose of an event (where the rod tip was at a cast's release) */
const mascotThen = (def: PersonDef, s: PersonState) => (at: number, ev: { pose: string; since: number }) =>
  mascotInstance(def, { ...s, pose: ev.pose, poseSince: ev.since, prevPose: undefined, over: undefined }, at);

function drawMascotPerson(c: Ctx, def: PersonDef, s: PersonState, t: number, talk?: PersonTalk): void {
  const inst = mascotInstance(def, s, t, talk);
  groundShadow(c, inst.x, Math.round(s.y), inst.def.height * inst.s, Math.max(0, -s.lift));
  const A = defaultMascotCast.drawMascot(c, inst);
  const events = motionEventsUntil(s.history, t);
  if (!events.length && typeof inst.pose.rodA !== "number") return;
  drawMascotProps(c, inst, A, t, s.y, events, `${def.kind}|${s.x}|${s.y}|${s.face}`, mascotThen(def, s));
  drawEventHearts(c, events, t, inst.x, (A.top?.[1] ?? s.y - 40) - 10);
}

export interface DuetSide {
  def: PersonDef;
  s: PersonState;
  talk?: PersonTalk;
}

/**
 * Two mascots playing the two roles of a duet (`hug_duet.A` / `hug_duet.B`): they start `sep` apart around the
 * middle of where the lesson put them, walk toward each other as the tracks say (x), rest their hands on each
 * other (contact) and are drawn in the duet's layer order — the lab's hug episode (hug_src.js) in a lesson.
 */
export interface DuetPair {
  mA: MascotInstance;
  mB: MascotInstance;
}

/**
 * Where a duet's two roles are at t: placed around the middle of where the lesson put them, walking in, reaching
 * for each other (contact). null when one of them is hidden (each is then drawn alone). The player reads the placed
 * x of both for what follows a person (emotes, thought bubbles, tips, taps).
 */
export function duetPair(name: string, A: DuetSide, B: DuetSide, t: number): DuetPair | null {
  if (!A.s.visible || !B.s.visible) return null;
  const sA = Math.max(1, A.def.scale ?? 1.4);
  const sB = Math.max(1, B.def.scale ?? 1.4);
  const { baseA, baseB, dir } = duetBases(name, A.s.x, B.s.x, sA, sB);
  const build = (side: DuetSide, role: "A" | "B", base: number, d: 1 | -1) => {
    const face: Face = d === 1 ? "right" : "left";
    const motion = defaultMotionRegistry.getMotion(`${name}.${role}`);
    const age = t - (side.s.poseSince ?? 0);
    const m = mascotInstance(side.def, { ...side.s, x: base, face }, t, side.talk, (m) => {
      m.baseX = base;
      m.dir = d;
      m.dist = duetDist(motion, age);
    });
    m.x = Math.round(base + d * ((m.pose.x as number) || 0) * m.s);
    return m;
  };
  const mA = build(A, "A", baseA, dir);
  const mB = build(B, "B", baseB, dir === 1 ? -1 : 1);
  defaultMotionRegistry.duetContact(name, mA, mB);
  return { mA, mB };
}

export function drawMascotDuet(c: Ctx, name: string, A: DuetSide, B: DuetSide, t: number, pair: DuetPair | null = duetPair(name, A, B, t)): void {
  if (!pair) {
    for (const side of [A, B]) if (side.s.visible) drawPerson(c, side.def, side.s, t, {}, undefined, side.talk);
    return;
  }
  const { mA, mB } = pair;
  c.save();
  c.globalAlpha = Math.min(A.s.alpha, B.s.alpha);
  for (const [m, side] of [[mA, A], [mB, B]] as const) groundShadow(c, m.x, Math.round(side.s.y), m.def.height * m.s, Math.max(0, -side.s.lift));
  let top = Math.min(A.s.y, B.s.y) - 40;
  defaultMotionRegistry.drawDuet(mA, mB, (m, extra) => {
    const an = defaultMascotCast.drawMascot(c, m, extra ?? {});
    if (!extra?.only && an.top) top = Math.min(top, an.top[1]);
    return an;
  }, name);
  const events = [...motionEventsUntil(A.s.history, t), ...motionEventsUntil(B.s.history, t)];
  drawEventHearts(c, events, t, (mA.x + mB.x) / 2, top - 6);
  c.restore();
}

export function drawPerson(
  c: Ctx,
  def: PersonDef,
  s: PersonState,
  t: number,
  sprites: Record<string, SpriteSheet>,
  frame?: number,
  talk?: PersonTalk
): void {
  if (!s.visible) return;
  c.save();
  c.globalAlpha = s.alpha;
  if (def.kind === "dog" || def.kind === "bronze-dog") drawDog(c, s, def, t, def.kind === "bronze-dog");
  else if (def.kind === "sensei") drawSensei(c, s, t);
  else if (def.kind === "person") drawPasserby(c, s, def, t);
  else if (def.kind === "stackchan") {
    const walking = s.pose === "walk" || s.pose === "run";
    const k = Math.max(1, Math.floor(def.scale ?? 2));
    // walk: a step every 4 px travelled (feet stay planted); standing: a blink every 3.2 s
    const frame = (
      walking ? Math.floor(Math.abs(s.x) / 4) % 2 : s.pose === "wave" ? Math.floor(t * 4) % 2 : t % 3.2 < 0.16 ? 1 : 0
    ) as 0 | 1;
    drawStackChanMini(c, Math.round(s.x), Math.round(s.y + s.lift), k, {
      pose: walking ? "walk" : s.pose === "sit" ? "sit" : s.pose === "wave" ? "wave" : "stand",
      frame,
      flipX: s.face === "left",
      wear: def.wear,
    });
  }
  else if (def.kind.startsWith("mascot:")) drawMascotPerson(c, def, s, t, talk);
  else if (def.kind.startsWith("sprite:")) {
    const sheet = sprites[def.kind.slice(7)];
    if (sheet) {
      const clip = s.pose === "stand" ? "idle" : s.pose;
      const name = sheet.meta.clips[clip] ? clip : "idle";
      const moving = s.pose === "walk" || s.pose === "run";
      const fr = frame ?? (moving ? frameAtDistance(sheet.meta, name, s.x, t) : frameAt(sheet.meta, name, t));
      drawSpriteFrame(c, sheet, fr, Math.round(s.x), Math.round(s.y + s.lift), {
        flipX: s.face !== (sheet.meta.facing ?? "right"),
      });
    }
  }
  c.restore();
}
