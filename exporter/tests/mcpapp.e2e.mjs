/**
 * The lesson in the chat (MCP Apps) and the furigana question (elicitation), over the MCP protocol only:
 * mcp-server/server.py over stdio, a client that declares elicitation (forms) and MCP Apps, a stand-in VOICEVOX that
 * reads kanji as written (not their furigana), a scratch lessons folder.
 *   1. lesson_voice: VOICEVOX misreads {日本|にほん}: the server asks the client (elicitation/create, the reading from
 *      the furigana filled in); the yes is saved as the line's reading and the line is voiced again from it.
 *   2. lesson_play is bound to its View (_meta.ui.resourceUri); the View is text/html;profile=mcp-app and may frame
 *      the player's site only; the call gives the View the package and the model none of it.
 *   3. A host in Chromium (as Claude / ChatGPT render Apps: the View in a sandboxed frame under the CSP the resource
 *      declares) runs ui/initialize → initialized → tool-input → tool-result: the View frames the player, sends it the
 *      package, the lesson plays to the end by autoplay, the script shows furigana and follows the scene, the View asks
 *      for its height and opens the full page through the host (ui/open-link).
 *
 * Usage: node tests/mcpapp.e2e.mjs   (needs web/dist; uv or STUDIO_PYTHON; PW_EXECUTABLE for another Chromium)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { DIST, LABS, listen, needDist, scratchStories, serveFiles, startFakeVoicevox, startMcpServer } from "./studio_harness.mjs";

needDist();
const ID = "mcpapp-e2e";
const APPS = "io.modelcontextprotocol/ui";
const APP_MIME = "text/html;profile=mcp-app";
const { tmp, stories: STORIES } = scratchStories("studio-mcpapp-");
const data = path.join(tmp, "labs");
fs.mkdirSync(data);
for (const f of ["characters.json", "motions.json", "scenes.json"]) fs.copyFileSync(path.join(LABS, f), path.join(data, f));

let passed = 0;
const ok = (msg) => { passed++; console.log(`  ✓ ${msg}`); };

// the player: the built site under /jp-pixel-story/ (JP_STUDIO_PLAYER_URL, as a fork's Pages or a local preview)
const BASE = "/jp-pixel-story/";
const player = serveFiles([[BASE, DIST]]);
const PLAYER = await listen(player);

const vv = await startFakeVoicevox();
const elicited = [];
const srv = startMcpServer({
  STUDIO_STORIES_DIR: STORIES, VOICEVOX_URL: vv.url, JP_STUDIO_PLAYER_URL: `${PLAYER}${BASE}`,
  CHARACTERS_JSON: path.join(data, "characters.json"), MOTIONS_JSON: path.join(data, "motions.json"), SCENES_JSON: path.join(data, "scenes.json"),
}, {
  // the person's answer to the form: yes, with the reading the server filled in
  onRequest: async (method, params) => {
    assert.equal(method, "elicitation/create");
    elicited.push(params);
    if (params.message.startsWith("l01")) return { action: "decline" }; // the template's line: left as it is
    const reading = params.requestedSchema.properties.reading.default;
    return { action: "accept", content: { use_furigana: true, reading } };
  },
});

let host = null;
const browser = await chromium.launch({ executablePath: process.env.PW_EXECUTABLE || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const init = await srv.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { elicitation: { form: {} }, extensions: { [APPS]: { mimeTypes: [APP_MIME] } } },
    clientInfo: { name: "mcpapp-e2e", version: "1" },
  });
  srv.notify("notifications/initialized");
  assert.ok(init.capabilities.tools && init.capabilities.resources, "tools and resources (the View is a resource)");

  // 1. a misread furigana is asked about, and the yes voices the line again from its furigana
  const made = await srv.call("lesson_create", { lesson_id: ID, title_ja: "にほんの あさ", title_vi: "Buổi sáng ở Nhật" });
  const ed = await srv.call("lesson_edit", { lesson_id: ID, base_version: made.version, ops: [
    { op: "add_line", scene: "talk", voice: "tanu", ja: "{日本|にほん}の {朝|あさ}です。", vi: "Buổi sáng ở Nhật." },
  ] });
  const vo = await srv.call("lesson_voice", { lesson_id: ID, base_version: ed.version });
  // this VOICEVOX reads kanji as written: the template's 今日 / 天気 and the new 日本 / 朝 are both misread
  assert.deepEqual(elicited.map((e) => e.message.slice(0, 3)), ["l01", "l04"], "a question per misread line");
  const q = elicited[1];
  assert.match(q.message, /日本=にほん/);
  assert.equal(q.requestedSchema.properties.reading.default, "にほんの あさです。");
  assert.equal(q.requestedSchema.properties.use_furigana.type, "boolean");
  assert.deepEqual(vo.asked, { l01: "decline", l04: "fixed" });
  assert.deepEqual(Object.keys(vo.readings), ["l01"], "the declined one stays in readings");
  assert.equal(vv.spoken.at(-1), "にほんの あさです。", "voiced again from the furigana");
  const after = await srv.call("lesson_get", { lesson_id: ID, scene: "talk" });
  assert.equal(after.version, vo.version);
  ok("lesson_voice: two misread lines → two elicitation/create (the furigana reading filled in); a no keeps its clip, a yes saves the reading and voices the line again");

  // 2. lesson_play, its View and what each side gets
  const { tools } = await srv.request("tools/list", {});
  const play = tools.find((t) => t.name === "lesson_play");
  const uri = play._meta.ui.resourceUri;
  assert.equal(uri, "ui://jp-pixel-studio/lesson-player.html");
  const { contents: [view] } = await srv.request("resources/read", { uri });
  assert.equal(view.mimeType, APP_MIME);
  const csp = (view._meta || {}).ui?.csp || (await srv.request("resources/list", {})).resources.find((r) => r.uri === uri)._meta.ui.csp;
  assert.deepEqual(csp, { frameDomains: [PLAYER] }, "the View may frame the player's site, nothing else");
  const res = await srv.request("tools/call", { name: "lesson_play", arguments: { lesson_id: ID, autoplay: true } });
  assert.ok(!res.isError, JSON.stringify(res).slice(0, 400));
  const forModel = JSON.parse(res.content[0].text);
  const forView = res.structuredContent;
  const pkg = res._meta && res._meta[forView.package.meta];
  assert.ok(pkg && pkg.bytes > 1000 && pkg.base64.length > 1000, "the package rides in the result's _meta");
  assert.ok(!JSON.stringify([res.content, forView]).includes(pkg.base64.slice(0, 40)), "not in the text or structuredContent a model may read");
  assert.equal(forModel.package_bytes, pkg.bytes);
  ok(`lesson_play: bound to ${uri} (${APP_MIME}, frames ${PLAYER} only); the ${Math.round(pkg.bytes / 1024)} KB package in _meta, the model a summary`);

  // 3. a host renders the View: sandboxed frame, the declared CSP, the Apps messages
  const cspHeader = ["default-src 'none'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "media-src 'self' data:", "object-src 'none'", "connect-src 'none'", `frame-src ${csp.frameDomains.join(" ")}`].join("; ");
  const HOST_PAGE = `<!doctype html><meta charset="utf-8"><title>host</title><body style="margin:0;background:#222">
<iframe id="view" sandbox="allow-scripts allow-same-origin" style="width:760px;height:400px;border:0" src="/view.html"></iframe>
<script>
  window.__host = { got: [], sizes: [], links: [] };
  const frame = document.getElementById("view");
  const toView = (m) => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...m }, "*");
  window.addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow) return;
    const m = e.data || {};
    __host.got.push(m.method || "response");
    if (m.method === "ui/initialize") toView({ id: m.id, result: { protocolVersion: m.params.protocolVersion, hostInfo: { name: "e2e-host", version: "1" }, hostCapabilities: { openLinks: {} }, hostContext: { theme: "dark", displayMode: "inline" } } });
    else if (m.method === "ui/notifications/initialized") { toView({ method: "ui/notifications/tool-input", params: { arguments: window.__toolInput } }); toView({ method: "ui/notifications/tool-result", params: window.__toolResult }); }
    else if (m.method === "ui/notifications/size-changed") { __host.sizes.push(m.params); frame.style.height = m.params.height + "px"; }
    else if (m.method === "ui/open-link") { __host.links.push(m.params.url); toView({ id: m.id, result: {} }); }
  });
</script>`;
  host = http.createServer((req, resp) => {
    const u = new URL(req.url, "http://x").pathname;
    if (u === "/") { resp.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return resp.end(HOST_PAGE); }
    if (u === "/view.html") { resp.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": cspHeader }); return resp.end(view.text); }
    resp.writeHead(404); resp.end();
  });
  const HOST = (await listen(host)).replace("127.0.0.1", "localhost"); // the chat's origin, not the player's
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1200 } });
  const page = await ctx.newPage();
  const errors = [], blocked = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error" || /favicon|404|play\(\)|NotAllowedError/.test(m.text())) return;
    (/Content Security Policy/.test(m.text()) ? blocked : errors).push(m.text());
  });
  await page.addInitScript(({ input, result }) => { window.__toolInput = input; window.__toolResult = result; }, { input: { lesson_id: ID, autoplay: true }, result: res });
  await page.goto(`${HOST}/`);
  const viewFrame = page.frames().find((f) => f.url().endsWith("/view.html")) || (await (await page.$("#view")).contentFrame());
  await viewFrame.waitForFunction(() => window.__lessonApp && window.__lessonApp.events.includes("loaded"), null, { timeout: 30000 });
  const got = await page.evaluate(() => window.__host.got);
  assert.deepEqual(got.slice(0, 2), ["ui/initialize", "ui/notifications/initialized"], "initialize first, then initialized");
  const src = new URL(await viewFrame.evaluate(() => window.__lessonApp.frame.src));
  assert.equal(src.origin, PLAYER);
  assert.equal(src.searchParams.get("package"), "message");
  const script = await viewFrame.evaluate(() => ({
    scenes: document.querySelectorAll("#script .scene").length,
    ruby: [...document.querySelectorAll("#script ruby")].map((r) => r.textContent),
    title: document.querySelector("#title").textContent,
  }));
  assert.equal(script.scenes, forView.scenes.length);
  assert.ok(script.ruby.includes("日本にほん") && script.ruby.includes("朝あさ"), `furigana in the script: ${script.ruby.join(" ")}`);
  assert.equal(script.title, "にほんの あさ");
  await viewFrame.waitForFunction(() => window.__lessonApp.events.includes("done"), null, { timeout: 120000 });
  const status = await viewFrame.evaluate(() => document.querySelector("#status").textContent);
  assert.match(status, /Hết bài/);
  const seen = await viewFrame.evaluate(() => window.__lessonApp.events.filter((e) => e === "scene").length);
  assert.ok(seen >= forView.scenes.length, `the script followed ${seen} scene(s)`);
  const sizes = await page.evaluate(() => window.__host.sizes);
  assert.ok(sizes.length && sizes.at(-1).height > 500, `the View asks for its height (${sizes.at(-1)?.height} px)`);
  await viewFrame.click("#open");
  await page.waitForFunction(() => window.__host.links.length === 1);
  assert.equal((await page.evaluate(() => window.__host.links))[0], forView.link);
  assert.deepEqual(blocked, [], `nothing the CSP blocks: ${blocked.join(" | ")}`);
  assert.deepEqual(errors, [], errors.join("\n"));
  ok(`a host renders the View under its CSP: ui/initialize → tool-result → the player gets the package and plays ${forView.scenes.length} scenes to the end; furigana in the script, height and ↗ through the host`);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: path.join(process.env.E2E_SHOTS, "mcpapp-view.png"), fullPage: true });
  await ctx.close();
  console.log(`\nmcp app e2e: ${passed} checks passed`);
} catch (e) {
  console.error(srv.log().slice(-3000));
  throw e;
} finally {
  await browser.close();
  srv.proc.kill();
  vv.close();
  player.close();
  if (host) host.close();
  if (!process.env.KEEP_E2E) fs.rmSync(tmp, { recursive: true, force: true });
}
