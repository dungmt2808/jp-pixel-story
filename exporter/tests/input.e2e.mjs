#!/usr/bin/env node
/**
 * Real-input E2E: the other stage checks drive interactions through the autoplay cursor, which calls
 * the stage's handlers directly. This one plays like a visitor: mouse events on the canvas, on a desktop
 * and a phone-sized viewport (touch enabled), and checks each interaction completes (its done line shows).
 *
 *   - hachiko every_evening: turn the station clock's minute hand from 4:48 to 5:30 (interaction `turn`);
 *   - tsuru-ongaeshi slide_fusuma: slide the fusuma open (interaction `slide`);
 *   - omusubi-kororin mouse_house: pound the mochi, 6 clicks on the rhythm button (interaction `pump`).
 *   - tsukimi engawa_count: drag five dango from the plate onto the sanbō, fast (a `pool`; ピヨ's counts queue);
 *   - tsukimi engawa_paku: tap タヌ outside the mini-game and it reacts (people `onTap`, logged as `tap:tanu`).
 *   - lip-sync clock (desktop): ⏸ holds the mouths where the voice stopped; at 1.25x / 0.75x they run at that rate
 *     (window.__JP_LIP_PROBE__ = the clip time the mouths are drawn at); the line's own clock (emotes, camera moves)
 *     does the same, and the backdrop / weather clock holds while paused.
 *   - a word card (a tapped vocabulary word) pauses the lesson and closing it plays on; a telop stays up while paused.
 *   - youbi-uta live: the village is reused between its redraws with its light rays drawn once (no brightness flicker).
 *
 * Usage: node tests/input.e2e.mjs --url http://127.0.0.1:4173 [--shots out/input]
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const base = arg("--url", "http://127.0.0.1:4173");
const shots = arg("--shots", path.join(__dirname, "..", "out", "input"));
fs.mkdirSync(shots, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");

async function stagePoint(page, x, y) {
  const box = await page.locator(".cine-stage canvas").first().boundingBox();
  return [box.x + (x / 320) * box.width, box.y + (y / 200) * box.height];
}

const turnClock = async (page) => {
  // grab the minute hand at 4:48 (0.8 of a turn) and drag it clockwise 0.7 turn (+ a little) around (252, 64)
  const [cx, cy, r] = [252, 64, 25];
  const at = (a) => stagePoint(page, cx + Math.sin(a) * r, cy - Math.cos(a) * r);
  const a0 = 0.8 * 2 * Math.PI;
  let [x, y] = await at(a0);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 60; i++) {
    [x, y] = await at(a0 + (0.75 * 2 * Math.PI * i) / 60);
    await page.mouse.move(x, y, { steps: 2 });
  }
  await page.mouse.up();
};

const slideDoor = async (page) => {
  let [x, y] = await stagePoint(page, 242, 98);
  await page.mouse.move(x, y);
  await page.mouse.down();
  [x, y] = await stagePoint(page, 204, 99);
  await page.mouse.move(x, y, { steps: 25 });
  await page.mouse.up();
};

const pumpMochi = async (page) => {
  for (let i = 0; i < 6; i++) {
    const [x, y] = await stagePoint(page, 164 + (i % 2 ? 5 : -5), 112);
    await page.mouse.click(x, y);
    await page.waitForTimeout(450);
  }
};

const dragDango = async (page) => {
  const plate = [[139, 177.5], [132, 177.5], [125, 177.5], [142.5, 184], [135.5, 184]];
  for (const [px, py] of plate) {
    let [x, y] = await stagePoint(page, px, py);
    await page.mouse.move(x, y);
    await page.mouse.down();
    [x, y] = await stagePoint(page, 172, 160);
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(250); // faster than ピヨ counts: the lines queue
  }
};

// done-line text to wait for: kana only (ruby puts the reading inside the text of a kanji)
const CASES = [
  ["hachiko-turn", "?story=hachiko&scene=3", turnClock, "おかえりなさい"],
  ["tsuru-slide", "?story=tsuru-ongaeshi&scene=4", slideDoor, "なんと"],
  ["omusubi-pump", "?story=omusubi-kororin&scene=5", pumpMochi, "やわらかくて"],
  ["tsukimi-drag", "?story=tsukimi&scene=1", dragDango, "いつつ"],
];
const VIEWPORTS = [
  ["desktop", { viewport: { width: 1100, height: 900 } }],
  ["phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
];

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || undefined, // PW_CHANNEL=chrome: use an installed Chrome instead of Playwright's download
  executablePath: process.env.PW_EXECUTABLE || undefined, // PW_EXECUTABLE=/path/to/chromium: a browser of another Playwright version
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const failed = [];
try {
  for (const [vpName, opts] of VIEWPORTS) {
    for (const [label, query, act, doneText] of CASES) {
      const page = await browser.newPage(opts);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}/${query}`, { waitUntil: "load" });
      await page.locator(".cine-hint").waitFor({ timeout: 60000 }); // the lines are over, the game is on
      await page.waitForTimeout(400);
      await act(page);
      const done = await page
        .locator(".cine-caption")
        .filter({ hasText: doneText })
        .waitFor({ timeout: 20000 })
        .then(() => true, () => false);
      await page.screenshot({ path: path.join(shots, `${label}-${vpName}.png`) });
      const ok = done && !errors.length;
      console.log(`${ok ? "✓" : "✗"} ${label} (${vpName})${errors.length ? ": " + errors.join(" | ") : done ? "" : ": not completed"}`);
      if (!ok) failed.push(`${label}-${vpName}`);
      await page.close();
    }
  }
  // a tap on a mascot outside any mini-game: it reacts (no interaction on screen, so no .cine-hint to wait for)
  for (const [vpName, opts] of VIEWPORTS) {
    const page = await browser.newPage(opts);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/?story=tsukimi&scene=2`, { waitUntil: "load" });
    await page.locator(".cine-stage canvas").first().waitFor();
    await page.waitForTimeout(1500);
    const [x, y] = await stagePoint(page, 98, 160); // タヌ's body
    if (opts.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await page.waitForTimeout(400);
    const tapped = await page.evaluate(() => (window.__JP_STORY_EVENTS__ || []).some((e) => e.lineId === "tap:tanu"));
    await page.screenshot({ path: path.join(shots, `tsukimi-tap-${vpName}.png`) });
    const ok = tapped && !errors.length;
    console.log(`${ok ? "✓" : "✗"} tsukimi-tap (${vpName})${errors.length ? ": " + errors.join(" | ") : tapped ? "" : ": no reaction"}`);
    if (!ok) failed.push(`tsukimi-tap-${vpName}`);
    await page.close();
  }
  // the lip-sync clock follows the voice: paused with it, at its playback rate (a 13.8 s line, real buttons)
  {
    const page = await browser.newPage(VIEWPORTS[0][1]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => { window.__JP_LIP_PROBE__ = { frames: 0 }; });
    await page.goto(`${base}/?story=jlpt-n4-2025-12-japan-life&scene=0`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__JP_LIP_PROBE__.line === "l01_l01" && window.__JP_LIP_PROBE__.age > 0.8, null, { timeout: 30000 });
    const sample = () =>
      page.evaluate(() => ({ age: window.__JP_LIP_PROBE__.age, line: window.__JP_LIP_PROBE__.lineAge, stage: window.__JP_LIP_PROBE__.stageT, now: performance.now() }));
    const rate = async () => {
      const a = await sample();
      await page.waitForTimeout(1200);
      const b = await sample();
      const sec = (b.now - a.now) / 1000;
      return { lip: (b.age - a.age) / sec, line: (b.line - a.line) / sec };
    };
    const problems = [];
    await page.click('.cine-tool[title^="Tạm dừng"]');
    await page.waitForTimeout(200);
    const p0 = await sample();
    await page.waitForTimeout(1000);
    const p1 = await sample();
    if (!(Math.abs(p1.age - p0.age) <= 0.02)) problems.push(`paused: the mouths ran on ${(p1.age - p0.age).toFixed(2)} s`);
    if (!(Math.abs(p1.line - p0.line) <= 0.02)) problems.push(`paused: the line's clock (emotes, camera) ran on ${(p1.line - p0.line).toFixed(2)} s`);
    if (!(Math.abs(p1.stage - p0.stage) <= 0.02)) problems.push(`paused: the backdrop / weather clock ran on ${(p1.stage - p0.stage).toFixed(2)} s`);
    await page.click('.cine-tool[title="Tốc độ giọng"]'); // 1x → 1.25x
    await page.click('.cine-tool[title^="Tiếp tục"]');
    const fast = await rate();
    if (!(fast.lip >= 1.1 && fast.lip <= 1.4)) problems.push(`1.25x: the mouths ran at ${fast.lip.toFixed(2)}x`);
    if (!(fast.line >= 1.1 && fast.line <= 1.4)) problems.push(`1.25x: the line's clock ran at ${fast.line.toFixed(2)}x`);
    await page.click('.cine-tool[title="Tốc độ giọng"]'); // 1.25x → 0.75x
    const slow = await rate();
    if (!(slow.lip >= 0.62 && slow.lip <= 0.88)) problems.push(`0.75x: the mouths ran at ${slow.lip.toFixed(2)}x`);
    if (!(slow.line >= 0.62 && slow.line <= 0.88)) problems.push(`0.75x: the line's clock ran at ${slow.line.toFixed(2)}x`);
    const ok = !problems.length && !errors.length;
    console.log(
      `${ok ? "✓" : "✗"} lip + line clocks: paused holds, 1.25x → ${fast.lip.toFixed(2)}x / ${fast.line.toFixed(2)}x, ` +
        `0.75x → ${slow.lip.toFixed(2)}x / ${slow.line.toFixed(2)}x${ok ? "" : ": " + [...problems, ...errors].join(" | ")}`
    );
    if (!ok) failed.push("lip-clock");
    await page.close();
  }
  // a word card pauses the lesson while the learner reads it; closing it plays on (the next line used to run on and
  // a scene change closed the card)
  {
    const page = await browser.newPage(VIEWPORTS[0][1]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => { window.__JP_LIP_PROBE__ = { frames: 0 }; });
    await page.goto(`${base}/?story=jlpt-n4-2025-12-japan-life&scene=0`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__JP_LIP_PROBE__.line === "l01_l01" && window.__JP_LIP_PROBE__.age > 0.5, null, { timeout: 30000 });
    const age = () => page.evaluate(() => window.__JP_LIP_PROBE__.age);
    const problems = [];
    await page.click(".cine-vocab-hit");
    await page.waitForSelector(".rd-wordcard", { timeout: 5000 });
    if (!(await page.isVisible('.cine-tool[title^="Tiếp tục"]'))) problems.push("the card did not pause the lesson");
    const a0 = await age();
    await page.waitForTimeout(900);
    const a1 = await age();
    if (!(Math.abs(a1 - a0) <= 0.02)) problems.push(`the voice ran on ${(a1 - a0).toFixed(2)} s under the card`);
    await page.click(".rd-wordcard .rd-x");
    await page.waitForTimeout(900);
    const a2 = await age();
    if (!(await page.isVisible('.cine-tool[title^="Tạm dừng"]'))) problems.push("closing the card did not play on");
    if (!(a2 - a1 >= 0.4)) problems.push(`after the card the voice moved only ${(a2 - a1).toFixed(2)} s`);
    // paused by the learner first: the card leaves it paused when it closes
    await page.click('.cine-tool[title^="Tạm dừng"]');
    await page.click(".cine-vocab-hit");
    await page.waitForSelector(".rd-wordcard", { timeout: 5000 });
    await page.click(".rd-wordcard .rd-x");
    await page.waitForTimeout(300);
    if (!(await page.isVisible('.cine-tool[title^="Tiếp tục"]'))) problems.push("a card closed over the learner's own pause played on");
    const ok = !problems.length && !errors.length;
    console.log(`${ok ? "✓" : "✗"} word card: pauses while open, plays on when closed${ok ? "" : ": " + [...problems, ...errors].join(" | ")}`);
    if (!ok) failed.push("word-card-pause");
    await page.close();
  }
  // a refused play() (autoplay blocked) hands the line to the timer; a pause + resume after that used to start the
  // refused clip as well, which then talked over the next line
  {
    const page = await browser.newPage(VIEWPORTS[0][1]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.__JP_LIP_PROBE__ = { frames: 0 };
      const play = HTMLMediaElement.prototype.play;
      window.__plays = [];
      window.__refusePlay = true;
      HTMLMediaElement.prototype.play = function () {
        if (window.__refusePlay) return Promise.reject(new DOMException("autoplay blocked", "NotAllowedError"));
        window.__plays.push(this.currentSrc || this.src);
        return play.call(this);
      };
    });
    await page.goto(`${base}/?story=jlpt-n4-2025-12-japan-life&scene=0`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__JP_LIP_PROBE__.line === "l01_l01" && window.__JP_LIP_PROBE__.age > 0.5, null, { timeout: 30000 });
    await page.evaluate(() => { window.__refusePlay = false; }); // the learner's click would now allow it
    await page.click('.cine-tool[title^="Tạm dừng"]');
    await page.waitForTimeout(300);
    await page.click('.cine-tool[title^="Tiếp tục"]');
    await page.waitForTimeout(1200);
    const res = await page.evaluate(() => ({ plays: window.__plays, line: window.__JP_LIP_PROBE__.line }));
    const ok = res.line === "l01_l01" && res.plays.length === 0 && !errors.length;
    console.log(`${ok ? "✓" : "✗"} refused clip: the timer carries the line, a resume does not start the clip too${ok ? "" : `: line ${res.line}, played ${res.plays.join(", ") || "nothing"} ${errors.join(" | ")}`}`);
    if (!ok) failed.push("fallback-resume");
    await page.close();
  }
  // a telop (〜しませんか, 3.6 s line) stays up while the lesson is paused: its timer is the player's, not the page's
  {
    const page = await browser.newPage(VIEWPORTS[0][1]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/?story=hanami-first&scene=5`, { waitUntil: "load" });
    await page.waitForSelector(".cine-telop", { timeout: 30000 });
    await page.click('.cine-tool[title^="Tạm dừng"]');
    const first = await page.textContent(".cine-telop");
    await page.waitForTimeout(5000);
    const kept = (await page.isVisible(".cine-telop")) && (await page.textContent(".cine-telop")) === first;
    await page.click('.cine-tool[title^="Tiếp tục"]');
    // the next line (h08) has a telop of its own: gone = this one is no longer up
    const gone = await page
      .waitForFunction((t) => document.querySelector(".cine-telop")?.textContent !== t, first, { timeout: 8000 })
      .then(() => true, () => false);
    const ok = kept && gone && !errors.length;
    console.log(`${ok ? "✓" : "✗"} telop: held while paused, gone after its line${ok ? "" : `: kept ${kept}, gone ${gone} ${errors.join(" | ")}`}`);
    if (!ok) failed.push("telop-pause");
    await page.close();
  }
  // live play reuses a code-drawn world between its 20-30 fps redraws, overlays (light rays, petals) included: an
  // overlay drawn again over the cached picture that has it shows as every other frame brighter
  {
    const page = await browser.newPage(VIEWPORTS[0][1]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/?story=youbi-uta&autoplay=true`, { waitUntil: "load" });
    await page.waitForTimeout(4000);
    const lum = await page.evaluate(async () => {
      const c = document.querySelector(".cine-stage canvas");
      const ctx = c.getContext("2d");
      const out = [];
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const d = ctx.getImageData(0, 0, c.width, Math.floor(c.height * 0.6)).data; // the sky and the village
        let sum = 0;
        for (let j = 0; j < d.length; j += 4) sum += d[j] + d[j + 1] + d[j + 2];
        out.push(sum / (d.length / 4) / 3);
      }
      return out;
    });
    const steps = lum.slice(1).map((v, i) => v - lum[i]);
    const flips = steps.slice(1).filter((d, i) => Math.sign(d) !== Math.sign(steps[i]) && Math.abs(d) > 0.5).length;
    const ok = flips <= 3 && !errors.length;
    console.log(`${ok ? "✓" : "✗"} cached world: light rays drawn once a frame (${flips} brightness flips in 90 frames)${ok ? "" : ` ${errors.join(" | ")}`}`);
    if (!ok) failed.push("world-cache-overlay");
    await page.close();
  }
} finally {
  await browser.close();
}
if (failed.length) {
  console.error(`INPUT E2E FAILED: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`\nINPUT E2E PASSED: ${(CASES.length + 1) * VIEWPORTS.length} interactions completed with real mouse input; the lip and line clocks follow pause and speed; a word card pauses; a telop waits; a cached world keeps its overlays.`);
