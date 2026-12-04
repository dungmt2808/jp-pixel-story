/**
 * タヌ Studio: what an author types is never lost or mixed up, and a learner never hears an old sentence under new
 * words (the review of PR #12, each case reproduced first). The real studio_server.py on scratch lessons
 * (STUDIO_STORIES_DIR) and a stand-in VOICEVOX:
 *   1. two tabs on one lesson: the clean tab leaving (or reloading) it keeps the other tab's draft;
 *   2. a save of lesson A answered with a conflict (409) after lesson B was opened: no dialog, B stays in the editor,
 *      A's edits stay in its draft (and save later, after the usual conflict question);
 *   3. a check answered after an edit shows as an old result, never as a green for the new text; one answered after
 *      another lesson was opened is dropped;
 *   4. interaction.items typed as {}: a hint and a [Cấu trúc] problem, no TypeError (form and stage);
 *   5. new words on a line with a ttsText: flagged, previewed without the old clip, and the old reading is confirmed
 *      (dropped or edited) before a voice is made;
 *   6. another window saving the lesson keeps this tab's fresh, unsaved clip on disk;
 *   7. a restored draft never brings back a clip of older words (and keeps the one made for its words).
 *
 * Usage: node tests/drafts.e2e.mjs   (needs web/dist; PW_EXECUTABLE=/path/to/chromium for another Playwright;
 *        STUDIO_PYTHON="uv run --project ../mcp-server python" when python3 lacks the validator's packages)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DIST, listen, needDist, scratchStories, serveFiles, startFakeVoicevox, startStudioServer } from "./studio_harness.mjs";

needDist();
const { tmp, stories: STORIES } = scratchStories("studio-drafts-");
const APP = await listen(serveFiles([["/stories/", STORIES], ["/", DIST]]));
const voicevox = await startFakeVoicevox();
const { spoken } = voicevox;
const studio = await startStudioServer(STORIES, { VOICEVOX_URL: voicevox.url });

const A = "e2e-nhap-a", B = "e2e-nhap-b", C = "e2e-cach-doc";
const storyFile = (id) => path.join(STORIES, id, "story.json");
const readStory = (id) => JSON.parse(fs.readFileSync(storyFile(id), "utf8"));
const clipFile = (url) => path.join(STORIES, C, "audio", path.basename(url));

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
const errors = [];

/** a Studio page on the lesson tab; page.answer(message) says yes / no to each question (all kept in page.asked) */
async function studioPage(ctx) {
  const page = await ctx.newPage();
  page.asked = [];
  page.answer = () => true;
  page.on("pageerror", (e) => errors.push(e.message));
  // 409: the conflicts this test makes on purpose
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|409 \(Conflict\)|play\(\)|NotAllowedError/.test(m.text())) errors.push(m.text()); });
  page.on("dialog", (d) => { page.asked.push(d.message()); return page.answer(d.message()) ? d.accept() : d.dismiss(); });
  await page.goto(`${studio.url}/studio.html`);
  await lessonTab(page);
  return page;
}
async function lessonTab(page) {
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await page.click('.tabs button[data-tab="lesson"]');
  await page.fill("#lessonApp", APP + "/");
  await page.dispatchEvent("#lessonApp", "change");
}
/** click a lesson in the list and wait for THIS opening of it (a reload of the open lesson is a new one too) */
async function open(page, id) {
  await page.waitForSelector(`#lessonList li[data-id="${id}"]`);
  const s = await page.evaluate(() => (window.__lesson ? window.__lesson.session : 0));
  await page.click(`#lessonList li[data-id="${id}"]`);
  await page.waitForFunction(([id, s]) => window.__lesson && window.__lesson.id === id && window.__lesson.session > s && window.__lesson.story, [id, s], { timeout: 15000 });
}
const lineOf = (page, lid) => page.evaluate((lid) => JSON.parse(JSON.stringify(window.MM.Lesson.linesById(window.__lesson.story)[lid])), lid);
const draftOf = (page, id) => page.evaluate((id) => JSON.parse(localStorage.getItem(`studio.lessonDraft.${id}`) || "null"), id);
const waitDraft = (page, id, text) => page.waitForFunction(([id, t]) => (localStorage.getItem(`studio.lessonDraft.${id}`) || "").includes(t), [id, text], { timeout: 5000 });
const status = (page) => page.textContent("#status");
const audioState = (page, lid) => page.getAttribute(`#lessonForm .line[data-line="${lid}"] .audio-state`, "class");
/** a request held until release() — the server answers after something else happened on the page */
async function hold(page, pattern, method) {
  let release, hit;
  const gate = new Promise((r) => (release = r));
  const seen = new Promise((r) => (hit = r));
  await page.route(pattern, async (route) => {
    if (method && route.request().method() !== method) return route.continue();
    hit();
    await gate;
    await route.continue();
  });
  return { seen, release: () => { release(); }, off: () => page.unroute(pattern) };
}
async function voiceAll(page) {
  await page.evaluate(() => { window.__lastLessonVoice = null; });
  await page.click("#lessonVoiceAll");
}
async function save(page) {
  await page.evaluate(() => { window.__lastLessonSave = null; });
  await page.click("#lessonSave");
  await page.waitForFunction(() => window.__lastLessonSave && !window.__lesson.saving, null, { timeout: 30000 });
  return page.evaluate(() => window.__lastLessonSave);
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const p1 = await studioPage(ctx);
  // three lessons from the template; C's first line has a reading (ttsText) for the name 兵十
  await p1.evaluate(async ([A, B, C]) => {
    for (const [id, ja, vi] of [[A, "したがき", "Nháp A"], [B, "べつのか", "Bài B"], [C, "よみかた", "Cách đọc"]]) {
      const story = window.MM.Lesson.newStory({ id, titleJa: ja, titleVi: vi });
      if (id === C) Object.assign(story.scenes[0].lines[0], { jaRuby: "{兵十|ひょうじゅう}は {川|かわ}へ {行|い}きました。", jaPlain: "兵十は川へ行きました。", ttsText: "ひょうじゅうは川へ行きました。" });
      const r = await fetch("api/story/new", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ story, entry: window.MM.Lesson.catalogEntry(story) }) });
      if (!r.ok) throw new Error(await r.text());
    }
  }, [A, B, C]);
  await p1.reload();
  await lessonTab(p1);

  // 1. two tabs, one lesson: tab 2 edits, tab 1 (clean) leaves and reloads it — the draft survives
  await open(p1, A);
  const p2 = await studioPage(ctx);
  await open(p2, A);
  await p2.fill('#lessonForm input.ja[data-line="l01"]', "{雨|あめ}が {降|ふ}っています。");
  await waitDraft(p2, A, "雨");
  const mark = (await draftOf(p2, A)).tab;
  await open(p1, B); // the clean tab leaves A
  assert.equal((await draftOf(p1, A) || {}).tab, mark, "the other tab's draft is still there");
  p1.asked.length = 0;
  await open(p1, A); // and opens it again: the draft is offered, not deleted
  assert.ok(p1.asked.some((m) => m.startsWith(`Có bản nháp chưa lưu của bài ${A}`)), p1.asked.join(" | "));
  assert.equal((await lineOf(p1, "l01")).jaRuby, "{雨|あめ}が {降|ふ}っています。");
  // reloading the open lesson in tab 1 (restored there now): asked first; "no" keeps the edits
  p1.answer = (m) => !m.startsWith(`Bài ${A} có sửa đổi chưa lưu`);
  p1.asked.length = 0;
  await p1.click(`#lessonList li[data-id="${A}"]`);
  await p1.waitForTimeout(300);
  assert.ok(p1.asked.some((m) => m.startsWith(`Bài ${A} có sửa đổi chưa lưu`)));
  assert.equal((await lineOf(p1, "l01")).jaRuby, "{雨|あめ}が {降|ふ}っています。", "kept when the author says no");
  p1.answer = () => true;
  await p1.close();
  await p2.reload();
  await lessonTab(p2);
  p2.asked.length = 0;
  await open(p2, A);
  assert.ok(p2.asked.some((m) => m.startsWith(`Có bản nháp chưa lưu của bài ${A}`)));
  assert.equal((await lineOf(p2, "l01")).jaPlain, "雨が降っています。");
  ok("two tabs: a clean tab leaving or reloading the lesson keeps the other tab's draft (offered, never deleted)");

  // 2. save A; story.json changed on disk meanwhile (409), and the answer comes after B was opened
  const onDisk = readStory(A);
  onDisk.titleVi = "Nháp A (sửa bằng script)";
  fs.writeFileSync(storyFile(A), JSON.stringify(onDisk, null, 1) + "\n");
  const put = await hold(p2, `**/api/story?id=${A}`, "PUT");
  await p2.evaluate(() => { window.__lastLessonSave = null; });
  p2.asked.length = 0;
  await p2.click("#lessonSave");
  await put.seen;
  await open(p2, B);
  put.release();
  await p2.waitForFunction((id) => document.querySelector("#status").textContent.startsWith(`chưa lưu ${id}: phản hồi đến sau`), A, { timeout: 15000 });
  await put.off();
  assert.deepEqual(p2.asked, [], "no conflict question about A while B is open");
  const now = await p2.evaluate(() => ({ id: window.__lesson.id, story: window.__lesson.story.id, editor: document.querySelector("#lessonJson").value, late: window.__lastLessonSave && window.__lastLessonSave.late }));
  assert.deepEqual([now.id, now.story, now.late], [B, B, true]);
  assert.ok(!now.editor.includes("雨"), "B's scene stays in the editor");
  assert.equal(readStory(A).titleVi, "Nháp A (sửa bằng script)", "nothing written over the disk version");
  assert.ok(((await draftOf(p2, A)) || { story: {} }).story.scenes[0].lines[0].jaPlain === "雨が降っています。", "A's edits are in its draft");
  // reopened: the draft, then the save asks about the disk change as usual
  await open(p2, A);
  const s2 = await save(p2);
  assert.ok(s2.saved && p2.asked.some((m) => m.startsWith("story.json trên đĩa đã đổi")), p2.asked.join(" | "));
  assert.equal(readStory(A).scenes[0].lines[0].jaPlain, "雨が降っています。");
  ok("a late conflict for lesson A never touches lesson B; A's edits wait in its draft and save after the usual question");

  // 3. the check: an edit while the validator runs -> an old result; an answer after another lesson opened -> dropped
  let check = await hold(p2, "**/api/validate");
  await p2.click("#lessonCheck");
  await check.seen;
  await p2.fill('#lessonForm input.ja[data-line="l01"]', "{雪|ゆき}が {降|ふ}っています。");
  check.release();
  await p2.waitForFunction(() => window.__lesson.full, null, { timeout: 15000 });
  await check.off();
  const out = await p2.textContent("#lessonOut");
  assert.match(out, /content_validator: .*\(kết quả cũ, trước lần sửa cuối/, out);
  assert.ok(!/✓ content_validator/.test(out), out);
  check = await hold(p2, "**/api/validate");
  await p2.click("#lessonCheck");
  await check.seen;
  await open(p2, B);
  const answered = p2.waitForResponse((r) => r.url().includes("/api/validate"));
  check.release();
  await answered;
  await p2.waitForTimeout(200);
  await check.off();
  assert.deepEqual(await p2.evaluate(() => [window.__lesson.id, window.__lesson.full]), [B, null], "A's result is not shown on B");
  ok("a check answered after an edit is an old result, not a green for the new text; after another lesson opened it is dropped");

  // 4. interaction.items typed as {} in the scene's JSON
  await p2.click("#lessonScenes li >> nth=1");
  await p2.waitForFunction(() => window.__lesson.scene === 1);
  const sceneJson = await p2.evaluate(() => { const sc = JSON.parse(JSON.stringify(window.__lesson.story.scenes[1])); sc.interaction = { type: "drag", hint: "KÉO", items: {} }; return JSON.stringify(sc, null, 1); });
  await p2.fill("#lessonJson", sceneJson);
  await p2.waitForFunction(() => window.__lesson.story.scenes[1].interaction, null, { timeout: 5000 });
  await p2.waitForSelector("#lessonForm >> text=interaction.items phải là một danh sách");
  assert.match(await p2.textContent("#lessonOut"), /\[Cấu trúc\][^\n]*interaction\.items/);
  await p2.click("#lessonViewStage");
  await p2.waitForTimeout(300);
  await p2.click('#lessonForm button:has-text("+ món")');
  assert.equal(await p2.evaluate(() => Array.isArray(window.__lesson.story.scenes[1].interaction.items) && window.__lesson.story.scenes[1].interaction.items.length), 1);
  assert.equal(await p2.locator("#lessonForm >> text=interaction.items phải là một danh sách").count(), 0);
  assert.deepEqual(errors, [], "no TypeError");
  ok("interaction.items = {}: a hint in the form and a [Cấu trúc] problem, the stage draws, + món makes a list again");

  // 5. a line with a ttsText: voiced and saved, then its words changed
  const p3 = await studioPage(ctx);
  await open(p3, C);
  await voiceAll(p3);
  await p3.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  assert.ok(spoken.includes("ひょうじゅうは川へ行きました。"), "the reading is what VOICEVOX was given");
  assert.ok((await save(p3)).saved);
  const first = readStory(C).scenes[0].lines[0];
  assert.ok(first.ttsText && first.audioUrl && fs.existsSync(clipFile(first.audioUrl)));
  await p3.reload();
  await lessonTab(p3);
  await open(p3, C);
  await p3.fill('#lessonForm input.ja[data-line="l01"]', "こんにちは。");
  assert.match(await audioState(p3, "l01"), /\bstale\b/);
  assert.equal(await p3.textContent('#lessonForm .line[data-line="l01"] .reading .bad-text'), "⚠ cách đọc của câu cũ:");
  assert.ok((await p3.evaluate(() => [...window.__lesson.quick.issues])).some((m) => m.startsWith("[ttsText] intro/l01")));
  assert.equal((await lineOf(p3, "l01")).jaPlain, "こんにちは。");
  await p3.evaluate(() => { window.__lessonPreviewSent = 0; });
  await p3.click("#lessonPlay");
  await p3.waitForFunction(() => window.__lessonPreviewSent >= 1, null, { timeout: 20000 });
  assert.ok((await p3.evaluate(() => [...window.__lessonPreviewStale])).includes("intro/l01"), "the preview plays it without the old clip");
  // 🔊: the old reading is not sent — Huỷ leaves it to be edited, OK drops it and reads the new words
  const asked = spoken.length;
  p3.answer = (m) => !m.includes("cách đọc (ttsText) vẫn là của câu cũ");
  await voiceAll(p3);
  await p3.waitForFunction(() => document.querySelector("#status").textContent.startsWith("chưa tạo giọng: sửa ô \"cách đọc\""), null, { timeout: 5000 });
  assert.equal(spoken.length, asked, "nothing sent to VOICEVOX");
  assert.equal((await lineOf(p3, "l01")).ttsText, "ひょうじゅうは川へ行きました。");
  p3.answer = () => true;
  await voiceAll(p3);
  await p3.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  assert.equal(spoken.at(-1), "こんにちは。");
  assert.ok(!spoken.slice(asked).includes("ひょうじゅうは川へ行きました。"));
  const fresh = await lineOf(p3, "l01");
  assert.ok(!("ttsText" in fresh) && fresh.audioUrl !== first.audioUrl);
  assert.match(await audioState(p3, "l01"), /\bok\b/);
  ok("new words under an old ttsText: ♪ cũ + [ttsText], previewed silent, the reading confirmed before VOICEVOX reads anything");

  // 6. another window saves the lesson: the clip made here (not saved yet) stays on disk
  const ctx2 = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const q = await studioPage(ctx2);
  await open(q, C);
  await q.fill('#lessonForm .line[data-line="l01"] input[placeholder="nghĩa tiếng Việt"]', "Hyoujuu ra sông (sửa ở cửa sổ khác)");
  const qs = await save(q);
  assert.ok(qs.saved);
  assert.deepEqual(qs.pruned, [], "no clip of the saved version is gone");
  assert.ok(fs.existsSync(clipFile(fresh.audioUrl)), "this tab's fresh clip is still there");
  await ctx2.close();
  ok("a save in another window keeps the clip this tab just made (only clips the saved version dropped are pruned)");

  // 7. words changed after that voice, the tab reloaded, the draft restored: no old clip comes back
  await p3.fill('#lessonForm input.ja[data-line="l01"]', "こんばんは。");
  await waitDraft(p3, C, "こんばんは");
  await p3.reload();
  await lessonTab(p3);
  p3.asked.length = 0;
  await open(p3, C);
  assert.ok(p3.asked.some((m) => m.startsWith(`Có bản nháp chưa lưu của bài ${C}`)));
  const restored = await lineOf(p3, "l01");
  assert.deepEqual([restored.jaPlain, restored.audioUrl], ["こんばんは。", fresh.audioUrl]);
  assert.match(await audioState(p3, "l01"), /\bstale\b/, "the こんにちは clip is not taken for こんばんは");
  await p3.evaluate(() => { window.__lessonPreviewSent = 0; });
  await p3.click("#lessonPlay");
  await p3.waitForFunction(() => window.__lessonPreviewSent >= 1, null, { timeout: 20000 });
  assert.ok((await p3.evaluate(() => [...window.__lessonPreviewStale])).includes("intro/l01"));
  await p3.fill('#lessonForm input.ja[data-line="l01"]', "こんにちは。"); // the words the clip was made for: it fits again
  assert.match(await audioState(p3, "l01"), /\bok\b/);
  p3.asked.length = 0;
  const s3 = await save(p3);
  assert.ok(s3.saved && p3.asked.some((m) => m.startsWith("story.json trên đĩa đã đổi")), "the other window's save is a conflict to confirm");
  const last = readStory(C).scenes[0].lines[0];
  assert.deepEqual([last.audioUrl, "ttsText" in last], [fresh.audioUrl, false]);
  assert.ok(fs.existsSync(clipFile(fresh.audioUrl)));
  assert.deepEqual(s3.pruned, [path.basename(first.audioUrl)], "the clip of the old words goes once no saved version plays it");
  assert.ok(!fs.existsSync(clipFile(first.audioUrl)));
  ok("a restored draft: a clip of older words is ♪ cũ and silent in the preview; the clip of its own words plays");

  assert.deepEqual(errors, [], "no page errors");
  console.log(`\nALL ${passed} DRAFT / SAVE SAFETY CHECKS PASSED (no page errors)`);
} catch (e) {
  console.error(e);
  console.error(studio.log().slice(-3000));
  process.exitCode = 1;
} finally {
  await browser.close();
  studio.proc.kill();
  voicevox.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(process.exitCode || 0);
}
