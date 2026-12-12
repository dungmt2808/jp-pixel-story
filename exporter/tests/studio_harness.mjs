/**
 * What the Studio E2E tests share: the built app and a scratch lessons folder served like `npm run dev`, and the real
 * labs/mascot-motion/studio_server.py on that scratch folder (STUDIO_STORIES_DIR), so no test writes into web/public.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(__dirname, "../..");
export const LABS = path.join(REPO, "labs/mascot-motion");
export const DIST = path.join(REPO, "web/dist");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".jpg": "image/jpeg" };

export function needDist() {
  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    console.error("web/dist is missing: cd web && npm run build");
    process.exit(1);
  }
}

/** web/dist as the site ships it, with the mascot episodes and タヌ Studio (labs/) that the home page links to */
export function needSite() {
  needDist();
  if (!fs.existsSync(path.join(DIST, "labs/mascot-motion/studio.html"))) {
    console.error("web/dist/labs is missing (a plain `npm run build` leaves it out): cd web && npm run build:site");
    process.exit(1);
  }
}

/** a scratch public/ with an empty lesson catalog */
export function scratchStories(prefix) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const stories = path.join(tmp, "public", "stories");
  fs.mkdirSync(stories, { recursive: true });
  fs.writeFileSync(path.join(stories, "index.json"), JSON.stringify({ stories: [] }, null, 2) + "\n");
  return { tmp, stories, publicDir: path.join(tmp, "public") };
}

/** static files: the first root whose prefix matches and has the file wins */
export function serveFiles(roots) {
  return http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
    for (const [prefix, root] of roots) {
      if (!url.startsWith(prefix)) continue;
      let rel = url.slice(prefix.length).replace(/^\/+/, "");
      if (!rel) rel = "index.html";
      const file = path.join(root, rel);
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Access-Control-Allow-Origin": "*" });
      fs.createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end();
  });
}
export const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
export const freePort = () =>
  new Promise((r) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => r(p));
    });
  });

/** the real studio_server.py on `stories`; resolves with { url, proc, log() } once /api/status answers */
export async function startStudioServer(stories, env = {}) {
  const port = await freePort();
  const py = process.env.STUDIO_PYTHON
    ? process.env.STUDIO_PYTHON.split(" ")
    : spawnSync("uv", ["--version"]).status === 0
      ? ["uv", "run", "--project", path.join(REPO, "mcp-server"), "python"]
      : ["python3"];
  const proc = spawn(py[0], [...py.slice(1), path.join(LABS, "studio_server.py"), "--port", String(port)], {
    env: { ...process.env, STUDIO_STORIES_DIR: stories, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${url}/api/status`);
      if (r.ok) break;
    } catch {
      /* starting */
    }
    if (i > 150) throw new Error(`studio_server.py did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return { url, proc, log: () => log };
}

/**
 * VOICEVOX stand-in: /audio_query gives a mora per character, /synthesis a WAV as long as the query says; `spoken` lists
 * what it was asked to say. The song API too (song_maker.py): /sing_frame_audio_query turns each note into its frames
 * (a rest "pau", a sung note "k" + its vowel, a flat f0), /frame_synthesis a WAV of those frames; `sung` lists the notes.
 */
export async function startFakeVoicevox() {
  const spoken = [], sung = [];
  const wav = (seconds, rate = 24000) => {
    const n = Math.round(seconds * rate), buf = Buffer.alloc(44 + n * 2);
    buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 220) * 6000), 44 + i * 2);
    return buf;
  };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (u.pathname === "/audio_query") {
        const text = u.searchParams.get("text") || "";
        spoken.push(text);
        const moras = [...text].filter((c) => !/[、。！？!?\s]/.test(c)).map((c) => ({ text: c, consonant: "k", consonant_length: 0.04, vowel: "a", vowel_length: 0.08, pitch: 5.5 }));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ accent_phrases: [{ moras, accent: 1, pause_mora: null }], speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1, prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 24000, outputStereo: false, kana: text }));
        return;
      }
      if (u.pathname === "/sing_frame_audio_query") {
        const notes = JSON.parse(body || "{}").notes || [];
        sung.push(notes);
        const vowel = { あ: "a", い: "i", う: "u", え: "e", お: "o" };
        const phonemes = [], f0 = [], volume = [];
        for (const n of notes) {
          const L = n.frame_length;
          if (n.key == null) { phonemes.push({ phoneme: "pau", frame_length: L, note_id: null }); for (let i = 0; i < L; i++) { f0.push(0); volume.push(0); } continue; }
          const c = Math.min(2, L - 1);
          phonemes.push({ phoneme: "k", frame_length: c, note_id: null }, { phoneme: vowel[String(n.lyric).slice(-1)] || "a", frame_length: L - c, note_id: null });
          for (let i = 0; i < L; i++) { f0.push(440 * 2 ** ((n.key - 69) / 12)); volume.push(0.5); }
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ f0, volume, phonemes, volumeScale: 1, outputSamplingRate: 24000, outputStereo: false }));
        return;
      }
      if (u.pathname === "/frame_synthesis") {
        // sung on the query's pitch, frame by frame (song_maker's pitch check hears it in tune), silent on the rests
        const q = JSON.parse(body || "{}");
        const rate = q.outputSamplingRate || 24000, per = (rate * 256) / 24000, f0 = q.f0 || [];
        const n = Math.round(f0.length * per), buf = wav(n / rate, rate);
        let phase = 0;
        for (let i = 0; i < n; i++) {
          const hz = f0[Math.min(f0.length - 1, Math.floor(i / per))] || 0;
          phase += (2 * Math.PI * hz) / rate;
          buf.writeInt16LE(hz > 0 ? Math.round(Math.sin(phase) * 6000) : 0, 44 + i * 2);
        }
        res.writeHead(200, { "Content-Type": "audio/wav" });
        res.end(buf);
        return;
      }
      if (u.pathname === "/synthesis") {
        const q = JSON.parse(body || "{}");
        const n = (q.accent_phrases?.[0]?.moras || []).length;
        res.writeHead(200, { "Content-Type": "audio/wav" });
        res.end(wav(0.12 * n + (q.prePhonemeLength || 0) + (q.postPhonemeLength || 0)));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  const url = await listen(srv);
  return { url, spoken, sung, close: () => srv.close() };
}

/**
 * mcp-server/server.py over stdio, as Claude Code starts it: an MCP client (newline-delimited JSON-RPC). `onRequest`
 * answers what the server asks the client (elicitation/create …): (method, params) => result; unanswered: an error.
 */
export function startMcpServer(env, { onRequest = null } = {}) {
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
      if (msg && msg.method && msg.id != null) answer(msg); // a request of the server's
      else if (msg && msg.id != null && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      else if (msg && msg.method && msg.id == null) notes.push(msg);
    }
  });
  proc.on("exit", (code) => { for (const done of pending.values()) done({ error: { message: `server exited (${code}): ${log.slice(-2000)}` } }); });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, (m) => (m.error ? reject(new Error(m.error.message || JSON.stringify(m.error))) : resolve(m.result)));
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  const asked = []; // the server's requests, in order
  async function answer(msg) {
    asked.push(msg);
    let reply;
    try {
      if (!onRequest) throw new Error(`the client does not answer ${msg.method}`);
      reply = { result: await onRequest(msg.method, msg.params || {}) };
    } catch (e) {
      reply = { error: { code: -32601, message: String(e.message || e) } };
    }
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...reply }) + "\n");
  }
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
  return { proc, request, notify, call, notes, asked, log: () => log };
}
