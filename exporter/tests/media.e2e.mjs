/**
 * タヌ Studio's ♪ Bài hát and 🎬 Xuất video, with the real studio_server.py (lessons in a scratch copy), a stand-in
 * VOICEVOX that talks and sings (studio_harness.mjs) and the built app (web/dist):
 *   + Bài mới -> ♪ a score checked (a wrong singer refused), sung to listen to (the lesson does not change), sung into
 *   a new line of the scene (lyrics, mouths, the stored score, a sway in the song's tempo), sung again in place from its stored
 *   score -> 🔊 voices the spoken lines only -> saved -> 🎬 a 9:16 MP4 of the draft with its description (the voices
 *   credited), served back to the page -> ⏱ its timeline (the MP4's clock), a line of it plays the draft from there.
 *
 * Usage: node tests/media.e2e.mjs   (needs web/dist + ffmpeg; STUDIO_PYTHON as in authoring.e2e.mjs;
 *        MEDIA_SHOTS=<dir> saves screenshots of both dialogs)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DIST, listen, needDist, scratchStories, serveFiles, startFakeVoicevox, startStudioServer } from "./studio_harness.mjs";

needDist();
const ID = "e2e-hat-va-quay";
const { tmp, stories: STORIES } = scratchStories("studio-media-");
const appSrv = serveFiles([["/stories/", STORIES], ["/", DIST]]);
const APP = await listen(appSrv);
const voicevox = await startFakeVoicevox();
const { spoken, sung } = voicevox;
const studio = await startStudioServer(STORIES, { VOICEVOX_URL: voicevox.url });
const STUDIO = studio.url;

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
const readStory = () => JSON.parse(fs.readFileSync(path.join(STORIES, ID, "story.json"), "utf8"));
let video = null;
const shot = async (page, name) => { if (process.env.MEDIA_SHOTS) await page.screenshot({ path: path.join(process.env.MEDIA_SHOTS, `${name}.png`) }); };

try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|play\(\)|NotAllowedError|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("dialog", (d) => d.accept());
  await page.goto(`${STUDIO}/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await page.click('.tabs button[data-tab="lesson"]');
  await page.fill("#lessonApp", APP + "/");
  await page.dispatchEvent("#lessonApp", "change");
  await page.click("#lessonNew");
  await page.fill("#lessonNewId", ID);
  await page.fill("#lessonNewJa", "あいさつの うた");
  await page.fill("#lessonNewVi", "Bài hát chào hỏi");
  await page.click("#lessonNewMake");
  await page.waitForFunction((id) => window.__lesson && window.__lesson.id === id && window.__lesson.story, ID, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__lesson.scene), 1, "opens on the dialogue scene (tanu + piyo)");
  for (const sel of ["#lessonSong", "#lessonVideo", "#lessonVideoAspect"]) assert.equal(await page.isDisabled(sel), false, `${sel} works with the server`);

  // 1. ♪ the dialog opens on a score for the scene's mascots; Kiểm tra checks it without VOICEVOX
  await page.click("#lessonSong");
  const dlg = page.locator("#lessonSongDlg");
  await dlg.waitFor();
  const score = dlg.locator("textarea");
  const template = JSON.parse(await score.inputValue());
  assert.deepEqual(template.phrases.map((p) => p.who), ["tanu", "all", "all"], "a solo for the first mascot, then everyone");
  const out = dlg.locator(".out");
  await dlg.locator('button[data-song="check"]').click();
  await page.waitForFunction(() => /^✓/.test(document.querySelector("#lessonSongDlg .out").textContent));
  assert.match(await out.textContent(), /người hát: tanu, piyo/);
  assert.match(await out.textContent(), /こんにちは みんな — Xin chào mọi người!/, "each caption with its time");
  assert.equal(sung.length, 0, "a check sings nothing");
  ok("♪ a score for the scene's mascots, checked without VOICEVOX (singers, captions with their times)");

  // 2. a singer who is not in the scene, and text that is not JSON, are refused with the reason
  await score.fill(JSON.stringify({ ...template, phrases: template.phrases.map((p, i) => (i === 0 ? { ...p, who: "daifuku" } : p)) }));
  await dlg.locator('button[data-song="check"]').click();
  await page.waitForFunction(() => document.querySelector("#lessonSongDlg .out.bad"));
  assert.match(await out.textContent(), /daifuku/);
  await score.fill("{ not json");
  await dlg.locator('button[data-song="check"]').click();
  await page.waitForFunction(() => /không phải JSON/.test(document.querySelector("#lessonSongDlg .out").textContent));
  await score.fill(JSON.stringify(template, null, 1));
  ok("a singer not in the scene and a score that is not JSON are refused, with the reason");

  // 3. ▶ Hát thử: VOICEVOX sings into a scratch clip; the lesson does not change
  const before = await page.evaluate(() => JSON.stringify(window.__lesson.story));
  await dlg.locator('button[data-song="listen"]').click();
  await page.waitForFunction(() => { const a = document.querySelector("#lessonSongDlg audio"); return a && !a.hidden && a.src; }, null, { timeout: 60000 });
  assert.ok(sung.length >= 2, `sung by the stand-in VOICEVOX (${sung.length} parts)`);
  const src = await dlg.locator("audio").getAttribute("src");
  assert.match(src, /^api\/song\/audio\?f=[0-9a-f]+\.(mp3|wav)&t=\d+$/);
  const clip = await page.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, type: r.headers.get("content-type"), size: (await r.arrayBuffer()).byteLength }; }, src);
  assert.equal(clip.status, 200);
  assert.match(clip.type, /^audio\//);
  assert.ok(clip.size > 10000, `a real clip (${clip.size} bytes)`);
  assert.equal(await page.evaluate(() => JSON.stringify(window.__lesson.story)), before, "listening changes nothing of the lesson");
  assert.match(await out.textContent(), /✓ cao độ: \d+ nốt hát đúng/, "what was sung is measured against the notes");
  ok(`▶ Hát thử: a scratch clip to listen to (${Math.round(clip.size / 1024)} KB), the lesson unchanged`);

  // 4. ♪ Hát vào bài: a new line at the end of the scene plays the song; its singers sway
  await dlg.locator('button[data-song="sing"]').click();
  await page.waitForFunction(() => window.__lastLessonSong, null, { timeout: 60000 });
  const s1 = await page.evaluate(() => ({ song: window.__lastLessonSong, sc: window.__lesson.story.scenes[1] }));
  const ln = s1.sc.lines.find((l) => l.id === s1.song.line);
  assert.equal(s1.song.line, "l04", "the next free line id");
  assert.equal(s1.sc.lines.at(-1).id, "l04", "at the end of the scene");
  assert.equal(ln.voice, "tanu", "the mouth of who sings most");
  assert.ok(ln.chorus && ln.chorus.piyo, "piyo's mouth in the chorus");
  assert.deepEqual(Object.keys(ln.singers || {}), ["piyo"]);
  assert.equal(ln.lyrics.length, 4, "the title + a caption a phrase");
  assert.deepEqual(ln.songScore, template, "the score is kept, to change the song later");
  assert.match(ln.audioUrl, new RegExp(`^/stories/${ID}/audio/l04-[0-9a-f]+\\.(mp3|wav)$`));
  assert.ok(fs.existsSync(path.join(STORIES, ln.audioUrl.replace("/stories/", ""))), "the clip is in the lesson's folder");
  // the sway in the song's own time: sing_sway re-timed to 116 BPM, a motion the lesson carries
  assert.equal(s1.song.dance, "sing_sway_116");
  const motions1 = await page.evaluate(() => window.__lesson.story.mascotMotions || {});
  assert.deepEqual(Object.keys(motions1), ["sing_sway_116"]);
  assert.equal(motions1.sing_sway_116.bpm, 116);
  const swaysOf = (sc) => (sc.cues || []).filter((c) => c.line === 2).flatMap((c) => c.people.filter((m) => /^sing_sway/.test(m.do)).map((m) => `${m.who}:${m.do}`)).sort();
  assert.deepEqual(swaysOf(s1.sc), ["piyo:sing_sway_116", "tanu:sing_sway_116"], "each singer sways on the song's line, in its time");
  await page.waitForSelector('#lessonForm .line[data-line="l04"] .audio-state.ok');
  await shot(page, "song-dialog");
  ok(`♪ Hát vào bài: line l04 (${s1.song.durationSec} s, lyrics + mouths + songScore), tanu and piyo sway at 116 BPM`);

  // 5. the song's line picked again: its stored score, changed and sung in place (same line, a new clip)
  await page.evaluate(() => { window.__lastLessonSong = null; });
  assert.equal(await dlg.locator("select").inputValue(), "l04", "the dialog now edits the new line");
  const faster = { ...template, bpm: 124 };
  await score.fill(JSON.stringify(faster, null, 1));
  await dlg.locator('button[data-song="sing"]').click();
  await page.waitForFunction(() => window.__lastLessonSong, null, { timeout: 60000 });
  const s2 = await page.evaluate(() => window.__lesson.story.scenes[1]);
  const ln2 = s2.lines.find((l) => l.id === "l04");
  assert.equal(s2.lines.length, s1.sc.lines.length, "sung in place, no new line");
  assert.notEqual(ln2.audioUrl, ln.audioUrl, "a new clip for the new score");
  assert.equal(ln2.songScore.bpm, 124);
  assert.ok(ln2.durationSec < ln.durationSec, `faster is shorter (${ln.durationSec} → ${ln2.durationSec} s)`);
  assert.deepEqual(swaysOf(s2), ["piyo:sing_sway_124", "tanu:sing_sway_124"], "the sway follows the new tempo");
  assert.deepEqual(Object.keys(await page.evaluate(() => window.__lesson.story.mascotMotions || {})), ["sing_sway_124"], "the 116 one goes");
  await dlg.locator("button", { hasText: "Đóng" }).click();
  await page.click("#lessonSong");
  await dlg.waitFor();
  await dlg.locator("select").selectOption("l04");
  assert.equal(JSON.parse(await dlg.locator("textarea").inputValue()).bpm, 124, "the stored score opens for editing");
  await dlg.locator("button", { hasText: "Đóng" }).click();
  ok(`sung again in place from its stored score (bpm 116 → 124, ${ln.durationSec} → ${ln2.durationSec} s, the sway re-timed)`);

  // 6. 🔊 makes the spoken voices only: a sung line is never read aloud
  await page.click("#lessonVoiceAll");
  await page.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  const voiced = await page.evaluate(() => window.__lastLessonVoice);
  assert.deepEqual(voiced.voiced.sort(), ["l01", "l02", "l03"], `spoken lines voiced: ${voiced.voiced}`);
  assert.ok(!spoken.some((t) => /おはよう|みんな/.test(t)), `no lyric read aloud: ${spoken.join(" | ")}`);
  await page.click("#lessonSave");
  await page.waitForFunction(() => window.__lesson && window.__lesson.saved === JSON.stringify(window.__lesson.story), null, { timeout: 20000 });
  assert.equal(readStory().scenes[1].lines.find((l) => l.id === "l04").songScore.bpm, 124, "saved with its score");
  ok("🔊 voices the three spoken lines only; saved with the song's score");

  // 7. 🎬 a vertical MP4 of the draft, with the text to post it with
  await page.selectOption("#lessonVideoAspect", "9:16");
  const t0 = Date.now();
  await page.click("#lessonVideo");
  const vdlg = page.locator("#lessonVideoDlg");
  await vdlg.waitFor();
  await page.waitForFunction(() => /đang quay|xong|không xuất/.test(document.querySelector("#lessonVideoDlg .progress, #lessonVideoDlg p")?.textContent || ""), null, { timeout: 60000 });
  await page.waitForFunction(() => window.__lastLessonVideo, null, { timeout: 600000 });
  video = await page.evaluate(() => window.__lastLessonVideo);
  assert.equal(video.exported, true, `exported: ${video.error || ""}`);
  assert.deepEqual(video.problems, [], `no problems: ${video.problems}`);
  assert.equal(video.aspect, "9:16");
  assert.match(video.mp4, /e2e-hat-va-quay-9x16\.mp4$/);
  const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", video.mp4], { encoding: "utf8" });
  assert.equal(probe.stdout.trim(), "1080,1920");
  assert.match(video.description_text, /VOICEVOX:ずんだもん/, "the voices credited in the description");
  assert.match(video.description_text, /VOICEVOX:春日部つむぎ/);
  assert.equal(await vdlg.locator("video").count(), 1, "the video plays in the dialog");
  await vdlg.locator("video").evaluate((v) => new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener("loadedmetadata", r, { once: true }))));
  await shot(page, "video-dialog");
  assert.match(await vdlg.locator("textarea").inputValue(), /VOICEVOX:ずんだもん/);
  const mp4 = await page.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, type: r.headers.get("content-type"), size: (await r.arrayBuffer()).byteLength }; }, video.files.mp4);
  assert.equal(mp4.status, 200);
  assert.equal(mp4.type, "video/mp4");
  assert.equal(mp4.size, fs.statSync(video.mp4).size, "the page gets the whole file");
  const desc = await page.evaluate(async (u) => (await fetch(u)).text(), video.files.description);
  assert.equal(desc, video.description_text);
  // closed, then 🎬 again on the same draft: the same video shown again, not made twice
  await vdlg.locator("button", { hasText: "Đóng" }).click();
  assert.equal(await vdlg.evaluate((d) => d.open), false);
  let posts = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/story/video")) posts++; });
  await page.click("#lessonVideo");
  await page.waitForFunction(() => document.querySelector("#lessonVideoDlg")?.open);
  assert.equal(posts, 0, "no second export of the same draft");
  assert.equal(await vdlg.locator("video").count(), 1);
  await vdlg.locator("button", { hasText: "Đóng" }).click();
  ok(`🎬 9:16 MP4 of the draft in ${Math.round((Date.now() - t0) / 1000)} s (${video.durationSec} s, 1080×1920, ${Math.round(mp4.size / 1024)} KB) + its description, served to the page`);

  // 8. ⏱ the draft's timeline: measured by the player, the same clock as the MP4; a line plays the draft from it
  await page.click("#lessonTimeline");
  const tdlg = page.locator("#lessonTimelineDlg");
  await tdlg.waitFor();
  await page.waitForFunction(() => window.__lastLessonTimeline, null, { timeout: 300000 });
  const tl = (await page.evaluate(() => window.__lastLessonTimeline)).timeline;
  const draft = await page.evaluate(() => window.__lesson.story);
  assert.deepEqual(tl.scenes.map((sc) => sc.id), draft.scenes.map((sc) => sc.id), "every scene, in order");
  for (const sc of tl.scenes) {
    assert.deepEqual(sc.lines.map((l) => l.id), draft.scenes[sc.idx].lines.map((l) => l.id), `scene ${sc.idx}: its lines in order`);
    for (const l of sc.lines) assert.ok(l.start >= sc.start && l.start + l.sec <= sc.end + 0.05, `${l.id} inside its scene`);
  }
  assert.deepEqual(tl.unplayed, []);
  // the MP4's voices start where the timeline says (the same virtual clock; the video is 9:16, the timeline 16:10)
  for (const v of video.voices) {
    const l = tl.scenes.flatMap((sc) => sc.lines).find((x) => x.id === v.line);
    assert.ok(l && Math.abs(l.start - v.at) <= 0.05 && Math.abs(l.sec - v.sec) <= 0.01, `${v.line}: timeline ${l && l.start} s, MP4 ${v.at} s`);
  }
  assert.equal(await tdlg.locator(".tl-row").count(), draft.scenes.length);
  await shot(page, "timeline-dialog");
  const target = tl.scenes.flatMap((sc) => sc.lines.map((l, k) => ({ sc: sc.idx, id: l.id, k }))).find((x) => x.k > 0);
  await tdlg.locator(`.tl-row[data-scene="${target.sc}"] .tl-line[data-line="${target.id}"]`).click();
  await page.waitForFunction(() => /[?&]line=/.test(document.querySelector("#lessonFrame")?.src || ""));
  const frameUrl = new URL(await page.getAttribute("#lessonFrame", "src"));
  assert.deepEqual([frameUrl.searchParams.get("scene"), frameUrl.searchParams.get("line")], [String(target.sc), String(target.k)], `▶ from ${target.id}`);
  assert.equal(await tdlg.count(), 0, "the dialog closed");
  ok(`⏱ timeline of the draft: ${tl.scenes.length} scenes, ${tl.scenes.reduce((n, sc) => n + sc.lines.length, 0)} lines on the MP4's clock (voices ≤ 50 ms); a line plays the draft from it`);

  assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
  ok("no page errors");
  console.log(`\nmedia e2e: ${passed} checks passed`);
} catch (e) {
  console.error(e);
  console.error(studio.log().slice(-3000));
  process.exitCode = 1;
} finally {
  await browser.close();
  studio.proc.kill();
  voicevox.close();
  appSrv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  if (video && video.mp4) for (const f of fs.readdirSync(path.dirname(video.mp4))) if (f.startsWith(path.basename(video.mp4))) fs.rmSync(path.join(path.dirname(video.mp4), f), { recursive: true, force: true });
}
