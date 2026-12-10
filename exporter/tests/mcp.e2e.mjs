/**
 * タヌ Studio by MCP, end to end: an AI that only speaks the MCP protocol makes a lesson and its video.
 *
 * mcp-server/server.py runs over stdio (as Claude Code starts it) on a scratch lessons folder, scratch copies of the
 * Studio's data (CHARACTERS_JSON …) and a stand-in VOICEVOX; nothing is written into web/public or labs/. Only
 * tools/call is used:
 *   1. character_export_card ネコ座長 → the "other AI" makes it a frog → character_import_card (a flat shadow is refused
 *      first) → a guest カエル.
 *   2. lesson_create (a title without furigana refused, then one with it) → lesson_edit (the frog joins the talk scene,
 *      lines with furigana and cues, a word-card drag game with a done line and a card moved, the Scene tab's お月見
 *      scene inserted with a line) → an edit from the old version is refused (conflict), a knob off its range too →
 *      lesson_voice → lesson_check passes.
 *   3. lesson_preview: PNGs of the talk scene (a job: asked again it is the same job, job= waits for it) — the frog's
 *      green is on the stage; with grid, the 320×200 grid and marks.
 *   4. lesson_package: the zip (every file's sha256, the frog travels in story.mascotCast, VOICEVOX:<character> credits).
 *   5. lesson_export_mp4 as a job, lesson_export_status until it is done (a clean browser with web/dist only plays the
 *      package to the end): every line heard once, in order; no page error, missing clip or overlap; a frame of every scene and line; every voice within 50 ms of its plan.
 *
 * Usage: node tests/mcp.e2e.mjs   (needs web/dist — npm run build — ffmpeg, uv or STUDIO_PYTHON; PW_EXECUTABLE for another
 *        Playwright's Chromium; KEEP_E2E=1 keeps the scratch folder)
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readPackage } from "../lib/lessonPackage.mjs";
import { onsetSec, videoSize } from "../lib/media.mjs";
import { LABS, REPO, needDist, scratchStories, startFakeVoicevox } from "./studio_harness.mjs";

needDist();
const ID = "mcp-e2e";
const TOLERANCE_MS = 50;
const FROG = [0x78, 0xc8, 0x70];
const { tmp, stories: STORIES, publicDir } = scratchStories("studio-mcp-");
const data = path.join(tmp, "labs");
fs.mkdirSync(data);
for (const f of ["characters.json", "motions.json", "scenes.json"]) fs.copyFileSync(path.join(LABS, f), path.join(data, f));
const OUT = path.join(tmp, "out");
const hashOf = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const untouched = ["characters.json", "motions.json", "scenes.json"].map((f) => [path.join(LABS, f), hashOf(path.join(LABS, f))]);

let passed = 0;
const ok = (msg) => { passed++; console.log(`  ✓ ${msg}`); };

// ---------------------------------------------------------------- an MCP client over stdio (newline-delimited JSON-RPC)
function startServer(env) {
  const py = process.env.STUDIO_PYTHON
    ? process.env.STUDIO_PYTHON.split(" ")
    : spawnSync("uv", ["--version"]).status === 0
      ? ["uv", "run", "--project", path.join(REPO, "mcp-server"), "python"]
      : ["python3"];
  const proc = spawn(py[0], [...py.slice(1), path.join(REPO, "mcp-server", "server.py")], {
    cwd: path.join(REPO, "mcp-server"), env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "", log = "", nextId = 1;
  const pending = new Map();
  const notes = []; // notifications from the server (notifications/progress of a waiting export call)
  proc.stderr.on("data", (d) => (log += d));
  proc.stdout.on("data", (d) => {
    buf += d;
    for (let i; (i = buf.indexOf("\n")) >= 0; ) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      let msg = null;
      try { msg = JSON.parse(line); } catch { /* not a message */ }
      if (msg && msg.id != null && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      else if (msg && msg.method && msg.id == null) notes.push(msg);
    }
  });
  proc.on("exit", (code) => { for (const done of pending.values()) done({ error: { message: `server exited (${code}): ${log.slice(-2000)}` } }); });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, (m) => (m.error ? reject(new Error(m.error.message || JSON.stringify(m.error))) : resolve(m.result)));
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  const notify = (method, params) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }) + "\n");
  /** a tool's JSON answer; {error} from the tool throws unless allowed. The contract (server.py `tool`): an answer
   * {error} is an MCP error result (isError) with that JSON as its text, and an isError result says why */
  const call = async (name, args = {}, { allowError = false, raw = false, progressToken = null } = {}) => {
    const r = await request("tools/call", { name, arguments: args, ...(progressToken ? { _meta: { progressToken } } : {}) });
    const text = (r.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    let out;
    try { out = JSON.parse(text); } catch { throw new Error(`${name}${r.isError ? " (isError)" : ""}: ${text}`); }
    if (!!out.error !== !!r.isError) throw new Error(`${name}: {error} and isError disagree (isError ${!!r.isError}): ${text.slice(0, 400)}`);
    if (out.error && !allowError) throw new Error(`${name}: ${out.error}`);
    return raw ? { out, result: r } : out;
  };
  return { proc, request, notify, call, notes, log: () => log };
}

/** share of the PNG's pixels within ±12 of `rgb` (ffmpeg decodes it) */
function colourShare(png, rgb) {
  const [w, h] = videoSize(png);
  const px = execFileSync("ffmpeg", ["-v", "error", "-i", png, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:"], { maxBuffer: 64 << 20 });
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (Math.abs(px[i] - rgb[0]) <= 12 && Math.abs(px[i + 1] - rgb[1]) <= 12 && Math.abs(px[i + 2] - rgb[2]) <= 12) n++;
  return n / (w * h);
}

const vv = await startFakeVoicevox();
const srv = startServer({
  STUDIO_STORIES_DIR: STORIES, VOICEVOX_URL: vv.url,
  CHARACTERS_JSON: path.join(data, "characters.json"), MOTIONS_JSON: path.join(data, "motions.json"), SCENES_JSON: path.join(data, "scenes.json"),
});
console.log("Running タヌ Studio by MCP (server.py over stdio → a lesson, its package and its MP4)...");
try {
  const init = await srv.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-e2e", version: "1" } });
  srv.notify("notifications/initialized");
  const { tools } = await srv.request("tools/list", {});
  const studioTools = ["lesson_list", "lesson_get", "lesson_create", "lesson_edit", "lesson_check", "lesson_voice", "lesson_preview", "lesson_package", "lesson_export_mp4", "lesson_export_status", "character_export_card", "character_import_card"];
  for (const t of studioTools) assert.ok(tools.some((x) => x.name === t), `tool ${t}`);
  ok(`${init.serverInfo.name}: ${tools.length} tools over stdio, the ${studioTools.length} Studio tools among them`);
  // the long documentation is a resource and a prompt away, not in every description (server.py: guides)
  assert.ok(init.instructions?.includes("jp://guide/"), "the server's instructions point at the guides");
  assert.ok(tools.every((t) => t.description.length <= 400), "every description ≤ 400 characters");
  const { resources } = await srv.request("resources/list", {});
  assert.ok(resources.some((r) => r.uri === "jp://guide/lessons") && resources.some((r) => r.uri === "jp://direction"));
  const guide = await srv.request("resources/read", { uri: "jp://guide/lessons" });
  assert.ok(guide.contents[0].text.includes("base_version"));
  const { prompts } = await srv.request("prompts/list", {});
  assert.deepEqual(prompts.map((p) => p.name).sort(), ["add_song", "make_lesson", "review_lesson"]);
  const recipe = await srv.request("prompts/get", { name: "make_lesson", arguments: { topic: "あいさつ" } });
  assert.ok(recipe.messages[0].content.text.includes("lesson_create"));
  ok(`${resources.length} resources (guides, lessons, direction) and ${prompts.length} prompts`);

  const list = await srv.call("lesson_list");
  assert.deepEqual(list.lessons, []);
  assert.equal(list.studio.sets.engawa.feet, 186);
  assert.ok(list.studio.ops.add_drag_game && list.studio.ops.set_game_item && list.studio.stagedScenes.engawa_tsukimi);
  assert.deepEqual(list.studio.sets.village.params.tod, { min: 0, max: 2, step: 0.01, what: "giờ (0 ngày → 1 hoàng hôn → 2 đêm)" }, "a knob's range and meaning");

  // ---------------------------------------------------------------- 1. a guest character through a card
  const ex = await srv.call("character_export_card", { key: "neko", out_dir: path.join(OUT, "cards"), request: "make it a green frog" });
  const cardFile = ex.files[0];
  const card = JSON.parse(fs.readFileSync(cardFile, "utf8"));
  assert.ok(fs.readFileSync(ex.files[2], "utf8").includes("make it a green frog"));
  card.key = "kaeru";
  Object.assign(card.spec, { name: "カエル", ears: "eyes", tail: "none", whiskers: false, stripes: false });
  Object.assign(card.spec.colors, { fur: "#78c870", furD: "#a8e69a", furL: "#c8f0bc" });
  fs.writeFileSync(cardFile, JSON.stringify(card));
  const flat = await srv.call("character_import_card", { card_path: cardFile });
  assert.ok(!flat.written && /not darker than fur/.test(flat.warnings[0]), JSON.stringify(flat));
  card.spec.colors.furD = "#4f9a46";
  fs.writeFileSync(cardFile, JSON.stringify(card));
  const imp = await srv.call("character_import_card", { card_path: cardFile });
  assert.ok(imp.written && imp.action === "added", JSON.stringify(imp));
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, "characters.json"), "utf8")).guests.kaeru.name, "カエル");
  ok("character card: ネコ座長 exported (card + sheet + prompt), made a frog by the other AI, a flat shadow refused, カエル imported");

  // ---------------------------------------------------------------- 2. a lesson by commands
  const bare = await srv.call("lesson_create", { lesson_id: ID, title_ja: "カエルとお月見", title_vi: "Ếch ngắm trăng" }, { allowError: true });
  assert.match(bare.error, /tên bài: kanji chưa có furigana: 月見/);
  const made = await srv.call("lesson_create", { lesson_id: ID, title_ja: "カエルとお{月見|つきみ}", title_vi: "Ếch ngắm trăng", author: "Lớp cô Lan", license: "CC BY 4.0" });
  assert.ok(made.created);
  assert.equal(made.entry.titleJa, "カエルとお月見", "the catalog: the plain title");
  const asResource = await srv.request("resources/read", { uri: `jp://lesson/${ID}` });
  assert.equal(JSON.parse(asResource.contents[0].text).id, ID, "the new lesson is the resource jp://lesson/<id>");
  const ops = [
    { op: "add_person", scene: "talk", who: "kaeru", x: 262, face: "left" },
    { op: "set_person", scene: "talk", person: "piyo", x: 196 },
    { op: "add_line", scene: "talk", voice: "narr", ja: "カエルも {来|き}ました。", vi: "Ếch cũng đến." },
    { op: "add_cue", line: "l04", who: "kaeru", action: "hop", delay: 0.2 },
    { op: "add_line", scene: "talk", voice: "tanu", ja: "いっしょに お{月見|つきみ}しよう！", vi: "Cùng ngắm trăng nhé!" },
    { op: "add_cue", line: "l05", who: "tanu", action: "wave" },
    { op: "add_drag_game", scene: "talk", hint: "KÉO CHỮ VÀO ĐÚNG CHỖ", items: [
      { label: "つき", labelVi: "trăng", from: [70, 186], to: [160, 70] },
      { label: "だんご", labelVi: "bánh dango", from: [130, 186], to: [230, 90] }],
      doneLine: { voice: "piyo", ja: "よくできました！", vi: "Giỏi lắm!" } },
    { op: "set_game_item", scene: "talk", item: "w2", to: [232, 92], labelVi: "bánh dango" },
    { op: "insert_staged_scene", name: "engawa_tsukimi", id: "tsukimi" },
    { op: "add_line", scene: "tsukimi", voice: "narr", ja: "お{月|つき}さまが きれいです。", vi: "Trăng đẹp quá." },
  ];
  const ed = await srv.call("lesson_edit", { lesson_id: ID, ops, base_version: made.version });
  assert.ok(ed.saved, JSON.stringify(ed).slice(0, 2000));
  assert.deepEqual(ed.results.map((r) => r.op), ops.map((o) => o.op));
  assert.ok(ed.changes.some((c) => c.path === "scenes[1 talk].people.kaeru"));
  assert.deepEqual(ed.needs_voice, ["l01", "l02", "l03", "l04", "l05", "l06", "l07"]);
  const stale = await srv.call("lesson_edit", { lesson_id: ID, ops: [{ op: "set_line", line: "l02", vi: "x" }], base_version: made.version }, { allowError: true });
  assert.ok(stale.conflict && !stale.saved && stale.version === ed.version);
  const bad = await srv.call("lesson_edit", { lesson_id: ID, ops: [{ op: "add_cue", line: "l04", who: "kaeru", action: "flyy" }] }, { allowError: true });
  assert.match(bad.error, /ops\[0\] add_cue: action 'flyy': no such action/);
  // a path the server must not write: refused with its reason (an isError result), nothing made
  const outside = await srv.request("tools/call", { name: "lesson_package", arguments: { lesson_id: ID, out_path: "/etc/mcp-e2e.lesson.zip" } });
  assert.ok(outside.isError && /out_path: .*outside the folders/.test(outside.content[0].text), JSON.stringify(outside));
  const vo = await srv.call("lesson_voice", { lesson_id: ID, base_version: ed.version });
  assert.deepEqual(vo.voiced, ["l01", "l02", "l03", "l04", "l05", "l06", "l07"]);
  assert.equal(vv.spoken.length, 7);
  const ck = await srv.call("lesson_check", { lesson_id: ID });
  assert.ok(ck.ok && ck.issues.length === 0 && ck.needs_voice.length === 0, JSON.stringify(ck).slice(0, 1500));
  const tooBig = await srv.call("lesson_edit", { lesson_id: ID, ops: [{ op: "set_backdrop", scene: "talk", set: "village", params: { tod: 4 } }] }, { allowError: true });
  assert.match(tooBig.error, /tod 4: 0…2 — giờ/);
  const got = await srv.call("lesson_get", { lesson_id: ID });
  assert.deepEqual(got.scenes.map((s) => s.id), ["intro", "talk", "tsukimi"]);
  assert.deepEqual(got.scenes[1].lines.map((l) => [l.id, l.voiced]), [["l02", true], ["l03", true], ["l04", true], ["l05", true], ["l06", true]]);
  ok(`lesson by commands: ${ops.length} ops in one edit (the frog cast, cues, a drag game, the お月見 scene), an old-version edit refused, a typo'd action refused, 7 lines voiced, lesson_check clean`);

  // ---------------------------------------------------------------- 3. pictures
  // a job too: a fresh container's first browser took 66 s, over the minute an MCP client waits for a call
  const ask = { lesson_id: ID, scene: 1, at: [0.6, 2.4], out_dir: path.join(OUT, "frames") };
  let pv = await srv.call("lesson_preview", { ...ask, wait_sec: 0 });
  assert.ok(pv.running && pv.job && !pv.done, JSON.stringify(pv));
  const same = await srv.call("lesson_preview", { ...ask, wait_sec: 0 });
  assert.ok(same.job === pv.job && /being made already/.test(same.note), JSON.stringify(same)); // asked again: the same job
  let pvResult = null;
  while (!pv.done) ({ out: pv, result: pvResult } = await srv.call("lesson_preview", { lesson_id: ID, job: pv.job, wait_sec: 20 }, { raw: true }));
  assert.ok(pv.ok && pv.errors.length === 0, JSON.stringify(pv));
  // the frames come back as one picture too (a contact sheet), so the agent sees them without opening a file
  const sheets = pvResult.content.filter((c) => c.type === "image");
  assert.ok(sheets.length === 1 && sheets[0].mimeType === "image/png" && sheets[0].data.length > 1000, JSON.stringify(pvResult.content.map((c) => c.type)));
  assert.equal(pv.frames.length, 2);
  for (const f of pv.frames) assert.equal(f.sceneIdx, 1);
  const green = colourShare(pv.frames[1].file, FROG);
  assert.ok(green > 0.002, `the frog's green on the talk scene: ${(green * 100).toFixed(2)}%`);
  ok(`lesson_preview: 2 PNGs of the talk scene, the guest frog on stage (${(green * 100).toFixed(2)}% of the pixels its green)`);
  const gp = await srv.call("lesson_preview", { lesson_id: ID, scene: 1, at: [2.4], grid: true, out_dir: path.join(OUT, "frames") });
  assert.ok(gp.ok && gp.frames.length === 1 && gp.frames[0].file.endsWith("-grid.png"), JSON.stringify(gp));
  // (the lines are half see-through: their numbers and the marks' words are the solid colours)
  assert.ok(colourShare(gp.frames[0].file, [0xff, 0xe1, 0x4a]) > 0.0002, "the grid's yellow numbers over the stage");
  assert.ok(colourShare(gp.frames[0].file, [0xff, 0xb8, 0xf0]) > 0.0003, "the marks' words (people's feet, the cards and where they go) in pink");
  assert.equal(colourShare(pv.frames[1].file, [0xff, 0xb8, 0xf0]), 0, "no marks without grid");
  ok("lesson_preview grid: the 320×200 grid and the stage marks over the picture, in a -grid.png");

  // ---------------------------------------------------------------- 4. the package
  const pk = await srv.call("lesson_package", { lesson_id: ID, out_path: path.join(OUT, `${ID}.lesson.zip`) });
  assert.ok(pk.packaged);
  const pkg = readPackage(pk.path); // checks every file's sha256 against the manifest
  const inPkg = JSON.parse(pkg.files.get(`stories/${ID}/story.json`).toString("utf8"));
  assert.equal(inPkg.mascotCast.guests.kaeru.name, "カエル", "the guest travels with the lesson");
  for (const c of ["VOICEVOX:ずんだもん", "VOICEVOX:春日部つむぎ", "VOICEVOX:青山龍星"]) assert.ok(pk.credits.some((x) => x.credit === c), c);
  assert.ok(pk.credits.some((x) => x.credit.includes("Lớp cô Lan")), JSON.stringify(pk.credits));
  ok(`lesson_package: ${pk.files} files with their sha256, カエル in story.mascotCast, credits ${pk.credits.map((c) => c.credit).join(" · ")}`);

  // ---------------------------------------------------------------- 5. the MP4 (a clean browser plays the package to the end)
  const mp4 = path.join(OUT, `${ID}.mp4`);
  // a job: a call answers within its wait (an MCP client gives up on a call after about a minute), the status says the rest
  let vid = await srv.call("lesson_export_mp4", { lesson_id: ID, out_path: mp4, fps: 10, width: 640, voice_only: true, wait_sec: 2 });
  assert.ok(vid.job && vid.mp4 === mp4, JSON.stringify(vid));
  const polls = [];
  let counted = 0; // running answers that knew their frames: each was reported as MCP progress while the call waited
  while (!vid.done) {
    assert.ok(vid.running, JSON.stringify(vid));
    if (vid.progress) polls.push(vid.progress);
    if (vid.frames_done !== undefined) counted++;
    vid = await srv.call("lesson_export_status", { job: vid.job, wait_sec: 20 }, { progressToken: "mp4" });
  }
  const progress = srv.notes.filter((n) => n.method === "notifications/progress" && n.params?.progressToken === "mp4");
  assert.ok(counted === 0 || progress.length > 0, `${counted} answers had frames, ${progress.length} progress notifications`);
  for (const n of progress) assert.ok(n.params.progress >= 0 && (n.params.total == null || n.params.progress <= n.params.total), JSON.stringify(n));
  assert.ok(vid.exported, JSON.stringify(vid).slice(0, 2000));
  assert.deepEqual(vid.problems, []);
  assert.deepEqual(vid.voices.map((v) => v.line), ["l01", "l02", "l03", "l04", "l05", "l06", "l07"], "every line heard once, in order (the game played itself)");
  assert.deepEqual(vid.scenes.map((s) => s.sceneIdx), [0, 1, 2]);
  assert.equal(videoSize(mp4)[0], 640, "the player pinned at 640 px (2× the stage)");
  assert.deepEqual(vid.frames.map((f) => f.label).filter((l) => !l.startsWith("line")), ["scene 0", "scene 1", "scene 2", "the end", "end credits"]);
  // the voices are credited after the lesson (an end card) and in the text to post with it, never over the lesson
  assert.ok(vid.endCreditsSec > 3 && Math.abs(vid.durationSec - vid.lessonSec - vid.endCreditsSec) < 0.2, JSON.stringify([vid.durationSec, vid.lessonSec, vid.endCreditsSec]));
  assert.ok(vid.frames.find((f) => f.label === "the end").at < vid.lessonSec, "the lesson's last frame is before the card");
  assert.ok(fs.existsSync(vid.description) && vid.description === `${mp4}.description.txt`, vid.description);
  for (const c of ["VOICEVOX:ずんだもん", "VOICEVOX:春日部つむぎ", "VOICEVOX:青山龍星", "Lớp cô Lan", "#tiengnhat"]) assert.ok(vid.description_text.includes(c), `${c} in the description:\n${vid.description_text}`);
  assert.deepEqual(vid.frames.filter((f) => f.label.startsWith("line")).map((f) => f.label), vid.voices.map((v) => `line ${v.line}`));
  for (const f of vid.frames) assert.ok(fs.statSync(f.file).size > 1000, f.file);
  // the frog is on stage while the talk scene plays (its line, l04)
  const frogFrame = vid.frames.find((f) => f.label === "line l04").file;
  assert.ok(colourShare(frogFrame, FROG) > 0.002, `the frog in the MP4 at l04: ${(colourShare(frogFrame, FROG) * 100).toFixed(2)}%`);
  // every voiced line of the saved lesson (lines, the game's done line) by id
  const clipOf = {};
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === "object") { if (typeof o.id === "string" && typeof o.audioUrl === "string") clipOf[o.id] = o.audioUrl; Object.values(o).forEach(walk); }
  };
  walk(JSON.parse(fs.readFileSync(path.join(STORIES, ID, "story.json"), "utf8")));
  let worst = 0;
  for (const v of vid.voices) {
    const url = clipOf[v.line];
    assert.ok(url, `${v.line}: its clip`);
    const leadIn = onsetSec(path.join(publicDir, url.replace(/^\//, "")), 0, 2);
    const from = Math.max(0, v.at - 0.3);
    const diffMs = Math.round((from + onsetSec(mp4, from, 1.5) - (v.at + leadIn)) * 1000);
    worst = Math.max(worst, Math.abs(diffMs));
    assert.ok(Math.abs(diffMs) <= TOLERANCE_MS, `${v.line}: starts ${diffMs} ms off its plan`);
  }
  // subtitles beside the MP4: what the player showed, Japanese (with readings) and Vietnamese
  assert.deepEqual(vid.subtitles.map((f) => path.basename(f)), ["ja.srt", "ja-kana.srt", "ja.vtt", "vi.srt", "vi.vtt"].map((x) => `${ID}.${x}`));
  const kana = fs.readFileSync(vid.subtitles[1], "utf8");
  assert.ok(kana.includes("カエルも 来(き)ました。") && fs.readFileSync(vid.subtitles[3], "utf8").includes("Ếch cũng đến."), kana.slice(0, 400));
  // a new server (the MCP client restarted it) still answers for the finished job: exporter/out/jobs/<job>.json
  const again = startServer({ STUDIO_STORIES_DIR: STORIES, VOICEVOX_URL: vv.url });
  try {
    await again.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-e2e-2", version: "1" } });
    again.notify("notifications/initialized");
    const old = await again.call("lesson_export_status", { job: vid.job, wait_sec: 0, pictures: false });
    assert.ok(old.done && old.exported && old.mp4 === mp4 && old.from_disk, JSON.stringify(old).slice(0, 400));
  } finally {
    again.proc.kill();
  }
  ok(`subtitles ${vid.subtitles.length} files; ${progress.length} progress notification(s) while waiting; a restarted server answers for job ${vid.job}`);
  ok(`lesson_export_mp4 (a job, ${polls.length} status answers on the way): ${vid.durationSec} s from the package in a clean browser, scenes at ${vid.scenes.map((s) => s.atSec).join(" / ")} s, 7 lines heard in order, a frame of every scene and line (the frog on stage), voices worst ${worst} ms off (≤ ${TOLERANCE_MS}); a ${vid.endCreditsSec} s credits card and ${path.basename(vid.description)}`);

  for (const [f, h] of untouched) assert.equal(hashOf(f), h, `${path.relative(REPO, f)} untouched`);
  assert.ok(!fs.existsSync(path.join(REPO, "web/public/stories", ID)), "nothing written into web/public");
  ok("labs/ data and web/public untouched (everything went to the scratch copies)");
  console.log(`\nALL ${passed} MCP STUDIO CHECKS PASSED!`);
} catch (e) {
  console.error(`\n✗ ${e.stack || e}\n--- server log ---\n${srv.log().slice(-3000)}`);
  process.exitCode = 1;
} finally {
  srv.proc.kill();
  vv.close();
  if (!process.env.KEEP_E2E) fs.rmSync(tmp, { recursive: true, force: true });
  else console.log(`kept ${tmp}`);
}
