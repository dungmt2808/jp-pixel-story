import { logStoryEvent } from "../engine/stageRuntime";
import { retroAudio } from "./chiptune";
import { uiSoundUrl, type UiSoundName } from "./themes";

/**
 * One of the stage's own sounds (a tap found, an item grabbed or placed, a scene change, the game's fanfare, the
 * outro chime): logged as an `sfx` event so the MP4 mixes `/audio/sfx/ui_<name>.wav` at that moment, and played
 * live from the same tones unless the page is recording.
 */
export function playStageSound(name: UiSoundName, stageStartMs: number, recordMode: boolean): void {
  logStoryEvent({ type: "sfx", audioUrl: uiSoundUrl(name), lineId: `ui:${name}` }, stageStartMs);
  if (!recordMode) retroAudio.playUi(name);
}
