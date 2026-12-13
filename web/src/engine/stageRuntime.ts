import { parseRuby } from "../utils/ruby";
import { karaokeOf, type KaraokeSeg } from "./karaoke";
import { notifyEmbed } from "../utils/embed";

/**
 * Pure (DOM-free) helpers shared by every interactive stage.
 * Kept separate from the React hook so they can be unit-tested in Node.
 */

/** What a line shows as its caption, for subtitles (the exporter's SRT / VTT): words with their furigana, the
 *  translation, who speaks, and a song's lyric cues (seconds into the clip). */
export interface LineCaption {
  ja: { t: string; r?: string }[];
  vi: string;
  speaker?: string;
  /** karaoke: per `ja` segment, when each character of its words starts being said (s into the clip) */
  kara?: number[][];
  lyrics?: { at: number; ja: { t: string; r?: string }[]; vi: string; speaker?: string; kara?: number[][] }[];
}

const karaOf = (segs: KaraokeSeg[] | null): { kara?: number[][] } =>
  segs ? { kara: segs.map((s) => s.base.map((t) => Math.round(t * 1000) / 1000)) } : {};

export interface StoryEvent {
  /** ms since the stage mounted (legacy field). */
  timeMs: number;
  /** Raw `performance.now()` when the event happened (the exporter aligns audio with this). */
  perfMs: number;
  type: "voice" | "scene" | "done" | "sfx" | "bgm" | "phase";
  /** "phase" events: the scene's mini-game starts ("interact") or is completed ("done"): the lesson timeline's games */
  phase?: "interact" | "done";
  audioUrl?: string;
  /** "bgm" events: theme that plays from now on (exporter renders it into the MP4). */
  theme?: string;
  durationSec?: number;
  lineId?: string;
  sceneIdx?: number;
  /** "voice" events: the line's caption (captionOf), so a video's subtitles are what the player showed */
  caption?: LineCaption;
}

/**
 * The music around a line. A sung line (`lyrics`: lesson_song, ♪ Bài hát) is one clip with its own band, so the scene's
 * BGM rests while it plays and comes back after it — two musics at once clashed (koto under a ukulele song). A line that
 * names its own `bgm` keeps that choice. `playing`: the theme playing as the line starts. Returns the theme to switch to
 * as the line starts and after it ends (null: no change).
 */
export function bgmAroundLine(
  line: { bgm?: string; lyrics?: unknown[] } | null | undefined,
  playing: string | null
): { during: string | null; after: string | null } {
  if (!line || line.bgm || !Array.isArray(line.lyrics) || !line.lyrics.length || !playing || playing === "none") {
    return { during: null, after: null };
  }
  return { during: "none", after: playing };
}

/** The caption of a line as subtitles need it (jaRuby in segments, a song's lyrics with their times). */
export function captionOf(line: {
  jaRuby?: string | { t: string; r?: string }[];
  vi?: string;
  speakerLabel?: string;
  mouth?: string;
  moras?: string;
  lyrics?: { at: number; jaRuby: string | { t: string; r?: string }[]; vi: string; speakerLabel?: string }[];
}): LineCaption {
  const cap: LineCaption = { ja: parseRuby(line.jaRuby ?? ""), vi: line.vi ?? "" };
  if (line.speakerLabel) cap.speaker = line.speakerLabel;
  if (Array.isArray(line.lyrics) && line.lyrics.length) {
    const lyrics = [...line.lyrics].sort((a, b) => a.at - b.at);
    cap.lyrics = lyrics.map((l, k) => ({
      at: l.at,
      ja: parseRuby(l.jaRuby ?? ""),
      vi: l.vi ?? "",
      ...(l.speakerLabel ?? line.speakerLabel ? { speaker: l.speakerLabel ?? line.speakerLabel } : {}),
      ...karaOf(karaokeOf(l.jaRuby, line, [l.at, lyrics[k + 1]?.at ?? Infinity])),
    }));
  } else Object.assign(cap, karaOf(karaokeOf(cap.ja, line)));
  return cap;
}

declare global {
  interface Window {
    __JP_STORY_EVENTS__?: StoryEvent[];
    __JP_STORY_DONE__?: boolean;
    __JP_STAGE_READY__?: boolean;
    __JP_RECORD__?: boolean;
    /** Opt-in perf probe (tests set it to {frames: 0, drawMs: 0}): time spent drawing the frame. */
    __JP_PERF__?: { frames: number; drawMs: number };
    /** Opt-in lip-sync probe (tests set it to {frames: 0}): the clip time the mouths were drawn at, per frame. */
    __JP_LIP_PROBE__?: { frames: number; age?: number; line?: string | null; lineAge?: number; stageT?: number };
  }
}

/**
 * Deterministic recording mode (`?record=1`), used by the MP4 exporter together with a virtual
 * clock: voice clips are NOT played through the browser; the stage waits exactly `durationSec`
 * so timing never depends on autoplay policies or audio decoding speed.
 */
export function isRecordMode(search: string = typeof window !== "undefined" ? window.location.search : ""): boolean {
  if (typeof window !== "undefined" && window.__JP_RECORD__) return true;
  const v = new URLSearchParams(search).get("record");
  return v === "1" || v === "true";
}

/**
 * How long a voice line occupies the timeline when the clip cannot be (or is not) played:
 * always the real clip duration, never an arbitrary constant (the old 2 s fallback made
 * scenes advance while 9-15 s clips were still "speaking").
 */
export function voiceHoldMs(durationSec: number | undefined, minMs = 1200): number {
  const ms = Math.round((durationSec ?? 2.5) * 1000);
  return Math.max(minMs, ms);
}

/**
 * Where the current voice line is, in CLIP seconds (the time base of its `mouth` marks): the lip-sync clock.
 * Wall time since the line started was wrong twice: it kept running while the player was paused (the mouth went on
 * talking over a silent, frozen stage) and ignored the playback rate (at 1.25x the clip ends while the marks are at
 * 80 %). This clock stops while paused and runs at the playback rate; while the clip itself is playing, its
 * `currentTime` is the truth (`age(now, audioTime)`), which also covers buffering stalls.
 */
export class VoiceClock {
  private base = 0;
  private since = 0;
  private rate = 1;
  private running = false;

  /** a new line starts now (`paused`: it waits for the player) */
  start(now: number, rate: number, paused: boolean): void {
    this.base = 0;
    this.since = now;
    this.rate = rate;
    this.running = !paused;
  }

  pause(now: number): void {
    if (!this.running) return;
    this.base += ((now - this.since) / 1000) * this.rate;
    this.running = false;
  }

  resume(now: number): void {
    if (this.running) return;
    this.since = now;
    this.running = true;
  }

  setRate(now: number, rate: number): void {
    if (this.running) {
      this.base += ((now - this.since) / 1000) * this.rate;
      this.since = now;
    }
    this.rate = rate;
  }

  /** clip seconds at `now`; `audioTime`: the playing clip's currentTime when there is one */
  age(now: number, audioTime?: number | null): number {
    if (typeof audioTime === "number" && Number.isFinite(audioTime) && audioTime > 0) return audioTime;
    return Math.max(0, this.base + (this.running ? ((now - this.since) / 1000) * this.rate : 0));
  }
}

/**
 * The two clocks a stage frame draws with besides the scene clock, from the page clock (`now`, ms):
 * - `t` (seconds) for the backdrop, the weather and the props: it stands still while the player is paused (rain and
 *   petals used to go on falling over a paused lesson);
 * - `lineShift` (ms): how far to move the current line's start this frame so its age — emotes, camera moves, actions
 *   on the line — stands still while paused and runs at the playback rate (at 0.75x a camera move used to end while
 *   the slower voice still had a quarter to go).
 * Recording never pauses and plays at 1x: there `t` is the page clock and the shift is 0.
 */
export class FrameClock {
  private prev = 0;
  private held = 0;

  tick(now: number, paused: boolean, rate = 1): { t: number; lineShift: number } {
    const step = this.prev ? Math.max(0, now - this.prev) : 0;
    this.prev = now;
    if (paused) this.held += step;
    return { t: (now - this.held) / 1000, lineShift: step * (1 - (paused ? 0 : rate)) };
  }
}

export function logStoryEvent(
  ev: Omit<StoryEvent, "timeMs" | "perfMs">,
  stageStartMs: number,
  now: number = performance.now()
): StoryEvent {
  const full: StoryEvent = { ...ev, timeMs: Math.round(now - stageStartMs), perfMs: now };
  if (typeof window !== "undefined") {
    if (!window.__JP_STORY_EVENTS__) window.__JP_STORY_EVENTS__ = [];
    window.__JP_STORY_EVENTS__.push(full);
    // the page round <jp-lesson> hears where the lesson is (utils/embed.ts)
    if (ev.type === "scene" && typeof ev.sceneIdx === "number") notifyEmbed({ type: "scene", sceneIdx: ev.sceneIdx });
    else if (ev.type === "done") notifyEmbed({ type: "done" });
  }
  return full;
}

export interface TransitionState {
  active: boolean;
  phase: "out" | "in";
  amount: number;
  nextIdx: number;
}

export function idleTransition(): TransitionState {
  return { active: false, phase: "out", amount: 0, nextIdx: 0 };
}

/**
 * Advance a Bayer dither scene transition by `dt` seconds (mutates `tr`).
 * Returns the scene index to switch to exactly once, at the fully-covered midpoint.
 */
export function stepTransition(tr: TransitionState, dt: number, speed = 2.8): number | null {
  if (!tr.active) return null;
  if (tr.phase === "out") {
    tr.amount += dt * speed;
    if (tr.amount >= 1) {
      tr.amount = 1;
      tr.phase = "in";
      return tr.nextIdx;
    }
    return null;
  }
  tr.amount -= dt * speed;
  if (tr.amount <= 0) {
    tr.amount = 0;
    tr.active = false;
  }
  return null;
}

/** Largest integer upscale of a virtual canvas that covers `cssPx` device pixels (min 1). */
export function backingScale(cssWidth: number, virtualWidth: number, devicePixelRatio = 1): number {
  return Math.max(1, Math.ceil((cssWidth * devicePixelRatio) / virtualWidth));
}

/**
 * Live play of a code-drawn world (a `set:` with its layers): the world — the set, the overlays drawn under the cast
 * (petals, light rays …), the people, the set's props and their light — is redrawn 30 times a second (20 when one
 * redraw costs over 4 ms) and the frames between show that picture again. Recording draws every frame (videos are
 * unchanged); a backdrop motion, a rumble or a sliding panel redraws every frame too.
 */
export function worldCacheable(o: { recordMode: boolean; procSet: boolean; motion: number; bump: number; slide: boolean }): boolean {
  return !o.recordMode && o.procSet && !o.motion && !o.bump && !o.slide;
}

/**
 * Where an overlay is drawn this frame: "lit" — over the graded cast, every frame (fireflies, fireworks); "under" — under
 * the cast, as part of the world; "cached" — under the cast on a frame that shows the cached world, which already has it
 * (drawn again, a translucent overlay would be doubled, its petals seen twice).
 */
export function overlayPass(overGrade: boolean, reuseWorld: boolean): "lit" | "under" | "cached" {
  if (overGrade) return "lit";
  return reuseWorld ? "cached" : "under";
}

/**
 * The person of the scene an emote (sweat, sparkle …) sits over: the line's `emoteWho`, else — when no bust is on
 * stage to carry it (a lesson of `people` only, as every タヌ Studio lesson is) — the person whose key is the line's
 * voice, the one speaking. Null: the emote goes on a bust, or (nobody to sit on) in the middle of the sky as before;
 * a speaker's emote once floated there, far above their head, and a close shot cut it off.
 */
export function emotePerson(
  line: { voice?: string; emoteWho?: string } | null | undefined,
  people: Record<string, unknown> | undefined,
  bustsOnStage: number,
): string | null {
  if (!line) return null;
  if (line.emoteWho) return line.emoteWho;
  if (bustsOnStage > 0 || !people || !line.voice) return null;
  return Object.prototype.hasOwnProperty.call(people, line.voice) ? line.voice : null;
}
