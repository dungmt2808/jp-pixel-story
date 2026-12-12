/**
 * タヌ Studio's code-drawn worlds, used AS IS by the lessons: labs/mascot-motion/world.js (the ころころ村
 * village: parallax sky, mountain, rice fields, kaki tree, time of day; the close-up), world3.js (お月見: the
 * engawa on the night of the full moon, the moon close-up with the rabbit, dango / sanbō / plate / susuki),
 * world2.js (the snowfield, the farmhouse inside, the theatre stage) and props.js (the fishing pond).
 * One source for the episodes, the studio and the lessons — no ported copy to drift. They are ES modules, pure
 * functions of (time, state), so lessons and exported videos stay deterministic; they import nothing of the lab's
 * mascot core (props.js takes the cast's outline colour from mm_outline.js, the build of ../mascot/outline.ts).
 */
import * as world from "../../../../labs/mascot-motion/world.js";
import * as world2 from "../../../../labs/mascot-motion/world2.js";
import * as world3 from "../../../../labs/mascot-motion/world3.js";
import * as props from "../../../../labs/mascot-motion/props.js";
import type { Ctx } from "./pixelKit";

type XY = [number, number];
export interface Bobber { x: number; y: number; state: "hang" | "fly" | "float"; landed?: number }
export interface HouseState { doorOpen: number; fusumaOpen: number; cloth: number; weaving: number }
export interface LabsWorlds {
  FEET: number;
  hash(n: number): number;
  FRUITS: XY[];
  drawWorld(c: Ctx, cam: number, t: number, tod: number, state: { shake: number; fruitsOn: boolean[]; fullMoon?: boolean; matsuri?: boolean }): void;
  drawForeground(c: Ctx, cam: number, t: number, tod: number): void;
  ENGAWA: { floor: number; moon: XY; moonR: number; plate: XY; tray: XY; vase: XY };
  TSUKI_CLOUDS: [number, number, number][];
  TRAY_SLOTS: XY[];
  PLATE_SLOTS: XY[];
  MOON_CLOSE: { ears: XY; usuFoot: XY; moon: [number, number, number] };
  drawEngawa(c: Ctx, t: number, st: { moonClear?: number; clouds?: { off: number; a: number }[]; overcast?: number }): void;
  drawMoonClose(c: Ctx, t: number, st: { rabbit?: number }): void;
  drawDango(c: Ctx, x: number, y: number, r?: number): void;
  drawSanbo(c: Ctx, x: number, y: number, n: number): number;
  drawPlate(c: Ctx, x: number, y: number, n: number): void;
  drawSusukiVase(c: Ctx, x: number, y: number, t: number): void;
  drawCloseup(c: Ctx, t: number, tod: number): void;
  SNOW_GROUND: number;
  drawSnowfield(c: Ctx, cam: number, t: number, st: { night: number; footprints: unknown[]; trapOpen: number; trapShake: number }): void;
  drawSnowFront(c: Ctx, cam: number, t: number, st: { night: number }): void;
  drawHouse(c: Ctx, t: number, st: HouseState): void;
  drawFusuma(c: Ctx, t: number, st: HouseState): void;
  drawHearth(c: Ctx, t: number, st: HouseState): void;
  houseLight(c: Ctx, t: number): void;
  drawStageSet(c: Ctx, t: number): void;
  drawCurtains(c: Ctx, t: number, open: number): void;
  drawPond(c: Ctx, t: number): void;
  drawPier(c: Ctx, t: number): void;
  drawRod(c: Ctx, hand: XY, facing: number, a: number, bend: number, s: number): XY;
  drawBobber(c: Ctx, x: number, y: number, sink?: number): void;
  CAST_HANG: number;
  bobberAt(tip: XY, release: { at: number; from: XY } | null, t: number, water: number, dir?: number): Bobber;
  drawCastLine(c: Ctx, tip: XY, bob: Bobber): void;
  HEARTS_SEC: number;
  drawHeartsAt(c: Ctx, x: number, y: number, age: number): void;
  rabbitBeat(t: number): number;
  rabbitHit(t0: number, t1: number): boolean;
}

export const LABS = { ...world, ...world2, ...world3, ...props } as unknown as LabsWorlds;
