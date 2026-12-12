#!/usr/bin/env node
/**
 * Motion cards on the command line: hand a motion to another AI (or a person) and take the edited one back.
 *
 *   node labs/mascot-motion/motion_card.mjs export <name> [--out dir] [--char tanu] [--request "…"]
 *        -> <dir>/<name>.motion.json   the card (motion + readable timeline + guide + checks)
 *           <dir>/<name>.frames.png    the character drawn at the key times (for a model that reads images)
 *           <dir>/<name>.prompt.md     the card with the instructions, ready to paste into any chatbot
 *   node labs/mascot-motion/motion_card.mjs check  <card-or-json> [--char tanu]
 *        -> structure errors, the built-in loop check, every check of motion.checks, and the diff with motions.json
 *   node labs/mascot-motion/motion_card.mjs import <card-or-json> [--as name] [--force]
 *        -> the same, then writes the motion into motions.json (refused while anything fails, unless --force)
 *   node labs/mascot-motion/motion_card.mjs list
 *
 * Exit code 1 when a check fails. The same code runs in タヌ Studio (motioncard.js), so both agree.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import * as MM from "./mm.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// MOTIONS_JSON: another motions.json (tests, a copy to try things on)
const MOTIONS = process.env.MOTIONS_JSON ? path.resolve(process.env.MOTIONS_JSON) : path.join(HERE, "motions.json");

// ------------------------------------------------------------------ a canvas that keeps pixels (enough for the cast)
export class PixelCanvas {
  constructor(w = 1, h = 1, buffered = false) {
    this.width = w; this.height = h; this.img = null;
    this.buf = buffered ? new Uint8ClampedArray(w * h * 4) : null;
  }
  getContext() {
    const cv = this;
    return {
      canvas: cv, fillStyle: "", globalAlpha: 1, imageSmoothingEnabled: false,
      save() {}, restore() {}, beginPath() {}, ellipse() {}, fill() {}, arc() {}, fillRect() {}, clearRect() {},
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData(img) { cv.img = img; },
      drawImage(src, sx, sy, sw, sh, dx, dy) {
        if (!cv.buf || !src.img) return;
        const s = src.img;
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
          const si = ((sy + y) * s.width + sx + x) * 4;
          if (!s.data[si + 3]) continue;
          const X = Math.round(dx) + x, Y = Math.round(dy) + y;
          if (X < 0 || Y < 0 || X >= cv.width || Y >= cv.height) continue;
          const di = (Y * cv.width + X) * 4;
          cv.buf[di] = s.data[si]; cv.buf[di + 1] = s.data[si + 1]; cv.buf[di + 2] = s.data[si + 2]; cv.buf[di + 3] = 255;
        }
      },
    };
  }
}

/**
 * The Studio's mascot API (mm.js: the core of mm_core.js + MotionCard / CharacterCard) with the Studio's data loaded.
 * One module instance per process: each call loads the data again (the motions cleared first, the guests and palette
 * replaced), as a fresh Studio page would. The core rasterizes into canvases it makes with document.createElement:
 * Node has none, so a PixelCanvas stands in (only when there is no document at all).
 */
export function loadCore() {
  if (typeof globalThis.document === "undefined") globalThis.document = { createElement: () => new PixelCanvas() };
  // CHARACTERS_JSON: another characters.json (tests, character_card.mjs on a copy)
  const chars = process.env.CHARACTERS_JSON ? path.resolve(process.env.CHARACTERS_JSON) : path.join(HERE, "characters.json");
  MM.clearMotions("");
  MM.loadCharacters(fs.existsSync(chars) ? JSON.parse(fs.readFileSync(chars, "utf8")) : { palette: {}, guests: {} });
  const data = JSON.parse(fs.readFileSync(MOTIONS, "utf8"));
  MM.loadMotions(JSON.parse(JSON.stringify(data)));
  return { MM, data };
}

// ------------------------------------------------------------------ PNG (RGBA, no dependencies)
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// 3x5 pixel font for the time labels
const FONT = {
  0: "111101101101111", 1: "010110010010111", 2: "111001111100111", 3: "111001111001111", 4: "101101111001001",
  5: "111100111001111", 6: "111100111101111", 7: "111001001001001", 8: "111101111101111", 9: "111101111001111",
  ".": "000000000000010", t: "010111010010011", "=": "000111000111000", s: "000011110001110", A: "010101111101101", B: "110101110101110", " ": "000000000000000",
};
function text(buf, W, x0, y0, str, rgb, scale = 2) {
  let x = x0;
  for (const ch of str) {
    const g = FONT[ch] ?? FONT[" "];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === "1") {
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const p = ((y0 + j * scale + dy) * W + x + i * scale + dx) * 4;
        buf[p] = rgb[0]; buf[p + 1] = rgb[1]; buf[p + 2] = rgb[2]; buf[p + 3] = 255;
      }
    }
    x += 4 * scale;
  }
}

/** the character(s) at each time, side by side, with t labels: what a model that reads images will look at */
export function frameSheet(MM, name, motion, times, opts = {}) {
  const duet = !!motion.tracks, s = 2, CW = duet ? 200 : 120, CH = 130, W = CW * times.length, H = CH;
  const sheet = new Uint8ClampedArray(W * H * 4);
  const bg = [240, 236, 224];
  for (let i = 0; i < W * H; i++) { sheet[i * 4] = bg[0]; sheet[i * 4 + 1] = bg[1]; sheet[i * 4 + 2] = bg[2]; sheet[i * 4 + 3] = 255; }
  const tmp = "__card_sheet";
  const m0 = JSON.parse(JSON.stringify(motion));
  if (duet) MM.defineDuet(tmp, m0); else MM.defineMotion(tmp, m0);
  try {
    times.forEach((t, c) => {
      const cv = new PixelCanvas(CW, CH, true);
      const ctx = cv.getContext();
      const feet = CH - 14;
      const make = (action, key, x, facing, partner) => {
        const m = MM.makeMascot(key, x, feet, { s, facing, seed: 0.3 });
        m.action = action; m.actionStart = 0; m.dist = t * 30;
        if (partner) { m.baseX = x; m.dir = facing; }
        MM.updatePose(m, t);
        if (partner) m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s;
        return m;
      };
      if (duet) {
        const sep = (motion.sep || 37.4) * s;
        const A = make(`${tmp}.A`, opts.charA || "tanu", CW / 2 - sep / 2, 1, true), B = make(`${tmp}.B`, opts.charB || "piyo", CW / 2 + sep / 2, -1, true);
        MM.duetContact(tmp, A, B);
        MM.drawDuet(A, B, (m, extra = {}) => MM.drawMascot(ctx, { ...m, ...extra }), tmp);
      } else {
        MM.drawMascot(ctx, make(tmp, opts.charA || "tanu", CW / 2, 1, false));
      }
      // ground line + the cell
      for (let x = 0; x < CW; x++) { const p = ((feet + 1) * CW + x) * 4; if (!cv.buf[p + 3]) { cv.buf[p] = 190; cv.buf[p + 1] = 180; cv.buf[p + 2] = 160; cv.buf[p + 3] = 255; } }
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
        const p = (y * CW + x) * 4;
        if (!cv.buf[p + 3]) continue;
        const q = (y * W + c * CW + x) * 4;
        sheet[q] = cv.buf[p]; sheet[q + 1] = cv.buf[p + 1]; sheet[q + 2] = cv.buf[p + 2]; sheet[q + 3] = 255;
      }
      for (let y = 0; y < CH; y++) { const q = (y * W + c * CW) * 4; sheet[q] = 150; sheet[q + 1] = 140; sheet[q + 2] = 120; }
      text(sheet, W, c * CW + 6, 6, `t=${t.toFixed(2)}s`, [60, 40, 30]);
    });
  } finally {
    MM.unregisterMotion(tmp);
  }
  return encodePng(W, H, sheet);
}

/** times worth looking at: every key, filled up to `n` with evenly spaced ones */
export function keyTimes(motion, n = 8) {
  const keys = motion.tracks ? Object.values(motion.tracks).flat() : motion.keys || [];
  const set = new Set(keys.map((k) => Math.round(k.t * 100) / 100));
  for (let i = 0; set.size < n && i <= n; i++) set.add(Math.round(((i / n) * motion.dur) * 100) / 100);
  return [...set].filter((t) => t >= 0 && t <= motion.dur).sort((a, b) => a - b).slice(0, 12);
}

function writeJsonAtomic(file, obj) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1) + "\n"); // the studio's format
  fs.renameSync(tmp, file);
}

function report(MM, name, motion, current, opts) {
  const v = MM.MotionCard.validate(name, motion, opts);
  const lines = [];
  lines.push(`motion "${name}" (${motion.tracks ? "duet" : "solo"}, ${motion.dur} s${motion.loop ? ", loop" : ""})`);
  lines.push(v.errors.length ? v.errors.map((e) => `  ✗ ${e}`).join("\n") : "  ✓ structure (ranges, keys, eases, eyes, mouths)");
  for (const c of v.checks) lines.push(`  ${c.ok ? "✓" : "✗"} ${c.expect}${c.why ? `  — ${c.why}` : ""}  [${c.detail}]`);
  if (!v.checks.length) lines.push(v.errors.length && (motion.checks || []).length ? `  · ${motion.checks.length} checks not run: fix the structure first` : "  · no semantic checks in motion.checks");
  lines.push(`diff with motions.json:\n  ${MM.MotionCard.diff(current, motion).join("\n  ")}`);
  return { v, text: lines.join("\n") };
}

function main(argv) {
  const [cmd, target] = argv;
  const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
  const { MM, data } = loadCore();
  const charOpts = { charA: opt("char", "tanu"), charB: opt("partner", "piyo") };
  if (cmd === "list") {
    for (const [k, m] of Object.entries(data)) if (!k.startsWith("_")) console.log(`${k.padEnd(20)} ${m.tracks ? "duet" : "solo"} ${m.dur}s${m.loop ? " loop" : ""}${(m.checks || []).length ? ` · ${m.checks.length} checks` : ""}`);
    return 0;
  }
  if (cmd === "export") {
    const m = data[target];
    if (!m || target.startsWith("_")) { console.error(`no motion "${target}" in motions.json (try: list)`); return 1; }
    const out = path.resolve(opt("out", "."));
    fs.mkdirSync(out, { recursive: true });
    const times = keyTimes(m);
    const card = MM.MotionCard.make(target, m, { preview: { frames: `${target}.frames.png`, times, character: charOpts.charA } });
    fs.writeFileSync(path.join(out, `${target}.motion.json`), JSON.stringify(card, null, 1) + "\n");
    fs.writeFileSync(path.join(out, `${target}.frames.png`), frameSheet(MM, target, m, times, charOpts));
    fs.writeFileSync(path.join(out, `${target}.prompt.md`), MM.MotionCard.prompt(card, opt("request", "")) + "\n");
    console.log(`wrote ${path.join(out, target)}.{motion.json,frames.png,prompt.md}`);
    return 0;
  }
  if (cmd === "check" || cmd === "import") {
    if (!target || !fs.existsSync(target)) { console.error("give a card or motion JSON file"); return 1; }
    const parsed = MM.MotionCard.parse(fs.readFileSync(target, "utf8"));
    const name = opt("as", parsed.name);
    const { v, text: msg } = report(MM, name, parsed.motion, data[name], charOpts);
    console.log(msg);
    if (cmd === "check") return v.ok ? 0 : 1;
    if (!v.ok && !argv.includes("--force")) { console.error("not imported: fix the ✗ above (or --force)"); return 1; }
    const next = { ...data, [name]: parsed.motion };
    writeJsonAtomic(MOTIONS, next);
    console.log(`${data[name] ? "updated" : "added"} "${name}" in ${path.relative(process.cwd(), MOTIONS)}`);
    return v.ok ? 0 : 1;
  }
  console.error("usage: motion_card.mjs list | export <name> [--out dir] [--char tanu] [--request …] | check <file> | import <file> [--as name] [--force]");
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
