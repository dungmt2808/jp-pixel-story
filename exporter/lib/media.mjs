/**
 * What the exporter and the MP4 tests read back from a video: when a voice starts (silencedetect), a frame's pixels
 * (rgb24), the stream's frames and colour tags, the loudness, the box order (+faststart) and review frames.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { LOUDNESS, buildLoudnessArgs, buildMuxArgs, loudnessPlan, parseLoudness } from "./timeline.mjs";

/** Seconds from `startSec` until the first non-silent audio in `file` (0 if sound at once). */
export function onsetSec(file, startSec = 0, durSec = 3) {
  const { stderr } = spawnSync(
    "ffmpeg",
    ["-v", "info", "-ss", String(Math.max(0, startSec)), "-t", String(durSec), "-i", file,
      "-af", "silencedetect=noise=-40dB:d=0.04", "-f", "null", "-"],
    { encoding: "utf8" }
  );
  const starts = [...stderr.matchAll(/silence_start: (-?[0-9.]+)/g)].map((m) => Number(m[1]));
  const ends = [...stderr.matchAll(/silence_end: ([0-9.]+)/g)].map((m) => Number(m[1]));
  return starts.length && starts[0] <= 0.001 ? ends[0] ?? durSec : 0;
}

/** [width, height] of the first video stream */
export function videoSize(file) {
  return execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" })
    .trim()
    .split(",")
    .map(Number);
}

/** the frame shown at `sec` as raw rgb24 bytes (accurate seek: decodes from the previous key frame) */
export function frameAt(file, sec) {
  return execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ss", sec.toFixed(3), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"], { maxBuffer: 64 << 20 });
}

/** mean absolute difference per channel (0-255) and the share of pixels that differ by more than `tol` */
export function frameDiff(a, b, tol = 24) {
  if (a.length !== b.length) return { mean: 255, changed: 1 };
  let sum = 0, changed = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    sum += d;
    if (d > tol * 3) changed++;
  }
  return { mean: sum / a.length, changed: changed / (a.length / 3) };
}

/** the first video stream as the MP4 says: frames, colour tags, size, rate */
export function videoStream(file) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries",
      "stream=width,height,nb_frames,pix_fmt,profile,color_space,color_primaries,color_transfer,color_range,r_frame_rate",
      "-of", "json", file],
    { encoding: "utf8" }
  );
  const s = JSON.parse(out).streams?.[0] ?? {};
  return { ...s, nb_frames: Number(s.nb_frames ?? 0) };
}

/** integrated loudness (LUFS) and true peak (dBTP) of the file's first audio stream; nulls when it has none */
export function loudnessOf(file) {
  const { stderr } = spawnSync("ffmpeg", ["-v", "info", "-nostats", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], {
    encoding: "utf8",
    maxBuffer: 64 << 20,
  });
  const last = (re) => {
    const all = [...stderr.matchAll(re)];
    if (!all.length) return null;
    return all.at(-1)[1] === "-inf" ? -Infinity : Number(all.at(-1)[1]);
  };
  return { lufs: last(/\bI:\s+(-?inf|-?[\d.]+) LUFS/g), truePeakDb: last(/\bPeak:\s+(-?inf|-?[\d.]+) dBFS/g) };
}

/** the top-level boxes of an MP4 in file order (moov before mdat = it plays while it downloads) */
export function mp4Boxes(file) {
  const fd = fs.openSync(file, "r");
  const size = fs.fstatSync(fd).size;
  const head = Buffer.alloc(16);
  const boxes = [];
  try {
    for (let at = 0; at + 8 <= size && boxes.length < 64; ) {
      fs.readSync(fd, head, 0, 16, at);
      let len = head.readUInt32BE(0);
      if (len === 1) len = Number(head.readBigUInt64BE(8));
      else if (len === 0) len = size - at;
      if (len < 8) break;
      boxes.push(head.toString("latin1", 4, 8));
      at += len;
    }
  } finally {
    fs.closeSync(fd);
  }
  return boxes;
}

/** `count` frames spread over the MP4 (the first, …, the last) as PNGs in `dir`: the paths */
export function saveFrames(file, dir, count, durationSec, fps) {
  fs.mkdirSync(dir, { recursive: true });
  for (const old of fs.readdirSync(dir)) if (/^f_\d+_[\d.]+s\.png$/.test(old)) fs.rmSync(path.join(dir, old));
  const last = Math.max(0, durationSec - 1 / fps);
  const out = [];
  for (let i = 0; i < count; i++) {
    const sec = count === 1 ? 0 : (last * i) / (count - 1);
    const png = path.join(dir, `f_${String(i).padStart(2, "0")}_${sec.toFixed(2)}s.png`);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", file, "-ss", sec.toFixed(3), "-frames:v", "1", png]);
    out.push(png);
  }
  return out;
}

/**
 * Mix `clips` + `bgm` under `video` into `out` at `targetLufs` (null: as mixed): measure the mix, one gain + the
 * look-ahead limiter (loudnessPlan), then read the MP4 back and correct the gain (up to twice) where the limiter
 * pulled the loudness under the target (a mix whose peaks stand far above its voices). Returns the plan and the
 * loudness measured before and after.
 */
export function muxAtLoudness(video, clips, out, bgm, { targetLufs = LOUDNESS.targetLufs, metadata = {} } = {}) {
  const hasSound = clips.length > 0 || bgm.length > 0;
  if (targetLufs === null || !hasSound) {
    execFileSync("ffmpeg", buildMuxArgs(video, clips, out, bgm, { metadata }), { stdio: "inherit" });
    return { loudness: null, result: hasSound ? loudnessOf(out) : null };
  }
  const durationSec = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video], { encoding: "utf8" }).trim());
  const m = spawnSync("ffmpeg", buildLoudnessArgs(clips, bgm, durationSec), { encoding: "utf8", maxBuffer: 64 << 20 });
  if (m.status !== 0) throw new Error(`ffmpeg (loudness) exited with ${m.status}: ${String(m.stderr).slice(-400)}`);
  const measured = parseLoudness(m.stderr);
  const plan = loudnessPlan(measured, { targetLufs });
  let result = null;
  for (let pass = 0; pass < 3; pass++) {
    execFileSync("ffmpeg", buildMuxArgs(video, clips, out, bgm, { metadata, loudness: plan }), { stdio: "inherit" });
    result = loudnessOf(out);
    const off = targetLufs - result.lufs;
    if (plan.limitDb === null || !Number.isFinite(off) || Math.abs(off) <= 0.5) break;
    plan.gainDb = Number(Math.min(LOUDNESS.maxGainDb, plan.gainDb + off).toFixed(2));
  }
  return { loudness: { targetLufs, measuredLufs: measured.lufs, measuredPeakDb: measured.peakDb, ...plan }, result };
}
