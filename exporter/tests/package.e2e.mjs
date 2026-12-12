/**
 * A complete release, end to end (Codex step 3: "Từ một bản nháp, xuất được gói bài gồm JSON, media và thông tin ghi
 * công. Mở gói trên trình duyệt sạch, chơi hết bằng chuột hoặc cảm ứng, rồi xuất MP4 từ chính gói đó. So khung hình ở
 * các cue quan trọng và đo lại điểm bắt đầu thoại."):
 *
 *   1. タヌ Studio (the real studio_server.py on a scratch lessons folder, a stand-in VOICEVOX): a new lesson — the talk
 *      scene gets a drag game (a word card), a hug staged in the Scene tab is inserted — voiced and saved, then edited
 *      again and NOT saved (a meaning; Ghi công: author + licence). 📦 Xuất gói packages that draft: manifest +
 *      story.json with the unsaved edits + every clip, each with its sha256, and the credits (the author and licence,
 *      VOICEVOX:<character> per voice, CREDITS.md) + the motions it plays as the Studio has them (a hug_duet edited and
 *      not saved goes in story.mascotMotions). Before that, weave_hat's `strand` sounds sfx_step (no 404 for a sound).
 *   2. A clean browser (a fresh profile; a server with web/dist only, so the lesson exists nowhere but in the file):
 *      📦 Mở gói bài → played to the end with the MOUSE (BẮT ĐẦU, the word card dragged on the canvas, TIẾP TỤC, the
 *      hug). A phone (touch only) opens the same file by ?package= and plays it to the end by TOUCH (the drag done with
 *      touch events). No request fails, the site is never asked for the lesson, the credits line shows VOICEVOX:….
 *      🎧 Nghe chép practises the package's own sentences (not the site's dictation.json / story.json of that id).
 *   3. The MP4 made from the package itself (export_video.mjs --package, against the dist-only server) and the MP4 of the
 *      same lesson from the Studio's folder (saved after packaging): same scene starts and clip offsets; the same frames
 *      (< 0.5% px differ) at the key cues (each scene start, each line, the game won, the hug key — and the hearts are there); every voice
 *      starts within 50 ms of its plan in the package's MP4; the credits are in its metadata and <mp4>.credits.txt.
 *
 * Usage: node tests/package.e2e.mjs   (needs web/dist from `npm run build:site` and ffmpeg; PW_EXECUTABLE=/path/to/chromium for another
 *        Playwright; KEEP_E2E=1 keeps the scratch folder with the package and both MP4s)
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readPackage, sha256 } from "../lib/lessonPackage.mjs";
import { frameAt, frameDiff, onsetSec, videoSize } from "../lib/media.mjs";
import { DIST, listen, needSite, scratchStories, serveFiles, startFakeVoicevox, startStudioServer } from "./studio_harness.mjs";

needSite();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ID = "e2e-goi-bai";
const DRAFT_VI = "Chào Tanu! (bản nháp chưa lưu)";
const AUTHOR = "Cô Lan (lớp N5)";
const LICENSE = "CC BY 4.0 — Cô Lan";
const HEART = [255, 95, 134]; // props.js drawHeartsAt
const TOLERANCE_MS = 50;
const { tmp, stories: STORIES, publicDir } = scratchStories("studio-package-");
const PKG_DIR = path.join(tmp, "pkg");
fs.mkdirSync(PKG_DIR);

// the Studio's app: its lessons folder first (like `npm run dev`); the clean site: the build only (+ the package file)
const appSrv = serveFiles([["/stories/", STORIES], ["/", DIST]]);
const APP = await listen(appSrv);
const cleanSrv = serveFiles([["/pkg/", PKG_DIR], ["/", DIST]]);
const CLEAN = await listen(cleanSrv);
const voicevox = await startFakeVoicevox();
const studio = await startStudioServer(STORIES, { VOICEVOX_URL: voicevox.url });

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
let passed = 0;
const ok = (name) => {
  passed++;
  console.log(`  ✓ ${name}`);
};

/** pixels of a colour (± tol per channel) in rgb24 data */
function count(data, rgb, tol) {
  let n = 0;
  for (let i = 0; i < data.length; i += 3) if (Math.abs(data[i] - rgb[0]) <= tol && Math.abs(data[i + 1] - rgb[1]) <= tol && Math.abs(data[i + 2] - rgb[2]) <= tol) n++;
  return n;
}

/** export_video.mjs in a child process (async: this process serves the app, a blocking spawn would starve it) */
function exportVideo(args) {
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, [path.join(__dirname, "..", "export_video.mjs"), ...args], { env: process.env });
    let out = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (out += d));
    proc.on("close", (status) => {
      assert.equal(status, 0, `export_video.mjs ${args.join(" ")} failed:\n${out}`);
      resolve(out);
    });
  });
}

/** a page of the clean site that records every failed or lesson request and every page error */
function watchClean(page, label, problems) {
  page.on("pageerror", (e) => problems.push(`${label}: pageerror ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/play\(\)|NotAllowedError|fonts\.g/.test(m.text()) && !/favicon/.test(m.location()?.url ?? "")) problems.push(`${label}: console ${m.text()} (${m.location()?.url || "?"})`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) problems.push(`${label}: ${r.status()} ${r.url().startsWith(CLEAN) ? new URL(r.url()).pathname : r.url()}`);
  });
  page.on("request", (rq) => {
    if (rq.url().startsWith(CLEAN) && rq.url().includes(`/stories/${ID}/`)) problems.push(`${label}: asked the site for ${new URL(rq.url()).pathname}`);
  });
}

/** the stage canvas point of a 320×200 stage coordinate */
async function stagePoint(page, [x, y]) {
  const box = await page.locator(".cine-stage canvas").first().boundingBox();
  return [box.x + (x / 320) * box.width, box.y + (y / 200) * box.height];
}

/** BẮT ĐẦU → the word card onto its place (mouse or touch) → TIẾP TỤC → the hug to the end */
async function playToTheEnd(page, item, holdSec, { touch = null } = {}) {
  const press = (sel) => (touch ? page.locator(sel).tap() : page.locator(sel).click());
  await page.locator(".cine-titlecard .cine-btn").waitFor({ timeout: 30000 });
  await press(".cine-titlecard .cine-btn");
  await page.locator(".cine-hint").waitFor({ timeout: 60000 }); // the lines are said, the game is on
  await page.waitForTimeout(300);
  const [x0, y0] = await stagePoint(page, item.from);
  const [x1, y1] = await stagePoint(page, item.to);
  const steps = 12;
  if (touch) {
    const tp = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: tp(x0, y0) });
    for (let k = 1; k <= steps; k++) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: tp(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps) });
      await page.waitForTimeout(16);
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // a finger lifting off a quick swipe starts a fling, and Chrome swallows a tap that lands within its tap-suppression
    // window (touchstart / touchend, no click). The lesson's TIẾP TỤC shows ~5 ms after the drop (no line after the
    // game), so the test tapped ~40 ms after lifting — faster than a person can — and lost the click now and then.
    await page.waitForTimeout(400);
  } else {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps });
    await page.mouse.up();
  }
  await page.locator(".cine-stage-actions .cine-btn").waitFor({ timeout: 20000 }); // won: TIẾP TỤC →
  await press(".cine-stage-actions .cine-btn");
  await page.waitForFunction(() => window.__JP_STORY_DONE__ === true, null, { timeout: 60000 });
  const evs = await page.evaluate(() => window.__JP_STORY_EVENTS__ || []);
  // done once the last scene has played out (its hold, the hug's key), not the moment it starts
  const last = evs.filter((e) => e.type === "scene").pop();
  const done = evs.find((e) => e.type === "done");
  const hug = evs.find((e) => e.type === "sfx" && e.lineId === "event:tanu:hug");
  assert.ok(hug && hug.perfMs < done.perfMs, `the hug played before the end: ${evs.map((e) => e.type + ":" + (e.lineId ?? e.sceneIdx ?? "")).join(" ")}`);
  assert.ok((done.perfMs - last.perfMs) / 1000 >= holdSec - 0.2, `done ${((done.perfMs - last.perfMs) / 1000).toFixed(2)} s into the last scene (hold ${holdSec} s)`);
  return evs;
}

try {
  // ---------------------------------------------------------------- 1. the draft in タヌ Studio → 📦 Xuất gói
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const errors = [];
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const missing = []; // the Studio asks for no file it does not have
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) missing.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  const sfxAsked = [];
  page.on("request", (rq) => {
    if (/\/audio\/sfx_/.test(rq.url())) sfxAsked.push(path.basename(new URL(rq.url()).pathname));
  });
  await page.goto(`${studio.url}/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });

  // weave_hat's `strand` sounds the episodes' step: it asked for audio/sfx_strand.* (no such file: a 404 per strand)
  await page.evaluate(() => window.__studioApi.select("kf", "weave_hat"));
  await page.waitForFunction(() => window.__studio.flashes.some((f) => f.text === "strand"), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  assert.ok(sfxAsked.includes("sfx_step.wav"), `strand sounds sfx_step: ${sfxAsked.join(", ") || "nothing asked"}`);
  assert.deepEqual(missing, [], `the Studio asked for files it does not have: ${missing.join(", ")}`);
  ok(`タヌ Studio: weave_hat's strand plays ${[...new Set(sfxAsked)].join(", ")} — no request for a sound that does not exist`);

  // a motion edited in the Studio and not saved: the package carries it (the site plays its own bundled copy otherwise)
  const EDITED = " (sửa trong Studio, chưa lưu)";
  await page.evaluate((note) => window.__studioApi.edit("motions.json", "e2e", () => { window.__studio.data.hug_duet._source += note; }), EDITED);
  await page.click('.tabs button[data-tab="lesson"]');
  await page.fill("#lessonApp", APP + "/");
  await page.dispatchEvent("#lessonApp", "change");
  await page.click("#lessonNew");
  await page.fill("#lessonNewId", ID);
  await page.fill("#lessonNewJa", "なかよし");
  await page.fill("#lessonNewVi", "Bạn thân");
  await page.click("#lessonNewMake");
  await page.waitForFunction((id) => window.__lesson && window.__lesson.id === id && window.__lesson.story, ID, { timeout: 15000 });

  // the talk scene: a drag game (one word card), so the lesson needs a hand to finish
  await page.click('#lessonForm button:has-text("+ Trò kéo thả")');
  await page.waitForFunction(() => window.__lessonStage && window.__lessonStage.zones.some((z) => z.what === "to"));
  await page.locator("#lessonForm .game .item input").first().fill("{仲良|なかよ}し");
  await page.waitForFunction(() => window.__lesson.story.scenes[1].interaction.items[0].label === "{仲良|なかよ}し");
  assert.deepEqual(await page.evaluate(() => window.__lessonStage.warnings), [], "the card's place is clear of faces");

  // a hug staged in the Scene tab (タヌ hug_duet.A + ピヨ hug_duet.B), inserted as the last scene
  await page.click('.tabs button[data-tab="scene"]');
  await page.click("#newScene");
  await page.locator("#sceneCard .form select").first().selectOption("plain");
  const actor = (i) => page.locator("#actorCard .actor").nth(i);
  await actor(0).locator("select").nth(1).selectOption("hug_duet.A");
  await actor(1).locator("select").nth(1).selectOption("hug_duet.B");
  await page.click('#sceneCard button:has-text("Chèn vào bài")');
  await page.waitForFunction(() => window.__lesson.story.scenes.length === 3);

  // voiced, saved (content_validator green)
  await page.locator("#lessonScenes li").nth(1).click();
  await page.waitForSelector('#lessonForm .line[data-line="l03"]');
  await page.click("#lessonVoiceAll");
  await page.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  await page.click("#lessonSave");
  await page.waitForFunction(() => window.__lastLessonSave && !window.__lesson.saving, null, { timeout: 30000 });
  const saved = await page.evaluate(() => window.__lastLessonSave);
  assert.ok(saved.saved && saved.issues.length === 0, `saved with no validator issue: ${JSON.stringify(saved).slice(0, 400)}`);

  // edited again, not saved: the package is the draft (a meaning, and the credits: who wrote it, under which licence)
  await page.locator('#lessonForm .line[data-line="l03"] input[placeholder="nghĩa tiếng Việt"]').fill(DRAFT_VI);
  await page.waitForFunction((vi) => window.__lesson.story.scenes[1].lines[1].vi === vi, DRAFT_VI);
  await page.fill("#lessonAuthor", AUTHOR);
  await page.fill("#lessonLicense", LICENSE);
  await page.waitForFunction(([a, l]) => window.__lesson.story.author === a && window.__lesson.story.license === l, [AUTHOR, LICENSE]);
  await page.waitForFunction(() => document.querySelector("#lessonDirty").textContent !== "");
  const onDisk = () => JSON.parse(fs.readFileSync(path.join(STORIES, ID, "story.json"), "utf8"));
  assert.notEqual(onDisk().scenes[1].lines[1].vi, DRAFT_VI, "the edit is not saved");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#lessonPackage")]);
  const zipPath = path.join(PKG_DIR, download.suggestedFilename());
  await download.saveAs(zipPath);
  await page.waitForFunction(() => !!window.__lastLessonPackage);
  const summary = await page.evaluate(() => window.__lastLessonPackage);
  assert.equal(download.suggestedFilename(), `${ID}.lesson.zip`);
  assert.equal(summary.size, fs.statSync(zipPath).size);
  assert.deepEqual(summary.stale, [], "no clip of old words");
  assert.match(await page.textContent("#status"), /bản đang sửa, chưa lưu/, "the Studio says the package is the unsaved draft");

  // what is in it: the app's own checks (lib/lessonPackage.mjs = web/src/utils/lessonPackage.ts) + the content
  const pkg = readPackage(zipPath);
  const { manifest, story, files } = pkg;
  assert.equal(manifest.id, ID);
  assert.equal(story.scenes[1].lines[1].vi, DRAFT_VI, "the package has the unsaved edit");
  assert.equal(story.scenes.length, 3);
  assert.equal(story.scenes[1].interaction.type, "drag");
  assert.deepEqual(Object.values(story.scenes[2].people).map((p) => p.pose), ["hug_duet.A", "hug_duet.B"]);
  const clips = story.scenes.flatMap((s) => s.lines.map((l) => l.audioUrl)).filter(Boolean);
  assert.ok(clips.length >= 3, `voiced lines: ${clips.length}`);
  for (const c of clips) {
    const p = c.replace(/^\//, "");
    assert.ok(files.has(p), `clip in the package: ${p}`);
    assert.equal(sha256(files.get(p)), manifest.files.find((f) => f.path === p).sha256);
    assert.ok(files.get(p).equals(fs.readFileSync(path.join(publicDir, p))), `the clip is the Studio's: ${p}`);
  }
  const voiceCredits = manifest.credits.filter((c) => c.group === "voice").map((c) => c.credit);
  assert.deepEqual([...voiceCredits].sort(), ["VOICEVOX:ずんだもん", "VOICEVOX:春日部つむぎ", "VOICEVOX:青山龍星"].sort());
  assert.ok(files.has("CREDITS.md") && voiceCredits.every((c) => files.get("CREDITS.md").toString("utf8").includes(c)), "CREDITS.md names every voice");
  assert.ok(manifest.license && manifest.license.voices, "the manifest says under which terms the voices are");
  const text = manifest.credits.find((c) => c.group === "text");
  assert.deepEqual([text.credit, text.license, manifest.license.content], [AUTHOR, LICENSE, LICENSE], "the author and licence typed in the Studio");
  assert.ok(files.get("CREDITS.md").toString("utf8").includes(AUTHOR) && files.get("CREDITS.md").toString("utf8").includes(LICENSE), "CREDITS.md names the author and licence");
  assert.deepEqual(summary.credits.sort(), [...voiceCredits].sort(), "the Studio's summary names the same voices");
  // the motions it plays, as the Studio has them now (the unsaved edit too)
  const studioMotions = await page.evaluate(() => window.__studio.data);
  assert.deepEqual(Object.keys(story.mascotMotions || {}), ["hug_duet"], "the package carries the motion its hug plays");
  assert.deepEqual(story.mascotMotions.hug_duet, studioMotions.hug_duet, "as edited in the Studio");
  assert.ok(story.mascotMotions.hug_duet._source.endsWith(EDITED), "the unsaved motion edit is in the package");
  assert.deepEqual(manifest.motions, ["hug_duet"], "the manifest lists it");
  assert.deepEqual(summary.motions, ["hug_duet"], "and the Studio's summary");
  ok(`📦 Xuất gói from the unsaved draft: ${files.size} files (${(pkg.bytes.length / 1024).toFixed(0)} KB), ${clips.length} clips with sha256, the edit inside; credits ${AUTHOR} (${LICENSE}), ${voiceCredits.join(", ")}`);
  assert.deepEqual(errors, [], errors.join("\n"));

  // saved now: the Studio's folder and the package are the same lesson (the MP4s below must match)
  await page.click("#lessonSave");
  await page.waitForFunction(() => window.__lastLessonSave && !window.__lesson.saving && document.querySelector("#lessonDirty").textContent === "", null, { timeout: 30000 });
  const { mascotMotions: _m, mascotCast: _c, ...played } = story; // what the package adds: the motions / cast it plays
  assert.deepEqual(onDisk(), played, "saved story.json = the package's story.json (+ the motions and cast it carries)");
  await ctx.close();
  const item = story.scenes[1].interaction.items[0];

  // ---------------------------------------------------------------- 2a. a clean browser, the mouse
  const problems = [];
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const dp = await desk.newPage();
  watchClean(dp, "desktop", problems);
  await dp.goto(`${CLEAN}/`);
  await dp.locator("#packageInput").waitFor({ state: "attached", timeout: 20000 });
  assert.equal(await dp.evaluate(() => Object.keys(localStorage).length + Object.keys(sessionStorage).length), 0, "a fresh profile");
  await dp.setInputFiles("#packageInput", zipPath);
  const deskEvents = await playToTheEnd(dp, item, story.scenes[2].holdSec);
  const shown = await dp.evaluate(() => ({ pkg: window.__JP_PACKAGE__, credits: window.__JP_CREDITS__ }));
  assert.equal(shown.pkg.id, ID);
  const line = await dp.locator('[data-testid="story-credits"]').innerText();
  for (const c of voiceCredits) assert.ok(line.includes(c), `the credits line names ${c}: ${line}`);
  assert.match(line, new RegExp(`${ID}\\.lesson\\.zip`), "and the package");
  const said = (evs) => evs.filter((e) => e.type === "voice").map((e) => e.lineId);
  const allLines = story.scenes.flatMap((s) => s.lines.filter((l) => l.audioUrl).map((l) => l.id));
  assert.deepEqual(said(deskEvents), allLines, "every line was heard, in order");
  assert.deepEqual(problems, [], problems.join("\n"));
  // 🎧 NGHE CHÉP: the package's own sentences (it asked the site for dictation.json / story.json of that id: the site's
  // text, or none — a Hachiko from a package graded the website's sentences)
  const spoken = [...new Set(story.scenes.flatMap((s) => [...(s.lines || []), ...(s.interaction?.stepLines || []), ...(s.interaction?.doneLine ? [s.interaction.doneLine] : []), ...(s.interaction?.doneLines || [])]).filter((l) => l.audioUrl).map((l) => l.id))];
  const dict = await desk.newPage(); // a link to practise a package: ?package=…&story=…&mode=dictation
  watchClean(dict, "dictation", problems);
  await dict.goto(`${CLEAN}/?package=pkg/${ID}.lesson.zip&story=${ID}&mode=dictation`);
  await dict.locator(".dict-card").waitFor({ timeout: 20000 });
  const stats = await dict.locator(".dict-stats-row").innerText();
  assert.match(stats, new RegExp(`Câu\\s*1\\s*/\\s*${spoken.length}\\b`), `the package's ${spoken.length} sentences: ${stats}`);
  assert.deepEqual(problems, [], problems.join("\n"));
  await desk.close();
  ok(`clean browser + mouse: 📦 Mở gói bài → played to the end (${allLines.length} lines heard, the card dragged, the hug), 🎧 Nghe chép of the package's ${spoken.length} sentences, no request to the site for the lesson; "${line.split("\n")[0]}"`);

  // ---------------------------------------------------------------- 2b. a phone, touch only, by ?package=
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const pp = await phone.newPage();
  watchClean(pp, "phone", problems);
  const cdp = await phone.newCDPSession(pp);
  await pp.goto(`${CLEAN}/?package=pkg/${ID}.lesson.zip`);
  const phoneEvents = await playToTheEnd(pp, item, story.scenes[2].holdSec, { touch: cdp });
  assert.deepEqual(said(phoneEvents), allLines, "every line was heard on the phone");
  const box = await pp.locator(".cine-stage canvas").first().boundingBox();
  assert.ok(box.width <= 390 && box.width >= 300, `the stage fits the phone: ${box.width} px`);
  assert.deepEqual(problems, [], problems.join("\n"));
  await phone.close();
  ok(`phone 390 px, touch only: ?package= → played to the end (the card dragged by touch events, buttons tapped)`);

  // ---------------------------------------------------------------- 3. MP4 from the package, MP4 from the folder
  const mp4Pkg = path.join(tmp, `${ID}.package.mp4`);
  const mp4Src = path.join(tmp, `${ID}.studio.mp4`);
  // voices only: music and sounds would fill the silences the onset measure relies on (frames are the same)
  const common = ["--fps", "10", "--width", "960", "--voice-only"];
  await exportVideo(["--package", zipPath, "--url", CLEAN, "--out", mp4Pkg, ...common]);
  await exportVideo(["--story", ID, "--url", APP, "--public", publicDir, "--out", mp4Src, ...common]);
  const rp = JSON.parse(fs.readFileSync(`${mp4Pkg}.timeline.json`, "utf8"));
  const rs = JSON.parse(fs.readFileSync(`${mp4Src}.timeline.json`, "utf8"));
  assert.equal(rp.package.id, ID);
  assert.equal(rp.package.sha256, pkg.sha256, "made from that very file");
  assert.deepEqual([rp.errors, rp.missingAudio, rp.overlaps], [[], [], []]);
  assert.deepEqual(rp.scenes, rs.scenes, "the same scene starts");
  const voiceClips = (r) => r.clips.filter((c) => (c.kind ?? "voice") === "voice");
  assert.deepEqual(voiceClips(rp).map((c) => [c.lineId, c.offsetMs]), voiceClips(rs).map((c) => [c.lineId, c.offsetMs]), "the same line starts");
  assert.equal(rp.durationSec, rs.durationSec);
  ok(`MP4 from the package = MP4 from the Studio's folder in time: ${rp.durationSec} s, scenes at ${rp.scenes.map((s) => s.atSec).join(" / ")} s, ${voiceClips(rp).length} lines at the same ms`);

  // the stage's own sounds are in the MP4's clips (the app's /audio/sfx/ui_<name>.wav, a package carries none):
  // a click when the card is grabbed, the scan beep when it lands, the fanfare, a sound at each scene change
  const uiClips = (r) => r.clips.filter((c) => c.kind === "sfx" && String(c.lineId).startsWith("ui:"));
  const ui = uiClips(rp);
  assert.deepEqual(ui.map((c) => [c.lineId, c.offsetMs]), uiClips(rs).map((c) => [c.lineId, c.offsetMs]), "the same stage sounds at the same ms");
  for (const c of ui) assert.equal(path.basename(c.file), `ui_${c.lineId.slice(3)}.wav`, `${c.lineId} → ${c.file}`);
  const at = (id) => ui.filter((c) => c.lineId === id).map((c) => c.offsetMs / 1000);
  const sceneAt = (i) => rp.scenes.find((s) => s.sceneIdx === i).atSec;
  assert.equal(at("ui:transition").length, rp.scenes.length - 1, `a sound at each scene change: ${JSON.stringify(ui.map((c) => [c.lineId, c.offsetMs]))}`);
  at("ui:transition").forEach((t, k) => assert.ok(t > sceneAt(k) && t <= sceneAt(k + 1) + 0.05, `scene change ${k}→${k + 1} sounds at ${t} s (scenes at ${sceneAt(k)} / ${sceneAt(k + 1)} s)`));
  const [grab] = at("ui:click"), [landed] = at("ui:scan"), [won] = at("ui:fanfare");
  assert.ok(grab > sceneAt(1) && grab <= landed && landed <= won && won < sceneAt(2), `the game's sounds in scene 1 in order: click ${grab}, scan ${landed}, fanfare ${won} s (scene 1 ${sceneAt(1)}–${sceneAt(2)} s)`);
  ok(`stage sounds in the MP4: ${ui.length} (click ${grab.toFixed(2)} s, scan ${landed.toFixed(2)} s, fanfare ${won.toFixed(2)} s, ${at("ui:transition").length} scene changes)`);

  // frames at the key cues
  const [W, H] = videoSize(mp4Pkg);
  assert.deepEqual(videoSize(mp4Src), [W, H]);
  const start = (i) => rp.scenes.find((s) => s.sceneIdx === i).atSec;
  const cues = [
    ...rp.scenes.map((s) => [`scene ${s.sceneIdx} start`, s.atSec + 0.4]),
    ...voiceClips(rp).map((c) => [`line ${c.lineId}`, c.offsetMs / 1000 + 0.3]),
    ["the game won (before the next scene)", start(2) - 0.6],
    ["the hug key", start(2) + 3.9],
    ["the end", rp.lessonSec - 0.2],
  ];
  // the same picture: < 0.5% of the pixels differ and the mean difference < 1.5 / 255 — a missing image, another text or
  // a wrong scene changes far more. Two exports of one lesson are the same frames now (0 px): export_video.mjs starts
  // the page clock at exactly 0. It used to start 1–4 ms late, differently per run, off the 16 ms frame grid — a frame
  // inside a scene's dither dissolve (scene 2 start + 0.4 s) was then one dither level apart: 4.31% of the pixels
  let worstFrame = 0, worstShare = 0;
  for (const [label, t] of cues) {
    const d = frameDiff(frameAt(mp4Pkg, t), frameAt(mp4Src, t));
    worstFrame = Math.max(worstFrame, d.mean);
    worstShare = Math.max(worstShare, d.changed);
    if (d.mean > 0.05) console.log(`    (${label} @ ${t.toFixed(2)} s: mean diff ${d.mean.toFixed(2)}, ${(d.changed * 100).toFixed(2)}% px)`);
    assert.ok(d.mean < 1.5 && d.changed < 0.005, `${label} @ ${t.toFixed(2)} s: frames differ (mean ${d.mean.toFixed(2)}, ${(d.changed * 100).toFixed(2)}% px)`);
  }
  // then the credits card (the voices, the author, the licence: nothing is credited over the lesson). Not compared: the
  // package's card also lists the manifest's credits (script, art, sound), which a lesson folder has not got
  for (const [name, file] of [["package", mp4Pkg], ["folder", mp4Src]]) {
    const card = frameAt(file, rp.durationSec - 0.2);
    let dark = 0, bright = 0;
    for (let i = 0; i < card.length; i += 3) {
      const y = 0.299 * card[i] + 0.587 * card[i + 1] + 0.114 * card[i + 2];
      if (y < 40) dark++;
      else if (y > 160) bright++;
    }
    assert.ok(dark / (card.length / 3) > 0.6 && bright > 300, `${name}: the credits card at the end (${((dark / (card.length / 3)) * 100).toFixed(0)}% dark, ${bright} bright px)`);
  }
  assert.ok(rp.endCreditsSec >= 3 && rp.lessonSec + rp.endCreditsSec - rp.durationSec < 0.1, JSON.stringify([rp.lessonSec, rp.endCreditsSec, rp.durationSec]));
  const desc = fs.readFileSync(`${mp4Pkg}.description.txt`, "utf8");
  assert.ok(desc.includes("VOICEVOX:") && desc.includes("#tiengnhat"), desc);
  const h0 = count(frameAt(mp4Pkg, start(2) + 2.6), HEART, 40), h1 = count(frameAt(mp4Pkg, start(2) + 4.0), HEART, 40);
  assert.ok(h1 >= h0 + 40, `the hearts at the hug key in the package's MP4 (${h0} → ${h1} px)`);
  // equal frames could both be blank: a picture (many colours) with its caption drawn (bright text in the bottom band).
  // Not pure-white pixels: the caption font (Noto Sans JP from Google Fonts, or a local fallback offline) changes how
  // many anti-aliased pixels reach 255 (248 here, fewer on CI)
  const shot = frameAt(mp4Pkg, start(1) + 0.4);
  const colours = new Set(), band = (H - 120) * W * 3;
  let caption = 0;
  for (let i = 0; i < shot.length; i += 3) {
    colours.add(((shot[i] >> 3) << 10) | ((shot[i + 1] >> 3) << 5) | (shot[i + 2] >> 3));
    if (i >= band && 0.299 * shot[i] + 0.587 * shot[i + 1] + 0.114 * shot[i + 2] > 160) caption++;
  }
  assert.ok(colours.size > 500 && caption > 150, `the frames are not blank (${colours.size} colours, ${caption} bright caption px)`);
  ok(`frames at ${cues.length} key cues match (worst: mean diff ${worstFrame.toFixed(2)} / 255, ${(worstShare * 100).toFixed(2)}% px of ${W}×${H}); hearts at the hug key (${h0} → ${h1} px); scene 1: ${colours.size} colours, caption ${caption} px`);

  // voice onsets: every line starts in the package's MP4 when the timeline says (planned + the clip's own lead-in)
  let worst = 0;
  for (const clip of voiceClips(rp)) {
    const file = path.join(publicDir, clip.audioUrl ? clip.audioUrl.replace(/^\//, "") : path.relative(publicDir, clip.file));
    const leadIn = onsetSec(fs.existsSync(file) ? file : clip.file, 0, 2);
    const planned = clip.offsetMs / 1000;
    const from = Math.max(0, planned - 0.3);
    const diffMs = Math.round((from + onsetSec(mp4Pkg, from, 1.5) - (planned + leadIn)) * 1000);
    worst = Math.max(worst, Math.abs(diffMs));
    assert.ok(Math.abs(diffMs) <= TOLERANCE_MS, `${clip.lineId}: starts ${diffMs} ms off its plan`);
  }
  ok(`voice onsets in the package's MP4: ${voiceClips(rp).length} lines, worst ${worst} ms (tolerance ${TOLERANCE_MS} ms)`);

  // credits: metadata + <mp4>.credits.txt
  const tags = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format_tags", "-of", "json", mp4Pkg], { encoding: "utf8" })).format.tags || {};
  const tag = (k) => tags[k] ?? tags[k.toUpperCase()] ?? "";
  for (const c of voiceCredits) assert.ok(tag("artist").includes(c), `metadata artist names ${c}: ${tag("artist")}`);
  assert.ok(tag("title").length > 0 && tag("comment").length > 0, `title / comment: ${JSON.stringify(tags)}`);
  const txt = fs.readFileSync(`${mp4Pkg}.credits.txt`, "utf8");
  for (const c of voiceCredits) assert.ok(txt.includes(c), `credits.txt names ${c}`);
  assert.ok(txt.includes(`${ID}.lesson.zip`), "credits.txt names the package");
  assert.ok(txt.includes(AUTHOR) && txt.includes(LICENSE) && tag("copyright") === LICENSE, `the author and licence in the MP4: ${tag("copyright")}`);
  ok(`the MP4's credits: artist "${tag("artist")}", <mp4>.credits.txt (${txt.trim().split("\n").length} lines)`);

  console.log(`\nRELEASE E2E PASSED (draft → package → clean browser, mouse + touch → MP4 from the package): ${passed} checks`);
} catch (e) {
  console.error(studio.log().split("\n").slice(-30).join("\n"));
  throw e;
} finally {
  await browser.close();
  studio.proc.kill();
  voicevox.close();
  appSrv.close();
  cleanSrv.close();
  if (process.env.KEEP_E2E) console.log(`kept: ${tmp}`);
  else fs.rmSync(tmp, { recursive: true, force: true });
}
