/**
 * The direction kit (src/engine/direction): Remotion-style timing, shot framing by the rules of composition, the
 * shot planner's camera grammar and continuity rules, the edit grammar and the pixel transitions.
 * Same zero-dependency harness as engine.test.mjs.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");

async function loadTsModule(relPath) {
  const res = await build({ entryPoints: [path.join(webRoot, relPath)], bundle: true, format: "esm", platform: "node", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString("base64")}`);
}

const d = await loadTsModule("src/engine/direction/index.ts");
const data = JSON.parse(fs.readFileSync(path.join(webRoot, "src/engine/direction/directions.json"), "utf8"));

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.stack?.split("\n").slice(0, 3).join("\n    ")}`);
  }
}
const near = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ""} ${a} ≉ ${b} (±${eps})`);

console.log("Direction kit: timing");

test("interpolate: piecewise, clamp by default, extend and identity outside, eased segments", () => {
  near(d.interpolate(5, [0, 10], [0, 100]), 50);
  near(d.interpolate(-5, [0, 10], [0, 100]), 0);
  near(d.interpolate(15, [0, 10], [0, 100]), 100);
  near(d.interpolate(15, [0, 10], [0, 100], { extrapolateRight: "extend" }), 150);
  near(d.interpolate(-3, [0, 10], [0, 100], { extrapolateLeft: "identity" }), -3);
  near(d.interpolate(15, [0, 10, 20], [0, 100, 0]), 50);
  near(d.interpolate(5, [0, 10], [0, 100], { easing: (k) => k * k }), 25);
  assert.throws(() => d.interpolate(1, [0, 0], [0, 1]));
  assert.throws(() => d.interpolate(1, [0, 1, 2], [0, 1]));
});

test("spring: 0 at rest, settles at 1, an under-damped spring overshoots, clamping and critical damping never do", () => {
  assert.equal(d.spring(0), 0);
  near(d.spring(5), 1, 1e-3);
  const samples = (cfg) => Array.from({ length: 300 }, (_, i) => d.spring(i / 100, cfg));
  assert.ok(Math.max(...samples({ stiffness: 100, damping: 10 })) > 1.05, "default spring bounces");
  assert.ok(Math.max(...samples({ stiffness: 100, damping: 10, overshootClamping: true })) <= 1);
  assert.ok(Math.max(...samples({ stiffness: 100, damping: 20 })) <= 1 + 1e-9, "critically damped: no bounce");
  assert.ok(Math.max(...samples({ stiffness: 100, damping: 40 })) <= 1 + 1e-9, "over-damped: no bounce");
  // the same curve at any frame rate: closed form, no stepping
  near(d.spring(0.5, { stiffness: 170, damping: 26 }), d.spring(15 / 30, { stiffness: 170, damping: 26 }), 1e-12);
});

test("measureSpring: stiffer settles sooner, more damping settles sooner than a bouncy spring", () => {
  const soft = d.measureSpring({ stiffness: 90, damping: 22 });
  const stiff = d.measureSpring({ stiffness: 320, damping: 18 });
  assert.ok(stiff < soft, `${stiff} < ${soft}`);
  assert.ok(d.measureSpring({ stiffness: 100, damping: 20 }) < d.measureSpring({ stiffness: 100, damping: 5 }));
  const T = d.measureSpring({ stiffness: 170, damping: 26 });
  assert.ok(Math.abs(1 - d.spring(T, { stiffness: 170, damping: 26 })) <= 0.005);
});

test("springToCss: a CSS linear() curve from 0 to 1 with the spring's duration", () => {
  const css = d.springToCss({ stiffness: 260, damping: 14 }, 20);
  assert.match(css.easing, /^linear\(0, .* 1\)$/);
  assert.equal(css.easing.split(",").length, 21);
  assert.ok(css.easing.split(",").some((p) => parseFloat(p) > 1), "the bounce is in the curve");
  assert.ok(css.durationSec > 0.2 && css.durationSec < 2);
});

test("named easings: the canvas and CSS share one cubic-bézier each", () => {
  for (const name of Object.keys(d.BEZIERS)) {
    const f = d.resolveEasing(name);
    near(f(0), 0, 1e-9, name);
    near(f(1), 1, 1e-9, name);
    assert.equal(d.cssEasing(name), `cubic-bezier(${d.BEZIERS[name].join(", ")})`);
  }
  near(d.resolveEasing("outCubic")(0.5), 1 - 0.5 ** 3, 0.02);
  near(d.resolveEasing("inCubic")(0.5), 0.5 ** 3, 0.02);
  assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => d.resolveEasing("outBack")(i / 49))) > 1, "outBack overshoots");
  assert.equal(d.resolveEasing("nope")(0.3), 0.3);
  assert.equal(d.cssEasing("nope"), "linear");
  assert.equal(d.stagger(3, 0.1), 0.30000000000000004);
  assert.equal(d.stagger(-1, 0.1), 0);
  assert.equal(d.progress(0.25, 0.1, 0.3), 0.5);
});

console.log("Direction kit: shots");

test("parseShot: a size, a move, both, an object; unknown words give null", () => {
  assert.deepEqual(d.parseShot("cu"), { size: "cu", move: "static" });
  assert.deepEqual(d.parseShot("cu push_in"), { size: "cu", move: "push_in" });
  assert.deepEqual(d.parseShot("push_in ms"), { size: "ms", move: "push_in" });
  assert.deepEqual(d.parseShot("zoom_in"), { size: "mcu", move: "zoom_in" });
  assert.deepEqual(d.parseShot({ size: "two", on: "both" }), { size: "two", move: "static", on: "both" });
  assert.deepEqual(d.parseShot({ move: "pull_out", to: "ws", dur: 3 }), { size: "mcu", move: "pull_out", to: "ws", dur: 3 });
  for (const bad of ["", "closeup", "cu cu", "cu push_in shake", { size: "huge" }, { to: "far" }, 3, null, ["cu"]]) {
    assert.equal(d.parseShot(bad), null, JSON.stringify(bad));
  }
});

test("framing: eyes on the upper third, lead room in front of the face, never past the art's zoom limit", () => {
  assert.deepEqual(d.frameView(1, { x: 100, y: 90, face: 1 }), { zoom: 1, cx: 160, cy: 100 });
  const z = 1.85;
  const sw = 320 / z;
  const sh = 200 / z;
  // a face in the middle of the stage looking right: it sits on the left third, its eyes on the upper third
  const v = d.frameView(z, { x: 160, y: 100, face: 1 });
  near((160 - (v.cx - sw / 2)) / sw, 1 / 3, 0.01, "left third");
  near((100 - (v.cy - sh / 2)) / sh, 1 / 3, 0.01, "upper third");
  const l = d.frameView(z, { x: 160, y: 100, face: -1 });
  near((160 - (l.cx - sw / 2)) / sw, 2 / 3, 0.01, "looking left: right third");
  // a portrait window centred at x 120: the face goes to the window's middle
  const p = d.frameView(1.3, { x: 140, y: 100, face: 1 }, { anchorX: 120 });
  near((140 - (p.cx - 320 / 1.3 / 2)) * 1.3, 120, 0.01);
  assert.ok(d.frameView(9, { x: 160, y: 100, face: 0 }).zoom <= data.framing.maxZoom);
  // nobody to frame (off stage, hidden, a narrator): the whole stage, not a crop of its middle
  assert.deepEqual(d.frameView(1.85, null), { zoom: 1, cx: 160, cy: 100 });
  assert.deepEqual(d.shotView({ size: "cu", move: "push_in" }, 1, { subject: null }), { zoom: 1, cx: 160, cy: 100 });
  // the crop stays inside the stage at an edge
  const e = d.frameView(1.85, { x: 10, y: 10, face: -1 });
  assert.ok(e.cx - sw / 2 >= 0 && e.cy - sh / 2 >= 0);
});

const ctxA = { subject: { x: 90, y: 110, face: 1 }, partner: { x: 230, y: 110, face: -1 } };

test("push_in: from a wider size to the shot's, zoom rising the whole way; pull_out the other way", () => {
  const shot = { size: "cu", move: "push_in" };
  const zs = [0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 3].map((t) => d.shotView(shot, t, ctxA).zoom);
  near(zs[0], d.zoomOf("mcu"), 1e-6);
  near(zs[zs.length - 1], d.zoomOf("cu"), 1e-6);
  for (let i = 1; i < zs.length; i++) assert.ok(zs[i] >= zs[i - 1] - 1e-9, `rising: ${zs}`);
  const out = [0, 1.2, 2.4].map((t) => d.shotView({ size: "ms", move: "pull_out" }, t, ctxA).zoom);
  near(out[0], d.zoomOf("ms"), 1e-6);
  assert.equal(out[2], 1, "ms two steps wider is the wide shot");
});

test("zoom_in snaps with a little spring overshoot and settles on its size", () => {
  const zs = Array.from({ length: 60 }, (_, i) => d.shotView({ size: "cu", move: "zoom_in" }, i / 100, ctxA).zoom);
  assert.ok(Math.max(...zs) > d.zoomOf("cu"), "passes the target");
  assert.ok(Math.max(...zs) <= data.framing.maxZoom * 1.08);
  near(d.shotView({ size: "cu", move: "zoom_in" }, 2, ctxA).zoom, d.zoomOf("cu"), 1e-3);
});

test("pan starts on the previous view; shake decays; handheld drifts only a cropped frame", () => {
  const prev = { zoom: 1.3, cx: 230, cy: 120 };
  const a = d.shotView({ size: "ms", move: "pan" }, 0, { ...ctxA, prev });
  near(a.cx, 230, 1e-6);
  const b = d.shotView({ size: "ms", move: "pan" }, 2, { ...ctxA, prev });
  near(b.cx, d.frameView(1.3, ctxA.subject).cx, 1e-6);
  const s0 = d.shotView({ size: "ws", move: "shake" }, 0.05, ctxA);
  assert.ok(s0.zoom >= 1.05);
  assert.deepEqual(d.shotView({ size: "ws", move: "shake" }, 0.8, ctxA), d.shotView({ size: "ws", move: "shake" }, 1.5, ctxA));
  assert.deepEqual(d.shotView({ size: "ws", move: "static", handheld: true }, 1, { ...ctxA, sceneT: 3.3 }), { zoom: 1, cx: 160, cy: 100 });
  const h1 = d.shotView({ size: "mcu", move: "static", handheld: true }, 1, { ...ctxA, sceneT: 1 });
  const h2 = d.shotView({ size: "mcu", move: "static", handheld: true }, 1, { ...ctxA, sceneT: 2 });
  assert.ok(Math.hypot(h1.cx - h2.cx, h1.cy - h2.cy) > 0.05 && Math.abs(h1.cx - h2.cx) < 3);
  // a two-shot keeps both heads in
  const two = d.shotView({ size: "two", move: "static" }, 0, ctxA);
  const w = 320 / two.zoom;
  assert.ok(two.cx - w / 2 <= 90 - 20 && two.cx + w / 2 >= 230 + 20, JSON.stringify(two));
});

const grammar = data.presets.storybook.camera;
const plan = (lines, extra = {}) =>
  d.planShots({ lines, sides: ["left", "right"], voiceOf: { left: "a", right: "b" }, people: [], newPlace: true, closing: false, camera: grammar, ...extra });

test("planner: establish a new place wide, a narrator wide, the speakers in their own shots", () => {
  const p = plan([
    { id: "1", voice: "a" },
    { id: "2", voice: "narr" },
    { id: "3", voice: "b" },
    { id: "4", voice: "a" },
  ]);
  assert.deepEqual(p.map((s) => s.rule), ["establish", "narrator", "dialogue", "dialogue"]);
  assert.deepEqual(p.map((s) => s.size), ["ws", "ws", "ms", "ms"]);
  assert.equal(p[2].on, "right");
  assert.equal(p[3].on, "left");
  assert.equal(plan([{ id: "1", voice: "a" }], { newPlace: false })[0].rule, "dialogue");
});

test("planner: a shock snaps in, a feeling pushes in, a listener's emote is a reaction shot on the listener", () => {
  const p = plan(
    [
      { id: "1", voice: "a", emote: "shock" },
      { id: "2", voice: "b", emote: "heart" },
      { id: "3", voice: "a", emote: "sweat", emoteSide: "right" },
      { id: "4", voice: "b", action: "startle" },
    ],
    { newPlace: false }
  );
  assert.deepEqual(p.map((s) => s.rule), ["shock", "emphasis", "reaction+hold-after-move", "shock"]);
  assert.deepEqual(p.map((s) => `${s.size} ${s.move} ${s.on}`), ["cu zoom_in left", "mcu push_in right", "mcu static right", "cu zoom_in right"]);
  // the reaction on the same face right after its push-in holds where the push ended (never two pushes in a row)
  assert.match(p[2].rule, /reaction/);
  assert.ok(p[2].rule.includes("hold-after-move") && p[2].move === "static", JSON.stringify(p[2]));
});

test("planner continuity: no jump cut between near sizes of one face, no new shot on a line too short to read", () => {
  const g = { ...grammar, dialogue: "mcu", emphasis: "cu" };
  const p = d.planShots({
    lines: [
      { id: "1", voice: "a" },
      { id: "2", voice: "a", emote: "heart" },
      { id: "3", voice: "b", durationSec: 0.5 },
      { id: "4", voice: "b", durationSec: 0.5, emote: "shock" },
    ],
    sides: ["left", "right"],
    voiceOf: { left: "a", right: "b" },
    people: [],
    newPlace: false,
    closing: false,
    camera: g,
  });
  // mcu → cu on the same face is ×1.19: held at mcu
  assert.equal(p[1].size, "mcu");
  assert.match(p[1].rule, /no-jump-cut/);
  // a 0.5 s line keeps the shot before it; a shock still cuts
  assert.equal(p[2].on, "left");
  assert.match(p[2].rule, /min-hold/);
  assert.equal(p[3].rule, "shock");
});

test("planner: the lesson's last line pulls out, songs and lines where the world acts stay wide, explicit shots and legacy cameras win", () => {
  const p = plan(
    [
      { id: "1", voice: "a", lyrics: [{ at: 0 }] },
      { id: "2", voice: "a", waitSec: 1.5 },
      { id: "3", voice: "b", shot: "ecu" },
      { id: "4", voice: "a", camera: "punch" },
      { id: "5", voice: "b" },
    ],
    { newPlace: false, closing: true }
  );
  assert.equal(p[0].rule, "song");
  assert.equal(p[1].rule, "wide-action");
  assert.deepEqual([p[2].size, p[2].rule, p[2].on], ["ecu", "explicit", "right"]);
  assert.equal(p[3], null);
  assert.deepEqual([p[4].rule, p[4].move], ["closing", "pull_out"]);
});

test("planner: people scenes find the speaker by emoteWho or by a person keyed like the voice", () => {
  const p = d.planShots({
    lines: [{ id: "1", voice: "tanu" }, { id: "2", voice: "narr", emoteWho: "piyo" }, { id: "3", voice: "narr" }, { id: "4", voice: "piyo", shot: "cu" }],
    sides: [],
    voiceOf: {},
    people: ["tanu", "piyo"],
    newPlace: false,
    closing: false,
    camera: grammar,
  });
  // an explicit shot without `on` frames its speaker found the same way
  assert.deepEqual(p.map((s) => [s.rule, s.on ?? null]), [["dialogue", "tanu"], ["dialogue", "piyo"], ["narrator", null], ["explicit", "piyo"]]);
});

console.log("Direction kit: edit");

const sc = (id, extra = {}) => ({ id, type: "dialogue", backdrop: "bg:a", lines: [], ...extra });

test("edit grammar: same place, new place, time skip (a new stamp or light), outro", () => {
  assert.equal(d.editRule(sc("1"), sc("2")), "samePlace");
  assert.equal(d.editRule(sc("1"), sc("2", { backdrop: "bg:b" })), "newPlace");
  assert.equal(d.editRule(sc("1", { stamp: "朝" }), sc("2", { stamp: "夜" })), "timeSkip");
  assert.equal(d.editRule(sc("1", { stamp: "朝" }), sc("2", { stamp: "朝" })), "samePlace");
  assert.equal(d.editRule(sc("1"), sc("2", { light: "moonlit" })), "timeSkip");
  assert.equal(d.editRule(sc("1"), sc("2", { type: "cinema_outro" })), "outro");
  const story = { scenes: [sc("1"), sc("2", { backdrop: "bg:b" }), sc("3", { backdrop: "bg:b", transition: { type: "wipe", dir: "up", dur: 0.3 } })] };
  assert.equal(d.transitionInto(story, 0, 1, null).type, "dissolve", "no direction: the classic dissolve");
  assert.equal(d.transitionInto(story, 0, 1, data.presets.anime_comedy.edit).type, "wipe");
  assert.equal(d.transitionInto(story, 1, 2, data.presets.storybook.edit).dir, "up", "a scene's own transition wins");
  assert.equal(d.transitionInto(story, 1, 2, data.presets.storybook.edit).dur, 0.3);
  assert.equal(d.parseTransition("nope"), null);
  assert.equal(d.parseTransition({ type: "fade", color: "red", dur: 9 }).color, "#101322", "bad colour / duration fall back");
  assert.equal(d.parseTransition({ type: "fade", dur: 9 }).dur, 0.8);
});

test("every transition starts on the old frame, ends on the new one, and is pixel art on the way (fade / iris black at the middle)", () => {
  const w = 32;
  const h = 20;
  const frame = (v) => new Uint8ClampedArray(w * h * 4).fill(v);
  const uniq = (px) => new Set(Array.from({ length: w * h }, (_, i) => px[i * 4])).size;
  for (const type of d.TRANSITIONS) {
    const spec = d.parseTransition(type);
    const start = frame(200);
    d.composeTransition(start, frame(10), w, h, spec, 0);
    if (type === "cut") assert.ok(start.every((v) => v === 200));
    else assert.ok(start.every((v, i) => (i % 4 === 3 ? true : v === 10)), `${type} starts on the old frame`);
    const end = frame(200);
    d.composeTransition(end, frame(10), w, h, spec, 1);
    assert.ok(end.every((v) => v === 200), `${type} ends on the new frame`);
    const mid = frame(200);
    d.composeTransition(mid, frame(10), w, h, spec, 0.37);
    assert.ok(uniq(mid) <= 3, `${type}: only the two frames' colours and the transition colour`);
  }
  for (const type of ["fade", "iris"]) {
    const mid = frame(200);
    d.composeTransition(mid, frame(10), w, h, d.parseTransition(type), 0.5);
    assert.ok(Array.from({ length: w * h }, (_, i) => mid[i * 4]).every((v) => v === 16), `${type} is all colour at its middle`);
  }
  // a slide moves whole pixels: the old frame's column 0 shows at column -s
  const old = new Uint8ClampedArray(w * h * 4);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) old[(y * w + x) * 4] = x;
  const cur = frame(255);
  d.composeTransition(cur, old, w, h, { type: "slide", dur: 1, dir: "left", ease: "linear" }, 0.25);
  assert.equal(cur[0], 8);
  assert.equal(cur[(w - 1) * 4], 255);
});

console.log("Direction kit: presets");

test("presets: every camera rule a shot, every edit rule a transition, every easing named", () => {
  for (const [name, p] of Object.entries(data.presets)) {
    for (const [k, v] of Object.entries(p.camera)) if (k !== "handheld") assert.ok(d.parseShot(v), `${name}.camera.${k}: ${v}`);
    for (const [k, v] of Object.entries(p.edit)) assert.ok(d.parseTransition(v), `${name}.edit.${k}: ${v}`);
    for (const k of ["enter", "exit", "move"]) assert.ok(p.motion[k] in d.BEZIERS, `${name}.motion.${k}`);
    assert.ok(["shu", "gold", "ai", "white"].includes(p.visual.telopColor));
    assert.ok(p.visual.dimListener > 0.5 && p.visual.dimListener <= 1);
    assert.ok(p.motion.fast < p.motion.base && p.motion.base < p.motion.slow, `${name}: fast < base < slow`);
  }
  for (const [name, m] of Object.entries(data.moves)) if (m.ease) assert.ok(m.ease in d.BEZIERS, name);
  for (const [name, t] of Object.entries(data.transitions)) if (t.ease) assert.ok(t.ease in d.BEZIERS, name);
  for (const s of data.ladder) assert.ok(s in data.shots);
});

test("resolveDirection: none, a name, a preset with the lesson's own changes; CSS tokens for the HTML layer", () => {
  assert.equal(d.resolveDirection({}), null);
  assert.equal(d.resolveDirection({ direction: "anime_comedy" }).edit.newPlace, "wipe");
  const own = d.resolveDirection({ direction: { preset: "quiet_drama", autoShots: false, camera: { dialogue: "cu" } } });
  assert.equal(own.camera.dialogue, "cu");
  assert.equal(own.camera.establish, "ws");
  assert.equal(own.autoShots, false);
  assert.equal(d.resolveDirection({ direction: "nope" }).preset, "storybook");
  const vars = d.directionCssVars(d.resolveDirection({ direction: "music_video" }));
  assert.match(vars["--dir-spring-ease"], /^linear\(/);
  assert.equal(vars["--dir-stagger"], "0.05s");
});

test("planScene on real lessons: a plan only with a direction (explicit shots always), none in the intro", () => {
  const stories = path.join(webRoot, "public/stories");
  for (const id of ["tsuru-ongaeshi", "natsu-matsuri", "konbini-onigiri"]) {
    const story = JSON.parse(fs.readFileSync(path.join(stories, id, "story.json"), "utf8"));
    const withDir = d.resolveDirection({ direction: "storybook" });
    let planned = 0;
    story.scenes.forEach((scene, i) => {
      const none = d.planScene(story, i, null);
      assert.equal(none.size, scene.lines.filter((l) => l.shot !== undefined).length, `${id}/${scene.id}: no direction, no plan`);
      const m = d.planScene(story, i, withDir);
      if (scene.type.includes("intro")) assert.equal(m.size, 0);
      for (const l of scene.lines) {
        const s = m.get(l.id);
        if (l.camera && l.shot === undefined) assert.equal(s, undefined, `${l.id}: its own camera`);
        if (s) {
          planned++;
          assert.ok(d.SHOT_SIZES.includes(s.size) && d.MOVES.includes(s.move), JSON.stringify(s));
        }
      }
    });
    assert.ok(planned > 3, `${id}: ${planned} planned shots`);
  }
});

test("タヌ Studio's Đạo diễn box offers exactly the presets and transitions of directions.json", () => {
  const html = fs.readFileSync(path.join(webRoot, "../labs/mascot-motion/studio.html"), "utf8");
  const options = (id) => {
    const m = new RegExp(`<select id="${id}"[\\s\\S]*?</select>`).exec(html);
    assert.ok(m, id);
    return [...m[0].matchAll(/<option value="([^"]*)"/g)].map((x) => x[1]).filter(Boolean);
  };
  assert.deepEqual(options("lessonDirection"), Object.keys(data.presets));
  assert.deepEqual(options("lessonTransition"), Object.keys(data.transitions));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
