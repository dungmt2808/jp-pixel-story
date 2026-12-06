/**
 * Pixel parity: the TypeScript mascot core (web/src/engine/mascot/, used by the lessons) must draw EXACTLY what the
 * owner-approved lab core draws (labs/mascot-motion/mascots.js + keyframes.js, used by タヌ Studio and the episodes).
 * Every character x costume x action (code actions + every motion of motions.json) x size x time x facing, plus the
 * duets, is rasterized by both and every blit (position, size, RGBA bytes) is compared.
 * (The first run found TS `sit` and `talk` drifting from the lab: 2,100 of 15,600 frames differed.)
 * And every costume fits every body: each was drawn for one cast member and kept its numbers on the others; and a hug
 * holds every partner by the body (a crane's stands high on its legs).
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
  for (const name of duets) for (const [ka, kb] of [["tanu", "piyo"], ["daifuku", "neko"], ["piyo", "tsuru"], ["tsuru", "daifuku"], ["neko", "tsuru"]]) for (const t of [0, 0.5, 1.1, 2.2, 4.4]) {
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

// ------------------------------------------------------------------------------------ costumes on every body
/** the pixels one drawing puts in the frame (idle, s 3): [{x, y (body units from the feet), hex}], and its anchors */
function dressed(who, cos) {
  const cv = new PixelCanvas(), s = 3;
  const m = L.makeMascot(who, 160, 185, { s, facing: 1, seed: 0.3 });
  Object.assign(m, costumeOpts(cos), { action: "idle", actionStart: 0, dist: 0 });
  L.updatePose(m, 0.2);
  const anchors = L.drawMascot(cv.getContext(), m);
  const px = [];
  for (const bl of cv.blits) {
    const [x0, y0, wh] = bl.at.split(",");
    const [w, h] = wh.split("x").map(Number);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (bl.px[i + 3]) px.push({ x: +x0 + x, y: +y0 + y, ly: (+y0 + y - 185) / s, hex: "#" + [0, 1, 2].map((k) => bl.px[i + k].toString(16).padStart(2, "0")).join("") });
    }
  }
  return { px, eyeY: (anchors.eyeL[1] - 185) / s };
}
const colored = (px, hexes) => px.filter((q) => hexes.includes(q.hex));
const NAVY = ["#3d4a78", "#2c3660"], PURPLE = ["#8b6db8", "#6a4f94"], STRAW = ["#d9b56a", "#b08a46"], RED = ["#d9445a", "#a83246"], APRON = ["#f4efe2", "#ddd5c2"];

test("every costume sits on every body: hats and headscarves on the head, clothes below the face and off a crane's legs, the flower shown", () => {
  const bad = [];
  for (const who of T.BUILTIN_MASCOT_KEYS) {
    const bird = (L.DEFS[who].skeleton || "biped") === "bird";
    const naked = new Set(dressed(who, "").px.map((q) => `${q.x},${q.y}`));
    // おじいさん: the jacket below the eyes (it covered ピヨ's face); the kasa ON the head (it floated over ピヨ / ダイフク
    // and sat on the crane's neck)
    const oj = dressed(who, "ojiisan+kasa");
    const navy = colored(oj.px, NAVY), straw = colored(oj.px, STRAW);
    if (!navy.length || Math.min(...navy.map((q) => q.ly)) <= oj.eyeY) bad.push(`${who}+ojiisan: the jacket reaches the eyes`);
    if (!straw.length || Math.max(...straw.map((q) => q.ly)) > oj.eyeY + 1) bad.push(`${who}+ojiisan+kasa: the kasa is not above the eyes`);
    if (!straw.some((q) => [[0, 0], [0, 1], [1, 0], [-1, 0], [0, -1]].some(([dx, dy]) => naked.has(`${q.x + dx},${q.y + dy}`)))) bad.push(`${who}+ojiisan+kasa: the kasa floats off the head`);
    // おばあさん: the headscarf above the eyes (it was round タヌ's neck)
    const ob = dressed(who, "obaasan");
    const purple = colored(ob.px, PURPLE);
    if (!purple.length || Math.min(...purple.map((q) => q.ly)) >= ob.eyeY) bad.push(`${who}+obaasan: no headscarf above the eyes`);
    // むすめ: the flower is seen (it was drawn behind タヌ's / ダイフク's head)
    const mu = dressed(who, "musume");
    if (!mu.px.some((q) => q.hex === "#ff9fc0")) bad.push(`${who}+musume: no flower`);
    // a crane's clothes stay on its body: its legs (the lowest 14 units) are free
    if (bird) for (const [cos, d, hexes] of [["ojiisan", oj, NAVY], ["obaasan", ob, APRON], ["musume", mu, RED]]) {
      const low = colored(d.px, hexes).filter((q) => q.ly > -14);
      if (low.length) bad.push(`${who}+${cos}: ${low.length} px of clothes on the legs`);
    }
  }
  assert.deepEqual(bad, []);
});

// ------------------------------------------------------------------------------------ a hug on every pair
test("a hug holds a crane by its body, not its legs; a short mochi hugs the legs and keeps its nubs low", () => {
  const bad = [];
  const hugs = Object.keys(motions).filter((k) => !k.startsWith("_") && motions[k].contact);
  assert.ok(hugs.length >= 1);
  const reach = L.applyReach, targets = [];
  L.applyReach = (m, T, hand, maxLen) => { targets.push({ who: m.key, T, w: (hand === "R" ? m.pose.reachR : m.pose.reachL) || 0 }); return reach(m, T, hand, maxLen); };
  try {
    for (const name of hugs) for (const [ka, kb] of [["tanu", "tsuru"], ["tsuru", "tanu"], ["daifuku", "tsuru"], ["tsuru", "daifuku"], ["neko", "tsuru"], ["piyo", "tsuru"]]) {
      const s = 2.1, sep = (motions[name].sep || 37.4) * s;
      const A = L.makeMascot(ka, 160, 190, { s, facing: 1, seed: 0.3 }), B = L.makeMascot(kb, 160, 190, { s, facing: 1, seed: 0.3 });
      B.facing = -1;
      A.baseX = 160 - sep / 2; A.dir = 1; B.baseX = 160 + sep / 2; B.dir = -1;
      for (const [m, role] of [[A, "A"], [B, "B"]]) {
        m.x = m.baseX; m.action = `${name}.${role}`; m.actionStart = 0; m.dist = 0;
        L.updatePose(m, motions[name].dur * 0.5);
        m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s;
      }
      targets.length = 0;
      L.duetContact(name, A, B);
      const crane = A.key === "tsuru" ? A : B, other = crane === A ? B : A;
      // the crane's body is y -29.4..-16.6 above its feet; its legs below
      for (const q of targets.filter((q) => q.who === other.key && q.w > 0.5)) {
        const ly = (q.T[1] - crane.y) / crane.s;
        if (ly > -16) bad.push(`${name} ${ka}&${kb}: ${other.key} reaches the crane at y ${ly.toFixed(1)} (its legs)`);
      }
      const wingY = other.pose.wingLY;
      if (other.def.wingReach && wingY != null && wingY > -16) bad.push(`${name} ${ka}&${kb}: the far wing goes round the legs (y ${wingY.toFixed(1)})`);
      // ダイフク's nubs stay below its upper body (they rose to the crane's body and floated over its head)
      if (other.key === "daifuku") for (const [f, y0, k] of [["armR", -8, 3.4], ["armL", -7.5, 3.2]]) {
        const hy = y0 - (other.pose[f] || 0) * k;
        if (hy < -14.05) bad.push(`${name} ${ka}&${kb}: daifuku's ${f} nub at y ${hy.toFixed(1)} floats up`);
      }
    }
  } finally { L.applyReach = reach; }
  assert.deepEqual(bad, []);
});

// ------------------------------------------------------------------------------------ a one-sided hug
test("hug_one: only A hugs — near arm in front then round B's back (under B), far arm from behind to B's front (over B), both on their shoulders at their own length", () => {
  const name = "hug_one", d = motions[name];
  assert.ok(d && d.layerOrder === "wrapA", "hug_one draws A, then B, then A's front arm (wrapA)");
  const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
  const SH = L.SHOULDER, ST = L.SHOULDER_TURNED;
  const bad = [];
  for (const ka of ["tanu", "neko"]) for (const kb of ["tanu", "piyo", "daifuku", "neko", "tsuru"]) {
    const s = 2, sep = d.sep * s;
    for (let t = 0; t <= d.dur + 1e-9; t += 0.1) {
      const A = L.makeMascot(ka, 160, 190, { s, facing: 1, seed: 0.3 }), B = L.makeMascot(kb, 160, 190, { s, facing: 1, seed: 0.3 });
      B.facing = -1;
      A.baseX = 160 - sep / 2; A.dir = 1; B.baseX = 160 + sep / 2; B.dir = -1;
      for (const [m, role] of [[A, "A"], [B, "B"]]) {
        m.x = m.baseX; m.action = `${name}.${role}`; m.actionStart = 0; m.dist = 0;
        L.updatePose(m, t);
        m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s;
      }
      L.duetContact(name, A, B);
      const P = A.pose, g = A.def.build(P), G = g.geo, at = `${ka}&${kb} t${t.toFixed(1)}`;
      // never stretched, never pulled off the shoulder
      if ((P.armRLen || 1) > 1 + 1e-9 || (P.armLLen || 1) > 1 + 1e-9) bad.push(`${at}: arm stretched (${P.armRLen}, ${P.armLLen})`);
      if (P.armRX || P.armRY) bad.push(`${at}: near shoulder shifted`);
      if (!near(G.shN[0], SH[0]) || !near(G.shN[1], SH[1])) bad.push(`${at}: near arm off its shoulder`);
      if (!near(Math.hypot(G.hN[0] - G.shN[0], G.hN[1] - G.shN[1]), 5.2)) bad.push(`${at}: near arm length`);
      if (!near(Math.hypot(G.hF[0] - G.shF[0], G.hF[1] - G.shF[1]), 5.2)) bad.push(`${at}: far arm length`);
      const armN = g.parts.filter((q) => q.tag === "armN");
      if (t < 0.05) {
        // the start: far arm behind the body, near arm in front (and over the partner)
        if (!near(G.shF[0], -SH[0]) || G.fz !== 1 || G.ftag) bad.push(`${at}: far arm not behind at the start`);
        if (!armN.length || armN.some((q) => q.z < 10)) bad.push(`${at}: near arm not the front arm at the start`);
      }
      if (t >= 2.6 && t <= 4.6) {
        // the hug: far shoulder turned to the front, its paw on B's body; the near arm round B's back (untagged: under B)
        if (!near(G.shF[0], ST[0]) || !near(G.shF[1], ST[1]) || G.ftag !== "armN") bad.push(`${at}: far arm not turned to the front`);
        if (!armN.length || armN.some((q) => q.z >= 10)) bad.push(`${at}: the near arm is drawn over B`);
        const lx = ((A.x + G.hF[0] * s - B.x) / B.s) * B.facing, ly = (A.y + G.hF[1] * s - B.y) / B.s;
        if (lx < 0 || lx > 12.5 || ly < -30 || ly > -4) bad.push(`${at}: far paw off B's body (${lx.toFixed(1)}, ${ly.toFixed(1)})`);
      }
    }
  }
  // wrapA: A without its front arm, then B, then A's front arm
  const calls = [];
  L.drawDuet({ key: "A", pose: {} }, { key: "B", pose: {} }, (m, o = {}) => calls.push(`${m.key}${o.only ? "+" + o.only : ""}${o.skip ? "-" + o.skip : ""}`), name);
  assert.deepEqual(calls, ["A-armN", "B", "A+armN"]);
  assert.deepEqual(bad, []);
});

console.log(`\nALL ${passed} MASCOT PARITY TESTS PASSED!`);
