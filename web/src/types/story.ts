import type { MascotWear } from "../engine/mascot/stackchan";
import type { MotionFx } from "../engine/sceneMotion";
import type { SceneCue } from "../engine/cues";
import type { PersonDef } from "../engine/people";
import type { DirectionSpec } from "../engine/direction";
export interface RubySegment {
  /** Base Japanese text (Kanji or Kana). */
  t: string;
  /** Optional Furigana reading shown above `t`. */
  r?: string;
}

/** Supports both legacy RubySegment[] and compact `{漢字|かんじ}` string notation. */
export type RubyTextValue = string | RubySegment[];

/** One picture inside a thought bubble: an item, or a frame of a sprite sheet (optionally cropped). */
export interface ThoughtImage {
  item?: string;
  sprite?: string;
  frame?: number;
  /** [x0, y0, x1, y1] inside the sprite frame (e.g. just the head of a bust). */
  crop?: [number, number, number, number];
  /** Whole-number scale (default 2 for items, 1 for sprites). */
  scale?: number;
}

/**
 * A thought bubble: a framed picture beside the thinker, linked by three growing dots (the reference
 * player's "imagine" inset). The thinker is `who` (a scene person), else `side` (a bust), else the
 * line's `emoteWho` / speaker. `at`: the panel centre (default: above the thinker, toward the middle).
 */
export interface ThoughtSpec {
  images: ThoughtImage[];
  who?: string;
  side?: "left" | "right";
  at?: [number, number];
  /** Panel fill (default warm paper "#fff8ea"; a night sky "#2a3559" for dreams). */
  bg?: string;
}

export interface DialogueLine {
  id: string;
  voice: string;
  speakerLabel?: string;
  speakerId?: number;
  speedScale?: number;
  intonationScale?: number;
  jaPlain: string;
  ttsText?: string;
  /** The words `ttsText` was written for (タヌ Studio): words changed since make it an old reading to redo. */
  ttsFor?: string;
  jaRuby: RubyTextValue;
  vi: string;
  audioUrl?: string;
  durationSec?: number;
  /** Lip sync written by voicevox_generate_story_audio: "0.10:a 0.24:i 0.31:n ..." (engine/lipSync.ts). */
  mouth?: string;
  /**
   * When each mora of the clip starts, written with `mouth` ("0.10:コ 0.24:ン 0.31:ニ …", lipsync.py `mora_string`; a
   * song's from what it sang): the caption lights up mora by mora (karaoke, engine/karaoke.ts).
   */
  moras?: string;
  /** Fingerprint of text + voice settings written by the VOICEVOX tools (stale-audio check). */
  ttsHash?: string;
  /** Vibe kit: manga symbol over the speaker ("sweat", "anger", "heart", "sparkle", "shock", "question", "note", "dots", "gloom"). */
  emote?: string;
  /** Which actor the emote belongs to (default: the speaker). */
  emoteSide?: "left" | "right";
  /** Route B: the emote (and camera focus) goes to this person of `scene.people`. */
  emoteWho?: string;
  /** A thought bubble while this line plays (what the speaker wishes / imagines: 〜たい, 〜たかった). */
  thought?: ThoughtSpec;
  /** Vibe kit: whole-pixel actor gesture ("hop", "bow", "startle", "shiver", "lean", "sway"). */
  action?: string;
  /** Which actor performs `action` (default: `emoteSide`, else the speaker). */
  actionSide?: "left" | "right";
  /** Switch a cast member's portrait from this line on (expressions): { "left": "minh_happy" }. */
  castPortrait?: Partial<Record<"left" | "right", string>>;
  /** Mood of a mascot cast member while it says this line (default from `emote`). */
  mascotMood?: string;
  /** Vibe kit: switch the BGM when this line starts (same names as `scene.bgm`); lasts until the next scene. */
  bgm?: string;
  /** Cast sides that leave the stage when this line starts (slide out, stay gone for the scene). */
  castExit?: ("left" | "right")[];
  /** Vibe kit: camera move while the line plays ("push", "punch", "close", "shake", "pan_left", "pan_right"). */
  camera?: string;
  /**
   * Direction kit: the shot of this line — a size ("ws", "fs", "ms", "mcu", "cu", "ecu", "two"), a move ("static",
   * "push_in", "pull_out", "zoom_in", "zoom_out", "pan", "shake", "handheld"), both ("cu push_in") or
   * { size, move, on, to, dur }; `on` is "left" / "right" / "both" / a key of `scene.people` (default the speaker).
   * Wins over `camera` and over the planned shot (engine/direction/shots.ts).
   */
  shot?: string | { size?: string; move?: string; on?: string; to?: string; dur?: number; handheld?: boolean };
  /** Vibe kit: big variety-show caption over the stage (ruby allowed). */
  telop?: string | LineTelop;
  /** Vibe kit: sound effect at the start of the line (default comes from the emote; "none" = silent). */
  sfx?: string;
  /** Wait this long before the line starts (the world acts first: someone walks in, takes a bite). */
  waitSec?: number;
  /**
   * A song as ONE clip (voices + band mixed, `art-src/youbi-uta/song.py`): its captions follow the clip. Each lyric
   * shows from `at` seconds into the clip until the next one, in place of the line's own jaRuby / vi (and telop).
   */
  lyrics?: LyricCue[];
  /**
   * People of the scene who sing along on this clip besides the speaker (`voice`), each with its own mora timeline
   * (lipsync.py's format; "" = the line's `mouth`): a duet, everyone on a chorus, each mouth on its own parts.
   */
  chorus?: Record<string, string>;
  /**
   * The VOICEVOX style each `chorus` person sings with (`{ tanu: 3003 }`): the clip has their voices too, so the
   * credits name them (`VOICEVOX:<character>`) like the line's `speakerId`.
   */
  singers?: Record<string, number>;
  /**
   * The score this song line was sung from (mcp-server/song_maker.py: notes, chords, lyrics): kept so タヌ Studio's
   * ♪ Bài hát and the MCP tool lesson_song can change the song and sing it again. The app does not read it.
   */
  songScore?: unknown;
  /** song_maker.py's fingerprint of the score the clip was sung from (the clip's file name carries it too) */
  songFingerprint?: string;
}

/** One caption of a sung line (`DialogueLine.lyrics`). */
export interface LyricCue {
  /** Seconds into the line's clip. */
  at: number;
  jaRuby: RubyTextValue;
  vi: string;
  /** Who sings this part (the caption's speaker; default the line's `speakerLabel`). */
  speakerLabel?: string;
  /** A big caption over the stage while this part is sung. */
  telop?: string | LineTelop;
}

export interface LineTelop {
  text: string;
  /** Vietnamese under the telop (hidden when VI is off). */
  sub?: string;
  color?: "shu" | "gold" | "ai" | "white";
  /** Position in % of the stage (default 50 / 24). */
  x?: number;
  y?: number;
}

export interface MiniGameChoice {
  id: string;
  labelJa: string;
  labelRuby?: RubyTextValue;
  labelVi?: string;
  /** a tag of what the choice does (not read by the player) */
  effect?: string;
  responseLine: DialogueLine;
  /** Cinema checklist: backdrop to show while this item's response plays (e.g. "proc:washoku_table"). */
  backdrop?: string;
}

export interface SceneMiniGame {
  /** the game's kind: "choice" (the only one; older stories name it) */
  kind?: "choice";
  /** "one": pick a single answer (then continue); default: try every choice. */
  mode?: "one" | "all";
  /** Choice the autoplay director picks in "one" mode (default: the first). */
  autoPick?: string;
  prompt: string;
  choices: MiniGameChoice[];
}

export type SceneType =
  | "skyline_intro"
  | "exterior_zoom"
  | "konbini_walkin"
  | "drag_counter"
  | "closeup_choice"
  | "outro_celebrate"
  | "hybrid_alley_intro"
  | "hybrid_alley_zoom"
  | "hybrid_counter_order"
  | "hybrid_noodle_firmness"
  | "hybrid_drag_toppings"
  | "hybrid_outro_ramen"
  | "tsuru_snow_intro"
  | "tsuru_rescue_crane"
  | "tsuru_visitor_promise"
  | "tsuru_weaving_choice"
  | "tsuru_slide_fusuma"
  | "tsuru_farewell_sky"
  | "depato_intro"
  | "depato_counter_clue"
  | "depato_step_rain"
  | "depato_campus_reveal"
  | "depato_outro"
  | "cinema_intro"
  | "cinema_checklist"
  | "cinema_explore"
  | "cinema_dialogue"
  | "cinema_reveal"
  | "cinema_outro";

export interface StoryArtAssets {
  backgrounds: Record<string, string>;
  portraits: Record<string, string>;
  items?: Record<string, string>;
  /** key -> URL of a `meta.json` written by `pixellab_slice_spritesheet` (frame animation). */
  sprites?: Record<string, string>;
  /** key -> URL of a `rig.json` written by `pixellab_build_rig` (head/body cutout animation). */
  rigs?: Record<string, string>;
  cardPortrait?: string;
}

/** One on-stage character of the data-driven cinema engine. */
export interface CinemaActor {
  /** `DialogueLine.voice` value that makes this actor "talk". */
  voice: string;
  /** Static portrait key in `assets.portraits` ... */
  portrait?: string;
  /** ... or an animated sprite key in `assets.sprites` ... */
  sprite?: string;
  /** ... or a head/body rig key in `assets.rigs` (best: expressions + breathing / nodding). */
  rig?: string;
  idleClip?: string;
  talkClip?: string;
  /** Whole-number pixel scale (1 = native texel density). */
  scale?: number;
  flipX?: boolean;
  /** Horizontal pivot position on the 320px stage (defaults: left 56, right 264). */
  x?: number;
  /** Procedural or series mascot drawn in code: "stackchan" | "tanu" | "piyo" | "daifuku" | "neko" | "tsuru" | guest key. */
  mascot?: "stackchan" | "tanu" | "piyo" | "daifuku" | "neko" | "tsuru" | (string & {});
  /** Costume for procedural mascots ("ojiisan", "ojiisan+kasa", "obaasan", "musume"). */
  costume?: string;
  /** Default action for procedural mascots ("idle", "wave", "happy", ...). */
  mascotAction?: string;
  /** Mascot wardrobe ({ head: "nonla", neck: "scarf", shell: "sakura" }); default: story.mascot.wear. */
  wear?: MascotWear;
}

/** A pop-in tip of the series mascot: it slides into the corner with a speech bubble. */
export interface MascotTip {
  /** Shown after this line (0-based); -1 = before the first line. Default -1. */
  after?: number;
  /** Bubble text (Vietnamese; Japanese words with ruby {漢字|かな}). */
  text: string;
  /** Optional Japanese example under the text (ruby). */
  ja?: string;
  /** Mascot mood (see engine/mascot/stackchan.ts MASCOT_MOODS), default "happy". */
  mood?: string;
  /** Seconds on screen (default from the text length). */
  sec?: number;
  /** A `people` id (a mascot standing in the shot): the bubble appears over it instead of the corner pop-in. */
  who?: string;
}

/** In-scene pixel tag (reference player style): term + optional translation, optional leader line. */
export interface StageLabel {
  /** Main text; Japanese may use compact ruby `{弁当|べんとう}`. */
  text: string;
  /** Translation shown under the term (hidden when the VI subtitle mode is off). */
  sub?: string;
  /** Centre of the tag in virtual 320x200 coordinates. */
  x: number;
  y: number;
  /** Draws a crisp 1px leader line from the tag to this point. */
  to?: [number, number];
  /** Only show once line N (0-based) of the scene has started. */
  afterLine?: number;
  style?: "tag" | "letter";
}

export interface SceneStamp {
  text: string;
  x?: number;
  y?: number;
}

export interface DragItem {
  id: string;
  /** Key in assets.items (palette-locked sprite). */
  item?: string;
  /** Route B: drag this person of `scene.people` instead of an item sprite. */
  person?: string;
  from: [number, number];
  to: [number, number];
  label?: string;
  labelVi?: string;
  /** Interchangeable items (six dango, three plates): any item of the pool may be picked, and a drop near ANY
   *  free target of the pool fills the first free one in list order (a pyramid builds bottom row first). */
  pool?: string;
  /** Said when this item lands on its target (the day's name as its card goes up), queued after any line still
   *  playing — never over it. */
  line?: DialogueLine;
}

export interface TapSpot {
  id: string;
  x: number;
  y: number;
  r?: number;
  /** Optional sprite drawn at the spot (assets.items key). */
  item?: string;
  label?: string;
  labelVi?: string;
  /** Optional voice line played when found. */
  line?: DialogueLine;
}

export interface HoldGauge {
  label: string;
  x: number;
  y: number;
  durationSec: number;
  /** Optional sprite drawn while holding (assets.items key), e.g. a teapot. */
  item?: string;
  /** Particle stream from the item to this point while holding (pouring, watering...). */
  streamTo?: [number, number];
  /** Optional colour for the particle stream (default tea green `#93b85a`; e.g. `#7ec8f0` for water). */
  streamColor?: string;
}

/**
 * An interaction moving a character: frames of a key pose (`assets.sprites` sheet of kind "poses")
 * chosen by the player's input. `by`:
 * - "holding": the pose's frames loop while the player holds (hold) / drags (drag), base frame otherwise;
 * - "progress": frames step through with the progress (2 frames = before / after, like a lever);
 * - "step": each completed step (tap found, item placed) plays the pose's other frames once.
 */
export interface InteractionDrive {
  /** Key of `scene.people` (a `sprite:<key>` person). */
  who: string;
  pose: string;
  by: "holding" | "progress" | "step";
  /** Loop speed for "holding" (frames per second, default 4). */
  fps?: number;
  /** Length of a "step" (seconds, default 0.6). */
  stepSec?: number;
  /** A small flash here when the frame changes ("progress" / "step"), hiding the cut. */
  flash?: [number, number];
}

/** Data-driven mini-game of a scene (played after the scene's lines). */
/**
 * Slide something along a track (a sliding door, a lever, a curtain): drag the handle from `from` to `to`.
 * `panel` (a rect of the backdrop, [x0, y0, x1, y1]) moves with the handle; where it was, `reveal`
 * (another backdrop, e.g. "bg:loom") shows through, so a fusuma really opens on the next room.
 */
export interface SlideSpec {
  from: [number, number];
  to: [number, number];
  label?: RubyTextValue;
  panel?: [number, number, number, number];
  reveal?: string;
}

/**
 * Turn a dial by dragging around it (a clock's minute hand, a stove knob). Drawn large at (x, y), radius r,
 * with a live readout under it. `clock`: `from` / `to` are hours (4.8 = 4:48); the minute hand turns once
 * per hour and the readout says the time in Japanese with furigana. `knob`: `from` -> `to` in `unit`
 * over `turns` turns (default 0.75).
 */
export interface TurnSpec {
  x: number;
  y: number;
  r: number;
  from: number;
  to: number;
  kind?: "clock" | "knob";
  turns?: number;
  unit?: string;
  label?: RubyTextValue;
}

/**
 * A rhythm button (pounding mochi, ringing a bell, pumping water): each press is one beat. A ring pulses
 * every `beatSec` to suggest the rhythm, but an off-beat press counts too (no failing). `label` pops up on
 * every beat ("ぺったん"), `sfx` plays with it.
 */
export interface PumpSpec {
  x: number;
  y: number;
  r: number;
  count: number;
  label?: RubyTextValue;
  sfx?: string;
  beatSec?: number;
}

export interface SceneInteraction {
  type: "drag" | "tap" | "hold" | "slide" | "turn" | "pump";
  /** A tap game where ONE right spot ends the game ("one"; the Studio's add_tap_game / set_game); default: every spot. */
  mode?: "one";
  /** Vietnamese instruction; shown uppercase at the top of the frame with progress (the caption bar keeps the subtitles). */
  hint: string;
  items?: DragItem[];
  spots?: TapSpot[];
  hold?: HoldGauge;
  slide?: SlideSpec;
  turn?: TurnSpec;
  pump?: PumpSpec;
  /** Busts on stage WHILE the interaction runs (default: the scene's `actors`); [] = a medium shot of `people`. */
  actors?: ("left" | "right")[];
  /** The player's action drives a key pose of a scene person (the reference lever: arm and lever are one painting). */
  drive?: InteractionDrive;
  /** One line per step, in the order the player makes them (k-th item placed, k-th spot found, k-th pump
   *  beat), queued so they never overlap: counting aloud ひとつ、ふたつ… whatever the player picks first. */
  stepLines?: DialogueLine[];
  /** Voice line played when the interaction is completed. */
  doneLine?: DialogueLine;
  /** Several lines after completion (cues can anchor on them with `doneLine: i`). */
  doneLines?: DialogueLine[];
  /** Wait this long after completion before the done-lines (let cues play: a train arriving...). */
  doneDelaySec?: number;
}

export interface CinemaTitleCard {
  title?: string;
  subtitle?: string;
  credit?: string;
}

export interface CinemaRevealNote {
  label: string;
  text: string;
  color?: string;
}

export interface CinemaOutroLabels {
  reading?: string;
  dictation?: string;
  card?: string;
  replay?: string;
}

export interface StoryScene {
  id: string;
  type: SceneType;
  bannerTitle?: string;
  /** Cinema intro: small line under the title (defaults to the story level). */
  bannerSubtitle?: string;
  locationBadge?: string;
  /** Cinema: "bg:<backgroundKey>" or "proc:<procedural backdrop>" (see engine/cinemaBackdrops.ts). */
  backdrop?: string;
  /** Cinema: atmospheric overlay drawn above the backdrop ("bath_steam", "snow", "rain", "petals"). */
  overlay?: string;
  /** Cinema: which actors are on stage (default both; legacy outro shows only the left actor). */
  actors?: Array<"left" | "right">;
  /** Series mascot tips popping into the corner between the lines. */
  tips?: MascotTip[];
  /** Cinema: who stands on a side in this scene, replacing the story `cast` for that side. */
  cast?: { left?: CinemaActor; right?: CinemaActor };
  revealNote?: CinemaRevealNote[];
  /** Player v2: location / date stamp, e.g. "SHINJUKU GYOEN · 4月". */
  stamp?: string | SceneStamp;
  /** Player v2: pixel tags placed in the scene. */
  labels?: StageLabel[];
  /** Player v2: mini-game played after the lines. */
  interaction?: SceneInteraction;
  /** Player v2: intro title panel (defaults to bannerTitle / bannerSubtitle). */
  titleCard?: CinemaTitleCard;
  /** Additional atmospheric overlays drawn in order (e.g. ["light_rays", "petals"]). */
  overlays?: string[];
  /** Outro: one-line recap shown above the end buttons in the caption bar. */
  summary?: string;
  /** Vibe kit: light grade over the whole frame ("day", "morning", "golden", "dusk", "night", "moonlit", "dark", "rain", "warm"). */
  light?: string;
  /** Vibe kit: BGM mood from this scene on ("calm", "happy", "sad", "none" or a theme name). */
  bgm?: string;
  /** Route C: motion layers that bring a painted background to life (see engine/sceneMotion.ts). */
  motion?: MotionFx[];
  /** Route B: parameters of a code-drawn `set:<name>` backdrop (engine/proc/shibuya.ts...). */
  set?: Record<string, unknown>;
  /** Route B: full-body people in the shot (engine/people.ts). */
  people?: Record<string, PersonDef>;
  /** World changes tied to lines / the mini-game / time (engine/cues.ts). */
  cues?: SceneCue[];
  /** Minimum time on screen (s) — scenes without lines (a season passing) still breathe. */
  holdSec?: number;
  /**
   * Direction kit: the way INTO this scene — "cut", "dissolve", "fade", "wipe", "iris", "slide", "pixelate" or
   * { type, dur, dir, color } (engine/direction/transitions.ts). Default: the lesson's edit grammar, else a dissolve.
   */
  transition?: string | { type: string; dur?: number; dir?: "left" | "right" | "up" | "down"; color?: string };
  /**
   * Portrait (9:16) player / MP4: the window of the stage shown, stage px — `x` its centre, `w` its width (80…320,
   * 320 = the whole stage), `y` the centre when the window crops top and bottom. Default: round the people
   * (engine/portrait.ts).
   */
  portrait?: { x?: number; w?: number; y?: number };
  outroLabels?: CinemaOutroLabels;
  whoButtonLabel?: string;
  actionLabel?: string;
  instruction?: string;
  lines: DialogueLine[];
  minigame?: SceneMiniGame;
}

export interface CharacterFact {
  label: string;
  value: string;
  /** Shown as "??? — hoàn thành truyện để mở khoá" until the outro is reached. */
  locked?: boolean;
}

export interface CharacterCard {
  nameJa: string;
  subtitle: string;
  facts: CharacterFact[];
}

export interface ReadingSentence {
  id: string;
  voice: string;
  speakerLabel?: string;
  jaPlain: string;
  /** what VOICEVOX reads when it differs from jaPlain (a reading of a name) */
  ttsText?: string;
  jaRuby: RubyTextValue;
  vi: string;
  audioUrl?: string;
  durationSec?: number;
  /** lip sync of the clip, as DialogueLine.mouth */
  mouth?: string;
  /** mora onsets of the clip (karaoke), as DialogueLine.moras */
  moras?: string;
  /** fingerprint of text + voice settings written by the VOICEVOX tools (stale-audio check) */
  ttsHash?: string;
  highlightVocabIds?: string[];
  highlightGrammarIds?: string[];
}

export interface VocabItem {
  id: string;
  word: string;
  reading: string;
  romaji?: string;
  level?: string;
  partOfSpeech?: string;
  meaningVi: string;
  note?: string;
  /** Sino-Vietnamese reading of the kanji, e.g. 約束 -> "ƯỚC THÚC". */
  hanViet?: string;
  /** Spellings to find in the text when it differs from `word` (conjugations, kana spelling...). */
  forms?: string[];
}

/** One chapter of the reading page: a run of sentences + the stage scene it retells. */
export interface ReadingChapter {
  id: string;
  /** Ruby allowed: "{桜|さくら}の{公園|こうえん}". */
  title: string;
  titleVi?: string;
  sentenceIds: string[];
  /** Scene id from `scenes[]`; its `bg:` backdrop becomes the chapter illustration. */
  scene?: string;
  /** Explicit illustration (overrides the scene backdrop). */
  image?: string;
}

export interface GrammarItem {
  id: string;
  pattern: string;
  level: string;
  meaningVi: string;
  explanation: string;
  exampleJa: string;
  exampleRuby?: RubyTextValue;
  exampleVi: string;
}

export interface QuizQuestion {
  id: string;
  questionJa: RubyTextValue;
  questionVi: string;
  options: { ja: RubyTextValue; text?: string }[];
  correctIndex: number;
  explanationVi: string;
}

export type StageEngine = "cinema" | "legacy";

export interface StoryData {
  id: string;
  engine?: StageEngine;
  assets?: StoryArtAssets;
  /** Cinema engine cast (falls back to the first two portraits, keyed by voice). */
  cast?: { left?: CinemaActor; right?: CinemaActor };
  /** The series mascot (tips in the corner; a cast member or a `people` entry of kind "stackchan"). */
  mascot?: { kind: "stackchan"; name?: string; wear?: MascotWear };
  /** Custom palette overrides / guest definitions for procedural mascots (taro studio pack). */
  mascotCast?: { palette?: Record<string, string>; guests?: Record<string, unknown> };
  /** Custom keyframe motions / duets for procedural mascots in this story. */
  mascotMotions?: Record<string, unknown>;
  /** Strict sprite craft checks for the validator (outline colour / noise / colour count). */
  artQuality?: { outlineColor?: string; minOutlineCompliance?: number; maxOrphanRatio?: number; maxColorsPerSprite?: number };
  /** Player v2 watermark shown in the stage corner. */
  brand?: string;
  /** Player v2 look: subtle dithered corner vignette (off by default). */
  look?: { vignette?: boolean };
  /**
   * Direction kit (engine/direction/): a preset — "storybook", "anime_comedy", "documentary", "quiet_drama",
   * "music_video" — or { preset, autoShots, visual, motion, camera, edit } to change parts of one. Shots for every
   * line, transitions between scenes, motion timing and the visual hierarchy follow it. Absent: the classic player.
   */
  direction?: string | DirectionSpec;
  /** Route C: ambient motion that belongs to a painted background (steam over its bowls, scenery
   *  past its windows); it runs whenever `bg:<key>` is on screen, in any scene or checklist answer. */
  backdropMotion?: Record<string, MotionFx[]>;
  /** BGM started when the story begins: a theme ("default", "depato_sunny", "ukulele" …) or a mood ("calm", "happy",
   *  "rain" …) — audio/themes.ts resolveBgmTheme; "none" for silence. */
  bgm?: string;
  /** Sprite craft checks a sprite is excused from, and why: { "<url>": { "noise": "the rain is meant to be noisy" } }
   *  (the validator's artQuality; not read by the player). */
  artExceptions?: Record<string, Record<string, string>>;
  series: string;
  titleJa: string;
  titleVi: string;
  level: string;
  author: string;
  /** the content's licence (タヌ Studio's Ghi công; a package's CREDITS.md, a video's end card), e.g. "CC BY 4.0" */
  license?: string;
  palette: string;
  voices: Record<
    string,
    {
      label: string;
      /** The speaker's name on a caption (タヌ Studio's add_voice: "キツネ"); `label` adds the VOICEVOX character. */
      name?: string;
      speakerId: number;
      speedScale: number;
      pitchScale?: number;
      intonationScale?: number;
      pauseLengthScale?: number;
    }
  >;
  characterCard: CharacterCard;
  scenes: StoryScene[];
  reading: {
    /** the reading page's title when it has no chapters (default: the story's titleJa) */
    sectionTitle?: string;
    subtitle?: string;
    sentences: ReadingSentence[];
    /** Optional chapters (TOC + illustration); default: one chapter with every sentence. */
    chapters?: ReadingChapter[];
    vocab: VocabItem[];
    grammar?: GrammarItem[];
    quiz?: QuizQuestion[];
  };
}
