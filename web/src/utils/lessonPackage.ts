/**
 * Lesson packages (`<id>.lesson.zip`, made by タヌ Studio's "📦 Xuất gói" or `mcp-server/lesson_package.py`):
 * a lesson's story.json, every media file it plays and its credits, so it plays in a clean browser with nothing
 * else (the library's "📦 Mở gói bài", `?package=<url>`) and records to an MP4 (`exporter --package`).
 *
 * Opening one makes the same checks as `lesson_package.read_package` (Python): format and version, safe paths, every
 * file listed in the manifest with its size and sha256, nothing unlisted, the story's id, and every media path the
 * story names inside the package (no http media). Then each file becomes a blob URL that `resolveAssetUrl` returns
 * for its site path (`/stories/<id>/audio/l01.mp3` -> blob:…), so the player loads the package like the site.
 */
import type { StoryCatalogEntry } from "../types/catalog";
import type { StoryData } from "../types/story";
import { setAssetOverrides } from "./assetUrl";

export const PACKAGE_FORMAT = "jp-pixel-lesson";
export const PACKAGE_VERSION = 1;
export const PACKAGE_MAX_BYTES = 300 * 1024 * 1024;
const MAX_FILES = 4000;

export interface PackageFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface PackageCredit {
  group: string;
  credit: string;
  character?: string | null;
  styles?: string[];
  roles?: string[];
  lines?: number;
  detail?: string;
  license?: string;
  url?: string | null;
  unknown?: boolean;
}

export interface PackageManifest {
  format: string;
  version: number;
  id: string;
  title?: { ja?: string; vi?: string };
  level?: string;
  engine?: string;
  story: string;
  catalog?: Partial<StoryCatalogEntry>;
  credits?: PackageCredit[];
  license?: { code?: string; content?: string; voices?: string };
  files: PackageFile[];
}

export interface OpenedPackage {
  name: string;
  manifest: PackageManifest;
  story: StoryData;
  files: Map<string, Uint8Array>;
}

export class PackageError extends Error {}

const MEDIA_RE = /^\/?((?:stories|shared)\/[^?#\s]+\.(?:mp3|wav|ogg|m4a|png|jpg|jpeg|webp|gif|json|mp4))$/i;
const REMOTE_MEDIA_RE = /^https?:\/\/\S+\.(?:mp3|wav|ogg|m4a|png|jpg|jpeg|webp|gif|mp4)(?:[?#]\S*)?$/i;
const SAFE_PATH = /^(?:stories|shared)\/(?:[\p{L}\p{N}\p{M}_.-]+\/)*[\p{L}\p{N}\p{M}_.-]+$/u;
const MIME: Record<string, string> = {
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", json: "application/json", mp4: "video/mp4", md: "text/markdown",
};

// ------------------------------------------------------------------------------------------------ zip
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") throw new PackageError("trình duyệt này không giải nén được zip (cần DecompressionStream)");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** the entries of a zip (stored or deflated; no zip64, no encryption) */
export async function readZip(input: ArrayBuffer | Uint8Array): Promise<Map<string, Uint8Array>> {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (u32(b, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new PackageError("không phải file zip");
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  if (count > MAX_FILES) throw new PackageError("gói có quá nhiều file");
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let k = 0; k < count; k++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new PackageError("zip hỏng (central directory)");
    const flags = u16(b, p + 8), method = u16(b, p + 10);
    const csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nlen = u16(b, p + 28), elen = u16(b, p + 30), clen = u16(b, p + 32);
    const local = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (flags & 1) throw new PackageError(`file mã hoá trong zip: ${name}`);
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) throw new PackageError("zip64 chưa hỗ trợ");
    total += usize;
    if (total > PACKAGE_MAX_BYTES) throw new PackageError("gói giải nén quá lớn");
    if (out.has(name)) throw new PackageError(`tên file trùng trong gói: ${name}`);
    if (local + 30 > b.length || u32(b, local) !== 0x04034b50) throw new PackageError(`zip hỏng (${name})`);
    const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
    const raw = b.subarray(start, start + csize);
    if (raw.length !== csize) throw new PackageError(`zip bị cắt cụt (${name})`);
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new PackageError(`kiểu nén ${method} chưa hỗ trợ (${name})`);
    if (data.length !== usize) throw new PackageError(`zip hỏng: ${name} giải nén ra ${data.length} byte, ghi ${usize}`);
    out.set(name, data);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ sha256
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** sha256 in plain JS: pages served over plain http (a LAN address) have no crypto.subtle */
export function sha256Js(data: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const n = data.length, blocks = Math.ceil((n + 9) / 64);
  const buf = new Uint8Array(blocks * 64);
  buf.set(data);
  buf[n] = 0x80;
  const bits = n * 8;
  const dv = new DataView(buf.buffer);
  dv.setUint32(buf.length - 8, Math.floor(bits / 2 ** 32));
  dv.setUint32(buf.length - 4, bits >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, r: number) => (x >>> r) | (x << (32 - r));
  for (let blk = 0; blk < blocks; blk++) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(blk * 64 + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (subtle) {
    const d = await subtle.digest("SHA-256", data as BufferSource);
    return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
  }
  return sha256Js(data);
}

// ------------------------------------------------------------------------------------------------ what a story plays
/** text the app shows and never loads (lesson_package.TEXT_KEYS): a source link ending in .png is a credit */
export const TEXT_KEYS: ReadonlySet<string> = new Set(["author", "license", "source", "series", "credit"]);

function walkStrings(o: unknown, fn: (s: string) => void): void {
  if (typeof o === "string") fn(o.trim());
  else if (Array.isArray(o)) o.forEach((v) => walkStrings(v, fn));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (!TEXT_KEYS.has(k)) walkStrings(v, fn);
}

/** every local media path a story names, without the leading slash (lesson_package.media_refs) */
export function mediaRefs(story: unknown): string[] {
  const found = new Set<string>();
  walkStrings(story, (s) => {
    const m = MEDIA_RE.exec(s);
    if (m) found.add(m[1]);
  });
  return [...found].sort();
}

export function remoteRefs(story: unknown): string[] {
  const found = new Set<string>();
  walkStrings(story, (s) => {
    if (REMOTE_MEDIA_RE.test(s)) found.add(s);
  });
  return [...found].sort();
}

function sibling(path: string, name: unknown): string | null {
  if (typeof name !== "string" || !name || name.startsWith("/") || name.split("/").includes("..")) return null;
  return `${path.slice(0, path.lastIndexOf("/"))}/${name}`;
}

/** the images a sprite meta or a rig loads next to itself (lesson_package.companion_files) */
export function companionFiles(path: string, data: Uint8Array): string[] {
  let meta: unknown;
  try {
    meta = JSON.parse(new TextDecoder().decode(data));
  } catch {
    return [];
  }
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return [];
  const m = meta as Record<string, unknown>;
  const out: (string | null)[] = [];
  if ("frameWidth" in m && ("clips" in m || "frameCount" in m) && !("body" in m)) out.push(sibling(path, m.spritesheet ?? "spritesheet.png"));
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (isObj(m.body) || isObj(m.head)) {
    out.push(sibling(path, (isObj(m.body) ? m.body.image : undefined) ?? "body.png"));
    out.push(sibling(path, (isObj(m.head) ? m.head.sheet : undefined) ?? "head.png"));
  }
  return out.filter((p): p is string => !!p);
}

// ------------------------------------------------------------------------------------------------ open
/** read and check a package; nothing is mounted yet */
export async function openLessonPackage(input: ArrayBuffer | Uint8Array, name = "lesson.zip"): Promise<OpenedPackage> {
  const size = input instanceof Uint8Array ? input.length : input.byteLength;
  if (size > PACKAGE_MAX_BYTES) throw new PackageError("gói quá lớn");
  const entries = await readZip(input);
  const mf = entries.get("manifest.json");
  if (!mf) throw new PackageError("gói thiếu manifest.json");
  let manifest: PackageManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(mf)) as PackageManifest;
  } catch {
    throw new PackageError("manifest.json hỏng");
  }
  if (!manifest || manifest.format !== PACKAGE_FORMAT) throw new PackageError(`manifest.format phải là "${PACKAGE_FORMAT}"`);
  if (manifest.version !== PACKAGE_VERSION) throw new PackageError(`gói phiên bản ${manifest.version} — app này đọc v${PACKAGE_VERSION}`);
  const listed = new Map<string, PackageFile>();
  for (const f of Array.isArray(manifest.files) ? manifest.files : []) if (f && typeof f.path === "string") listed.set(f.path, f);
  for (const n of entries.keys()) if (n !== "manifest.json" && !listed.has(n)) throw new PackageError(`file không có trong manifest: ${n}`);
  const files = new Map<string, Uint8Array>();
  for (const [path, f] of listed) {
    if ((path !== "CREDITS.md" && !SAFE_PATH.test(path)) || path.split("/").includes("..")) throw new PackageError(`đường dẫn không hợp lệ: ${path}`);
    const blob = entries.get(path);
    if (!blob) throw new PackageError(`gói thiếu file: ${path}`);
    if (blob.length !== f.bytes || (await sha256Hex(blob)) !== f.sha256) throw new PackageError(`sai mã băm (sha256) — file bị sửa hoặc hỏng: ${path}`);
    files.set(path, blob);
  }
  const storyPath = `stories/${manifest.id}/story.json`;
  if (manifest.story !== storyPath || !files.has(storyPath)) throw new PackageError(`manifest.story phải là ${storyPath}`);
  let story: StoryData;
  try {
    story = JSON.parse(new TextDecoder().decode(files.get(storyPath))) as StoryData;
  } catch {
    throw new PackageError("story.json trong gói hỏng");
  }
  if (!story || story.id !== manifest.id) throw new PackageError(`story.id "${story?.id}" khác manifest.id "${manifest.id}"`);
  const need = new Set(mediaRefs(story));
  for (const p of [...need]) {
    const data = files.get(p);
    if (data && p.toLowerCase().endsWith(".json")) companionFiles(p, data).forEach((c) => need.add(c));
  }
  const absent = [...need].filter((p) => !files.has(p)).sort();
  if (absent.length) throw new PackageError(`bài cần file không có trong gói: ${absent.slice(0, 8).join(", ")}`);
  if (remoteRefs(story).length) throw new PackageError("bài gọi media ngoài gói (http)");
  return { name, manifest, story, files };
}

/** the catalog entry the library shows for an opened package */
export function packageCatalogEntry(pkg: OpenedPackage): StoryCatalogEntry {
  const { manifest, story } = pkg;
  return {
    category: "story",
    artBadge: "📦 GÓI BÀI",
    description: `Mở từ gói ${pkg.name} — chỉ trong tab này`,
    ...(manifest.catalog ?? {}),
    id: manifest.id,
    kind: "engine",
    titleJa: manifest.catalog?.titleJa ?? story.titleJa ?? manifest.id,
    titleVi: manifest.catalog?.titleVi ?? story.titleVi ?? "",
    level: manifest.catalog?.level ?? story.level ?? "",
    sceneCount: story.scenes?.length ?? 0,
  } as StoryCatalogEntry;
}

let mounted: string[] = [];

/** serve the package's files at their site paths (blob URLs) until another package is mounted */
export function mountLessonPackage(pkg: OpenedPackage): Map<string, string> {
  unmountLessonPackage();
  const urls = new Map<string, string>();
  for (const [path, data] of pkg.files) {
    const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: MIME[ext] ?? "application/octet-stream" }));
    urls.set(path, url);
    mounted.push(url);
  }
  setAssetOverrides(urls);
  return urls;
}

export function unmountLessonPackage(): void {
  setAssetOverrides(null);
  for (const u of mounted) URL.revokeObjectURL(u);
  mounted = [];
}

export function formatBytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}
