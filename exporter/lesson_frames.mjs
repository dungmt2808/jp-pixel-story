#!/usr/bin/env node
/**
 * Pictures of a lesson at chosen times: what the MCP tool lesson_preview gives an AI to look at (characters, costumes,
 * where a game's cards lie, the captions). The app plays the lesson from a scene on the same virtual clock as the MP4
 * exporter (autoplay, record mode: games play themselves), and the player is captured at each time.
 *
 *   node lesson_frames.mjs --story <id> --url <app url> [--package x.lesson.zip] [--scene 2] [--at 0.5,2,4]
 *                          [--out dir] [--width 960] [--aspect 9:16] [--grid] [--marks '[{"label":"tanu","x":120,"y":174}]']
 *   node lesson_frames.mjs --story <id> --url <app url> --line l05 [--at start,mid,end,1.5]
 *
 * --aspect 9:16: the phone-shaped player of a vertical video (--width is then the picture's width, default 1080).
 * --line <id>: seek to a line (a scene's line, or a game's step / done line) and take --at from where it starts:
 * seconds, or start (0.1 s in), mid, end (0.1 s before its clip ends); default start, mid, end. The player opens its
 * scene at that line (?scene=&line=, the earlier lines' cues played) or, for a game's line, plays the scene to it.
 * --at: seconds from the start of --scene (default 0.5, 2, 4). With --package the lesson comes from the package (as in
 * export_video.mjs: the site needs nothing of it), else from <url>/stories/<id>/.
 * --grid: the 320×200 stage coordinates drawn over it (a line every 20 px, numbers every 40) and --marks (people's
 * feet, game cards and spots, as stage x, y) as labelled crosses — to place targets on the object a line names
 * (AGENTS.md rule 5) instead of guessing.
 * Writes <out>/<id>-s<scene>-<t>s.png and answers on stdout:
 *   {story, scene, frames: [{at, file, sceneIdx, lineId}], done, errors}   (with --line also line: {id, scene, sec})
 * Exit code 1 when the page had errors (a missing image or clip, an exception) or the stage never got ready.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromium } from "./lib/browser.mjs";
import { readPackage } from "./lib/lessonPackage.mjs";
import { captureLayout, pinPlayer } from "./lib/stage.mjs";
import { lessonText, loadWebFonts } from "./lib/webFonts.mjs";

const require = createRequire(import.meta.url);
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseFrameArgs(argv) {
  const opts = { story: "", url: "", package: "", scene: 0, line: "", at: null, out: "", width: 960, aspect: "16:10", grid: false, marks: [] };
  let widthGiven = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === "--story") opts.story = next();
    else if (a === "--url") opts.url = next().replace(/\/+$/, "");
    else if (a === "--package") opts.package = next();
    else if (a === "--scene") opts.scene = Math.max(0, Number.parseInt(next(), 10) || 0);
    else if (a === "--line") opts.line = next();
    else if (a === "--at") opts.at = next().split(",").map((t) => t.trim()).filter(Boolean).map((t) => (LINE_MARKS.includes(t) ? t : Number(t)));
    else if (a === "--out") opts.out = next();
    else if (a === "--width") {
      opts.width = Math.max(320, Number.parseInt(next(), 10) || 960);
      widthGiven = true;
    } else if (a === "--aspect") opts.aspect = next() === "9x16" ? "9:16" : argv[i];
    else if (a === "--grid") opts.grid = true;
    else if (a === "--marks") {
      const m = JSON.parse(next());
      if (!Array.isArray(m)) throw new Error("--marks: a JSON list of {label, x, y, r?}");
      opts.marks = m.filter((k) => k && Number.isFinite(k.x) && Number.isFinite(k.y)).map((k) => ({ label: String(k.label ?? ""), x: k.x, y: k.y, r: Number(k.r) || 0 }));
    }
    else throw new Error(`unknown argument ${a}`);
  }
  if (!opts.url) throw new Error("--url: the app (web/dist served, e.g. by the MCP tool or npm run preview)");
  if (!opts.story && !opts.package) throw new Error("--story <id> or --package <file>");
  opts.at ??= opts.line ? ["start", "mid", "end"] : [0.5, 2, 4];
  if (opts.at.some((t) => typeof t === "number" && !(Number.isFinite(t) && t >= 0))) throw new Error("--at: seconds ≥ 0, e.g. 0.5,2,4");
  if (!opts.line && opts.at.some((t) => typeof t === "string")) throw new Error(`--at ${LINE_MARKS.join(" / ")}: with --line`);
  if (!opts.at.length) throw new Error("--at: seconds, e.g. 0.5,2,4");
  if (opts.aspect !== "16:10" && opts.aspect !== "9:16") throw new Error(`--aspect ${opts.aspect}: 16:10 or 9:16`);
  if (opts.aspect === "9:16" && !widthGiven) opts.width = 1080;
  if (!opts.line) opts.at.sort((a, b) => a - b);
  return opts;
}

const LINE_MARKS = ["start", "mid", "end"];

/** where line `id` is: its scene, and its index among the scene's lines (-1: a game's step / done line) */
export function findLine(story, id) {
  for (const [s, sc] of (story?.scenes ?? []).entries()) {
    const k = (sc.lines ?? []).findIndex((l) => l?.id === id);
    if (k >= 0) return { scene: s, index: k };
    const inter = sc.interaction ?? {};
    const game = [...(inter.stepLines ?? []), inter.doneLine, ...(inter.doneLines ?? [])];
    if (game.some((l) => l?.id === id)) return { scene: s, index: -1 };
  }
  return null;
}

/** --at against a line that started `startMs` (page clock) and lasts `sec`: page times in order, with their labels */
export function lineTimes(at, startMs, sec) {
  const durMs = Math.max(0, sec * 1000);
  const of = (t) => (t === "start" ? Math.min(100, durMs / 2) : t === "mid" ? durMs / 2 : t === "end" ? Math.max(durMs / 2, durMs - 100) : t * 1000);
  return at
    .map((t) => ({ label: typeof t === "number" ? `${t.toFixed(2)}s` : t, ms: Math.round(startMs + of(t)) }))
    .sort((a, b) => a.ms - b.ms);
}

/** an SVG over the stage in its own 320×200 coordinates: grid lines, their numbers, labelled marks */
export function gridSvg(marks = []) {
  const parts = [];
  for (let x = 0; x <= 320; x += 20) parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="200" stroke="${x % 40 ? "#ffffff" : "#ffe14a"}" stroke-opacity="${x % 40 ? 0.35 : 0.7}" stroke-width="${x % 40 ? 0.25 : 0.4}"/>`);
  for (let y = 0; y <= 200; y += 20) parts.push(`<line x1="0" y1="${y}" x2="320" y2="${y}" stroke="${y % 40 ? "#ffffff" : "#ffe14a"}" stroke-opacity="${y % 40 ? 0.35 : 0.7}" stroke-width="${y % 40 ? 0.25 : 0.4}"/>`);
  const txt = (x, y, t, fill, anchor = "start") =>
    `<text x="${x}" y="${y}" font-family="monospace" font-size="5" fill="${fill}" stroke="#000" stroke-width="0.9" paint-order="stroke" text-anchor="${anchor}">${t}</text>`;
  for (let x = 40; x < 320; x += 40) parts.push(txt(x + 1, 6, x, "#ffe14a"));
  for (let y = 40; y < 200; y += 40) parts.push(txt(1, y - 1, y, "#ffe14a"));
  for (const m of marks) {
    const esc = String(m.label).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    if (m.r > 0) parts.push(`<circle cx="${m.x}" cy="${m.y}" r="${m.r}" fill="none" stroke="#ff4fd8" stroke-width="0.6" stroke-dasharray="2 1"/>`);
    parts.push(`<path d="M${m.x - 3} ${m.y}h6M${m.x} ${m.y - 3}v6" stroke="#ff4fd8" stroke-width="0.8"/>`);
    parts.push(txt(m.x + 3, m.y - 2, `${esc} ${Math.round(m.x)},${Math.round(m.y)}`, "#ffb8f0"));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:50">${parts.join("")}</svg>`;
}

async function main() {
  const opts = parseFrameArgs(process.argv);
  const pkg = opts.package ? readPackage(path.resolve(opts.package)) : null;
  if (pkg) {
    if (opts.story && opts.story !== pkg.manifest.id) throw new Error(`--story ${opts.story} but the package is "${pkg.manifest.id}"`);
    opts.story = pkg.manifest.id;
  }
  // --line: its scene, and where the player opens it (?line= for a scene's line; a game's line is played up to)
  let lineAt = null;
  if (opts.line) {
    const story = pkg ? pkg.story : await (await fetch(`${opts.url}/stories/${encodeURIComponent(opts.story)}/story.json`)).json();
    lineAt = findLine(story, opts.line);
    if (!lineAt) throw new Error(`no line "${opts.line}" in ${opts.story} (a scene's line, a game's stepLines / doneLine / doneLines)`);
    opts.scene = lineAt.scene;
  }
  const out = path.resolve(opts.out || path.join(path.dirname(fileURLToPath(import.meta.url)), "out", "frames"));
  fs.mkdirSync(out, { recursive: true });
  const { chromium } = require("playwright");
  const browser = await launchChromium(chromium, { args: ["--autoplay-policy=no-user-gesture-required"] });
  const errors = [];
  const frames = [];
  let done = false;
  try {
    const layout = captureLayout(opts.aspect, opts.width);
    const page = await (await browser.newContext({ viewport: layout.viewport, deviceScaleFactor: layout.dpr })).newPage();
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !/\/favicon\.ico$/.test(m.location()?.url ?? "")) errors.push(`console: ${m.text()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
    });
    await page.clock.pauseAt(1000);
    const from = lineAt && lineAt.index > 0 ? `&line=${lineAt.index}` : "";
    let target = `${opts.url}/?story=${encodeURIComponent(opts.story)}&scene=${opts.scene}${from}&autoplay=true&record=1${layout.query}`;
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
    await loadWebFonts(page, await lessonText(page)); // a caption's font slice is there when its frame is shot
    await pinPlayer(page, layout);
    if (opts.grid) {
      await page.evaluate((svg) => {
        const vp = document.querySelector(".canvas-viewport");
        if (!vp) return;
        if (getComputedStyle(vp).position === "static") vp.style.position = "relative";
        const holder = document.createElement("div");
        holder.id = "__lesson_grid__";
        holder.innerHTML = svg;
        vp.appendChild(holder.firstChild);
      }, gridSvg(opts.marks));
    }
    const el = (await page.$(".cine-player")) ?? (await page.$(".canvas-viewport"));
    // frame by frame (30 fps) as the exporter steps, so every animation frame callback runs
    let nowMs = 0;
    const runTo = async (until) => {
      while (nowMs < until) {
        const step = Math.min(1000 / 30, until - nowMs);
        await page.clock.runFor(step);
        nowMs += step;
      }
    };
    // a scene's marks are seconds; a line's (start / mid / end / seconds) are placed once the line plays, below
    let shots = lineAt ? [] : opts.at.map((t) => ({ label: `${t.toFixed(2)}s`, ms: Math.round(t * 1000), at: t }));
    if (lineAt) {
      // play to the line (its voice event), then the marks against where it started
      let seen = null;
      while (!(seen = await page.evaluate((id) => {
        const ev = (window.__JP_STORY_EVENTS__ || []).find((e) => e.type === "voice" && e.lineId === id);
        return ev ? { ago: performance.now() - ev.perfMs, sec: ev.durationSec ?? 0 } : null;
      }, opts.line))) {
        if (nowMs > 180000) throw new Error(`line ${opts.line} did not play within 180 s of scene ${opts.scene}`);
        await runTo(nowMs + 1000 / 30);
      }
      lineAt = { id: opts.line, ...lineAt, sec: seen.sec, sceneSec: Math.round(nowMs - seen.ago) / 1000 };
      shots = lineTimes(opts.at, nowMs - seen.ago, seen.sec).map((s) => ({ ...s, at: s.label }));
    }
    for (const shot of shots) {
      await runTo(shot.ms);
      const name = lineAt ? `${opts.line}-${shot.label}` : `s${opts.scene}-${shot.label}`;
      const file = path.join(out, `${opts.story}-${name}${opts.aspect === "9:16" ? "-9x16" : ""}${opts.grid ? "-grid" : ""}.png`);
      await el.screenshot({ path: file, type: "png", animations: "disabled", caret: "hide" });
      const where = await page.evaluate(() => {
        const ev = window.__JP_STORY_EVENTS__ || [];
        const scene = [...ev].reverse().find((e) => e.type === "scene");
        const voice = [...ev].reverse().find((e) => e.type === "voice");
        return { sceneIdx: scene ? scene.sceneIdx : null, lineId: voice ? voice.lineId ?? null : null, done: window.__JP_STORY_DONE__ === true };
      });
      done = where.done;
      frames.push({ at: shot.at, ...(lineAt ? { sceneSec: Math.round(nowMs) / 1000 } : {}), file, sceneIdx: where.sceneIdx, lineId: where.lineId });
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(JSON.stringify({ story: opts.story, scene: opts.scene, ...(lineAt ? { line: lineAt } : {}), frames, done, errors }, null, 1) + "\n");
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
