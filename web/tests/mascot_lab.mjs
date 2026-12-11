/**
 * The lab mascot core as タヌ Studio, the episodes and the Node tools import it (labs/mascot-motion/mm_core.js, an ES
 * module), a fresh instance at a time, and a canvas that records what is drawn. Shared by mascot_golden.test.mjs and
 * mascot_parity.test.mjs.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const LABS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../labs/mascot-motion");
/** the core module (the lab's modules import it, mm.js re-exports it) */
export const LAB_CORE = "mm_core.js";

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

let fresh = 0;
/**
 * A fresh instance of the lab core: the module imported again under another URL (?fresh=n), with registries of its own.
 * The core makes its scratch canvases with document.createElement: a PixelCanvas here.
 */
export async function loadLabCore() {
  globalThis.document = { createElement: () => new PixelCanvas() };
  return import(`${pathToFileURL(path.join(LABS, LAB_CORE)).href}?fresh=${++fresh}`);
}

/** run fn with the globals the core calls (console, fetch) swapped, and put them back */
export async function withGlobals(swap, fn) {
  const before = Object.fromEntries(Object.keys(swap).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(swap)) if (v !== undefined) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    return await fn();
  } finally {
    for (const [k, d] of Object.entries(before)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}
