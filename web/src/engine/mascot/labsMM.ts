/**
 * window.MM for タヌ Studio, the episodes and the Node tools (labs/mascot-motion): the SAME core as the lessons
 * (cast.ts + keyframes.ts), with the lab's own API on top. Built by `npm run gen:labs-core` into
 * labs/mascot-motion/mm_core.js (one IIFE every lab page loads before world*.js / props.js / studio.js); a page that
 * draws a mascot therefore draws exactly what a lesson draws, and there is one place to fix it.
 *
 * What the lab API keeps from the lab's former mascots.js + keyframes.js (web/tests/mascot_golden.test.mjs pins it):
 *   - MM.DEFS / COLORS / ACT / MOTIONS / DUETS are the live registry objects (the studio writes guests into DEFS);
 *   - makeMascot(key, x, y, opts) leaves an unknown key without a def, takes `s || 1`, and a random seed when none;
 *   - updatePose(m, time) plays idle for an unknown action, quietly; drawMascot(ctx, m) reads m.only / m.skip;
 *   - defineMotion / defineDuet / loadCharacters say what they refuse on console.error, loadMotions on console.warn;
 *   - motionEvents(name, t0, t1) takes the motion's name; loadData() fetches motions.json + characters.json;
 *   - duetContact reaches through MM.applyReach (looked up at the call: a test or a tool may wrap it).
 */
import {
  BASE_POSE,
  BUILTIN_ACTIONS,
  COSTUMES,
  DEFAULT_COLORS,
  GUEST_SCHEMA,
  MascotCastRegistry,
  OUTLINE,
  PALETTE_GROUPS,
  RASTER_CACHE_MAX,
  SHOULDER,
  SHOULDER_TURNED,
  applyReach,
  checkCharacter,
  lipTimeline,
  localToWorld,
  makeBiped,
  makeBird,
  mouthAtMascot,
  nearTag,
  solveTwoBoneIK,
  stepSprings,
  worldToLocal,
} from "./cast";
import {
  DUET_LAYERS,
  EASE,
  EYES,
  FIELD_DOC,
  MOUTHS,
  MotionRegistry,
  RANGE,
  checkEaseSpec,
  cubicBezier,
  isBezierSpec,
  motionEvents,
  packOrder,
  playKeys,
  resolveEase,
} from "./keyframes";
import type { CharacterPack, GuestSpec, MascotDuet, MascotInstance, MascotMotion, MotionPack } from "./types";

type Lab = Record<string, unknown> & { [k: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

const host = (typeof window !== "undefined" ? window : globalThis) as unknown as { MM?: Lab };
const MM: Lab = (host.MM = host.MM || {});

const cast = new MascotCastRegistry();
cast.warnUnknownActions = false;
const reg = new MotionRegistry(BUILTIN_ACTIONS, (m, T, hand, maxLen) => MM.applyReach(m, T, hand, maxLen));

/** what a check refuses: said on console.error (as the lab did), then thrown */
function refuse(errs: string[]): void {
  if (!errs.length) return;
  console.error(errs.join("\n"));
  throw new Error(errs[0]);
}

Object.assign(MM, {
  // ---------------------------------------------------------------- the cast (former mascots.js)
  COLORS: cast.colors,
  OUTLINE,
  SHOULDER: [...SHOULDER],
  SHOULDER_TURNED: [...SHOULDER_TURNED],
  COSTUMES,
  DEFS: cast.defs,
  BUILTIN_DEFS: Object.freeze(Object.keys(cast.defs)),
  DEFAULT_COLORS: { ...DEFAULT_COLORS },
  PALETTE_GROUPS,
  GUEST_SCHEMA,
  RASTER_CACHE_MAX,
  BASE: BASE_POSE,
  ACT: reg.actions,
  BUILTIN_ACT: Object.freeze(Object.keys(BUILTIN_ACTIONS)),
  solveTwoBoneIK,
  nearTag,
  makeBiped,
  makeBird,
  checkCharacter: (key: string, spec: GuestSpec) => checkCharacter(key, spec),
  loadCharacters(js: CharacterPack) {
    for (const [key, spec] of Object.entries(js.guests || {})) {
      const errs = checkCharacter(key, spec);
      if (errs.length) console.error(errs.join("\n"));
    }
    cast.loadCharacters(js);
  },
  clearRasterCache: () => cast.clearRasterCache(),
  rasterCacheStats: () => cast.rasterCacheStats(),
  localToWorld,
  worldToLocal,
  drawMascot: (ctx: Parameters<MascotCastRegistry["drawMascot"]>[0], m: MascotInstance) => cast.drawMascot(ctx, m),
  lipTimeline,
  mouthAt: mouthAtMascot,
  updatePose: (m: MascotInstance, time: number) => cast.updatePose(m, time, reg),
  applyReach,
  setAction: (m: MascotInstance, action: string, time: number) => cast.setAction(m, action, time),
  stepSprings,
  makeMascot(key: string, x: number, y: number, opts: { s?: number; facing?: 1 | -1; action?: string; seed?: number } = {}) {
    return { key, def: cast.defs[key], x, y, s: opts.s || 1, facing: opts.facing || 1, action: opts.action || "idle", actionStart: 0,
      seed: opts.seed ?? Math.random() * 3, dist: 0, pose: { ...BASE_POSE } };
  },

  // ---------------------------------------------------------------- motions as data (former keyframes.js)
  EASE,
  cubicBezier,
  isBezierSpec,
  checkEaseSpec,
  resolveEase,
  RANGE,
  EYES,
  MOUTHS,
  FIELD_DOC,
  DUET_LAYERS,
  checkMotion: (name: string, m: MascotMotion) => reg.checkMotion(name, m),
  MOTIONS: reg.motions,
  playKeys,
  defineMotion(name: string, m: MascotMotion) {
    refuse(reg.checkMotion(name, m));
    reg.defineMotion(name, m);
  },
  DUETS: reg.duets,
  checkDuet: (name: string, d: MascotDuet) => reg.checkDuet(name, d),
  defineDuet(name: string, d: MascotDuet) {
    refuse(reg.checkDuet(name, d));
    reg.defineDuet(name, d);
  },
  unregisterMotion: (name: string) => reg.unregister(name),
  clearMotions: (keepPrefix = "__") => reg.clear(keepPrefix),
  packOrder,
  /** define a whole pack, bases first; a broken entry is left out and reported instead of stopping the page */
  loadMotions(js: MotionPack) {
    const { order, errors } = packOrder(js, (n) => !!reg.actions[n]);
    for (const k of order) {
      const item = js[k] as MascotMotion | MascotDuet;
      try {
        if ("tracks" in item && item.tracks) MM.defineDuet(k, item);
        else MM.defineMotion(k, item);
      } catch (e) {
        errors.push(String((e as Error).message || e));
      }
    }
    if (errors.length) console.warn(`motions left out:\n${errors.join("\n")}`);
    return errors;
  },
  /** motions.json + characters.json (the studio's saved cast: palette, guests); a missing characters.json is fine */
  async loadData() {
    const js = await fetch("motions.json").then((r) => r.json());
    try {
      const r = await fetch("characters.json");
      if (r.ok) MM.loadCharacters(await r.json());
    } catch {
      /* optional */
    }
    MM.loadMotions(js);
    return js;
  },
  duetPlace: (m: MascotInstance) => reg.duetPlace(m),
  duetContact: (name: string, A: MascotInstance, B: MascotInstance) => reg.duetContact(name, A, B),
  drawDuet: (A: MascotInstance, B: MascotInstance, draw: Parameters<MotionRegistry["drawDuet"]>[2], nameOrOrder?: string) =>
    reg.drawDuet(A, B, draw, nameOrOrder),
  motionEvents: (name: string, t0: number, t1: number) => motionEvents(reg.motions[name], t0, t1),
});
