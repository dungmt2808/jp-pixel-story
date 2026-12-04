/**
 * What a mascot's motion does to the world around it, in a lesson — drawn by the lab's own code (props.js):
 *
 *   * a fishing rod in the hand while the action's keys carry `rodA` / `rodBend` (cast, wait_fish, reel…),
 *     with its line and bobber: under the tip, then from the motion's `release` event flying onto the water
 *     and floating (MM.bobberAt);
 *   * hearts from a `hug` event (hug_duet), as in the ぎゅっ episode (MM.drawHeartsAt);
 *   * duets: two people playing `<duet>.A` and `<duet>.B` (hug_duet.A / hug_duet.B) are placed, reach for each
 *     other (contact) and drawn in the duet's layer order, as the lab's hug episode does.
 *
 * Events are not particles: an `emit` key happens at poseSince + key.t, so every frame is a pure function of
 * the scene clock and the people's pose history (a seek, a replay and an exported MP4 show the same picture).
 */
import type { MascotAnchors, MascotInstance, MascotMotion } from "../mascot";
import { defaultMascotCast, defaultMotionRegistry, playKeys } from "../mascot";
import { LABS } from "./labsWorlds";
import type { Ctx } from "./pixelKit";

/** a pose of a person and when it started (PersonState.history) */
export type PoseSpan = readonly [pose: string, since: number];
export interface MotionEvent {
  name: string;
  at: number;
  pose: string;
  since: number;
}

export const actionOf = (p: string | undefined): string => (!p || p === "stand" ? "idle" : p);

/** every `emit` of the people's actions that happened by t (a pose cut short before its key never emits it) */
export function motionEventsUntil(history: readonly PoseSpan[] | undefined, t: number): MotionEvent[] {
  const out: MotionEvent[] = [];
  if (!history) return out;
  history.forEach(([pose, since], i) => {
    const until = Math.min(t, i + 1 < history.length ? history[i + 1][1] : t);
    const m = defaultMotionRegistry.getMotion(actionOf(pose));
    if (!m || !(m.dur > 0)) return;
    for (const k of m.keys) {
      if (!k.emit) continue;
      for (let n = 0; n < 200; n++) {
        const at = since + n * m.dur + k.t;
        if (at > until) break;
        out.push({ name: k.emit, at, pose, since });
        if (!m.loop) break;
      }
    }
  });
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The sound of a motion event, as the lab episodes play it: a hug's hearts ding (hug.js), a cast's `release` and a
 * blow's `puff` whoosh (crafts.js, tsukimi.js), お月見's dango: a `grab` pops, a `chomp` bites. Straw strands, brush
 * strokes and reel clicks stay quiet (they repeat several times a second).
 */
export const EVENT_SFX: Readonly<Record<string, string>> = { hug: "ding", release: "whoosh", puff: "whoosh", grab: "pop", chomp: "chomp" };

export interface EventSound {
  /** once per event: the same key on a later frame is the same event */
  key: string;
  /** scene seconds */
  at: number;
  sfx: string;
  event: string;
}

/**
 * The sounding events of one person that happened in (from, to] (scene seconds). The player calls it every frame
 * with the last frame's time as `from` and logs each sound at its exact `at` (the MP4 mixes it there, not a frame late).
 */
export function eventSoundsBetween(who: string, history: readonly PoseSpan[] | undefined, from: number, to: number): EventSound[] {
  const out: EventSound[] = [];
  for (const ev of motionEventsUntil(history, to)) {
    const sfx = EVENT_SFX[ev.name];
    if (sfx && ev.at > from) out.push({ key: `${who}|${ev.since}|${ev.at.toFixed(4)}|${ev.name}`, at: ev.at, sfx, event: ev.name });
  }
  return out;
}

const lastEvent = (evs: MotionEvent[], name: string) => {
  for (let i = evs.length - 1; i >= 0; i--) if (evs[i].name === name) return evs[i];
  return undefined;
};

/** a context that draws nothing: anchors and rod tips without a picture */
const NULL_CTX = { drawImage() {}, fillRect() {}, fillStyle: "" } as unknown as Ctx;
const tipMemo = new Map<string, [number, number]>();

/**
 * The rod tip at an earlier moment (the bobber leaves from where the tip was at `release`). `make` builds the
 * mascot as it was at time `at` (same place, the pose of the event).
 */
function tipAt(key: string, at: number, make: (at: number) => MascotInstance): [number, number] | null {
  const hit = tipMemo.get(key);
  if (hit) return hit;
  const m = make(at);
  const A = defaultMascotCast.drawMascot(NULL_CTX, m);
  if (!A.hand || typeof m.pose.rodA !== "number") return null;
  const tip = LABS.drawRod(NULL_CTX, A.hand, m.facing, m.pose.rodA, (m.pose.rodBend as number) ?? 0, m.s);
  if (tipMemo.size > 64) tipMemo.clear();
  tipMemo.set(key, tip);
  return tip;
}

/**
 * The rod, its line and bobber for a mascot holding one (its pose has `rodA`). `feetY`: the ground the person
 * stands on (the water line is 19 px under it, as on the pond's pier); `make` rebuilds the mascot at an earlier
 * time (for the tip at the release).
 */
export function drawMascotProps(
  c: Ctx,
  m: MascotInstance,
  A: MascotAnchors,
  t: number,
  feetY: number,
  events: MotionEvent[],
  memoKey: string,
  make: (at: number, ev: MotionEvent) => MascotInstance
): void {
  const rodA = m.pose.rodA;
  if (typeof rodA === "number" && A.hand) {
    const tip = LABS.drawRod(c, A.hand, m.facing, rodA, (m.pose.rodBend as number) ?? 0, m.s);
    const rel = lastEvent(events, "release");
    const from = rel ? tipAt(`${memoKey}|${rel.pose}|${rel.at}`, rel.at, (at) => make(at, rel)) : null;
    const bob = LABS.bobberAt(tip, rel && from ? { at: rel.at, from } : null, t, feetY + 19, m.facing || 1);
    LABS.drawCastLine(c, tip, bob);
  }
}

/** the hearts of a `hug` event near t, over (x, y) */
export function drawEventHearts(c: Ctx, events: MotionEvent[], t: number, x: number, y: number): void {
  for (const ev of events) {
    const age = t - ev.at;
    if (ev.name === "hug" && age >= 0 && age < LABS.HEARTS_SEC) LABS.drawHeartsAt(c, x, y, age);
  }
}

/** the duet behind a pose name ("hug_duet.B" → hug_duet, B), if the registry has it */
export function duetRole(pose: string | undefined): { name: string; role: "A" | "B" } | null {
  const m = /^(.+)\.(A|B)$/.exec(pose ?? "");
  return m && defaultMotionRegistry.getDuet(m[1]) ? { name: m[1], role: m[2] as "A" | "B" } : null;
}

/** units a duet role has walked toward its partner by `age` (the lab's duetDist, sampled at 30 fps) */
export function duetDist(motion: MascotMotion | undefined, age: number): number {
  if (!motion) return 0;
  let d = 0;
  let prev = (playKeys(motion, 0).x as number) || 0;
  for (let u = 1 / 30; u <= Math.min(age, motion.dur); u += 1 / 30) {
    const x = (playKeys(motion, u).x as number) || 0;
    d += Math.abs(x - prev);
    prev = x;
  }
  return d;
}

/** where a duet's two roles start: around the middle of where the lesson put them, `sep` body units apart */
export function duetBases(name: string, xA: number, xB: number, sA: number, sB: number): { baseA: number; baseB: number; dir: 1 | -1 } {
  const d = defaultMotionRegistry.getDuet(name);
  const sep = (d?.sep ?? 37.4) * ((sA + sB) / 2);
  const dir: 1 | -1 = xB >= xA ? 1 : -1;
  const mid = (xA + xB) / 2;
  return { baseA: mid - (dir * sep) / 2, baseB: mid + (dir * sep) / 2, dir };
}
