/**
 * Karaoke by mora (web engine/karaoke.ts, karaokeDom.ts) in the real player:
 *   1. the stage on the exporter's virtual clock (`record=1`, as an MP4 is made): while a line is said its caption
 *      lights up a few characters at a time, never going back, and is all lit when the line ends — the highlight is
 *      drawn (amber pixels in the caption) and grows; `?karaoke=off` draws none;
 *   2. 🎧 Nghe chép: the answer card lights up while its clip plays and goes back to unlit when it stops.
 *
 * Usage: node tests/karaoke.e2e.mjs [--story yo-hisashiburi]   (needs web/dist)
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { DIST, listen, needDist, serveFiles } from "./studio_harness.mjs";

needDist();
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const STORY = arg("--story", "yo-hisashiburi");
const appSrv = serveFiles([["/", DIST]]);
const APP = await listen(appSrv);
const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
let passed = 0;
const ok = (name) => {
  passed++;
  console.log(`  ✓ ${name}`);
};
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** as export_video.mjs: React's renders run on MessageChannel tasks, answered after a few round trips */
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

/** amber (the sung colour, #ffb84d / rt #ff9640) pixels in a PNG, decoded by ffmpeg */
function amberPixels(png) {
  const rgb = execFileSync("ffmpeg", ["-v", "error", "-i", "pipe:", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"], { input: png, maxBuffer: 64 << 20 });
  let n = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const [r, g, b] = [rgb[i], rgb[i + 1], rgb[i + 2]];
    if (r > 220 && g > 120 && g < 205 && b < 120) n++;
  }
  return n;
}

async function stage(query) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.pauseAt(1000);
  await page.goto(`${APP}/?story=${STORY}&autoplay=true&record=1${query}`, { waitUntil: "load" });
  const by = Date.now() + 30000;
  while (!(await page.evaluate(() => window.__JP_STAGE_READY__ === true))) {
    if (Date.now() > by) throw new Error("the stage never became ready");
    await realSleep(100);
  }
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return { context, page, errors };
}

const read = (page) =>
  page.evaluate(() => {
    const el = document.querySelector(".cine-cap-ja");
    const hl = window.CSS?.highlights?.get("jp-karaoke");
    return { line: el?.dataset.line ?? null, k: el?.dataset.karaoke ?? null, ranges: hl ? hl.size : 0 };
  });

try {
  // ---------------------------------------------------------------- 1. the stage, frame by frame
  {
    const { context, page, errors } = await stage("");
    /** per line: the lit counts seen, in order */
    const seen = new Map();
    let partialShot = null;
    let fullShot = null;
    for (let step = 0; step < 900 && [...seen.values()].filter((v) => v.done).length < 3; step++) {
      await page.clock.runFor(40);
      await settle(page);
      const r = await read(page);
      if (!r.line || !r.k) continue;
      const [lit, of] = r.k.split("/").map(Number);
      const rec = seen.get(r.line) ?? { lits: [], of, done: false };
      rec.lits.push(lit);
      if (lit === of) rec.done = true;
      seen.set(r.line, rec);
      assert.ok(r.ranges > 0 || lit === 0, `${r.line}: ${lit} lit but no highlight ranges`);
      const cap = page.locator(".cine-caption");
      if (!partialShot && lit > 0 && lit < of / 2) partialShot = { lit, of, n: amberPixels(await cap.screenshot()) };
      if (partialShot && !fullShot && lit === of && r.line === [...seen.keys()][0]) fullShot = { lit, n: amberPixels(await cap.screenshot()) };
    }
    const done = [...seen.entries()].filter(([, v]) => v.done);
    assert.ok(done.length >= 3, `three lines lit to the end (${JSON.stringify([...seen.entries()])})`);
    for (const [id, v] of done) {
      for (let i = 1; i < v.lits.length; i++) assert.ok(v.lits[i] >= v.lits[i - 1], `${id}: went back ${v.lits}`);
      assert.ok(v.lits.some((n) => n > 0 && n < v.of), `${id}: never partly lit (${v.lits})`);
      assert.ok(new Set(v.lits).size >= 4, `${id}: lit in too few steps (${[...new Set(v.lits)]})`);
    }
    ok(`${done.length} lines light up mora by mora and end all lit: ${done.map(([id, v]) => `${id} ${new Set(v.lits).size} steps/${v.of}`).join(", ")}`);
    assert.ok(partialShot && partialShot.n > 30, `the highlight is drawn (${JSON.stringify(partialShot)})`);
    assert.ok(fullShot && fullShot.n > partialShot.n * 1.5, `more is drawn as the line goes on (${JSON.stringify({ partialShot, fullShot })})`);
    ok(`the caption is drawn lit: ${partialShot.n} amber px at ${partialShot.lit}/${partialShot.of}, ${fullShot.n} at the end`);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // ---------------------------------------------------------------- `?karaoke=off`
  {
    const { context, page } = await stage("&karaoke=off");
    let shown = 0;
    for (let step = 0; step < 150; step++) {
      await page.clock.runFor(40);
      await settle(page);
      const r = await read(page);
      if (r.line) shown++;
      assert.equal(r.k, null, "no karaoke with ?karaoke=off");
      assert.equal(r.ranges, 0);
    }
    assert.ok(shown > 10, "captions were shown");
    ok("?karaoke=off: captions without it");
    await context.close();
  }

  // ---------------------------------------------------------------- 2. 🎧 Nghe chép: the answer while its clip plays
  {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${APP}/?story=${STORY}&mode=dictation`, { waitUntil: "load" });
    await page.getByRole("button", { name: /Xem đáp án/ }).click();
    const answer = page.locator(".dict-answer-ja");
    await answer.waitFor();
    const lits = [];
    const by = Date.now() + 15000;
    // the clip starts by itself on a new sentence; Ctrl+Space plays it again from the start, the answer up
    await page.keyboard.press("Control+Space");
    let stopped = false;
    while (Date.now() < by) {
      const k = await answer.evaluate((el) => el.dataset.karaoke ?? null);
      const lit = await page.evaluate(() => !!window.CSS?.highlights?.get("jp-karaoke-dict"));
      if (k) lits.push(Number(k.split("/")[0]));
      else if (lits.length && !lit) {
        stopped = true;
        break;
      }
      await realSleep(30);
    }
    assert.ok(lits.length >= 5 && lits.some((n) => n > 0), `the answer lit while it played (${lits})`);
    for (let i = 1; i < lits.length; i++) assert.ok(lits[i] >= lits[i - 1], `went back: ${lits}`);
    assert.ok(new Set(lits).size >= 3, `lit in steps (${[...new Set(lits)]})`);
    assert.ok(stopped, "unlit again once the clip ended");
    assert.deepEqual(errors, []);
    ok(`🎧 the answer lights while its clip plays (${new Set(lits).size} steps) and clears after`);

    // two replays in a row, the second before the first clip has started (or the page's own first play 180 ms after
    // it opens, then Ctrl+Space): the first clip's play() is cut off — an AbortError that arrives after the second
    // clip began. It must not stop the second (CI: the answer lit once at 0 and went dark while the clip played on)
    await page.evaluate(() => {
      for (let n = 0; n < 2; n++) window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", ctrlKey: true, bubbles: true }));
    });
    const again = [];
    const until = Date.now() + 15000;
    while (Date.now() < until && !again.some((n) => n > 0)) {
      const k = await answer.evaluate((el) => el.dataset.karaoke ?? null);
      if (k) again.push(Number(k.split("/")[0]));
      await realSleep(30);
    }
    assert.ok(again.some((n) => n > 0), `a replay cut short by another: the second one still lights the answer (${again})`);
    assert.ok(await page.getByText("Đang phát...").isVisible(), "and the button says it is playing");
    assert.deepEqual(errors, []);
    ok(`🎧 two replays in a row: the first one's cut-off play() leaves the second playing and lit (${again.length} samples)`);
    await context.close();
  }
  console.log(`\nALL ${passed} KARAOKE CHECKS PASSED!`);
} finally {
  await browser.close();
  appSrv.close();
}
