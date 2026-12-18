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
import { chromium } from "playwright";
import { lessonText, loadWebFonts } from "../lib/webFonts.mjs";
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

const framesOf = (name) => path.join(tmp, `${name}-frames`);
/** where CI's failure artifact picks up the frames that differ (every PNG under exporter/out) */
const DIFF_DIR = path.join(__dirname, "..", "out", "parallel-diff");

/**
 * The frames that differ, as pictures to look at: one page's and the parts' side by side, with the frame before
 * each (what changed into it), in exporter/out/parallel-diff/ — CI uploads it when the check fails.
 */
function keepDiffering(differ) {
  fs.rmSync(DIFF_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIFF_DIR, { recursive: true });
  const name = (i) => `${String(i).padStart(5, "0")}.png`;
  const kept = new Set();
  for (const i of differ.slice(0, 12)) {
    for (const k of [i - 1, i]) {
      if (k < 0 || kept.has(k)) continue;
      kept.add(k);
      for (const who of ["one", "many"]) {
        const src = path.join(framesOf(who), name(k));
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(DIFF_DIR, `${name(k).replace(".png", "")}-${who}.png`));
      }
    }
  }
  return DIFF_DIR;
}

/** export_video.mjs (async: the app is served from this process, a blocking spawn would starve it) */
function render(name, workers) {
  const out = path.join(tmp, `${name}.mp4`);
  const args = [path.join(__dirname, "..", "export_video.mjs"), "--story", STORY, "--url", APP, "--fps", "10", "--width", "480",
    "--out", out, "--workers", String(workers), "--frame-hashes", "--frames-dir", framesOf(name), "--credits-sec", "1.5"];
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

/**
 * The fonts first: a web font slice is fetched the first time one of its glyphs is drawn, in real time — a part of a
 * parallel render fetched it at another frame than one page (CI: 27 frames of tsukimi differed, a caption in the
 * fallback font). The lesson's characters (its outline's glyphs) have slices not loaded when the player opens; after
 * loadWebFonts (what every render page does before frame 0) none is left to fetch, the last scene's words included.
 */
async function fontsBeforeFrameZero() {
  const story = JSON.parse(fs.readFileSync(path.join(DIST, "stories", STORY, "story.json"), "utf8"));
  const plain = (r) => String(r ?? "").replace(/\{([^|}]*)\|([^}]*)\}/g, "$1$2");
  const last = story.scenes[story.scenes.length - 1];
  const words = [...(last.lines ?? []), ...(last.labels ?? [])].map((l) => `${plain(l.jaRuby ?? l.text)} ${l.vi ?? l.sub ?? ""}`).join(" ");
  const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage();
    await page.clock.pauseAt(1000);
    await page.goto(`${APP}/?story=${STORY}&autoplay=true&record=1`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__JP_STAGE_READY__ === true, null, { timeout: 30000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const unloaded = (text) => page.evaluate((t) => {
      const out = new Set();
      document.fonts.forEach((f) => {
        const k = `${f.style} ${String(f.weight).split(" ")[0]} 16px "${f.family.replace(/^["']|["']$/g, "")}"`;
        if (!document.fonts.check(k, t)) out.add(k);
      });
      return [...out];
    }, text);
    const webFaces = await page.evaluate(() => document.fonts.size);
    if (!webFaces) return ok("fonts: the machine's own (no web font to load)");
    const glyphs = await page.evaluate(() => window.__JP_OUTLINE__?.glyphs ?? "");
    assert.ok(glyphs.length > 50 && [...plain(words)].every((ch) => ch === " " || glyphs.includes(ch)), "the outline lists the lesson's characters");
    const before = await unloaded(glyphs);
    assert.ok(before.length > 0, "the lesson's text needs slices the opening page has not fetched (else this check proves nothing)");
    const missing = await loadWebFonts(page, await lessonText(page));
    assert.deepEqual(missing, [], "every face loaded for the lesson's text");
    assert.deepEqual(await unloaded(glyphs), [], "nothing of the lesson left to fetch before frame 0");
    assert.deepEqual(await unloaded(words), [], "the last scene's words included");
    ok(`fonts: ${before.length} face(s) the lesson's ${[...glyphs].length} characters need were not loaded when the page opened; all are before frame 0`);
  } finally {
    await browser.close();
  }
}

console.log(`Rendering ${STORY} on one page, then in ${WORKERS} parts...`);
try {
  await fontsBeforeFrameZero();
  const one = await render("one", 1);
  const many = await render("many", WORKERS);
  const a = one.report;
  const b = many.report;
  assert.ok(a.frameHashes?.length === a.frames && b.frameHashes?.length === b.frames, "every frame hashed");
  assert.ok(b.parts.length >= 2, `rendered in parts (${JSON.stringify(b.parts)})`);
  ok(`${b.parts.length} parts ${JSON.stringify(b.parts)} + the end card in the last; ${a.frames} frames each`);
  assert.deepEqual([a.renderer.fontsMissing, b.renderer.fontsMissing], [[], []], "every page loaded the lesson's fonts");

  assert.equal(b.frames, a.frames, "the same number of frames");
  const differ = a.frameHashes.map((h, i) => (h === b.frameHashes[i] ? -1 : i)).filter((i) => i >= 0);
  if (differ.length) console.log(`  ✗ the frames that differ (one page's and the parts', and the frame before each): ${keepDiffering(differ)}`);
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
