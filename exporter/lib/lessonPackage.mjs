/**
 * Lesson packages for the exporter (`export_video.mjs --package <id>.lesson.zip`): the same checks as the app
 * (web/src/utils/lessonPackage.ts) and mcp-server/lesson_package.py — format, version, safe paths, every file listed
 * with its size and sha256, nothing unlisted, the story's id and every media path it names inside the package — then
 * the files are extracted at their site paths so the audio mix reads the package's own clips.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const PACKAGE_FORMAT = "jp-pixel-lesson";
export const PACKAGE_VERSION = 1;
const MAX_BYTES = 300 * 1024 * 1024;
const MEDIA_RE = /^\/?((?:stories|shared)\/[^?#\s]+\.(?:mp3|wav|ogg|m4a|png|jpg|jpeg|webp|gif|json|mp4))$/i;
const REMOTE_MEDIA_RE = /^https?:\/\/\S+\.(?:mp3|wav|ogg|m4a|png|jpg|jpeg|webp|gif|mp4)(?:[?#]\S*)?$/i;
const SAFE_PATH = /^(?:stories|shared)\/(?:[\p{L}\p{N}\p{M}_.-]+\/)*[\p{L}\p{N}\p{M}_.-]+$/u;

export const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");

/** entries of a zip (stored / deflated, no zip64, no encryption) */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  let total = 0;
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("broken zip (central directory)");
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    if (flags & 1) throw new Error(`encrypted entry: ${name}`);
    total += usize;
    if (total > MAX_BYTES) throw new Error("package too large");
    if (out.has(name)) throw new Error(`duplicate entry: ${name}`);
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`broken zip (${name})`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error(`compression ${method} not supported (${name})`);
    if (data.length !== usize) throw new Error(`broken zip: ${name}`);
    out.set(name, data);
  }
  return out;
}

/** text the app shows and never loads (lesson_package.TEXT_KEYS): a source link ending in .png is a credit */
const TEXT_KEYS = new Set(["author", "license", "source", "series", "credit"]);

function walkStrings(o, fn) {
  if (typeof o === "string") fn(o.trim());
  else if (Array.isArray(o)) o.forEach((v) => walkStrings(v, fn));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (!TEXT_KEYS.has(k)) walkStrings(v, fn);
}

export function mediaRefs(story) {
  const found = new Set();
  walkStrings(story, (s) => {
    const m = MEDIA_RE.exec(s);
    if (m) found.add(m[1]);
  });
  return [...found].sort();
}

function companions(p, data) {
  let m;
  try {
    m = JSON.parse(data.toString("utf8"));
  } catch {
    return [];
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) return [];
  const sib = (n) => (typeof n === "string" && n && !n.startsWith("/") && !n.split("/").includes("..") ? `${p.slice(0, p.lastIndexOf("/"))}/${n}` : null);
  const out = [];
  if ("frameWidth" in m && ("clips" in m || "frameCount" in m) && !("body" in m)) out.push(sib(m.spritesheet ?? "spritesheet.png"));
  const obj = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (obj(m.body) || obj(m.head)) out.push(sib((obj(m.body) && m.body.image) || "body.png"), sib((obj(m.head) && m.head.sheet) || "head.png"));
  return out.filter(Boolean);
}

/** { name, bytes, sha256, manifest, story, files: Map<path, Buffer> } — throws on anything the app would refuse */
export function readPackage(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.length > MAX_BYTES) throw new Error("package too large");
  const entries = readZip(bytes);
  if (!entries.has("manifest.json")) throw new Error("package has no manifest.json");
  const manifest = JSON.parse(entries.get("manifest.json").toString("utf8"));
  if (manifest.format !== PACKAGE_FORMAT) throw new Error(`manifest.format must be "${PACKAGE_FORMAT}"`);
  if (manifest.version !== PACKAGE_VERSION) throw new Error(`package version ${manifest.version} (this exporter reads v${PACKAGE_VERSION})`);
  const listed = new Map((manifest.files || []).map((f) => [f.path, f]));
  for (const n of entries.keys()) if (n !== "manifest.json" && !listed.has(n)) throw new Error(`file not in the manifest: ${n}`);
  const files = new Map();
  for (const [p, f] of listed) {
    if ((p !== "CREDITS.md" && !SAFE_PATH.test(p)) || p.split("/").includes("..")) throw new Error(`unsafe path: ${p}`);
    const data = entries.get(p);
    if (!data) throw new Error(`missing file: ${p}`);
    if (data.length !== f.bytes || sha256(data) !== f.sha256) throw new Error(`sha256 mismatch: ${p}`);
    files.set(p, data);
  }
  const storyPath = `stories/${manifest.id}/story.json`;
  if (manifest.story !== storyPath || !files.has(storyPath)) throw new Error(`manifest.story must be ${storyPath}`);
  const story = JSON.parse(files.get(storyPath).toString("utf8"));
  if (story.id !== manifest.id) throw new Error(`story.id "${story.id}" != manifest.id "${manifest.id}"`);
  const need = new Set(mediaRefs(story));
  for (const p of [...need]) if (files.has(p) && p.endsWith(".json")) companions(p, files.get(p)).forEach((c) => need.add(c));
  const absent = [...need].filter((p) => !files.has(p));
  if (absent.length) throw new Error(`media the story names is not in the package: ${absent.slice(0, 8).join(", ")}`);
  let remote = false;
  walkStrings(story, (s) => (remote ||= REMOTE_MEDIA_RE.test(s)));
  if (remote) throw new Error("the story names http media outside the package");
  return { name: path.basename(file), bytes, sha256: sha256(bytes), manifest, story, files };
}

/** the package's files at their site paths under `dir` (the exporter's --public for the audio mix) */
export function extractPackage(pkg, dir) {
  for (const [p, data] of pkg.files) {
    const out = path.join(dir, p);
    if (!out.startsWith(path.resolve(dir) + path.sep)) throw new Error(`unsafe path: ${p}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
  }
  return dir;
}
