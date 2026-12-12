/**
 * Golden output of the lab mascot core — labs/mascot-motion/mm_core.js as タヌ Studio, the episodes and the Node tools
 * import it (mascot_lab.mjs LAB_CORE) — recorded from the owner-approved core, so that the core can change hands (the
 * lab's own mascots.js + keyframes.js → one build of the TypeScript core → an ES module) without one pixel or one answer
 * changing:
 *   - frames: every code action on every character (sizes, times, mirrored) and the costumes, hashed per group;
 *   - motions: every motion / duet of motions.json, keyed by a hash of its spec (and of the motions it is built on), so
 *     an edited or new motion is skipped (noted), never failed: the data is the studio's, the code is what is pinned;
 *   - api: what each MM function answers on fixed inputs (checks and their messages, pack order, lip sync, blending,
 *     reach, springs, duet contact and layer order, the cast loader, the raster cache…) and the shape of the API itself;
 *   - the lab's modules: no window.MM left, every page script a module, mm.js re-exports every module's names.
 * UPDATE_GOLDEN=1 rewrites mascot_golden.json (only after a change that is meant to change what the core draws or says).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LABS, PixelCanvas, loadLabCore, withGlobals } from "./mascot_lab.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = path.join(here, "mascot_golden.json");
const UPDATE = process.env.UPDATE_GOLDEN === "1";
const motionsPack = JSON.parse(fs.readFileSync(path.join(LABS, "motions.json"), "utf8"));

// ------------------------------------------------------------------------------------ helpers
const r4 = (v) => { const r = Math.round(v * 1e4) / 1e4; return Object.is(r, -0) ? 0 : r; };
/** a JSON-safe, rounded copy: functions → "ƒ", undefined → "∅", NaN / ±Infinity as text */
function plain(v) {
  if (typeof v === "number") return Number.isFinite(v) ? r4(v) : String(v);
  if (typeof v === "function") return "ƒ";
  if (v === undefined) return "∅";
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = plain(v[k]); return o; }
  return v;
}
const sha = (...parts) => { const h = crypto.createHash("sha256"); for (const p of parts) h.update(p); return h.digest("hex").slice(0, 16); };
/** one frame: the blits (where, size, RGBA) and the anchors drawMascot answers */
function frame(MM, m, draw = (ctx) => MM.drawMascot(ctx, m)) {
  const cv = new PixelCanvas();
  const anchors = draw(cv.getContext());
  const h = crypto.createHash("sha256");
  for (const b of cv.blits) { h.update(b.at); h.update(b.px); }
  h.update(JSON.stringify(plain(anchors ?? null)));
  return h.digest("hex").slice(0, 16);
}
const costumeOf = (cos) => { const [c, x] = cos.split("+"); return { costume: c || undefined, costumeOpts: x ? { kasa: true } : {} }; };
function solo(MM, who, act, { s, t, facing, cos = "" }) {
  const m = MM.makeMascot(who, 160, 185, { s, facing, seed: 0.3 });
  Object.assign(m, costumeOf(cos), { action: act, actionStart: 0, dist: t * 30 });
  MM.updatePose(m, t);
  return frame(MM, m);
}
function duetFrame(MM, name, ka, kb, t) {
  const s = 2.1, sep = (motionsPack[name].sep || 37.4) * s;
  const A = MM.makeMascot(ka, 160, 190, { s, facing: 1, seed: 0.3 }), B = MM.makeMascot(kb, 160, 190, { s, facing: 1, seed: 0.3 });
  B.facing = -1;
  A.baseX = 160 - sep / 2; A.dir = 1; B.baseX = 160 + sep / 2; B.dir = -1;
  for (const [m, role] of [[A, "A"], [B, "B"]]) {
    m.x = m.baseX; m.action = `${name}.${role}`; m.actionStart = 0; m.dist = 0;
    MM.updatePose(m, t);
    m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s;
  }
  MM.duetContact(name, A, B);
  return frame(MM, null, (ctx) => { MM.drawDuet(A, B, (m, extra = {}) => MM.drawMascot(ctx, { ...m, ...extra }), name); return [plain(A.pose), plain(B.pose)]; });
}
/** a console that records what the core says */
function recordingConsole() {
  const said = [];
  return { said, error: (...a) => said.push(["error", a.join(" ")]), warn: (...a) => said.push(["warn", a.join(" ")]), log: () => {}, info: () => {} };
}

// ------------------------------------------------------------------------------------ frames (code)
const CAST = ["tanu", "piyo", "daifuku", "neko", "tsuru"];
const COSTUMED = ["idle", "sit", "walk", "bow", "cry", "weave"];
function codeFrames(MM) {
  const out = {};
  for (const who of CAST) for (const act of MM.BUILTIN_ACT) {
    const hs = [];
    for (const s of [1, 1.4, 3]) for (const t of [0, 0.37, 1.6]) for (const facing of [1, -1]) {
      if (facing === -1 && s !== 1.4) continue;
      hs.push(solo(MM, who, act, { s, t, facing }));
    }
    // a blink (seed 0.3: every 3.4 s from 2.89 s) and a later glance
    for (const t of [2.95, 5.3]) hs.push(solo(MM, who, act, { s: 1.4, t, facing: 1 }));
    out[`${who} ${act}`] = sha(hs.join(""));
  }
  for (const who of CAST) for (const cos of ["ojiisan", "ojiisan+kasa", "obaasan", "musume"]) for (const act of COSTUMED) {
    out[`${who}+${cos} ${act}`] = sha([1.4, 3].map((s) => solo(MM, who, act, { s, t: 0.37, facing: 1, cos })).join(""));
  }
  return out;
}

// ------------------------------------------------------------------------------------ frames (motions.json)
/** the spec of a motion and every motion of the pack it is built on */
function specHash(name) {
  const seen = new Set(), parts = [];
  const add = (n) => {
    const own = motionsPack[n] ? n : /^(.*)\.(A|B)$/.exec(n)?.[1];
    if (!own || !motionsPack[own] || seen.has(own)) return;
    seen.add(own);
    parts.push(JSON.stringify([own, motionsPack[own]]));
    if (typeof motionsPack[own].base === "string") add(motionsPack[own].base);
  };
  add(name);
  return sha(parts.join("\n"));
}
function motionFrames(MM) {
  const out = {};
  for (const name of Object.keys(motionsPack).filter((k) => !k.startsWith("_"))) {
    const d = motionsPack[name];
    const hs = [];
    if (d.tracks) {
      for (const [ka, kb] of [["tanu", "piyo"], ["daifuku", "neko"], ["piyo", "tsuru"], ["tsuru", "daifuku"], ["neko", "tsuru"]]) {
        for (const t of [0, 0.5, 1.1, 2.2, 4.4]) hs.push(duetFrame(MM, name, ka, kb, t));
      }
    } else {
      for (const who of CAST) {
        for (const t of [0, 0.37, 1.6, d.dur * 0.5]) hs.push(solo(MM, who, name, { s: 1.4, t, facing: 1 }));
        hs.push(solo(MM, who, name, { s: 1.4, t: 0.37, facing: -1 }), solo(MM, who, name, { s: 3, t: 0.37, facing: 1 }));
      }
    }
    out[name] = { spec: specHash(name), frames: sha(hs.join("")) };
  }
  return out;
}

// ------------------------------------------------------------------------------------ api (fixed inputs only)
const KUMA = { kind: "biped", name: "クマ", ears: "round", tail: "bushy", whiskers: true, bowtie: "#2a6bd1", height: 36,
  colors: { fur: "#8a5a3c", furD: "#6b4430", furL: "#a97a5a", belly: "#f1dcc0", bellyD: "#d9bf9c", dark: "#3a2620", darkD: "#2a1a14", nose: "#3a2620" } };
const SAGI = { kind: "bird", name: "サギ", colors: { body: "#f4f6fa", bodyD: "#cfd6e2", tail: "#f4f6fa", tip: "#9aa4b4", neck: "#f4f6fa", crown: "#f4f6fa", beak: "#e8b23c", beakD: "#b8862a", leg: "#2a2a30" } };
const EASE_SPECS = [[0.42, 0, 0.58, 1], [0.1, 0.7, 0.3, 1], [1.2, 0, 0.5, 1], [0.1, 0.2, 0.3], "inOut", "back", "nope", null, undefined, { x: 1 }, [0.2, "a", 0.3, 1]];
const KS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];

/** each probe gets a fresh core (with a recording console) and answers a JSON-able value */
const PROBES = {
  surface: (MM) => Object.keys(MM).sort().map((k) => `${k}:${Array.isArray(MM[k]) ? "array" : typeof MM[k]}`),
  consts: (MM) => plain({
    OUTLINE: MM.OUTLINE, SHOULDER: MM.SHOULDER, SHOULDER_TURNED: MM.SHOULDER_TURNED, RASTER_CACHE_MAX: MM.RASTER_CACHE_MAX,
    BUILTIN_ACT: MM.BUILTIN_ACT, builtinActFrozen: Object.isFrozen(MM.BUILTIN_ACT), ACT: Object.keys(MM.ACT),
    BUILTIN_DEFS: MM.BUILTIN_DEFS, builtinDefsFrozen: Object.isFrozen(MM.BUILTIN_DEFS), DEFS: Object.keys(MM.DEFS),
    defs: Object.fromEntries(Object.entries(MM.DEFS).map(([k, d]) => [k, Object.keys(d).sort().map((f) => `${f}:${typeof d[f]}`)])),
    COSTUMES: Object.keys(MM.COSTUMES), COLORS: MM.COLORS, DEFAULT_COLORS: MM.DEFAULT_COLORS, PALETTE_GROUPS: MM.PALETTE_GROUPS,
    GUEST_SCHEMA: MM.GUEST_SCHEMA, RANGE: MM.RANGE, EYES: MM.EYES, MOUTHS: MM.MOUTHS, DUET_LAYERS: MM.DUET_LAYERS, FIELD_DOC: MM.FIELD_DOC,
    BASE: MM.BASE, EASE: Object.keys(MM.EASE), MOTIONS: Object.keys(MM.MOTIONS), DUETS: Object.keys(MM.DUETS),
  }),
  ease: (MM) => plain({
    named: Object.fromEntries(Object.entries(MM.EASE).map(([k, f]) => [k, KS.map(f)])),
    bezier: [[0.42, 0, 0.58, 1], [0.1, 0.7, 0.3, 1], [0.68, -0.55, 0.27, 1.55]].map((b) => KS.map(MM.cubicBezier(...b))),
    specs: EASE_SPECS.map((s) => [MM.isBezierSpec(s), MM.checkEaseSpec(s), MM.checkEaseSpec(s) ? KS.map(MM.resolveEase(s)) : null]),
    unknownName: KS.map(MM.resolveEase("nope")), none: KS.map(MM.resolveEase(undefined)),
  }),
  checkMotion: (MM) => {
    const ok = { dur: 1, keys: [{ t: 0, armR: 0.5 }, { t: 1, armR: 1, ease: "inOut" }] };
    const cases = {
      ok, dur0: { ...ok, dur: 0 }, dur25: { ...ok, dur: 25 }, interp: { ...ok, interp: "spline" }, channel: { ...ok, interp: "channel" }, oneKey: { dur: 1, keys: [{ t: 0 }] },
      noKeys: { dur: 1 }, order: { dur: 1, keys: [{ t: 0.5 }, { t: 0.2 }] }, late: { dur: 1, keys: [{ t: 0 }, { t: 1.5 }] },
      ease: { dur: 1, keys: [{ t: 0 }, { t: 1, ease: "wobble" }] }, bezier: { dur: 1, keys: [{ t: 0 }, { t: 1, ease: [0.2, 0, 0.4, 1] }] },
      easesArray: { dur: 1, keys: [{ t: 0 }, { t: 1, eases: [] }] }, easesField: { dur: 1, keys: [{ t: 0 }, { t: 1, eases: { nose: "in", eyes: "out", armR: "zz" } }] },
      eyes: { dur: 1, keys: [{ t: 0, eyes: "glare" }, { t: 1, eyes: "happy" }] }, mouth: { dur: 1, keys: [{ t: 0, mouth: "o" }, { t: 1, mouth: "yell" }] },
      emit: { dur: 1, keys: [{ t: 0, emit: { sfx: "pop" } }, { t: 1 }] }, field: { dur: 1, keys: [{ t: 0, wings: 1 }, { t: 1 }] },
      range: { dur: 1, keys: [{ t: 0, armR: 9 }, { t: 1, hop: -1 }] }, baseCode: { ...ok, base: "sit" }, baseMissing: { ...ok, base: "zz_none" },
      main: { ...ok, main: "X" }, mainR: { ...ok, main: "R" },
    };
    return Object.fromEntries(Object.entries(cases).map(([k, m]) => [k, MM.checkMotion(k, m)]));
  },
  checkDuet: (MM) => {
    const tr = [{ t: 0, armR: 0 }, { t: 1, armR: 1 }];
    const ok = { dur: 1, tracks: { A: tr, B: tr } };
    const cases = {
      ok, noTracks: { dur: 1 }, oneTrack: { dur: 1, tracks: { A: tr } }, sep: { ...ok, sep: 3 }, layer: { ...ok, layerOrder: "ZA" },
      third: { dur: 1, tracks: { A: tr, B: tr, C: [{ t: 0, armR: 9 }] } }, badTrack: { dur: 1, tracks: { A: tr, B: [{ t: 0, nope: 1 }, { t: 1 }] } },
      contactRole: { ...ok, contact: { C: { R: [1, 2] } } }, contactHand: { ...ok, contact: { A: { X: [1, 2] } } },
      contactFar: { ...ok, contact: { A: { R: [50, 2] } } }, contactShort: { ...ok, contact: { B: { L: [1] } } }, contactOk: { ...ok, contact: { A: { R: [8, -18, 1.4] }, B: { L: [6, -16] } } },
    };
    return Object.fromEntries(Object.entries(cases).map(([k, d]) => [k, MM.checkDuet(k, d)]));
  },
  checkCharacter: (MM) => {
    const cases = {
      kuma: ["kuma", KUMA], sagi: ["sagi", SAGI], key: ["Kuma!", KUMA], kind: ["kuma", { ...KUMA, kind: "fish" }], name: ["kuma", { ...KUMA, name: "" }],
      missing: ["kuma", { ...KUMA, colors: { fur: "#000000" } }], hex: ["kuma", { ...KUMA, colors: { ...KUMA.colors, fur: "red" } }],
      ears: ["kuma", { ...KUMA, ears: "floppy" }], tail: ["kuma", { ...KUMA, tail: "fan" }], bowtie: ["kuma", { ...KUMA, bowtie: "blue" }],
      height: ["kuma", { ...KUMA, height: 50 }], birdMissing: ["sagi", { ...SAGI, colors: { body: "#ffffff" } }],
    };
    return Object.fromEntries(Object.entries(cases).map(([k, [key, spec]]) => [k, MM.checkCharacter(key, spec)]));
  },
  packOrder: (MM) => {
    const pack = { _doc: "x", a: { base: "b" }, b: { base: "sit" }, c: { base: "zz" }, d: { base: "e" }, e: { base: "d" }, f: { base: "du.A" },
      du: { tracks: { A: [], B: [] } }, g: { base: "c" }, h: {} };
    return MM.packOrder(pack, (n) => ["sit", "idle"].includes(n));
  },
  defineMotion: (MM, con) => {
    let thrown = null;
    try { MM.defineMotion("bad", { dur: 0, keys: [] }); } catch (e) { thrown = e.message; }
    let duetThrown = null;
    try { MM.defineDuet("badd", { dur: 1, tracks: { A: [] } }); } catch (e) { duetThrown = e.message; }
    const m = { dur: 0.8, base: "sit", main: "R", keys: [{ t: 0, armR: 0.2, eyes: "happy" }, { t: 0.4, armL: 1, ease: "out" }, { t: 0.8, armR: 1.4, eases: { armR: "back" } }] };
    MM.defineMotion("zz_m", m);
    const stored = MM.MOTIONS.zz_m;
    return plain({ thrown, duetThrown, said: con.said.splice(0), filled: stored._filled, channels: stored._channels, fields: Object.keys(stored).sort(), inAct: typeof MM.ACT.zz_m, bad: "bad" in MM.MOTIONS });
  },
  loadMotions: (MM, con) => {
    const errs = MM.loadMotions({ _doc: "d", zz_kid: { dur: 1, base: "zz_mom", keys: [{ t: 0, armR: 1 }, { t: 1, armR: 0 }] }, zz_mom: { dur: 1, base: "sit", keys: [{ t: 0, armL: 1 }, { t: 1, armL: 0 }] },
      zz_bad: { dur: 1, keys: [{ t: 0, armR: 99 }, { t: 1 }] }, zz_orphan: { dur: 1, base: "zz_bad", keys: [{ t: 0 }, { t: 1 }] }, zz_lost: { dur: 1, base: "nowhere", keys: [{ t: 0 }, { t: 1 }] },
      zz_du: { dur: 1, sep: 30, tracks: { A: [{ t: 0, armR: 0 }, { t: 1, armR: 1 }], B: [{ t: 0, armL: 0 }, { t: 1, armL: 1 }] } } });
    return { errs, said: con.said.splice(0), motions: Object.keys(MM.MOTIONS), duets: Object.keys(MM.DUETS), acts: Object.keys(MM.ACT).filter((k) => k.startsWith("zz")) };
  },
  playKeys: (MM) => {
    MM.defineMotion("zz_hold", { dur: 1, loop: true, keys: [{ t: 0, armR: 0, eyes: "dot", mouth: "o" }, { t: 0.4, armR: 1, hop: 4, eyes: "happy", eases: { hop: "bounce" } }, { t: 1, armR: 0, ease: [0.3, 0, 0.6, 1] }] });
    MM.defineMotion("zz_once", { dur: 1, keys: [{ t: 0, lean: 0.2 }, { t: 0.5, lean: -0.2, ease: "step" }, { t: 1, lean: 0.1 }] });
    MM.defineMotion("zz_chan", { dur: 2, loop: true, interp: "channel", keys: [{ t: 0, armR: 0, armL: 1 }, { t: 0.5, armR: 1 }, { t: 1.5, armL: 0, mouth: "a", ease: "out" }, { t: 2, armR: 0 }] });
    const ts = [-0.3, 0, 0.1, 0.2, 0.4, 0.55, 0.9, 1, 1.25, 1.8, 2.1, 3.3];
    return plain(Object.fromEntries(["zz_hold", "zz_once", "zz_chan"].map((n) => [n, ts.map((t) => MM.playKeys(MM.MOTIONS[n], t))])));
  },
  motionActions: (MM) => {
    MM.defineMotion("zz_sit_wave", { dur: 1, loop: true, base: "sit", main: "R", keys: [{ t: 0, armR: 0.5 }, { t: 1, armR: 1.5 }] });
    MM.defineMotion("zz_mainL", { dur: 1, main: "L", keys: [{ t: 0, armL: 0.5 }, { t: 1, armL: 1.5 }] });
    MM.defineMotion("zz_stroll", { dur: 1, loop: true, keys: [{ t: 0, gait: 0.5, legL: 0.2 }, { t: 1, gait: 1, legL: 0 }] });
    const out = {};
    for (const n of ["zz_sit_wave", "zz_mainL", "zz_stroll"]) for (const facing of [1, -1]) {
      const m = MM.makeMascot("tanu", 100, 180, { s: 2, facing, seed: 0.3 });
      m.dist = 7.5;
      out[`${n} f${facing}`] = [0, 0.3, 0.75].map((t) => MM.ACT[n](t, m));
    }
    return plain(out);
  },
  motionEvents: (MM) => {
    MM.defineMotion("zz_emit", { dur: 1, loop: true, keys: [{ t: 0, emit: { sfx: "a" } }, { t: 0.5, emit: { sfx: "b" } }, { t: 1, emit: { sfx: "c" } }] });
    MM.defineMotion("zz_emit1", { dur: 1, keys: [{ t: 0.2, emit: "x" }, { t: 0.8, emit: "y" }] });
    const w = [[0, 0.5], [0.4, 0.6], [0.9, 1.1], [0.6, 2.7], [-0.1, 0.1], [1, 2]];
    return { loop: w.map(([a, b]) => MM.motionEvents("zz_emit", a, b)), once: w.map(([a, b]) => MM.motionEvents("zz_emit1", a, b)), unknown: MM.motionEvents("zz_none", 0, 1) };
  },
  unregister: (MM) => {
    const tr = [{ t: 0, armR: 0 }, { t: 1, armR: 1 }];
    MM.defineMotion("zz_a", { dur: 1, keys: tr });
    MM.defineMotion("__keep", { dur: 1, keys: tr });
    MM.defineDuet("zz_d", { dur: 1, tracks: { A: tr, B: tr } });
    MM.defineMotion("wave", { dur: 1, keys: tr }); // a motion named like a code action
    const before = { motions: Object.keys(MM.MOTIONS), duets: Object.keys(MM.DUETS), acts: Object.keys(MM.ACT).filter((k) => /zz|__|wave/.test(k)) };
    MM.unregisterMotion("zz_d");
    const afterOne = { motions: Object.keys(MM.MOTIONS), duets: Object.keys(MM.DUETS), acts: Object.keys(MM.ACT).filter((k) => /zz|__|wave/.test(k)) };
    MM.clearMotions();
    const afterClear = { motions: Object.keys(MM.MOTIONS), acts: Object.keys(MM.ACT).filter((k) => /zz|__|wave/.test(k)), wave: typeof MM.ACT.wave, waveIsMotion: MM.ACT.wave(0.5, MM.makeMascot("tanu", 0, 0, { seed: 0.3 })).armR };
    MM.clearMotions("");
    return plain({ before, afterOne, afterClear, all: Object.keys(MM.MOTIONS), builtins: MM.BUILTIN_ACT.every((n) => typeof MM.ACT[n] === "function") });
  },
  lip: (MM) => {
    const tl = MM.lipTimeline("こんにちは、きょうは　いいてんきですね！ちゃっとーっ。カッパ?");
    const slow = MM.lipTimeline("あいうえお", 0.2);
    const ts = [-0.1, 0, 0.05, 0.11, 0.12, 0.2, 0.33, 0.5, 0.9, 1.4, 2, 2.6, 3.4, 9];
    const env = { ...MM.lipTimeline("あいうえお"), env: [0, 0.1, 0.2, 0.5, 0.9, 0.3, 0.13, 0.6], audioDur: 0.7, scale: 1.1 };
    const vv = { vv: [[0, "a"], [0.1, "i"], [0.25, "n"], [0.3, "o"]], audioDur: 0.5 };
    return plain({ tl, slow, empty: MM.lipTimeline(""), at: ts.map((t) => MM.mouthAt(tl, t)), env: ts.map((t) => MM.mouthAt(env, t)), vv: ts.map((t) => MM.mouthAt(vv, t)), none: MM.mouthAt(null, 0) });
  },
  makeMascot: (MM) => {
    const a = MM.makeMascot("piyo", 10, 20, { s: 2, facing: -1, action: "wave", seed: 1.25 });
    const b = MM.makeMascot("neko", 1, 2);
    const z = MM.makeMascot("piyo", 1, 2, { s: 0, facing: 0, seed: 0 });
    const u = MM.makeMascot("nobody", 1, 2, { seed: 0.3 });
    return plain({ a: { ...a, def: a.def === MM.DEFS.piyo }, keysA: Object.keys(a), b: { ...b, def: b.def === MM.DEFS.neko, seed: [typeof b.seed, b.seed >= 0 && b.seed < 3] }, keysB: Object.keys(b),
      z: { ...z, def: true }, unknown: { key: u.key, def: u.def === undefined } });
  },
  updatePose: (MM) => {
    const out = {};
    const m = MM.makeMascot("tanu", 100, 180, { s: 2, seed: 0.3 });
    MM.updatePose(m, 0.5);
    MM.setAction(m, "wave", 1);
    out.set = { action: m.action, prevAction: m.prevAction, prevStart: m.prevStart, actionStart: m.actionStart };
    MM.setAction(m, "wave", 1.5);
    out.same = { actionStart: m.actionStart, prevAction: m.prevAction };
    out.blend = [1, 1.04, 1.08, 1.12, 1.16, 1.3].map((t) => MM.updatePose(m, t));
    m.turnOverride = -0.4; m.eyesOverride = "star";
    out.overrides = MM.updatePose(m, 1.4);
    delete m.turnOverride; delete m.eyesOverride;
    m.lip = MM.lipTimeline("こんにちは"); m.lipStart = 2;
    out.lip = [1.9, 2, 2.1, 2.3, 2.5, 2.62, 2.7].map((t) => { const p = MM.updatePose(m, t); return [p.mouth, m.lip ? "lip" : "done"]; });
    const u = MM.makeMascot("piyo", 100, 180, { s: 2, seed: 0.3, action: "zz_unknown" });
    const i = MM.makeMascot("piyo", 100, 180, { s: 2, seed: 0.3 });
    out.unknownIsIdle = JSON.stringify(plain(MM.updatePose(u, 0.7))) === JSON.stringify(plain(MM.updatePose(i, 0.7)));
    const p = MM.makeMascot("daifuku", 100, 180, { s: 2, seed: 0.3, action: "hop" });
    p.prevAction = "zz_gone"; p.prevStart = 0; p.actionStart = 1;
    out.unknownPrev = MM.updatePose(p, 1.05);
    for (const who of CAST) for (const act of ["walk", "run", "sit", "cry", "sleep"]) {
      const q = MM.makeMascot(who, 100, 180, { s: 1.5, seed: 0.7, action: act });
      q.dist = 12.3;
      out[`${who} ${act}`] = MM.updatePose(q, 2.345);
    }
    return plain(out);
  },
  reach: (MM) => {
    const out = {};
    for (const who of CAST) for (const which of ["R", "L"]) for (const variant of ["plain", "turn", "front"]) for (const w of [0, 0.5, 1]) {
      const m = MM.makeMascot(who, 120, 180, { s: 2, facing: who === "piyo" ? -1 : 1, seed: 0.3, action: "idle" });
      MM.updatePose(m, 0.4);
      Object.assign(m.pose, { reachR: w, reachL: w }, variant === "turn" ? { armLTurn: 1 } : variant === "front" ? { armFront: 1 } : {});
      MM.applyReach(m, [138, 158], which, which === "L" ? 1.6 : undefined);
      const p = m.pose;
      out[`${who} ${which} ${variant} ${w}`] = [p.armR, p.armRLen, p.armL, p.armLLen];
    }
    const m = MM.makeMascot("tanu", 120, 180, { s: 2, seed: 0.3 });
    MM.updatePose(m, 0); m.pose.reachR = 1;
    MM.applyReach(m, null, "R");
    out.noTarget = [m.pose.armR, m.pose.armRLen];
    return plain(out);
  },
  springs: (MM) => {
    const m = MM.makeMascot("tanu", 100, 180, { s: 2, seed: 0.3, action: "walk" });
    const out = [MM.stepSprings(null, 0.1) ?? null];
    for (let i = 0; i < 8; i++) {
      MM.updatePose(m, i / 30);
      m.x += 3; m.pose.hop = (i % 3) * 2; m.pose.lean = i * 0.03;
      MM.stepSprings(m, i === 5 ? 0.5 : 1 / 30);
      out.push([m.pose.leaf, m.pose.tail, m.pose.headTilt, { ...m.springs.leaf }, { ...m.springs.tail }, { ...m.springs.headTilt }]);
    }
    return plain(out);
  },
  geometry: (MM) => {
    const ik = [[[0, 0], [3, 4], 3, 3, 1], [[0, 0], [3, 4], 3, 3, -1], [[0, 0], [30, 4], 3, 3, 1], [[1, 1], [1, 1], 3, 3, 1], [[0, 0], [0.5, 0], 3, 3, 1]].map((a) => MM.solveTwoBoneIK(...a));
    const m = MM.makeMascot("neko", 120, 180, { s: 2, facing: -1, seed: 0.3 });
    MM.updatePose(m, 0.3);
    Object.assign(m.pose, { lean: 0.3, hop: 4, sq: 0.1, roll: 0.2, turn: 0.6 });
    const pts = [[0, 0], [5, -10], [-3, -20]];
    return plain({ ik, l2w: pts.map(([u, v]) => MM.localToWorld(m, m.pose, u, v)), w2l: pts.map(([u, v]) => MM.worldToLocal(m, m.pose, 120 + u, 180 + v)),
      nearTag: [{}, { armMain: 1 }, { armLTurn: 0.2 }, { armMain: 0.4 }].map((p) => MM.nearTag(p) ?? null) });
  },
  duet: (MM) => {
    MM.defineDuet("zz_hug", { dur: 2, sep: 30, layerOrder: "auto", contact: { A: { R: [6, -14, 1.6], L: [4, -12] }, B: { L: [5, -15] } },
      tracks: { A: [{ t: 0, reachR: 0, reachL: 0 }, { t: 1, reachR: 1, reachL: 1, armLTurn: 1 }, { t: 2, reachR: 1, reachL: 1, armLTurn: 1 }], B: [{ t: 0, reachL: 0 }, { t: 1, reachL: 1 }, { t: 2, reachL: 1 }] } });
    const out = {};
    for (const [ka, kb] of [["tanu", "tsuru"], ["tsuru", "piyo"], ["daifuku", "neko"]]) for (const t of [0.2, 1.5]) {
      const A = MM.makeMascot(ka, 130, 185, { s: 2, facing: 1, seed: 0.3 }), B = MM.makeMascot(kb, 190, 185, { s: 2, facing: -1, seed: 0.3 });
      A.baseX = 130; A.dir = 1; B.baseX = 190; B.dir = -1;
      for (const [m, role] of [[A, "A"], [B, "B"]]) { m.action = `zz_hug.${role}`; MM.updatePose(m, t); m.pose.x = 2; MM.duetPlace(m); }
      MM.duetContact("zz_hug", A, B);
      MM.duetContact("zz_none", A, B);
      out[`${ka}&${kb} ${t}`] = [A.x, A.dist, B.x, B.dist, A.pose, B.pose];
    }
    const calls = [];
    const rec = (m, o = {}) => calls.push(`${m.key}${o.only ? "+" + o.only : ""}${o.skip ? "-" + o.skip : ""}`);
    const pose = (p) => ({ pose: p });
    const orders = {};
    for (const mode of [...MM.DUET_LAYERS, "zz_hug", "zz_none", undefined]) for (const [pa, pb] of [[{}, {}], [{ reachR: 0.5 }, {}], [{}, { reachL: 0.5, armMain: 1 }], [{ reachL: 0.5 }, {}]]) {
      calls.length = 0;
      MM.drawDuet({ key: "A", ...pose(pa) }, { key: "B", ...pose(pb) }, rec, mode);
      orders[`${mode} ${JSON.stringify(pa)} ${JSON.stringify(pb)}`] = calls.join(" ");
    }
    return plain({ out, orders });
  },
  cast: (MM, con) => {
    const out = {};
    const frames = () => Object.fromEntries(["tanu", "kuma", "sagi"].filter((k) => MM.DEFS[k]).map((k) => [k, ["idle", "wave", "walk"].map((a) => solo(MM, k, a, { s: 2, t: 0.4, facing: 1 }))]));
    out.before = frames();
    MM.loadCharacters({ palette: { tan: "#112233", zz: "#000000", tanD: "red" }, guests: { kuma: KUMA, sagi: SAGI, "Bad!": KUMA, nope: { ...KUMA, kind: "fish" } } });
    out.loaded = { defs: Object.keys(MM.DEFS), tan: MM.COLORS.tan, tanD: MM.COLORS.tanD, zz: "zz" in MM.COLORS, said: con.said.splice(0), frames: frames(),
      kumaDef: Object.keys(MM.DEFS.kuma).sort().map((f) => `${f}:${typeof MM.DEFS.kuma[f]}`), sagiSkel: MM.DEFS.sagi.skeleton ?? null };
    MM.DEFS.__tmp = MM.makeBiped({ ...KUMA, name: "tmp" });
    MM.loadCharacters({});
    out.reset = { defs: Object.keys(MM.DEFS), tan: MM.COLORS.tan, frames: frames() };
    out.sameAfterReset = JSON.stringify(out.reset.frames) === JSON.stringify(out.before);
    return out;
  },
  rasterCache: (MM) => {
    MM.clearRasterCache();
    const s0 = MM.rasterCacheStats();
    const m = MM.makeMascot("tanu", 100, 180, { s: 2, seed: 0.3 });
    MM.updatePose(m, 0);
    const f1 = frame(MM, m), f2 = frame(MM, m);
    const s1 = MM.rasterCacheStats();
    const parts = { only: frame(MM, { ...m, only: "armN" }), skip: frame(MM, { ...m, skip: "armN" }) };
    m.x += 0.4;
    const moved = frame(MM, m);
    const s2 = MM.rasterCacheStats();
    for (let i = 0; i < 140; i++) { m.x = 10 + i; m.pose = { ...m.pose, armR: i / 50 }; frame(MM, m); }
    const s3 = MM.rasterCacheStats();
    MM.clearRasterCache();
    return { s0, same: f1 === f2, s1, parts, partsDiffer: parts.only !== parts.skip && parts.skip !== f1, moved, s2, s3, s4: MM.rasterCacheStats() };
  },
  loadData: async (MM, con, fetched) => {
    const errs = await MM.loadData();
    return { fetched, said: con.said.splice(0), motions: Object.keys(MM.MOTIONS), defs: Object.keys(MM.DEFS), tan: MM.COLORS.tan, returned: Object.keys(errs) };
  },
};
const FETCHED = {
  "motions.json": { _doc: "d", zz_up: { dur: 1, keys: [{ t: 0, armR: 0 }, { t: 1, armR: 1 }] }, zz_bad: { dur: 0, keys: [] } },
  "characters.json": { palette: { tan: "#445566" }, guests: { sagi: SAGI } },
};

async function snapshot() {
  const api = {};
  for (const [name, probe] of Object.entries(PROBES)) {
    const con = recordingConsole(), fetched = [];
    const fetch = async (url) => { fetched.push(url); const body = FETCHED[url]; return { ok: !!body, json: async () => structuredClone(body) }; };
    const MM = await loadLabCore();
    try { api[name] = await withGlobals({ console: con, fetch }, () => probe(MM, con, fetched)); } catch (e) { api[name] = { probeThrew: String(e && e.stack || e).split("\n").slice(0, 3).join(" | ") }; }
    if (con.said.length) api[name] = { value: api[name], said: con.said };
  }
  const MM = await loadLabCore();
  return withGlobals({ console: recordingConsole() }, () => {
    MM.loadCharacters(JSON.parse(fs.readFileSync(path.join(LABS, "characters.json"), "utf8")));
    const frames = codeFrames(MM);
    MM.loadMotions(structuredClone(motionsPack)); // a copy: the former lab core wrote _filled / _channels into what it was given
    // through JSON, as the file stores it
    return JSON.parse(JSON.stringify({ api, frames, motions: motionFrames(MM) }));
  });
}

// ------------------------------------------------------------------------------------ compare / update
const now = await snapshot();
if (UPDATE || !fs.existsSync(GOLDEN)) {
  fs.writeFileSync(GOLDEN, JSON.stringify({ _doc: "Golden output of the lab mascot core (labs/mascot-motion/mm_core.js): web/tests/mascot_golden.test.mjs. Rewrite with UPDATE_GOLDEN=1 only after a change meant to change what the core draws or answers.", ...now }, null, 1) + "\n");
  console.log(`wrote ${path.relative(process.cwd(), GOLDEN)}: ${Object.keys(now.frames).length} frame groups, ${Object.keys(now.motions).length} motions, ${Object.keys(now.api).length} api probes`);
  if (!UPDATE) throw new Error("mascot_golden.json was missing: written now, run the test again");
}
const gold = JSON.parse(fs.readFileSync(GOLDEN, "utf8"));
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log(`  ✓ ${name}`); }
console.log("Running mascot golden (the lab core's pixels and answers)...");

await test("every code action on every character and costume draws the golden pixels", () => {
  const bad = Object.keys(gold.frames).filter((k) => now.frames[k] !== gold.frames[k]);
  const extra = Object.keys(now.frames).filter((k) => !(k in gold.frames));
  assert.deepEqual(extra, [], "frame groups the golden does not know (a new code action / character / costume: UPDATE_GOLDEN=1)");
  assert.equal(bad.length, 0, `${bad.length}/${Object.keys(gold.frames).length} frame groups differ, e.g.\n  ${bad.slice(0, 10).join("\n  ")}`);
});

await test("every motion and duet of motions.json whose spec is unchanged draws the golden pixels", () => {
  const bad = [], notes = [];
  for (const [name, g] of Object.entries(gold.motions)) {
    const n = now.motions[name];
    if (!n) notes.push(`${name}: no longer in motions.json`);
    else if (n.spec !== g.spec) notes.push(`${name}: edited since the golden (skipped)`);
    else if (n.frames !== g.frames) bad.push(name);
  }
  for (const name of Object.keys(now.motions)) if (!gold.motions[name]) notes.push(`${name}: new since the golden (skipped)`);
  if (notes.length) console.log(`    note: ${notes.join("; ")}`);
  assert.deepEqual(bad, []);
});

for (const name of Object.keys(gold.api)) {
  await test(`MM api: ${name}`, () => assert.deepEqual(now.api[name], gold.api[name]));
}
// ------------------------------------------------------------------------------------ the lab's modules
const labFiles = (re) => fs.readdirSync(LABS).filter((n) => re.test(n)).sort();
await test("no lab page, module or tool uses window.MM, and nothing loads the former mascots.js / keyframes.js", () => {
  const bad = [];
  for (const f of [...labFiles(/\.(html|m?js|cjs)$/), ...fs.readdirSync(path.join(LABS, "tests")).map((n) => `tests/${n}`)]) {
    const src = fs.readFileSync(path.join(LABS, f), "utf8");
    if (/\bwindow\.MM\b|\broot\.MM\b/.test(src)) bad.push(`${f}: window.MM`);
    if (/\bvm\.runInContext\b/.test(src)) bad.push(`${f}: runs lab code in a vm sandbox (import the module)`);
    if (/["'(]\.?\/?(mascots|keyframes)\.js["')]/.test(src)) bad.push(`${f}: loads the former lab core`);
  }
  assert.deepEqual(bad, []);
});
await test("every script of a lab page is a module, and a page that draws imports mm.js (through its episode script)", () => {
  const bad = [];
  for (const f of labFiles(/\.html$/)) {
    const html = fs.readFileSync(path.join(LABS, f), "utf8");
    const tags = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
    if (f === "gallery.html") continue; // the video gallery: no mascot code, one inline list of videos
    for (const attrs of tags) if (!/\btype="module"/.test(attrs)) bad.push(`${f}: <script${attrs}> is not a module`);
    const srcs = tags.map((a) => (/\bsrc="([^"]+)"/.exec(a) || [])[1]).filter(Boolean);
    const inline = /<script type="module">\s*import \* as MM from "\.\/mm\.js";/.test(html);
    const viaScript = srcs.some((s) => /^import \* as MM from "\.\/mm\.js";$/m.test(fs.readFileSync(path.join(LABS, s), "utf8")));
    if (!inline && !viaScript) bad.push(`${f}: imports no mm.js`);
  }
  assert.deepEqual(bad, []);
});
await test("mm.js re-exports every name of every lab module (two modules exporting one name would drop it silently)", async () => {
  const MMall = await import(pathToFileURL(path.join(LABS, "mm.js")).href);
  const reexported = [...fs.readFileSync(path.join(LABS, "mm.js"), "utf8").matchAll(/^export \* from "\.\/([\w.]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(reexported, ["mm_core.js", "world.js", "world2.js", "world3.js", "props.js", "motioncard.js", "lesson.js", "gif.js"]);
  const missing = [];
  for (const f of reexported) for (const k of Object.keys(await import(pathToFileURL(path.join(LABS, f)).href))) if (!(k in MMall)) missing.push(`${f}: ${k}`);
  assert.deepEqual(missing, []);
});
await test("no api probe the golden does not know", () => assert.deepEqual(Object.keys(now.api).filter((k) => !(k in gold.api)), []));

console.log(`\nALL ${passed} MASCOT GOLDEN TESTS PASSED!`);
