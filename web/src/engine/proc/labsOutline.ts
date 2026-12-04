/**
 * props.js (the pond, the rod, the bobber) reads the cast's outline colour when it loads; in the lab mascots.js
 * sets it first. The app draws the cast with its TS port (engine/mascot/cast.ts), so the colour is lent here,
 * between world2.js and props.js (labsWorlds.ts imports them in that order).
 */
import { OUTLINE } from "../mascot/cast";

const w = (globalThis as { window?: { MM?: Record<string, unknown> } }).window;
if (w) {
  w.MM = w.MM || {};
  if (w.MM.OUTLINE === undefined) w.MM.OUTLINE = OUTLINE;
}
