/**
 * The MP4 the exporter writes, end to end through ffmpeg (no browser): colour patches come back as drawn when the
 * video is decoded by its tags AND as BT.709 (what players assume for untagged HD: the old encoder's BT.601 frames
 * came back up to 13 levels off), every frame is in the file, moov comes first (+faststart), and the loudness plan
 * brings a quiet mix to its target with the peaks under the ceiling without moving a voice's onset.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { frameAt, loudnessOf, mp4Boxes, muxAtLoudness, onsetSec, videoStream } from "../lib/media.mjs";
import { buildLoudnessArgs, buildMuxArgs, loudnessPlan, parseLoudness, videoEncodeArgs } from "../lib/timeline.mjs";

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-encode-"));
// colours the lessons use: skin, blush, torii red, leaf green, sky, cream, ink, night navy
const PATCHES = [
  [0xf4, 0xc8, 0xa0], [0xe8, 0x7a, 0x7a], [0xc8, 0x3a, 0x2e], [0x5a, 0x9a, 0x4a],
  [0x6a, 0xa8, 0xe0], [0xf6, 0xee, 0xd8], [0x2a, 0x22, 0x30], [0x1c, 0x2a, 0x4a],
];
const W = 256, H = 128, P = 64; // 4 x 2 patches of 64 px

/** the patches as one PNG (ffmpeg turns raw rgb24 into it) */
function patchPng() {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = PATCHES[Math.floor(y / P) * 4 + Math.floor(x / P)];
      raw.set(c, (y * W + x) * 3);
    }
  }
  return execFileSync("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-i", "-", "-f", "image2", "-c:v", "png", "-"], {
    input: raw,
    maxBuffer: 16 << 20,
  });
}

/** the exporter's encoder fed `n` copies of the PNG, as export_video.mjs pipes the player's screenshots */
async function encode(out, n) {
  const png = patchPng();
  const ff = spawn("ffmpeg", videoEncodeArgs(10, out), { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < n; i++) ff.stdin.write(png);
  ff.stdin.end();
  const code = await new Promise((r) => ff.on("close", r));
  assert.equal(code, 0, "the encoder exits cleanly");
}

/** the worst channel error over the patch centres of a decoded rgb24 frame */
function worstPatchError(rgb) {
  let worst = 0;
  PATCHES.forEach((c, i) => {
    const x = (i % 4) * P + P / 2, y = Math.floor(i / 4) * P + P / 2;
    const o = (y * W + x) * 3;
    for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(rgb[o + k] - c[k]));
  });
  return worst;
}

const video = path.join(dir, "v.mp4");
await test("colour patches come back as drawn, read by the tags and read as BT.709; the stream says BT.709 limited", async () => {
  await encode(video, 30);
  const s = videoStream(video);
  assert.deepEqual([s.color_space, s.color_primaries, s.color_transfer, s.color_range], ["bt709", "bt709", "bt709", "tv"]);
  assert.equal(s.pix_fmt, "yuv420p");
  assert.equal(s.nb_frames, 30, "every frame piped in is in the file");
  const byTags = worstPatchError(frameAt(video, 0.5));
  assert.ok(byTags <= 4, `by the tags: off by ${byTags} levels (limit 4)`);
  // what a player that ignores the tags and assumes BT.709 (HD) shows
  const as709 = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-frames:v", "1", "-vf",
    "scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24", "-f", "rawvideo", "pipe:"], { maxBuffer: 16 << 20 });
  const e709 = worstPatchError(as709);
  assert.ok(e709 <= 4, `as BT.709: off by ${e709} levels (limit 4; the untagged BT.601 encoder was 13 off)`);
});

await test("a mix of quiet voices is brought to -16 LUFS, its peaks held under -1 dBTP, no onset moved; moov first", async () => {
  // a 'voice': 0.6 s at about -30 dBFS with a 5 ms -6 dBFS spike at its start (what the limiter has to catch)
  const clip = path.join(dir, "voice.wav");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i",
    "aevalsrc='if(lt(t,0.005),0.5*sin(2*PI*1000*t),0.03*sin(2*PI*220*t))':d=0.6:s=48000", clip]);
  const clips = [0, 1000, 2000].map((offsetMs) => ({ file: clip, offsetMs }));
  const m = spawnSync("ffmpeg", buildLoudnessArgs(clips, [], 3), { encoding: "utf8" });
  assert.equal(m.status, 0, String(m.stderr).slice(-300));
  assert.ok(parseLoudness(m.stderr).lufs < -25, `the test mix is quiet (${parseLoudness(m.stderr).lufs} LUFS)`);
  const out = path.join(dir, "mixed.mp4");
  // what export_video.mjs does: measure, gain + limiter, read back, correct where the limiter pulled it under
  const level = muxAtLoudness(video, clips, out, []);
  assert.ok(level.loudness.gainDb > 10, `a quiet mix is lifted (${level.loudness.gainDb} dB)`);
  const got = loudnessOf(out);
  assert.ok(Math.abs(got.lufs + 16) <= 1.5, `${got.lufs} LUFS (target -16 ± 1.5)`);
  assert.ok(got.truePeakDb <= -1, `true peak ${got.truePeakDb} dBTP (limit -1)`);
  const onset = 1 + onsetSec(out, 1, 0.5);
  assert.ok(Math.abs(onset - 1) <= 0.01, `the second voice starts at ${onset.toFixed(3)} s (planned 1.000)`);
  const boxes = mp4Boxes(out);
  assert.ok(boxes.indexOf("moov") >= 0 && boxes.indexOf("moov") < boxes.indexOf("mdat"), `boxes: ${boxes.join(" ")}`);
  assert.equal(videoStream(out).color_space, "bt709", "the mux keeps the colour tags");
});

await test("a video without sound is faststart too, and silence keeps its level", () => {
  const out = path.join(dir, "silent.mp4");
  execFileSync("ffmpeg", buildMuxArgs(video, [], out));
  const boxes = mp4Boxes(out);
  assert.ok(boxes.indexOf("moov") < boxes.indexOf("mdat"), `boxes: ${boxes.join(" ")}`);
  assert.equal(muxAtLoudness(video, [], path.join(dir, "silent2.mp4"), []).loudness, null);
  assert.deepEqual(loudnessPlan({ lufs: -Infinity }), { gainDb: 0, limitDb: null });
  assert.deepEqual(loudnessPlan({ lufs: null }), { gainDb: 0, limitDb: null });
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`encode: ${passed} passed`);
