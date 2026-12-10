/**
 * The lab mascot core as タヌ Studio, the episodes and the Node tools load it (window.MM), in a vm sandbox, and a canvas
 * that records what is drawn. Shared by mascot_golden.test.mjs and mascot_parity.test.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const LABS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../labs/mascot-motion");
/** the files a page loads for window.MM, in order (the same list as the <script> tags of the lab pages) */
export const LAB_CORE = ["mm_core.js"];

/** a canvas that records what is drawn: the core rasterizes into a scratch (putImageData) and blits it (drawImage),
 * so a frame is the list of blits: where, how big, and the exact RGBA bytes */
export class PixelCanvas {
  constructor() { this.width = 1; this.height = 1; this.img = null; this.blits = []; }
  getContext() {
    const cv = this;
    return {
      canvas: cv, fillStyle: "", globalAlpha: 1,
      save() {}, restore() {}, fillRect() {}, beginPath() {}, ellipse() {}, fill() {}, arc() {},
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData(img) { cv.img = img; },
      drawImage(src, sx, sy, sw, sh, dx, dy) {
        const s = src.img;
        const rows = [];
        for (let y = 0; y < sh; y++) rows.push(Buffer.from(s.data.buffer, s.data.byteOffset + ((sy + y) * s.width + sx) * 4, sw * 4));
        cv.blits.push({ at: `${Math.round(dx)},${Math.round(dy)},${sw}x${sh}`, px: Buffer.concat(rows) });
      },
    };
  }
}

/** number of differing blits (position, size or bytes) */
export const frameDiff = (a, b) => {
  let n = Math.abs(a.blits.length - b.blits.length);
  for (let i = 0; i < Math.min(a.blits.length, b.blits.length); i++) {
    if (a.blits[i].at !== b.blits[i].at || !a.blits[i].px.equals(b.blits[i].px)) n++;
  }
  return n;
};

/** a fresh window.MM from the lab core files (a console / fetch to record or stub them) */
export function loadLabCore({ console: con = console, fetch, files = LAB_CORE } = {}) {
  const sandbox = {
    window: { MM: {} }, document: { createElement: () => new PixelCanvas() }, console: con, Math, Object, Array, Number, String,
    Set, Map, Uint8Array, Uint32Array, Int16Array, Uint8ClampedArray, JSON, Error, performance,
  };
  if (fetch) sandbox.fetch = fetch;
  vm.createContext(sandbox);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(LABS, f), "utf8"), sandbox, { filename: f });
  return sandbox.window.MM;
}
