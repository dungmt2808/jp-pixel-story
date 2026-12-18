/**
 * Pure helpers of the deterministic MP4 exporter (unit-tested in exporter/tests).
 *
 * Every stage logs `{ type: "voice", perfMs, audioUrl, durationSec }` events on the SAME virtual
 * clock that drives the captured frames, so `perfMs - t0` is exactly the video timestamp of a line.
 */

import os from "node:os";

/** --workers auto: half the CPUs (each part is a browser page and an encoder), at most 4 */
export function autoWorkers(cpus = os.cpus().length) {
  return Math.max(1, Math.min(4, Math.floor(cpus / 2)));
}

/**
 * The parts of a parallel render: [from, to) frame ranges of the lesson, none under `minFrames` (a part costs a page
 * and the fast-forward to its start), the last one also renders the end card.
 */
export function splitFrames(total, workers, minFrames = 90) {
  const n = Math.max(1, Math.min(workers, Math.floor(total / minFrames)));
  const parts = [];
  for (let k = 0; k < n; k++) parts.push([Math.round((k * total) / n), Math.round(((k + 1) * total) / n)]);
  return parts;
}

/** Integer milliseconds to advance for frame `i` so rounding never drifts (33,33,34,33,...). */
export function frameStepMs(i, fps) {
  return Math.round(((i + 1) * 1000) / fps) - Math.round((i * 1000) / fps);
}

/**
 * Turn story events into audio clips placed on the video timeline.
 * @param {Array<{type:string, perfMs?:number, timeMs?:number, audioUrl?:string, durationSec?:number, lineId?:string}>} events
 * @param {number} t0 virtual `performance.now()` of video frame 0
 * @param {(audioUrl:string)=>string|null} resolveFile maps an audioUrl to a local file (or null)
 */
export function buildAudioPlan(events, t0, resolveFile) {
  const clips = [];
  const missing = [];
  for (const ev of events) {
    if ((ev.type !== "voice" && ev.type !== "sfx") || !ev.audioUrl) continue;
    if (typeof ev.perfMs !== "number") {
      throw new Error(`${ev.type} event without perfMs: the stage is not on the shared runtime`);
    }
    const file = resolveFile(ev.audioUrl);
    if (!file) {
      missing.push(ev.audioUrl);
      continue;
    }
    clips.push({
      kind: ev.type,
      lineId: ev.lineId ?? null,
      audioUrl: ev.audioUrl,
      file,
      offsetMs: Math.max(0, Math.round(ev.perfMs - t0)),
      durationMs: Math.round((ev.durationSec ?? 0) * 1000),
    });
  }
  clips.sort((a, b) => a.offsetMs - b.offsetMs);
  return { clips, missing };
}

/**
 * Lines must never talk over each other: the old real-time recorder advanced scenes after a
 * fixed 2 s when autoplay was blocked, so 9-15 s clips were mixed on top of each other.
 * Returns the overlapping pairs (allowing `toleranceMs` for MP3 padding).
 */
export function findOverlaps(allClips, toleranceMs = 60) {
  const overlaps = [];
  // sound effects may ring under a voice on purpose; only voices must never overlap
  const clips = allClips.filter((c) => (c.kind ?? "voice") === "voice");
  for (let i = 0; i + 1 < clips.length; i++) {
    const a = clips[i];
    const b = clips[i + 1];
    const endA = a.offsetMs + a.durationMs;
    if (a.durationMs > 0 && b.offsetMs + toleranceMs < endA) {
      overlaps.push({ a: a.lineId ?? a.audioUrl, b: b.lineId ?? b.audioUrl, overlapMs: endA - b.offsetMs });
    }
  }
  return overlaps;
}

/**
 * BGM segments from "bgm" events: each theme plays from its event until the next one (or the
 * end of the video). `"none"` segments are dropped.
 * @returns {Array<{theme:string, offsetMs:number, durationMs:number}>}
 */
export function buildBgmPlan(events, t0, totalMs) {
  const marks = events
    .filter((ev) => ev.type === "bgm" && ev.theme && typeof ev.perfMs === "number")
    .map((ev) => ({ theme: ev.theme, offsetMs: Math.max(0, Math.round(ev.perfMs - t0)) }))
    .sort((a, b) => a.offsetMs - b.offsetMs);
  const segs = [];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].offsetMs : totalMs;
    if (m.theme !== "none" && end - m.offsetMs > 50) segs.push({ ...m, durationMs: end - m.offsetMs });
  });
  return segs;
}

/**
 * The video encoder: the player's PNG frames (sRGB) → H.264 High, yuv420p, BT.709, limited range, and TAGGED so.
 * ffmpeg's own RGB → YUV is BT.601 and writes no tag; players read untagged HD video as BT.709, which moved the
 * lessons' colours by up to 13 levels (a leaf green darker, a torii red toward orange). The odd-size crop stays:
 * yuv420p needs even dimensions (a 599px-high element made the old encoder exit instantly).
 */
export const BT709_TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
export function videoEncodeArgs(fps, outPath) {
  return [
    "-y", "-v", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-",
    "-vf",
    "crop=trunc(iw/2)*2:trunc(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p," +
      "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv",
    "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-profile:v", "high", "-pix_fmt", "yuv420p",
    ...BT709_TAGS, "-r", String(fps), outPath,
  ];
}

/** the sample rate of every MP4's sound (48 kHz: what the video platforms and phones play natively) */
export const AUDIO_RATE = 48000;

/**
 * The mix as filter-graph parts, ending in [aout]: every clip at its offset; `bgm` segments ({file, offsetMs,
 * durationMs}, rendered at their exact length) faded at their edges, lowered and side-chain ducked under the voices.
 * `first` is the input index of the first clip (1 after a video input, 0 without).
 */
function mixGraph(clips, bgm, first, bgmVolume) {
  const fmt = `aresample=${AUDIO_RATE},aformat=channel_layouts=stereo`;
  const parts = clips.map((c, i) => `[${first + i}:a]${fmt},adelay=${c.offsetMs}|${c.offsetMs}[a${i}]`);
  bgm.forEach((b, j) => {
    const fadeOut = Math.max(0, b.durationMs / 1000 - 0.4).toFixed(3);
    parts.push(
      `[${first + clips.length + j}:a]${fmt},afade=t=in:d=0.4,afade=t=out:st=${fadeOut}:d=0.4,adelay=${b.offsetMs}|${b.offsetMs}[b${j}]`
    );
  });
  const fgInputs = clips.map((_, i) => `[a${i}]`).join("");
  const bgInputs = bgm.map((_, j) => `[b${j}]`).join("");
  if (bgm.length === 0) {
    parts.push(`${fgInputs}amix=inputs=${clips.length}:normalize=0:dropout_transition=0,apad[aout]`);
  } else if (clips.length === 0) {
    parts.push(`${bgInputs}amix=inputs=${bgm.length}:normalize=0:dropout_transition=0,volume=${bgmVolume},apad[aout]`);
  } else {
    parts.push(`${fgInputs}amix=inputs=${clips.length}:normalize=0:dropout_transition=0,apad,asplit=2[fg][sc]`);
    parts.push(`${bgInputs}amix=inputs=${bgm.length}:normalize=0:dropout_transition=0,volume=${bgmVolume}[bgraw]`);
    parts.push(`[bgraw][sc]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=400[bgd]`);
    parts.push(`[fg][bgd]amix=inputs=2:normalize=0:dropout_transition=0:duration=first[aout]`);
  }
  return parts;
}

/** `-metadata key=value` pairs (title, artist, comment, copyright: the credits of the lesson) */
export function metadataArgs(metadata = {}) {
  return Object.entries(metadata)
    .filter(([, v]) => typeof v === "string" && v.trim())
    .flatMap(([k, v]) => ["-metadata", `${k}=${v.replace(/[\r\n]+/g, " ").trim()}`]);
}

/**
 * The lessons' loudness: one gain brings the mix to `targetLufs` (integrated, EBU R128), and a look-ahead limiter
 * (latency compensated: no voice moves) holds the sample peaks at `limitDb`, so the AAC's true peak stays under
 * ~-1 dBTP. Two lessons exported before this measured -29.3 and -25.5 LUFS: far quieter than other videos on a
 * phone, and 4 dB apart. Silence (or nothing measured) keeps the mix as it is.
 */
export const LOUDNESS = { targetLufs: -16, limitDb: -2, maxGainDb: 24 };
export function loudnessPlan(measured, { targetLufs = LOUDNESS.targetLufs, limitDb = LOUDNESS.limitDb } = {}) {
  const lufs = measured?.lufs;
  if (typeof lufs !== "number" || !Number.isFinite(lufs) || lufs < -70) return { gainDb: 0, limitDb: null };
  const gainDb = Math.max(-LOUDNESS.maxGainDb, Math.min(LOUDNESS.maxGainDb, targetLufs - lufs));
  return { gainDb: Number(gainDb.toFixed(2)), limitDb };
}

/** the gain and limiter of a loudness plan as a filter chain (empty when the plan changes nothing) */
export function loudnessFilter(plan) {
  if (!plan || (!plan.gainDb && plan.limitDb == null)) return "";
  const out = [];
  if (plan.gainDb) out.push(`volume=${plan.gainDb}dB`);
  if (plan.limitDb != null) out.push(`alimiter=limit=${(10 ** (plan.limitDb / 20)).toFixed(4)}:attack=5:release=80:level=0:latency=1`);
  return out.join(",");
}

/** ffmpeg args that measure the mix (no video) over `durationSec`: its summary goes to stderr (parseLoudness) */
export function buildLoudnessArgs(clips, bgm = [], durationSec, { bgmVolume = 0.32 } = {}) {
  const args = ["-v", "info", "-nostats"];
  for (const c of clips) args.push("-i", c.file);
  for (const b of bgm) args.push("-i", b.file);
  const parts = mixGraph(clips, bgm, 0, bgmVolume);
  parts.push(`[aout]atrim=0:${Number(durationSec).toFixed(3)},ebur128=peak=true:framelog=quiet[m]`);
  return [...args, "-filter_complex", parts.join(";"), "-map", "[m]", "-f", "null", "-"];
}

/** integrated loudness (LUFS) and peak (dBFS / dBTP) from an ebur128 summary; null where it is missing */
export function parseLoudness(stderr) {
  const num = (re) => {
    const all = [...String(stderr).matchAll(re)];
    if (!all.length) return null;
    const v = all.at(-1)[1];
    return v === "-inf" ? -Infinity : Number(v);
  };
  return { lufs: num(/\bI:\s+(-?inf|-?[\d.]+) LUFS/g), peakDb: num(/\bPeak:\s+(-?inf|-?[\d.]+) dBFS/g) };
}

/**
 * FFmpeg args that place every clip at its offset, pad/trim the mix to the video length, apply the loudness plan
 * (`loudness`: loudnessPlan) and write an MP4 that starts playing before it has downloaded (+faststart).
 */
export function buildMuxArgs(videoPath, clips, outPath, bgm = [], { bgmVolume = 0.32, metadata = {}, loudness = null } = {}) {
  const args = ["-y", "-v", "error", "-i", videoPath];
  for (const c of clips) args.push("-i", c.file);
  for (const b of bgm) args.push("-i", b.file);
  const meta = metadataArgs(metadata);
  const tail = ["-movflags", "+faststart", ...meta, outPath];
  if (clips.length === 0 && bgm.length === 0) {
    return [...args, "-c:v", "copy", "-an", ...tail];
  }
  const parts = mixGraph(clips, bgm, 1, bgmVolume);
  const level = loudnessFilter(loudness);
  if (level) parts.push(`[aout]${level}[alevel]`);
  return [
    ...args,
    "-filter_complex",
    parts.join(";"),
    "-map",
    "0:v:0",
    "-map",
    level ? "[alevel]" : "[aout]",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    String(AUDIO_RATE),
    "-shortest",
    ...tail,
  ];
}

export function parseArgs(argv) {
  const args = {
    story: "konbini-onigiri",
    url: "",
    out: "",
    fps: 30,
    width: 960,
    aspect: "16:10",
    maxSec: 600,
    tailSec: 1.2,
    // the end card (lib/endCredits.mjs): the voices, the author and the licence after the lesson; 0 = none
    creditsSec: 4,
    check: false,
    voiceOnly: false,
    publicDir: "",
    package: "",
    storyGiven: false,
    // the mix's integrated loudness (LUFS; null = as mixed); --voice-only keeps the voices' own level
    lufs: LOUDNESS.targetLufs,
    // frames saved from the finished MP4 (<out>.frames/) to look at: colour, framing, the last frame
    verifyFrames: 0,
    // play the lesson under a direction preset (web/src/engine/direction) instead of its own: "off" = none
    direction: "",
    // render the video in this many parts at once (browser pages on the same virtual clock), joined without
    // re-encoding: "auto" = half the CPUs, at most 4
    workers: 1,
    // the md5 of every frame's picture in the report (frameHashes): a parallel render is the same frames as one page's
    frameHashes: false,
    // every frame's picture saved as <dir>/<frame>.png (the parallel E2E keeps the frames that differ, to look at)
    framesDir: "",
    // the fonts installed on the machine instead of the ones the page asks Google Fonts for: the same letters offline
    // and in every run (the render image, Dockerfile, sets JP_LOCAL_FONTS=1)
    localFonts: process.env.JP_LOCAL_FONTS === "1",
    timeline: false,
  };
  let widthGiven = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--story") {
      args.story = next();
      args.storyGiven = true;
    } else if (a === "--package") args.package = next();
    else if (a === "--url") args.url = next();
    else if (a === "--out") args.out = next();
    else if (a === "--fps") args.fps = Number(next());
    else if (a === "--width") {
      args.width = Number(next());
      widthGiven = true;
    } else if (a === "--aspect") args.aspect = next();
    else if (a === "--max-sec" || a === "--timeout") args.maxSec = Number(next());
    else if (a === "--tail") args.tailSec = Number(next());
    else if (a === "--credits-sec") args.creditsSec = Number(next());
    else if (a === "--no-end-credits") args.creditsSec = 0;
    else if (a === "--check") args.check = true;
    else if (a === "--voice-only") args.voiceOnly = true;
    else if (a === "--public") args.publicDir = next();
    else if (a === "--lufs") {
      const v = next();
      args.lufs = v === "off" ? null : Number(v);
    } else if (a === "--verify-frames") args.verifyFrames = Number(next());
    else if (a === "--direction") args.direction = next();
    else if (a === "--frame-hashes") args.frameHashes = true;
    else if (a === "--frames-dir") args.framesDir = next();
    else if (a === "--local-fonts") args.localFonts = true;
    else if (a === "--timeline") args.timeline = true;
    else if (a === "--web-fonts") args.localFonts = false;
    else if (a === "--workers") {
      const v = next();
      args.workers = v === "auto" ? autoWorkers() : Number(v);
    } else throw new Error(`Unknown argument: ${a}`);
  }
  if (args.aspect === "9x16") args.aspect = "9:16";
  if (args.aspect !== "16:10" && args.aspect !== "9:16") throw new Error(`--aspect ${args.aspect}: 16:10 or 9:16`);
  // 9:16: --width is the video's width (1080 → 1080x1920, the size TikTok / Reels / Shorts ask for)
  if (args.aspect === "9:16" && !widthGiven) args.width = 1080;
  if (!(args.fps > 0 && args.fps <= 60)) throw new Error("--fps must be in 1..60");
  if (!(args.width >= 320)) throw new Error("--width must be >= 320");
  if (args.lufs !== null && !(args.lufs >= -36 && args.lufs <= -8)) throw new Error("--lufs must be in -36..-8 (or off)");
  if (!(Number.isInteger(args.verifyFrames) && args.verifyFrames >= 0 && args.verifyFrames <= 60)) throw new Error("--verify-frames must be 0..60");
  if (!(Number.isInteger(args.workers) && args.workers >= 1 && args.workers <= 16)) throw new Error("--workers must be 1..16 (or auto)");
  if (args.direction && !/^[a-z_]+$/.test(args.direction)) throw new Error("--direction: a preset name (storybook, anime_comedy, …) or off");
  return args;
}
