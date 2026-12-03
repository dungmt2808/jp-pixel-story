/**
 * タヌ Studio's code-drawn worlds, used AS IS by the lessons: labs/mascot-motion/world.js (the ころころ村
 * village: parallax sky, mountain, rice fields, kaki tree, time of day) and world3.js (お月見: the engawa
 * on the night of the full moon, the moon close-up with the rabbit, dango / sanbō / plate / susuki).
 * One source for the episodes, the studio and the lessons — no ported copy to drift. Both files are pure
 * functions of (time, state), so lessons and exported videos stay deterministic.
 */
import { LENT_WINDOW } from "./labsWindow";
import "../../../../labs/mascot-motion/world.js";
import "../../../../labs/mascot-motion/world3.js";
import type { Ctx } from "./pixelKit";

type XY = [number, number];
export interface LabsWorlds {
  FEET: number;
  hash(n: number): number;
  FRUITS: XY[];
  drawWorld(c: Ctx, cam: number, t: number, tod: number, state: { shake: number; fruitsOn: boolean[]; fullMoon?: boolean }): void;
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
  rabbitBeat(t: number): number;
  rabbitHit(t0: number, t1: number): boolean;
}

const g = globalThis as { window?: { MM?: unknown } };
export const LABS = g.window!.MM as LabsWorlds;
if (LENT_WINDOW) delete g.window;
