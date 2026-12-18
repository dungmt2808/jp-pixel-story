/**
 * Unit tests for labs/mascot-motion (the mascot core mm_core.js + motions.json, motioncard.js, lesson.js, lesson_cli.mjs).
 * Runs in pure Node: the lab's ES modules imported as the Studio imports them, a lightweight 2D canvas mock.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadStudio, run as lessonCli } from "../lesson_cli.mjs";
import { DANCES, allDances, danceMotion } from "../dances.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function makeCanvas() {
  const ctx = {
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData() {},
    drawImage() {},
    fillRect() {},
    save() {},
    restore() {},
  };
  return {
    width: 320,
    height: 200,
    getContext() {
      return ctx;
    },
  };
}

// the Studio's API as the Studio imports it (mm.js: the core, motioncard.js, lesson.js…), its registries as a page
// starts them (no motions.json loaded). Node has no canvas: the core's scratch canvases are mocks.
if (typeof globalThis.document === "undefined") globalThis.document = { createElement: () => makeCanvas() };
const MM = await import("../mm.js");
function sandboxConsoleWarn() {
  const c = console;
  const prev = c.warn;
  c.warn = () => {};
  return { restore: () => { c.warn = prev; } };
}
const targetCtx = makeCanvas().getContext("2d");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("Running タヌ Studio (mascot-motion) unit tests...");

test("every character x every costume renders without crashing", () => {
  const customBiped = {
    kind: "biped",
    name: "カエル",
    ears: "eyes",
    tail: "none",
    colors: {
      fur: "#78c870",
      furD: "#509c48",
      furL: "#a8e69a",
      belly: "#f6f0c8",
      bellyD: "#ded4a0",
      dark: "#3b7c38",
      darkD: "#2a5a28",
    },
  };
  const customBird = {
    kind: "bird",
    name: "サギ",
    colors: {
      body: "#fbfcff",
      bodyD: "#d6deea",
      tail: "#2b2b36",
      tip: "#2b2b36",
      neck: "#2b2b36",
      crown: "#e2483d",
      beak: "#c9b47a",
      beakD: "#9e8a52",
      leg: "#3a3a44",
    },
  };
  MM.loadCharacters({
    palette: {},
    guests: { kaeru: customBiped, sagi: customBird },
  });

  const chars = ["tanu", "piyo", "daifuku", "neko", "tsuru", "kaeru", "sagi"];
  const costumes = ["", "ojiisan", "ojiisan+kasa", "obaasan", "musume"];

  for (const who of chars) {
    for (const cos of costumes) {
      const m = MM.makeMascot(who, 160, 180, { s: 3, facing: 1 });
      if (cos) {
        const [c, extra] = cos.split("+");
        m.costume = c;
        m.costumeOpts = extra === "kasa" ? { kasa: true } : {};
      }
      MM.updatePose(m, 0.25);
      const anchors = MM.drawMascot(targetCtx, m);
      assert.ok(anchors && Array.isArray(anchors.feet), `${who} + ${cos || "none"} must return feet anchor`);
    }
  }
});

test("MM.loadCharacters evicts removed guests on undo/delete while preserving builtins", () => {
  MM.loadCharacters({
    palette: {},
    guests: {
      temp_frog: {
        kind: "biped",
        name: "カエル",
        ears: "eyes",
        tail: "none",
        colors: {
          fur: "#78c870",
          furD: "#509c48",
          furL: "#a8e69a",
          belly: "#f6f0c8",
          bellyD: "#ded4a0",
          dark: "#3b7c38",
          darkD: "#2a5a28",
        },
      },
    },
  });
  assert.ok(MM.DEFS.temp_frog, "guest temp_frog should be registered");

  MM.loadCharacters({ palette: {}, guests: {} });
  assert.equal(MM.DEFS.temp_frog, undefined, "removed guest must be evicted from MM.DEFS");
  for (const builtin of ["tanu", "piyo", "daifuku", "neko", "tsuru"]) {
    assert.ok(MM.DEFS[builtin], `builtin ${builtin} must remain`);
  }
});

test("MM.unregisterMotion and MM.clearMotions remove dynamic motions without deleting builtins", () => {
  MM.defineMotion("temp_solo", {
    dur: 1,
    loop: true,
    keys: [
      { t: 0, armR: 0.2 },
      { t: 1, armR: 1.5 },
    ],
  });
  MM.defineDuet("temp_duet", {
    dur: 1,
    tracks: {
      A: [{ t: 0, armR: 0.2 }, { t: 1, armR: 1.0 }],
      B: [{ t: 0, armR: 0.1 }, { t: 1, armR: 0.9 }],
    },
  });
  assert.ok(MM.ACT.temp_solo && MM.MOTIONS.temp_solo);
  assert.ok(MM.DUETS.temp_duet && MM.ACT["temp_duet.A"] && MM.ACT["temp_duet.B"]);

  MM.unregisterMotion("temp_solo");
  assert.equal(MM.ACT.temp_solo, undefined);
  assert.equal(MM.MOTIONS.temp_solo, undefined);

  MM.clearMotions();
  assert.equal(MM.DUETS.temp_duet, undefined);
  assert.equal(MM.ACT["temp_duet.A"], undefined);
  assert.equal(MM.ACT["temp_duet.B"], undefined);
  for (const builtin of ["idle", "walk", "bow", "wave"]) {
    assert.equal(typeof MM.ACT[builtin], "function", `builtin action ${builtin} must remain`);
  }
});

test("MM.applyReach is accurate under lean and sq and handles piyo/daifuku/tsuru", () => {
  for (const facing of [1, -1]) {
    const m = MM.makeMascot("tanu", 160, 180, { s: 3, facing });
    m.pose = { ...MM.BASE, lean: 0.4, sq: 0.15, reachR: 1, armR: 0.2, armRLen: 1 };
    const target = [160 + facing * 34, 130];
    MM.applyReach(m, target, "R", 2.8);
    const anchors = MM.drawMascot(targetCtx, m);
    const dist = Math.hypot(anchors.hand[0] - target[0], anchors.hand[1] - target[1]);
    assert.ok(dist <= 1.5, `tanu facing=${facing} hand distance ${dist.toFixed(2)}px exceeded 1.5px`);
  }

  for (const [who, targetY] of [
    ["piyo", 136],
    ["daifuku", 132],
    ["tsuru", 98],
  ]) {
    const m = MM.makeMascot(who, 160, 180, { s: 3, facing: 1 });
    m.pose = { ...MM.BASE, reachR: 1, armR: 0.2 };
    MM.applyReach(m, [190, targetY], "R", 2.8);
    assert.ok(Number.isFinite(m.pose.armR), `${who} armR must remain finite`);
    assert.ok(m.pose.armR > 0.2, `${who} armR should raise toward higher target (got ${m.pose.armR})`);
    const anchors = MM.drawMascot(targetCtx, m);
    assert.ok(Array.isArray(anchors.hand) && Array.isArray(anchors.handF), `${who} must expose hand and handF anchors`);
  }
});

test("real labs/mascot-motion/motions.json loads cleanly with zero errors", () => {
  MM.clearMotions("");
  const js = JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8"));
  MM.loadMotions(js);
  assert.ok(MM.DUETS.hug_duet, "hug_duet should be loaded");
  assert.ok(MM.MOTIONS.weave_hat, "weave_hat should be loaded");
});

test("per-channel vs hold keyframing, cubic bezier, and per-field eases", () => {
  MM.defineMotion("p1_channel", {
    dur: 2,
    interp: "channel",
    keys: [
      { t: 0, armR: 0, lean: 0 },
      { t: 1, armR: 2, eases: { armR: [0, 0, 1, 1] } },
      { t: 2, armR: 2, lean: 0.4, ease: [0.25, 0.1, 0.25, 1] },
    ],
  });
  const at1 = MM.playKeys(MM.MOTIONS.p1_channel, 1);
  // In per-channel mode, `lean` skipped t=1 and smoothly interpolated from t=0 to t=2 (linear/ease ~ 0.5 of 0.4)
  assert.ok(Math.abs(at1.armR - 2) < 1e-6, "armR reaches 2 at t=1");
  assert.ok(at1.lean > 0.05 && at1.lean < 0.35, `lean in channel mode interpolates across t=0..2 (got ${at1.lean})`);

  MM.defineMotion("p1_hold", {
    dur: 2,
    interp: "hold",
    keys: [
      { t: 0, armR: 0, lean: 0 },
      { t: 1, armR: 2, ease: "linear" },
      { t: 2, armR: 2, lean: 0.4, ease: "linear" },
    ],
  });
  const holdAt1 = MM.playKeys(MM.MOTIONS.p1_hold, 1);
  assert.equal(holdAt1.lean, 0, "in hold mode lean holds 0 through t=1");

  const badBezier = MM.checkMotion("bad", { dur: 1, keys: [{ t: 0, armR: 0 }, { t: 1, armR: 1, ease: [1.2, 0, 0.5, 1] }] });
  assert.ok(badBezier.length > 0, "x1 > 1 in cubic-bezier must be rejected");
  const badFieldEase = MM.checkMotion("bad2", { dur: 1, keys: [{ t: 0, armR: 0 }, { t: 1, armR: 1, eases: { unknownField: "linear" } }] });
  assert.ok(badFieldEase.length > 0, "unknown field inside eases must be rejected");
});

test("solveTwoBoneIK, stepSprings, data-driven drawDuet, and raster cache", () => {
  // Reachable target exactness + bendSign flip
  const sh = [0, 0];
  const target = [6, 2];
  const down = MM.solveTwoBoneIK(sh, target, 5, 5, 1);
  const up = MM.solveTwoBoneIK(sh, target, 5, 5, -1);
  assert.ok(Math.abs(Math.hypot(down.elbow[0] - sh[0], down.elbow[1] - sh[1]) - 5) < 1e-4);
  assert.ok(Math.abs(Math.hypot(down.hand[0] - down.elbow[0], down.hand[1] - down.elbow[1]) - 5) < 1e-4);
  assert.ok(Math.hypot(down.hand[0] - target[0], down.hand[1] - target[1]) < 1e-4);
  assert.ok(down.elbow[1] > up.elbow[1], "bendSign should flip elbow orientation");

  // Unreachable target clamping
  const far = MM.solveTwoBoneIK(sh, [30, 0], 4, 4, 1);
  assert.ok(Math.abs(far.hand[0] - 8) < 1e-4 && Math.abs(far.hand[1]) < 1e-4);

  // Secondary spring determinism & convergence
  const m1 = MM.makeMascot("tanu", 100, 180, { s: 3, facing: 1 });
  const m2 = MM.makeMascot("tanu", 100, 180, { s: 3, facing: 1 });
  MM.stepSprings(m1, 0.016);
  MM.stepSprings(m2, 0.016);
  m1.x = 120; m2.x = 120;
  m1.pose.hop = 6; m2.pose.hop = 6;
  MM.stepSprings(m1, 0.016);
  MM.stepSprings(m2, 0.016);
  assert.equal(m1.pose.leaf, m2.pose.leaf, "stepSprings must be deterministic");
  assert.ok(Math.abs(m1.springs.leaf.v) > 0, "spring deflects after impulse");
  const peak = Math.abs(m1.springs.leaf.v);
  for (let i = 0; i < 60; i++) MM.stepSprings(m1, 0.016);
  assert.ok(Math.abs(m1.springs.leaf.v) < peak, "damped spring settles back toward rest");

  // Data-driven duet layerOrder
  const A = MM.makeMascot("tanu", 120, 180, { s: 2, facing: 1 });
  const B = MM.makeMascot("piyo", 200, 180, { s: 2, facing: -1 });
  const calls = [];
  MM.drawDuet(A, B, (who, ex = {}) => calls.push(`${who.key}:${ex.only || (ex.skip ? `!${ex.skip}` : "all")}`), "splitA");
  assert.deepEqual(calls, ["piyo:armN", "tanu:!armN", "piyo:!armN", "tanu:armN"]);
  const callsBA = [];
  MM.drawDuet(A, B, (who) => callsBA.push(who.key), "BA");
  assert.deepEqual(callsBA, ["piyo", "tanu"]);

  // Raster cache hit/miss + tear animation phase + palette invalidation
  MM.clearRasterCache();
  const cActor = MM.makeMascot("tanu", 160, 180, { s: 3, facing: 1 });
  MM.updatePose(cActor, 0.1);
  MM.drawMascot(targetCtx, cActor);
  const s1 = MM.rasterCacheStats();
  assert.equal(s1.misses, 1);
  assert.equal(s1.hits, 0);
  cActor.x = 175;
  MM.drawMascot(targetCtx, cActor);
  assert.equal(MM.rasterCacheStats().hits, 1, "moving x/y reuses raster cache");

  cActor.pose.tears = 1.1;
  cActor.pose._t = 0.05;
  MM.drawMascot(targetCtx, cActor);
  const s2 = MM.rasterCacheStats().misses;
  cActor.pose._t = 0.45;
  MM.drawMascot(targetCtx, cActor);
  assert.ok(MM.rasterCacheStats().misses > s2, "animated tears advance quantized phase cache key");

  MM.loadCharacters({ palette: { tan: "#e09f60" }, guests: {} });
  assert.equal(MM.rasterCacheStats().size, 0, "loadCharacters invalidates raster cache");
  MM.loadCharacters({ palette: {}, guests: {} });
});

test("the lab core speaks the generated schema (web/src/engine/mascot/schema.json): ranges, eyes, mouths, eases, cast", () => {
  const schema = JSON.parse(fs.readFileSync(path.resolve(rootDir, "../../web/src/engine/mascot/schema.json"), "utf8"));
  assert.deepEqual(JSON.parse(JSON.stringify(MM.RANGE)), schema.ranges, "MM.RANGE (mm_core.js) != schema.json ranges");
  assert.deepEqual([...MM.EYES], schema.eyes);
  assert.deepEqual([...MM.MOUTHS], schema.mouths);
  assert.deepEqual(Object.keys(MM.EASE), schema.eases);
  assert.deepEqual(Object.keys(MM.COSTUMES).sort(), schema.costumes.filter((c) => !c.includes("+")).sort());
  for (const k of schema.characters) assert.ok(MM.DEFS[k], `labs has no character ${k}`);
  // code actions = everything in MM.ACT that is not a data motion (motions.json or one an earlier test defined)
  const codeActs = Object.keys(MM.ACT).filter((k) => !k.includes(".") && !k.startsWith("__") && !(k in (MM.MOTIONS || {})));
  assert.deepEqual(codeActs.sort(), [...schema.actions].sort(), "code actions differ between labs and TS");
});

test("motion cards: parse any answer shape, diff, the loop check and the check language", () => {
  const C = MM.MotionCard;
  const m = { dur: 1, keys: [{ t: 0, armR: 0.2, eyes: "dot" }, { t: 0.5, armR: 2.9, ease: "back" }, { t: 1, armR: 0.2 }] };
  // a card, {name, motion}, {"name": motion}, a bare motion, an answer with prose around it
  assert.equal(C.parse(JSON.stringify(C.make("wave_hi", m))).name, "wave_hi");
  assert.equal(C.parse({ name: "Big Wave!", motion: m }).name, "big_wave");
  assert.equal(C.parse({ jump_a: m }).name, "jump_a");
  assert.equal(C.parse(m, "fallback").name, "fallback");
  assert.deepEqual(C.parse("Sure! Here it is:\n" + JSON.stringify({ name: "x1", motion: m }) + "\nEnjoy.").motion.keys.length, 3);
  assert.throws(() => C.parse({ format: "other/2", motion: m }));
  assert.throws(() => C.parse("not json at all"));
  // diff
  const m2 = JSON.parse(JSON.stringify(m));
  m2.keys[1].armR = 3.1; m2.dur = 1.2; m2.keys[2].t = 1.2; m2.keys.push({ t: 1.2, sq: 0.1 });
  const d = C.diff(m, m2);
  assert.ok(d.includes("dur: 1 → 1.2") && d.some((x) => x.includes("armR 2.9 → 3.1")) && d.some((x) => x.startsWith("+ key 4")), d.join(" | "));
  assert.deepEqual([...C.diff(m, m)], ["(không đổi)"]);
  // the loop check and checks on the drawn character
  const loop = { dur: 1, loop: true, keys: [{ t: 0, armR: 0 }, { t: 1, armR: 1 }] };
  assert.ok(C.validate("l", loop).errors.some((e) => e.includes("loop pops")));
  const checked = { ...m, checks: [
    { at: 0.5, expect: "handR.y > mouth.y" },
    { at: "start", expect: "eyes == dot" },
    { at: [0, 1], expect: "hop == 0" },
    { at: "all", any: true, expect: "armR >= 2.8" },
    { at: 0.5, expect: "handR.y - 2 > shR.y + 1" },
    { at: 0.5, expect: "handR.y > top.y" },
    { at: 0.5, expect: "nonsense.y > 1" },
    { at: 0.5, expect: "no operator" },
  ] };
  const v = C.validate("c", checked);
  assert.deepEqual([...v.checks.map((c) => c.ok)], [true, true, true, true, true, false, false, false], JSON.stringify(v.checks));
  assert.ok(v.checks[6].detail.includes("không biết") && v.checks[7].detail.includes("thiếu phép so sánh"));
  assert.equal(C.problems(v).length, 3);
  // the probe motion never stays in the library
  assert.ok(!MM.ACT.__card_probe && !MM.MOTIONS.__card_probe);
});

test("lesson tab: the quick check passes the real lessons and catches a renamed motion, bad furigana, raw ruby", () => {
  const motions = JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8"));
  const codeActions = Object.keys(MM.ACT).filter((n) => !n.startsWith("__") && !(n in MM.MOTIONS));
  const storiesDir = path.resolve(rootDir, "../../web/public/stories");
  const catalog = JSON.parse(fs.readFileSync(path.join(storiesDir, "index.json"), "utf8")).stories.filter((x) => x.kind === "engine");
  assert.ok(catalog.length >= 5);
  // the guests of the Nhân vật tab (characters.json) are the app's too (bundled: web/src/engine/mascot/sharedPack.ts)
  const guests = Object.keys(JSON.parse(fs.readFileSync(path.join(rootDir, "characters.json"), "utf8")).guests || {});
  for (const entry of catalog) {
    const story = JSON.parse(fs.readFileSync(path.join(storiesDir, entry.id, "story.json"), "utf8"));
    const res = MM.Lesson.quickCheck(story, { codeActions, motions, mascots: [...Object.keys(MM.DEFS), ...guests] });
    assert.deepEqual([...res.issues], [], `${entry.id}: ${res.issues.join(" | ")}`);
  }
  {
    // a guest deleted or renamed in the Nhân vật tab: the lesson that casts it is red (the validator's [Unknown Mascot])
    const st = JSON.parse(fs.readFileSync(path.join(storiesDir, "tsukimi", "story.json"), "utf8"));
    const sc = st.scenes.find((x) => x.people && Object.values(x.people).some((p) => String(p.kind).startsWith("mascot:")));
    const pid = Object.keys(sc.people).find((k) => String(sc.people[k].kind).startsWith("mascot:"));
    sc.people[pid].kind = "mascot:mimi";
    const miss = MM.Lesson.quickCheck(st, { codeActions, motions, mascots: Object.keys(MM.DEFS) });
    assert.ok(miss.issues.some((m) => m.startsWith(`[Unknown Mascot] ${sc.id}/${pid}`)), miss.issues.join(" | "));
    assert.equal(MM.Lesson.sceneOf(miss.issues.find((m) => m.startsWith("[Unknown Mascot]")), st), st.scenes.indexOf(sc));
    // the lesson's own guest (story.mascotCast) or one the studio knows is fine
    st.mascotCast = { guests: { mimi: { kind: "biped", name: "ミミ", colors: {} } } };
    assert.ok(!MM.Lesson.quickCheck(st, { codeActions, motions, mascots: Object.keys(MM.DEFS) }).issues.some((m) => m.startsWith("[Unknown Mascot]")));
    delete st.mascotCast;
    assert.ok(!MM.Lesson.quickCheck(st, { codeActions, motions, mascots: [...Object.keys(MM.DEFS), "mimi"] }).issues.some((m) => m.startsWith("[Unknown Mascot]")));
  }
  const story = JSON.parse(fs.readFileSync(path.join(storiesDir, "tsukimi", "story.json"), "utf8"));
  // the studio renames count_up: the lesson that counts dango lights up, with the scene to go to
  const renamed = { ...motions, count_one: motions.count_up };
  delete renamed.count_up;
  const used = story.scenes.some((sc) => JSON.stringify(sc).includes('"count_up"'));
  const res = MM.Lesson.quickCheck(story, { codeActions, motions: renamed });
  if (used) {
    const hit = res.issues.find((m) => m.includes("'count_up'"));
    assert.ok(hit, res.issues.join(" | "));
    assert.ok(MM.Lesson.sceneOf(hit, story) >= 0, hit);
  }
  story.scenes[0].lines[0].jaRuby = "{今夜|こんや}は十五夜です。";
  story.scenes[0].stamp = "{十五夜|じゅうごや}";
  story.scenes[1].cues = [...(story.scenes[1].cues || []), { at: 0, people: [{ who: "nobody", do: "wave" }] }];
  const bad = MM.Lesson.quickCheck(story, { codeActions, motions });
  assert.ok(bad.issues.some((m) => m.startsWith("[Furigana]") && m.endsWith(": 十五夜")), bad.issues.join(" | "));
  assert.ok(bad.issues.some((m) => m.startsWith("[Raw Ruby]")));
  assert.ok(bad.issues.some((m) => m.startsWith("[Cue]") && m.includes("nobody")));
  assert.equal(MM.Lesson.sceneOf(bad.issues.find((m) => m.startsWith("[Raw Ruby]")), story), 0);
  // the editor's JSON errors say where
  assert.match(MM.Lesson.parseScene('{"id": "a",\n "lines": [}').error, /dòng 2/);
  assert.equal(MM.Lesson.parseScene("[1]").error, "một cảnh là một object { … }");
  const url = new URL(MM.Lesson.previewUrl("https://x.example/app/", "tsukimi", 3));
  assert.equal(url.pathname, "/app/");
  assert.equal(url.searchParams.get("preview"), "studio");
  assert.equal(url.searchParams.get("scene"), "3");
});

test("lesson tab: a broken shape is a list of [Cấu trúc] problems on their scene, never an exception", () => {
  const story = { id: "q", scenes: [
    { id: "intro", lines: [{ jaRuby: "こんにちは" }] },
    { id: "talk", lines: { 0: { id: "x" } } },
    { lines: [], people: { tanu: "mascot:tanu" }, cues: [1] },
    { id: "quiz", minigame: { choices: [{ labelRuby: "x" }] }, interaction: { type: "tap", spots: "here" } },
  ] };
  const res = MM.Lesson.quickCheck(story, { codeActions: [], motions: {} });
  assert.equal(res.ok, false);
  for (const want of ["[Cấu trúc] intro/lines[0].id: thiếu", "[Cấu trúc] talk/lines: phải là mảng", "[Cấu trúc] scenes[2].id: thiếu",
    "[Cấu trúc] scenes[2]/people.tanu: phải là object", "[Cấu trúc] scenes[2]/cues[0]: phải là object",
    "[Cấu trúc] quiz/minigame.choices[0].id: thiếu", "[Cấu trúc] quiz/interaction.spots: mảng các object"]) {
    assert.ok(res.issues.some((m) => m.startsWith(want)), `${want}\n${res.issues.join("\n")}`);
  }
  // each message points at its scene (the list marks it, a click goes there), by id or by index
  assert.deepEqual([...new Set([...res.issues].map((m) => MM.Lesson.sceneOf(m, story)))], [0, 1, 2, 3]);
  assert.equal(MM.Lesson.sceneInfo(story.scenes[1]), "0 câu");
  assert.equal(MM.Lesson.quickCheck({ scenes: {} }).issues[0], "[Cấu trúc] story.json: `scenes` phải là một mảng [ … ]");
  // a shape the check does not foresee: reported, not thrown
  const odd = { scenes: [{ id: "a", lines: [] }] };
  Object.defineProperty(odd.scenes[0], "people", { enumerable: true, get() { throw new Error("boom"); } });
  const r2 = MM.Lesson.quickCheck(odd, {});
  assert.equal(r2.ok, false);
  assert.match(r2.issues[0], /^\[Kiểm tra\] lỗi khi kiểm tra: boom/);
});

test("lesson tab: changed words keep no old clip — flagged, and the preview plays them without it", () => {
  const story = { id: "q", voices: { tanu: { speakerId: 3, speedScale: 1 } }, scenes: [{ id: "a", lines: [
    { id: "l1", voice: "tanu", jaRuby: "{団子|だんご}を{食|た}べる", jaPlain: "団子を食べる", audioUrl: "/s/q/l1.mp3", mouth: [[0, "a"]], durationSec: 1.2, ttsHash: "abc" },
    { id: "l2", jaRuby: "こんにちは", jaPlain: "こんにちは", audioUrl: "/s/q/l2.mp3", durationSec: 1 },
  ] }] };
  const base = MM.Lesson.audioBaseline(story);
  const check = (st) => [...MM.Lesson.quickCheck(st, { codeActions: [], motions: {}, audioBaseline: base }).issues];
  assert.deepEqual(check(story), []);
  const edited = JSON.parse(JSON.stringify(story));
  edited.scenes[0].lines[0].jaRuby = "お{団子|だんご}を{並|なら}べる";
  // jaRuby alone: the voice still reads jaPlain → flagged as a mismatch (the clip and its ttsHash would stay)
  assert.ok(check(edited).some((m) => m.startsWith("[jaPlain] a/l1")), check(edited).join(" | "));
  edited.scenes[0].lines[0].jaPlain = "お団子を並べる";
  assert.deepEqual(check(edited).map((m) => m.split(":")[0]), ["[Audio cũ] a/l1"]);
  // a voice change is a new clip too; spaces in jaRuby are not
  const voiced = JSON.parse(JSON.stringify(story));
  voiced.voices.tanu.speedScale = 1.2;
  assert.deepEqual(check(voiced).map((m) => m.split(":")[0]), ["[Audio cũ] a/l1"]);
  const spaced = JSON.parse(JSON.stringify(story));
  spaced.scenes[0].lines[1].jaRuby = "こんにちは ";
  assert.deepEqual(check(spaced), []);
  const play = MM.Lesson.previewStory(edited, base);
  assert.deepEqual([...play.stale], ["a/l1"]);
  const l1 = play.story.scenes[0].lines[0], l2 = play.story.scenes[0].lines[1];
  assert.ok(!("audioUrl" in l1) && !("mouth" in l1) && !("ttsHash" in l1) && l1.durationSec >= 1.5, JSON.stringify(l1));
  assert.equal(l2.audioUrl, "/s/q/l2.mp3", "unchanged lines keep their clip");
  assert.equal(edited.scenes[0].lines[0].audioUrl, "/s/q/l1.mp3", "the edited story itself is untouched");
});

test("lesson tab: draft hash and conflict paths (what changed on disk, by scene id)", () => {
  const a = { id: "x", scenes: [{ id: "intro", lines: [{ id: "l1", vi: "a" }] }, { id: "talk", lines: [] }] };
  const b = JSON.parse(JSON.stringify(a));
  const diff = (x, y, n) => [...MM.Lesson.diffPaths(x, y, n)];
  assert.deepEqual(diff(a, b), []);
  b.scenes[0].lines[0].vi = "b";
  b.scenes[1].stamp = "十五夜";
  b.scenes.push({ id: "new" });
  assert.deepEqual(diff(a, b), ["scenes[0 intro].lines[0].vi", "scenes[1 talk].stamp", "scenes[2 new]"]);
  assert.equal(diff(a, b, 1).length, 1, "capped");
  assert.equal(MM.Lesson.hashText("abc"), MM.Lesson.hashText("abc"));
  assert.notEqual(MM.Lesson.hashText(JSON.stringify(a)), MM.Lesson.hashText(JSON.stringify(b)));
  assert.match(MM.Lesson.hashText(""), /^[0-9a-f]{8}$/);
});

test("MM.loadMotions: the key order of motions.json does not matter; cycles / missing bases are left out, not thrown", () => {
  const base = { dur: 1, keys: [{ t: 0, armR: 1.2 }, { t: 1, armR: 1.2 }] };
  const child = { dur: 1, base: "zz_base", keys: [{ t: 0, hop: 2 }, { t: 1, hop: 2 }] };
  const warn = sandboxConsoleWarn();
  try {
    assert.deepEqual([...MM.loadMotions({ zz_child: child, zz_base: base })], []);
    const pose = MM.ACT.zz_child(0.5, { facing: 1 });
    assert.equal(pose.armR, 1.2);
    assert.equal(pose.hop, 2);
    const errs = [...MM.loadMotions({ zz_a: { ...child, base: "zz_b" }, zz_b: { ...child, base: "zz_a" }, zz_d: { ...child, base: "nope" } })];
    assert.ok(errs.some((e) => e.includes("base cycle")) && errs.includes("zz_d: unknown base nope"), errs.join(" | "));
    assert.ok(!MM.ACT.zz_a && !MM.ACT.zz_b && !MM.ACT.zz_d);
    // same order as the engine (web/src/engine/mascot/keyframes.ts packOrder)
    assert.deepEqual([...MM.packOrder({ on_a: { ...child, base: "pair.A" }, pair: { dur: 1, tracks: { A: [], B: [] } } }, () => false).order], ["pair", "on_a"]);
  } finally {
    warn.restore();
    for (const n of ["zz_child", "zz_base"]) MM.unregisterMotion(n);
  }
});

test("authoring: the new-lesson template passes the checks; staged scenes, lines, furigana and games stay valid", () => {
  const L = MM.Lesson;
  const codeActions = Object.keys(MM.ACT).filter((n) => !n.startsWith("__") && !(n in MM.MOTIONS));
  const motions = JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8"));
  assert.throws(() => L.newStory({ id: "Bad Id" }));
  const story = L.newStory({ id: "hajimete", titleJa: "はじめて", titleVi: "Lần đầu" });
  const q = L.quickCheck(story, { codeActions, motions });
  assert.deepEqual([...q.issues], []);
  assert.ok(q.warnings.every((w) => w.startsWith("[Audio]")), "only missing audio");
  assert.equal(L.catalogEntry(story).sceneCount, 2);
  // a staged scene of the Scene tab: set + values, each actor a mascot person where it stood
  const staged = { set: "engawa", params: { clear: 1, dango: 6, plate: 1 }, actors: [{ who: "tanu", action: "sit", x: 120, y: 186, s: 1.4, facing: 1 }, { who: "tanu", action: "wave", x: 200, y: 186, s: 1.5, facing: -1, costume: "ojiisan" }] };
  const sc = L.stagedToScene(story, "talk", staged);
  assert.equal(sc.id, "talk_2"); // "talk" is taken
  assert.equal(sc.backdrop, "set:engawa");
  assert.deepEqual({ ...sc.set }, { plate: 1, tray: 6, clear: true });
  assert.deepEqual(Object.keys(sc.people), ["tanu", "tanu_2"]);
  assert.equal(sc.people.tanu_2.face, "left");
  assert.equal(sc.people.tanu_2.costume, "ojiisan");
  assert.equal(sc.people.tanu.pose, "sit");
  assert.equal(sc.holdSec, 3, "looping actions: the default hold");
  // a hug (duet roles) and a cast: the scene holds until the one-shot action has played out
  const hug = L.stagedToScene(story, "hug", { set: "plain", actors: [{ who: "tanu", action: "hug_duet.A", x: 110, y: 182, s: 2.1, facing: 1 }, { who: "piyo", action: "hug_duet.B", x: 200, y: 182, s: 2.1, facing: -1 }] }, MM.MOTIONS);
  assert.equal(hug.holdSec, Math.ceil((MM.MOTIONS["hug_duet.A"].dur + 0.8) * 10) / 10);
  assert.deepEqual([hug.people.tanu.pose, hug.people.piyo.pose], ["hug_duet.A", "hug_duet.B"]);
  const cast = L.stagedToScene(story, "fishing", { set: "pond", actors: [{ who: "piyo", action: "cast", x: 100, y: 151, s: 1.35, facing: 1 }] }, MM.MOTIONS);
  assert.equal(cast.holdSec, 3, "a cast (1.15 s) is shorter than the default hold");
  for (const extra of [hug, cast]) {
    const qq = L.quickCheck({ ...story, scenes: [...story.scenes, extra] }, { codeActions, motions });
    assert.deepEqual([...qq.issues], [], `${extra.id}: duet roles and props are actions a lesson may use`);
  }
  // every Studio backdrop maps to a set the app draws, and back
  for (const k of ["village", "engawa", "moon", "snow", "house", "stage", "pond", "closeup", "plain"]) {
    const st = L.setOfBackdrop(k, {});
    assert.equal(L.backdropOfScene({ backdrop: `set:${st.name}`, set: st.values }).set, k);
  }
  story.scenes.push(sc);
  // a line by a mascot: its voice joins story.voices, jaPlain follows jaRuby, ids keep counting
  const ln = L.addLine(story, sc, "daifuku", "", "");
  assert.equal(ln.id, "l04");
  assert.ok(story.voices.daifuku);
  assert.ok(L.quickCheck(story, { codeActions, motions }).issues.some((m) => m.startsWith("[Câu trống]")));
  L.setLineText(ln, L.addRuby("月が きれいですね", 0, 1, "つき"));
  assert.equal(ln.jaRuby, "{月|つき}が きれいですね");
  assert.equal(ln.jaPlain, "月がきれいですね");
  assert.equal(L.addRuby("{月|つき}が", 1, 2, "x"), null); // inside a ruby block
  assert.equal(L.addRuby("月が", 1, 1, "x"), null); // nothing selected
  assert.deepEqual(Array.from(L.rubySegments(ln.jaRuby), (x) => ({ ...x })), [{ t: "月", r: "つき" }, { t: "が きれいですね" }]);
  L.setLineVoice(story, ln, "tanu");
  assert.equal(ln.speakerLabel, "タヌ");
  // a drag game with word cards: items apart; a tap game
  L.addDragGame(sc); L.addDragItem(sc); L.addDragItem(sc);
  assert.equal(sc.interaction.items.length, 3);
  assert.equal(L.dragClashes(sc).length, 0);
  sc.interaction.items[1].from = [sc.interaction.items[0].from[0] + 5, sc.interaction.items[0].from[1]];
  assert.equal(L.dragClashes(sc).length, 1);
  assert.ok(L.quickCheck(story, { codeActions, motions }).issues.some((m) => m.startsWith("[Drag Clash]")));
  sc.interaction.items.splice(1, 1);
  const res = L.quickCheck(story, { codeActions, motions });
  assert.deepEqual([...res.issues], []);
  const tap = L.sceneLike(story, sc);
  assert.deepEqual(Object.keys(tap.people), ["tanu", "tanu_2"]);
  L.addTapGame(tap); L.addTapSpot(tap);
  assert.deepEqual(Array.from(tap.interaction.spots, (x) => x.id), ["s1", "s2"]);
  // audio state per line: none -> ok (clip for these words) -> stale (words changed)
  const base = {};
  assert.equal(L.lineAudioState(ln, story, base), "none");
  ln.audioUrl = "/stories/hajimete/audio/l04-0123456789ab.mp3";
  base[ln.audioUrl] = L.voiceSig(ln, story.voices);
  assert.equal(L.lineAudioState(ln, story, base), "ok");
  L.setLineText(ln, "{星|ほし}が きれいですね");
  assert.equal(L.lineAudioState(ln, story, base), "stale");
  assert.equal(L.linesById(story).l04, ln);
  assert.equal(L.previewUrl("http://127.0.0.1:5173/", "hajimete", 2, 1).includes("line=1"), true);
});

test("authoring: who does what on a line — cues made by the form follow their line (move, delete) and their person", () => {
  const L = MM.Lesson;
  const codeActions = Object.keys(MM.ACT).filter((n) => !n.startsWith("__") && !(n in MM.MOTIONS));
  const motions = JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8"));
  const story = L.newStory({ id: "dousa", titleJa: "どうさ", titleVi: "Động tác" });
  const sc = story.scenes[1];
  const lineIds = () => Array.from(sc.lines, (l) => l.id);
  while (sc.lines.length < 3) L.addLine(story, sc, "tanu", "はい。", "Vâng.");
  const ids = lineIds();
  const pid = Object.keys(sc.people).find((k) => String(sc.people[k].kind).startsWith("mascot:"));
  const plain = (o) => JSON.parse(JSON.stringify(o));
  sc.cues = (sc.cues || []).filter((c) => c.line === undefined); // start from no line cues
  if (!sc.cues.length) delete sc.cues;
  // added on line 1, then the same person again on the same line: replaced, not stacked
  L.addLineAction(sc, 1, pid, "wave");
  L.addLineAction(sc, 1, pid, "bow");
  L.addLineAction(sc, 1, pid, "jump", 0.5);
  L.addLineAction(sc, 2, pid, "count_up");
  assert.deepEqual(plain(L.lineActions(sc, 1)).map((a) => [a.who, a.label, a.delay, a.editable]), [[pid, "bow", 0, true], [pid, "jump", 0.5, true]]);
  assert.deepEqual(plain(sc.cues.filter((c) => c.line === 1)), [{ line: 1, people: [{ who: pid, do: "bow" }] }, { line: 1, delay: 0.5, people: [{ who: pid, do: "jump" }] }]);
  assert.deepEqual([...L.quickCheck(story, { codeActions, motions }).issues], []);
  // a JSON-made move shows as a chip (not editable, still removable); a cue with `set` is never merged into
  sc.cues.push({ line: 2, set: { light: 1 }, people: [{ who: pid, walkTo: 200 }] });
  assert.deepEqual(plain(L.lineActions(sc, 2)).map((a) => [a.label, a.editable]), [["count_up", true], ["→ 200", false]]);
  L.addLineAction(sc, 2, pid, "wave");
  assert.equal(sc.cues.filter((c) => c.line === 2 && c.set).length, 1);
  assert.deepEqual(plain(sc.cues.find((c) => c.set).people), [{ who: pid, walkTo: 200 }]);
  // line 1 down: its actions go with it (and line 2's come up)
  assert.ok(L.moveLine(sc, 1, 1));
  assert.deepEqual(lineIds(), [ids[0], ids[2], ids[1]]);
  assert.deepEqual(plain(L.lineActions(sc, 2)).map((a) => a.label), ["bow", "jump"]);
  assert.deepEqual(plain(L.lineActions(sc, 1)).map((a) => a.label), ["wave", "→ 200"]);
  assert.equal(L.moveLine(sc, 2, 1), false, "the last line cannot go down");
  // a removed action; a cue left with nothing to do goes, one with a `set` stays
  const jump = L.lineActions(sc, 2).find((a) => a.label === "jump");
  assert.ok(L.removeLineAction(sc, jump.ci, jump.mi));
  assert.equal(sc.cues.some((c) => c.delay === 0.5), false);
  const walk = L.lineActions(sc, 1).find((a) => a.label === "→ 200");
  L.removeLineAction(sc, walk.ci, walk.mi);
  assert.deepEqual(plain(sc.cues.find((c) => c.set)), { line: 1, set: { light: 1 }, people: [] });
  // a deleted line takes its actions; later ones move up
  assert.ok(L.removeLine(sc, 1));
  assert.deepEqual(lineIds(), [ids[0], ids[1]]);
  assert.deepEqual(plain(L.lineActions(sc, 1)).map((a) => a.label), ["bow"]);
  assert.equal(L.lineActions(sc, 2).length, 0);
  assert.deepEqual([...L.quickCheck(story, { codeActions, motions }).issues], []);
  // a cue on a line the scene does not have is flagged; a person removed takes their moves
  sc.cues.push({ line: 7, people: [{ who: pid, do: "wave" }] });
  assert.ok(L.quickCheck(story, { codeActions, motions }).issues.some((m) => m.startsWith("[Bad Cue]") && m.includes("câu 7")));
  sc.cues.pop();
  assert.ok(L.removePerson(sc, pid));
  assert.equal(sc.people[pid], undefined);
  assert.equal((sc.cues || []).some((c) => (c.people || []).some((m) => m.who === pid)), false);
});

test("authoring: moving or deleting a line keeps grammar tips and labels on their sentence (gongitsune river_eel, tsukimi)", () => {
  const L = MM.Lesson;
  const read = (id) => JSON.parse(fs.readFileSync(path.join(rootDir, "../../web/public/stories", id, "story.json"), "utf8"));
  const gon = read("gongitsune");
  const eel = gon.scenes.find((s) => s.id === "river_eel");
  const tipAfter = () => eel.lines[eel.tips[0].after].id;
  assert.deepEqual(eel.lines.map((l) => l.id), ["g05", "g06", "g07"]);
  assert.equal(tipAfter(), "g07", "「Vよう + とする」 comes after いたずらをしようとしました");
  assert.ok(L.moveLine(eel, 2, -1)); // g07 up
  assert.deepEqual(eel.lines.map((l) => l.id), ["g05", "g07", "g06"]);
  assert.equal(tipAfter(), "g07", "the tip moved with its sentence, not left after g06");
  assert.ok(L.moveLine(eel, 1, -1));
  assert.equal(tipAfter(), "g07");
  // the sentence the tip follows is deleted: the tip comes after the line before (here: before the first, -1)
  assert.ok(L.removeLine(eel, 0));
  assert.equal(eel.tips[0].after, -1);
  const tsu = read("tsukimi");
  const village = tsu.scenes.find((s) => s.id === "village_dusk");
  const labelLine = (txt) => village.lines[village.labels.find((l) => l.text === txt).afterLine].id;
  assert.equal(labelLine("お{月見|つきみ}"), "t02");
  assert.ok(L.moveLine(village, 1, -1)); // t02 up
  assert.equal(labelLine("お{月見|つきみ}"), "t02", "the お月見 label shows when its own sentence starts");
  assert.equal(labelLine("{満月|まんげつ}"), "t01");
  // a deleted line: labels after it move up; one shown with it now shows with the next line
  const paku = tsu.scenes.find((s) => s.id === "engawa_paku");
  const ids = paku.lines.map((l) => l.id);
  const at = (txt) => paku.labels.find((l) => l.text === txt).afterLine;
  assert.equal(paku.lines[at("あと ふたつ")].id, "t08");
  assert.ok(L.removeLine(paku, 1));
  assert.equal(paku.lines[at("あと ふたつ")].id, "t08");
  assert.equal(paku.lines[at("{食|た}べちゃった")].id, ids[2]);
  assert.ok(L.removeLine(paku, 1)); // the label's own line
  assert.equal(paku.lines[at("{食|た}べちゃった")].id, "t08", "shown from the next line on, not dropped");
});

test("lesson tab: new words under an old ttsText — the old clip is not played and the reading must be confirmed (gongitsune g05)", () => {
  const L = MM.Lesson;
  const gon = JSON.parse(fs.readFileSync(path.join(rootDir, "../../web/public/stories/gongitsune/story.json"), "utf8"));
  const base = L.audioBaseline(gon);
  const opts = { codeActions: Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), motions: JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8")), audioBaseline: base };
  const g05 = L.linesById(gon).g05;
  const reading = g05.ttsText;
  assert.equal(L.oldReading(g05, gon, base), false);
  assert.equal(L.lineAudioState(g05, gon, base), "ok");
  const oldWords = L.shownWords(g05);
  L.setLineText(g05, "こんにちは。");
  assert.equal(g05.jaPlain, "こんにちは。", "jaPlain follows the words even with a ttsText");
  assert.equal(g05.ttsText, reading, "the reading is the author's: never rewritten silently");
  assert.equal(L.oldReading(g05, gon, base), true);
  assert.equal(L.lineAudioState(g05, gon, base), "stale");
  const issues = [...L.quickCheck(gon, opts).issues];
  assert.ok(issues.some((m) => m.startsWith("[ttsText] river_eel/g05")), issues.join(" | "));
  const play = L.previewStory(gon, base);
  assert.ok(play.stale.includes("river_eel/g05"));
  const pg05 = L.linesById(play.story).g05;
  assert.ok(!("audioUrl" in pg05), "the preview plays the new words silently, not the old clip");
  // what the preview, 📦 and 🔗 send is what a save writes: the reading is marked as the old words' (review 3: a
  // package without ttsFor, opened in the Studio, voiced the old sentence under こんにちは。 and every check passed)
  assert.equal(pg05.ttsFor, oldWords);
  assert.equal(L.oldReading(pg05, play.story, null), true, "the package's story alone (no baseline) still knows");
  assert.ok(L.quickCheck(play.story, {}).issues.some((m) => m.startsWith("[ttsText] river_eel/g05")));
  assert.equal("ttsFor" in g05, false, "the story being edited is not touched");
  assert.equal(L.linesById(play.story).g07.audioUrl, "/stories/gongitsune/audio/g07.mp3");
  // the author confirms: a new reading for the new words, or none (read the words themselves)
  L.setLineReading(g05, "こんにちは");
  assert.equal(L.oldReading(g05, gon, base), false);
  assert.equal(L.lineAudioState(g05, gon, base), "stale", "still a new clip to make");
  assert.ok(![...L.quickCheck(gon, opts).issues].some((m) => m.startsWith("[ttsText]")));
  L.setLineReading(g05, "  ");
  assert.equal("ttsText" in g05, false);
  assert.equal(L.spokenText(g05), "こんにちは。");
  // the same words back with the old reading: the clip fits again
  L.setLineText(g05, "{雨|あめ}があがった{日|ひ}、ごんは{川|かわ}へ{行|い}きました。{川|かわ}の{中|なか}で、{兵十|ひょうじゅう}が{網|あみ}で{魚|さかな}をとっていました。");
  L.setLineReading(g05, reading);
  assert.equal(L.lineAudioState(g05, gon, base), "ok");
});

test("lesson tab: saved and opened again, new words under an old reading never play the old clip (gongitsune g05, PR #12 review)", () => {
  const L = MM.Lesson;
  const disk = fs.readFileSync(path.join(rootDir, "../../web/public/stories/gongitsune/story.json"), "utf8");
  const gon = JSON.parse(disk);
  const opts = (base) => ({ codeActions: Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), motions: JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8")), audioBaseline: base });
  const base = L.audioBaseline(gon);
  const g05 = L.linesById(gon).g05;
  const was = L.shownWords(g05), reading = g05.ttsText, clip = g05.audioUrl;
  L.setLineText(g05, "こんにちは。");
  // Lưu: the clip of the old words comes off the line, and the reading keeps the words it was made for
  assert.deepEqual([...L.dropStaleClips(gon, base)], ["river_eel/g05"]);
  assert.ok(!("audioUrl" in g05) && !("ttsHash" in g05) && !("mouth" in g05), JSON.stringify(g05));
  assert.ok(g05.durationSec >= 1.5, "held as long as its words need");
  assert.equal(g05.ttsText, reading);
  assert.equal(g05.ttsFor, was);
  assert.equal(L.linesById(gon).g07.audioUrl, "/stories/gongitsune/audio/g07.mp3", "a clip of unchanged words stays");
  // opened again in a new browser session: the baseline is the saved file — still an old reading, never a clip
  const saved = JSON.parse(JSON.stringify(gon));
  const base2 = L.audioBaseline(saved);
  const s05 = L.linesById(saved).g05;
  assert.equal(L.oldReading(s05, saved, base2), true);
  assert.equal(L.lineAudioState(s05, saved, base2), "none");
  assert.ok([...L.quickCheck(saved, opts(base2)).issues].some((m) => m.startsWith("[ttsText] river_eel/g05")));
  assert.ok(!L.previewStory(saved, base2).story.scenes.some((sc) => (sc.lines || []).some((ln) => ln.audioUrl === clip)));
  // a file saved by hand with the old clip and a ttsFor: the clip is stale when opened (muted in the preview)
  const hand = JSON.parse(disk);
  Object.assign(L.linesById(hand).g05, { jaRuby: "こんにちは。", jaPlain: "こんにちは。", ttsFor: was });
  const base3 = L.audioBaseline(hand);
  assert.equal(L.lineAudioState(L.linesById(hand).g05, hand, base3), "stale");
  assert.ok(L.previewStory(hand, base3).stale.includes("river_eel/g05"));
  // jaRuby edited ALONE in the JSON box (jaPlain and ttsText left): the words on screen are new — flagged both ways
  const json = JSON.parse(disk);
  const base4 = L.audioBaseline(json);
  const sc = json.scenes.find((x) => x.id === "river_eel");
  const before = JSON.parse(JSON.stringify(sc));
  sc.lines.find((ln) => ln.id === "g05").jaRuby = "こんにちは。";
  L.confirmEditedReadings(before, sc);
  const j05 = L.linesById(json).g05;
  assert.equal(L.shownWords(j05), "こんにちは。");
  assert.equal(L.lineAudioState(j05, json, base4), "stale");
  const issues = [...L.quickCheck(json, opts(base4)).issues];
  assert.ok(issues.some((m) => m.startsWith("[jaPlain] river_eel/g05")), issues.join(" | "));
  assert.ok(issues.some((m) => m.startsWith("[ttsText] river_eel/g05")), issues.join(" | "));
  // a reading typed in the JSON box (or the form) is the reading of the words the line has then
  const sc2 = JSON.parse(JSON.stringify(sc));
  sc2.lines.find((ln) => ln.id === "g05").ttsText = "こんにちは。";
  L.confirmEditedReadings(sc, sc2);
  assert.equal(sc2.lines.find((ln) => ln.id === "g05").ttsFor, "こんにちは。");
  assert.equal("ttsFor" in sc2.lines.find((ln) => ln.id === "g06"), false, "a line without a reading gets none");
  assert.equal("ttsFor" in sc2.lines.find((ln) => ln.id === "g07"), false, "an untouched reading keeps what it had");
  const typed = L.makeLine("x1", "narr", "{兵十|ひょうじゅう}だ。", "");
  L.setLineReading(typed, "ひょうじゅうだ。");
  assert.equal(typed.ttsFor, "兵十だ。");
  L.setLineReading(typed, "");
  assert.ok(!("ttsText" in typed) && !("ttsFor" in typed));
});

test("lesson: ids are the author's words — a line called \"constructor\" is a line like any other", () => {
  const L = MM.Lesson;
  const story = L.newStory({ id: "constructor", titleJa: "コンストラクタ", titleVi: "constructor" });
  const ln = story.scenes[0].lines[0];
  ln.id = "constructor";
  assert.equal(L.linesById(story).constructor, ln, "listed (it was Object itself, and 🔊 wrote the voice onto Object)");
  assert.deepEqual(Object.keys(L.linesById(story)), ["constructor", "l02", "l03"]);
  // a reading typed in the JSON box for it: its ttsFor follows, as for any line
  const before = JSON.parse(JSON.stringify(story.scenes[0]));
  const after = JSON.parse(JSON.stringify(story.scenes[0]));
  after.lines[0].ttsText = "きょうは いい てんきです。";
  L.confirmEditedReadings(before, after);
  assert.equal(after.lines[0].ttsFor, L.shownWords(after.lines[0]));
  assert.equal(typeof Object.prototype.constructor, "function");
});

test("Studio sounds: a motion event plays an existing sfx file or a blip — never audio/sfx_<event> that is not there", () => {
  const L = MM.Lesson;
  const files = new Set(fs.readdirSync(path.join(rootDir, "audio")).filter((f) => /^sfx_.*\.wav$/.test(f)).map((f) => f.slice(4, -4)));
  assert.deepEqual([...L.SFX_FILES].sort(), [...files].sort(), "SFX_FILES is labs/mascot-motion/audio/sfx_*.wav");
  for (const v of Object.values(L.EVENT_SFX)) assert.ok(files.has(v), v);
  const motions = JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8"));
  const emits = new Set();
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (k === "emit") emits.add(v); else walk(v); } };
  walk(motions);
  assert.ok(emits.has("strand"));
  for (const ev of emits) { const n = L.eventSfx(ev); assert.ok(n === null || files.has(n), `${ev} → ${n}`); }
  assert.equal(L.eventSfx("strand"), "step"); // weave_hat: sfx_strand.mp3 was a 404 on the site
  assert.equal(L.eventSfx("pop"), "pop");
  assert.equal(L.eventSfx("sparkle_burst"), null);
  assert.equal(L.eventSfx("constructor"), null);
});

test("lesson tab: a game list typed as {} is a [Cấu trúc] problem, not a crash; the form makes it a list again", () => {
  const L = MM.Lesson;
  const sc = { id: "g", lines: [{ id: "l1", jaRuby: "はい", jaPlain: "はい" }], interaction: { type: "drag", items: {}, spots: { a: { id: "s1", x: 1, y: 2 } }, doneLines: {} } };
  const story = { id: "x", scenes: [sc] };
  assert.doesNotThrow(() => L.spokenLines(sc));
  assert.doesNotThrow(() => L.dragClashes(sc));
  const r = L.quickCheck(story, {});
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((m) => m.includes("interaction.items")), [...r.issues].join(" | "));
  L.addDragItem(sc);
  assert.ok(Array.isArray(sc.interaction.items) && sc.interaction.items.length === 1);
  L.addTapSpot(sc);
  assert.deepEqual(sc.interaction.spots.map((s) => s.id), ["s1", "s2"], "a keyed object keeps its spots");
});

/** a plain JSON copy (drops undefined fields and prototypes, as the Studio's saved files do) */
const plain = (v) => JSON.parse(JSON.stringify(v));

test("lesson tools: SET_FEET is the ground the sets draw (world.js, world2.js), and the Studio's backdrops read it", () => {
  const { MM: W } = loadStudio(); // lesson_cli.mjs: the sets' code loaded too
  assert.equal(W.Lesson.SET_FEET.village, W.FEET);
  assert.equal(W.Lesson.SET_FEET.snow, W.SNOW_GROUND);
  const src = fs.readFileSync(path.join(rootDir, "studio.js"), "utf8");
  const block = src.slice(src.indexOf("const BACKDROPS = {"), src.indexOf("\n  };", src.indexOf("const BACKDROPS = {")));
  const feet = [...block.matchAll(/^ {4}(\w+): \{ label: "[^"]*", feet: ([^,]+),/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(feet.map(([k]) => k).sort(), Object.keys(W.Lesson.SET_FEET).sort(), "one ground per Studio backdrop");
  for (const [k, v] of feet) assert.equal(v, `MM.Lesson.SET_FEET.${k}`, `${k}: the Studio reads lesson.js SET_FEET`);
});

test("lesson tools: setBackdrop keeps people on the ground; addPerson puts one where + nhân vật does", () => {
  const L = MM.Lesson;
  const sc = { id: "s", backdrop: "set:village", set: { cam: 40, tod: 0 }, people: { a: { kind: "mascot:tanu", x: 100, y: 176 }, b: { kind: "mascot:piyo", x: 200, y: 120 } } };
  L.setBackdrop(sc, "house", { fusuma: 0.5 });
  assert.equal(sc.backdrop, "set:house");
  assert.deepEqual(plain(sc.set), { fusuma: 0.5, door: 0 });
  assert.equal(sc.people.a.y, 192, "2 px under the village ground stays 2 px under the house's (190)");
  assert.equal(sc.people.b.y, 120, "someone in the air stays there");
  assert.equal(L.addPerson(sc, "tanu", 0.25), "tanu");
  assert.equal(L.addPerson(sc, "tanu", 0.5), "tanu_2");
  assert.deepEqual(plain(sc.people.tanu_2), { kind: "mascot:tanu", x: 160, y: 190, scale: 1.4, face: "left", pose: "idle", seed: 0.5 });
  assert.equal(L.feetOf({ backdrop: "bg_room" }), 176, "a painted background: the default ground");
});

test("lesson_cli: the Studio's operations by command, all or nothing", () => {
  const { story } = lessonCli({ cmd: "new", id: "cli-test", titleJa: "テスト", titleVi: "Thử" });
  const r = lessonCli({ cmd: "edit", story, ops: [
    { op: "add_line", scene: "talk", voice: "piyo", ja: "{元気|げんき}？", vi: "Khỏe không?", at: 0 },
    { op: "add_cue", line: "l04", who: "piyo", action: "happy" },
  ] });
  const talk = r.story.scenes[1];
  assert.deepEqual(plain(talk.lines.map((l) => l.id)), ["l04", "l02", "l03"]);
  // the cue the template had on l02 (line 0) moved with it; the new one is on line 0
  assert.deepEqual(plain(talk.cues), [{ line: 1, people: [{ who: "tanu", do: "wave" }] }, { line: 0, people: [{ who: "piyo", do: "happy" }] }]);
  assert.deepEqual(plain(r.needsVoice), ["l01", "l04", "l02", "l03"]);
  assert.ok(r.quick.ok, r.quick.issues.join(" | "));
  assert.deepEqual(plain(r.changes.find((c) => c.path === "scenes[1 talk].lines")), { path: "scenes[1 talk].lines", before: ["l02", "l03"], after: ["l04", "l02", "l03"] });
  assert.throws(() => lessonCli({ cmd: "edit", story, ops: [{ op: "add_line", scene: "talk", ja: "ok" }, { op: "fly" }] }), /ops\[1\]: unknown op 'fly'/);
  assert.throws(() => lessonCli({ cmd: "edit", story, ops: [{ op: "add_line", scene: "nowhere", ja: "はい" }] }), /scene 'nowhere': no such scene \(0:intro, 1:talk\)/);
  assert.throws(() => lessonCli({ cmd: "edit", story, ops: [{ op: "set_person", scene: "talk", person: "tanu", pose: "dance" }] }), /pose 'dance': no such action/);
  assert.deepEqual(plain(story.scenes[1].lines.map((l) => l.id)), ["l02", "l03"], "the story given is never changed");
  const info = lessonCli({ cmd: "info" });
  assert.equal(info.sets.village.feet, 174);
  assert.ok(info.actions.includes("hug_one.A") && info.ops.add_drag_game);
});

test("lesson tools: one table of set knobs (SET_KNOBS) for the Studio's sliders and the MCP's checks", () => {
  const L = MM.Lesson;
  assert.deepEqual(Object.keys(L.SET_KNOBS).sort(), Object.keys(L.SET_FEET).sort(), "every set has its knobs (maybe none)");
  for (const [set, knobs] of Object.entries(L.SET_KNOBS))
    for (const [k, [a, b, step, what]] of Object.entries(knobs)) assert.ok(a < b && step > 0 && what, `${set}.${k}`);
  const src = fs.readFileSync(path.join(rootDir, "studio.js"), "utf8");
  const block = src.slice(src.indexOf("const BACKDROPS = {"), src.indexOf("\n  };", src.indexOf("const BACKDROPS = {")));
  const sliders = [...block.matchAll(/knobs: ([^\s,}]+)/g)].map((m) => m[1]);
  assert.ok(sliders.length >= 7 && sliders.every((k) => /^MM\.Lesson\.SET_KNOBS\.\w+$/.test(k)), `the Studio's sliders read SET_KNOBS: ${sliders}`);
  assert.deepEqual(plain(L.knobProblems("village", { tod: 1.7, cam: 250 })), []);
  assert.deepEqual(plain(L.knobProblems("village", { todd: 1, tod: 3, cam: "x" })), [
    "village has no knob 'todd' (tod, cam, matsuri)", "tod 3: 0…2 — giờ (0 ngày → 1 hoàng hôn → 2 đêm)", 'cam "x": 0…900 — máy quay x']);
  assert.deepEqual(plain(L.knobProblems("pond", { x: 1 })), ["pond has no knob 'x' (none)"]);
  assert.match(L.knobProblems("castle", {})[0], /^set 'castle': plain, village/);
});

test("lesson tools: a title with furigana — the card shows it, the catalog the plain words; bare kanji are refused", () => {
  const L = MM.Lesson;
  const st = L.newStory({ id: "ichinichi", titleJa: "{一日|いちにち}のあいさつ", titleVi: "Chào hỏi" });
  assert.equal(st.titleJa, "一日のあいさつ");
  assert.equal(st.scenes[0].titleCard.title, "{一日|いちにち}のあいさつ");
  assert.equal(st.reading.sectionTitle, "一日のあいさつ");
  const ruby = L.quickCheck(st, { codeActions: Object.keys(MM.ACT), motions: MM.MOTIONS }).issues.filter((m) => /Furigana|Ruby/.test(m));
  assert.deepEqual(plain(ruby), []);
  assert.throws(() => L.newStory({ id: "ichinichi", titleJa: "一日のあいさつ" }), /tên bài: .*一日.* — viết \{漢字\|かんじ\}/);
  assert.throws(() => lessonCli({ cmd: "new", id: "asa", titleJa: "朝" }), /^Error: tên bài: kanji chưa có furigana: 朝/);
});

test("lesson tools: level and title follow on the card and the reader (setStoryInfo); a new lesson takes its level", () => {
  const L = MM.Lesson;
  const st = L.newStory({ id: "yuki", titleJa: "{雪|ゆき}の{日|ひ}", titleVi: "Ngày tuyết", level: "N4" });
  assert.equal(st.level, "JLPT N4");
  assert.equal(st.scenes[0].titleCard.credit, "タヌ劇場 · N4");
  assert.throws(() => L.newStory({ id: "yuki", titleJa: "ゆき", level: "N6" }), /trình độ: một trong JLPT N5/);
  // a lesson made as N5 showed 'タヌ劇場 · N5' after its level changed: the card, the reader follow what they showed
  const old = L.newStory({ id: "omimai", titleJa: "おみまい", titleVi: "Thăm ốm" });
  assert.deepEqual(L.setStoryInfo(old, { titleJa: "{雪|ゆき}の{日|ひ}の おみまい", titleVi: "Thăm bạn ngày tuyết", level: "jlpt n4" }), ["titleJa", "titleVi", "level"]);
  const card = old.scenes[0].titleCard;
  assert.deepEqual([old.titleJa, card.title, old.reading.sectionTitle], ["雪の日の おみまい", "{雪|ゆき}の{日|ひ}の おみまい", "雪の日の おみまい"]);
  assert.deepEqual([card.subtitle, old.reading.subtitle, card.credit, old.level], ["Thăm bạn ngày tuyết", "Bài đọc · Thăm bạn ngày tuyết", "タヌ劇場 · N4", "JLPT N4"]);
  // a card the author wrote themselves is left alone; plain words change only the catalog's title
  card.subtitle = "Tự viết";
  L.setStoryInfo(old, { titleVi: "Khác", titleJa: "雪の日" });
  assert.deepEqual([card.subtitle, card.title, old.titleJa], ["Tự viết", "{雪|ゆき}の{日|ひ}の おみまい", "雪の日"]);
  assert.throws(() => L.setStoryInfo(old, { titleJa: "{雪|ゆき}と夜" }), /tên bài: kanji chưa có furigana: 夜/);
});

test("lesson tools: the reader made from the voiced lines (readingFromLines) — a sentence a line, a chapter a scene", () => {
  const L = MM.Lesson;
  const st = L.newStory({ id: "yomu", titleJa: "{本|ほん}", titleVi: "Sách" });
  const talk = st.scenes[1];
  talk.lines.push({ ...L.makeLine("l04", "tanu", "{本|ほん}を {読|よ}みます。", "Tớ đọc sách."), audioUrl: "audio/l04.mp3", durationSec: 1.5, mouth: "0:a", ttsHash: "x" });
  talk.lines.push({ id: "l05", voice: "tanu", jaRuby: "ラララ", vi: "la", lyrics: [] });
  const res = L.readingFromLines(st, { skip: ["l03"], titles: { talk: "{本|ほん}の{話|はなし}" },
    vocab: [{ id: "v1", word: "本（ほん）", reading: "ほん", meaningVi: "sách", forms: ["読み"] }],
    grammar: [{ id: "g1", pattern: "〜ます", meaningVi: "lịch sự", exampleRuby: "{本|ほん}を {読|よ}みます。" }] });
  const rd = st.reading;
  assert.deepEqual(rd.sentences.map((x) => x.jaRuby), ["{今日|きょう}は いい {天気|てんき}です。", "こんにちは、ピヨ！", "{本|ほん}を {読|よ}みます。"]);
  const s = rd.sentences[2];
  assert.deepEqual([s.audioUrl, s.durationSec, s.mouth, s.highlightVocabIds], ["audio/l04.mp3", 1.5, "0:a", ["v1"]]);
  assert.deepEqual(rd.chapters.map((c) => [c.title, c.sentenceIds.length, c.scene]), [["{第|だい}1{章|しょう}", 1, "intro"], ["{本|ほん}の{話|はなし}", 2, "talk"]]);
  assert.equal(rd.grammar[0].exampleJa, "本を読みます。");
  assert.deepEqual(L.vocabNeedles({ word: "本（ほん）", forms: ["読み"] }), ["読み", "本"]);
  assert.deepEqual(res.unvoiced.sort(), ["l01", "l02"]);
});

test("lesson tools: who can speak (voicelessPeople / addVoice), the next scene starts where people end (peopleAtEnd)", () => {
  const L = MM.Lesson;
  const st = L.newStory({ id: "kero", titleJa: "ケロ", titleVi: "Kero" });
  const talk = st.scenes[1];
  talk.people.kero = { kind: "mascot:kero", x: 360, y: 176, scale: 1.4, face: "left", pose: "idle" };
  assert.deepEqual(L.voicelessPeople(st, talk), ["kero"]);
  const v = L.addVoice(st, "kero", 42, { name: "ケロ", speedScale: 1.1 });
  assert.deepEqual([v.label, st.voices.kero.speakerId, L.voicelessPeople(st, talk)], ["ケロ (VOICEVOX 42)", 42, []]);
  assert.throws(() => L.addVoice(st, "kero", 3042), /speakerId: a VOICEVOX talk style/);
  // kero walks in on line 1 and waves; piyo leaves: "+ cảnh" starts the next scene from there
  talk.cues.push({ line: 1, people: [{ who: "kero", walkTo: 250, then: "wave" }, { who: "piyo", walkTo: 380, then: "exit" }] });
  const end = L.peopleAtEnd(talk);
  assert.deepEqual([end.kero.x, end.kero.face, end.kero.pose, "piyo" in end], [250, "left", "wave", false]);
  assert.deepEqual(Object.keys(L.sceneLike(st, talk).people).sort(), ["kero", "tanu"]);
  // a tap spot's line typed in the JSON gets the jaPlain and speaker label the form's lines have
  const after = JSON.parse(JSON.stringify(talk));
  after.interaction = { type: "tap", spots: [{ id: "s1", label: "ここ", x: 100, y: 100, line: { id: "l09", voice: "piyo", jaRuby: "{雪|ゆき}だ！", vi: "Tuyết!" } }] };
  const line = L.confirmEditedReadings(talk, after).interaction.spots[0].line;
  assert.deepEqual([line.jaPlain, line.speakerLabel], ["雪だ！", L.SPEAKER.piyo]);
});

test("lesson_cli: a game is changed in place — set_game, set_game_item, add_game_item; add_* again only with replace", () => {
  const { story } = lessonCli({ cmd: "new", id: "game-test", titleJa: "ゲーム", titleVi: "Trò chơi" });
  const made = lessonCli({ cmd: "edit", story, ops: [
    { op: "add_drag_game", scene: "talk", items: [{ label: "おはよう", from: [200, 190], to: [88, 104] }, { label: "こんばんは", from: [120, 190], to: [232, 104] }], doneLine: { ja: "できた！" } },
  ] }).story;
  const r = lessonCli({ cmd: "edit", story: made, ops: [
    { op: "set_game_item", scene: "talk", item: "w1", to: [70, 100], labelVi: "bạn bè" },
    { op: "add_game_item", scene: "talk", label: "おやすみ", from: [160, 186], to: [160, 60] },
    { op: "set_game", scene: "talk", hint: "KÉO CÂU CHÀO", mode: "one" },
    { op: "set_game_item", scene: "talk", item: "w2", remove: true },
  ] });
  const game = r.story.scenes[1].interaction;
  assert.deepEqual(plain(game.items.map((it) => [it.id, it.from, it.to])), [["w1", [200, 190], [70, 100]], ["w3", [160, 186], [160, 60]]]);
  assert.equal(game.items[0].labelVi, "bạn bè");
  assert.equal(game.hint, "KÉO CÂU CHÀO");
  assert.equal(game.mode, "one");
  assert.ok(r.quick.ok, r.quick.issues.join(" | "));
  assert.throws(() => lessonCli({ cmd: "edit", story: made, ops: [{ op: "add_tap_game", scene: "talk", spots: [{ label: "つき", x: 58, y: 30 }] }] }),
    /has a drag game: set_game \/ set_game_item \/ add_game_item change it, replace: true starts over/);
  const tap = lessonCli({ cmd: "edit", story: made, ops: [{ op: "add_tap_game", scene: "talk", replace: true, spots: [{ label: "つき", x: 58, y: 30, r: 12 }] }] }).story.scenes[1].interaction;
  assert.equal(tap.type, "tap");
  assert.equal(tap.spots[0].r, 12);
  assert.throws(() => lessonCli({ cmd: "edit", story: made, ops: [{ op: "set_game_item", scene: "talk", item: "w1", x: 3 }] }), /x: a drag card moves by from \/ to/);
  assert.throws(() => lessonCli({ cmd: "edit", story: made, ops: [{ op: "set_game", scene: "talk", doneLine: { ja: "また" } }] }), /set_line changes its words/);
  assert.throws(() => lessonCli({ cmd: "edit", story: made, ops: [{ op: "set_backdrop", scene: "talk", set: "village", params: { tod: 5 } }] }), /tod 5: 0…2/);
  const info = lessonCli({ cmd: "info" });
  assert.deepEqual(plain(info.sets.village.params.tod), { min: 0, max: 2, step: 0.01, what: "giờ (0 ngày → 1 hoàng hôn → 2 đêm)" });
  assert.ok(info.ops.set_game && info.ops.set_game_item && info.ops.add_game_item);
});

test("character cards: a card, {key, spec} or a bare spec; main-cast keys and flat shadows are caught", () => {
  const C = MM.CharacterCard;
  const spec = JSON.parse(JSON.stringify(MM.DEFS.neko.spec));
  const card = C.make("neko", spec, { preview: { frames: "neko.sheet.png", cells: ["idle"] } });
  assert.equal(card.format, "tanu-character/1");
  assert.deepEqual(plain(C.parse(JSON.stringify(card))), { key: "neko", spec });
  assert.deepEqual(plain(C.parse(`Here it is: {"key": "mike", "spec": ${JSON.stringify(spec)}}`)), { key: "mike", spec });
  assert.equal(C.parse({ ...spec, kind: undefined }).spec.kind, "biped");
  assert.throws(() => C.parse({ format: "tanu-motion/1" }), /tanu-character\/1/);
  assert.deepEqual(plain(C.validate("neko", spec).errors), ["neko: a main-cast character — pick another key"]);
  assert.deepEqual(plain(C.validate("mike", spec)), { ok: true, errors: [], warnings: [] });
  const flat = { ...spec, colors: { ...spec.colors, furD: spec.colors.furL } };
  assert.match(C.validate("mike", flat).warnings[0], /colors\.furD .* is not darker than fur/);
  assert.match(C.prompt("làm nó thành mèo tam thể", card), /Change requested: làm nó thành mèo tam thể/);
  assert.match(C.prompt("một chú ếch"), /Request \(may be Vietnamese or Japanese\): một chú ếch/);
});

test("dances: written in beats, motions.json holds exactly what dances.mjs makes, on the beat at any tempo", () => {
  const stored = JSON.parse(fs.readFileSync(path.join(rootDir, "motions.json"), "utf8"));
  for (const name of Object.keys(DANCES)) {
    const m = stored[name];
    assert.ok(m, `${name} is in motions.json (node dances.mjs --write)`);
    assert.deepEqual(m, danceMotion(name, m.bpm), `${name}: motions.json is not dances.mjs's output at ${m.bpm} BPM — run node dances.mjs --bpm ${m.bpm} --write`);
    assert.equal(MM.checkMotion(name, m).join("\n"), "");
    assert.equal(m.loop, true);
    const beat = 60 / m.bpm;
    assert.ok(Math.abs(m.dur - m.beats * beat) < 1e-3);
    for (const k of m.keys) assert.ok(Math.abs(k.t / beat * 4 - Math.round(k.t / beat * 4)) < 0.01, `${name} key at ${k.t} s is off the quarter beats`);
  }
  const fast = danceMotion("dance_wassup", 150);
  assert.equal(fast.dur, 6.4);
  assert.equal(MM.checkMotion("w150", fast).join("\n"), "");
  assert.throws(() => danceMotion("dance_wassup", 20), /bpm 20/);
  assert.throws(() => danceMotion("dance_x"), /no dance 'dance_x'/);
  // each part keeps its own ease where beats meet: the salute snaps ("back") on beat 4 while the body sways ("inOut")
  const w = danceMotion("dance_wassup", 140);
  const b4 = w.keys.find((k) => k.t === Math.round(4 * 60 / 140 * 1000) / 1000);
  assert.equal(b4.armR, 3.1);
  assert.equal(b4.eases.armR, "back");
  assert.equal(b4.ease ?? "inOut", "inOut");
  MM.defineMotion("w140_check", w);
  // the knees go down on every groove beat and up between them
  for (let b = 0; b < 4; b++) {
    const on = MM.playKeys(MM.MOTIONS.w140_check, (b * 60) / 140);
    const off = MM.playKeys(MM.MOTIONS.w140_check, ((b + 0.5) * 60) / 140);
    assert.ok(on.sq > 0.06 && off.sq < 0 && off.hop > 2, `beat ${b}: down on the beat, up on the "and"`);
  }
  // the jump: up on 14.5, in the air with both arms up
  const air = MM.playKeys(MM.MOTIONS.w140_check, (14.5 * 60) / 140);
  assert.ok(air.hop > 10 && air.armR > 3 && air.armL > 3 && air.eyes === "star");
  // a song's dance keeps its song's tempo (sing_sway: the 120 BPM of 「ようびの うた」, beat 0 = the clip's start) when
  // the club dances are re-timed; --dance re-times only the one named
  const all = allDances(150);
  assert.equal(all.dance_wassup.bpm, 150);
  assert.equal(all.sing_sway.bpm, 120);
  assert.equal(danceMotion("sing_sway").bpm, 120);
  assert.deepEqual(Object.keys(allDances(100, "sing_sway")), ["sing_sway"]);
  assert.equal(allDances(100, "sing_sway").sing_sway.bpm, 100);
  assert.throws(() => allDances(120, "dance_x"), /no dance 'dance_x'/);
  MM.defineMotion("sway_check", danceMotion("sing_sway"));
  for (let b = 0; b < 8; b++) {
    const on = MM.playKeys(MM.MOTIONS.sway_check, (b * 60) / 120);
    const off = MM.playKeys(MM.MOTIONS.sway_check, ((b + 0.5) * 60) / 120);
    assert.ok(on.hop < 0.01 && off.hop > 1, `sing_sway beat ${b}: down on the beat, up between`);
  }
  const wave = MM.playKeys(MM.MOTIONS.sway_check, (5 * 60) / 120);
  assert.ok(wave.armR > 2 && wave.armL > 2, "bar 2: both arms up, waving");
});

console.log(`\nALL ${passed} STUDIO TESTS PASSED!`);
