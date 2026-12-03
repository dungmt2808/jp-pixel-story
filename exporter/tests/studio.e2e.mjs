/**
 * タヌ Studio end to end (labs/mascot-motion/studio.html, website mode: a static server, no studio_server.py):
 *   - boots with no page errors, every motion of motions.json compiles;
 *   - edit a key, undo, redo;
 *   - motion cards: export (card + frames PNG + prompt), another AI's edited card pasted back, checked
 *     (structure, the motion's own checks on the drawn character, diff) and applied; a broken card is refused;
 *   - AI: a Gemini answer that fails a check goes back to the model and the repaired one is kept (Gemini is mocked);
 *   - sprite export writes the engine's meta.json and an Aseprite-style sheet JSON in one .zip.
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
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".wav": "audio/wav", ".jpg": "image/jpeg" };

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "studio.html";
  const file = path.join(LABS, rel);
  if (!file.startsWith(LABS) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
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
  page.on("dialog", (d) => d.accept());
  const downloads = [];
  page.on("download", (d) => downloads.push(d));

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

  await page.goto(`${base}/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  const st = await page.evaluate(() => ({ n: Object.keys(window.__studio.data).filter((k) => !k.startsWith("_")).length, bad: Object.entries(window.__studio.errors).filter(([, e]) => e.length).map(([k]) => k) }));
  assert.ok(st.n >= 20, "motions.json loaded");
  assert.deepEqual(st.bad, [], "every motion compiles");
  ok(`boots: ${st.n} motions, none with errors`);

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

  assert.deepEqual(errors, [], "no page errors");
  ok("no page errors");
} finally {
  await browser.close();
  server.close();
}
console.log(`\nSTUDIO E2E PASSED: ${passed} checks`);
