/**
 * Single source of the BGM themes (chiptune tables + recorded loops) and sound-effect names.
 * Used live by `chiptune.ts` (Web Audio) AND offline by `web/scripts/audio_synth.mjs`
 * (the MP4 exporter renders the same notes to WAV), so videos sound like the web player.
 */

export interface BgmTheme {
  melody: (number | null)[];
  bass: (number | null)[];
  wave: "square" | "triangle" | "sine";
  leadVol: number;
}

/** One note step (ms); lead notes ring 0.26 s, bass notes 0.38 s. */
export const BGM_STEP_MS = 280;
export const BGM_LEAD_SEC = 0.26;
export const BGM_BASS_SEC = 0.38;
export const BGM_BASS_VOL = 0.32;

export const BGM_THEMES: Record<string, BgmTheme> = {
  // gentle nostalgic pentatonic midnight-Tokyo melody
  default: {
    melody: [
      523.25, null, 659.25, 587.33, 523.25, null, 392.0, null,
      440.0, null, 523.25, 587.33, 659.25, null, null, null,
      587.33, null, 659.25, 783.99, 659.25, null, 523.25, null,
      440.0, null, 392.0, 440.0, 523.25, null, null, null,
    ],
    bass: [
      130.81, null, null, null, 196.0, null, null, null,
      174.61, null, null, null, 130.81, null, null, null,
      146.83, null, null, null, 196.0, null, null, null,
      174.61, null, 196.0, null, 130.81, null, null, null,
    ],
    wave: "square",
    leadVol: 0.2,
  },
  // bright department-store waltz chime
  depato_sunny: {
    melody: [
      698.46, null, 880.0, 1046.5, 880.0, null, 783.99, null,
      698.46, 783.99, 880.0, null, 659.25, null, null, null,
      587.33, null, 698.46, 880.0, 783.99, null, 698.46, null,
      659.25, 783.99, 1046.5, null, 698.46, null, null, null,
    ],
    bass: [
      174.61, null, null, null, 261.63, null, null, null,
      233.08, null, null, null, 261.63, null, null, null,
      146.83, null, null, null, 220.0, null, null, null,
      196.0, null, 261.63, null, 174.61, null, null, null,
    ],
    wave: "triangle",
    leadVol: 0.2,
  },
  // soft melancholic raindrop motif
  depato_rain: {
    melody: [
      659.25, null, 587.33, null, 523.25, null, 493.88, null,
      440.0, null, 523.25, null, 659.25, null, null, null,
      587.33, null, 523.25, null, 493.88, null, 440.0, null,
      392.0, null, 440.0, 493.88, 440.0, null, null, null,
    ],
    bass: [
      110.0, null, null, null, 164.81, null, null, null,
      130.81, null, null, null, 164.81, null, null, null,
      146.83, null, null, null, 196.0, null, null, null,
      130.81, null, 164.81, null, 110.0, null, null, null,
    ],
    wave: "sine",
    leadVol: 0.24,
  },
};

/**
 * Recorded loops (synthesized by labs/mascot-motion/gen_sfx.py, gen_sfx2.py, gen_bgm_sad.py; no samples, no licences).
 * Each MP3 holds TWO periods of a seamless loop: the live player and the MP4 exporter loop the window
 * [loopSec / 2, 1.5 x loopSec), away from the MP3 encoder padding at both ends. `gain` evens out the levels
 * (about the same RMS for every loop).
 */
export interface BgmFileTheme {
  file: string;
  loopSec: number;
  gain: number;
}

export const BGM_FILES: Record<string, BgmFileTheme> = {
  // plucked ukulele, C major pentatonic, 100 BPM (daytime, happy)
  ukulele: { file: "/audio/bgm/ukulele.mp3", loopSec: 19.2, gain: 0.8 },
  // koto on the miyako-bushi scale, 72 BPM (folk tale, calm)
  koto: { file: "/audio/bgm/koto.mp3", loopSec: 20, gain: 1.3 },
  // slow music box, C major (tender)
  musicbox: { file: "/audio/bgm/musicbox.mp3", loopSec: 641454 / 44100, gain: 0.6 },
  // the same music box with crickets (night outdoors)
  musicbox_night: { file: "/audio/bgm/musicbox_night.mp3", loopSec: 641454 / 44100, gain: 0.6 },
  // music box in A minor, 64 BPM (sad, farewell)
  musicbox_sad: { file: "/audio/bgm/musicbox_sad.mp3", loopSec: 30, gain: 0.75 },
  // the sad tune under rain on the eaves
  rain_eaves: { file: "/audio/bgm/rain_eaves.mp3", loopSec: 30, gain: 0.75 },
  // snowy bells (winter)
  winter: { file: "/audio/bgm/winter.mp3", loopSec: 16, gain: 0.6 },
  // jersey club, F minor, 140 BPM, 8 bars (labs/mascot-motion/gen_bgm_club.py): the dances' beat (dances.mjs); a
  // period starts on the downbeat, so a dance started with the scene stays on it
  club: { file: "/audio/bgm/club.mp3", loopSec: (32 * 60) / 140, gain: 0.58 },
};

/** Mood names writers use in story.json -> the theme that plays. */
const BGM_ALIASES: Record<string, string> = {
  calm: "koto",
  night: "musicbox_night",
  happy: "ukulele",
  bright: "ukulele",
  sad: "musicbox_sad",
  tender: "musicbox",
  rain: "rain_eaves",
  snow: "winter",
  chiptune: "default",
  dance: "club",
};

/** What plays when a story names no music (or an unknown theme). */
export const BGM_FALLBACK = "koto";

export const isFileTheme = (key: string): boolean => key in BGM_FILES;

/** `"none"` (silence), a chiptune theme or a recorded loop; unknown names fall back to `BGM_FALLBACK`. */
export function resolveBgmTheme(name: string | undefined): string {
  if (name === "none") return "none";
  const key = name ? BGM_ALIASES[name] ?? name : BGM_FALLBACK;
  return BGM_THEMES[key] || BGM_FILES[key] ? key : BGM_FALLBACK;
}

/** Sound effects rendered to `/audio/sfx/<name>.wav` by `npm run render:audio`. */
export const SFX_NAMES = ["pop", "ding", "whoosh", "boing", "shock", "sparkle", "thud", "gloom", "heart", "chomp"] as const;
export type SfxName = (typeof SFX_NAMES)[number];

export function sfxUrl(name: string): string | null {
  return (SFX_NAMES as readonly string[]).includes(name) ? `/audio/sfx/${name}.wav` : null;
}

/** One tone of a stage sound: what RetroAudioEngine.playTone plays and audio_synth's addTone renders. */
export interface UiTone {
  at: number;
  freq: number;
  dur: number;
  type: "square" | "triangle" | "sine";
  vol: number;
}

const notes = (freqs: number[], step: number, tone: Omit<UiTone, "at" | "freq">): UiTone[] =>
  freqs.map((freq, i) => ({ at: i * step, freq, ...tone }));

/**
 * The stage's own sounds: a card or a choice picked (click), a spot found / a card placed / a slide or a dial done
 * (scan, the konbini scanner's ピッ), a game won (fanfare), a scene change (transition), the last scene ready (chime).
 * Played live on Web Audio and rendered from the same tones to `/audio/sfx/ui_<name>.wav` (`npm run render:audio`):
 * the stage logs each as an `sfx` event, so the MP4 has them where the player had them — a video had none of them.
 */
export const UI_SOUNDS = {
  click: [
    { at: 0, freq: 680, dur: 0.06, type: "square", vol: 0.18 },
    { at: 0.04, freq: 920, dur: 0.07, type: "square", vol: 0.12 },
  ],
  scan: [
    { at: 0, freq: 2150, dur: 0.09, type: "square", vol: 0.22 },
    { at: 0.09, freq: 2450, dur: 0.06, type: "square", vol: 0.12 },
  ],
  transition: notes([330, 440, 587], 0.045, { dur: 0.08, type: "triangle", vol: 0.16 }),
  fanfare: notes([523.25, 659.25, 783.99, 1046.5], 0.09, { dur: 0.22, type: "square", vol: 0.18 }),
  // a pentatonic koto shimmer (D5 E5 G5 A5 D6), each with its octave
  chime: [587.33, 659.25, 783.99, 880.0, 1174.66].flatMap((f, i) => [
    { at: i * 0.085, freq: f, dur: 0.36, type: "triangle", vol: 0.16 },
    { at: i * 0.085, freq: f * 2, dur: 0.18, type: "sine", vol: 0.06 },
  ]),
} satisfies Record<string, UiTone[]>;
export type UiSoundName = keyof typeof UI_SOUNDS;
export const UI_SOUND_NAMES = Object.keys(UI_SOUNDS) as UiSoundName[];

export function uiSoundUrl(name: UiSoundName): string {
  return `/audio/sfx/ui_${name}.wav`;
}
