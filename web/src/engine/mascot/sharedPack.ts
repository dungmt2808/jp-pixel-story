/**
 * The shared mascot data every lesson gets: タヌ Studio's own files (labs/mascot-motion/motions.json and
 * characters.json), bundled at build time so the motions the studio saves — count_up, sob, write_letter,
 * hug_duet… — play in any story without copying them into story.json. A story's `mascotMotions` /
 * `mascotCast` add to (and may override) this pack.
 */
import sharedCharacters from "../../../../labs/mascot-motion/characters.json";
import sharedMotions from "../../../../labs/mascot-motion/motions.json";
import type { MascotCastRegistry } from "./cast";
import type { MotionRegistry } from "./keyframes";
import type { CharacterPack, MotionPack } from "./types";

export const SHARED_MOTIONS = sharedMotions as unknown as MotionPack;

/** characters.json writes `[]` for an empty palette / guest list: normalise to objects. */
export const SHARED_CAST: CharacterPack = {
  palette: Array.isArray(sharedCharacters.palette) ? {} : (sharedCharacters.palette as Record<string, string>),
  guests: Array.isArray(sharedCharacters.guests) ? {} : (sharedCharacters.guests as CharacterPack["guests"]),
};

/** Motions = the shared pack + the story's own; characters = the shared cast + the story's palette / guests. */
export function installMascotPacks(
  reg: MotionRegistry,
  cast: MascotCastRegistry,
  story: { mascotMotions?: unknown; mascotCast?: unknown } = {}
): void {
  reg.clear();
  reg.loadPack(SHARED_MOTIONS);
  if (story.mascotMotions) reg.loadPack(story.mascotMotions as MotionPack);
  const own = (story.mascotCast ?? {}) as CharacterPack;
  cast.loadCharacters({
    palette: { ...(SHARED_CAST.palette ?? {}), ...(own.palette ?? {}) },
    guests: { ...(SHARED_CAST.guests ?? {}), ...(own.guests ?? {}) },
  });
}
