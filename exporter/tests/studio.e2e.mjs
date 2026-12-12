/**
 * タヌ Studio end to end (labs/mascot-motion/studio.html, website mode: a static server laid out like the site —
 * the app from web/dist at /, the studio at /labs/mascot-motion/ — no studio_server.py):
 *   - boots with no page errors, every motion of motions.json compiles;
 *   - edit a key, undo, redo (Ctrl+Z in a text box is the box's own undo);
 *   - rename a motion (its scenes follow; its own name in other letters is no rename), delete it, cut it shorter;
 *   - a guest character renamed (its scenes follow) or deleted (the question names them);
 *   - motion cards: export (card + frames PNG + prompt), another AI's edited card pasted back, checked
 *     (structure, the motion's own checks on the drawn character, diff) and applied; a broken card is refused;
 *   - AI: a Gemini answer that fails a check goes back to the model and the repaired one is kept (Gemini is mocked);
 *   - sprite export writes the engine's meta.json and an Aseprite-style sheet JSON in one .zip;
 *   - lesson tab (needs web/dist): open a lesson, a missing mascot action is flagged, the unsaved edit plays in the
 *     app (iframe ?preview=studio) with the studio's unsaved motions (same pose at the same time), story.json downloads
 *     with the file's own layout.
 *
 * Usage: node tests/studio.e2e.mjs        (PW_EXECUTABLE=/path/to/chromium for a browser of another Playwright)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LABS = path.resolve(__dirname, "../../labs/mascot-motion");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

const DIST = path.resolve(__dirname, "../../web/dist");
const HAS_APP = fs.existsSync(path.join(DIST, "index.html"));
// laid out like the website: the app (web/dist, when built) at /, the studio at /labs/mascot-motion/
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const inLabs = url.startsWith("/labs/mascot-motion/");
  const root = inLabs ? LABS : DIST;
  let rel = (inLabs ? url.slice("/labs/mascot-motion/".length) : url).replace(/^\/+/, "");
  if (!inLabs && !rel) rel = "index.html";
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined });
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
try {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  // confirm() answers: yes unless a step says otherwise (dialogs lists every question asked)
  let answer = () => true;
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); return answer(d.message()) ? d.accept() : d.dismiss(); });
  const downloads = [];
  page.on("download", (d) => downloads.push(d));
  const expectDialog = async (cond, ms = 5000) => { for (const t0 = Date.now(); !cond(); ) { if (Date.now() - t0 > ms) throw new Error("no question asked"); await new Promise((r) => setTimeout(r, 50)); } };

  // Gemini, mocked: the first answer breaks its own check (the paw cannot pass the top of the head), the repair is fine
  let geminiCalls = 0;
  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    geminiCalls++;
    const motion = {
      dur: 1, keys: [{ t: 0, armR: 0.2, eyes: "dot" }, { t: 0.5, armR: 2.9, eyes: "happy", ease: "back" }, { t: 1, armR: 0.2, ease: "inOut" }],
      checks: [{ at: 0.5, expect: geminiCalls === 1 ? "handR.y > top.y" : "handR.y > mouth.y", why: "the paw goes up" }],
    };
    const text = JSON.stringify({ name: "paw_up", motion });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
  });

  await page.goto(`${base}/labs/mascot-motion/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  const st = await page.evaluate(() => ({ n: Object.keys(window.__studio.data).filter((k) => !k.startsWith("_")).length, bad: Object.entries(window.__studio.errors).filter(([, e]) => e.length).map(([k]) => k) }));
  assert.ok(st.n >= 20, "motions.json loaded");
  assert.deepEqual(st.bad, [], "every motion compiles");
  ok(`boots: ${st.n} motions, none with errors`);

  // the village's static layers come from layer canvases (world.js layerOf) and the foreground grass draws a blade's
  // run of pixels as one rect: both only to draw faster (youbi-uta had gone over check_all's 2.5 ms a frame), never
  // other pixels — compared with the plain draw over cams, times of day, festival / full moon, on a CPU and a GPU canvas
  const px = await page.evaluate(async () => {
    const MM = await import(new URL("mm.js", location.href).href); // the page's own instance (one URL, one module)
    const mk = (wrf) => Object.assign(document.createElement("canvas"), { width: 320, height: 200 }).getContext("2d", wrf ? { willReadFrequently: true } : {});
    const same = (a, b) => { const A = a.getImageData(0, 0, 320, 200).data, B = b.getImageData(0, 0, 320, 200).data; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return false; return true; };
    const hash = MM.hash;
    const grass = (c, cam, t, tod) => { // the foreground as it was: one fillRect per grass pixel, then the leaf clumps
      const P = MM.palette(tod), fcam = cam * 1.3;
      for (let x = -2; x < 322; x += 2) {
        const wx = x + fcam, h = 4 + Math.floor(hash(Math.floor(wx / 2)) * 6), sway = Math.round(Math.sin(t * 2.2 + wx * 0.08) * 1.4);
        c.fillStyle = hash(Math.floor(wx / 2) * 3.7) > 0.5 ? P.grassD : P.grass;
        for (let k = 0; k < h; k++) c.fillRect(x + Math.round((sway * k) / h), 200 - k - 1, 1, 1);
      }
      for (let i = 0; i < 12; i++) {
        const x = i * 170 + 60 - fcam;
        if (x < -30 || x > 350) continue;
        const sway = Math.sin(t * 1.6 + i) * 1.5;
        MM.disc(c, x + sway, 202, 14, P.grassD, 9);
        MM.disc(c, x + 8 + sway, 201, 9, P.grass, 7);
      }
    };
    const bad = [];
    let n = 0;
    for (const wrf of [true, false]) for (const cam of [0, 37.5, 260, 430, 812.3]) for (const tod of [0, 0.15, 1, 1.6, 2]) for (const t of [0, 7.3]) {
      const state = cam === 260 ? { shake: 0, fruitsOn: [1, 1], matsuri: true, fullMoon: true } : { shake: 0, fruitsOn: [] };
      const plain = mk(wrf), layered = mk(wrf);
      MM.setWorldLayers(false);
      MM.drawWorld(plain, cam, t, tod, state);
      MM.setWorldLayers(true);
      for (let k = 0; k < 3; k++) MM.drawWorld(layered, cam, t, tod, state); // the 2nd paints the layers, the 3rd reuses them
      const g0 = mk(wrf), g1 = mk(wrf);
      grass(g0, cam, t + tod, tod);
      MM.drawForeground(g1, cam, t + tod, tod);
      n++;
      if (!same(plain, layered)) bad.push(`world cam ${cam} tod ${tod} t ${t}${wrf ? "" : " (GPU canvas)"}`);
      if (!same(g0, g1)) bad.push(`grass cam ${cam} tod ${tod} t ${t}`);
    }
    return { n, bad };
  });
  assert.deepEqual(px.bad, [], "the layer canvases and the merged grass draw the plain draw's pixels");
  ok(`the village from its layer canvases and the merged foreground grass: the same pixels in ${px.n} views`);

  // edit, undo, redo
  await page.click('#motionList li:has-text("count_up")');
  const keys = () => page.evaluate(() => window.__studio.data.count_up.keys.length);
  const k0 = await keys();
  await page.evaluate(() => { window.__studio.playing = false; window.__studio.t = 0.3; });
  await page.click("#addKey");
  assert.equal(await keys(), k0 + 1);
  await page.keyboard.press("Control+z");
  assert.equal(await keys(), k0);
  await page.keyboard.press("Control+Shift+z");
  assert.equal(await keys(), k0 + 1);
  await page.keyboard.press("Control+z");
  ok("add a key, undo, redo");

  // a motion renamed to its own name in other letters stays itself (it used to become a copy, count_up_2)
  const named = () => page.evaluate(() => Object.keys(window.__studio.data).filter((k) => k.startsWith("count_up")));
  const nameBox = "#motionCard .form input[type=text]";
  await page.click("#addKey");
  assert.equal(await keys(), k0 + 1);
  await page.click(nameBox);
  await page.keyboard.type("x");
  await page.keyboard.press("Control+z");
  assert.equal(await keys(), k0 + 1, "Ctrl+Z in a text box undoes the typing there, not the last edit");
  await page.fill(nameBox, "Count_Up ");
  await page.press(nameBox, "Tab");
  assert.deepEqual(await named(), ["count_up"]);
  assert.equal(await page.inputValue(nameBox), "count_up");
  await page.focus("#addKey");
  await page.keyboard.press("Control+z");
  assert.equal(await keys(), k0, "outside a text box Ctrl+Z is the studio's undo");
  ok("renaming a motion to its own name (other case, a space) changes nothing; Ctrl+Z in a text box is the box's own");

  // a shorter motion with "giãn key" off is cut: the same pose at the new end, no keys piled up there
  const cut = await page.evaluate(() => { const m = window.__studio.data.count_up; return { dur: m.dur, t: Math.round(m.dur * 0.55 * 100) / 100 }; });
  const poseAt = (t) => page.evaluate(async (t) => { const MM = await import(new URL("mm.js", location.href).href); const p = MM.playKeys(MM.MOTIONS.count_up, t); return Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "number")); }, t);
  const want = await poseAt(cut.t);
  await page.uncheck("#stretchKeys");
  await page.fill("#motionCard .form input[type=number] >> nth=0", String(cut.t));
  await page.press("#motionCard .form input[type=number] >> nth=0", "Tab");
  const after = await page.evaluate(() => window.__studio.data.count_up);
  assert.equal(after.dur, cut.t);
  const ts = after.keys.map((q) => q.t);
  assert.ok(ts.every((t, i) => i === 0 || t > ts[i - 1]), `keys one after another: ${ts}`);
  assert.equal(ts[ts.length - 1], cut.t, "a key at the cut");
  const got = await poseAt(cut.t);
  for (const [f, v] of Object.entries(want)) if (f in got) assert.ok(Math.abs(got[f] - v) < 0.002, `${f} at the cut: ${got[f]} vs ${v}`);
  await page.focus("#addKey");
  await page.keyboard.press("Control+z");
  assert.equal(await page.evaluate(() => window.__studio.data.count_up.dur), cut.dur, "undone");
  ok("a shorter motion without \"giãn key\" is cut: same pose at the new end, no keys piled up");

  // rename a motion a scene casts: the card and the scene follow; delete it: another motion is shown (both threw before)
  await page.click('#motionCard button:has-text("Nhân bản")');
  await page.waitForFunction(() => window.__studio.sel.name === "count_up_copy");
  await page.evaluate(() => { window.__studio.scenes.scenes.e2e_mv = { set: "village", params: {}, actors: [{ who: "tanu", action: "count_up_copy", x: 120, y: 160, s: 1.4, facing: 1 }] }; });
  await page.fill(nameBox, "Count Twice");
  await page.press(nameBox, "Tab");
  await page.waitForFunction(() => window.__studio.sel.name === "count_twice");
  assert.equal(await page.evaluate(() => window.__studio.scenes.scenes.e2e_mv.actors[0].action), "count_twice", "the scene follows the new name");
  assert.equal(await page.inputValue(nameBox), "count_twice", "the card shows the renamed motion");
  dialogs.length = 0;
  await page.click('#motionCard button.danger:has-text("Xoá")');
  await page.waitForFunction(() => !window.__studio.data.count_twice);
  assert.match(dialogs[0] || "", /scenes\.json: e2e_mv/, "the delete question names the scene");
  assert.ok(await page.evaluate(() => { const S = window.__studio; return !!(S.sel && S.data[S.sel.name]); }), "another motion is shown");
  await page.evaluate(() => { delete window.__studio.scenes.scenes.e2e_mv; });
  assert.deepEqual(errors, [], "no page error while renaming / deleting");
  await page.click('#motionList li:has-text("count_up")');
  ok("rename a motion: the card and its scenes follow; delete it: the next one is shown, no page error");

  // a guest character: renamed, the scenes that cast it follow; deleted, the question names those scenes
  await page.click('.tabs button[data-tab="char"]');
  await page.click("#newBiped");
  const guest = await page.evaluate(() => window.__studio.charSel);
  assert.ok(guest && guest !== "neko", "+ 2 chân makes a guest");
  await page.evaluate((g) => { const S = window.__studio; S.scenes.scenes.e2e_guest = { set: "village", params: {}, actors: [{ who: g, action: "idle", x: 120, y: 160, s: 1.4, facing: 1 }] }; }, guest);
  await page.fill('#charCard .form input[type=text] >> nth=0', "Mimi Neko");
  await page.press('#charCard .form input[type=text] >> nth=0', "Tab");
  await page.waitForFunction(() => window.__studio.charSel === "mimi_neko");
  const who = await page.evaluate(() => window.__studio.scenes.scenes.e2e_guest.actors[0].who);
  assert.equal(who, "mimi_neko", "the scene casts the renamed guest, not a dead key (drawn as タヌ)");
  assert.ok(await page.evaluate(() => window.__studio.dirty.has("scenes.json")), "scenes.json is to be saved");
  dialogs.length = 0;
  answer = () => false;
  await page.click('#charCard button.danger:has-text("Xoá")');
  await expectDialog(() => dialogs.length > 0);
  assert.match(dialogs[0], /scenes\.json: e2e_guest/, "the delete question names the scene that casts it");
  assert.ok(await page.evaluate(() => !!window.__studio.chars.guests.mimi_neko), "answered no: kept");
  answer = () => true;
  await page.click('#charCard button.danger:has-text("Xoá")');
  await page.waitForFunction(() => !window.__studio.chars.guests.mimi_neko);
  await page.evaluate(() => { delete window.__studio.scenes.scenes.e2e_guest; });
  await page.click('.tabs button[data-tab="motion"]');
  ok("a guest renamed: its scenes follow; deleted: the question lists them first");

  // export a card for another AI
  downloads.length = 0;
  await page.fill("#cardRequest", "giơ tay cao hơn");
  await page.click("#cardExport");
  await page.waitForFunction(() => window.__lastCard, null, { timeout: 10000 });
  await page.waitForTimeout(800);
  const names = downloads.map((d) => d.suggestedFilename()).sort();
  assert.deepEqual(names, ["count_up.frames.png", "count_up.motion.json", "count_up.prompt.md"]);
  const cardPath = await downloads.find((d) => d.suggestedFilename().endsWith(".motion.json")).path();
  const card = JSON.parse(fs.readFileSync(cardPath, "utf8"));
  assert.equal(card.format, "tanu-motion/1");
  assert.ok(card.timeline.length >= 3 && card.guide.fields.armR && card.guide.body.tanu);
  const prompt = fs.readFileSync(await downloads.find((d) => d.suggestedFilename().endsWith(".prompt.md")).path(), "utf8");
  assert.ok(prompt.includes("giơ tay cao hơn"));
  const png = fs.readFileSync(await downloads.find((d) => d.suggestedFilename().endsWith(".png")).path());
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  ok("export card + frames PNG + prompt");

  // the other AI's answer: higher paw, its own checks; pasted back, checked, applied
  card.motion.keys[1].armR = 3.1;
  card.motion.checks = [{ at: 0.18, expect: "handR.y > mouth.y", why: "paw above the mouth" }, { at: "all", expect: "hop == 0" }];
  await page.fill("#cardPaste", JSON.stringify(card));
  await page.click("#cardCheck");
  let res = await page.evaluate(() => window.__lastCardCheck);
  assert.ok(res.ok, `card should pass: ${res.problems.join("; ")}`);
  assert.ok(res.diff.some((d) => d.includes("armR 2.85 → 3.1")), res.diff.join(" | "));
  await page.click("#cardApply");
  const applied = await page.evaluate(() => window.__studio.data.count_up);
  assert.equal(applied.keys[1].armR, 3.1);
  assert.equal(applied.checks.length, 2);
  const checkText = await page.textContent("#checkCard");
  assert.ok(checkText.includes("✓ handR.y > mouth.y"), checkText);
  ok("import an edited card: checks pass, diff shown, applied, checks listed under Kiểm tra");

  // a broken answer: refused with its reasons
  card.motion.checks.push({ at: 0.18, expect: "handR.y > top.y", why: "above the head" });
  await page.fill("#cardPaste", JSON.stringify(card));
  await page.click("#cardCheck");
  res = await page.evaluate(() => window.__lastCardCheck);
  assert.ok(!res.ok && res.problems.some((p) => p.includes("handR.y > top.y")), res.problems.join("; "));
  ok("a card whose check fails on the drawn character is flagged");

  // AI with the viewer's key (mocked Gemini): the failed check goes back, the repaired motion is kept
  await page.fill(".ai-key input[type=password] >> nth=0", "AIzaTESTTESTTESTTESTTESTTEST");
  await page.click(".ai-key button >> nth=0");
  await page.fill("#aiText", "giơ tay lên");
  await page.selectOption("#aiN", "1");
  await page.click("#aiGo");
  await page.waitForFunction(() => document.querySelector("#aiOut .ai-card"), null, { timeout: 20000 });
  const cardText = await page.textContent("#aiOut");
  assert.equal(geminiCalls, 2, "one repair round");
  assert.ok(cardText.includes("sửa 1 vòng"), cardText);
  assert.ok(!/✗|outside/.test(cardText), cardText);
  ok("AI repair loop: a failing check goes back to the model, the fixed answer is kept");

  // sprite export: meta.json for the engine + Aseprite JSON, one zip on the website
  downloads.length = 0;
  await page.selectOption("#exMode", "clips");
  await page.click("#export");
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  const zips = downloads.filter((d) => d.suggestedFilename().endsWith(".zip"));
  assert.equal(zips.length, 1, `one zip (got ${downloads.map((d) => d.suggestedFilename()).join(", ")})`);
  const zip = fs.readFileSync(await zips[0].path());
  const listed = [];
  for (let i = 0; i + 30 < zip.length; i++) if (zip.readUInt32LE(i) === 0x04034b50) { const n = zip.readUInt16LE(i + 26); listed.push(zip.subarray(i + 30, i + 30 + n).toString()); }
  for (const f of ["spritesheet.png", "meta.json", "aseprite.json", "preview.gif"]) assert.ok(listed.includes(f), `${f} in the zip (${listed.join(", ")})`);
  const ase = await page.evaluate(() => window.__lastExport.aseprite);
  assert.ok(Array.isArray(ase.frames) && ase.meta.frameTags.some((t) => t.name === "count_up"));
  ok("sprite export: one zip with spritesheet.png, meta.json, aseprite.json, preview.gif");

  // lesson tab, laid out like the website (app at /, studio at /labs/mascot-motion/): open お月見, a broken mascot
  // action is flagged on the scene, the fixed edit plays UNSAVED in the app (iframe ?preview=studio), story.json saved
  if (HAS_APP) {
    await page.click('.tabs button[data-tab="lesson"]');
    await page.waitForSelector('#lessonList li:has-text("お月見")', { timeout: 10000 });
    await page.click('#lessonList li:has-text("お月見")');
    await page.waitForFunction(() => window.__lesson && window.__lesson.id === "tsukimi");
    await page.click("#lessonScenes li >> nth=1"); // engawa_count (scene 0 is the title screen)
    const scene = JSON.parse(await page.inputValue("#lessonJson"));
    assert.equal(scene.id, "engawa_count");
    const mascot = Object.keys(scene.people).find((k) => String(scene.people[k].kind).startsWith("mascot:"));
    const pose0 = scene.people[mascot].pose;
    scene.people[mascot].pose = "wavee";
    await page.fill("#lessonJson", JSON.stringify(scene, null, 1));
    await page.click("#lessonCheck");
    let chk = await page.evaluate(() => window.__lastLessonCheck);
    assert.ok(chk.quick.issues.some((m) => m.includes("'wavee'")), JSON.stringify(chk));
    assert.ok(await page.isVisible('#lessonScenes li.on .tag.bad'), "the scene is marked");
    if (pose0 === undefined) delete scene.people[mascot].pose; else scene.people[mascot].pose = pose0;
    // a motion edited (count_up, which piyo plays on line 0) and one added (e2e_hop) in the studio, NOT saved:
    // the lesson check knows the new one and the preview plays both as they are in the studio now
    await page.evaluate(() => {
      const api = window.__studioApi, ST = window.__studio;
      api.edit("motions.json", null, () => {
        ST.data.count_up.keys[2].armR = -1.1;
        ST.data.e2e_hop = { dur: 0.6, base: "sit", keys: [{ t: 0, hop: 0, armL: 0.4 }, { t: 0.3, hop: 5, armL: 2.2 }, { t: 0.6, hop: 0, armL: 0.4 }] };
      });
      api.compile("count_up");
      api.compile("e2e_hop");
    });
    scene.cues[0].people[0].do = "e2e_hop";
    scene.lines[0].jaRuby = "お{団子|だんご}をスタジオで{並|なら}べよう！";
    scene.lines[0].jaPlain = "お団子をスタジオで並べよう！";
    await page.fill("#lessonJson", JSON.stringify(scene, null, 1));
    await page.click("#lessonCheck");
    chk = await page.evaluate(() => window.__lastLessonCheck);
    // the words of a voiced line changed: its clip still says the old ones (flagged; the preview plays it silent)
    const changed = `engawa_count/${scene.lines[0].id}`;
    assert.deepEqual(chk.quick.issues.map((m) => m.split(":")[0]), [`[Audio cũ] ${changed}`], chk.quick.issues.join(" | "));
    ok("lesson tab: open お月見, a missing mascot action is flagged on its scene, the fix passes; changed words flag the old clip");

    await page.click("#lessonPlay");
    await page.waitForFunction(() => window.__lessonPreviewSent >= 1, null, { timeout: 20000 });
    const app = page.frameLocator("#lessonFrame");
    await app.getByText("スタジオ").first().waitFor({ timeout: 20000 });
    assert.deepEqual(await page.evaluate(() => window.__lessonPreviewStale), [changed], "the changed line plays without its old clip");
    ok("lesson tab: the unsaved edit plays in the app (iframe ?preview=studio), the changed line without its old clip");
    // the app's registry plays the studio's motions (not the motions.json it was built with): same pose at the same time
    const frame = page.frames().find((f) => f.url().includes("preview=studio"));
    await frame.waitForFunction(() => typeof window.__JP_MASCOT_PROBE__ === "function");
    const studioPose = await page.evaluate(async () => {
      const MM = await import(new URL("mm.js", location.href).href);
      const pose = (a, t) => { const m = MM.makeMascot("tanu", 0, 0, { action: a }); return { ...MM.ACT[a](t, m) }; };
      return { count: pose("count_up", 0.5), hop: pose("e2e_hop", 0.3) };
    });
    const appPose = await frame.evaluate(() => ({ count: window.__JP_MASCOT_PROBE__("count_up", 0.5), hop: window.__JP_MASCOT_PROBE__("e2e_hop", 0.3) }));
    assert.ok(appPose.hop, "the motion added in the studio is known to the preview");
    for (const k of ["armR", "headTilt", "sq"]) assert.ok(Math.abs(appPose.count[k] - studioPose.count[k]) < 1e-6, `count_up.${k}: app ${appPose.count[k]} vs studio ${studioPose.count[k]}`);
    assert.ok(appPose.count.armR < 0.5, `the edited count_up (armR → -1.1) plays, not the bundled one: ${appPose.count.armR}`);
    for (const k of ["hop", "armL"]) assert.ok(Math.abs(appPose.hop[k] - studioPose.hop[k]) < 1e-6, `e2e_hop.${k}: app ${appPose.hop[k]} vs studio ${studioPose.hop[k]}`);
    ok("lesson tab: the preview plays the studio's unsaved motions (edited count_up, new e2e_hop) pose for pose");

    downloads.length = 0;
    await page.click("#lessonSave");
    await page.waitForTimeout(600);
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].suggestedFilename(), "story.json");
    const saved = fs.readFileSync(await downloads[0].path(), "utf8");
    assert.ok(saved.startsWith('{\n "id": "tsukimi"'), "keeps the file's 1-space indent");
    assert.equal(JSON.parse(saved).scenes[1].lines[0].jaPlain, "お団子をスタジオで並べよう！");
    assert.match(await page.textContent("#lessonDirty"), /đã tải story\.json/, "downloaded, not claimed saved to the repository");
    ok("lesson tab (website): Lưu bài downloads story.json with the edit, same layout");

    // drafts: an edit survives clicking the open lesson (kept when the reload is refused) and a page reload
    const editScene = async (p, marker, fn) => {
      const sc = JSON.parse(await p.inputValue("#lessonJson"));
      fn(sc);
      await p.fill("#lessonJson", JSON.stringify(sc, null, 1));
      await p.waitForFunction((m) => JSON.stringify(window.__lesson.story).includes(m), marker);
    };
    await editScene(page, "nháp còn đây", (sc) => { sc.lines[0].vi = "nháp còn đây"; });
    answer = (m) => !m.includes("Tải lại bản trên đĩa");
    await page.click('#lessonList li:has-text("お月見")');
    await page.waitForTimeout(300);
    assert.ok(dialogs.some((m) => m.includes("Tải lại bản trên đĩa")), "clicking the open lesson asks before throwing edits away");
    assert.ok(await page.evaluate(() => JSON.stringify(window.__lesson.story).includes("nháp còn đây")), "the edit is still there");
    answer = () => true;
    // a draft per lesson AND per tab (studio.lessonDraft.<id>.<tab>): a reload is a new tab, offered the old one
    await page.waitForFunction(() => Object.keys(localStorage).includes(window.__studioDraftKey("tsukimi")));
    await page.reload();
    await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
    await page.click('.tabs button[data-tab="lesson"]');
    await page.waitForSelector('#lessonList li:has-text("お月見")', { timeout: 10000 });
    dialogs.length = 0;
    await page.click('#lessonList li:has-text("お月見")');
    await page.waitForFunction(() => window.__lesson && window.__lesson.id === "tsukimi");
    assert.ok(dialogs.some((m) => m.includes("bản nháp chưa lưu")), dialogs.join(" | "));
    const back = await page.evaluate(() => ({ scene: window.__lesson.scene, vi: window.__lesson.story.scenes[1].lines[0].vi, dirty: document.querySelector("#lessonDirty").textContent }));
    assert.deepEqual(back, { scene: 1, vi: "nháp còn đây", dirty: "● chưa lưu" });
    ok("lesson drafts: an unsaved edit survives clicking the open lesson and a page reload (restored on open)");

    // a broken shape (lines as an object) and half-typed JSON: red, on the scene, never the last green result
    const good = await page.inputValue("#lessonJson");
    const broken = JSON.parse(good);
    broken.lines = { 0: broken.lines[0] };
    await page.fill("#lessonJson", JSON.stringify(broken, null, 1));
    await page.waitForFunction(() => window.__lesson.quick && window.__lesson.quick.issues.some((m) => m.startsWith("[Cấu trúc]")));
    const shape = await page.evaluate(() => ({ first: document.querySelector("#lessonOut > div").className, issues: window.__lesson.quick.issues, marked: !!document.querySelector("#lessonScenes li.on .tag.bad") }));
    assert.equal(shape.first, "bad", JSON.stringify(shape));
    assert.ok(shape.issues.some((m) => m.startsWith("[Cấu trúc] engawa_count/lines: phải là mảng")), shape.issues.join(" | "));
    assert.ok(shape.marked, "the scene is marked");
    await page.fill("#lessonJson", good.replace(/\}\s*$/, ""));
    await page.waitForFunction(() => !!window.__lesson.parseErr);
    const typing = await page.evaluate(() => ({ text: document.querySelector("#lessonOut").textContent, green: [...document.querySelectorAll("#lessonOut > div")].some((d) => d.className === "ok") }));
    assert.ok(typing.text.includes("JSON của cảnh đang lỗi") && !typing.green, JSON.stringify(typing));
    await page.fill("#lessonJson", good);
    await page.waitForFunction(() => !window.__lesson.parseErr && !window.__lesson.quick.issues.some((m) => m.startsWith("[Cấu trúc]")));
    ok("lesson check: a broken shape and half-typed JSON are red on their scene, never a stale green or a crash");

    // studio_server.py, mocked: what is saved is what was SENT (an edit typed during the save stays unsaved), and a
    // story.json changed on disk since it was opened is not overwritten without asking (409 + where it changed)
    const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const sp = await sctx.newPage();
    sp.on("pageerror", (e) => errors.push(`server mode: ${e.message}`));
    let sAnswer = () => true;
    const sDialogs = [];
    sp.on("dialog", (d) => { sDialogs.push(d.message()); return sAnswer(d.message()) ? d.accept() : d.dismiss(); });
    const diskStory = JSON.parse(fs.readFileSync(path.join(DIST, "stories/tsukimi/story.json"), "utf8"));
    const puts = [];
    let release = null, putReply = null;
    await sp.route(/\/labs\/mascot-motion\/api\//, async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (u.pathname.endsWith("/api/status")) return json(200, { ok: true, ai: false, models: [] });
      if (u.pathname.endsWith("/api/stories")) return json(200, { stories: [{ id: "tsukimi", titleJa: "お月見", scenes: diskStory.scenes.length }] });
      if (u.pathname.endsWith("/api/story") && req.method() === "GET") return json(200, { story: diskStory, indent: 1, generator: null, version: "v1" });
      if (u.pathname.endsWith("/api/story") && req.method() === "PUT") {
        puts.push(JSON.parse(req.postData()));
        const [status, body] = await putReply(puts.length);
        return json(status, body);
      }
      if (u.pathname.endsWith("/api/palettes")) return json(200, { palettes: [] });
      return json(200, {});
    });
    await sp.goto(`${base}/labs/mascot-motion/studio.html`);
    await sp.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
    assert.ok(await sp.evaluate(() => window.__studio.server), "server mode (mocked)");
    await sp.click('.tabs button[data-tab="lesson"]');
    await sp.click('#lessonList li:has-text("お月見")');
    await sp.waitForFunction(() => window.__lesson && window.__lesson.id === "tsukimi" && window.__lesson.version === "v1");
    await editScene(sp, "sửa lần một", (sc) => { sc.lines[0].vi = "sửa lần một"; });
    const saved1 = { saved: true, ok: true, issues: [], warnings: [], path: "web/public/stories/tsukimi/story.json", version: "v2" };
    putReply = () => new Promise((r) => { release = () => r([200, saved1]); });
    await sp.click("#lessonSave");
    await sp.waitForFunction(() => window.__lesson.saving === true);
    while (!release) await sp.waitForTimeout(50);
    await editScene(sp, "gõ trong lúc lưu", (sc) => { sc.lines[0].vi = "gõ trong lúc lưu"; });
    release();
    await sp.waitForFunction(() => window.__lesson.saving === false);
    assert.equal(puts[0].baseVersion, "v1");
    assert.equal(puts[0].story.scenes[0].lines[0].vi, "sửa lần một", "the save carries the story as it was when Lưu was pressed");
    const after = await sp.evaluate(() => ({ version: window.__lesson.version, dirty: document.querySelector("#lessonDirty").textContent, draft: localStorage.getItem(window.__studioDraftKey("tsukimi")) || "" }));
    assert.equal(after.version, "v2");
    assert.equal(after.dirty, "● chưa lưu", "an edit typed during the save is not reported as saved");
    assert.ok(after.draft.includes("gõ trong lúc lưu"), "...and it stays in the draft");
    ok("lesson save (server): saved = what was sent; an edit typed during the save stays unsaved and drafted");

    const onDisk = JSON.parse(JSON.stringify(diskStory));
    onDisk.scenes[0].lines[0].vi = "build_story.py đổi câu này";
    putReply = (n) => Promise.resolve(n === 2 || n === 3 ? [409, { conflict: true, saved: false, version: "v3", story: onDisk, error: "changed on disk" }] : [200, { ...saved1, version: "v4" }]);
    sAnswer = () => false; // neither overwrite nor take the disk version
    await sp.click("#lessonSave");
    await sp.waitForFunction(() => window.__lastLessonSave && window.__lastLessonSave.conflict && !window.__lesson.saving);
    assert.equal(puts.length, 2, "no overwrite without asking");
    assert.equal(puts[1].baseVersion, "v2");
    const conflict = await sp.evaluate(() => window.__lastLessonConflict);
    assert.ok(conflict.onDisk.some((x) => /^scenes\[0 [^\]]+\]\.lines\[0\]\.vi$/.test(x)), JSON.stringify(conflict));
    assert.ok(sDialogs.some((m) => m.includes("trên đĩa đã đổi")), sDialogs.join(" | "));
    assert.equal(await sp.textContent("#lessonDirty"), "● chưa lưu");
    sAnswer = (m) => m.includes("trên đĩa đã đổi"); // overwrite
    await sp.click("#lessonSave");
    await sp.waitForFunction(() => window.__lesson.version === "v4" && !window.__lesson.saving);
    assert.equal(puts.length, 4, "the overwrite is a second request");
    assert.equal(puts[3].overwrite, true);
    const done = await sp.evaluate(() => ({ dirty: document.querySelector("#lessonDirty").textContent, draft: localStorage.getItem(window.__studioDraftKey("tsukimi")) }));
    assert.deepEqual(done, { dirty: "", draft: null });
    ok("lesson save (server): a story.json changed on disk is not overwritten without asking (409, where it changed)");
    await sctx.close();
  } else {
    console.log("  - lesson tab skipped: build the app first (cd web && npm run build)");
  }

  assert.deepEqual(errors, [], "no page errors");
  ok("no page errors");
} finally {
  await browser.close();
  server.close();
}
console.log(`\nSTUDIO E2E PASSED: ${passed} checks`);
