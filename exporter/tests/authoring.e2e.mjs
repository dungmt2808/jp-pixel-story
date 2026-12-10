/**
 * タヌ Studio 1.0 acceptance: a teacher makes a NEW two-scene lesson end to end, with the real studio_server.py
 * (lessons in a scratch copy: STUDIO_STORIES_DIR), a stand-in VOICEVOX (valid WAVs, records what it was asked to
 * say) and the built app (web/dist) served like `npm run dev` (web/public/stories first):
 *   + Bài mới -> two mascots placed on the 320×200 stage -> a Japanese line edited (furigana with ふ) -> a drag game
 *   (word cards, no art) -> a scene staged in the Scene tab inserted -> tab closed and opened again (draft restored)
 *   -> voices for the changed lines -> heard from exactly the edited line in the app -> saved (story.json + catalog)
 *   -> the share link played to the end by someone else (autoplay plays the drag game).
 * Then on the website (no server): a new lesson lives in the browser, survives a reload, saves there.
 *
 * Usage: node tests/authoring.e2e.mjs   (needs web/dist; PW_EXECUTABLE=/path/to/chromium for another Playwright;
 *        STUDIO_PYTHON="uv run --project ../mcp-server python" when python3 lacks the validator's packages)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { chromium } from "playwright";
import { DIST, LABS, listen, needDist, scratchStories, serveFiles, startFakeVoicevox, startStudioServer } from "./studio_harness.mjs";

needDist();
const ID = "e2e-bai-moi";
const { tmp, stories: STORIES } = scratchStories("studio-authoring-");

// the app like `npm run dev`: the lessons of the scratch folder first (new lessons, new clips), then the build
const appSrv = serveFiles([["/stories/", STORIES], ["/", DIST]]);
const APP = await listen(appSrv);

// VOICEVOX stand-in: /audio_query gives a mora per character, /synthesis a WAV as long as the query says
const voicevox = await startFakeVoicevox();
const { spoken } = voicevox;
const VV = voicevox.url;

// the real studio server, on the scratch lessons
const studio = await startStudioServer(STORIES, { VOICEVOX_URL: VV });
const STUDIO = studio.url;
const studioProc = studio.proc;

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
const readStory = () => JSON.parse(fs.readFileSync(path.join(STORIES, ID, "story.json"), "utf8"));

async function dragOnStage(page, from, to) {
  const r = await page.locator("#stage").boundingBox();
  const at = ([x, y]) => [r.x + (x / 320) * r.width, r.y + (y / 200) * r.height];
  await page.mouse.move(...at(from));
  await page.mouse.down();
  for (let k = 1; k <= 6; k++) await page.mouse.move(...at([from[0] + ((to[0] - from[0]) * k) / 6, from[1] + ((to[1] - from[1]) * k) / 6]));
  await page.mouse.up();
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  let prompts = () => "";
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|play\(\)|NotAllowedError/.test(m.text())) errors.push(m.text()); });
    page.on("dialog", (d) => (d.type() === "prompt" ? d.accept(prompts(d.message())) : d.accept()));
  };
  let page = await ctx.newPage();
  watch(page);
  await page.goto(`${STUDIO}/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await page.click('.tabs button[data-tab="lesson"]');
  // studio_server.py serves the built app at /app/: the lesson tab previews there unless told otherwise
  assert.equal(await page.inputValue("#lessonApp"), `${STUDIO}/app/`, "the default app is the server's /app/");
  await page.fill("#lessonApp", APP + "/");
  await page.dispatchEvent("#lessonApp", "change");

  // 1. + Bài mới: the template (two scenes) becomes a folder and a catalog entry
  await page.click("#lessonNew");
  await page.fill("#lessonNewId", ID);
  await page.fill("#lessonNewJa", "げんきですか");
  await page.fill("#lessonNewVi", "Bạn khỏe không");
  await page.click("#lessonNewMake");
  await page.waitForFunction((id) => window.__lesson && window.__lesson.id === id && window.__lesson.story, ID, { timeout: 15000 });
  assert.equal(readStory().scenes.length, 2);
  const catalog = JSON.parse(fs.readFileSync(path.join(STORIES, "index.json"), "utf8")).stories;
  assert.deepEqual(catalog.map((e) => [e.id, e.kind, e.sceneCount]), [[ID, "engine", 2]]);
  assert.equal(await page.evaluate(() => window.__lesson.scene), 1, "opens on the dialogue scene");
  ok("+ Bài mới: web/public/stories/<id>/story.json + its catalog entry, opened on the stage");

  // no app at the address: the pane says so and how to start one (it showed the browser's broken-page icon);
  // then the server's own /app/ (same origin) plays the new lesson, read from the scratch folder
  const setApp = async (url) => { await page.fill("#lessonApp", url); await page.dispatchEvent("#lessonApp", "change"); };
  // a port nothing listens on (a free one, closed again: Chrome refuses the "unsafe" ones such as 9 outright)
  const deadPort = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  const DEAD = `http://127.0.0.1:${deadPort}/`;
  const errorsBefore = errors.length;
  await setApp(DEAD);
  await page.click("#lessonPlay");
  await page.waitForFunction(() => window.__lessonPreviewDown, null, { timeout: 15000 });
  const down = await page.locator("#lessonFrame").getAttribute("srcdoc");
  assert.ok(/Không mở được app/.test(down) && down.includes(DEAD) && /npm run (build|dev)/.test(down), down);
  assert.ok((await page.textContent("#lessonPreviewNote")).includes(`không mở được app ở ${DEAD}`));
  // the probe's refused connection is the browser's own console line: expected here, nothing else is
  errors.splice(errorsBefore, errors.length, ...errors.slice(errorsBefore).filter((e) => !/net::ERR_CONNECTION_REFUSED/.test(e)));
  await setApp("");
  await page.click("#lessonPlay");
  await page.waitForFunction(() => window.__lessonPreviewSent >= 1, null, { timeout: 20000 });
  assert.ok(page.frames().some((f) => f.url().startsWith(`${STUDIO}/app/?story=${ID}`)), page.frames().map((f) => f.url()).join(" "));
  await page.evaluate(() => { window.__lessonPreviewSent = 0; window.__lessonPreviewDown = null; });
  await setApp(APP + "/");
  await page.click("#lessonViewStage"); // back to the stage the lesson was made on
  ok("preview: an address with no app says so in the pane (and how to start one); the server's /app/ plays the lesson");

  // 2. two mascots placed on the stage (dragged where the teacher wants them)
  await page.waitForFunction(() => window.__lessonStage && window.__lessonStage.people.length === 2);
  const before = await page.evaluate(() => window.__lessonStage.people);
  const mid = (p) => [(p.box[0] + p.box[2]) / 2, (p.box[1] + p.box[3]) / 2];
  const tanu = before.find((p) => p.pid === "tanu"), piyo = before.find((p) => p.pid === "piyo");
  await dragOnStage(page, mid(tanu), [mid(tanu)[0] - 30, mid(tanu)[1]]);
  await dragOnStage(page, mid(piyo), [mid(piyo)[0] + 40, mid(piyo)[1]]);
  const placed = await page.evaluate(() => window.__lesson.story.scenes[1].people);
  assert.ok(Math.abs(placed.tanu.x - (tanu.x - 30)) <= 2, `tanu moved: ${placed.tanu.x}`);
  assert.ok(Math.abs(placed.piyo.x - (piyo.x + 40)) <= 2, `piyo moved: ${placed.piyo.x}`);
  ok(`two mascots placed on the 320×200 stage (tanu x ${tanu.x} → ${placed.tanu.x}, piyo x ${piyo.x} → ${placed.piyo.x})`);

  // 3. a Japanese line edited in the form; furigana with ふ (select the kanji, type the reading)
  const ja = page.locator('#lessonForm input.ja[data-line="l03"]');
  await ja.fill("元気ですか、タヌ？");
  await ja.evaluate((el) => el.setSelectionRange(0, 2));
  prompts = () => "げんき";
  await page.locator('#lessonForm .line[data-line="l03"] button:has-text("ふ")').click();
  await page.waitForFunction(() => window.__lesson.story.scenes[1].lines[1].jaRuby === "{元気|げんき}ですか、タヌ？");
  await page.locator('#lessonForm .line[data-line="l03"] input[placeholder="nghĩa tiếng Việt"]').fill("Bạn khỏe không, Tanu?");
  const line = await page.evaluate(() => window.__lesson.story.scenes[1].lines[1]);
  assert.equal(line.jaPlain, "元気ですかタヌ？".replace("か", "か、"), "jaPlain follows jaRuby");
  assert.equal(line.vi, "Bạn khỏe không, Tanu?");
  assert.equal(await page.locator('#lessonForm .line[data-line="l03"] ruby').count(), 1, "the furigana shows over 元気");
  ok("a Japanese line edited in the form: {元気|げんき} by ふ, jaPlain follows, meaning added");

  // 3b. who does what on a line, in the form (no JSON): ピヨ blows when line 1 starts; moving the line moves the action
  const row = (id) => page.locator(`#lessonForm .line[data-line="${id}"]`);
  await row("l03").locator("select.act-who").selectOption("piyo");
  await row("l03").locator("select.act-add").selectOption("blow");
  const cuesOf = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__lesson.story.scenes[1].cues)));
  assert.deepEqual(await cuesOf(), [{ line: 0, people: [{ who: "tanu", do: "wave" }] }, { line: 1, people: [{ who: "piyo", do: "blow" }] }]);
  assert.equal(await row("l03").locator(".chip").textContent(), "piyo · blow✕");
  await row("l03").locator('button[title="lên"]').click();
  await page.waitForFunction(() => window.__lesson.story.scenes[1].lines[0].id === "l03");
  assert.deepEqual(await cuesOf(), [{ line: 1, people: [{ who: "tanu", do: "wave" }] }, { line: 0, people: [{ who: "piyo", do: "blow" }] }], "each action stays with its line");
  assert.equal(await row("l03").locator(".chip").textContent(), "piyo · blow✕");
  await row("l03").locator('button[title="xuống"]').click();
  await page.waitForFunction(() => window.__lesson.story.scenes[1].lines[1].id === "l03");
  assert.deepEqual((await cuesOf()).map((c) => [c.line, c.people[0].do]), [[0, "wave"], [1, "blow"]]);
  assert.deepEqual(await page.evaluate(() => window.__lesson.quick.issues), [], "the quick check accepts it");
  ok("động tác on a line: ピヨ blows when line 1 starts (form chip, no JSON); ↑ / ↓ move it with its line");

  // 4. a drag game: word cards (no art), the target moved on the stage
  await page.click('#lessonForm button:has-text("+ Trò kéo thả")');
  await page.waitForFunction(() => window.__lessonStage && window.__lessonStage.zones.some((z) => z.what === "to"));
  const target = await page.evaluate(() => window.__lessonStage.zones.find((z) => z.what === "to"));
  await dragOnStage(page, [target.x, target.y], [236, 112]);
  await page.locator("#lessonForm .game .item input").first().fill("{元気|げんき}");
  const inter = await page.evaluate(() => window.__lesson.story.scenes[1].interaction);
  assert.equal(inter.type, "drag");
  assert.deepEqual(inter.items[0].to, [236, 112]);
  assert.equal(inter.items[0].label, "{元気|げんき}");
  assert.deepEqual(await page.evaluate(() => window.__lessonStage.warnings), [], "no zone on a face, no clash");
  ok("drag game added: a word card, its target placed on the stage");

  // 5. a scene staged in the Scene tab goes into the lesson (set, places, facing, action, costume)
  await page.click('.tabs button[data-tab="scene"]');
  await page.click('#sceneCard button:has-text("Chèn vào bài")');
  await page.waitForFunction(() => window.__lesson.story.scenes.length === 3);
  const ins = await page.evaluate(() => ({ sc: window.__lesson.story.scenes[2], staged: window.__studio.scenes.scenes[window.__studio.sceneSel], tab: window.__studio.tab }));
  assert.equal(ins.tab, "lesson");
  assert.ok(ins.sc.backdrop.startsWith("set:"));
  assert.deepEqual(Object.values(ins.sc.people).map((p) => [p.kind, p.x, p.y, p.face]), ins.staged.actors.map((a) => [`mascot:${a.who}`, Math.round(a.x), Math.round(a.y), (a.facing || 1) > 0 ? "right" : "left"]));
  ok(`a staged scene inserted from the Scene tab: ${ins.sc.backdrop}, ${Object.keys(ins.sc.people).join(" + ")}`);

  // 6. the tab is closed and opened again: the unsaved lesson comes back from the draft
  await page.waitForTimeout(500); // the draft is written 300 ms after the last edit
  await page.close();
  page = await ctx.newPage();
  watch(page);
  await page.goto(`${STUDIO}/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await page.click('.tabs button[data-tab="lesson"]');
  assert.equal(await page.inputValue("#lessonApp"), APP + "/", "the app address is remembered");
  await page.click(`#lessonList li[data-id="${ID}"]`);
  await page.waitForFunction(() => window.__lesson.story && window.__lesson.story.scenes.length === 3, null, { timeout: 10000 });
  const back = await page.evaluate(() => window.__lesson.story.scenes[1]);
  assert.equal(back.lines[1].jaRuby, "{元気|げんき}ですか、タヌ？");
  assert.equal(back.interaction.type, "drag");
  assert.ok(Math.abs(back.people.tanu.x - placed.tanu.x) <= 0.5);
  ok("tab closed and opened again: the lesson draft is restored (lines, places, game, inserted scene)");

  // 7. voices for the changed lines (VOICEVOX through studio_server.py): one clip per wording
  assert.equal(await page.evaluate(() => window.__lesson.scene), 2, "the draft reopens on the scene being edited");
  await page.locator("#lessonScenes li").nth(1).click();
  await page.waitForSelector('#lessonForm .line[data-line="l03"]');
  await page.click("#lessonVoiceAll");
  await page.waitForFunction(() => window.__lastLessonVoice && !window.__lesson.voicing, null, { timeout: 30000 });
  const voiced = await page.evaluate(() => window.__lesson.story.scenes[1].lines.map((l) => ({ id: l.id, url: l.audioUrl, hash: l.ttsHash, mouth: l.mouth })));
  assert.ok(spoken.includes("元気ですか、タヌ？"), `VOICEVOX read the edited words: ${spoken.join(" | ")}`);
  const l03 = voiced.find((l) => l.id === "l03");
  assert.match(l03.url, new RegExp(`^/stories/${ID}/audio/l03-[0-9a-f]{12}\\.(mp3|wav)$`));
  assert.ok(fs.existsSync(path.join(STORIES, l03.url.replace(`/stories/`, ""))), "the clip is in the lesson folder");
  assert.ok(l03.mouth && l03.mouth.includes(":a"), "with mouth shapes");
  assert.equal(await page.locator('#lessonForm .line[data-line="l03"] .audio-state.ok').count(), 1);
  ok(`voices made for the changed lines (${spoken.length} clips), l03 → ${path.basename(l03.url)}`);

  // 8. heard from exactly the edited line: the app starts the scene at line 1 and plays ITS new clip first
  const audioReqs = [];
  page.on("request", (rq) => { if (/\/audio\/l\d\d-/.test(rq.url())) audioReqs.push(new URL(rq.url()).pathname); });
  await page.locator('#lessonForm .line[data-line="l03"] button[title^="Nghe thử"]').click();
  await page.waitForFunction(() => window.__lessonPreviewSent >= 1, null, { timeout: 20000 });
  const app = page.frameLocator("#lessonFrame");
  await app.locator(".cine-caption").getByText("ですか").first().waitFor({ timeout: 20000 });
  assert.match(page.frames().find((f) => f.url().includes("preview=studio")).url(), /[?&]scene=1&line=1/);
  for (let i = 0; i < 50 && !audioReqs.length; i++) await page.waitForTimeout(100);
  assert.equal(audioReqs[0], l03.url, `the first clip played is the edited line's: ${audioReqs.join(", ")}`);
  ok("▶ from the edited line: the preview starts at scene 1 line 1 and plays its new clip");

  // 9. saved: story.json + clips; the content_validator is green
  await page.click("#lessonSave");
  await page.waitForFunction(() => window.__lastLessonSave && !window.__lesson.saving, null, { timeout: 30000 });
  const saved = await page.evaluate(() => window.__lastLessonSave);
  assert.ok(saved.saved, JSON.stringify(saved).slice(0, 400));
  assert.deepEqual(saved.issues, [], `validator issues: ${saved.issues.join(" | ")}`);
  const disk = readStory();
  assert.equal(disk.scenes.length, 3);
  const entry = JSON.parse(fs.readFileSync(path.join(STORIES, "index.json"), "utf8")).stories.find((e) => e.id === ID);
  assert.equal(entry.sceneCount, 3, "the catalog follows the saved lesson (it said 2 scenes, the template's, for good)");
  assert.equal(disk.scenes[1].lines[1].audioUrl, l03.url);
  assert.equal(disk.scenes[1].interaction.items[0].label, "{元気|げんき}");
  assert.equal(await page.textContent("#lessonDirty"), "");
  ok("Lưu bài: story.json written, the content_validator has no issue");

  // 10. sent to someone else: the share link plays the whole lesson (the drag game too) in another browser
  await page.click("#lessonShare");
  await page.waitForFunction(() => !!window.__lessonShareUrl);
  const link = new URL(await page.evaluate(() => window.__lessonShareUrl));
  assert.ok(link.hash.startsWith("#lesson="), "the lesson is in the link");
  link.searchParams.set("autoplay", "true");
  const other = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const player = await other.newPage();
  player.on("pageerror", (e) => errors.push(`player: ${e.message}`));
  let heardEdited = false;
  player.on("request", (rq) => { if (rq.url().includes(path.basename(l03.url))) heardEdited = true; });
  await player.goto(link.toString());
  await player.waitForFunction(() => window.__JP_STORY_DONE__ === true, null, { timeout: 120000 });
  assert.ok(heardEdited, "the other player heard the edited line's clip");
  // the action on line 1 played when the line started: its `puff` key (0.46 s in) sounds at exactly that time
  const evs = await player.evaluate(() => window.__JP_STORY_EVENTS__);
  const said = evs.find((e) => e.type === "voice" && e.lineId === "l03");
  const puff = evs.filter((e) => e.type === "sfx" && e.lineId === "event:piyo:puff");
  assert.equal(puff.length, 1, `one puff: ${JSON.stringify(evs.filter((e) => e.type === "sfx"))}`);
  assert.equal(puff[0].audioUrl, "/audio/sfx/whoosh.wav");
  const lag = puff[0].perfMs - said.perfMs;
  assert.ok(Math.abs(lag - 460) < 40, `the blow's puff 0.46 s after line 1 starts (${lag.toFixed(0)} ms)`);
  await other.close();
  ok(`🔗 Chia sẻ: someone else plays the lesson to the end (drag game by autoplay); ピヨ's blow on line 1 puffs ${lag.toFixed(0)} ms into it`);
  await ctx.close();

  // 10b. on a phone (390 × 844): the lesson tab fits the width, the bar's Lưu is in reach and saves the lesson
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const mob = await phone.newPage();
  watch(mob);
  await mob.goto(`${STUDIO}/studio.html`);
  await mob.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await mob.click('.tabs button[data-tab="lesson"]');
  await mob.click(`#lessonList li[data-id="${ID}"]`);
  await mob.waitForFunction(() => window.__lesson.story && window.__lesson.story.scenes.length === 3, null, { timeout: 10000 });
  await mob.locator("#lessonScenes li").nth(1).click();
  await mob.waitForSelector('#lessonForm .line[data-line="l03"]');
  await mob.tap("#lessonViewStage");
  const fit = await mob.evaluate(() => {
    const box = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
    return { scrollW: document.documentElement.scrollWidth, save: box("#save"), play: box("#lessonPlay"), stage: box("#stage"), chip: box('#lessonForm .line[data-line="l03"] .chip') };
  });
  assert.ok(fit.scrollW <= 390, `no sideways scroll (page ${fit.scrollW} px wide)`);
  for (const [k, b] of Object.entries(fit)) if (k !== "scrollW") assert.ok(b[0] >= 0 && b[2] <= 390, `${k} within the screen: ${b}`);
  assert.ok(fit.save[3] <= 120, `Lưu in the bar at the top: ${fit.save}`);
  assert.ok(fit.stage[2] - fit.stage[0] >= 360, `the 320×200 stage fills the width: ${fit.stage}`);
  await mob.locator('#lessonForm .line[data-line="l03"] input[placeholder="nghĩa tiếng Việt"]').fill("Bạn khỏe chứ, Tanu?");
  await mob.mouse.wheel(0, 1500); // far down the form: the bar stays
  assert.ok((await mob.locator("#save").boundingBox()).y >= 0, "the bar is sticky");
  await mob.tap("#save");
  await mob.waitForFunction(() => window.__lastLessonSave && !window.__lesson.saving, null, { timeout: 30000 });
  assert.ok((await mob.evaluate(() => window.__lastLessonSave)).saved);
  assert.equal(readStory().scenes[1].lines[1].vi, "Bạn khỏe chứ, Tanu?");
  await phone.close();
  ok(`on a 390 px phone: no sideways scroll, stage ${fit.stage[2] - fit.stage[0]} px wide, the bar's Lưu saves the lesson`);

  // 11. on the website (no server): a new lesson lives in the browser, survives a reload, saves there
  const site = serveFiles([["/labs/mascot-motion/", LABS], ["/", DIST]]);
  const SITE = await listen(site);
  const wctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const web = await wctx.newPage();
  watch(web);
  const downloads = [];
  web.on("download", (d) => downloads.push(d));
  await web.goto(`${SITE}/labs/mascot-motion/studio.html`);
  await web.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await web.click('.tabs button[data-tab="lesson"]');
  await web.click("#lessonNew");
  await web.fill("#lessonNewId", "web-lesson");
  await web.click("#lessonNewMake");
  await web.waitForFunction(() => window.__lesson && window.__lesson.id === "web-lesson" && window.__lesson.story);
  await web.locator('#lessonForm input.ja[data-line="l02"]').fill("おはよう、ピヨ！");
  await web.click("#lessonSave");
  await web.waitForFunction(() => /trình duyệt/.test(document.querySelector("#status").textContent));
  assert.equal(downloads.length, 0, "saved in the browser, not a download");
  await web.reload();
  await web.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await web.click('.tabs button[data-tab="lesson"]');
  await web.click('#lessonList li[data-id="web-lesson"]');
  await web.waitForFunction(() => window.__lesson.story && window.__lesson.id === "web-lesson");
  assert.equal(await web.evaluate(() => window.__lesson.story.scenes[1].lines[0].jaPlain), "おはよう、ピヨ！");
  assert.equal(await web.evaluate(() => document.querySelector("#lessonDirty").textContent), "", "saved: nothing pending");
  assert.match(await web.textContent('#lessonList li[data-id="web-lesson"]'), /máy này/);
  assert.ok(await web.locator("#lessonBlocks").isDisabled(), "📚 needs the server (lesson_cli.mjs runs the op)");
  await wctx.close();
  site.close();
  ok("website: a new lesson is kept in the browser, saved there and back after a reload");

  // 12. 📚 the block library: a ready-made scene (set, people, lines, cues, a tap game) with the roles recast
  const bctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  const lib = await bctx.newPage();
  watch(lib);
  await lib.goto(`${STUDIO}/studio.html`);
  await lib.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  await lib.click('.tabs button[data-tab="lesson"]');
  await lib.click(`#lessonList li[data-id="${ID}"]`);
  await lib.waitForFunction(() => window.__lesson.story && window.__lesson.story.scenes.length === 3, null, { timeout: 10000 });
  await lib.locator("#lessonScenes li").nth(1).click();
  const beforeIds = await lib.evaluate(() => window.__lesson.story.scenes.map((sc) => sc.id));
  await lib.click("#lessonBlocks");
  const bdlg = lib.locator("#lessonBlocksDlg");
  await bdlg.locator(".block-card").first().waitFor();
  const names = await lib.evaluate(() => Object.keys(window.__lessonBlocks));
  assert.deepEqual(await bdlg.locator(".block-card").evaluateAll((els) => els.map((e) => e.dataset.block)), names);
  assert.ok(names.length >= 6, `${names.length} blocks`);
  await lib.waitForFunction(() => [...document.querySelectorAll("#lessonBlocksDlg .block-card img")].every((i) => i.complete && i.naturalWidth >= 240));
  const card = bdlg.locator('.block-card[data-block="kaimono"]');
  // one character for both roles: refused, nothing inserted
  await card.locator('select[data-role="a"]').selectOption("neko");
  await card.getByRole("button", { name: "Chèn" }).click();
  await card.locator("small.hint", { hasText: "mỗi vai một nhân vật" }).waitFor();
  await card.locator('select[data-role="a"]').selectOption("piyo");
  await card.locator('select[data-role="b"]').selectOption("daifuku");
  await card.getByRole("button", { name: "Chèn" }).click();
  await lib.waitForFunction(() => window.__lastBlockInsert, null, { timeout: 30000 });
  const inserted = await lib.evaluate(() => window.__lastBlockInsert);
  const after = await lib.evaluate(() => ({ ids: window.__lesson.story.scenes.map((sc) => sc.id), at: window.__lesson.scene, sc: window.__lesson.story.scenes[2], dirty: document.querySelector("#lessonDirty").textContent }));
  assert.deepEqual(after.ids, [...beforeIds.slice(0, 2), ...inserted.scenes, ...beforeIds.slice(2)], "inserted after the scene chosen");
  assert.equal(after.at, 2, "the new scene is selected");
  assert.deepEqual(inserted.cast, { a: "piyo", b: "daifuku" });
  assert.deepEqual(Object.keys(after.sc.people).sort(), ["daifuku", "piyo"], "the roles recast: ピヨ buys, ダイフク sells");
  assert.deepEqual([...new Set(after.sc.lines.map((l) => l.voice))].sort(), ["daifuku", "piyo"]);
  assert.equal(after.sc.interaction.type, "tap");
  assert.deepEqual(after.sc.interaction.spots.map((sp) => sp.label), ["わたあめ"]);
  for (const id of [...after.sc.lines.map((l) => l.id), after.sc.interaction.doneLine.id]) assert.ok(inserted.needsVoice.includes(id), `${id} waits for 🔊`);
  assert.ok(inserted.quick.ok, (inserted.quick.issues || []).join("\n"));
  assert.ok(after.dirty, "a change to save");
  assert.equal(await bdlg.count(), 0, "the dialog closed");
  // the route refuses what it cannot do, with the reason
  const draftNow = await lib.evaluate(() => window.__lesson.story);
  const badRes = await fetch(`${STUDIO}/api/story/ops`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ story: draftNow, ops: [{ op: "insert_block", block: "nope" }] }) });
  const bad = { status: badRes.status, body: await badRes.json() };
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /block 'nope'.*kaimono/);
  await bctx.close();
  ok(`📚 library: ${names.length} blocks with pictures; お店 inserted as ${inserted.scenes.join(", ")} with ピヨ and ダイフク, its tap game and lines ready for 🔊`);

  assert.deepEqual(errors, [], errors.join("\n"));
  ok("no page errors");
  console.log(`\nSTUDIO AUTHORING E2E PASSED: ${passed} checks`);
} catch (e) {
  console.error(studio.log().split("\n").slice(-30).join("\n"));
  throw e;
} finally {
  await browser.close();
  studioProc.kill();
  appSrv.close();
  voicevox.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
