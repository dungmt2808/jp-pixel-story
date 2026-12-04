/**
 * The site as it ships (`cd web && npm run build:site`), as GitHub Pages serves it: under /jp-pixel-story/.
 *   - the home page loads with no missing file (the mascot shelf's thumbnails come from labs/ in the build);
 *   - "Mở Studio" opens a working タヌ Studio (not the library's index.html, as `npm run dev` used to serve);
 *   - an episode page plays its MP3s (the build turned the WAVs into MP3s, nothing still asks for a .wav);
 *   - `vite preview` serves labs/ as files: the Studio, a real 404 for a missing one (no SPA fallback).
 *
 * Usage: node tests/site.e2e.mjs   (needs web/dist from npm run build:site; PW_EXECUTABLE=/path/to/chromium)
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DIST, REPO, freePort, listen, needSite, serveFiles } from "./studio_harness.mjs";

needSite();
const BASE = "/jp-pixel-story/";
const srv = serveFiles([[BASE, DIST]]);
const ORIGIN = await listen(srv);
const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined });
let passed = 0;
const ok = (name) => {
  passed++;
  console.log(`  ✓ ${name}`);
};
let preview = null;

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const bad = [];
  page.on("response", (r) => {
    // the Studio asks api/status to find studio_server.py; on the website there is none (browser mode)
    if (r.status() >= 400 && r.url().startsWith(ORIGIN) && !/\/labs\/mascot-motion\/api\//.test(r.url())) bad.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on("pageerror", (e) => bad.push(`pageerror: ${e.message}`));

  // 1. the home page under /jp-pixel-story/
  await page.goto(`${ORIGIN}${BASE}`);
  const studioLink = page.locator("a.washi-btn-play", { hasText: "Mở Studio" }).first();
  await studioLink.waitFor({ timeout: 20000 });
  await page.waitForLoadState("networkidle");
  assert.deepEqual(bad, [], `home page: ${bad.join(", ")}`);
  ok("home page under /jp-pixel-story/: no missing file (labs thumbnails included)");

  // 2. Mở Studio
  await studioLink.click();
  await page.waitForURL(`**${BASE}labs/mascot-motion/studio.html`);
  await page.waitForFunction(() => window.__studioReady === true, null, { timeout: 20000 });
  assert.equal(await page.title(), "タヌ Studio");
  const app = await page.inputValue("#lessonApp");
  assert.equal(new URL(app, page.url()).pathname, BASE, `the Studio's app address is the site: ${app}`);
  assert.deepEqual(bad, [], `Studio: ${bad.join(", ")}`);
  ok(`"Mở Studio" opens タヌ Studio (ready, app address ${app} → ${BASE})`);

  // 3. an episode page asks for MP3s only, and gets them
  const audio = [];
  page.on("request", (rq) => {
    if (/\/audio\//.test(rq.url())) audio.push(new URL(rq.url()).pathname);
  });
  await page.goto(`${ORIGIN}${BASE}labs/mascot-motion/tsukimi.html`);
  await page.waitForLoadState("networkidle");
  await page.mouse.click(640, 400); // a first tap starts the sound
  await page.waitForTimeout(1500);
  assert.ok(!audio.some((u) => u.endsWith(".wav")), `no .wav asked for: ${audio.filter((u) => u.endsWith(".wav")).join(", ")}`);
  assert.deepEqual(bad, [], `episode: ${bad.join(", ")}`);
  const wavLeft = fs.readdirSync(path.join(DIST, "labs/mascot-motion/audio")).filter((f) => f.endsWith(".wav"));
  assert.deepEqual(wavLeft, [], "the build turned every WAV into an MP3");
  ok(`episode page: ${audio.length} audio request(s), all MP3, none missing`);
  await ctx.close();

  // 4. vite preview: labs/ as files, a real 404 for a missing one
  const port = await freePort();
  preview = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { cwd: path.join(REPO, "web"), stdio: "ignore" });
  const P = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${P}/`)).ok) break;
    } catch {
      /* starting */
    }
    if (i > 100) throw new Error("vite preview did not start");
    await new Promise((r) => setTimeout(r, 200));
  }
  const studio = await fetch(`${P}/labs/mascot-motion/studio.html`);
  const body = await studio.text();
  assert.equal(studio.status, 200);
  assert.ok(body.includes("studio.js") && body.includes("<title>タヌ Studio</title>"), "vite preview serves the Studio, not the library");
  assert.equal((await fetch(`${P}/labs/mascot-motion/nope.html`)).status, 404, "a missing labs file is a 404");
  assert.equal((await fetch(`${P}/?story=tsukimi`)).status, 200);
  ok("vite preview: /labs/mascot-motion/studio.html is the Studio, a missing labs file is a 404");

  console.log(`\nSITE E2E PASSED: ${passed} checks`);
} finally {
  await browser.close();
  srv.close();
  if (preview) preview.kill();
}
