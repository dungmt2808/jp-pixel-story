/** What the MP4 tests measure in a video: when a voice starts (silencedetect) and a frame's pixels (rgb24). */
import { execFileSync, spawnSync } from "node:child_process";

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
