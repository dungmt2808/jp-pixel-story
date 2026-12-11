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
 * and the second review of PR #12 (b3a8047):
 *   8. two tabs that BOTH edited one lesson keep a draft each, and the user picks the one to restore;
 *   9. a word typed in lesson A while lesson B is still loading lands in A's draft;
 *  10. new words under an old reading, saved, opened in a new browser session: the old clip is off the line (never
 *      played), the reading still has to be confirmed, and the voice made then reads the new words.
 * and the third review of PR #12 (3e32fcc):
 *  8b. tab X restores tab Y's draft: X's own draft (not chosen) and what Y typed while X chose are both kept;
 * and the fourth review of PR #12 (dc273d4):
 *  8c. "Mở bản trên đĩa (giữ các nháp)", then leaving the lesson untouched, keeps this tab's draft;
 *  8d. a full storage while restoring another tab's draft: nothing is written over, both drafts stay (and leaving the
 *      lesson asks nothing: the restored draft still holds those edits);
 *  10. (before the save) 📦 the unsaved new words: the package's line keeps its reading marked as the old words'.
 * and the fifth review of PR #12 (c920484):
 *  11. a draft restored, its save refused (409) and cancelled, the lesson left and the draft restored AGAIN: the save
 *      is still refused (it went through over what another tab had saved); Bỏ sửa đổi then saves without a conflict;
 *  12. a full storage: leaving a lesson whose draft cannot be written asks first (before and after the other lesson
 *      loads), and Huỷ stays on it with the words just typed;
 *  13. a lesson whose id is "constructor" keeps and restores its draft.
 *
 * Usage: node tests/drafts.e2e.mjs   (needs web/dist; PW_EXECUTABLE=/path/to/chromium for another Playwright;
 *        STUDIO_PYTHON="uv run --project ../mcp-server python" when python3 lacks the validator's packages)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { readPackage } from "../lib/lessonPackage.mjs";
import { DIST, listen, needDist, scratchStories, serveFiles, startFakeVoicevox, startStudioServer } from "./studio_harness.mjs";

needDist();
const { tmp, stories: STORIES } = scratchStories("studio-drafts-");
const APP = await listen(serveFiles([["/stories/", STORIES], ["/", DIST]]));
const voicevox = await startFakeVoicevox();
const { spoken } = voicevox;
const studio = await startStudioServer(STORIES, { VOICEVOX_URL: voicevox.url });

const A = "e2e-nhap-a", B = "e2e-nhap-b", C = "e2e-cach-doc", D = "e2e-hai-tab", E = "e2e-luu-doc", F = "e2e-hai-lan", G = "constructor";
const storyFile = (id) => path.join(STORIES, id, "story.json");
const readStory = (id) => JSON.parse(fs.readFileSync(storyFile(id), "utf8"));
const clipFile = (url, id = C) => path.join(STORIES, id, "audio", path.basename(url));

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
  // 409: the conflicts this test makes on purpose; 422: a package checked with issues (asked, then made with force)
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|409 \(Conflict\)|422 \(Unprocessable|play\(\)|NotAllowedError/.test(m.text())) errors.push(m.text()); });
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
const lineOf = (page, lid) => page.evaluate(async (lid) => {
  const { Lesson } = await import(new URL("lesson.js", location.href).href); // the page's own module
  return JSON.parse(JSON.stringify(Lesson.linesById(window.__lesson.story)[lid]));
}, lid);
// each tab keeps its own draft of a lesson: studio.lessonDraft.<lesson>.<tab> (or <tab>~<n> once it kept an older one)
const draftOf = (page, id) => page.evaluate((id) => JSON.parse(localStorage.getItem(window.__studioDraftKey(id)) || "null"), id);
const draftsOf = (page, id) => page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`studio.lessonDraft.${id}.`)).map((k) => JSON.parse(localStorage.getItem(k))), id);
const waitDraft = (page, id, text) => page.waitForFunction(([id, t]) => (localStorage.getItem(window.__studioDraftKey(id)) || "").includes(t), [id, text], { timeout: 5000 });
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
  // seven lessons from the template; C's and E's first line has a reading (ttsText) for the name 兵十
  await p1.evaluate(async ([A, B, C, D, E, F, G]) => {
    const { Lesson } = await import(new URL("lesson.js", location.href).href);
    for (const [id, ja, vi] of [[A, "したがき", "Nháp A"], [B, "べつのか", "Bài B"], [C, "よみかた", "Cách đọc"], [D, "ふたつのタブ", "Hai tab"], [E, "ほぞんしてよむ", "Lưu rồi đọc"], [F, "にかい", "Hai lần"], [G, "コンストラクタ", "constructor"]]) {
      const story = Lesson.newStory({ id, titleJa: ja, titleVi: vi });
      if (id === C || id === E) Object.assign(story.scenes[0].lines[0], { jaRuby: "{兵十|ひょうじゅう}は {川|かわ}へ {行|い}きました。", jaPlain: "兵十は川へ行きました。", ttsText: "ひょうじゅうは川へ行きました。" });
      const r = await fetch("api/story/new", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ story, entry: Lesson.catalogEntry(story) }) });
      if (!r.ok) throw new Error(await r.text());
    }
  }, [A, B, C, D, E, F, G]);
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
  assert.deepEqual((await draftsOf(p1, A)).map((d) => d.tab), [mark], "the other tab's draft is still there");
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

  // 8. two tabs that BOTH edited lesson D: each keeps its own draft (they used to share one key, and the second tab to
  //    leave wrote over the first's edits); a new tab is shown both and picks, the other is kept
  const ctx3 = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const tx = await studioPage(ctx3), ty = await studioPage(ctx3);
  const scene1 = async (page) => { await page.click("#lessonScenes li >> nth=1"); await page.waitForFunction(() => window.__lesson.scene === 1); };
  await open(tx, D);
  await open(ty, D);
  await scene1(tx);
  await tx.fill('#lessonForm input.ja[data-line="l02"]', "やあ、ピヨ！");
  await open(tx, B); // tab X leaves D: its draft
  await scene1(ty);
  await ty.fill('#lessonForm input.ja[data-line="l03"]', "やあ、タヌ！");
  await open(ty, B); // tab Y leaves D: ITS draft, next to X's
  assert.equal((await draftsOf(tx, D)).length, 2, "one draft per tab");
  await tx.close();
  await ty.close();
  /** click lesson id: the draft chooser opens; pick(texts) says which row to restore (or "disk" / "drop") */
  const openPick = async (page, id, pick) => {
    await page.waitForSelector(`#lessonList li[data-id="${id}"]`);
    const s0 = await page.evaluate(() => (window.__lesson ? window.__lesson.session : 0));
    await page.click(`#lessonList li[data-id="${id}"]`);
    await page.waitForSelector("#draftPick[open]", { timeout: 15000 });
    const rows = await page.$$eval("#draftPick li", (els) => els.map((e) => e.textContent));
    const choice = pick(rows);
    if (typeof choice === "number") await page.click(`#draftPick li >> nth=${choice} >> button`);
    else await page.click(`#draftPick button[data-act="${choice}"]`);
    await page.waitForFunction(([id, s]) => window.__lesson && window.__lesson.id === id && window.__lesson.session > s, [id, s0], { timeout: 15000 });
    assert.equal(await page.locator("#draftPick").count(), 0, "the chooser is gone");
    return rows;
  };
  const tz = await studioPage(ctx3);
  let rows = await openPick(tz, D, (r) => r.findIndex((t) => t.includes("l02")));
  assert.equal(rows.length, 2, rows.join(" | "));
  assert.ok(rows.some((t) => t.includes("l02「やあ、ピヨ！」")) && rows.some((t) => t.includes("l03「やあ、タヌ！」")), rows.join(" | "));
  assert.deepEqual([(await lineOf(tz, "l02")).jaPlain, (await lineOf(tz, "l03")).jaPlain], ["やあ、ピヨ！", "こんにちは、タヌ！"]);
  await tz.reload(); // the restored draft is this tab's own now, Y's is still there: both offered again
  await lessonTab(tz);
  rows = await openPick(tz, D, (r) => r.findIndex((t) => t.includes("l03")));
  assert.equal(rows.length, 2, rows.join(" | "));
  assert.deepEqual([(await lineOf(tz, "l02")).jaPlain, (await lineOf(tz, "l03")).jaPlain], ["こんにちは、ピヨ！", "やあ、タヌ！"]);
  await tz.reload();
  await lessonTab(tz);
  tz.asked.length = 0;
  await openPick(tz, D, () => "drop"); // and both can go
  assert.ok(tz.asked.some((m) => m.startsWith("Bỏ cả 2 bản nháp")), tz.asked.join(" | "));
  assert.deepEqual(await draftsOf(tz, D), []);
  assert.equal((await lineOf(tz, "l02")).jaPlain, "こんにちは、ピヨ！");
  ok("two tabs that both edited a lesson: a draft each, both offered, the one picked restored and the other kept");

  // 8b. tab X restores tab Y's draft: X's own draft (not chosen) is kept — it was written over — and so is what Y typed
  //     while X's chooser was open (the restored key was deleted even so)
  const tx2 = await studioPage(ctx3), ty2 = await studioPage(ctx3);
  await open(tx2, D);
  await open(ty2, D);
  await scene1(ty2);
  await ty2.fill('#lessonForm input.ja[data-line="l03"]', "やあ、タヌ！");
  await waitDraft(ty2, D, "やあ、タヌ！"); // Y stays on D
  await scene1(tx2);
  await tx2.fill('#lessonForm input.ja[data-line="l02"]', "やあ、ピヨ！");
  await open(tx2, B); // X leaves D: its draft
  await waitDraft(tx2, D, "やあ、ピヨ！");
  const s8 = await tx2.evaluate(() => window.__lesson.session);
  await tx2.click(`#lessonList li[data-id="${D}"]`);
  await tx2.waitForSelector("#draftPick[open]", { timeout: 15000 });
  const rows8 = await tx2.$$eval("#draftPick li", (els) => els.map((e) => e.textContent));
  assert.equal(rows8.length, 2, rows8.join(" | "));
  assert.ok(rows8.find((t) => t.includes("l02")).includes("tab này"), rows8.join(" | "));
  await ty2.fill('#lessonForm input.ja[data-line="l03"]', "やあ、タヌくん！"); // Y types on, X's chooser still open
  await waitDraft(ty2, D, "やあ、タヌくん！");
  await tx2.click(`#draftPick li >> nth=${rows8.findIndex((t) => t.includes("l03"))} >> button`);
  await tx2.waitForFunction(([id, s]) => window.__lesson && window.__lesson.id === id && window.__lesson.session > s, [D, s8], { timeout: 15000 });
  assert.deepEqual([(await lineOf(tx2, "l02")).jaPlain, (await lineOf(tx2, "l03")).jaPlain], ["こんにちは、ピヨ！", "やあ、タヌ！"], "Y's draft as it was listed");
  const words8 = (d) => { const by = Object.fromEntries(d.story.scenes.flatMap((sc) => sc.lines || []).map((l) => [l.id, l.jaPlain])); return `${by.l02} / ${by.l03}`; };
  const left = async (page) => (await draftsOf(page, D)).map(words8).sort();
  const three = ["こんにちは、ピヨ！ / やあ、タヌくん！", "こんにちは、ピヨ！ / やあ、タヌ！", "やあ、ピヨ！ / こんにちは、タヌ！"];
  assert.deepEqual(await left(tx2), three, "X's own draft, the one restored, and Y's newer typing: none lost");
  await tx2.close();
  await ty2.close();
  const tw = await studioPage(ctx3); // closed and opened again: all three offered
  tw.asked.length = 0;
  rows = await openPick(tw, D, () => "drop");
  assert.equal(rows.length, 3, rows.join(" | "));
  assert.ok(rows.some((t) => t.includes("l02「やあ、ピヨ！」")) && rows.some((t) => t.includes("l03「やあ、タヌくん！」")), rows.join(" | "));
  assert.deepEqual(await draftsOf(tw, D), []);
  await tw.close();
  ok("tab X restores tab Y's draft: X's own unchosen draft and what Y typed meanwhile are kept (3 offered after reopening)");

  // 8c. tab X picks "Mở bản trên đĩa (giữ các nháp)", then leaves the lesson without typing: X's draft is still kept
  //     (leaving a clean lesson deletes this tab's draft — and X's kept draft was under that very key)
  const words8c = async (page) => (await draftsOf(page, D)).map(words8).sort();
  const two = ["こんにちは、ピヨ！ / やあ、タヌ！", "やあ、ピヨ！ / こんにちは、タヌ！"];
  const twoTabs = async () => {
    const x = await studioPage(ctx3), y = await studioPage(ctx3);
    await open(x, D);
    await open(y, D);
    await scene1(y);
    await y.fill('#lessonForm input.ja[data-line="l03"]', "やあ、タヌ！");
    await waitDraft(y, D, "やあ、タヌ！");
    await scene1(x);
    await x.fill('#lessonForm input.ja[data-line="l02"]', "やあ、ピヨ！");
    await open(x, B);
    await waitDraft(x, D, "やあ、ピヨ！");
    assert.deepEqual(await words8c(x), two);
    return [x, y];
  };
  const [tx3, ty3] = await twoTabs();
  rows = await openPick(tx3, D, () => "disk");
  assert.equal(rows.length, 2, rows.join(" | "));
  assert.equal((await lineOf(tx3, "l02")).jaPlain, "こんにちは、ピヨ！", "story.json on screen");
  await open(tx3, B); // nothing typed: leaving D
  assert.deepEqual(await words8c(tx3), two, "both drafts kept after leaving the lesson opened from disk");
  rows = await openPick(tx3, D, (r) => r.findIndex((t) => t.includes("l02")));
  assert.ok(rows.find((t) => t.includes("l02")).includes("bản trước của tab này"), rows.join(" | "));
  assert.equal((await lineOf(tx3, "l02")).jaPlain, "やあ、ピヨ！", "X's edit restored");
  await tx3.close();
  await ty3.close();
  ok("\"Mở bản trên đĩa (giữ các nháp)\" then leaving the lesson untouched: both drafts kept, X's restored later");

  // 8d. a full storage: tab X restores Y's draft, the copy cannot be written — nothing is lost (X's draft and Y's stay)
  const tw2 = await studioPage(ctx3);
  rows = await openPick(tw2, D, () => "drop"); // a clean start (X's restored draft from 8c)
  await tw2.close();
  const [tx4, ty4] = await twoTabs();
  const filled = await tx4.evaluate(() => {
    let i = 0, n = 1 << 20;
    while (n >= 16) { try { localStorage.setItem(`e2e-fill-${i++}`, "x".repeat(n)); } catch (e) { n >>= 1; } }
    return i;
  });
  const s8d = await tx4.evaluate(() => window.__lesson.session);
  await tx4.click(`#lessonList li[data-id="${D}"]`);
  await tx4.waitForSelector("#draftPick[open]", { timeout: 15000 });
  const rows8d = await tx4.$$eval("#draftPick li", (els) => els.map((e) => e.textContent));
  await tx4.click(`#draftPick li >> nth=${rows8d.findIndex((t) => t.includes("l03"))} >> button`);
  await tx4.waitForFunction(([id, s]) => window.__lesson && window.__lesson.id === id && window.__lesson.session > s, [D, s8d], { timeout: 15000 });
  assert.match(await status(tx4), /không giữ được nháp/, "the author is told the draft could not be kept");
  assert.equal((await lineOf(tx4, "l03")).jaPlain, "やあ、タヌ！", "Y's draft on screen");
  tx4.asked.length = 0;
  await open(tx4, B); // leaves D: its draft cannot be written either — and writes over nothing
  assert.deepEqual(await words8c(tx4), two, "with the storage full: X's draft and Y's, each as it was");
  assert.ok(!tx4.asked.some((m) => m.startsWith("Không giữ được nháp")), `nothing to lose — Y's draft holds these edits: ${tx4.asked.join(" | ")}`);
  await tx4.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("e2e-fill-")) localStorage.removeItem(k); });
  await ty4.close(); // (a closing tab writes its draft: closed before the clean-up below)
  rows = await openPick(tx4, D, () => "drop");
  assert.ok(filled > 1 && rows.some((t) => t.includes("l02「やあ、ピヨ！」")) && rows.some((t) => t.includes("l03「やあ、タヌ！」")), rows.join(" | "));
  await tx4.close();
  ok("a full storage while restoring another tab's draft: the copy fails and says so, both drafts stay as they were");

  // 9. one tab: a word typed in lesson D while lesson B is still loading goes into D's draft
  await scene1(tz);
  const get = await hold(tz, `**/api/story?id=${B}`, "GET");
  const s9 = await tz.evaluate(() => window.__lesson.session);
  await tz.click(`#lessonList li[data-id="${B}"]`);
  await get.seen;
  await tz.fill('#lessonForm input.ja[data-line="l02"]', "さようなら。"); // D is still on screen
  get.release();
  await tz.waitForFunction(([id, s]) => window.__lesson.id === id && window.__lesson.session > s, [B, s9], { timeout: 15000 });
  await get.off();
  assert.equal((await draftOf(tz, D) || { story: { scenes: [{}, { lines: [{}] }] } }).story.scenes[1].lines[0].jaPlain, "さようなら。");
  tz.asked.length = 0;
  await open(tz, D);
  assert.ok(tz.asked.some((m) => m.startsWith(`Có bản nháp chưa lưu của bài ${D}`)), tz.asked.join(" | "));
  assert.equal((await lineOf(tz, "l02")).jaPlain, "さようなら。");
  ok("a word typed in lesson A while lesson B loads is kept in A's draft (written right before B replaces it)");

  // 10. E: a reading voiced and saved; then new words saved in another browser session; then opened in a third
  const v1 = await studioPage(ctx3);
  await open(v1, E);
  await voiceAll(v1);
  await v1.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  assert.equal((await lineOf(v1, "l01")).ttsFor, "兵十は川へ行きました。", "the clip of a reading records its words");
  assert.ok((await save(v1)).saved);
  const voiced = readStory(E).scenes[0].lines[0];
  assert.ok(voiced.audioUrl && voiced.ttsFor === "兵十は川へ行きました。", JSON.stringify(voiced));
  // a story voiced before ttsFor existed (gongitsune g05 has none): the clip's baseline still knows its words
  const legacy = readStory(E);
  delete legacy.scenes[0].lines[0].ttsFor;
  fs.writeFileSync(storyFile(E), JSON.stringify(legacy, null, 1) + "\n");
  const ctx4 = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const u = await studioPage(ctx4);
  await open(u, E);
  await u.fill('#lessonForm input.ja[data-line="l01"]', "こんにちは。");
  assert.match(await audioState(u, "l01"), /\bstale\b/);
  // 📦 before saving (its old clip left out): the package's line still says whose reading it is, as a save does —
  // without ttsFor, that story.json opened in the Studio voiced the old sentence under the new words, every check green
  u.asked.length = 0;
  await u.evaluate(() => { window.__lastLessonPackage = null; });
  const [dl] = await Promise.all([u.waitForEvent("download"), u.click("#lessonPackage")]);
  const zipPath = path.join(tmp, `${E}.lesson.zip`);
  await dl.saveAs(zipPath);
  assert.ok(u.asked.some((m) => m.includes("chưa tạo giọng lại")) && u.asked.some((m) => m.includes("[Old Reading] story/l01")), u.asked.join(" | "));
  const packed = readPackage(zipPath).story.scenes[0].lines[0];
  assert.deepEqual([packed.jaPlain, packed.ttsText, packed.ttsFor, "audioUrl" in packed, "ttsHash" in packed],
    ["こんにちは。", "ひょうじゅうは川へ行きました。", "兵十は川へ行きました。", false, false], "the package's reading says it is the old words'");
  u.asked.length = 0;
  const su = await save(u); // [Old Reading] from content_validator: saved after "Vẫn lưu?"
  assert.ok(su.saved && (su.issues || []).some((m) => m.startsWith("[Old Reading] story/l01")), JSON.stringify(su.issues));
  assert.match(await status(u), /gỡ giọng cũ của 1 câu/);
  const savedLine = readStory(E).scenes[0].lines[0];
  assert.deepEqual([savedLine.jaPlain, savedLine.ttsText, savedLine.ttsFor, "audioUrl" in savedLine, "ttsHash" in savedLine],
    ["こんにちは。", "ひょうじゅうは川へ行きました。", "兵十は川へ行きました。", false, false], "the old clip is off the line; the reading still says whose it is");
  await ctx4.close();
  const ctx5 = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const t3 = await studioPage(ctx5);
  const heard = [];
  t3.on("request", (r) => { if (/\/audio\//.test(r.url())) heard.push(r.url()); });
  await open(t3, E);
  assert.match(await audioState(t3, "l01"), /\bnone\b/);
  assert.equal(await t3.textContent('#lessonForm .line[data-line="l01"] .reading .bad-text'), "⚠ cách đọc của câu cũ:");
  assert.ok((await t3.evaluate(() => [...window.__lesson.quick.issues])).some((m) => m.startsWith("[ttsText] intro/l01")));
  await t3.evaluate(() => { window.__lessonPreviewSent = 0; });
  await t3.click("#lessonPlay");
  await t3.waitForFunction(() => window.__lessonPreviewSent >= 1, null, { timeout: 20000 });
  await t3.waitForTimeout(2500);
  assert.ok(!heard.some((url) => url.includes(path.basename(voiced.audioUrl))), `the old clip was fetched: ${heard.join(", ")}`);
  const said = spoken.length;
  await voiceAll(t3); // "OK = bỏ cách đọc cũ": VOICEVOX reads the new words
  await t3.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  assert.deepEqual(spoken.slice(said), ["こんにちは。"]);
  const now10 = await lineOf(t3, "l01");
  assert.ok(now10.audioUrl && !("ttsText" in now10) && !("ttsFor" in now10), JSON.stringify(now10));
  await ctx5.close();
  await ctx3.close();
  ok("new words under an old reading, packaged or saved and opened in a new session: the old clip is never played and the reading is confirmed first");

  // 11. tab A's draft of F is made on story.json v1; tab B saves another edit of F (v2). A restores its draft, saves:
  //     409, A cancels; A leaves F and restores the draft AGAIN — the draft written on leaving said it was made on v2,
  //     and that save went through (200) and put B's line back as it was
  const ctx6 = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const fa = await studioPage(ctx6), fb = await studioPage(ctx6);
  const viBox = '#lessonForm .line[data-line="l01"] input[placeholder="nghĩa tiếng Việt"]';
  const diskL01 = () => { const l = readStory(F).scenes[0].lines[0]; return [l.jaPlain, l.vi]; };
  await open(fb, F);
  await open(fa, F);
  await fa.fill('#lessonForm input.ja[data-line="l01"]', "{朝|あさ}です。");
  await open(fa, B); // A leaves F: its draft, made on v1
  const made = await draftOf(fa, F);
  assert.equal(made.story.scenes[0].lines[0].jaPlain, "朝です。");
  await fb.fill(viBox, "Buổi sáng (tab B đã lưu)");
  assert.ok((await save(fb)).saved);
  const afterB = ["今日はいい天気です。", "Buổi sáng (tab B đã lưu)"];
  assert.deepEqual(diskL01(), afterB);
  await fb.close();
  fa.answer = (m) => !m.startsWith("story.json trên đĩa đã đổi") && !m.startsWith("Mở bản trên đĩa"); // Huỷ, Huỷ
  for (const round of [1, 2]) {
    fa.asked.length = 0;
    await open(fa, F);
    assert.ok(fa.asked.some((m) => m.startsWith(`Có bản nháp chưa lưu của bài ${F}`) && m.includes("story.json trên đĩa đã đổi từ lúc đó")), `restore ${round}: ${fa.asked.join(" | ")}`);
    assert.equal((await lineOf(fa, "l01")).jaPlain, "朝です。");
    const r = await save(fa);
    assert.ok(r.conflict && !r.saved, `save ${round} is refused: ${JSON.stringify({ saved: r.saved, conflict: r.conflict })}`);
    const q = fa.asked.find((m) => m.startsWith("story.json trên đĩa đã đổi"));
    assert.ok(q && q.includes("bắt đầu bản nháp này") && q.includes(".vi"), `save ${round}: ${q}`);
    assert.deepEqual(diskL01(), afterB, `save ${round}: B's line on disk`);
    await open(fa, B); // leaves F again: the draft still says it was made on v1
    const again = await draftOf(fa, F);
    assert.deepEqual([again.base, again.version], [made.base, made.version], `draft after save ${round}`);
  }
  // Bỏ sửa đổi: story.json as it is now, and the next save is made on it — no conflict question
  fa.asked.length = 0;
  await open(fa, F);
  fa.asked.length = 0;
  await fa.click("#lessonRevert");
  await fa.fill('#lessonForm input.ja[data-line="l01"]', "{朝|あさ}ですね。");
  const r11 = await save(fa);
  assert.ok(r11.saved && !fa.asked.some((m) => m.startsWith("story.json trên đĩa đã đổi")), fa.asked.join(" | "));
  assert.deepEqual(diskL01(), ["朝ですね。", "Buổi sáng (tab B đã lưu)"]);
  await fa.close();
  ok("a draft restored twice after a refused save: still refused (409), what the other tab saved stays; Bỏ sửa đổi then saves cleanly");

  // 12. the storage is full: leaving F with an edit no draft can keep asks first; Huỷ stays on F with the words
  const fc = await studioPage(ctx6);
  await open(fc, F);
  await fc.evaluate(() => {
    let i = 0, n = 1 << 20;
    while (n >= 16) { try { localStorage.setItem(`e2e-fill-${i++}`, "x".repeat(n)); } catch (e) { n >>= 1; } }
  });
  const unkept = `Không giữ được nháp của bài ${F}`;
  fc.answer = (m) => !m.startsWith(unkept);
  const refused = async (act) => {
    fc.asked.length = 0;
    await fc.evaluate(() => { document.querySelector("#status").textContent = ""; });
    await act();
    await fc.waitForFunction((id) => document.querySelector("#status").textContent.startsWith(`vẫn ở bài ${id}`), F, { timeout: 15000 });
    assert.ok(fc.asked.some((m) => m.startsWith(unkept)), fc.asked.join(" | "));
    assert.equal(await fc.evaluate(() => window.__lesson.id), F, "still on F");
    assert.equal((await lineOf(fc, "l01")).jaPlain, "夜です。", "with the words just typed");
  };
  // typed while B loads (F was clean when B was asked for): asked once B is in, before it replaces F
  await refused(async () => {
    const get = await hold(fc, `**/api/story?id=${B}`, "GET");
    await fc.click(`#lessonList li[data-id="${B}"]`);
    await get.seen;
    await fc.fill('#lessonForm input.ja[data-line="l01"]', "{夜|よる}です。");
    get.release();
    await fc.waitForFunction(() => document.querySelector("#status").textContent.startsWith("vẫn ở bài"), null, { timeout: 15000 });
    await get.off();
  });
  await refused(() => fc.click(`#lessonList li[data-id="${B}"]`)); // and asked right away when F already has the edit
  fc.answer = () => true; // OK: B opens, F's edit dropped as the author said
  await open(fc, B);
  await fc.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("e2e-fill-")) localStorage.removeItem(k); });
  assert.deepEqual(await draftsOf(fc, F), []);
  await fc.close();
  ok("a full storage: leaving a lesson whose draft cannot be written asks first (also after the other lesson loads); Huỷ keeps it");

  // 13. a lesson called "constructor": its draft (ownDraftKeys used to answer Object for it, a key no listing finds)
  const fd = await studioPage(ctx6);
  await open(fd, G);
  await fd.fill('#lessonForm input.ja[data-line="l01"]', "{星|ほし}です。");
  await waitDraft(fd, G, "星");
  assert.equal((await draftsOf(fd, G)).length, 1, "one draft under studio.lessonDraft.constructor.<tab>");
  await open(fd, B);
  fd.asked.length = 0;
  await open(fd, G);
  assert.ok(fd.asked.some((m) => m.startsWith(`Có bản nháp chưa lưu của bài ${G}`)), fd.asked.join(" | "));
  assert.equal((await lineOf(fd, "l01")).jaPlain, "星です。");
  await ctx6.close();
  ok("a lesson whose id is \"constructor\" keeps its draft and offers it again");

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
