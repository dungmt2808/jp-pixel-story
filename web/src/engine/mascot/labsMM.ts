/**
 * The mascot core as タヌ Studio, the episodes and the Node tools (labs/mascot-motion) use it: the SAME core as the
 * lessons (cast.ts + keyframes.ts), with the lab's own API on top. Built by `npm run gen:labs-core` into
 * labs/mascot-motion/mm_core.js, an ES module (no global): the lab's modules import it (labs/mascot-motion/mm.js
 * gathers the lab's whole API: `import * as MM from "./mm.js"`). A page that draws a mascot therefore draws exactly
 * what a lesson draws, and there is one place to fix it.
 *
 * What the lab API keeps from the lab's former mascots.js + keyframes.js (web/tests/mascot_golden.test.mjs pins it):
 *   - DEFS / COLORS / ACT / MOTIONS / DUETS are the live registry objects (the studio writes guests into DEFS);
 *   - makeMascot(key, x, y, opts) leaves an unknown key without a def, takes `s || 1`, and a random seed when none;
 *   - updatePose(m, time) plays idle for an unknown action, quietly; drawMascot(ctx, m) reads m.only / m.skip;
 *   - defineMotion / defineDuet / loadCharacters say what they refuse on console.error, loadMotions on console.warn;
 *   - motionEvents(name, t0, t1) takes the motion's name; loadData() fetches motions.json + characters.json.
 * The registries live in this module: every importer of mm_core.js (one URL, one instance) shares them.
 */
import {
  BASE_POSE,
  BUILTIN_ACTIONS,
  DEFAULT_COLORS as CAST_DEFAULT_COLORS,
  MascotCastRegistry,
  SHOULDER as CAST_SHOULDER,
  SHOULDER_TURNED as CAST_SHOULDER_TURNED,
  applyReach,
  checkCharacter as castCheckCharacter,
  mouthAtMascot,
} from "./cast";
import { MotionRegistry, motionEvents as keyEvents, packOrder } from "./keyframes";
import type { CharacterPack, GuestSpec, MascotDuet, MascotInstance, MascotMotion, MotionPack } from "./types";

export {
  COSTUMES,
  GUEST_SCHEMA,
  OUTLINE,
  PALETTE_GROUPS,
  RASTER_CACHE_MAX,
  applyReach,
  lipTimeline,
  localToWorld,
  makeBiped,
  makeBird,
  nearTag,
  solveTwoBoneIK,
  stepSprings,
  worldToLocal,
} from "./cast";
export { DUET_LAYERS, EASE, EYES, FIELD_DOC, MOUTHS, RANGE, checkEaseSpec, cubicBezier, isBezierSpec, packOrder, playKeys, resolveEase } from "./keyframes";

const cast = new MascotCastRegistry();
cast.warnUnknownActions = false;
const reg = new MotionRegistry(BUILTIN_ACTIONS, applyReach);

/** what a check refuses: said on console.error (as the lab did), then thrown */
function refuse(errs: string[]): void {
  if (!errs.length) return;
  console.error(errs.join("\n"));
  throw new Error(errs[0]);
}

// ---------------------------------------------------------------- the cast (former mascots.js)
export const COLORS = cast.colors;
export const SHOULDER = [...CAST_SHOULDER];
export const SHOULDER_TURNED = [...CAST_SHOULDER_TURNED];
export const DEFS = cast.defs;
export const BUILTIN_DEFS = Object.freeze(Object.keys(cast.defs));
export const DEFAULT_COLORS = { ...CAST_DEFAULT_COLORS };
export const BASE = BASE_POSE;
export const ACT = reg.actions;
export const BUILTIN_ACT = Object.freeze(Object.keys(BUILTIN_ACTIONS));
export const mouthAt = mouthAtMascot;

export const checkCharacter = (key: string, spec: GuestSpec) => castCheckCharacter(key, spec);
export function loadCharacters(js: CharacterPack) {
  for (const [key, spec] of Object.entries(js.guests || {})) {
    const errs = castCheckCharacter(key, spec);
    if (errs.length) console.error(errs.join("\n"));
  }
  cast.loadCharacters(js);
}
export const clearRasterCache = () => cast.clearRasterCache();
export const rasterCacheStats = () => cast.rasterCacheStats();
export const drawMascot = (ctx: Parameters<MascotCastRegistry["drawMascot"]>[0], m: MascotInstance) => cast.drawMascot(ctx, m);
export const updatePose = (m: MascotInstance, time: number) => cast.updatePose(m, time, reg);
export const setAction = (m: MascotInstance, action: string, time: number) => cast.setAction(m, action, time);
export function makeMascot(key: string, x: number, y: number, opts: { s?: number; facing?: 1 | -1; action?: string; seed?: number } = {}) {
  return { key, def: cast.defs[key], x, y, s: opts.s || 1, facing: opts.facing || 1, action: opts.action || "idle", actionStart: 0,
    seed: opts.seed ?? Math.random() * 3, dist: 0, pose: { ...BASE_POSE } };
}

// ---------------------------------------------------------------- motions as data (former keyframes.js)
export const MOTIONS = reg.motions;
export const DUETS = reg.duets;
export const checkMotion = (name: string, m: MascotMotion) => reg.checkMotion(name, m);
export function defineMotion(name: string, m: MascotMotion) {
  refuse(reg.checkMotion(name, m));
  reg.defineMotion(name, m);
}
export const checkDuet = (name: string, d: MascotDuet) => reg.checkDuet(name, d);
export function defineDuet(name: string, d: MascotDuet) {
  refuse(reg.checkDuet(name, d));
  reg.defineDuet(name, d);
}
export const unregisterMotion = (name: string) => reg.unregister(name);
export const clearMotions = (keepPrefix = "__") => reg.clear(keepPrefix);
/** define a whole pack, bases first; a broken entry is left out and reported instead of stopping the page */
export function loadMotions(js: MotionPack) {
  const { order, errors } = packOrder(js, (n) => !!reg.actions[n]);
  for (const k of order) {
    const item = js[k] as MascotMotion | MascotDuet;
    try {
      if ("tracks" in item && item.tracks) defineDuet(k, item as MascotDuet);
      else defineMotion(k, item as MascotMotion);
    } catch (e) {
      errors.push(String((e as Error).message || e));
    }
  }
  if (errors.length) console.warn(`motions left out:\n${errors.join("\n")}`);
  return errors;
}
/** motions.json + characters.json (the studio's saved cast: palette, guests); a missing characters.json is fine */
export async function loadData() {
  const js = await fetch("motions.json").then((r) => r.json());
  try {
    const r = await fetch("characters.json");
    if (r.ok) loadCharacters(await r.json());
  } catch {
    /* optional */
  }
  loadMotions(js);
  return js;
}
export const duetPlace = (m: MascotInstance) => reg.duetPlace(m);
export const duetContact = (name: string, A: MascotInstance, B: MascotInstance) => reg.duetContact(name, A, B);
export const drawDuet = (A: MascotInstance, B: MascotInstance, draw: Parameters<MotionRegistry["drawDuet"]>[2], nameOrOrder?: string) =>
  reg.drawDuet(A, B, draw, nameOrOrder);
export const motionEvents = (name: string, t0: number, t1: number) => keyEvents(reg.motions[name], t0, t1);
