/**
 * A parallel render (--workers N: parts on pages of their own, each fast-forwarded on the virtual clock to its first
 * frame, joined without re-encoding) is the SAME video as one page's: every frame's picture (md5 of the PNG the
 * encoder got), the frame count, the voices' times and the subtitles. MP4 bytes are not compared: x264 codes a
 * part's frames differently from the middle of one stream, the pictures it was given are what must match.
 *
 * Usage: node tests/parallel.e2e.mjs [--story tsukimi] [--workers 3]   (needs web/dist and ffmpeg)
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DIST, listen, needDist, serveFiles } from "./studio_harness.mjs";

needDist();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const STORY = arg("--story", "tsukimi"); // the procedural cast and worlds (labs/mascot-motion), a drag and a tap game
const WORKERS = Number(arg("--workers", "3"));
const appSrv = serveFiles([["/", DIST]]);
const APP = await listen(appSrv);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jp-parallel-"));
let passed = 0;
const ok = (name) => {
  passed++;
  console.log(`  ✓ ${name}`);
};

/** export_video.mjs (async: the app is served from this process, a blocking spawn would starve it) */
function render(name, workers) {
  const out = path.join(tmp, `${name}.mp4`);
  const args = [path.join(__dirname, "..", "export_video.mjs"), "--story", STORY, "--url", APP, "--fps", "10", "--width", "480",
    "--out", out, "--workers", String(workers), "--frame-hashes", "--credits-sec", "1.5"];
  const t = Date.now();
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, args, { env: process.env });
    let log = "";
    proc.stdout.on("data", (d) => (log += d));
    proc.stderr.on("data", (d) => (log += d));
    proc.on("close", (code) => {
      if (code !== 0) return reject(new Error(`${name}: export_video.mjs exited ${code}\n${log.slice(-3000)}`));
      resolve({ out, log, sec: (Date.now() - t) / 1000, report: JSON.parse(fs.readFileSync(`${out}.timeline.json`, "utf8")) });
    });
  });
}

console.log(`Rendering ${STORY} on one page, then in ${WORKERS} parts...`);
try {
  const one = await render("one", 1);
  const many = await render("many", WORKERS);
  const a = one.report;
  const b = many.report;
  assert.ok(a.frameHashes?.length === a.frames && b.frameHashes?.length === b.frames, "every frame hashed");
  assert.ok(b.parts.length >= 2, `rendered in parts (${JSON.stringify(b.parts)})`);
  ok(`${b.parts.length} parts ${JSON.stringify(b.parts)} + the end card in the last; ${a.frames} frames each`);

  assert.equal(b.frames, a.frames, "the same number of frames");
  const differ = a.frameHashes.map((h, i) => (h === b.frameHashes[i] ? -1 : i)).filter((i) => i >= 0);
  assert.deepEqual(differ.slice(0, 10), [], `${differ.length} frame(s) differ, the first at ${differ.slice(0, 10).join(", ")} (parts start at ${b.parts.map((p) => p[0]).join(", ")})`);
  ok(`every picture the same (${a.frames} md5s), across the joins at frames ${b.parts.slice(1).map((p) => p[0]).join(", ")}`);

  const voices = (r) => r.clips.filter((c) => c.kind === "voice").map((c) => [c.lineId, c.offsetMs, c.durationMs]);
  assert.deepEqual(voices(b), voices(a), "the voices at the same times");
  assert.deepEqual(b.scenes, a.scenes);
  ok(`${voices(a).length} voices and ${a.scenes.length} scene starts at the same times`);

  // the joined MP4: every frame there, BT.709, faststart (export_video.mjs reads it back and fails otherwise)
  assert.deepEqual(b.errors, []);
  assert.ok(fs.statSync(many.out).size > 10000);
  assert.ok(/PROGRESS \d+\/\d+/.test(many.log) && many.log.includes(`PROGRESS ${b.frames}/${b.frames}`), "progress with its total");
  ok(`the joined MP4 read back clean; progress reported as done/total (one page ${one.sec.toFixed(0)} s, ${b.parts.length} parts ${many.sec.toFixed(0)} s)`);

  // subtitles: the same cues from both, beside the MP4
  const subs = (r) => r.subtitles.map((f) => fs.readFileSync(f, "utf8"));
  assert.equal(a.subtitles.length, 5);
  assert.deepEqual(subs(b), subs(a));
  const srt = fs.readFileSync(a.subtitles[0], "utf8");
  assert.ok(/^1\n00:00:\d\d,\d{3} --> 00:00:\d\d,\d{3}\n\S/.test(srt), srt.slice(0, 200));
  assert.ok(fs.readFileSync(a.subtitles[2], "utf8").includes("<ruby>"), "the VTT carries the readings");
  ok(`subtitles: ${a.subtitles.map((f) => path.basename(f)).join(", ")} — the same from both`);
} finally {
  appSrv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nPARALLEL RENDER E2E PASSED: ${passed} checks`);
