#!/usr/bin/env node
/**
 * Pictures of a lesson at chosen times: what the MCP tool lesson_preview gives an AI to look at (characters, costumes,
 * where a game's cards lie, the captions). The app plays the lesson from a scene on the same virtual clock as the MP4
 * exporter (autoplay, record mode: games play themselves), and the player is captured at each time.
 *
 *   node lesson_frames.mjs --story <id> --url <app url> [--package x.lesson.zip] [--scene 2] [--at 0.5,2,4]
 *                          [--out dir] [--width 960]
 *
 * --at: seconds from the start of --scene (default 0.5, 2, 4). With --package the lesson comes from the package (as in
 * export_video.mjs: the site needs nothing of it), else from <url>/stories/<id>/.
 * Writes <out>/<id>-s<scene>-<t>s.png and answers on stdout:
 *   {story, scene, frames: [{at, file, sceneIdx, lineId}], done, errors}
 * Exit code 1 when the page had errors (a missing image or clip, an exception) or the stage never got ready.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPackage } from "./lib/lessonPackage.mjs";
import { pinStageSize } from "./lib/stage.mjs";

const require = createRequire(import.meta.url);
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseFrameArgs(argv) {
  const opts = { story: "", url: "", package: "", scene: 0, at: [0.5, 2, 4], out: "", width: 960 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === "--story") opts.story = next();
    else if (a === "--url") opts.url = next().replace(/\/+$/, "");
    else if (a === "--package") opts.package = next();
    else if (a === "--scene") opts.scene = Math.max(0, Number.parseInt(next(), 10) || 0);
    else if (a === "--at") opts.at = next().split(",").map(Number).filter((t) => Number.isFinite(t) && t >= 0);
    else if (a === "--out") opts.out = next();
    else if (a === "--width") opts.width = Math.max(320, Number.parseInt(next(), 10) || 960);
    else throw new Error(`unknown argument ${a}`);
  }
  if (!opts.url) throw new Error("--url: the app (web/dist served, e.g. by the MCP tool or npm run preview)");
  if (!opts.story && !opts.package) throw new Error("--story <id> or --package <file>");
  if (!opts.at.length) throw new Error("--at: seconds, e.g. 0.5,2,4");
  opts.at.sort((a, b) => a - b);
  return opts;
}

async function main() {
  const opts = parseFrameArgs(process.argv);
  const pkg = opts.package ? readPackage(path.resolve(opts.package)) : null;
  if (pkg) {
    if (opts.story && opts.story !== pkg.manifest.id) throw new Error(`--story ${opts.story} but the package is "${pkg.manifest.id}"`);
    opts.story = pkg.manifest.id;
  }
  const out = path.resolve(opts.out || path.join(path.dirname(fileURLToPath(import.meta.url)), "out", "frames"));
  fs.mkdirSync(out, { recursive: true });
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
  const errors = [];
  const frames = [];
  let done = false;
  try {
    const page = await (await browser.newContext({ viewport: { width: Math.max(1100, opts.width + 140), height: 1000 }, deviceScaleFactor: 1 })).newPage();
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !/\/favicon\.ico$/.test(m.location()?.url ?? "")) errors.push(`console: ${m.text()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
    });
    await page.clock.pauseAt(1000);
    let target = `${opts.url}/?story=${encodeURIComponent(opts.story)}&scene=${opts.scene}&autoplay=true&record=1`;
    if (pkg) {
      await page.route("**/__jp_package__/**", (route) => route.fulfill({ status: 200, contentType: "application/zip", body: pkg.bytes }));
      target += `&package=${encodeURIComponent(`__jp_package__/${pkg.name}`)}`;
    }
    await page.goto(target, { waitUntil: "load" });
    const readyBy = Date.now() + 30000;
    while (!(await page.evaluate(() => window.__JP_STAGE_READY__ === true))) {
      if (Date.now() > readyBy) throw new Error(`the stage never got ready (${errors.slice(0, 3).join("; ") || "assets failed to load?"})`);
      await realSleep(100);
    }
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await pinStageSize(page, opts.width);
    const el = (await page.$(".cine-player")) ?? (await page.$(".canvas-viewport"));
    // frame by frame (30 fps) as the exporter steps, so every animation frame callback runs
    let nowMs = 0;
    for (const at of opts.at) {
      const until = Math.round(at * 1000);
      while (nowMs < until) {
        const step = Math.min(1000 / 30, until - nowMs);
        await page.clock.runFor(step);
        nowMs += step;
      }
      const file = path.join(out, `${opts.story}-s${opts.scene}-${at.toFixed(2)}s.png`);
      await el.screenshot({ path: file, type: "png", animations: "disabled", caret: "hide" });
      const where = await page.evaluate(() => {
        const ev = window.__JP_STORY_EVENTS__ || [];
        const scene = [...ev].reverse().find((e) => e.type === "scene");
        const voice = [...ev].reverse().find((e) => e.type === "voice");
        return { sceneIdx: scene ? scene.sceneIdx : null, lineId: voice ? voice.lineId ?? null : null, done: window.__JP_STORY_DONE__ === true };
      });
      done = where.done;
      frames.push({ at, file, sceneIdx: where.sceneIdx, lineId: where.lineId });
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(JSON.stringify({ story: opts.story, scene: opts.scene, frames, done, errors }, null, 1) + "\n");
  return errors.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      process.stdout.write(JSON.stringify({ error: String(err && err.message ? err.message : err) }) + "\n");
      process.exit(2);
    }
  );
}
