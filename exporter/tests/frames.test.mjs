/**
 * Unit tests of lesson_frames.mjs (what lesson_preview asks: --grid / --marks, the 320×200 grid it lays over the stage)
 * and of lib/browser.mjs (the Chromium the exporter's scripts start when Playwright's own was never installed).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findLine, gridSvg, lineTimes, parseFrameArgs } from "../lesson_frames.mjs";
import { RENDER_ARGS, launchChromium, machineBrowsers } from "../lib/browser.mjs";
import { PORTRAIT_SAFE, captureLayout } from "../lib/stage.mjs";
import { parseArgs } from "../lib/timeline.mjs";

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

await test("--grid and --marks: marks are kept with a number x and y; anything else is left out", () => {
  const argv = ["node", "lesson_frames.mjs", "--url", "http://x/", "--story", "aisatsu", "--grid", "--marks",
    JSON.stringify([{ label: "tanu", x: 120, y: 174 }, { label: "つき", x: 58, y: 30, r: 12 }, { label: "bad", x: "a", y: 3 }, null])];
  const o = parseFrameArgs(argv);
  assert.equal(o.grid, true);
  assert.equal(o.url, "http://x");
  assert.deepEqual(o.marks, [{ label: "tanu", x: 120, y: 174, r: 0 }, { label: "つき", x: 58, y: 30, r: 12 }]);
  assert.equal(parseFrameArgs(["node", "f", "--url", "u", "--story", "s"]).grid, false);
  assert.throws(() => parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--marks", "{}"]), /--marks: a JSON list/);
});

await test("--line: seek to a line (a scene's, or a game's), --at start / mid / end against its clip", () => {
  const o = parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--line", "l05"]);
  assert.deepEqual([o.line, o.at], ["l05", ["start", "mid", "end"]], "the line's start, middle and end by default");
  assert.deepEqual(parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--line", "l05", "--at", "end,0.5,start"]).at, ["end", 0.5, "start"]);
  assert.throws(() => parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--at", "mid"]), /with --line/);
  assert.throws(() => parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--line", "l1", "--at", "soon"]), /seconds/);
  assert.deepEqual(parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--at", "4,0.5"]).at, [0.5, 4], "scene times in order");
  const story = { scenes: [
    { lines: [{ id: "l01" }, { id: "l02" }] },
    { lines: [{ id: "l03" }], interaction: { stepLines: [{ id: "s1" }], doneLine: { id: "d1" }, doneLines: [{ id: "d2" }] } },
  ] };
  assert.deepEqual(findLine(story, "l02"), { scene: 0, index: 1 });
  assert.deepEqual(findLine(story, "l03"), { scene: 1, index: 0 });
  for (const id of ["s1", "d1", "d2"]) assert.deepEqual(findLine(story, id), { scene: 1, index: -1 }, `${id}: played up to`);
  assert.equal(findLine(story, "zz"), null);
  // a 2 s line that started at 1000 ms of the page clock
  assert.deepEqual(lineTimes(["end", "start", "mid", 0.5], 1000, 2), [
    { label: "start", ms: 1100 }, { label: "0.50s", ms: 1500 }, { label: "mid", ms: 2000 }, { label: "end", ms: 2900 },
  ]);
  assert.deepEqual(lineTimes(["start", "end"], 0, 0.1).map((s) => s.ms), [50, 50], "a very short clip: both inside it");
});

await test("the grid: lines every 20 px (yellow every 40) with their numbers, each mark a cross + its coordinates, a radius a circle", () => {
  const svg = gridSvg([{ label: "<w1>", x: 70.4, y: 104, r: 0 }, { label: "つき", x: 58, y: 30, r: 12 }]);
  assert.match(svg, /^<svg [^>]*viewBox="0 0 320 200"/);
  assert.equal((svg.match(/<line /g) || []).length, 17 + 11, "x 0…320 and y 0…200 every 20");
  assert.equal((svg.match(/stroke="#ffe14a"/g) || []).length, 9 + 6, "every 40 px in yellow");
  assert.ok(svg.includes(">&lt;w1&gt; 70,104</text>"), "a label is escaped, its coordinates rounded");
  assert.ok(svg.includes('<circle cx="58" cy="30" r="12"') && svg.includes(">つき 58,30</text>"));
  assert.equal((svg.match(/<circle /g) || []).length, 1, "a mark without a radius has no circle");
  assert.ok(/pointer-events:none/.test(svg), "the grid never takes a click from the stage");
});

await test("browsers on the machine: Playwright's newest chromium-N first, then system ones; only files that are there", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pwb-"));
  for (const n of [1100, 1255]) {
    fs.mkdirSync(path.join(root, `chromium-${n}`, "chrome-linux"), { recursive: true });
    fs.writeFileSync(path.join(root, `chromium-${n}`, "chrome-linux", "chrome"), "");
  }
  fs.mkdirSync(path.join(root, "chromium_headless_shell-1300"));
  const found = machineBrowsers({ PLAYWRIGHT_BROWSERS_PATH: root }).filter((p) => p.startsWith(root));
  assert.deepEqual(found, [path.join(root, "chromium-1255", "chrome-linux", "chrome"), path.join(root, "chromium-1100", "chrome-linux", "chrome")]);
  fs.rmSync(root, { recursive: true, force: true });
});

await test("the pages that render frames rasterize on the CPU: pages at once in one browser draw the same text", () => {
  // with the (emulated) GPU shared by a parallel render's pages, their text was anti-aliased differently (CI)
  assert.ok(RENDER_ARGS.includes("--disable-gpu") && RENDER_ARGS.includes("--autoplay-policy=no-user-gesture-required"));
  const here = path.dirname(new URL(import.meta.url).pathname);
  for (const f of ["export_video.mjs", "lesson_frames.mjs"]) {
    const src = fs.readFileSync(path.join(here, "..", f), "utf8");
    const launches = src.match(/launchChromium\(chromium, \{[^}]*\}/g) ?? [];
    assert.ok(launches.length > 0 && launches.every((l) => l.includes("args: RENDER_ARGS")), `${f} launches with RENDER_ARGS`);
  }
});

await test("launchChromium: PW_EXECUTABLE outright; Playwright's own browser; on 'Executable doesn't exist' the next one that starts", async () => {
  const calls = [];
  const fake = (fail) => ({ launch: async (o) => { calls.push(o.executablePath || "default"); if (fail(o)) throw new Error(o.executablePath ? "bad exe" : "Executable doesn't exist at /x"); return { exe: o.executablePath || "default" }; } });
  assert.deepEqual(await launchChromium(fake(() => false), { headless: true }, { PW_EXECUTABLE: "/opt/c" }), { exe: "/opt/c" });
  assert.deepEqual(await launchChromium(fake(() => false), {}, {}), { exe: "default" });

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pwb-"));
  for (const n of [1, 2]) {
    fs.mkdirSync(path.join(root, `chromium-${n}`, "chrome-linux"), { recursive: true });
    fs.writeFileSync(path.join(root, `chromium-${n}`, "chrome-linux", "chrome"), "");
  }
  const newest = path.join(root, "chromium-2", "chrome-linux", "chrome"), older = path.join(root, "chromium-1", "chrome-linux", "chrome");
  calls.length = 0;
  const quiet = console.error;
  console.error = () => {};
  try {
    const b = await launchChromium(fake((o) => !o.executablePath || o.executablePath === newest), {}, { PLAYWRIGHT_BROWSERS_PATH: root });
    assert.deepEqual(b, { exe: older });
    assert.deepEqual(calls.slice(0, 3), ["default", newest, older]);
    // any other launch error is Playwright's to report, not a reason to try another browser
    await assert.rejects(launchChromium({ launch: async () => { throw new Error("crashed"); } }, {}, { PLAYWRIGHT_BROWSERS_PATH: root }), /crashed/);
  } finally {
    console.error = quiet;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("--aspect 9:16: a 1080x1920 phone player (540x960 CSS px at 2x), the app asked for it; 16:10 unchanged", () => {
  const v = captureLayout("9:16", 1080);
  assert.deepEqual([v.width, v.height, v.dpr, v.query], [1080, 1920, 2, "&aspect=9:16"]);
  assert.ok(v.viewport.width >= 540 && v.viewport.height >= 960);
  const l = captureLayout("16:10", 960);
  assert.deepEqual([l.dpr, l.query, l.height], [1, "", null]);
  assert.throws(() => captureLayout("4:3", 960), /--aspect 4:3/);
  // the exporter's options: 9:16 defaults to 1080 wide, --width still wins; 9x16 is the same
  assert.equal(parseArgs(["node", "x", "--aspect", "9:16"]).width, 1080);
  assert.equal(parseArgs(["node", "x", "--aspect", "9x16", "--width", "720"]).width, 720);
  assert.equal(parseArgs(["node", "x"]).aspect, "16:10");
  assert.throws(() => parseArgs(["node", "x", "--aspect", "1:1"]), /--aspect 1:1/);
  const f = parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--aspect", "9:16"]);
  assert.deepEqual([f.aspect, f.width], ["9:16", 1080]);
  assert.throws(() => parseFrameArgs(["node", "f", "--url", "u", "--story", "s", "--aspect", "2:1"]), /--aspect 2:1/);
});

await test("the apps' safe box of a 9:16 video is the web player's (engine/portrait.ts PORTRAIT_SAFE): 120-888 x 288-1248 of 1080x1920", () => {
  const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "web", "src", "engine", "portrait.ts"), "utf8");
  const m = src.match(/PORTRAIT_SAFE = \{ left: ([\d.]+) \/ 1080, right: ([\d.]+) \/ 1080, top: ([\d.]+) \/ 1920, bottom: ([\d.]+) \/ 1920 \}/);
  assert.ok(m, "portrait.ts declares PORTRAIT_SAFE");
  assert.deepEqual(m.slice(1).map(Number), [120, 888, 288, 1248]);
  assert.deepEqual(PORTRAIT_SAFE, { left: 120 / 1080, right: 888 / 1080, top: 288 / 1920, bottom: 1248 / 1920 });
});

console.log(`\nALL ${passed} FRAMES / BROWSER TESTS PASSED!`);
