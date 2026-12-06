/**
 * The mascot cast's worlds as route-B sets, drawn by タヌ Studio's own code (labsWorlds.ts):
 *
 *   set:village        ころころ村 (world.js)    { cam: 430, tod: 1, todTo: 1.8, todSpeed: 0.085, fullMoon: true, matsuri: true }
 *                      tod 0 = day, 1 = sunset, 2 = night; it eases from `tod` to `todTo` at `todSpeed` per second
 *                      from the moment `todTo` was set (scene start, or a cue).
 *   set:engawa         お月見 veranda (world3.js) { plate: 7, tray: 0, cloud1|cloud2|cloud3: true (a cue: blown away),
 *                                                clear: true (no clouds, full moon: a later scene of the night) }
 *                      the plate / the sanbō hold `plate` / `tray` dango (drag items add theirs on top); the moon
 *                      clears a third per blown cloud.
 *   set:moon_close     the moon close-up         { rabbit: 1 (fades in from the moment it is set) }
 *
 * Every value is a pure function of the scene clock and the cue timeline, so lessons and videos agree.
 * SET_LAYERS gives each set what the lab draws WITH the cast: props sorted by depth among the people (the
 * plate in front of the mascots sitting behind it) and the colour of the light on them (moonlight on the
 * engawa, the sunset in the village) — the painted set itself is never tinted.
 */
import type { SetState } from "../cues";
import { LABS } from "./labsWorlds";
import type { Ctx } from "./pixelKit";

const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const on = (v: unknown): boolean => v === true || (typeof v === "number" && v > 0);

/** time of day: from `tod` toward `todTo` at `todSpeed` / s since `todTo` was set */
export function todAt(st: SetState): number {
  const from = num(st.values.tod, 0);
  const to = num(st.values.todTo, from);
  const speed = num(st.values.todSpeed, 0.1);
  const elapsed = Math.max(0, st.t - (st.since.todTo ?? 0));
  return from + Math.sign(to - from) * Math.min(Math.abs(to - from), speed * elapsed);
}

const CLOUD_KEYS = ["cloud1", "cloud2", "cloud3"] as const;

/** the clouds over the moon: a blown cloud flies off up-right and fades (world3 / tsukimi physics) */
export function engawaSky(st: SetState): { moonClear: number; clouds: { off: number; a: number }[] } {
  // `clear: true`: the clouds went earlier (a later scene of the same night)
  if (on(st.values.clear)) return { moonClear: 1, clouds: CLOUD_KEYS.map(() => ({ off: 400, a: 0 })) };
  let moonClear = 0;
  const clouds = CLOUD_KEYS.map((k) => {
    if (!on(st.values[k])) return { off: 0, a: 1 };
    const dt = Math.max(0, st.t - (st.since[k] ?? 0));
    moonClear += (1 - Math.exp(-1.6 * dt)) / 3;
    return { off: 40 * dt + 55 * dt * dt, a: Math.max(0, 1 - 0.9 * dt) };
  });
  return { moonClear, clouds };
}

/**
 * Fireflies over the garden, behind the cast: the lab's particles (tsukimi_src.js `step`: one every 16 frames at
 * 60 fps, 4-6 s of life, rising 2 px/s; drawn like demo.js `firefly`) as a pure function of the scene time.
 */
export function drawGardenFireflies(c: Ctx, t: number, baseY: number): void {
  const H = LABS.hash;
  const last = Math.floor(t * 60);
  for (let f = Math.max(0, Math.floor((t - 6) * 60)); f <= last; f++) {
    if (f % 16) continue;
    const age = t - f / 60;
    if (age < 0 || age >= 4 + H(f) * 2) continue;
    const x = Math.round(70 + H(f) * 250), y = Math.round(baseY + H(f * 2.3) * 28 - 2 * age);
    const fx = x + Math.round(Math.sin(age * 1.3 + f) * 6), fy = y + Math.round(Math.sin(age * 2.1 + f * 2) * 3);
    const lit = 0.5 + 0.5 * Math.sin(age * 4 + f);
    const g = c.createRadialGradient(fx + 0.5, fy + 0.5, 0, fx + 0.5, fy + 0.5, 6);
    g.addColorStop(0, `rgba(220,255,140,${0.55 * lit})`);
    g.addColorStop(1, "rgba(220,255,140,0)");
    c.fillStyle = g;
    c.fillRect(fx - 6, fy - 6, 13, 13);
    c.fillStyle = lit > 0.3 ? "#f4ffb0" : "#b8d870";
    c.fillRect(fx, fy, 1, 1);
  }
}

export const TSUKIMI_SETS: Record<string, (c: Ctx, st: SetState) => void> = {
  village: (c, st) => {
    const cam = num(st.values.cam, 430);
    const tod = todAt(st);
    LABS.drawWorld(c, cam, st.t, tod, { shake: 0, fruitsOn: LABS.FRUITS.map(() => true), fullMoon: on(st.values.fullMoon), matsuri: on(st.values.matsuri) });
    if (tod > 1.4) drawGardenFireflies(c, st.t, 120);
    LABS.drawForeground(c, cam, st.t, tod);
  },
  engawa: (c, st) => {
    LABS.drawEngawa(c, st.t, engawaSky(st));
    if (num(st.values.overcast, 0) < 0.5) drawGardenFireflies(c, st.t, 132);
  },
  moon_close: (c, st) => {
    const since = st.since.rabbit;
    const target = num(st.values.rabbit, 0);
    // eases in like the lab (rate 1.4 / s) from the moment it was set
    const rabbit = since === undefined ? target : target * (1 - Math.exp(-1.4 * Math.max(0, st.t - since)));
    LABS.drawMoonClose(c, st.t, { rabbit });
  },
};

export interface SetProp {
  /** depth: drawn among the people by their feet y */
  y: number;
  draw(c: Ctx): void;
  /** where it may paint [x0, y0, x1, y1] (the light is applied only over the cast and props) */
  box: [number, number, number, number];
}
export interface CastLight {
  /** multiply colour over the people and props (alpha kept) */
  rgb: [number, number, number];
  /** a soft warm light on them (the shoji lamplight): x, y, radius, "r,g,b", alpha */
  warm?: [number, number, number, string, number];
}
export interface SetLayers {
  props?(st: SetState): SetProp[];
  castLight?(st: SetState): CastLight | null;
}

export const TSUKIMI_LAYERS: Record<string, SetLayers> = {
  village: {
    castLight: (st) => {
      const tod = todAt(st);
      const k = Math.min(1, tod), n = Math.max(0, tod - 1);
      return { rgb: [255 - 10 * k - 120 * n, 255 - 50 * k - 95 * n, 255 - 85 * k - 10 * n] };
    },
  },
  engawa: {
    props: (st) => {
      const E = LABS.ENGAWA;
      const [vx, vy] = E.vase, [px, py] = E.plate, [tx, ty] = E.tray;
      return [
        { y: vy, draw: (c) => LABS.drawSusukiVase(c, vx, vy, st.t), box: [vx - 20, vy - 82, vx + 20, vy + 4] },
        { y: py, draw: (c) => LABS.drawPlate(c, px, py, num(st.values.plate, 7)), box: [px - 19, py - 22, px + 19, py + 4] },
        { y: ty, draw: (c) => void LABS.drawSanbo(c, tx, ty, num(st.values.tray, 0)), box: [tx - 18, ty - 42, tx + 18, ty + 4] },
      ];
    },
    castLight: (st) => {
      const clear = engawaSky(st).moonClear;
      return { rgb: [206 + 18 * clear, 212 + 16 * clear, 246], warm: [26, 168, 120, "255,196,120", 0.3] };
    },
  },
};

/** Where the dango go: centre of the k-th slot of the sanbō / the plate (frame px), for drag items. */
export const tsukimiSlots = () => {
  const E = LABS.ENGAWA;
  const top = E.tray[1] - 15;
  return {
    tray: LABS.TRAY_SLOTS.map(([dx, dy]) => [E.tray[0] + dx, top + dy] as [number, number]),
    plate: LABS.PLATE_SLOTS.map(([dx, dy]) => [E.plate[0] + dx, E.plate[1] + dy] as [number, number]),
  };
};
