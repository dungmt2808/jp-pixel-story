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

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** characters.json as the studio writes it (`[]` for an empty palette / guest list) → a CharacterPack */
function castPack(v: unknown): CharacterPack {
  const o = isObject(v) ? v : {};
  return {
    palette: isObject(o.palette) ? (o.palette as Record<string, string>) : {},
    guests: isObject(o.guests) ? (o.guests as CharacterPack["guests"]) : {},
  };
}

let shared: { motions: MotionPack; cast: CharacterPack } = { motions: SHARED_MOTIONS, cast: SHARED_CAST };

/**
 * タヌ Studio's lesson preview (`?preview=studio`) hands the app its UNSAVED motions.json / characters.json: they
 * stand in for the bundled ones (a motion edited, added or deleted in the studio plays that way in the preview).
 * Called with nothing, the bundled pack is back. Takes effect at the next installMascotPacks.
 */
export function setSharedMascotPack(motions?: unknown, characters?: unknown): void {
  shared = {
    motions: isObject(motions) ? (motions as MotionPack) : SHARED_MOTIONS,
    cast: characters === undefined ? SHARED_CAST : castPack(characters),
  };
}

/** Motions = the shared pack + the story's own; characters = the shared cast + the story's palette / guests. */
export function installMascotPacks(
  reg: MotionRegistry,
  cast: MascotCastRegistry,
  story: { mascotMotions?: unknown; mascotCast?: unknown } = {}
): void {
  reg.clear();
  reg.loadPack(shared.motions);
  if (isObject(story.mascotMotions)) reg.loadPack(story.mascotMotions as MotionPack);
  const own = castPack(story.mascotCast);
  cast.loadCharacters({
    palette: { ...(shared.cast.palette ?? {}), ...(own.palette ?? {}) },
    guests: { ...(shared.cast.guests ?? {}), ...(own.guests ?? {}) },
  });
}
