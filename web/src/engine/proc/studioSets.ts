/**
 * The rest of タヌ Studio's backdrops as route-B sets, so a scene staged in the Studio's Scene tab
 * (labs/mascot-motion/scenes.json, BACKDROPS in studio.js) plays in a lesson as it was staged, drawn by the
 * same lab code (world.js close-up, world2.js snowfield / farmhouse / theatre, props.js pond):
 *
 *   set:plain    a plain meadow (the Studio's "Trơn")
 *   set:snow     { cam: 200, night: 0..1 }
 *   set:house    { fusuma: 0..1, door: 0..1 }  the farmhouse inside at night, lit by the hearth
 *   set:stage    { curtain: 0..1 }             the theatre; curtains closed (0) to open (1), a cue opens them over 1.8 s
 *   set:pond     the fishing pond and the pier
 *   set:closeup  { tod: 0..2 }
 *
 * What the Studio draws over its cast (falling snow, the hearth light, the curtains) is a prop deeper than
 * anyone, so it covers the cast here too. Pure functions of the scene clock and the set values.
 */
import type { SetState } from "../cues";
import { LABS } from "./labsWorlds";
import type { Ctx } from "./pixelKit";
import type { SetLayers, SetProp } from "./tsukimi";

const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** a 0..1 set value a cue changed, eased from what it was over `sec` (curtains open, they do not jump) */
export const easedValue = (st: SetState, key: string, d: number, sec: number): number => {
  const v = clamp01(num(st.values[key], d));
  const since = st.since[key];
  if (since === undefined) return v;
  const from = clamp01(num(st.prev[key], d));
  const u = Math.max(0, Math.min(1, (st.t - since) / sec));
  return from + (v - from) * u * u * (3 - 2 * u);
};
const house = (st: SetState) => ({ doorOpen: clamp01(num(st.values.door, 0)), fusumaOpen: clamp01(num(st.values.fusuma, 0)), cloth: 0, weaving: 0 });

/** drawn after every person (feet are never this deep) over the whole frame */
const FRONT = 10_000;
const front = (draw: (c: Ctx) => void): SetProp => ({ y: FRONT, draw, box: [0, 0, 320, 200] });

export const STUDIO_SETS: Record<string, (c: Ctx, st: SetState) => void> = {
  plain: (c) => {
    c.fillStyle = "#d7ebd9";
    c.fillRect(0, 0, 320, 200);
    c.fillStyle = "#bcd9a6";
    c.fillRect(0, 150, 320, 50);
    c.fillStyle = "#a3c98b";
    c.fillRect(0, 150, 320, 2);
  },
  snow: (c, st) =>
    LABS.drawSnowfield(c, num(st.values.cam, 200), st.t, { night: clamp01(num(st.values.night, 0)), footprints: [], trapOpen: 0, trapShake: 0 }),
  house: (c, st) => {
    const s = house(st);
    LABS.drawHouse(c, st.t, s);
    LABS.drawFusuma(c, st.t, s);
    LABS.drawHearth(c, st.t, s);
  },
  stage: (c, st) => LABS.drawStageSet(c, st.t),
  pond: (c, st) => {
    LABS.drawPond(c, st.t);
    LABS.drawPier(c, st.t);
  },
  closeup: (c, st) => LABS.drawCloseup(c, st.t, num(st.values.tod, 0)),
};

export const STUDIO_LAYERS: Record<string, SetLayers> = {
  snow: { props: (st) => [front((c) => LABS.drawSnowFront(c, num(st.values.cam, 200), st.t, { night: clamp01(num(st.values.night, 0)) }))] },
  house: { props: (st) => [front((c) => LABS.houseLight(c, st.t))] },
  stage: { props: (st) => [front((c) => LABS.drawCurtains(c, st.t, easedValue(st, "curtain", 1, 1.8)))] },
};

/** where the Studio's backdrops put the feet (BACKDROPS[..].feet): a staged scene keeps its people on the ground */
export const STUDIO_FEET: Record<string, number> = { plain: 182, snow: LABS.SNOW_GROUND, house: 190, stage: 192, pond: 151, closeup: 196 };
