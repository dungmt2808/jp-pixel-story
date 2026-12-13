import type { StoryData } from "../types/story";

/**
 * What a lesson is made of, as the MP4 exporter's timeline needs it (exporter/lib/lessonTimeline.mjs): each scene's
 * id and title, the ids of its lines in order, its mini-game and the lines the game says (one per step, after it).
 * The page publishes it as `window.__JP_OUTLINE__` so the timeline is of the lesson the player played (a package, a
 * Studio draft), never of a copy read elsewhere.
 */
export interface OutlineScene {
  id: string;
  title: string;
  lines: string[];
  game: { type: string; hint: string } | null;
  /** what a tap spot or a drag card says as the learner finds or places it, stepLines, then doneLine and doneLines */
  gameLines: string[];
}

export interface StoryOutline {
  id: string;
  scenes: OutlineScene[];
  /**
   * Every character the lesson can show (its titles and its scenes: lines, furigana, labels, games, cards), once
   * each: the exporter loads the web fonts' slices for them before the first frame (export_video.mjs loadWebFonts) —
   * a slice fetched the first time a glyph is drawn arrives in real time, not on the recording's clock.
   */
  glyphs: string;
}

/** the characters of every string in `value`, once each, in the order first met */
export function glyphsOf(value: unknown): string {
  const seen = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") for (const ch of v) seen.add(ch);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  return [...seen].join("");
}

export function storyOutline(
  story: Pick<StoryData, "id" | "scenes"> & Partial<Pick<StoryData, "titleJa" | "titleVi">>
): StoryOutline {
  return {
    id: story.id,
    glyphs: glyphsOf([story.titleJa, story.titleVi, story.scenes]),
    scenes: story.scenes.map((s, i) => {
      const inter = s.interaction;
      const gameLines = inter
        ? [
            // a spot's / a card's own line is the game's too (counting ひとつ, ふたつ … read "other" on the timeline)
            ...(inter.spots ?? []).flatMap((sp) => (sp.line ? [sp.line] : [])),
            ...(inter.items ?? []).flatMap((it) => (it.line ? [it.line] : [])),
            ...(inter.stepLines ?? []),
            ...(inter.doneLine ? [inter.doneLine] : []),
            ...(inter.doneLines ?? []),
          ].map((l) => l.id)
        : [];
      return {
        id: s.id,
        title: s.bannerTitle ?? s.titleCard?.title ?? `Cảnh ${i + 1}`,
        lines: (s.lines ?? []).map((l) => l.id),
        game: inter ? { type: inter.type, hint: inter.hint ?? "" } : null,
        gameLines,
      };
    }),
  };
}
