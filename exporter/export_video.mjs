#!/usr/bin/env node
/**
 * Deterministic MP4 exporter for jp-pixel-story.
 *
 * Old approach (real-time Playwright recordVideo) had two bugs: headless Chromium blocked
 * `audio.play()`, so every line "lasted" a fixed 2 s and the muxed voices piled on top of each
 * other; and the audio offsets were measured from component mount, not from the first video
 * frame (~0.7 s early).
 *
 * New approach:
 *   1. open `?story=<id>&autoplay=true&record=1` with Playwright's VIRTUAL clock paused;
 *   2. in record mode the stage never plays audio - each line holds exactly `durationSec`;
 *   3. step the clock 1 frame at a time and screenshot `.canvas-viewport` (canvas + subtitles);
 *   4. voice events carry `perfMs` on the same virtual clock -> exact video offsets for FFmpeg.
 * The result is frame-exact and independent of machine speed.
 *
 * Usage:
 *   node export_video.mjs --story jlpt-n4-2025-12-japan-life [--fps 30] [--width 960] [--out out.mp4]
 *   node export_video.mjs --story konbini-onigiri --check      # fast timeline check, no video (CI)
 *   node export_video.mjs --story konbini-onigiri --voice-only # voices only (no BGM / SFX), e.g. the A/V sync test
 *   node export_video.mjs --story my-lesson --aspect 9:16      # out/my-lesson-9x16.mp4, vertical 1080x1920 (TikTok / Reels / Shorts): the
 *       phone-shaped player (web engine/portrait.ts), each scene framed round its people, the caption under the stage
 *   Every video ends with a card crediting the voices (VOICEVOX:<character>), the author and the licence (4 s;
 *   --credits-sec N, --no-end-credits), and <out>.description.txt holds the same, with hashtags, to post with it.
 *   node export_video.mjs --story my-lesson --url http://… --public /tmp/x/public  # clips of a lesson served from elsewhere
 *   Every MP4 is H.264 High in BT.709 (tagged), sound at 48 kHz brought to -16 LUFS (--lufs N | off) under a
 *   look-ahead limiter, moov first (+faststart); it is read back (frames, tags, loudness) and a mismatch fails.
 *   --verify-frames N saves N frames of the finished MP4 to <out>.frames/ to look at.
 *   --frame-hashes puts every frame's md5 in the report; --frames-dir <dir> keeps every frame as <dir>/<frame>.png.
 *   --timeline prints the lesson as it played (scenes, lines with their clips' lengths, games, from --check too) and
 *   writes it to <id>.timeline.txt (--check) / <out>.timeline.txt; the report's `timeline` holds it in every mode.
 *   --direction <preset> plays the lesson under a direction preset of web/src/engine/direction (shots, transitions,
 *       motion; "off" = none) whatever its story.direction says: out/<id>-<preset>.mp4, to compare presets side by side.
 *   node export_video.mjs --package my-lesson.lesson.zip [--url http://…]  # a lesson package (タヌ Studio "📦 Xuất gói"):
 *       checked like the app does, handed to the page as `?package=` (nothing of the lesson needs to be on the site),
 *       its own clips mixed; the credits (VOICEVOX:<character>, …) go into the MP4's metadata and <out>.credits.txt
 *   --local-fonts (JP_LOCAL_FONTS=1): the page's fonts from the machine, never Google Fonts (the render image,
 *       Dockerfile: the same pinned font files, so the same pictures offline and in every run); the report's
 *       `renderer` names the Chromium, ffmpeg and fonts a video was made with.
 *   JP_EXPORT_PREBUILT=1: serve the web/dist already built (the image builds it once) instead of building it again.
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromium } from "./lib/browser.mjs";
import { extractPackage, readPackage } from "./lib/lessonPackage.mjs";
import { creditsSpec, descriptionText, endCreditsOpacity, setEndCreditsOpacity, showEndCredits } from "./lib/endCredits.mjs";
import { PORTRAIT_SAFE, captureLayout, pinPlayer, probeFrame } from "./lib/stage.mjs";
import { mp4Boxes, muxAtLoudness, saveFrames, videoStream } from "./lib/media.mjs";
import { buildCues, subtitleFiles } from "./lib/subtitles.mjs";
import { compileTimeline, timelineText } from "./lib/lessonTimeline.mjs";
import { startVitePreview, stopServer } from "./lib/preview.mjs";
import { lessonText, loadWebFonts } from "./lib/webFonts.mjs";
import {
  buildAudioPlan,
  buildBgmPlan,
  findOverlaps,
  frameStepMs,
  parseArgs,
  splitFrames,
  videoEncodeArgs,
} from "./lib/timeline.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const webPublic = path.join(repoRoot, "web", "public");
const require = createRequire(import.meta.url);

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One PNG into the encoder; waits for the pipe to drain OR ffmpeg to exit (never hangs on a dead pipe), and takes
 * both listeners off again (leaving the `close` one on piled one per full pipe: MaxListenersExceededWarning).
 */
async function writeFrame(ffmpeg, png) {
  if (ffmpeg.exitCode_ !== null) throw new Error(`ffmpeg exited early with code ${ffmpeg.exitCode_}`);
  if (ffmpeg.stdin.write(png)) return;
  await new Promise((resolve) => {
    const done = () => {
      ffmpeg.stdin.off("drain", done);
      ffmpeg.off("close", done);
      resolve();
    };
    ffmpeg.stdin.once("drain", done);
    ffmpeg.once("close", done);
  });
}

async function startPreview() {
  const prebuilt = process.env.JP_EXPORT_PREBUILT === "1" && fs.existsSync(path.join(repoRoot, "web/dist/index.html"));
  if (prebuilt) console.log("Starting Vite preview server of the app already built (JP_EXPORT_PREBUILT=1)...");
  else {
    console.log("Building web app and starting Vite preview server...");
    execFileSync("npm", ["run", "build"], { cwd: path.join(repoRoot, "web"), stdio: "inherit" });
  }
  return startVitePreview(path.join(repoRoot, "web"), 4300 + Math.floor(Math.random() * 500));
}

/** a clip's file: under web/public, or under `--public <dir>` (a lesson served from elsewhere, e.g. a test's scratch copy) */
/** an audio URL as a file: in --public (the lessons' folder) first, then the app's own web/public (its sound effects) */
function resolveAudio(audioUrl, publicDir = webPublic) {
  for (const dir of new Set([publicDir, webPublic])) {
    const f = path.join(dir, audioUrl.replace(/^\/+/, ""));
    if (fs.existsSync(f)) return f;
  }
  return null;
}

/** what the lesson is about, from the catalogue (stories/index.json of --public, else the app's), for the description */
function catalogueAbout(id, publicDir) {
  for (const dir of new Set([publicDir, webPublic])) {
    try {
      const idx = JSON.parse(fs.readFileSync(path.join(dir, "stories", "index.json"), "utf8"));
      const list = Array.isArray(idx) ? idx : idx.stories ?? [];
      const e = list.find((x) => x && x.id === id);
      if (e?.description) return String(e.description);
    } catch {
      // no catalogue there
    }
  }
  return "";
}

/** the MP4's metadata and the credits sidecar, from what the app shows under the player (window.__JP_CREDITS__) */
function creditsOf(credits, pkg) {
  const voices = credits?.voices ?? [];
  const lines = [];
  if (credits?.title) lines.push(credits.title);
  if (voices.length) lines.push(`Giọng đọc: ${voices.join(", ")}`);
  const group = { text: "Kịch bản", art: "Hình ảnh", code: "Nhân vật & cảnh vẽ bằng mã", sound: "Âm nhạc & hiệu ứng" };
  for (const c of pkg?.manifest.credits ?? []) {
    if (c.group !== "voice") lines.push(`${group[c.group] ?? c.group}: ${c.credit}${c.detail ? ` — ${c.detail}` : ""}${c.license ? ` (${c.license})` : ""}`);
  }
  if (pkg) lines.push(`Gói bài: ${pkg.name} (sha256 ${pkg.sha256.slice(0, 16)})`);
  lines.push("Làm bằng jp-pixel-story (mã MIT)");
  const metadata = {
    title: credits?.title ?? "",
    artist: voices.join(", "),
    comment: lines.slice(credits?.title ? 1 : 0).join(" · "),
    copyright: pkg?.manifest.license?.content ?? "",
  };
  return { lines, metadata };
}

const shoot = (el) => el.screenshot({ type: "png", animations: "disabled", caret: "hide" });

/**
 * Let the page finish what the last clock step started before the next one: React schedules its renders with
 * MessageChannel tasks (real time, not the virtual clock), so a message posted now is answered after them. Every
 * render — one page or the parts of a parallel one — steps the same way, so a frame never depends on how long the
 * step before it took in real time.
 */
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const ch = new MessageChannel();
        ch.port1.onmessage = () => (++n < 3 ? ch.port2.postMessage(0) : resolve(true));
        ch.port2.postMessage(0);
      })
  );

/** one clock step of frame `i`, then the page settles */
async function step(page, i, fps) {
  await page.clock.runFor(frameStepMs(i, fps));
  await settle(page);
}

/**
 * A page playing the lesson on a paused virtual clock, ready at frame 0. Freeze time BEFORE the app runs: nothing
 * animates until we step the clock. pauseAt alone installs the clock already paused, so the page's
 * performance.now() starts at exactly 0. With install() first, the real 1–4 ms between the two calls were replayed
 * into the page's clock: the story started 1–4 ms off the 16 ms animation-frame grid, differently in every run, so a
 * frame in a scene's dither dissolve could be one dither level apart between two MP4s of the same lesson (4.31% of the
 * pixels at 9.31 s in the release E2E).
 */
/** the page's Google Fonts stylesheet answered empty: its families come from the fonts installed (--local-fonts) */
const WEB_FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

async function openPlayer(browser, layout, target, pkg, errors, localFonts = false) {
  const context = await browser.newContext({ viewport: layout.viewport, deviceScaleFactor: layout.dpr });
  if (localFonts) await context.route(WEB_FONTS, (route) => route.fulfill({ status: 200, contentType: "text/css", body: "/* --local-fonts */" }));
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // a full Chrome (PW_CHANNEL=chrome) asks for /favicon.ico, which the app does not ship
    if (m.type() === "error" && !/\/favicon\.ico$/.test(m.location()?.url ?? "")) errors.push(`console: ${m.text()}`);
  });
  // the console line of a failed load has no URL: name it
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
  });
  await page.clock.pauseAt(1000);
  if (pkg) {
    // the page fetches the package from its own origin; nothing of the lesson needs to be on the site
    await page.route("**/__jp_package__/**", (route) => route.fulfill({ status: 200, contentType: "application/zip", body: pkg.bytes }));
  }
  await page.goto(target, { waitUntil: "load" });
  const readyBy = Date.now() + 30000;
  while (!(await page.evaluate(() => window.__JP_STAGE_READY__ === true))) {
    if (Date.now() > readyBy) throw new Error("Stage never became ready (assets failed to load?)");
    await realSleep(100);
  }
  await page.evaluate(() => document.fonts.ready.then(() => true));
  // every web font slice the lesson's text needs, before frame 0: never fetched mid-recording (lib/webFonts.mjs)
  const fontsMissing = await loadWebFonts(page, await lessonText(page));
  return { context, page, fontsMissing };
}

/** "ffmpeg version 6.1.1-3ubuntu5 …" → "6.1.1-3ubuntu5" */
function ffmpegVersion() {
  try {
    return execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }).split("\n")[0].replace(/^ffmpeg version (\S+).*$/, "$1");
  } catch {
    return null;
  }
}

/** an H.264 encoder reading PNGs on its stdin (lib/timeline.mjs videoEncodeArgs: BT.709, tagged) */
function startEncoder(fps, file) {
  const ff = spawn("ffmpeg", videoEncodeArgs(fps, file), { stdio: ["pipe", "inherit", "inherit"] });
  ff.exitCode_ = null;
  ff.on("close", (code) => {
    ff.exitCode_ = code;
  });
  ff.stdin.on("error", () => {}); // surfaced through exitCode_
  return ff;
}

async function finishEncoder(ff, what) {
  ff.stdin.end();
  const code = ff.exitCode_ !== null ? ff.exitCode_ : await new Promise((r) => ff.on("close", r));
  if (code !== 0) throw new Error(`ffmpeg (${what}) exited with ${code}`);
}

/** "PROGRESS done/total" for the job that started this export (mcp-server lesson_tools: the MCP progress) */
function progressLine(done, total) {
  console.log(`PROGRESS ${done}/${total ?? "?"}`);
}

/** the usage at the top of this file */
function printHelp() {
  const head = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0];
  const usage = head.slice(head.indexOf(" * Usage:"));
  console.log(usage.split("\n").map((l) => l.replace(/^ \* ?/, "")).join("\n").trim());
}

async function main() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    printHelp();
    return;
  }
  const opts = parseArgs(process.argv);
  let pkg = null;
  let pkgDir = null;
  if (opts.package) {
    pkg = readPackage(path.resolve(opts.package));
    if (opts.storyGiven && opts.story !== pkg.manifest.id) throw new Error(`--story ${opts.story} but the package is "${pkg.manifest.id}"`);
    opts.story = pkg.manifest.id;
    pkgDir = extractPackage(pkg, fs.mkdtempSync(path.join(os.tmpdir(), "jp-package-")));
    console.log(`Package ${pkg.name}: ${pkg.files.size} files, sha256 ${pkg.sha256.slice(0, 16)}…`);
  }
  const audioDir = opts.publicDir ? path.resolve(opts.publicDir) : pkgDir ?? webPublic;
  const { chromium } = require("playwright");
  // named like the Studio's 🎬: a 9:16 or voice-only copy never overwrites the 16:10 one
  const outName = `${opts.story}${opts.aspect === "9:16" ? "-9x16" : ""}${opts.direction ? `-${opts.direction}` : ""}${opts.voiceOnly ? "-voice" : ""}.mp4`;
  const outPath = path.resolve(opts.out || path.join(__dirname, "out", outName));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  let server = null;
  let baseUrl = opts.url;
  if (!baseUrl) {
    server = await startPreview();
    baseUrl = server.url;
  }

  const errors = [];
  // PW_CHANNEL=chrome: an installed Chrome; PW_EXECUTABLE=/path/to/chromium: a browser of another Playwright version;
  // neither and Playwright's own browser missing: a Chromium already on this machine (lib/browser.mjs)
  const browser = await launchChromium(chromium, { channel: process.env.PW_CHANNEL || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
  let report;
  let audio = null;
  let verified = [];
  let subtitles = [];
  try {
    const layout = captureLayout(opts.aspect, opts.width);
    let target = `${baseUrl}/?story=${encodeURIComponent(opts.story)}&autoplay=true&record=1${layout.query}${opts.direction ? `&direction=${opts.direction}` : ""}`;
    if (pkg) target += `&package=${encodeURIComponent(`__jp_package__/${pkg.name}`)}`;
    const parallel = !opts.check && opts.workers > 1;
    console.log(`Rendering ${target} (${opts.check ? "check mode" : `${opts.fps} fps${parallel ? `, up to ${opts.workers} parts at once` : ""}`})`);
    const { context, page, fontsMissing } = await openPlayer(browser, layout, target, pkg, errors, opts.localFonts);
    const missingFonts = new Set(fontsMissing);
    const shown = await page.evaluate(() => window.__JP_CREDITS__ ?? null);
    if (pkg) {
      const opened = await page.evaluate(() => window.__JP_PACKAGE__ ?? null);
      if (!opened || opened.id !== pkg.manifest.id) throw new Error(`the page did not open the package (${JSON.stringify(opened)})`);
    }
    const credits = creditsOf(shown, pkg);
    // pinned in check mode too: its layout checks (captions that fit, buttons in the picture) are the video's
    await pinPlayer(page, layout);
    const t0 = await page.evaluate(() => performance.now());

    // record the whole cinematic player (tool bar + stage + caption bar) when present
    const playerOf = async (pg) => (await pg.$(".cine-player")) ?? (await pg.$(".canvas-viewport"));
    const el = await playerOf(page);
    const tmpVideo = `${outPath}.video.mp4`;
    // one encoder for the whole video, or none: a check, or the scan of a parallel render (its parts encode)
    const ffmpeg = !opts.check && !parallel ? startEncoder(opts.fps, tmpVideo) : null;

    const stepFps = opts.check ? 20 : opts.fps; // check mode only needs coarse steps
    // --frame-hashes: each picture's md5, by frame (the parallel E2E compares one page's render with the parts')
    const hashes = opts.frameHashes && !opts.check ? [] : null;
    // --frames-dir: every picture as <dir>/<frame>.png
    const framesDir = opts.framesDir && !opts.check ? opts.framesDir : null;
    if (framesDir) fs.mkdirSync(framesDir, { recursive: true });
    const picture = async (elk, ff, idx) => {
      const png = await shoot(elk);
      if (hashes) hashes[idx] = createHash("md5").update(png).digest("hex");
      if (framesDir) fs.writeFileSync(path.join(framesDir, `${String(idx).padStart(5, "0")}.png`), png);
      await writeFrame(ff, png);
    };
    const maxFrames = Math.ceil(opts.maxSec * stepFps);
    const tailFrames = Math.round(opts.tailSec * stepFps);
    let frames = 0;
    let lessonFrames = 0;
    let doneAt = -1;
    const cut = [];
    const unsafe = new Map();
    const shrunk = new Map();
    const started = Date.now();
    // the lesson to its end on the virtual clock: each frame's picture (when encoding), a clock step, the layout probe
    for (let i = 0; ; i++) {
      if (ffmpeg) await picture(el, ffmpeg, i);
      frames++;
      await step(page, i, stepFps);
      const probe = await probeFrame(page, layout.aspect === "9:16" ? PORTRAIT_SAFE : null);
      if (doneAt < 0 && probe.done) doneAt = i;
      // the layout: every caption read in full, every button in the picture (each problem once)
      const atSec = ((frames - 1) / stepFps).toFixed(2);
      for (const c of probe.cut) if (!cut.some((x) => x.startsWith(c))) cut.push(`${c} (${atSec} s)`);
      for (const u of probe.unsafe) if (!unsafe.has(u)) unsafe.set(u, atSec);
      if (probe.fit !== null && probe.fit < 1 && probe.text && !(shrunk.get(probe.text) <= probe.fit)) shrunk.set(probe.text, probe.fit);
      if (doneAt >= 0 && i - doneAt >= tailFrames) {
        lessonFrames = frames;
        break;
      }
      if (i >= maxFrames) {
        // say where it got stuck: the last scene and the last events before the time ran out
        const tail = await page.evaluate(() => {
          const ev = window.__JP_STORY_EVENTS__ || [];
          const scene = [...ev].reverse().find((e) => e.type === "scene");
          return { scene: scene ? scene.sceneIdx : null, last: ev.slice(-4) };
        });
        throw new Error(
          `Story did not finish within ${opts.maxSec}s of virtual time (stuck in scene ${tail.scene}; last events: ${JSON.stringify(tail.last)})`
        );
      }
      if (ffmpeg && i % (opts.fps * 5) === 0 && i > 0) {
        console.log(`  ${(i / opts.fps).toFixed(0)}s rendered (${((Date.now() - started) / 1000).toFixed(0)}s wall)`);
        progressLine(i, null);
      }
    }

    // the end card: the lesson's credits over the player, faded in, held (the clock runs on: the stage idles under it)
    const spec = creditsSpec(shown, pkg);
    const creditFrames = !opts.check && opts.creditsSec > 0 ? Math.round(opts.creditsSec * opts.fps) : 0;
    const endCard = async (pg, elk, ff) => {
      await showEndCredits(pg, spec, layout.aspect);
      for (const f of await loadWebFonts(pg, await pg.evaluate(() => document.body.innerText))) missingFonts.add(f);
      for (let k = 0; k < creditFrames; k++) {
        await setEndCreditsOpacity(pg, endCreditsOpacity(k, opts.fps));
        await picture(elk, ff, lessonFrames + k);
        await step(pg, lessonFrames + k, opts.fps);
      }
    };
    if (ffmpeg && creditFrames) {
      await endCard(page, el, ffmpeg);
      frames += creditFrames;
    }

    let parts = [];
    if (parallel) {
      // the parts: each a page of its own, its clock run to the part's first frame without pictures (the same steps,
      // so the same state), then its frames into its own encoder; the last one adds the end card. Joined without
      // re-encoding (the concat demuxer): the same frames as one page would make (tests/parallel.e2e.mjs)
      parts = splitFrames(lessonFrames, opts.workers);
      const total = lessonFrames + creditFrames;
      let done = 0;
      console.log(`  ${lessonFrames} frames (+${creditFrames} end card) in ${parts.length} part(s), scanned in ${((Date.now() - started) / 1000).toFixed(0)}s`);
      const files = parts.map((_, k) => `${outPath}.part${k}.mp4`);
      await Promise.all(parts.map(async ([from, to], k) => {
        const w = await openPlayer(browser, layout, target, pkg, errors, opts.localFonts);
        for (const f of w.fontsMissing) missingFonts.add(f);
        try {
          await pinPlayer(w.page, layout);
          const t0k = await w.page.evaluate(() => performance.now());
          if (t0k !== t0) throw new Error(`part ${k} starts its clock at ${t0k}, the scan at ${t0}`);
          const elk = await playerOf(w.page);
          for (let i = 0; i < from; i++) await step(w.page, i, opts.fps);
          const ff = startEncoder(opts.fps, files[k]);
          for (let i = from; i < to; i++) {
            await picture(elk, ff, i);
            await step(w.page, i, opts.fps);
            if (++done % (opts.fps * 5) === 0) progressLine(done, total);
          }
          if (k === parts.length - 1 && creditFrames) await endCard(w.page, elk, ff);
          await finishEncoder(ff, `part ${k}`);
        } finally {
          await w.context.close();
        }
      }));
      frames += creditFrames;
      const list = `${outPath}.parts.txt`;
      fs.writeFileSync(list, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n") + "\n");
      execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", tmpVideo]);
      for (const f of [...files, list]) fs.rmSync(f, { force: true });
      progressLine(total, total);
    }

    const events = await page.evaluate(() => window.__JP_STORY_EVENTS__ ?? []);
    const outline = await page.evaluate(() => window.__JP_OUTLINE__ ?? null);
    const { clips, missing } = buildAudioPlan(events, t0, (u) => resolveAudio(u, audioDir));
    const overlaps = findOverlaps(clips);
    const durationSec = frames / stepFps;
    const bgmPlan = buildBgmPlan(events, t0, Math.round(durationSec * 1000));

    if (ffmpeg || parallel) {
      if (ffmpeg) await finishEncoder(ffmpeg, "video");
      // render each BGM segment at its exact length with the same synth/tables as the web player
      const { renderBgm, encodeWav } = await import("../web/scripts/audio_synth.mjs");
      const bgmFiles = [];
      // --voice-only: just the voices (A/V sync measurements, dubbing); no music, no sound effects
      for (const [j, seg] of (opts.voiceOnly ? [] : bgmPlan).entries()) {
        const file = `${outPath}.bgm${j}.wav`;
        fs.writeFileSync(file, encodeWav(await renderBgm(seg.theme, seg.durationMs / 1000)));
        bgmFiles.push({ ...seg, file });
      }
      const mixed = opts.voiceOnly ? clips.filter((c) => c.kind !== "sfx") : clips;
      // the loudness: measure the mix, one gain to the target and a look-ahead limiter on the peaks, read back and
      // corrected (lib/media.mjs muxAtLoudness); --voice-only keeps the voices' own level (the A/V sync tests time
      // onsets against the clips)
      const level = muxAtLoudness(tmpVideo, mixed, outPath, bgmFiles, { targetLufs: opts.voiceOnly ? null : opts.lufs, metadata: credits.metadata });
      // read the MP4 back: every frame in it, tagged BT.709, moov first, and how loud it came out
      const vs = videoStream(outPath);
      if (vs.nb_frames !== frames) errors.push(`the MP4 has ${vs.nb_frames} frames, ${frames} were rendered`);
      if (vs.color_space !== "bt709" || vs.color_primaries !== "bt709" || vs.color_transfer !== "bt709" || vs.color_range !== "tv") {
        errors.push(`the MP4 is not tagged BT.709 limited range (${vs.color_space}/${vs.color_primaries}/${vs.color_transfer}/${vs.color_range})`);
      }
      const boxes = mp4Boxes(outPath);
      if (!(boxes.indexOf("moov") >= 0 && boxes.indexOf("moov") < boxes.indexOf("mdat"))) errors.push(`the MP4 is not faststart (${boxes.join(" ")})`);
      if (level.result) {
        audio = { ...(level.loudness ?? { targetLufs: null }), lufs: level.result.lufs, truePeakDb: level.result.truePeakDb };
        if (level.loudness && Number.isFinite(level.result.lufs) && Math.abs(level.result.lufs - level.loudness.targetLufs) > 1.5) {
          errors.push(`the mix came out at ${level.result.lufs} LUFS (target ${level.loudness.targetLufs})`);
        }
        if (level.loudness && level.result.truePeakDb > -0.5) errors.push(`the mix peaks at ${level.result.truePeakDb} dBTP (it would clip on a phone)`);
      }
      if (opts.verifyFrames) verified = saveFrames(outPath, `${outPath}.frames`, opts.verifyFrames, durationSec, opts.fps);
      fs.writeFileSync(`${outPath}.credits.txt`, credits.lines.join("\n") + "\n");
      // subtitles from what the player showed (lib/subtitles.mjs): Japanese, Japanese with readings, Vietnamese
      subtitles = [];
      const cues = buildCues(events, t0, Math.round((lessonFrames / stepFps) * 1000));
      if (cues.length) {
        for (const [file, text] of Object.entries(subtitleFiles(outPath, cues))) {
          fs.writeFileSync(file, text);
          subtitles.push(file);
        }
      }
      fs.writeFileSync(`${outPath}.description.txt`, descriptionText(spec, { about: catalogueAbout(opts.story, audioDir) }));
      fs.rmSync(tmpVideo, { force: true });
      for (const b of bgmFiles) fs.rmSync(b.file, { force: true });
    }

    report = {
      story: opts.story,
      mode: opts.check ? "check" : "video",
      aspect: opts.aspect,
      fps: stepFps,
      frames,
      durationSec: Number(durationSec.toFixed(3)),
      // the lesson, then the end card (the video is both)
      lessonSec: Number((lessonFrames / stepFps).toFixed(3)),
      endCreditsSec: Number((creditFrames / stepFps).toFixed(3)),
      voiceClips: clips.filter((c) => c.kind === "voice").length,
      sfxClips: clips.filter((c) => c.kind === "sfx").length,
      bgm: bgmPlan,
      // the lesson as it played: scenes, lines, games, music (lib/lessonTimeline.mjs; lesson_timeline, Studio ⏱)
      timeline: compileTimeline({ events, t0, outline, lessonSec: lessonFrames / stepFps, bgm: bgmPlan }),
      // when each scene starts in the video (seconds): to look at a scene's frames
      scenes: events
        .filter((e) => e.type === "scene" && typeof e.perfMs === "number")
        .map((e) => ({ sceneIdx: e.sceneIdx, atSec: Number(((e.perfMs - t0) / 1000).toFixed(3)) })),
      clips,
      credits: { voices: shown?.voices ?? [], lines: credits.lines },
      package: pkg ? { file: pkg.name, sha256: pkg.sha256, id: pkg.manifest.id, files: pkg.files.size } : null,
      missingAudio: missing,
      overlaps,
      // captions shrunk to fit their box (text → scale), and what a viewer would miss: a caption cut, a button outside
      layout: {
        shrunk: [...shrunk].map(([text, fit]) => ({ fit, text: text.slice(0, 120) })).sort((a, b) => a.fit - b.fit),
        cut,
        // 9:16: on-stage text (tags, telops, choices, the title card) the apps' bands may cover (not failed)
        outsideSafe: [...unsafe].map(([what, at]) => `${what} (${at} s)`),
      },
      // the sound as it came out (LUFS, dBTP) and the gain that got it there; null in check mode / without sound
      audio,
      // frames saved from the finished MP4 (--verify-frames N)
      verifyFrames: verified,
      // <out>.ja.srt, .ja-kana.srt, .ja.vtt (ruby), .vi.srt, .vi.vtt
      subtitles,
      // how it was rendered: parts of a parallel render ([from, to) frames), each picture's md5 (--frame-hashes)
      parts,
      // what it was rendered with: the same Chromium, ffmpeg and fonts make the same frames (the render image)
      // fontsMissing: web font faces that did not load for the lesson's text (a frame shows the fallback font there)
      renderer: { chromium: browser.version(), ffmpeg: ffmpegVersion(), fonts: opts.localFonts ? "local" : "web", fontsMissing: [...missingFonts].sort() },
      ...(hashes ? { frameHashes: hashes } : {}),
      errors,
      output: opts.check ? null : outPath,
    };
    const reportPath = opts.check
      ? path.join(path.dirname(outPath), `${opts.story}.check.json`)
      : `${outPath}.timeline.json`;
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    if (opts.timeline) {
      const text = timelineText(report.timeline);
      fs.writeFileSync(opts.check ? path.join(path.dirname(outPath), `${opts.story}.timeline.txt`) : `${outPath}.timeline.txt`, text + "\n");
      console.log(text);
    }
    await context.close();
  } finally {
    await browser.close();
    stopServer(server);
    if (pkgDir) fs.rmSync(pkgDir, { recursive: true, force: true });
  }

  const problems = [
    ...report.errors,
    ...report.missingAudio.map((u) => `missing audio file: ${u}`),
    ...report.overlaps.map((o) => `voices overlap: ${o.a} / ${o.b} by ${o.overlapMs}ms`),
    ...report.layout.cut.map((c) => `${report.aspect}: ${c}`),
  ];
  console.log(
    `${report.story}: ${report.durationSec}s, ${report.frames} frames, ${report.voiceClips} voice clips, ` +
      `${report.sfxClips} sfx, ${report.bgm.length} bgm segment(s)` +
      (report.layout.shrunk.length ? `, ${report.layout.shrunk.length} caption(s) shrunk to fit (smallest ×${report.layout.shrunk[0].fit})` : "") +
      (report.layout.outsideSafe.length ? `, ${report.layout.outsideSafe.length} on-stage text(s) outside the apps' safe box` : "") +
      (report.audio && Number.isFinite(report.audio.lufs)
        ? `, sound ${report.audio.lufs} LUFS / ${report.audio.truePeakDb} dBTP` + (report.audio.gainDb ? ` (${report.audio.gainDb > 0 ? "+" : ""}${report.audio.gainDb} dB)` : "")
        : "") +
      (report.output ? ` -> ${report.output}` : "")
  );
  if (problems.length) {
    console.error(`FAILED (${problems.length} problem(s)):\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
