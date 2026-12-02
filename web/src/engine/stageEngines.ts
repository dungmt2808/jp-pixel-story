import type { StageEngine, StoryData } from "../types/story";

/** Route stories to the unified data-driven `cinema` engine; flag pre-cinema stories as `legacy`. */
export function resolveStageEngine(story: Pick<StoryData, "engine" | "scenes">): StageEngine {
  if (story.engine === "cinema") return "cinema";
  const first = story.scenes[0]?.type ?? "";
  if (!story.engine && first.startsWith("cinema_")) return "cinema";
  return "legacy";
}

export function isSupportedStageEngine(story: Pick<StoryData, "engine" | "scenes">): boolean {
  return resolveStageEngine(story) === "cinema";
}
