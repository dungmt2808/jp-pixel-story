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
  /** stepLines, then doneLine and doneLines */
  gameLines: string[];
}

export interface StoryOutline {
  id: string;
  scenes: OutlineScene[];
}

export function storyOutline(story: Pick<StoryData, "id" | "scenes">): StoryOutline {
  return {
    id: story.id,
    scenes: story.scenes.map((s, i) => {
      const inter = s.interaction;
      const gameLines = inter
        ? [...(inter.stepLines ?? []), ...(inter.doneLine ? [inter.doneLine] : []), ...(inter.doneLines ?? [])].map((l) => l.id)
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
