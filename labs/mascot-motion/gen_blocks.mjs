#!/usr/bin/env node
/**
 * The pictures of the ready-made scenes (blocks.json): each block inserted into a fresh lesson with the lesson ops
 * themselves (lesson_cli.mjs insert_block), played by the built app on the exporter's virtual clock
 * (exporter/lesson_frames.mjs) and saved as blocks/<name>.png — what タヌ Studio's 📚 Thư viện shows.
 *
 *   node gen_blocks.mjs [--dist ../../web/dist] [--only kazoe] [--grid] [--at 2.5]
 *
 * --grid: the 320×200 coordinates and the block's people / spots over the picture, saved beside it as
 * <name>-grid.png (git-ignored: not shipped) — to place a game's spots on the object a line names (AGENTS.md rule 5).
 * Needs a build of the app (cd web && npm run build) and the exporter's Playwright.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./lesson_cli.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");

/** a fresh lesson holding only the block (the template's scenes removed), the way insert_block makes it */
export function blockLesson(name, cast) {
  const id = `block-${name.replace(/_/g, "-")}`;
  const story = run({ cmd: "new", id, titleJa: "ブロック", titleVi: "Khối cảnh" }).story;
  const n = story.scenes.length;
  const res = run({ cmd: "edit", story, ops: [{ op: "insert_block", block: name, ...(cast ? { cast } : {}) }] });
  const shown = res.story;
  shown.scenes = shown.scenes.slice(n);
  return { id, story: shown, result: res.results[0], quick: res.quick };
}

function serve(stories, dist) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".mp3": "audio/mpeg", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
  const srv = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const [root, rel] = url.startsWith("/stories/") && fs.existsSync(path.join(stories, url.slice(9)))
      ? [stories, url.slice(9)] : [dist, url === "/" ? "index.html" : url.slice(1)];
    const file = path.resolve(root, rel);
    if (!file.startsWith(path.resolve(root)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

function runNode(args) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (status) => ok({ status, stdout, stderr }));
  });
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
  const dist = path.resolve(opt("--dist", path.join(REPO, "web/dist")));
  if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error(`no app at ${dist}: cd web && npm run build`);
  const blocks = JSON.parse(fs.readFileSync(path.join(HERE, "blocks.json"), "utf8")).blocks;
  const only = opt("--only", "");
  const grid = args.includes("--grid");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "blocks-"));
  const srv = await serve(tmp, dist);
  const url = `http://127.0.0.1:${srv.address().port}`;
  fs.mkdirSync(path.join(HERE, "blocks"), { recursive: true });
  try {
    for (const name of Object.keys(blocks).filter((n) => !only || n === only)) {
      const { id, story, quick } = blockLesson(name);
      if (!quick.ok) throw new Error(`${name}: ${quick.issues.join("; ")}`);
      fs.mkdirSync(path.join(tmp, id), { recursive: true });
      fs.writeFileSync(path.join(tmp, id, "story.json"), JSON.stringify(story));
      const sc = story.scenes[0];
      const marks = [
        ...Object.entries(sc.people || {}).map(([pid, p]) => ({ label: pid, x: p.x, y: p.y })),
        ...((sc.interaction && sc.interaction.spots) || []).map((s) => ({ label: s.label.replace(/\{([^|}]+)\|[^}]+\}/g, "$1"), x: s.x, y: s.y, r: s.r || 14 })),
      ];
      const at = String(blocks[name].thumbAt ?? opt("--at", "2.5"));
      const out = path.join(tmp, "frames");
      // not spawnSync: this process serves the pages the browser asks for while it runs
      const r = await runNode([path.join(REPO, "exporter/lesson_frames.mjs"), "--story", id, "--url", url, "--scene", "0",
        "--at", at, "--width", "480", "--out", out, ...(grid ? ["--grid", "--marks", JSON.stringify(marks)] : [])]);
      let frames;
      try { frames = JSON.parse(r.stdout); } catch { throw new Error(`${name}: lesson_frames.mjs exit ${r.status}: ${(r.stdout + r.stderr).slice(-1500)}`); }
      if (frames.error || (frames.errors && frames.errors.length)) throw new Error(`${name}: ${frames.error || frames.errors.join("; ")}`);
      const file = path.join(HERE, "blocks", `${name}${grid ? "-grid" : ""}.png`);
      fs.copyFileSync(frames.frames[0].file, file);
      console.log(`${name}: ${path.relative(REPO, file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
    }
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
