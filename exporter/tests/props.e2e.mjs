/**
 * A hug and a cast, from タヌ Studio to an MP4 (Codex review: "một cảnh ôm và một cảnh thả phao làm bài kiểm tra
 * xuyên suốt Studio → player → MP4"):
 *   Scene tab: a duet staged (タヌ hug_duet.A + ピヨ hug_duet.B, hearts at the hug key) and a cast on the pond (the rod,
 *   the bobber thrown at the `release` key onto the water) — both checked on the Studio's own canvas, inserted into a
 *   new lesson, saved (content_validator green) -> the lesson recorded by export_video.mjs (the app's player on a
 *   virtual clock) -> the MP4's frames show the hearts over the pair and the bobber out on the water, and its mix has
 *   the hug's ding and the release's whoosh at the motion's own keys.
 *
 * Usage: node tests/props.e2e.mjs   (needs web/dist and ffmpeg; PW_EXECUTABLE=/path/to/chromium for another Playwright)
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { DIST, listen, needDist, scratchStories, serveFiles, startFakeVoicevox, startStudioServer } from "./studio_harness.mjs";

needDist();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ID = "e2e-om-cau";
const HEART = [255, 95, 134]; // props.js drawHeartsAt
const BOBBER = [255, 79, 94]; // props.js drawBobber (the red cap)
const { tmp, stories: STORIES, publicDir } = scratchStories("studio-props-");
const appSrv = serveFiles([["/stories/", STORIES], ["/", DIST]]);
const APP = await listen(appSrv);
const voicevox = await startFakeVoicevox();
const studio = await startStudioServer(STORIES, { VOICEVOX_URL: voicevox.url });

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined });
let passed = 0;
const ok = (name) => {
  passed++;
  console.log(`  ✓ ${name}`);
};

/** pixels of a colour (± tol per channel) in RGBA / RGB data: count and centroid */
function find(data, width, channels, rgb, tol = 2) {
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < data.length; i += channels) {
    if (Math.abs(data[i] - rgb[0]) <= tol && Math.abs(data[i + 1] - rgb[1]) <= tol && Math.abs(data[i + 2] - rgb[2]) <= tol) {
      const p = i / channels;
      n++;
      sx += p % width;
      sy += Math.floor(p / width);
    }
  }
  return { n, x: n ? sx / n : NaN, y: n ? sy / n : NaN };
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const errors = [];
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${studio.url}/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });

  // a new lesson to put the two scenes in
  await page.click('.tabs button[data-tab="lesson"]');
  await page.click("#lessonNew");
  await page.fill("#lessonNewId", ID);
  await page.click("#lessonNewMake");
  await page.waitForFunction((id) => window.__lesson && window.__lesson.id === id && window.__lesson.story, ID, { timeout: 15000 });

  /** the Studio's stage frozen at scene time t (seconds), as stage pixels (3× the 320×200 frame) */
  const stageAt = async (t) => {
    await page.evaluate((tt) => {
      window.__studio.scenePlaying = false;
      window.__studio.sceneT = tt;
    }, t);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return page.evaluate(() => {
      const c = document.querySelector("#stage");
      return { w: c.width, data: Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data) };
    });
  };
  const actor = (i) => page.locator("#actorCard .actor").nth(i);

  // 1. Scene tab: タヌ and ピヨ hug (the two roles of hug_duet); hearts at the hug key on the Studio's canvas
  await page.click('.tabs button[data-tab="scene"]');
  await page.click("#newScene");
  await page.locator("#sceneCard .form select").first().selectOption("plain");
  await actor(0).locator("select").nth(1).selectOption("hug_duet.A");
  await actor(1).locator("select").nth(1).selectOption("hug_duet.B");
  const before = await stageAt(3.0);
  const during = await stageAt(3.9);
  const h0 = find(before.data, before.w, 4, HEART), h1 = find(during.data, during.w, 4, HEART);
  assert.ok(h1.n >= h0.n + 60, `hearts after the hug key (${h0.n} → ${h1.n} px)`);
  await page.click('#sceneCard button:has-text("Chèn vào bài")');
  await page.waitForFunction(() => window.__lesson.story.scenes.length === 3);
  const hug = await page.evaluate(() => window.__lesson.story.scenes[2]);
  assert.deepEqual(Object.values(hug.people).map((p) => [p.kind, p.pose]), [["mascot:tanu", "hug_duet.A"], ["mascot:piyo", "hug_duet.B"]]);
  assert.ok(hug.holdSec >= 9, `the scene holds until the hug has played out (${hug.holdSec} s)`);
  ok(`Scene tab: a hug staged (hearts at the hug key, ${h1.n} px) and inserted (holdSec ${hug.holdSec})`);

  // 2. Scene tab: ピヨ casts from the pier; the bobber leaves the rod at the release key and lands on the water
  await page.click('.tabs button[data-tab="scene"]');
  await page.click("#newScene");
  await page.locator("#sceneCard .form select").first().selectOption("pond");
  await actor(0).locator("button.x").click();
  await page.waitForFunction(() => document.querySelectorAll("#actorCard .actor").length === 1);
  await actor(0).locator("select").nth(1).selectOption("cast");
  await actor(0).locator('input[type="number"]').first().fill("100");
  await actor(0).locator('input[type="number"]').first().dispatchEvent("change");
  await actor(0).locator('button:has-text("←")').click(); // face the water
  await page.waitForFunction(() => window.__studio.scenes.scenes[window.__studio.sceneSel].actors[0].facing === 1);
  const hang = await stageAt(0.3), out = await stageAt(2.5);
  const b0 = find(hang.data, hang.w, 4, BOBBER), b1 = find(out.data, out.w, 4, BOBBER);
  assert.ok(b0.n > 0 && b1.n > 0, `a bobber before and after the release (${b0.n}, ${b1.n} px)`);
  assert.ok(b1.x > b0.x + 30 * 3, `thrown forward (${(b0.x / 3).toFixed(0)} → ${(b1.x / 3).toFixed(0)})`);
  assert.ok(Math.abs(b1.y / 3 - 167) < 4, `on the water line (y ${(b1.y / 3).toFixed(1)})`);
  await page.click('#sceneCard button:has-text("Chèn vào bài")');
  await page.waitForFunction(() => window.__lesson.story.scenes.length === 4);
  const cast = await page.evaluate(() => window.__lesson.story.scenes[3]);
  assert.equal(cast.backdrop, "set:pond");
  assert.deepEqual(Object.values(cast.people).map((p) => [p.kind, p.pose, p.x, p.face]), [["mascot:piyo", "cast", 100, "right"]]);
  ok(`Scene tab: a cast staged (bobber x ${(b0.x / 3).toFixed(0)} → ${(b1.x / 3).toFixed(0)} on the water) and inserted`);

  // 3. voiced (the template's lines) and saved: the content_validator accepts the duet roles and the cast
  await page.locator("#lessonScenes li").nth(1).click();
  await page.click("#lessonVoiceAll");
  await page.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  await page.click("#lessonSave");
  await page.waitForFunction(() => window.__lastLessonSave && !window.__lesson.saving, null, { timeout: 30000 });
  const saved = await page.evaluate(() => window.__lastLessonSave);
  assert.ok(saved.saved, JSON.stringify(saved).slice(0, 400));
  assert.deepEqual(saved.issues, [], `validator issues: ${saved.issues.join(" | ")}`);
  const disk = JSON.parse(fs.readFileSync(path.join(STORIES, ID, "story.json"), "utf8"));
  assert.equal(disk.scenes.length, 4);
  assert.deepEqual([disk.scenes[2].people.tanu.pose, disk.scenes[3].people.piyo.pose], ["hug_duet.A", "cast"]);
  ok("Lưu bài: story.json with the hug and the cast, no validator issue");
  assert.deepEqual(errors, [], errors.join("\n"));
  await ctx.close();

  // 4. the app's player records it to an MP4 (virtual clock, frame by frame)
  const mp4 = path.join(tmp, `${ID}.mp4`);
  // (async: the app is served from this process, a blocking spawn would starve it)
  const run = await new Promise((resolve) => {
    const proc = spawn(process.execPath, [path.join(__dirname, "..", "export_video.mjs"), "--story", ID, "--url", APP, "--fps", "10", "--width", "960", "--out", mp4, "--public", publicDir], { env: process.env });
    let stdout = "", stderr = "";
    proc.stdout.on("data", (d) => (stdout += d));
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("close", (status) => resolve({ status, stdout, stderr }));
  });
  assert.equal(run.status, 0, `export_video.mjs failed:\n${run.stdout}\n${run.stderr}`);
  const report = JSON.parse(fs.readFileSync(`${mp4}.timeline.json`, "utf8"));
  assert.ok(fs.statSync(mp4).size > 10000, "an MP4 was written");
  const start = (i) => report.scenes.find((s) => s.sceneIdx === i)?.atSec;
  assert.ok(Number.isFinite(start(2)) && Number.isFinite(start(3)), `scene starts in the video: ${JSON.stringify(report.scenes)}`);
  ok(`export_video.mjs: ${report.durationSec}s, ${report.frames} frames, scenes at ${report.scenes.map((s) => s.atSec).join(" / ")} s`);

  // 5. the MP4's frames: hearts over the pair after the hug key, the bobber out on the water after the release
  const [W, H] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", mp4], { encoding: "utf8" })
    .trim()
    .split(",")
    .map(Number);
  const frameAt = (sec) => execFileSync("ffmpeg", ["-v", "error", "-ss", sec.toFixed(2), "-i", mp4, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"], { maxBuffer: 64 << 20 });
  const v0 = find(frameAt(start(2) + 2.6), W, 3, HEART, 40), v1 = find(frameAt(start(2) + 4.0), W, 3, HEART, 40);
  assert.ok(v1.n >= v0.n + 40, `hearts in the video after the hug key (${v0.n} → ${v1.n} px)`);
  const c0 = find(frameAt(start(3) + 0.45), W, 3, BOBBER, 40), c1 = find(frameAt(start(3) + 2.6), W, 3, BOBBER, 40);
  assert.ok(c0.n > 0 && c1.n > 0, `the bobber in the video before and after the release (${c0.n}, ${c1.n} px)`);
  assert.ok(c1.x > c0.x + 30 * 3, `thrown onto the water in the video (x ${c0.x.toFixed(0)} → ${c1.x.toFixed(0)} of ${W}×${H})`);
  ok(`MP4 frames: hearts over the hug (${v1.n} px), the bobber thrown ${((c1.x - c0.x) / 3).toFixed(0)} px out`);

  // 6. their sounds in the MP4's mix, at the motion's own keys: the hug's ding (3.5 s), the cast's whoosh (0.6 s)
  const clip = (id) => report.clips.filter((c) => c.kind === "sfx" && c.lineId === id);
  const [ding] = clip("event:tanu:hug"), [whoosh] = clip("event:piyo:release");
  assert.ok(ding && whoosh, `sfx clips: ${JSON.stringify(report.clips.filter((c) => c.kind === "sfx").map((c) => [c.lineId, c.offsetMs]))}`);
  assert.equal(clip("event:tanu:hug").length, 1, "the hug sounds once");
  assert.equal(path.basename(ding.file), "ding.wav");
  assert.equal(path.basename(whoosh.file), "whoosh.wav");
  assert.ok(Math.abs(ding.offsetMs - (start(2) + 3.5) * 1000) <= 40, `ding at ${ding.offsetMs} ms, hug key at ${((start(2) + 3.5) * 1000).toFixed(0)}`);
  assert.ok(Math.abs(whoosh.offsetMs - (start(3) + 0.6) * 1000) <= 40, `whoosh at ${whoosh.offsetMs} ms, release at ${((start(3) + 0.6) * 1000).toFixed(0)}`);
  assert.deepEqual(report.missingAudio, []);
  ok(`MP4 mix: the hug's ding at ${(ding.offsetMs / 1000).toFixed(2)} s, the release's whoosh at ${(whoosh.offsetMs / 1000).toFixed(2)} s`);

  console.log(`\nSTUDIO → PLAYER → MP4 (hug + cast) E2E PASSED: ${passed} checks`);
} catch (e) {
  console.error(studio.log().split("\n").slice(-30).join("\n"));
  throw e;
} finally {
  await browser.close();
  studio.proc.kill();
  voicevox.close();
  appSrv.close();
  if (process.env.KEEP_E2E) console.log(`kept: ${tmp}`);
  else fs.rmSync(tmp, { recursive: true, force: true });
}
