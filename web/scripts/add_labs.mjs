#!/usr/bin/env node
/**
 * `npm run build:site`, step 2 (after `vite build`): the interactive mascot episodes and タヌ Studio
 * (labs/mascot-motion) into dist/labs/mascot-motion, exactly as GitHub Pages serves them, so a contributor runs the
 * site that will ship with one command and CI tests that same site (Studio E2E, "Mở Studio" under /jp-pixel-story/).
 *
 * What stays in the repository only (LABS_EXCLUDE): reference MP4s and their frame sheets, the Veo comparison, the hug
 * test, the episode sources' build scripts and tests. The WAVs become MP3s (labs/mascot-motion/web_audio.sh, ffmpeg).
 *
 *   node scripts/add_labs.mjs [--dist dist] [--keep-wav]   (--keep-wav: no ffmpeg on this machine; the site is larger)
 *   node scripts/add_labs.mjs --list                       (what would be copied)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const LABS = path.resolve(__dirname, "../../labs/mascot-motion");

/** rsync-style: a name matches anywhere; `dir/` a directory; `a/b*` the end of the path */
export const LABS_EXCLUDE = [
  "__pycache__/", "export/", "tests/", "*.py", "*.cjs", "*.md", "*.sh", "*.mjs", "package.json",
  "videos/*.mp4", "videos/*_sheet.jpg", "videos/gyu_hug*",
  "gallery.html", "hug.*", "hug_src.js", "audio/hug.json",
];

const toRe = (glob) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`);
const RULES = LABS_EXCLUDE.map((p) => {
  const dir = p.endsWith("/");
  const body = dir ? p.slice(0, -1) : p;
  return { dir, nested: body.includes("/"), re: toRe(body) };
});

/** is `rel` (a path inside labs/mascot-motion, "/" separated) left out of the site? */
export function excluded(rel, isDir = false) {
  const parts = rel.split("/");
  return RULES.some((r) => {
    if (r.dir && !isDir) return false;
    if (!r.nested) return r.re.test(parts[parts.length - 1]);
    const depth = r.re.source.split("/").length;
    return r.re.test(parts.slice(-depth).join("/"));
  });
}

/** every file of labs/mascot-motion the site gets (relative paths, sorted) */
export function labsFiles(root = LABS) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!excluded(r, true)) walk(path.join(dir, e.name), r);
      } else if (e.isFile() && !excluded(r)) out.push(r);
    }
  };
  walk(root, "");
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const files = labsFiles();
  if (argv.includes("--list")) {
    console.log(files.join("\n"));
    return;
  }
  const di = argv.indexOf("--dist");
  const dist = path.resolve(di >= 0 ? argv[di + 1] : path.join(__dirname, "..", "dist"));
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    console.error(`${dist}/index.html is missing: run vite build first (npm run build:site does both)`);
    process.exit(1);
  }
  const dest = path.join(dist, "labs", "mascot-motion");
  fs.rmSync(dest, { recursive: true, force: true });
  let bytes = 0;
  for (const rel of files) {
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(LABS, rel), to);
    bytes += fs.statSync(to).size;
  }
  console.log(`labs: ${files.length} files (${(bytes / 1048576).toFixed(1)} MB) -> ${path.relative(process.cwd(), dest) || dest}`);
  const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
  if (!hasFfmpeg) {
    if (argv.includes("--keep-wav")) {
      console.warn("labs: no ffmpeg — the WAVs stay (--keep-wav); the deployed site converts them to MP3");
      return;
    }
    console.error("labs: ffmpeg is needed to turn the episodes' WAVs into MP3s as on the site (install ffmpeg, or add --keep-wav)");
    process.exit(1);
  }
  const r = spawnSync("bash", [path.join(LABS, "web_audio.sh"), dest], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
