/** Registry of code-drawn sets (`backdrop: "set:<name>"`). Add a new world here once. */
import type { SetState } from "../cues";
import { KONBINI_SETS } from "./konbini";
import type { Ctx } from "./pixelKit";
import { SHIBUYA_SETS } from "./shibuya";
import { STUDIO_LAYERS, STUDIO_SETS } from "./studioSets";
import { TSUKIMI_LAYERS, TSUKIMI_SETS, type SetLayers } from "./tsukimi";

export const PROC_SETS: Record<string, (c: Ctx, st: SetState) => void> = {
  ...SHIBUYA_SETS,
  ...KONBINI_SETS,
  ...TSUKIMI_SETS,
  ...STUDIO_SETS,
};

/** What a set draws WITH its people: props sorted among them by depth, the light on them (tsukimi.ts). */
export const PROC_SET_LAYERS: Record<string, SetLayers> = {
  ...TSUKIMI_LAYERS,
  ...STUDIO_LAYERS,
};
export type { CastLight, SetLayers, SetProp } from "./tsukimi";
