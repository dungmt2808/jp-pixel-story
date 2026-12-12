/**
 * The web app's default mascot registries: the cast and the motions every lesson draws with, started with タヌ Studio's
 * shared pack (labs/mascot-motion/motions.json + characters.json, bundled: sharedPack.ts). Kept out of cast.ts so that
 * the lab build of the core (labsMM.ts → labs/mascot-motion/mm_core.js) carries no copy of the studio's data: the lab
 * pages load motions.json / characters.json themselves (MM.loadData).
 */
import { BUILTIN_ACTIONS, MascotCastRegistry, applyReach } from "./cast";
import { MotionRegistry } from "./keyframes";
import { installMascotPacks } from "./sharedPack";
import type { DrawMascotOptions, MascotContext2D, MascotInstance } from "./types";

export const defaultMascotCast = new MascotCastRegistry();
export const defaultMotionRegistry = new MotionRegistry(BUILTIN_ACTIONS, applyReach);
// the default registries start with タヌ Studio's shared pack (labs/mascot-motion), see sharedPack.ts
installMascotPacks(defaultMotionRegistry, defaultMascotCast);

let storyPacksOwner: object | null = null;

/**
 * A stage puts its story's motions and guests into the default registries (the people and actors it draws read them).
 * `owner` is that stage (any object it keeps): releasing puts the shared pack back only while it is still the last
 * stage that claimed — a stage leaving after another one claimed (a story switch, a second stage) used to wipe the
 * other's motions, which then idled.
 */
export function claimStoryPacks(owner: object, story: { mascotMotions?: unknown; mascotCast?: unknown }): void {
  installMascotPacks(defaultMotionRegistry, defaultMascotCast, story);
  storyPacksOwner = owner;
}

export function releaseStoryPacks(owner: object): void {
  if (storyPacksOwner !== owner) return;
  installMascotPacks(defaultMotionRegistry, defaultMascotCast);
  storyPacksOwner = null;
}

export const makeMascot = (
  key: string,
  x: number,
  y: number,
  opts?: { s?: number; facing?: 1 | -1; action?: string; seed?: number; costume?: string; costumeOpts?: { kasa?: boolean } }
) => defaultMascotCast.makeMascot(key, x, y, opts);

export const updatePose = (m: MascotInstance, time: number, motionReg: MotionRegistry = defaultMotionRegistry) =>
  defaultMascotCast.updatePose(m, time, motionReg);

export const drawMascot = (ctx: MascotContext2D, m: MascotInstance, opts?: DrawMascotOptions) =>
  defaultMascotCast.drawMascot(ctx, m, opts);

export const clearRasterCache = () => defaultMascotCast.clearRasterCache();
export const rasterCacheStats = () => defaultMascotCast.rasterCacheStats();
