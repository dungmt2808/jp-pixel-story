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
 *   node export_video.mjs --story my-lesson --url http://… --public /tmp/x/public  # clips of a lesson served from elsewhere
 *   node export_video.mjs --package my-lesson.lesson.zip [--url http://…]  # a lesson package (タヌ Studio "📦 Xuất gói"):
 *       checked like the app does, handed to the page as `?package=` (nothing of the lesson needs to be on the site),
 *       its own clips mixed; the credits (VOICEVOX:<character>, …) go into the MP4's metadata and <out>.credits.txt
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractPackage, readPackage } from "./lib/lessonPackage.mjs";
import { buildAudioPlan, buildBgmPlan, buildMuxArgs, findOverlaps, frameStepMs, parseArgs } from "./lib/timeline.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const webPublic = path.join(repoRoot, "web", "public");
const require = createRequire(import.meta.url);

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, maxMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await realSleep(250);
  }
  throw new Error(`Timed out waiting for web server at ${url}`);
}

async function startPreview() {
  console.log("Building web app and starting Vite preview server...");
  execFileSync("npm", ["run", "build"], { cwd: path.join(repoRoot, "web"), stdio: "inherit" });
  const port = 4300 + Math.floor(Math.random() * 500);
  const proc = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: path.join(repoRoot, "web"),
    stdio: "ignore",
  });
  const url = `http://127.0.0.1:${port}`;
  await waitForHttp(url);
  return { proc, url };
}

/**
 * Pin `.canvas-viewport` to an exact integer multiple of the 320x200 virtual canvas
 * (960x600 = 3x by default) so every virtual pixel becomes the same number of video pixels.
 */
async function pinStageSize(page, width) {
  const height = Math.round((width * 200) / 320);
  // Player v2 (cine-player): pin the whole player width; the stage inside keeps 16:10 = exact 3x.
  await page.addStyleTag({
    content:
      `.cine-player{width:${width}px!important;max-width:none!important}` +
      `.canvas-viewport{width:${width}px!important;height:${height}px!important;max-width:none!important;aspect-ratio:auto!important;flex:none!important}`,
  });
  const box = await page.evaluate(() => {
    const r = document.querySelector(".canvas-viewport")?.getBoundingClientRect();
    return r ? { w: r.width, h: r.height } : null;
  });
  if (!box || Math.round(box.w) !== width || Math.round(box.h) !== height) {
    console.warn(`! stage is ${JSON.stringify(box)}, wanted ${width}x${height}`);
  }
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

async function main() {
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
  const outPath = path.resolve(opts.out || path.join(__dirname, "out", `${opts.story}.mp4`));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  let server = null;
  let baseUrl = opts.url;
  if (!baseUrl) {
    server = await startPreview();
    baseUrl = server.url;
  }

  const errors = [];
  const browser = await chromium.launch({
    channel: process.env.PW_CHANNEL || undefined, // PW_CHANNEL=chrome: use an installed Chrome instead of Playwright's download
    executablePath: process.env.PW_EXECUTABLE || undefined, // PW_EXECUTABLE=/path/to/chromium: a browser of another Playwright version
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  let report;
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 1000 }, deviceScaleFactor: 1 });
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

    // Freeze time BEFORE the app runs: nothing animates until we step the clock. pauseAt alone installs the clock
    // already paused, so the page's performance.now() starts at exactly 0. With install() first, the real 1–4 ms
    // between the two calls were replayed into the page's clock: the story started 1–4 ms off the 16 ms animation-frame
    // grid, differently in every run, so a frame in a scene's dither dissolve could be one dither level apart between
    // two MP4s of the same lesson (4.31% of the pixels at 9.31 s in the release E2E).
    await page.clock.pauseAt(1000);
    let target = `${baseUrl}/?story=${encodeURIComponent(opts.story)}&autoplay=true&record=1`;
    if (pkg) {
      // the page fetches the package from its own origin; nothing of the lesson needs to be on the site
      await page.route("**/__jp_package__/**", (route) => route.fulfill({ status: 200, contentType: "application/zip", body: pkg.bytes }));
      target += `&package=${encodeURIComponent(`__jp_package__/${pkg.name}`)}`;
    }
    console.log(`Rendering ${target} (${opts.check ? "check mode" : `${opts.fps} fps`})`);
    await page.goto(target, { waitUntil: "load" });

    const readyBy = Date.now() + 30000;
    while (!(await page.evaluate(() => window.__JP_STAGE_READY__ === true))) {
      if (Date.now() > readyBy) throw new Error("Stage never became ready (assets failed to load?)");
      await realSleep(100);
    }
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const shown = await page.evaluate(() => window.__JP_CREDITS__ ?? null);
    if (pkg) {
      const opened = await page.evaluate(() => window.__JP_PACKAGE__ ?? null);
      if (!opened || opened.id !== pkg.manifest.id) throw new Error(`the page did not open the package (${JSON.stringify(opened)})`);
    }
    const credits = creditsOf(shown, pkg);
    if (!opts.check) await pinStageSize(page, opts.width);
    const t0 = await page.evaluate(() => performance.now());

    // record the whole cinematic player (tool bar + stage + caption bar) when present
    const el = (await page.$(".cine-player")) ?? (await page.$(".canvas-viewport"));
    let ffmpeg = null;
    const tmpVideo = `${outPath}.video.mp4`;
    if (!opts.check) {
      ffmpeg = spawn(
        "ffmpeg",
        ["-y", "-v", "error", "-f", "image2pipe", "-framerate", String(opts.fps), "-c:v", "png", "-i", "-",
          // yuv420p needs even dimensions (a 599px-high element made the old encoder exit instantly)
          "-vf", "crop=trunc(iw/2)*2:trunc(ih/2)*2",
          "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-r", String(opts.fps), tmpVideo],
        { stdio: ["pipe", "inherit", "inherit"] }
      );
      ffmpeg.exitCode_ = null;
      ffmpeg.on("close", (code) => {
        ffmpeg.exitCode_ = code;
      });
      ffmpeg.stdin.on("error", () => {}); // surfaced through exitCode_ below
    }

    const stepFps = opts.check ? 20 : opts.fps; // check mode only needs coarse steps
    const maxFrames = Math.ceil(opts.maxSec * stepFps);
    const tailFrames = Math.round(opts.tailSec * stepFps);
    let frames = 0;
    let doneAt = -1;
    const started = Date.now();
    for (let i = 0; ; i++) {
      if (ffmpeg) {
        if (ffmpeg.exitCode_ !== null) throw new Error(`ffmpeg exited early with code ${ffmpeg.exitCode_}`);
        const png = await el.screenshot({ type: "png", animations: "disabled", caret: "hide" });
        if (!ffmpeg.stdin.write(png)) {
          // wait for drain OR an ffmpeg crash (never hang forever on a dead pipe)
          await new Promise((r) => {
            ffmpeg.stdin.once("drain", r);
            ffmpeg.once("close", r);
          });
        }
      }
      frames++;
      await page.clock.runFor(frameStepMs(i, stepFps));
      if (doneAt < 0 && (await page.evaluate(() => window.__JP_STORY_DONE__ === true))) doneAt = i;
      if (doneAt >= 0 && i - doneAt >= tailFrames) break;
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
      if (!opts.check && i % (opts.fps * 5) === 0 && i > 0) {
        console.log(`  ${(i / opts.fps).toFixed(0)}s rendered (${((Date.now() - started) / 1000).toFixed(0)}s wall)`);
      }
    }

    const events = await page.evaluate(() => window.__JP_STORY_EVENTS__ ?? []);
    const { clips, missing } = buildAudioPlan(events, t0, (u) => resolveAudio(u, audioDir));
    const overlaps = findOverlaps(clips);
    const durationSec = frames / stepFps;
    const bgmPlan = buildBgmPlan(events, t0, Math.round(durationSec * 1000));

    if (ffmpeg) {
      ffmpeg.stdin.end();
      const code = ffmpeg.exitCode_ !== null ? ffmpeg.exitCode_ : await new Promise((r) => ffmpeg.on("close", r));
      if (code !== 0) throw new Error(`ffmpeg (video) exited with ${code}`);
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
      execFileSync("ffmpeg", buildMuxArgs(tmpVideo, mixed, outPath, bgmFiles, { metadata: credits.metadata }), { stdio: "inherit" });
      fs.writeFileSync(`${outPath}.credits.txt`, credits.lines.join("\n") + "\n");
      fs.rmSync(tmpVideo, { force: true });
      for (const b of bgmFiles) fs.rmSync(b.file, { force: true });
    }

    report = {
      story: opts.story,
      mode: opts.check ? "check" : "video",
      fps: stepFps,
      frames,
      durationSec: Number(durationSec.toFixed(3)),
      voiceClips: clips.filter((c) => c.kind === "voice").length,
      sfxClips: clips.filter((c) => c.kind === "sfx").length,
      bgm: bgmPlan,
      // when each scene starts in the video (seconds): to look at a scene's frames
      scenes: events
        .filter((e) => e.type === "scene" && typeof e.perfMs === "number")
        .map((e) => ({ sceneIdx: e.sceneIdx, atSec: Number(((e.perfMs - t0) / 1000).toFixed(3)) })),
      clips,
      credits: { voices: shown?.voices ?? [], lines: credits.lines },
      package: pkg ? { file: pkg.name, sha256: pkg.sha256, id: pkg.manifest.id, files: pkg.files.size } : null,
      missingAudio: missing,
      overlaps,
      errors,
      output: opts.check ? null : outPath,
    };
    const reportPath = opts.check
      ? path.join(path.dirname(outPath), `${opts.story}.check.json`)
      : `${outPath}.timeline.json`;
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    await context.close();
  } finally {
    await browser.close();
    if (server) server.proc.kill();
    if (pkgDir) fs.rmSync(pkgDir, { recursive: true, force: true });
  }

  const problems = [
    ...report.errors,
    ...report.missingAudio.map((u) => `missing audio file: ${u}`),
    ...report.overlaps.map((o) => `voices overlap: ${o.a} / ${o.b} by ${o.overlapMs}ms`),
  ];
  console.log(
    `${report.story}: ${report.durationSec}s, ${report.frames} frames, ${report.voiceClips} voice clips, ` +
      `${report.sfxClips} sfx, ${report.bgm.length} bgm segment(s)` +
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
