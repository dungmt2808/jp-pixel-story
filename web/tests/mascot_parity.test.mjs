/**
 * Pixel parity: the TypeScript mascot core (web/src/engine/mascot/, used by the lessons) must draw EXACTLY what the
 * owner-approved lab core draws (labs/mascot-motion/mascots.js + keyframes.js, used by タヌ Studio and the episodes).
 * Every character x costume x action (code actions + every motion of motions.json) x size x time x facing, plus the
 * duets, is rasterized by both and every blit (position, size, RGBA bytes) is compared.
 * (The first run found TS `sit` and `talk` drifting from the lab: 2,100 of 15,600 frames differed.)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const LABS = path.resolve(here, "../../labs/mascot-motion");

/** a canvas that records what is drawn: both cores rasterize into a scratch (putImageData) and blit it (drawImage),
 * so a frame is the list of blits: where, how big, and the exact RGBA bytes */
class PixelCanvas {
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
const frameDiff = (a, b) => {
  let n = Math.abs(a.blits.length - b.blits.length);
  for (let i = 0; i < Math.min(a.blits.length, b.blits.length); i++) {
    if (a.blits[i].at !== b.blits[i].at || !a.blits[i].px.equals(b.blits[i].px)) n++;
  }
  return n;
};

// the lab core, as the studio loads it
const sandbox = {
  window: { MM: {} }, document: { createElement: () => new PixelCanvas() }, console, Math, Object, Array, Number, String,
  Set, Map, Uint8Array, Uint32Array, Int16Array, Uint8ClampedArray, JSON, Error, performance,
};
vm.createContext(sandbox);
for (const f of ["mascots.js", "keyframes.js"]) vm.runInContext(fs.readFileSync(path.join(LABS, f), "utf8"), sandbox, { filename: f });
const L = sandbox.window.MM;
L.loadCharacters(JSON.parse(fs.readFileSync(path.join(LABS, "characters.json"), "utf8")));
const motions = JSON.parse(fs.readFileSync(path.join(LABS, "motions.json"), "utf8"));
for (const [k, v] of Object.entries(motions)) if (!k.startsWith("_")) (v.tracks ? L.defineDuet : L.defineMotion)(k, v);

// the TS core
globalThis.document = { createElement: () => new PixelCanvas() };
const res = await build({ entryPoints: [path.resolve(here, "../src/engine/mascot/index.ts")], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const T = await import(`data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString("base64")}`);
const cast = new T.MascotCastRegistry();
const reg = new T.MotionRegistry(T.BUILTIN_ACTIONS, T.applyReach);
reg.loadPack(motions);

const costumeOpts = (cos) => { const [c, x] = cos.split("+"); return { costume: c || undefined, costumeOpts: x ? { kasa: true } : {} }; };
let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`); }
console.log("Running mascot parity (labs JS vs TS core)...");

test("every character x costume x action x size x time x facing draws the same pixels in both cores", () => {
  const solo = [...Object.keys(T.BUILTIN_ACTIONS), ...Object.keys(motions).filter((k) => !k.startsWith("_") && !motions[k].tracks)];
  const bad = [];
  let n = 0;
  // CI matrix (~1.3k frames, ~15 s): every action on every character at two sizes / times and mirrored, the costumes on
  // a spread of actions. PARITY_FULL=1 runs the full product (15.6k frames, ~2.5 min) after a big change to a core.
  const FULL = process.env.PARITY_FULL === "1";
  const cases = [];
  for (const who of T.BUILTIN_MASCOT_KEYS) for (const cos of ["", ...T.MASCOT_COSTUME_KEYS]) for (const act of solo) {
    for (const s of [1, 1.4, 3]) for (const t of [0, 0.37, 1.6]) for (const facing of [1, -1]) {
      if (facing === -1 && s !== 1.4) continue;
      if (!FULL) {
        const core = !cos && ((s === 1.4 && t !== 0) || (s === 3 && t === 0.37));
        const costumed = cos && ["idle", "sit", "walk", "bow", "cry", "weave_hat"].includes(act) && t === 0.37 && s !== 1 && facing === 1;
        if (!core && !costumed) continue;
      }
      cases.push([who, cos, act, s, t, facing]);
    }
  }
  for (const [who, cos, act, s, t, facing] of cases) {
    {
      const a = new PixelCanvas(), b = new PixelCanvas();
      const lm = L.makeMascot(who, 160, 185, { s, facing, seed: 0.3 });
      Object.assign(lm, costumeOpts(cos), { action: act, actionStart: 0, dist: t * 30 });
      L.updatePose(lm, t);
      L.drawMascot(a.getContext(), lm);
      const tm = cast.makeMascot(who, 160, 185, { s, facing, seed: 0.3, action: act, ...costumeOpts(cos) });
      tm.dist = t * 30;
      cast.updatePose(tm, t, reg);
      cast.drawMascot(b.getContext(), tm);
      n++;
      if (frameDiff(a, b)) bad.push(`${who}${cos ? "+" + cos : ""} ${act} s${s} t${t} f${facing}`);
    }
  }
  assert.equal(bad.length, 0, `${bad.length}/${n} frames differ, e.g.\n  ${bad.slice(0, 8).join("\n  ")}`);
});

test("duets (two tracks, contact points, split arm layers) draw the same pixels in both cores", () => {
  const duets = Object.keys(motions).filter((k) => !k.startsWith("_") && motions[k].tracks);
  assert.ok(duets.length >= 1);
  const bad = [];
  for (const name of duets) for (const [ka, kb] of [["tanu", "piyo"], ["daifuku", "neko"]]) for (const t of [0, 0.5, 1.1, 2.2]) {
    const s = 2.1, sep = (motions[name].sep || 37.4) * s;
    const run = (core, makeFn, upd, contact, drawDuet, draw, cv) => {
      const A = makeFn(ka, 160, 190), B = makeFn(kb, 160, 190);
      B.facing = -1;
      A.baseX = 160 - sep / 2; A.dir = 1; B.baseX = 160 + sep / 2; B.dir = -1;
      for (const [m, role] of [[A, "A"], [B, "B"]]) {
        m.x = m.baseX; m.action = `${name}.${role}`; m.actionStart = 0; m.dist = 0;
        upd(m, t);
        m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s;
      }
      contact(name, A, B);
      drawDuet(A, B, (m, extra = {}) => draw(cv.getContext(), { ...m, ...extra }), name);
    };
    const a = new PixelCanvas(), b = new PixelCanvas();
    run("labs", (k, x, y) => L.makeMascot(k, x, y, { s, facing: 1, seed: 0.3 }), (m, tt) => L.updatePose(m, tt), L.duetContact, L.drawDuet, L.drawMascot, a);
    run("ts", (k, x, y) => cast.makeMascot(k, x, y, { s, facing: 1, seed: 0.3 }), (m, tt) => cast.updatePose(m, tt, reg),
      (nm, A, B) => reg.duetContact(nm, A, B), (A, B, d, nm) => reg.drawDuet(A, B, d, nm), (c, m) => cast.drawMascot(c, m), b);
    if (frameDiff(a, b)) bad.push(`${name} ${ka}&${kb} t${t}`);
  }
  assert.equal(bad.length, 0, bad.join("\n"));
});

console.log(`\nALL ${passed} MASCOT PARITY TESTS PASSED!`);
