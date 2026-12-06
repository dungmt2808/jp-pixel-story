/**
 * Sung lines: a song is ONE clip (voices + band, `art-src/youbi-uta/song.py`), so its captions follow the clip
 * instead of the line list. `line.lyrics` = [{ at, jaRuby, vi, speakerLabel?, telop? }]: each shows from `at`
 * seconds into the clip until the next. The clock is the one the mouths use (the playing clip's own time; the
 * virtual clock when recording), so captions, lip sync and voice stay together, paused or at any speed.
 */
import type { DialogueLine, LyricCue } from "../types/story";

/** Index of the lyric shown `age` seconds into the clip; -1 before the first one (or no lyrics). */
export function lyricIndexAt(lyrics: LyricCue[] | undefined, age: number): number {
  if (!lyrics?.length) return -1;
  let idx = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (lyrics[i].at <= age + 1e-6) idx = i;
    else break;
  }
  return idx;
}

/**
 * The line as the caption bar shows it while lyric `idx` is sung (its words, singer and telop) — or, with `cues`, while
 * that part of a long spoken line is said (engine/captionPages.ts).
 */
export function lineAtLyric(line: DialogueLine, idx: number, cues: LyricCue[] | undefined = line.lyrics): DialogueLine {
  const cue = idx >= 0 ? cues?.[idx] : undefined;
  if (!cue) return line;
  return {
    ...line,
    jaRuby: cue.jaRuby,
    vi: cue.vi,
    speakerLabel: cue.speakerLabel ?? line.speakerLabel,
    telop: cue.telop ?? line.telop,
  };
}

/** Does this line show a telop at some point (its own or a lyric's)? */
export const hasTelop = (line: DialogueLine | null | undefined): boolean =>
  !!line && (!!line.telop || !!line.lyrics?.some((l) => !!l.telop));
