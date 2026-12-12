/**
 * <jp-lesson> (web/public/embed/jp-lesson.js): a lesson on someone else's page — a blog on another origin, whose
 * server sends no CORS headers — played by the site's player in a frame, start to end:
 *   1. a package on the blog's own site: fetched by the element, sent to the player (`?package=message`), played to
 *      the end by autoplay; the page hears loaded / scene / done as DOM events (an LMS marks the lesson done)
 *   2. a package on the player's site: the player opens it itself (`?package=<url>`)
 *   3. a lesson of the site (`story=`), 9:16 shaped like a phone video
 *   4. a package that is not there: jp-lesson-error with the reason, shown in the element
 *   5. a message that is not from the element's own frame changes nothing
 *
 * Usage: node tests/embed.e2e.mjs   (needs web/dist: cd web && npm run build; uv or python3 with the server's packages)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { DIST, REPO, listen, needDist, serveFiles } from "./studio_harness.mjs";

needDist();
const ID = "yo-hisashiburi";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "embed-e2e-"));
const zip = path.join(tmp, `${ID}.lesson.zip`);
const py = spawnSync("uv", ["--version"]).status === 0 ? ["uv", "run", "python"] : ["python3"];
const built = spawnSync(py[0], [...py.slice(1), "lesson_package.py", "build", ID, "--out", zip], { cwd: path.join(REPO, "mcp-server"), encoding: "utf8" });
assert.equal(built.status, 0, `lesson_package.py build: ${built.stderr || built.stdout}`);

// the player: the site as GitHub Pages serves it, + a package kept on the same site
const BASE = "/jp-pixel-story/";
const player = serveFiles([[`${BASE}pkg/`, tmp], [BASE, DIST]]);
const PLAYER = await listen(player);

// the blog: another origin, plain files, NO Access-Control-Allow-Origin (the player could not fetch its package)
const SCRIPT = `${PLAYER}${BASE}embed/jp-lesson.js`;
const LISTEN = `<script>window.__ev = []; for (const t of ["loaded", "scene", "done", "error"]) document.addEventListener("jp-lesson-" + t, (e) => window.__ev.push({ type: t, id: e.target.id, detail: e.detail }));</script>`;
const PAGES = {
  "/post.html": `<!doctype html><meta charset="utf-8"><title>Blog</title>${LISTEN}<h1>Bài 1</h1>
    <script src="${SCRIPT}"></script>
    <div style="width: 720px"><jp-lesson id="own" src="files/${ID}.lesson.zip" autoplay></jp-lesson></div>`,
  "/more.html": `<!doctype html><meta charset="utf-8"><title>Blog</title>${LISTEN}
    <script src="${SCRIPT}"></script>
    <div style="width: 640px"><jp-lesson id="same" src="${PLAYER}${BASE}pkg/${ID}.lesson.zip"></jp-lesson></div>
    <div style="width: 360px"><jp-lesson id="site" story="${ID}" aspect="9:16"></jp-lesson></div>
    <div style="width: 480px"><jp-lesson id="gone" src="files/nope.lesson.zip"></jp-lesson></div>`,
};
const blog = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  if (PAGES[url]) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(PAGES[url]);
  }
  if (url === `/files/${ID}.lesson.zip`) {
    res.writeHead(200, { "Content-Type": "application/zip" });
    return fs.createReadStream(zip).pipe(res);
  }
  res.writeHead(404);
  res.end();
});
const BLOG = (await listen(blog)).replace("127.0.0.1", "localhost"); // another origin than the player's

const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };
const errors = [];
const watch = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|play\(\)|NotAllowedError/.test(m.text())) errors.push(m.text()); });
};
const events = (page, id) => page.evaluate((i) => window.__ev.filter((e) => e.id === i), id);
const frameSrc = (page, id) => page.evaluate((i) => document.getElementById(i).shadowRoot.querySelector("iframe").src, id);

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  watch(page);

  // 1. the blog's own package, sent to the player, played to the end
  await page.goto(`${BLOG}/post.html`);
  const src = new URL(await frameSrc(page, "own"));
  assert.equal(src.origin, PLAYER, "the player of the script's site");
  assert.equal(src.searchParams.get("package"), "message", "a package the player cannot fetch is sent to it");
  assert.equal(src.searchParams.get("embed"), "1");
  assert.equal(src.searchParams.get("autoplay"), "true");
  const probe = await ctx.newPage(); // its CORS console error is the point, not a page error
  await probe.goto(`${BLOG}/post.html`);
  const corsBlocked = await probe.evaluate(async (u) => { try { await fetch(u); return false; } catch { return true; } }, `${BLOG}/files/${ID}.lesson.zip`.replace("localhost", "127.0.0.1"));
  await probe.close();
  assert.ok(corsBlocked, "the blog sends no CORS headers: only the element (same origin as the blog) can fetch its package");
  await page.waitForFunction(() => window.__ev.some((e) => e.id === "own" && e.type === "loaded"), null, { timeout: 30000 });
  const loaded = (await events(page, "own")).find((e) => e.type === "loaded");
  assert.equal(loaded.detail.id, ID);
  assert.ok(loaded.detail.title, "the lesson's title");
  const inner = page.frames().find((f) => /[?&]package=message/.test(f.url()));
  await inner.waitForSelector(".cine-tool");
  assert.equal(await inner.locator('.cine-tool[title="Đóng"]').count(), 0, "no ✕ to the site's library inside the post");
  const box = await page.locator("#own").boundingBox();
  assert.equal(Math.round(box.width), 720, "as wide as its place in the post");
  assert.ok(box.height > 560 && box.height < 680, `shaped like the player (${Math.round(box.height)} px high)`);
  await page.waitForFunction(() => window.__ev.some((e) => e.id === "own" && e.type === "done"), null, { timeout: 150000 });
  const got = await events(page, "own");
  const scenes = got.filter((e) => e.type === "scene").map((e) => e.detail.sceneIdx);
  const story = JSON.parse(fs.readFileSync(path.join(REPO, "web/public/stories", ID, "story.json"), "utf8"));
  assert.deepEqual([...new Set(scenes)], story.scenes.map((_, i) => i), "every scene, in order");
  assert.equal(got.at(-1).type, "done", "done last");
  assert.deepEqual(got.filter((e) => e.type === "error"), []);
  const shot = await page.locator("#own").screenshot();
  assert.ok(shot.length > 20000, "the frame shows the stage");
  ok(`a package on the blog (no CORS): sent to the player, played to the end — loaded, scenes ${[...new Set(scenes)].join(",")}, done`);

  // 5. a message from anywhere but the element's frame is not an event of it
  const before = (await events(page, "own")).length;
  await page.evaluate(() => window.postMessage({ source: "jp-lesson", type: "done" }, "*"));
  await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
  assert.equal((await events(page, "own")).length, before, "the page's own message is not the player's");
  ok("a message not from the element's own frame changes nothing");
  await page.close();

  // 2–4. a package on the player's site, a lesson of the site in 9:16, a package that is not there
  const more = await ctx.newPage();
  watch(more);
  await more.goto(`${BLOG}/more.html`);
  const same = new URL(await frameSrc(more, "same"));
  assert.equal(same.searchParams.get("package"), `${PLAYER}${BASE}pkg/${ID}.lesson.zip`, "the player opens a package of its own site");
  const site = new URL(await frameSrc(more, "site"));
  assert.equal(site.searchParams.get("story"), ID);
  assert.equal(site.searchParams.get("aspect"), "9:16");
  assert.equal(site.searchParams.get("package"), null);
  await more.waitForFunction(() => window.__ev.some((e) => e.id === "same" && e.type === "loaded") && window.__ev.some((e) => e.id === "site" && e.type === "scene"), null, { timeout: 30000 });
  const phone = await more.locator("#site").boundingBox();
  assert.ok(Math.abs(phone.width / phone.height - 9 / 16) < 0.02, `9:16 (${Math.round(phone.width)}×${Math.round(phone.height)})`);
  ok("a package of the player's site opened by the player; a lesson of the site by id, 9:16");
  await more.waitForFunction(() => window.__ev.some((e) => e.id === "gone" && e.type === "error"), null, { timeout: 30000 });
  const gone = (await events(more, "gone")).find((e) => e.type === "error");
  assert.match(gone.detail.message, /nope\.lesson\.zip: HTTP 404/);
  assert.equal(await more.evaluate(() => { const n = document.getElementById("gone").shadowRoot.querySelector(".err"); return !n.hidden && n.textContent; }), gone.detail.message, "shown in the element");
  ok("a package that is not there: jp-lesson-error with the reason, shown in the element");
  await ctx.close();

  assert.deepEqual(errors, [], errors.join("\n"));
  ok("no page errors");
  console.log(`\nembed e2e: ${passed} checks passed`);
} finally {
  await browser.close();
  player.close();
  blog.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
