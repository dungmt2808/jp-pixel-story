/**
 * Unit tests for the shared stage engine (runtime timing, pixel-perfect scaling, sprite
 * animation, data-driven cinema rules, engine routing). Same zero-dependency harness as
 * utils.test.mjs: esbuild bundles each TS module in memory, Node's assert checks it.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");

async function loadTsModule(relPath) {
  const res = await build({
    entryPoints: [path.join(webRoot, relPath)],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  });
  const code = res.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const rt = await loadTsModule("src/engine/stageRuntime.ts");
const px = await loadTsModule("src/engine/pixelScale.ts");
const sprite = await loadTsModule("src/engine/spriteAnimator.ts");
const cinema = await loadTsModule("src/engine/cinemaModel.ts");
const engines = await loadTsModule("src/engine/stageEngines.ts");
const mascot = await loadTsModule("src/engine/mascot/stackchan.ts");
const vibe = await loadTsModule("src/engine/cinemaVibe.ts");
const themes = await loadTsModule("src/audio/themes.ts");
const motion = await loadTsModule("src/engine/sceneMotion.ts");
const people = await loadTsModule("src/engine/people.ts");
const cues = await loadTsModule("src/engine/cues.ts");
const shibuya = await loadTsModule("src/engine/proc/shibuya.ts");
const sets = await loadTsModule("src/engine/proc/sets.ts");
const tsukimi = await loadTsModule("src/engine/proc/tsukimi.ts");
const rig = await loadTsModule("src/engine/rigAnimator.ts");
const lip = await loadTsModule("src/engine/lipSync.ts");
const ui = await loadTsModule("src/engine/cinemaUi.ts");
const procMascot = await loadTsModule("src/engine/mascot/index.ts");
const portrait = await loadTsModule("src/engine/portrait.ts");
const lyrics = await loadTsModule("src/engine/lyrics.ts");
const pages = await loadTsModule("src/engine/captionPages.ts");
const studioSets = await loadTsModule("src/engine/proc/studioSets.ts");
const kara = await loadTsModule("src/engine/karaoke.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("Running jp-pixel-story engine unit tests...");

// --- stage runtime -----------------------------------------------------------------------

test("voiceHoldMs uses the real clip length (no more fixed 2 s skip-ahead)", () => {
  assert.equal(rt.voiceHoldMs(13.845), 13845);
  assert.equal(rt.voiceHoldMs(0.4), 1200); // very short clips still readable
  assert.equal(rt.voiceHoldMs(undefined), 2500);
});

test("isRecordMode reads ?record=1 / ?record=true only", () => {
  assert.equal(rt.isRecordMode("?story=a&record=1"), true);
  assert.equal(rt.isRecordMode("?record=true"), true);
  assert.equal(rt.isRecordMode("?record=0"), false);
  assert.equal(rt.isRecordMode("?autoplay=true"), false);
});

test("logStoryEvent stamps both stage-relative timeMs and absolute perfMs", () => {
  const ev = rt.logStoryEvent({ type: "voice", audioUrl: "/a.mp3" }, 1000, 1500.4);
  assert.equal(ev.timeMs, 500);
  assert.equal(ev.perfMs, 1500.4);
});

test("stepTransition swaps scene exactly once at full coverage, then fades in", () => {
  const tr = { active: true, phase: "out", amount: 0, nextIdx: 3 };
  const swaps = [];
  for (let i = 0; i < 60; i++) {
    const s = rt.stepTransition(tr, 1 / 60, 2.8);
    if (s !== null) swaps.push([i, s, tr.amount]);
  }
  assert.equal(swaps.length, 1);
  assert.equal(swaps[0][1], 3);
  assert.equal(swaps[0][2], 1);
  assert.equal(tr.active, false);
  assert.equal(tr.amount, 0);
  assert.equal(rt.stepTransition(tr, 0.1), null);
});

test("backingScale picks a whole-number canvas multiple covering the CSS width", () => {
  assert.equal(rt.backingScale(960, 320, 1), 3);
  assert.equal(rt.backingScale(952, 320, 1), 3);
  assert.equal(rt.backingScale(961, 320, 1), 4);
  assert.equal(rt.backingScale(480, 320, 2), 3);
  assert.equal(rt.backingScale(100, 320, 1), 1);
});

// --- pixel-perfect scaling -----------------------------------------------------------------

test("integerUpscale never returns a fractional factor (96px into 122px box -> 1x)", () => {
  assert.equal(px.integerUpscale({ w: 96, h: 96 }, { w: 122, h: 122 }), 1);
  assert.equal(px.integerUpscale({ w: 48, h: 48 }, { w: 122, h: 122 }), 2);
  assert.equal(px.integerUpscale({ w: 32, h: 64 }, { w: 200, h: 130 }), 2);
});

test("downsampleModeRGBA keeps only original colours and binary alpha", () => {
  // 4x4 source: left half red, right half blue, one transparent pixel, one green speck
  const R = [255, 0, 0, 255];
  const B = [0, 0, 255, 255];
  const T = [0, 0, 0, 0];
  const G = [0, 255, 0, 255];
  const rows = [
    [R, R, B, B],
    [R, G, B, B],
    [R, R, B, T],
    [R, R, B, B],
  ];
  const src = new Uint8ClampedArray(rows.flat(2));
  const out = px.downsampleModeRGBA(src, 4, 4, 2, 2);
  const pixel = (x, y) => Array.from(out.slice((y * 2 + x) * 4, (y * 2 + x) * 4 + 4));
  assert.deepEqual(pixel(0, 0), R); // green speck loses the vote, no blended colour
  assert.deepEqual(pixel(1, 0), B);
  assert.deepEqual(pixel(1, 1), B); // 3/4 opaque -> opaque
  for (let i = 3; i < out.length; i += 4) assert.ok(out[i] === 0 || out[i] === 255);
});

test("downsampleModeRGBA drops cells that are mostly transparent", () => {
  const T = [0, 0, 0, 0];
  const W = [255, 255, 255, 255];
  const src = new Uint8ClampedArray([W, T, T, T].flat());
  const out = px.downsampleModeRGBA(src, 2, 2, 1, 1);
  assert.equal(out[3], 0);
});

test("quantizeZoom snaps camera zoom to whole numbers", () => {
  assert.equal(px.quantizeZoom(1.055), 1);
  assert.equal(px.quantizeZoom(1.26), 1);
  assert.equal(px.quantizeZoom(1.55), 2);
  assert.equal(px.quantizeZoom(0.5), 1);
});

// --- sprite animation ----------------------------------------------------------------------

const meta = sprite.normalizeSpriteMeta({
  spritesheet: "spritesheet.png",
  frameWidth: 48,
  frameHeight: 64,
  frameCount: 4,
  pivot: { x: 24, y: 63 },
  fps: 8,
  clips: { idle: [0, 1], talk: { frames: [2, 3], fps: 10 }, wave: { frames: [0, 2, 3], loop: false } },
});

test("normalizeSpriteMeta fills fps/loop defaults per clip", () => {
  assert.deepEqual(meta.clips.idle, { frames: [0, 1], fps: 8, loop: true });
  assert.equal(meta.clips.talk.fps, 10);
  assert.equal(meta.clips.wave.loop, false);
});

test("normalizeSpriteMeta defaults pivot to bottom-centre and adds an 'all' clip", () => {
  const m = sprite.normalizeSpriteMeta({ frameWidth: 32, frameHeight: 40, frameCount: 3 });
  assert.deepEqual(m.pivot, { x: 16, y: 40 });
  assert.deepEqual(m.clips.all.frames, [0, 1, 2]);
});

test("normalizeSpriteMeta rejects clips that reference missing frames", () => {
  assert.throws(() =>
    sprite.normalizeSpriteMeta({ frameWidth: 8, frameHeight: 8, frameCount: 2, clips: { bad: [0, 5] } })
  );
});

test("frameAt loops at the clip's own fps", () => {
  assert.equal(sprite.frameAt(meta, "talk", 0), 2);
  assert.equal(sprite.frameAt(meta, "talk", 0.1), 3);
  assert.equal(sprite.frameAt(meta, "talk", 0.2), 2);
  assert.equal(sprite.frameAt(meta, "idle", 0.124), 0);
  assert.equal(sprite.frameAt(meta, "idle", 0.125), 1);
});

test("frameAt holds the last frame of one-shot clips and tolerates unknown clip names", () => {
  assert.equal(sprite.frameAt(meta, "wave", 10), 3);
  assert.equal(sprite.frameAt(meta, "nope", 0), 0);
});

test("walk clips with stridePx follow distance, so the feet never slide; facing is parsed", () => {
  const walker = sprite.normalizeSpriteMeta({
    frameWidth: 32, frameHeight: 48, frameCount: 10, facing: "right",
    clips: { walk: { frames: [0, 1, 2, 3, 4, 5, 6, 7], fps: 10, stridePx: 24 }, idle: [8, 9] },
  });
  assert.equal(walker.facing, "right");
  assert.equal(walker.clips.walk.stridePx, 24);
  assert.equal(walker.clips.idle.stridePx, undefined);
  // 8 frames per 24 px = one frame every 3 px, whatever the time
  assert.equal(sprite.frameAtDistance(walker, "walk", 0, 5), 0);
  assert.equal(sprite.frameAtDistance(walker, "walk", 2.9, 0), 0);
  assert.equal(sprite.frameAtDistance(walker, "walk", 3, 0), 1);
  assert.equal(sprite.frameAtDistance(walker, "walk", 24 + 7, 0), 2);
  assert.equal(sprite.frameAtDistance(walker, "walk", -6, 0), 2);
  // no stride -> time-based like frameAt
  assert.equal(sprite.frameAtDistance(walker, "idle", 100, 0.6), sprite.frameAt(walker, "idle", 0.6));
});

test("spritesheetUrl resolves next to meta.json", () => {
  assert.equal(
    sprite.spritesheetUrl("./stories/x/assets/sprites/yui/meta.json", meta),
    "./stories/x/assets/sprites/yui/spritesheet.png"
  );
});

// --- data-driven cinema rules --------------------------------------------------------------

test("cinemaSceneKind maps legacy and new scene types", () => {
  assert.equal(cinema.cinemaSceneKind("cinema_intro"), "intro");
  assert.equal(cinema.cinemaSceneKind("cinema_checklist"), "checklist");
  assert.equal(cinema.cinemaSceneKind("cinema_explore"), "checklist");
  assert.equal(cinema.cinemaSceneKind("cinema_reveal"), "dialogue");
  assert.equal(cinema.cinemaSceneKind("cinema_dialogue"), "dialogue");
  assert.equal(cinema.cinemaSceneKind("cinema_outro"), "outro");
});

test("resolveCast prefers story.cast, else the first two portraits keyed by voice", () => {
  const legacy = cinema.resolveCast({ assets: { backgrounds: {}, portraits: { lisa: "a", haruko: "b" } } });
  assert.deepEqual(legacy.left, { voice: "lisa", portrait: "lisa" });
  assert.deepEqual(legacy.right, { voice: "haruko", portrait: "haruko" });
  const explicit = cinema.resolveCast({ cast: { left: { voice: "minh", sprite: "minh" } }, assets: undefined });
  assert.equal(explicit.left.sprite, "minh");
  assert.equal(explicit.right, undefined);
});

test("visibleActors: none in intro, left only in outro, explicit override wins", () => {
  assert.deepEqual(cinema.visibleActors({ type: "cinema_intro" }), []);
  assert.deepEqual(cinema.visibleActors({ type: "cinema_outro" }), ["left"]);
  assert.deepEqual(cinema.visibleActors({ type: "cinema_dialogue" }), ["left", "right"]);
  assert.deepEqual(cinema.visibleActors({ type: "cinema_outro", actors: ["left", "right"] }), ["left", "right"]);
});

test("actorFocus dims only the listener during a cast line; narrator keeps both lit", () => {
  const cast = { left: { voice: "minh" }, right: { voice: "yui" } };
  assert.deepEqual(cinema.actorFocus("left", cast, "minh"), { talking: true, active: true, listening: false });
  assert.deepEqual(cinema.actorFocus("right", cast, "minh"), { talking: false, active: false, listening: true });
  assert.deepEqual(cinema.actorFocus("right", cast, "narrator"), { talking: false, active: true, listening: false });
  assert.deepEqual(cinema.actorFocus("left", cast, null), { talking: false, active: true, listening: false });
  // an off-stage speaker (e.g. a voice-over from the left while only the right actor is shown) dims nobody
  assert.deepEqual(cinema.actorFocus("right", cast, "minh", ["right"]), { talking: false, active: true, listening: false });
});

test("sceneBackdropRef: checklist override > backdrop > legacy locationBadge", () => {
  assert.equal(cinema.sceneBackdropRef({ backdrop: "bg:park", locationBadge: "bg:x" }, null), "bg:park");
  assert.equal(cinema.sceneBackdropRef({ locationBadge: "bg:ofuro" }, null), "bg:ofuro");
  assert.equal(cinema.sceneBackdropRef({ backdrop: "bg:park" }, "proc:washoku_table"), "proc:washoku_table");
});

// --- head/body rig ---------------------------------------------------------------------------

const rigData = rig.normalizeRig({
  frameWidth: 96,
  frameHeight: 96,
  neckRow: 57,
  neckExtension: 3,
  pivot: { x: 47, y: 95 },
  body: { image: "body.png" },
  head: { sheet: "head.png", frameHeight: 57, frameCount: 4 },
  fps: 6,
  clips: { idle: { frames: [0, 0, 0, 2], fps: 4 }, talk: { frames: [1, 0], fps: 7 } },
});

test("normalizeRig exposes head frames as a sprite meta and validates the neck", () => {
  assert.equal(rigData.head.frameHeight, 57);
  assert.equal(rigData.head.frameCount, 4);
  assert.deepEqual(rigData.head.clips.talk.frames, [1, 0]);
  assert.throws(() => rig.normalizeRig({ frameWidth: 96, frameHeight: 96, neckRow: 120 }));
});

test("a rig keeps its mouth frames: the lip sync opens the frame rig.json names", () => {
  assert.equal(rigData.head.mouths, undefined); // none named: the default order (open 1, small 3, closed 0)
  assert.equal(lip.mouthFrame(rigData.head, "a"), 1);
  const other = rig.normalizeRig({
    frameWidth: 96, frameHeight: 96, neckRow: 57,
    head: { sheet: "head.png", frameHeight: 57, frameCount: 4 },
    mouths: { open: 3, small: 1, closed: 0 },
  });
  assert.deepEqual(other.head.mouths, { open: 3, small: 1, closed: 0 });
  assert.equal(lip.mouthFrame(other.head, "a"), 3);
  assert.equal(lip.mouthFrame(other.head, "u"), 1);
});

test("rigPose only ever moves parts by whole pixels, within the hidden neck extension", () => {
  for (let i = 0; i < 400; i++) {
    const t = i * 0.037;
    for (const st of [{ talking: true, listening: false }, { talking: false, listening: true }, { talking: false, listening: false }]) {
      const p = rig.rigPose(st, t);
      for (const v of [p.bodyDy, p.headDx, p.headDy]) assert.ok(Number.isInteger(v));
      assert.ok(p.bodyDy >= -1 && p.bodyDy <= 0);
      assert.ok(p.headDy >= -1 && p.headDy <= 1 && -p.headDy <= rigData.neckExtension);
    }
  }
});

test("rigPose: breathing for everyone, bobbing only when talking, nodding only when listening", () => {
  const ts = Array.from({ length: 300 }, (_, i) => i * 0.01);
  const dys = (st) => new Set(ts.map((t) => rig.rigPose(st, t).headDy));
  assert.deepEqual([...dys({ talking: true, listening: false })].sort(), [-1, 0]);
  assert.deepEqual([...dys({ talking: false, listening: true })].sort(), [0, 1]);
  assert.deepEqual([...dys({ talking: false, listening: false })], [0]);
  assert.ok(new Set(Array.from({ length: 400 }, (_, i) => rig.rigPose({ talking: false, listening: false }, i * 0.01).bodyDy)).size === 2);
  // two actors breathe out of sync thanks to the phase offset
  const same = ts.filter((t) => rig.rigPose({ talking: false, listening: false }, t).bodyDy === rig.rigPose({ talking: false, listening: false }, t, 1.3).bodyDy);
  assert.ok(same.length < ts.length);
});

test("rigHeadFrame plays the talk clip while talking and the idle (blink) clip otherwise", () => {
  assert.equal(rig.rigHeadFrame(rigData, true, 0), 1);
  assert.equal(rig.rigHeadFrame(rigData, true, 0.15), 0);
  assert.equal(rig.rigHeadFrame(rigData, false, 0.8), 2);
  assert.equal(rig.rigHeadFrame(rigData, false, 0.1), 0);
});

// --- cinematic player v2 -------------------------------------------------------------------

test("toPct maps virtual 320x200 coordinates onto the stage", () => {
  assert.deepEqual(ui.toPct(160, 100), { left: "50%", top: "50%" });
  assert.deepEqual(ui.toPct(0, 200), { left: "0%", top: "100%" });
});

test("pixelLine is a gap-free 1px line including both ends", () => {
  const pts = ui.pixelLine([2, 3], [9, 6]);
  assert.deepEqual(pts[0], [2, 3]);
  assert.deepEqual(pts.at(-1), [9, 6]);
  for (let i = 1; i < pts.length; i++) {
    assert.ok(Math.abs(pts[i][0] - pts[i - 1][0]) <= 1 && Math.abs(pts[i][1] - pts[i - 1][1]) <= 1);
  }
  assert.equal(new Set(pts.map((p) => p[0])).size, 8); // one pixel per column on a shallow line
});

test("arcDots draws an integer arc above the straight path, excluding the ends", () => {
  const dots = ui.arcDots([10, 100], [90, 100], 7, 20);
  assert.equal(dots.length, 7);
  assert.ok(dots.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y) && y < 100 && x > 10 && x < 90));
  assert.equal(Math.min(...dots.map((d) => d[1])), 80); // apex lifted by `lift`
});

test("hintText uppercases Vietnamese and appends progress", () => {
  assert.equal(ui.hintText("kéo hộp cơm lên tấm bạt", 0, 1), "KÉO HỘP CƠM LÊN TẤM BẠT");
  assert.equal(ui.hintText("tìm cánh hoa", 1, 3), "TÌM CÁNH HOA · 1/3");
});

test("drag: pick the item under the pointer, snap onto the target or return home", () => {
  let items = ui.initDrag([{ id: "a", from: [40, 150], to: [160, 130] }, { id: "b", from: [80, 150], to: [200, 130] }]);
  assert.equal(ui.pickDragItem(items, [42, 148]), 0);
  assert.equal(ui.pickDragItem(items, [300, 10]), -1);
  let r = ui.dropDragItem(items, 0, [100, 100]);
  assert.equal(r.placed, false);
  assert.deepEqual(r.items[0].pos, [40, 150]);
  r = ui.dropDragItem(items, 0, [165, 134]);
  assert.equal(r.placed, true);
  assert.deepEqual(r.items[0].pos, [160, 130]);
  items = r.items;
  assert.equal(ui.pickDragItem(items, [160, 130]), -1); // placed items can't be picked again
});

test("a placed word card keeps its word after the game; a picture, the card in the hand, a zoomed camera none", () => {
  const word = { label: "まど" };
  assert.equal(ui.dragTagShown("interact", false, word, false, false), true);
  assert.equal(ui.dragTagShown("interact", false, word, true, false), false); // in the hand: the card shows it
  // after the game the canvas still draws the placed word cards: their words stay (they went blank)
  for (const phase of ["doneLine", "ready"]) {
    assert.equal(ui.dragTagShown(phase, true, word, false, false), true);
    assert.equal(ui.dragTagShown(phase, false, word, false, false), false);
    assert.equal(ui.dragTagShown(phase, true, word, false, true), false); // zoomed: the tag would leave its card
    assert.equal(ui.dragTagShown(phase, true, { ...word, item: "pot" }, false, false), false);
  }
  assert.equal(ui.dragTagShown("lines", false, word, false, false), false);
  assert.equal(ui.dragTagShown("interact", false, {}, false, false), false);
});

test("tap spots are found once, hold gauge fills while held and drains slowly", () => {
  const spots = [{ id: "p1", x: 50, y: 50 }, { id: "p2", x: 100, y: 60, r: 6 }];
  assert.equal(ui.hitTapSpot(spots, [], [55, 52]), "p1");
  assert.equal(ui.hitTapSpot(spots, ["p1"], [55, 52]), null);
  assert.equal(ui.hitTapSpot(spots, [], [109, 60]), null);
  // spots side by side (dango 7 px apart on a plate, r 4): the NEAREST unfound one answers, each at least TAP_MIN_R
  // away — the first in the list took every press between them, and a 4 px target was 5 px on a phone
  const dango = [{ id: "a", x: 121, y: 184, r: 4 }, { id: "b", x: 128, y: 184, r: 4 }, { id: "c", x: 135, y: 184, r: 4 }];
  assert.equal(ui.hitTapSpot(dango, [], [126, 184]), "b");
  assert.equal(ui.hitTapSpot(dango, [], [133, 189]), "c");
  assert.equal(ui.hitTapSpot(dango, ["b"], [126, 184]), "a");
  assert.equal(ui.hitTapSpot(dango, [], [121, 184 - ui.TAP_MIN_R]), "a");
  // their word tags: one that a later found spot's tag covers is hidden (ひとつ → ふたつ → みっつ in one place)
  assert.deepEqual(ui.shownTapTags(dango, ["a"]), ["a"]);
  assert.deepEqual(ui.shownTapTags(dango, ["a", "b"]), ["b"]);
  assert.deepEqual(ui.shownTapTags(dango, ["c", "a", "b"]), ["b"]);
  assert.deepEqual(ui.shownTapTags(spots, ["p2", "p1"]), ["p2", "p1"]); // apart: both stay
  // a pick-one tap game (the Studio's mode "one") ends on its first spot; the player used to wait for every spot
  assert.equal(ui.interactionTotal({ type: "tap", spots }), 2);
  assert.equal(ui.interactionTotal({ type: "tap", mode: "one", spots }), 1);
  assert.equal(ui.interactionTotal({ type: "drag", items: [{}, {}, {}] }), 3);
  assert.equal(ui.interactionTotal({ type: "pump", pump: { count: 4 } }), 4);
  assert.equal(ui.interactionTotal({ type: "hold" }), 1);
  let p = 0;
  for (let i = 0; i < 30; i++) p = ui.stepHold(p, true, 0.1, 2);
  assert.equal(p, 1);
  const after = ui.stepHold(0.5, false, 0.1, 2);
  assert.ok(after < 0.5 && after > 0.45);
  assert.equal(ui.stepHold(0, false, 1, 2), 0);
});

test("ditherDissolve keeps more of the old frame as amount grows, none at 0, all at 1", () => {
  const w = 8, h = 8;
  const mk = (v) => new Uint8ClampedArray(w * h * 4).fill(v);
  const count = (a) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] === 200) n++; return n; };
  const results = [0, 0.25, 0.5, 1].map((amt) => { const cur = mk(10); ui.ditherDissolve(cur, mk(200), w, h, amt, 1); return count(cur); });
  assert.deepEqual(results, [0, 16, 32, 64]);
});

// --- engine routing ------------------------------------------------------------------------

test("resolveStageEngine routes cinema engines cleanly and rejects legacy engines", () => {
  assert.equal(engines.resolveStageEngine({ engine: "cinema", scenes: [] }), "cinema");
  assert.equal(engines.resolveStageEngine({ scenes: [{ type: "cinema_intro" }] }), "cinema");
  assert.equal(engines.resolveStageEngine({ engine: "tsuru", scenes: [] }), "legacy");
  assert.equal(engines.resolveStageEngine({ engine: "procedural", scenes: [] }), "legacy");
  assert.equal(engines.resolveStageEngine({ scenes: [{ type: "depato_intro" }] }), "legacy");
  assert.equal(engines.isSupportedStageEngine({ engine: "cinema", scenes: [] }), true);
  assert.equal(engines.isSupportedStageEngine({ engine: "tsuru", scenes: [] }), false);
});


test("camera: identity by default, push eases in toward the speaker, crops stay inside the frame", () => {
  assert.deepEqual(vibe.cameraAt(undefined, 1, [60, 80]), vibe.IDENTITY_VIEW);
  const start = vibe.cameraAt("push", 0, [60, 80]);
  const end = vibe.cameraAt("push", 5, [60, 80]);
  assert.equal(start.zoom, 1);
  assert.ok(end.zoom > 1.15 && end.zoom <= 1.2);
  assert.ok(end.cx < 160, "moves toward the left speaker");
  for (const view of [end, vibe.cameraAt("close", 0, [2, 2]), vibe.cameraAt("punch", 0.05, [318, 198])]) {
    const r = vibe.cameraSourceRect(view);
    assert.ok(r.sx >= 0 && r.sy >= 0 && r.sx + r.sw <= 320.0001 && r.sy + r.sh <= 200.0001, JSON.stringify(r));
  }
  // shake settles back to the centre with whole-pixel offsets
  const shaking = vibe.cameraAt("shake", 0.1, [0, 0]);
  assert.ok(Number.isInteger(shaking.cx - 160) && Number.isInteger(shaking.cy - 100));
  assert.deepEqual([vibe.cameraAt("shake", 2, [0, 0]).cx, vibe.cameraAt("shake", 2, [0, 0]).cy], [160, 100]);
});

test("drawEmote never throws, even when the frame timestamp is older than the line start", () => {
  // regression: rAF `now` can precede the line start -> negative age -> frames[-1] -> TypeError,
  // which killed the render loop and froze the backgrounds on the live site
  const calls = [];
  const ctx = {
    fillStyle: "",
    save() {}, restore() {}, translate() {}, scale() {},
    fillRect(x, y, w, h) { calls.push([x, y, w, h]); },
  };
  for (const name of vibe.EMOTE_NAMES) {
    for (const age of [-0.25, -0.004, 0, 0.1, 0.5, 3.3, 60]) {
      assert.doesNotThrow(() => vibe.drawEmote(ctx, name, 100, 80, age, 2), `${name} @ ${age}`);
    }
  }
  assert.ok(calls.length > 0);
});

test("lineSfx: explicit sfx wins, 'none' silences, emotes bring a default sound", () => {
  assert.equal(vibe.lineSfx({ emote: "shock" }), "shock");
  assert.equal(vibe.lineSfx({ emote: "shock", sfx: "ding" }), "ding");
  assert.equal(vibe.lineSfx({ emote: "shock", sfx: "none" }), null);
  assert.equal(vibe.lineSfx({ emote: "dots" }), null);
  assert.equal(vibe.lineSfx(null), null);
  // every default sound exists in the shared SFX set
  for (const e of vibe.EMOTE_NAMES) {
    const name = vibe.lineSfx({ emote: e });
    if (name) assert.ok(themes.sfxUrl(name), `${e} -> ${name}`);
  }
});

test("BGM moods resolve to real themes; unknown names fall back to the koto loop", () => {
  assert.equal(themes.resolveBgmTheme("happy"), "ukulele");
  assert.equal(themes.resolveBgmTheme("calm"), "koto");
  assert.equal(themes.resolveBgmTheme("tender"), "musicbox");
  assert.equal(themes.resolveBgmTheme("night"), "musicbox_night");
  assert.equal(themes.resolveBgmTheme("sad"), "musicbox_sad");
  assert.equal(themes.resolveBgmTheme("rain"), "rain_eaves");
  assert.equal(themes.resolveBgmTheme("snow"), "winter");
  assert.equal(themes.resolveBgmTheme("chiptune"), "default");
  assert.equal(themes.resolveBgmTheme("depato_rain"), "depato_rain");
  assert.equal(themes.resolveBgmTheme("none"), "none");
  assert.equal(themes.resolveBgmTheme("polka"), "koto");
  assert.equal(themes.resolveBgmTheme(undefined), "koto");
  for (const th of Object.values(themes.BGM_THEMES)) assert.equal(th.melody.length, th.bass.length);
  // every recorded loop ships with the site and holds two periods (the player loops the middle one)
  for (const [name, spec] of Object.entries(themes.BGM_FILES)) {
    const file = path.join(webRoot, "public", spec.file);
    assert.ok(fs.existsSync(file), `${name}: ${spec.file} missing`);
    // 64 kbps mono MP3: two periods are at least ~7.5 kB per second of loop
    assert.ok(fs.statSync(file).size > spec.loopSec * 2 * 7500, `${name}: file too short for two loop periods`);
    assert.ok(spec.gain > 0 && spec.gain <= 2, `${name}: gain`);
    assert.ok(themes.isFileTheme(name));
  }
  assert.ok(!themes.isFileTheme("default"));
});


test("route C motion: paths, movers with delay/ease/loop, visibility, rumble beat, rounded windows", () => {
  assert.equal(motion.wrap(-1, 10), 9);
  assert.deepEqual(motion.pathPoint([[0, 0], [10, 0], [10, 10]], 0.75), [10, 5]);
  assert.deepEqual(motion.pathPoint([[0, 0], [10, 0]], 2), [10, 0]);
  const taxi = { path: [[196, 95], [140, 95]], durationSec: 14, delaySec: 2 };
  assert.deepEqual(motion.moverAt(taxi, 0), [196, 95], "waits at the start before its delay");
  assert.deepEqual(motion.moverAt(taxi, 9), [168, 95]);
  assert.deepEqual(motion.moverAt(taxi, 99), [140, 95], "stays at the end");
  const takeoff = { path: [[0, 0], [100, 0]], durationSec: 10, ease: "in" };
  assert.ok(motion.moverAt(takeoff, 5)[0] < 50, "accelerates");
  assert.deepEqual(motion.moverAt({ path: [[0, 0], [100, 0]], durationSec: 10, loop: true }, 12), [20, 0]);
  const plane = { durationSec: 10, delaySec: 5, show: "moving" };
  assert.equal(motion.moverVisible(plane, 4), false);
  assert.equal(motion.moverVisible(plane, 9), true);
  assert.equal(motion.moverVisible(plane, 16), false);
  assert.equal(motion.moverVisible({ durationSec: 10 }, 99), true);
  assert.equal(motion.rumbleOffset(0.02), 1);
  assert.equal(motion.rumbleOffset(0.1), 0);
  assert.equal(motion.rumbleOffset(0.9 + 0.18), 1);
  // rounded window: corners keep the frame, the middle shows the scenery
  assert.equal(motion.inRoundedRect(16, 56, [16, 56, 60, 56], 3), false);
  assert.equal(motion.inRoundedRect(19, 56, [16, 56, 60, 56], 3), true);
  assert.equal(motion.inRoundedRect(40, 80, [16, 56, 60, 56], 3), true);
  assert.equal(motion.inRoundedRect(76, 80, [16, 56, 60, 56], 3), false);
  assert.deepEqual([...motion.MOTION_TYPES].sort(), ["glow", "mover", "rumble", "scroll", "shimmer", "steam", "sweep"]);
});


test("route B people: walk at a speed, face the way they go, then sit / exit; fades and hops", () => {
  const def = { kind: "dog", x: 100, y: 150, face: "left", pose: "sit" };
  const moves = [{ move: { who: "h", walkTo: 160, speed: 20, then: "sit" }, time: 2 }];
  assert.deepEqual(people.personAt(def, moves, 1), { x: 100, y: 150, face: "left", pose: "sit", visible: true, alpha: 1, lift: 0, poseSince: 0, history: [["sit", 0]] });
  const mid = people.personAt(def, moves, 3.5);
  assert.equal(mid.x, 130);
  assert.equal(mid.pose, "walk");
  assert.equal(mid.face, "right");
  assert.equal(people.personAt(def, moves, 9).pose, "sit");
  assert.equal(people.personAt(def, [{ move: { who: "h", walkTo: 200, speed: 50 }, time: 0 }], 1).pose, "run");
  const exit = [{ move: { who: "s", walkTo: 268, speed: 26, then: "exit" }, time: 0 }];
  assert.equal(people.personAt({ kind: "sensei", x: 200 }, exit, 1).visible, true);
  assert.equal(people.personAt({ kind: "sensei", x: 200 }, exit, 9).visible, false);
  const gone = people.personAt(def, [{ move: { who: "h", fadeOut: 2 }, time: 1 }], 2);
  assert.equal(gone.alpha, 0.5);
  assert.equal(people.personAt(def, [{ move: { who: "h", fadeOut: 2 }, time: 1 }], 5).visible, false);
  assert.ok(people.personAt(def, [{ move: { who: "h", hop: 1 }, time: 0 }], 0.15).lift < 0);
  assert.equal(people.personAt({ ...def, hidden: true }, [], 0).visible, false);
  // 2D walk (walkToY), shiver, and polite bow
  const diag = people.personAt(def, [{ move: { who: "h", walkTo: 130, walkToY: 190, speed: 50 }, time: 0 }], 0.5);
  assert.equal(diag.x, 115);
  assert.equal(diag.y, 170);
  assert.equal(diag.pose, "run");
  assert.notEqual(people.personAt(def, [{ move: { who: "h", shiver: 1 }, time: 0 }], 0.05).x, 100);
  assert.equal(people.personAt(def, [{ move: { who: "h", bow: 1 }, time: 0 }], 0.5).lift, 2);
});

test("mascot people: a cued `do` plays from its cue, the pose before blends out, the shared studio pack is loaded", () => {
  // walk 20 px/s from t=2 to x=160 (3 s), sit at 5; a one-shot bow cued at 7
  const def = { kind: "mascot:tanu", x: 100, y: 150, pose: "stand" };
  const moves = [
    { move: { who: "tanu", walkTo: 160, speed: 20, then: "sit" }, time: 2 },
    { move: { who: "tanu", do: "bow" }, time: 7 },
  ];
  const walking = people.personAt(def, moves, 3);
  assert.equal(walking.pose, "walk");
  assert.equal(walking.poseSince, 2);
  assert.equal(walking.prevPose, "stand");
  const sitting = people.personAt(def, moves, 6);
  assert.equal(sitting.pose, "sit");
  assert.equal(sitting.poseSince, 5, "the sit starts on arrival");
  assert.equal(sitting.prevPose, "walk");
  const bowing = people.personAt(def, moves, 7.2);
  assert.equal(bowing.pose, "bow");
  assert.equal(bowing.poseSince, 7);
  assert.equal(bowing.prevSince, 5);
  // the shared pack of タヌ Studio is in the default registry: its motions are mascot actions everywhere
  for (const name of ["count_up", "sob", "write_letter", "hug_duet.A"]) {
    assert.ok(procMascot.defaultMotionRegistry.actions[name], `${name} from labs/mascot-motion/motions.json`);
  }
  procMascot.installMascotPacks(procMascot.defaultMotionRegistry, procMascot.defaultMascotCast, {
    mascotMotions: { story_wave: { dur: 1, keys: [{ t: 0, armR: 0 }, { t: 1, armR: 2 }] } },
  });
  assert.ok(procMascot.defaultMotionRegistry.actions.story_wave && procMascot.defaultMotionRegistry.actions.count_up);
  procMascot.installMascotPacks(procMascot.defaultMotionRegistry, procMascot.defaultMascotCast);
  assert.ok(!procMascot.defaultMotionRegistry.actions.story_wave, "leaving a story drops its own motions");
  assert.ok(procMascot.defaultMotionRegistry.actions.count_up, "...but keeps the shared pack");
});

test("drag pools: any dango fills the next free slot of the sanbō, the pile gives the one under the finger", () => {
  const items = [
    { id: "a", from: [120, 184], to: [163, 168], pool: "dango" },
    { id: "b", from: [128, 184], to: [172, 168], pool: "dango" },
    { id: "c", from: [136, 184], to: [181, 168], pool: "dango" },
  ];
  let st = ui.initDrag(items);
  // a press on the pile takes the nearest dango, not the last one listed within 18 px
  assert.equal(ui.pickDragItem(st, [121, 184]), 0);
  assert.equal(ui.pickDragItem(st, [135, 184]), 2);
  // dropping c anywhere on the stand fills slot 1 (a's target); the loose ones now point at slots 2, 3
  let r = ui.dropDragItem(st, 2, [180, 167]);
  assert.ok(r.placed);
  assert.deepEqual(r.items[2].pos, [163, 168]);
  assert.deepEqual(r.items[0].target, [172, 168]);
  assert.deepEqual(r.items[1].target, [181, 168]);
  // far from the stand: back home
  r = ui.dropDragItem(r.items, 0, [40, 40]);
  assert.ok(!r.placed);
  assert.deepEqual(r.items[0].pos, [120, 184]);
  r = ui.dropDragItem(r.items, 0, [172, 168]);
  st = ui.dropDragItem(r.items, 1, [163, 168]).items; // dropped on a taken slot of the stand: b goes to the free one
  assert.deepEqual(st.map((it) => it.placed), [true, true, true]);
  assert.deepEqual(st.map((it) => it.pos[0]).sort(), [163, 172, 181]);
  // items without a pool keep their own target
  const solo = ui.initDrag([{ id: "x", from: [10, 10], to: [100, 100] }]);
  assert.ok(!ui.dropDragItem(solo, 0, [60, 60]).placed);
  assert.ok(ui.dropDragItem(solo, 0, [101, 99]).placed);
});

test("every backdrop of タヌ Studio's Scene tab is a set a lesson can play (plain, snow, house, stage, pond, closeup)", () => {
  const st = (values, t = 1) => ({ values, since: {}, prev: {}, t });
  const rec = (calls) => new Proxy({}, {
    get: (_, k) => (k === "createRadialGradient" || k === "createLinearGradient" ? () => ({ addColorStop() {} }) : typeof k === "string" ? (...a) => calls.push(k) : undefined),
    set: () => true,
  });
  for (const [name, values] of [["plain", {}], ["snow", { night: 0.5, cam: 300 }], ["house", { fusuma: 1 }], ["stage", { curtain: 0.5 }], ["pond", {}], ["closeup", { tod: 1 }]]) {
    const a = [], b = [];
    sets.PROC_SETS[name](rec(a), st(values, 2.5));
    sets.PROC_SETS[name](rec(b), st(values, 2.5));
    assert.ok(a.filter((c) => c === "fillRect").length >= 3, `${name} draws`);
    assert.deepEqual(a, b, `${name} is a pure function of time and values`);
  }
  // what the Studio draws over its cast (snowfall, hearth light, curtains) comes after every person
  for (const name of ["snow", "house", "stage"]) {
    const props = sets.PROC_SET_LAYERS[name].props(st({}));
    assert.ok(props.length === 1 && props[0].y > 1000, name);
    const calls = [];
    props[0].draw(rec(calls));
    assert.ok(calls.length > 0, `${name} front layer draws`);
  }
  // the validator knows them
  const validator = fs.readFileSync(path.resolve(webRoot, "../mcp-server/content_validator.py"), "utf8");
  for (const name of Object.keys(sets.PROC_SETS)) assert.ok(validator.includes(`"${name}"`), `content_validator PROC_SETS lists ${name}`);
});

test("タヌ Studio's worlds as sets: village / engawa / moon_close draw, clouds clear the moon, time of day eases", () => {
  assert.ok(sets.PROC_SETS.village && sets.PROC_SETS.engawa && sets.PROC_SETS.moon_close);
  assert.ok(sets.PROC_SET_LAYERS.engawa.props && sets.PROC_SET_LAYERS.engawa.castLight);
  const st = (values, since = {}, t = 0) => ({ values, since, prev: {}, t });
  // tod eases from `tod` toward `todTo` at `todSpeed` per second, from when todTo was set
  assert.equal(tsukimi.todAt(st({ tod: 1, todTo: 1.8, todSpeed: 0.1 }, {}, 3)), 1.3);
  assert.equal(tsukimi.todAt(st({ tod: 1, todTo: 1.8, todSpeed: 0.1 }, {}, 30)), 1.8);
  // a blown cloud flies off and the moon clears a third per cloud; `clear` = all gone
  const sky0 = tsukimi.engawaSky(st({}, {}, 5));
  assert.equal(sky0.moonClear, 0);
  const sky1 = tsukimi.engawaSky(st({ cloud1: true }, { cloud1: 1 }, 5));
  assert.ok(sky1.moonClear > 0.33 && sky1.moonClear < 0.34 && sky1.clouds[0].a === 0 && sky1.clouds[1].a === 1);
  assert.equal(tsukimi.engawaSky(st({ clear: true })).moonClear, 1);
  // the lab's drawing runs on a 2D context (here a recorder)
  const calls = [];
  const ctx = new Proxy({}, {
    get: (_, k) => (k === "createRadialGradient" || k === "createLinearGradient" ? () => ({ addColorStop() {} }) : typeof k === "string" ? (...a) => calls.push(k) : undefined),
    set: () => true,
  });
  for (const [name, values] of [["village", { tod: 1.5, fullMoon: true }], ["engawa", { plate: 2, tray: 4 }], ["moon_close", { rabbit: 1 }]]) {
    calls.length = 0;
    sets.PROC_SETS[name](ctx, st(values, {}, 2));
    assert.ok(calls.filter((c) => c === "fillRect").length > 100, `${name} draws`);
  }
  const props = sets.PROC_SET_LAYERS.engawa.props(st({ plate: 2, tray: 6 }, {}, 1));
  assert.deepEqual(props.map((pr) => pr.y), [184, 188, 187]);
  for (const pr of props) assert.equal(pr.box.length, 4);
  // fireflies come and go but the same time always draws the same
  const a = [], b = [];
  const rec = (arr) => new Proxy({}, { get: (_, k) => (k === "createRadialGradient" ? () => ({ addColorStop() {} }) : (...x) => arr.push([k, ...x])), set: () => true });
  tsukimi.drawGardenFireflies(rec(a), 12.3, 132);
  tsukimi.drawGardenFireflies(rec(b), 12.3, 132);
  assert.ok(a.length > 0);
  assert.deepEqual(a, b);
});

test("mascot people talk with the line's mora timeline and listeners glance at the speaker", () => {
  const def = { kind: "mascot:tanu", x: 100, y: 180, scale: 1.7 };
  const st = people.personAt(def, [], 1);
  const mock = { fillStyle: "", globalAlpha: 1, save() {}, restore() {}, fillRect() {}, drawImage() {}, beginPath() {}, ellipse() {}, fill() {},
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
  // never throws, with or without a timeline; a listener looks toward x
  people.drawPerson(mock, def, st, 1, {}, undefined, { talk: { mouth: "0.00:n 0.10:a 0.30:o", age: 0.2, dur: 0.6 } });
  people.drawPerson(mock, def, st, 1, {}, undefined, { talk: { age: 0.2, dur: 0.6 } });
  people.drawPerson(mock, def, st, 1, {}, undefined, { lookAtX: 260 });
});

test("what a motion does around a mascot: a cast throws the bobber at its `release` key, a hug_duet pairs two and sends hearts", async () => {
  const mp = await loadTsModule("src/engine/proc/mascotProps.ts");
  // events come from the pose history: cast cued at 2 releases at 2 + 0.6; a cast cut short never releases
  const cast = people.personAt({ kind: "mascot:piyo", x: 100, y: 151 }, [{ move: { who: "piyo", do: "cast" }, time: 2 }], 2.5);
  assert.deepEqual(cast.history, [["stand", 0], ["cast", 2]]);
  assert.deepEqual(mp.motionEventsUntil(cast.history, 2.5), []);
  assert.deepEqual(mp.motionEventsUntil(cast.history, 2.7).map((e) => [e.name, +e.at.toFixed(3)]), [["release", 2.6]]);
  assert.deepEqual(mp.motionEventsUntil([["idle", 0], ["cast", 2], ["idle", 2.3]], 9), []);
  assert.deepEqual(mp.motionEventsUntil([["hug_duet.A", 1]], 9).map((e) => e.name), ["hug"]);
  // their sounds (the lab episodes'): once per event, in the frame window it happened in, at its exact time
  const snd = (h, a, b) => mp.eventSoundsBetween("piyo", h, a, b).map((e) => [e.sfx, +e.at.toFixed(3), e.event]);
  assert.deepEqual(snd(cast.history, 2.55, 2.62), [["whoosh", 2.6, "release"]]);
  assert.deepEqual(snd(cast.history, 2.6, 2.7), [], "a later frame: already heard");
  assert.deepEqual(snd([["hug_duet.A", 1]], 4.4, 4.6), [["ding", 4.5, "hug"]]);
  assert.deepEqual(snd([["hug_duet.B", 1]], 0, 20), [], "the B role sends no hug of its own");
  assert.deepEqual(snd([["sneak_eat", 0]], 0, 2).map((x) => x[0]), ["pop", "chomp", "chomp"], "a grab, two bites");
  assert.deepEqual(snd([["weave_hat", 0]], 0, 9), [], "strands are quiet");
  const k1 = mp.eventSoundsBetween("piyo", cast.history, 2.5, 2.7)[0].key, k2 = mp.eventSoundsBetween("piyo", cast.history, 2.4, 3)[0].key;
  assert.equal(k1, k2, "the same event has the same key from any window");
  // a duet's two roles start `sep` apart around the middle of where the lesson put them, facing each other
  assert.deepEqual(mp.duetRole("hug_duet.B"), { name: "hug_duet", role: "B" });
  assert.equal(mp.duetRole("cast"), null);
  assert.equal(mp.duetRole("nope.A"), null);
  const b = mp.duetBases("hug_duet", 100, 220, 2.1, 2.1);
  assert.equal(b.dir, 1);
  assert.ok(Math.abs(b.baseB - b.baseA - 37.4 * 2.1) < 1e-9 && Math.abs((b.baseA + b.baseB) / 2 - 160) < 1e-9);
  assert.equal(mp.duetBases("hug_duet", 220, 100, 2.1, 2.1).dir, -1);
  // drawn from time alone: record the props' pixels by colour
  const rec = () => {
    const px = [];
    const c = { fillStyle: "", globalAlpha: 1, save() {}, restore() {}, drawImage() {}, beginPath() {}, ellipse() {}, fill() {},
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData() {},
      fillRect(x, y, w, h) { px.push([this.fillStyle, x, y, w, h]); } };
    return { c, px, of: (col) => px.filter((q) => q[0] === col) };
  };
  const piyo = { kind: "mascot:piyo", x: 100, y: 151, scale: 1.35, face: "right" };
  const moves = [{ move: { who: "piyo", do: "cast" }, time: 1 }];
  const bobber = (t) => {
    const r = rec();
    people.drawPerson(r.c, piyo, people.personAt(piyo, moves, t), t, {});
    const red = r.of("#ff4f5e"); // the bobber's cap
    return red.length ? [red[0][1], red[0][2]] : null;
  };
  const hang = bobber(1.3), fly = bobber(1.75), float = bobber(4);
  assert.ok(hang && fly && float, "a rod in the hand has its bobber the whole time");
  assert.ok(fly[0] > hang[0] + 10, `thrown forward at the release (${hang} → ${fly})`);
  assert.ok(float[0] > fly[0] && Math.abs(float[1] + 3 - (151 + 19)) <= 1, `floats on the water line (${float})`);
  assert.deepEqual(bobber(4), float, "same time, same picture");
  assert.equal(bobber(0.5), null, "no rod before the cast");
  // hug_duet: hearts over the pair from the A track's `hug` key (3.5 s), gone 1.85 s later
  const duet = (t) => {
    const r = rec();
    const A = { def: { kind: "mascot:tanu", x: 100, y: 182, scale: 2.1, pose: "hug_duet.A" } };
    const B = { def: { kind: "mascot:piyo", x: 220, y: 182, scale: 2.1, face: "left", pose: "hug_duet.B" } };
    for (const s of [A, B]) s.s = people.personAt(s.def, [], t);
    people.drawMascotDuet(r.c, "hug_duet", A, B, t);
    return r.of("#ff5f86");
  };
  assert.equal(duet(3).length, 0);
  const hearts = duet(3.9);
  assert.ok(hearts.length >= 11, "hearts after the hug key");
  const hx = hearts.reduce((a, q) => a + q[1], 0) / hearts.length;
  assert.ok(Math.abs(hx - 160) < 16, `over the middle of the pair (${hx.toFixed(1)})`);
  assert.equal(duet(3.5 + 2).length, 0);
  // where the pair is (what emotes, bubbles and taps follow): not where the lesson put them, but placed by the duet,
  // facing each other, closer at the hug than at the start; the picture is drawn from the same placement
  const place = (t) => {
    const A = { def: { kind: "mascot:tanu", x: 100, y: 182, scale: 2.1, pose: "hug_duet.A" } };
    const B = { def: { kind: "mascot:piyo", x: 220, y: 182, scale: 2.1, face: "left", pose: "hug_duet.B" } };
    for (const s of [A, B]) s.s = people.personAt(s.def, [], t);
    return people.duetPair("hug_duet", A, B, t);
  };
  const p0 = place(0), p4 = place(4);
  assert.ok(Math.abs(p0.mA.x - (160 - (37.4 * 2.1) / 2)) <= 1 && Math.abs(p0.mB.x - (160 + (37.4 * 2.1) / 2)) <= 1, `start ${p0.mA.x} / ${p0.mB.x}`);
  assert.deepEqual([p0.mA.facing, p0.mB.facing], [1, -1]);
  assert.ok(p4.mB.x - p4.mA.x < p0.mB.x - p0.mA.x - 10, `closer at the hug (${p0.mB.x - p0.mA.x} → ${p4.mB.x - p4.mA.x})`);
  const hidden = { def: { kind: "mascot:piyo", x: 220, y: 182, hidden: true, pose: "hug_duet.B" } };
  hidden.s = people.personAt(hidden.def, [], 1);
  const shownA = { def: { kind: "mascot:tanu", x: 100, y: 182, pose: "hug_duet.A" } };
  shownA.s = people.personAt(shownA.def, [], 1);
  assert.equal(people.duetPair("hug_duet", shownA, hidden, 1), null, "one of them hidden: each alone, where the lesson put them");
});

test("layered actions: `over` plays a gesture on top of what a mascot is doing, blending in and out", () => {
  const def = { kind: "mascot:tanu", x: 100, y: 180 };
  const st = people.personAt(def, [{ move: { who: "tanu", walkTo: 200, speed: 20 }, time: 0 }, { move: { who: "tanu", over: "wave" }, time: 1 }], 1.5);
  assert.equal(st.pose, "walk", "the walk goes on");
  assert.equal(st.over, "wave");
  assert.equal(st.overSince, 1);
  // a code action as a layer only changes the upper body, fully after the 0.16 s blend, not at all after it ends
  const pose = { armR: 0, armL: 0, legL: 1.5, legR: 0, eyes: "dot" };
  const inst = { pose: { ...pose }, facing: 1 };
  people.layerOver(inst, "wave", 0.5);
  assert.notEqual(inst.pose.armR, 0, "the arm waves");
  assert.equal(inst.pose.legL, 1.5, "the legs keep walking");
  const early = { pose: { ...pose }, facing: 1 };
  people.layerOver(early, "wave", 0.04);
  assert.ok(Math.abs(early.pose.armR) < Math.abs(inst.pose.armR) + 1e-9, "blends in");
  const after = { pose: { ...pose }, facing: 1 };
  people.layerOver(after, "wave", 5);
  assert.deepEqual(after.pose, pose, "nothing after it ends");
  // a keyframe motion of the shared pack only overrides the fields its keys name
  const kf = { pose: { ...pose, headTilt: 0.3 }, facing: 1 };
  people.layerOver(kf, "count_up", 0.3);
  assert.ok(kf.pose.armR > 1, "count_up raises the paw");
  assert.equal(kf.pose.legL, 1.5);
});

test("actorActionOffset moves bust actors by whole pixels only", () => {
  for (const act of vibe.ACTION_NAMES) {
    for (let i = 0; i < 40; i++) {
      const o = vibe.actorActionOffset(act, i * 0.05, "left");
      assert.ok(Number.isInteger(o.dx) && Number.isInteger(o.dy) && Number.isInteger(o.headDy), act);
    }
  }
  assert.ok(vibe.actorActionOffset("hop", 0.18, "left").dy < 0);
  assert.equal(vibe.actorActionOffset("hop", 1.0, "left").dy, 0);
  assert.ok(vibe.actorActionOffset("bow", 0.5, "right").dy > 0);
  assert.ok(vibe.actorActionOffset("bow", 0.5, "right").headDy > 0);
  assert.ok(vibe.actorActionOffset("lean", 0.4, "left").dx > 0);
  assert.ok(vibe.actorActionOffset("lean", 0.4, "right").dx < 0);
  assert.deepEqual(vibe.actorActionOffset("unknown", 0.2, "left"), { dx: 0, dy: 0, headDy: 0 });
});

test("cues fire from line / done-line / interaction anchors; set state remembers when and what changed", () => {
  const list = [
    { at: 1, set: { sky: "morning" } },
    { line: 1, delay: 0.5, set: { train: "go" } },
    { done: true, set: { sky: "night", clock: 6 } },
    { doneLine: 0, people: [{ who: "hachi", walkTo: 50 }] },
  ];
  const anchors = { lines: [0, 4], doneLines: [] };
  assert.equal(cues.cueTime(list[1], anchors), 4.5);
  assert.equal(cues.cueTime(list[2], anchors), null, "not completed yet");
  const st = cues.setStateAt({ sky: "dusk", clock: 5 }, list, anchors, 5);
  assert.equal(st.values.sky, "morning");
  assert.equal(st.prev.sky, "dusk");
  assert.equal(st.since.train, 4.5);
  assert.equal(st.values.clock, 5);
  const later = cues.setStateAt({ sky: "dusk", clock: 5 }, list, { ...anchors, done: 6 }, 7);
  assert.deepEqual([later.values.sky, later.prev.sky, later.since.sky, later.values.clock], ["night", "morning", 6, 6]);
  assert.deepEqual(cues.cueMoves(list, anchors), []);
  assert.deepEqual(cues.cueMoves(list, { ...anchors, doneLines: [8] }), [{ move: { who: "hachi", walkTo: 50 }, time: 8 }]);
});

test("shibuya train: arrives, waits at the platform, leaves; nothing before its cue", () => {
  assert.equal(shibuya.trainX("go", undefined, 3), null);
  assert.equal(shibuya.trainX("go", 10, 9), null);
  assert.equal(shibuya.trainX("go", 10, 13), 120, "stopped at the platform");
  assert.ok(shibuya.trainX("go", 10, 15.5) > 120, "leaving");
  assert.equal(shibuya.trainX("go", 10, 17), null, "gone");
  assert.equal(typeof shibuya.trainX("loop", undefined, 3), "number");
  assert.deepEqual(Object.keys(shibuya.SHIBUYA_SETS).sort(), ["shibuya", "shibuya_today"]);
  for (const k of ["shibuya", "konbini_counter", "konbini_outro"]) assert.ok(sets.PROC_SETS[k], k);
});

test("StackChan mascot: full-body frames, talking mouth, moods from emotes, wardrobe", () => {
  const stand = mascot.miniRows("stand", 0);
  assert.equal(stand.length, mascot.MINI_H);
  assert.ok(stand.every((r) => r.length === mascot.MINI_W));
  assert.notDeepEqual(mascot.miniRows("walk", 0), mascot.miniRows("walk", 1));
  assert.equal(mascot.miniRows("sit", 0).length, 14);
  const mouths = new Set(Array.from({ length: 12 }, (_, i) => mascot.talkMouth(i / 9)));
  assert.deepEqual([...mouths].sort(), ["closed", "half", "open"]);
  assert.equal(mascot.moodForEmote("heart"), "heart");
  assert.equal(mascot.moodForEmote("question"), "think");
  assert.equal(mascot.moodForEmote(undefined), undefined);
  assert.ok(mascot.WEAR_IDS.includes("nonla") && mascot.SHELL_IDS.includes("sakura"));
});

test("interaction.drive picks key-pose frames: loop while held, step with progress, one-shot per step", () => {
  const f = [3, 4];
  const base = { active: false, progress: 0, t: 0, stepAge: null };
  // holding: base frame at rest, the loop while the player holds
  assert.equal(ui.driveFrame(f, "holding", base), 3);
  assert.deepEqual([0, 0.25, 0.5].map((t) => ui.driveFrame(f, "holding", { ...base, active: true, t, fps: 4 })), [3, 4, 3]);
  // progress: a lever only flips when complete; 3 frames split the range
  assert.equal(ui.driveFrame(f, "progress", { ...base, progress: 0.99 }), 3);
  assert.equal(ui.driveFrame(f, "progress", { ...base, progress: 1 }), 4);
  assert.equal(ui.driveFrame([0, 1, 2], "progress", { ...base, progress: 0.5 }), 1);
  // step: the other frames once after each step, then back to the base
  assert.equal(ui.driveFrame(f, "step", { ...base, stepAge: 0.1 }), 4);
  assert.equal(ui.driveFrame(f, "step", { ...base, stepAge: 0.7 }), 3);
  assert.equal(ui.driveFrame([7], "step", { ...base, stepAge: 0.1 }), 7);
});

test("key-pose sheets: meta poses are validated and give each pose its frames", () => {
  const meta = sprite.normalizeSpriteMeta({
    frameWidth: 10, frameHeight: 10, frameCount: 5,
    clips: { idle: [0], weave: [0], weave_loop: [0, 1], bow: [4] },
    poses: { weave: [0, 1], place_hat: [2, 3], bow: [4] },
  });
  assert.deepEqual(sprite.poseFrames(meta, "place_hat"), [2, 3]);
  assert.deepEqual(sprite.poseFrames({ ...meta, poses: undefined }, "weave"), [0, 1]);
  assert.throws(() => sprite.normalizeSpriteMeta({ frameWidth: 10, frameHeight: 10, frameCount: 2, poses: { x: [5] } }));
  // any clip name is a pose for a sprite person (cue `pose: "bow"`)
  const st = people.personAt({ kind: "sprite:o", x: 10 }, [{ move: { who: "o", pose: "bow" }, time: 1 }], 2);
  assert.equal(st.pose, "bow");
});

test("cue `spot` anchors on a found tap spot; cue `actors` cuts the shot; people fade in", () => {
  const cueList = [
    { spot: "shoji", people: [{ who: "oba", pose: "peek_b" }] },
    { choice: "tea", actors: [], people: [{ who: "oba", show: true, fadeIn: 0.5 }] },
  ];
  const a = { lines: [], doneLines: [], choices: {}, spots: {} };
  assert.equal(cues.cueTime(cueList[0], a), null); // not found yet
  assert.deepEqual(cues.actorsAt(["left", "right"], cueList, a, 9), ["left", "right"]);
  a.spots.shoji = 3.2;
  a.choices.tea = 5;
  assert.equal(cues.cueTime(cueList[0], a), 3.2);
  assert.deepEqual(cues.actorsAt(["left", "right"], cueList, a, 4.9), ["left", "right"]);
  assert.deepEqual(cues.actorsAt(["left", "right"], cueList, a, 5), []); // the cut
  const moves = cues.cueMoves(cueList, a);
  const def = { kind: "sprite:oba", x: 10, hidden: true };
  assert.equal(people.personAt(def, moves, 4).visible, false);
  assert.equal(people.personAt(def, moves, 4).pose, "peek_b");
  assert.equal(people.personAt(def, moves, 5.25).alpha, 0.5);
  assert.equal(people.personAt(def, moves, 6).alpha, 1);
});

test("slide and turn: projection on the track, dial angles across 12 o'clock, clock totals", () => {
  assert.equal(ui.slideProgress([242, 98], [208, 98], [225, 120]), 0.5);
  assert.equal(ui.slideProgress([242, 98], [208, 98], [260, 98]), 0); // behind the start
  assert.deepEqual(ui.slidePoint([242, 98], [208, 98], 1), [208, 98]);
  const c = [100, 100];
  assert.ok(Math.abs(ui.dialAngle(c, [100, 50])) < 1e-9); // 12 o'clock
  assert.ok(Math.abs(ui.dialAngle(c, [150, 100]) - Math.PI / 2) < 1e-9); // 3 o'clock, clockwise
  // from 11:59 to 12:01 is a small clockwise step, not almost a full turn back
  assert.ok(Math.abs(ui.angleStep(-0.05, 0.05) - 0.1) < 1e-9);
  assert.ok(Math.abs(ui.angleStep(3.1, -3.1) - (2 * Math.PI - 6.2)) < 1e-9);
  // 4:48 -> 5:30 = 42 minutes of minute hand = 0.7 turn
  assert.ok(Math.abs(ui.turnTotal({ kind: "clock", from: 4.8, to: 5.5 }) - 0.7 * 2 * Math.PI) < 1e-9);
  assert.equal(ui.turnTotal({ kind: "knob", from: 0, to: 3, turns: 0.5 }), Math.PI);
  assert.equal(ui.turnValue({ from: 4.8, to: 5.5 }, 0.5), 5.15);
});

test("pump: the beat ring shrinks onto the button once per beat; the button, pips and word fit one box", () => {
  assert.equal(ui.pumpBeat(0, 0.8), 1);
  assert.ok(Math.abs(ui.pumpBeat(0.4, 0.8) - 0.5) < 1e-9);
  assert.ok(Math.abs(ui.pumpBeat(0.8 + 0.2, 0.8) - 0.75) < 1e-9);
  assert.equal(ui.pumpBeat(5, 0.01), ui.pumpBeat(5, 0.2), "absurd rhythms are clamped");
  const [box] = ui.pumpBoxes({ x: 164, y: 112, r: 16, count: 6 });
  assert.deepEqual(box, [144, 78, 184, 138]);
  // many beats: the pip row is wider than the button
  const [wide] = ui.pumpBoxes({ x: 160, y: 100, r: 8, count: 12 });
  assert.ok(wide[2] - wide[0] >= 12 * ui.PUMP_PIP, `${wide}`);
});

test("clock readout in Japanese: hour and minute readings with furigana", () => {
  assert.equal(ui.jaClockRuby(4.8), "{4|よ}{時|じ}{48|よんじゅうはっ}{分|ぷん}");
  assert.equal(ui.jaClockRuby(5.5), "{5|ご}{時|じ}{半|はん}");
  assert.equal(ui.jaClockRuby(9), "{9|く}{時|じ}ちょうど");
  assert.equal(ui.jaClockRuby(16 + 7 / 60), "{4|よ}{時|じ}{7|なな}{分|ふん}"); // 12-hour face
  assert.equal(ui.jaClockRuby(0 + 1 / 60), "{12|じゅうに}{時|じ}{1|いっ}{分|ぷん}");
  const readings = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 34, 59].map((m) => ui.minuteKana(m));
  assert.deepEqual(readings, ["いっぷん", "にふん", "さんぷん", "よんぷん", "ごふん", "ろっぷん", "ななふん", "はっぷん",
    "きゅうふん", "じゅっぷん", "にじゅっぷん", "さんじゅうよんぷん", "ごじゅうきゅうふん"]);
});

test("thought bubble: above the thinker toward the centre, inside the frame, trail dots grow", () => {
  const lay = ui.thoughtLayout([112, 105], 100, 44);
  const [x0, y0, x1, y1] = lay.box;
  assert.ok(x0 >= 0 && x1 <= 320 && y0 >= 20 && y1 <= 200);
  assert.ok((x0 + x1) / 2 > 112); // toward the centre (thinker on the left half)
  assert.ok(y1 < 105); // above the head
  assert.deepEqual(lay.dots.map((d) => d.r), [1, 2, 3]);
  const pinned = ui.thoughtLayout([300, 120], 40, 30, [250, 60]).box;
  assert.equal(Math.round((pinned[0] + pinned[2]) / 2), 250);
  const edge = ui.thoughtLayout([310, 30], 120, 60).box; // pushed back inside the frame
  assert.ok(edge[2] <= 320 && edge[1] >= 20);
});

test("tags near the frame edge hang inwards instead of being cut off", () => {
  assert.equal(ui.tagEdge(20), "edge-l");
  assert.equal(ui.tagEdge(160), "");
  assert.equal(ui.tagEdge(302), "edge-r");
});

// --- authoring guardrail: interactions never cover a face (AGENTS.md rule 5) --------------------

/**
 * a procedural mascot's head where it stands, as people.ts draws it: the top 65 % of its figure, 64 % of its box wide
 * (measured on frames: tanu's head 38 px of 62, neko's 40), and 2 px each side for the idle sway
 */
function mascotFace(def) {
  const { w, h } = people.personBox(def.kind, undefined, def.scale);
  const [x, y] = [def.x, def.y ?? 150];
  const half = w * 0.32 + 2;
  return [x - half, y - h, x + half, y - h * 0.35];
}

test("no hold / drag / tap / slide / turn / pump target of any cinema story covers an on-stage character's face", () => {
  const publicDir = path.join(webRoot, "public");
  const pngSize = (url) => {
    const b = fs.readFileSync(path.join(publicDir, url.replace(/^\//, "")));
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  };
  const problems = [];
  let checked = 0;
  for (const id of fs.readdirSync(path.join(publicDir, "stories"))) {
    const file = path.join(publicDir, "stories", id, "story.json");
    if (!fs.existsSync(file)) continue;
    const story = JSON.parse(fs.readFileSync(file, "utf8"));
    if (story.engine !== "cinema") continue;
    const cast = cinema.resolveCast(story);
    for (const scene of story.scenes ?? []) {
      const inter = scene.interaction;
      if (!inter) continue;
      const faces = [];
      // busts on stage while the player acts (interaction.actors overrides the scene's; else any cue cut)
      const cutSides = (scene.cues ?? []).flatMap((c) => c.actors ?? []);
      for (const side of inter.actors ?? [...new Set([...cinema.visibleActors(scene), ...cutSides])]) {
        const actor = cast[side];
        const key = actor && (actor.sprite ?? actor.rig ?? actor.portrait);
        const metaUrl = key && story.assets?.sprites?.[key];
        if (!metaUrl || actor.mascot) continue;
        const meta = JSON.parse(fs.readFileSync(path.join(publicDir, metaUrl.replace(/^\//, "")), "utf8"));
        const face = ui.bustFaceBox(cinema.actorX(side, actor), meta, actor.scale ?? 1, actor.flipX);
        // inactive actors step 4 px outward, so keep 4 px of slack on both sides
        if (face) faces.push({ side, box: [face[0] - 4, face[1], face[2] + 4, face[3]] });
      }
      // full-body sprite people on stage while the player acts: their head (top of the figure)
      const dragged = new Set((inter.items ?? []).map((it) => it.person).filter(Boolean));
      for (const [pid, def] of Object.entries(scene.people ?? {})) {
        if (!String(def.kind).startsWith("sprite:") || dragged.has(pid) || def.hideWhileInteract || def.prop) continue;
        if (def.hidden && !def.onlyWhileInteract) continue; // appears later, by a cue
        const metaUrl = story.assets?.sprites?.[def.kind.slice(7)];
        if (!metaUrl) continue;
        const meta = JSON.parse(fs.readFileSync(path.join(publicDir, metaUrl.replace(/^\//, "")), "utf8"));
        let [x, y] = [def.x, def.y ?? 150];
        for (const cue of scene.cues ?? []) {
          if (cue.line === undefined && cue.at === undefined) continue; // only moves made before the game
          for (const mv of cue.people ?? []) {
            if (mv.who !== pid) continue;
            x = mv.walkTo ?? mv.x ?? x;
            y = mv.walkToY ?? mv.y ?? y;
          }
        }
        const h = meta.pivot?.y ?? meta.frameHeight;
        faces.push({ side: `person ${pid}`, box: [x - 12, y - h, x + 12, y - h + 24] });
      }
      // procedural mascots (the Studio's cast) on stage while the player acts: their big head
      for (const [pid, def] of Object.entries(scene.people ?? {})) {
        if (!String(def.kind).startsWith("mascot:") || dragged.has(pid) || def.hideWhileInteract || def.prop) continue;
        if (def.hidden && !def.onlyWhileInteract) continue;
        faces.push({ side: `mascot ${pid}`, box: mascotFace(def) });
      }
      const targets = [];
      const itemSize = (k) => (k && story.assets?.items?.[k] ? pngSize(story.assets.items[k]) : { w: 16, h: 16 });
      if (inter.hold) ui.holdBoxes(inter.hold, inter.hold.item ? itemSize(inter.hold.item) : undefined).forEach((b) => targets.push(["hold", b]));
      for (const it of inter.items ?? []) ui.dragBoxes(it, itemSize(it.item)).forEach((b) => targets.push([`drag ${it.id}`, b]));
      for (const sp of inter.spots ?? []) targets.push([`tap ${sp.id}`, ui.tapBox(sp)]);
      if (inter.slide) ui.slideBoxes(inter.slide).forEach((b) => targets.push(["slide", b]));
      if (inter.turn) ui.turnBoxes(inter.turn).forEach((b) => targets.push(["turn", b]));
      if (inter.pump) ui.pumpBoxes(inter.pump).forEach((b) => targets.push(["pump", b]));
      for (const f of faces) {
        for (const [what, b] of targets) {
          checked += 1;
          if (ui.boxesOverlap(f.box, b)) problems.push(`${id}/${scene.id}: ${what} [${b}] covers the ${f.side} face [${f.box}]`);
        }
      }
    }
  }
  assert.ok(checked > 0, "no interaction was checked");
  assert.deepEqual(problems, []);
});

test("the Studio's ready-made blocks (📚) keep their tap spots off the mascots' faces", async () => {
  // a block is ops (labs/mascot-motion/blocks.json): its people stand where add_person puts them, on the set's ground
  const { Lesson } = await import(pathToFileURL(path.join(webRoot, "..", "labs", "mascot-motion", "lesson.js")).href);
  const { blocks } = JSON.parse(fs.readFileSync(path.join(webRoot, "..", "labs", "mascot-motion", "blocks.json"), "utf8"));
  const problems = [];
  let checked = 0;
  for (const [id, block] of Object.entries(blocks)) {
    const role = (who) => (String(who).startsWith("@") ? block.roles[String(who).slice(1)] : who);
    let scene = null;
    const faces = [];
    const spots = [];
    for (const op of block.ops) {
      if (op.op === "put_scene") scene = op.json;
      if (op.op === "add_person") {
        const kind = `mascot:${role(op.who)}`;
        faces.push({ who: role(op.who), box: mascotFace({ kind, x: op.x ?? 160, y: op.y ?? Lesson.feetOf(scene), scale: 1.4 }) });
      }
      if (op.op === "add_tap_game") spots.push(...(op.spots ?? []));
    }
    for (const f of faces) {
      for (const sp of spots) {
        checked += 1;
        if (ui.boxesOverlap(f.box, ui.tapBox(sp))) problems.push(`${id}: tap ${sp.label} [${ui.tapBox(sp)}] covers ${f.who}'s face [${f.box.map(Math.round)}]`);
      }
    }
  }
  assert.ok(checked > 0, "no block game was checked");
  assert.deepEqual(problems, []);
});

test("cue `step` anchors on the n-th interaction step; motion layers fade in and out on anchors", () => {
  const a = { lines: [0, 4], doneLines: [], steps: [] };
  const lamp = { step: 2 };
  assert.equal(cues.cueTime(lamp, a), null, "step 2 not made yet");
  a.steps = [6.0, 7.5];
  assert.equal(cues.cueTime(lamp, a), 7.5);
  assert.equal(cues.cueTime({ step: 3 }, a), null);
  // fxAlpha(start, end, t, fade): off before the start, fades in, holds, fades out after the end
  assert.equal(motion.fxAlpha(null, null, 10), 0);
  assert.equal(motion.fxAlpha(7.5, null, 7), 0);
  assert.equal(motion.fxAlpha(7.5, null, 7.75, 0.5), 0.5);
  assert.equal(motion.fxAlpha(7.5, null, 20), 1);
  assert.equal(motion.fxAlpha(0, 12, 12.25, 0.5), 0.5);
  assert.equal(motion.fxAlpha(0, 12, 13), 0);
  assert.equal(motion.fxAlpha(0, null, 0, 0.6), 0, "a layer from the scene start fades in too");
});

test("lip sync follows the VOICEVOX mora timeline: open on a/e/o, small on i/u, closed on n", () => {
  const marks = lip.parseMouth("0.00:n 0.15:a 0.31:n 0.64:o 0.76:i 0.86:n");
  assert.equal(marks.length, 6);
  assert.equal(lip.mouthAt(marks, 0.05), "n");
  assert.equal(lip.mouthAt(marks, 0.2), "a");
  assert.equal(lip.mouthAt(marks, 0.8), "i");
  assert.equal(lip.mouthAt(marks, 2.0), null); // past the clip: the caller falls back to the talk clip
  assert.equal(lip.mouthAt([], 0.2), null);
  const bust = { frameCount: 4 };
  assert.equal(lip.mouthFrame(bust, "o"), 1);
  assert.equal(lip.mouthFrame(bust, "u"), 3);
  assert.equal(lip.mouthFrame(bust, "n"), 0);
  assert.equal(lip.mouthFrame({ frameCount: 3 }, "i"), 1); // no small-mouth frame
  assert.equal(lip.mouthFrame({ frameCount: 6, mouths: { open: 4, small: 5 } }, "a"), 4);
  assert.deepEqual(lip.parseMouth("bad 0.1:x 0.2:a"), [{ t: 0.2, shape: "a" }]);
  const meta = sprite.normalizeSpriteMeta({ frameWidth: 8, frameHeight: 8, frameCount: 4, mouths: { open: 1, small: 9 } });
  assert.deepEqual(meta.mouths, { open: 1 });
});


test("a following glow rides on its person and mirrors its offset when the person turns", () => {
  const lantern = [14, -30];
  assert.deepEqual(motion.followPoint(lantern, { x: 100, y: 186 }, false), [114, 156]);
  assert.deepEqual(motion.followPoint(lantern, { x: 100, y: 186 }, true), [86, 156]);
  assert.deepEqual(motion.followPoint(lantern, { x: 100.4, y: 186, lift: -3 }, false), [114, 153]);
});

test("TypeScript procedural mascot core: cast, costumes, channel keyframes, IK, springs, cache, and people.ts integration", () => {
  const mockCtx = {
    fillStyle: "",
    globalAlpha: 1,
    save() {},
    restore() {},
    fillRect() {},
    drawImage() {},
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData() {},
  };

  procMascot.clearRasterCache();
  for (const who of procMascot.BUILTIN_MASCOT_KEYS) {
    for (const cos of ["", ...procMascot.MASCOT_COSTUME_KEYS]) {
      const [cosName, extra] = cos.split("+");
      const m = procMascot.makeMascot(who, 160, 180, {
        s: 3,
        facing: 1,
        costume: cosName || undefined,
        costumeOpts: extra === "kasa" ? { kasa: true } : {},
      });
      procMascot.updatePose(m, 0.25);
      const a = procMascot.drawMascot(mockCtx, m);
      assert.ok(Array.isArray(a.feet), `${who} + ${cos || "none"} should render and expose feet anchor`);
    }
  }
  assert.ok(procMascot.rasterCacheStats().size > 0, "TS raster cache stores entries");

  // MotionRegistry channel interpolation + cubic bezier
  const reg = new procMascot.MotionRegistry(procMascot.BUILTIN_ACTIONS, procMascot.applyReach);
  reg.defineMotion("ts_wave", {
    dur: 1,
    interp: "channel",
    keys: [
      { t: 0, armR: 0, lean: 0 },
      { t: 0.5, armR: 2, eases: { armR: [0, 0, 1, 1] } },
      { t: 1, armR: 2, lean: 0.3 },
    ],
  });
  const mWave = procMascot.makeMascot("tanu", 160, 180, { s: 2, action: "ts_wave" });
  procMascot.updatePose(mWave, 0.5, reg);
  assert.ok(Math.abs(mWave.pose.armR - 2) < 1e-4);
  assert.ok(mWave.pose.lean > 0.05 && mWave.pose.lean < 0.28);

  // IK & springs
  const ik = procMascot.solveTwoBoneIK([0, 0], [6, 2], 5, 5, 1);
  assert.ok(Math.hypot(ik.hand[0] - 6, ik.hand[1] - 2) < 1e-4);
  procMascot.stepSprings(mWave, 0.016);
  mWave.x = 180;
  procMascot.stepSprings(mWave, 0.016);
  assert.ok(Math.abs(mWave.springs.leaf.v) > 0);

  // Kana lip sync helper
  const tl = procMascot.lipTimeline("あいうん");
  assert.equal(procMascot.mouthAtMascot(tl, 0.02), "a");

  // people.ts integration: mascot:tanu box, do/costume moves, and drawPerson
  const box = people.personBox("mascot:tanu");
  assert.ok(box.w > 30 && box.h > 30);
  // a person's own scale: emotes, tips and the camera sit on the head it is drawn with (it used to be 1.4 for all)
  const big = people.personBox("mascot:tanu", undefined, 2);
  assert.equal(big.h, Math.round(procMascot.defaultMascotCast.get("tanu").height * 2));
  assert.deepEqual(people.personBox("mascot:tanu", undefined, 1.4), box);
  assert.equal(people.personBox("mascot:tanu", undefined, 0.5).h, people.personBox("mascot:tanu", undefined, 1).h); // drawn at 1 at least
  const chan = people.personBox("stackchan");
  assert.deepEqual(people.personBox("stackchan", undefined, 3), { w: (chan.w / 2) * 3, h: (chan.h / 2) * 3 });
  const pdef = { kind: "mascot:tanu", x: 100, y: 180, scale: 1.5, costume: "ojiisan" };
  const pState = people.personAt(pdef, [{ time: 1, move: { who: "tanu", do: "wave", costume: "ojiisan+kasa" } }], 1.5);
  assert.equal(pState.pose, "wave");
  assert.equal(pState.costume, "ojiisan+kasa");
  people.drawPerson(mockCtx, pdef, pState, 1.5, {});
});

test("a stage leaving never wipes the motions another stage claimed after it (shared registries)", () => {
  const { claimStoryPacks, releaseStoryPacks, defaultMotionRegistry: reg } = procMascot;
  const motion = (hop) => ({ dur: 1, keys: [{ t: 0, hop }, { t: 1, hop }] });
  const has = (name) => !!reg.getMotion(name);
  const a = {}, b = {};
  claimStoryPacks(a, { mascotMotions: { only_a: motion(1) } });
  assert.ok(has("only_a"));
  claimStoryPacks(b, { mascotMotions: { only_b: motion(2) } }); // the next lesson mounts before the old one leaves
  releaseStoryPacks(a);
  assert.ok(has("only_b") && !has("only_a"), "the old stage's leaving kept the new one's motions");
  releaseStoryPacks(b);
  assert.ok(!has("only_b") && has("count_up"), "the last one leaving puts the shared pack back");
  // StrictMode: claim, release, claim by the same stage
  claimStoryPacks(a, { mascotMotions: { only_a: motion(1) } });
  releaseStoryPacks(a);
  claimStoryPacks(a, { mascotMotions: { only_a: motion(1) } });
  assert.ok(has("only_a"));
  releaseStoryPacks(a);
});

test("a crane reaching above its head opens its wing at most fully (2.2): the reach is the inverse of the wing", () => {
  const m = procMascot.defaultMascotCast.makeMascot("tsuru", 100, 180, { s: 1.4, facing: 1, action: "idle", seed: 0.5 });
  procMascot.defaultMascotCast.updatePose(m, 1, procMascot.defaultMotionRegistry);
  for (const ty of [60, 120, 150, 160, 175]) {
    for (const which of ["R", "L"]) {
      m.pose.armR = 0;
      m.pose.armL = 0;
      m.pose.reachR = 1;
      m.pose.reachL = 1;
      procMascot.applyReach(m, [110, ty], which);
      const a = which === "R" ? m.pose.armR : m.pose.armL;
      assert.ok(a >= 0 && a <= 2.2 + 1e-9, `target y ${ty} ${which}: ${a}`);
    }
  }
  m.pose.armR = 0;
  m.pose.reachR = 1;
  procMascot.applyReach(m, [110, 20], "R"); // far above: fully open
  assert.ok(Math.abs(m.pose.armR - 2.2) < 1e-9, String(m.pose.armR));
});

test("motion packs load the same whatever the key order: bases first, cycles and missing bases left out", () => {
  const { MotionRegistry, packOrder, BUILTIN_ACTIONS } = procMascot;
  const base = { dur: 1, keys: [{ t: 0, armR: 1.2 }, { t: 1, armR: 1.2 }] };
  const child = { dur: 1, base: "my_base", keys: [{ t: 0, hop: 2 }, { t: 1, hop: 2 }] };
  const childFirst = { my_child: child, my_base: base };
  const baseFirst = { my_base: base, my_child: child };
  const poses = [];
  for (const pack of [childFirst, baseFirst]) {
    const reg = new MotionRegistry(BUILTIN_ACTIONS);
    assert.deepEqual(reg.loadPack(pack), [], "no errors in either order");
    poses.push(reg.actions.my_child(0.5, { facing: 1 }));
  }
  assert.deepEqual(poses[0], poses[1]);
  assert.equal(poses[0].armR, 1.2);
  assert.equal(poses[0].hop, 2);
  // a duet track as a base: "<duet>.A" waits for the duet
  const duet = { dur: 1, tracks: { A: [{ t: 0, armR: 0.5 }, { t: 1, armR: 0.5 }], B: [{ t: 0, armL: 0.5 }, { t: 1, armL: 0.5 }] } };
  assert.deepEqual(packOrder({ on_a: { ...child, base: "pair.A" }, pair: duet }, () => false).order, ["pair", "on_a"]);
  // a cycle and a missing base: reported, left out with what is built on them, the rest still loads
  const reg = new MotionRegistry(BUILTIN_ACTIONS);
  const warn = console.warn; console.warn = () => {};
  const errs = reg.loadPack({ a: { ...child, base: "b" }, b: { ...child, base: "a" }, c: { ...child, base: "a" }, d: { ...child, base: "nope" }, ok: base, broken: { dur: 1, keys: [{ t: 0, armR: 99 }] } });
  console.warn = warn;
  assert.ok(errs.some((e) => /base cycle a → b → a|base cycle b → a → b/.test(e)), errs.join(" | "));
  assert.ok(errs.some((e) => e.startsWith("c:")) && errs.some((e) => e === "d: unknown base nope"), errs.join(" | "));
  assert.ok(errs.some((e) => e.startsWith("broken:")), `a bad motion is reported, not thrown: ${errs.join(" | ")}`);
  assert.ok(reg.actions.ok && !reg.actions.a && !reg.actions.b && !reg.actions.c && !reg.actions.d && !reg.actions.broken);
});

test("studio preview: the studio's unsaved motions stand in for the bundled pack; the story pack survives StrictMode", () => {
  const { defaultMotionRegistry: reg, defaultMascotCast: cast, installMascotPacks, setSharedMascotPack } = procMascot;
  const story = { mascotMotions: { story_wave: { dur: 1, keys: [{ t: 0, armR: 0 }, { t: 1, armR: 2 }] } } };
  // React StrictMode on mount: render (useMemo) → effect → cleanup → effect. The effect body must reinstall the story.
  installMascotPacks(reg, cast, story); // useMemo
  installMascotPacks(reg, cast, story); // effect
  installMascotPacks(reg, cast); // cleanup
  installMascotPacks(reg, cast, story); // effect again
  assert.ok(reg.actions.story_wave, "the story's own motion is installed after StrictMode's double effect");
  // the studio edits count_up (a motion of the shared pack), adds a new one and deletes sob — not saved yet
  const studio = { count_up: { dur: 1, keys: [{ t: 0, armR: 2.5 }, { t: 1, armR: 2.5 }] }, studio_new: { dur: 1, base: "count_up", keys: [{ t: 0, hop: 3 }, { t: 1, hop: 3 }] } };
  setSharedMascotPack(studio, { palette: { tan: "#c08850" }, guests: [] }); // characters.json writes [] for no guests
  installMascotPacks(reg, cast, story);
  try {
    assert.equal(reg.actions.count_up(0.5, { facing: 1 }).armR, 2.5, "the studio's edited count_up plays, not the bundled one");
    assert.equal(reg.actions.studio_new(0.5, { facing: 1 }).hop, 3);
    assert.ok(!reg.actions.sob, "a motion deleted in the studio is gone from the preview");
    assert.ok(reg.actions.story_wave, "the story's own motions still load on top");
  } finally {
    setSharedMascotPack();
    installMascotPacks(reg, cast);
  }
  assert.ok(reg.actions.sob && !reg.actions.studio_new, "without the studio, the bundled pack is back");
  // an action no pack knows plays idle and warns once
  const seen = [];
  const warn = console.warn; console.warn = (m) => seen.push(String(m));
  const m = cast.makeMascot("tanu", 0, 0, { action: "no_such_motion" });
  cast.updatePose(m, 0.3, reg);
  cast.updatePose(m, 0.6, reg);
  console.warn = warn;
  assert.equal(seen.filter((x) => x.includes("no_such_motion")).length, 1, seen.join(" | "));
});

test("FrameClock: the stage and the line hold still while paused, the line runs at the playback rate", () => {
  const fc = new rt.FrameClock();
  let start = 0; // a line that started at page time 0 (the player moves its start by lineShift every frame)
  const frame = (now, paused, rate) => {
    const r = fc.tick(now, paused, rate);
    start += r.lineShift;
    return { t: r.t, lineAge: (now - start) / 1000 };
  };
  assert.deepEqual(frame(0, false, 1), { t: 0, lineAge: 0 });
  let f = frame(1000, false, 1);
  assert.equal(f.t, 1);
  assert.equal(f.lineAge, 1);
  frame(1500, true, 1); // paused from 1 s to 3 s: nothing moves
  f = frame(3000, true, 1);
  assert.equal(f.t, 1);
  assert.equal(f.lineAge, 1);
  f = frame(4000, false, 0.75); // played on at 0.75x: the stage at its own pace, the line at the voice's
  assert.equal(f.t, 2);
  assert.equal(f.lineAge, 1.75);
  f = frame(5000, false, 1.25);
  assert.equal(f.t, 3);
  assert.equal(f.lineAge, 3);
  // recording: never paused, 1x — the page clock itself
  const rec = new rt.FrameClock();
  for (const now of [0, 16.7, 33.4, 1000]) assert.deepEqual(rec.tick(now, false, 1), { t: now / 1000, lineShift: 0 });
});

test("lip-sync clock: clip seconds, stopped while paused, at the playback rate; a playing clip's time wins", () => {
  const c = new rt.VoiceClock();
  c.start(1000, 1, false);
  assert.equal(c.age(2000), 1);
  c.pause(2000);
  assert.equal(c.age(5000), 1, "paused: the mouth holds where the voice stopped");
  c.resume(5000);
  assert.equal(c.age(5500), 1.5);
  c.setRate(5500, 1.25);
  assert.equal(c.age(6300), 2.5, "1.25x: 0.8 s of wall time is 1 s of clip");
  c.setRate(6300, 0.75);
  c.pause(7300);
  assert.equal(c.age(9000), 3.25);
  c.resume(9000);
  assert.equal(c.age(9000), 3.25);
  assert.equal(c.age(9400, 1.7), 1.7, "a playing clip's currentTime is the truth");
  assert.equal(c.age(9400, 0), c.age(9400), "...until it has started");
  // a line that starts while paused waits for the player
  c.start(10000, 1, true);
  assert.equal(c.age(12000), 0);
  c.resume(12000);
  assert.equal(c.age(12500), 0.5);
});

// --- portrait (9:16) framing ---------------------------------------------------------------

test("portrait mode: ?aspect=9:16 (or 9x16, or portrait=1) only", () => {
  assert.equal(portrait.isPortraitMode("?story=a&aspect=9:16"), true);
  assert.equal(portrait.isPortraitMode("?aspect=9x16"), true);
  assert.equal(portrait.isPortraitMode("?portrait=1"), true);
  assert.equal(portrait.isPortraitMode("?story=a"), false);
  assert.equal(portrait.isPortraitMode("?aspect=16:10"), false);
});

{
  // the frame of the exporter's 1080x1920: a 540 CSS px wide player at 2x, its frame 540 x 531.36 (100cqw less borders)
  const frame = { w: 540, h: 531.36 };
  const story = { cast: {}, assets: {} };
  const dlg = (people, extra = {}) => ({ id: "s", type: "cinema_dialogue", lines: [], people, ...extra });

  test("portrait: two people close together fill the phone screen, crisp, heads and feet kept in", () => {
    const b = portrait.portraitBox(dlg({ a: { kind: "mascot:tanu", x: 150, y: 174 }, b: { kind: "mascot:piyo", x: 180, y: 174 } }), story, frame, 2);
    assert.equal(b.scale, 4.5, "the narrowest window (120 px): 9 device pixels per stage pixel");
    assert.equal(b.window.w, 120);
    assert.ok(Math.abs(b.top + b.height - frame.h) < 1e-6, "the bottom of the stage (the feet) at the frame's bottom");
    const shownTop = -b.top / b.scale;
    assert.ok(shownTop < 174 - 56 - 10, `the heads are in (the window starts at y ${shownTop.toFixed(1)})`);
    assert.ok(Math.abs(b.window.x - 165) < 1e-6, "centred between the two");
    // a sprite person is taller: the window grows to keep the head in
    const tall = portrait.portraitBox(dlg({ a: { kind: "sprite:ojiisan", x: 160, y: 190 } }), story, frame, 2);
    assert.ok(-tall.top / tall.scale <= 190 - 110, "a 110 px tall person's head is in");
  });

  test("portrait: people far apart widen the window to keep both (and a margin), still whole device pixels", () => {
    const b = portrait.portraitBox(dlg({ a: { kind: "mascot:tanu", x: 100 }, b: { kind: "mascot:piyo", x: 220 } }), story, frame, 2);
    assert.equal(b.scale, 2.5);
    assert.ok(b.window.w >= 220 - 100 + 36, "both people inside");
    assert.ok(Math.abs(b.window.x - 160) < 1e-6);
    assert.ok(b.top > 0 && b.height < frame.h, "shorter than the frame: centred");
    assert.equal(Number.isInteger(b.scale * 2), true);
  });

  test("portrait: a mini-game, a title card or an empty stage shows the whole stage", () => {
    for (const sc of [
      dlg({ a: { x: 150 } }, { interaction: { type: "tap", spots: [] } }),
      { id: "t", type: "cinema_intro", lines: [] },
      dlg({}),
    ]) {
      const b = portrait.portraitBox(sc, story, frame, 2);
      assert.equal(b.width, 540);
      assert.equal(b.left, 0);
      assert.equal(b.window.w, 320);
    }
  });

  test("portrait: a scene's own window, kept inside the stage; hidden people do not count", () => {
    const b = portrait.portraitBox(dlg({ a: { x: 150 } }, { portrait: { x: 20, w: 120 } }), story, frame, 2);
    assert.equal(b.left, 0, "a window past the stage's left edge is moved in");
    assert.equal(b.scale, 4.5);
    const hid = portrait.portraitWindow(dlg({ a: { x: 60 }, b: { x: 260, hidden: true } }), story, 195);
    assert.equal(hid.x, 60);
    assert.equal(portrait.portraitWindow(dlg({ a: { x: 150 } }, { portrait: { w: 999 } }), story, 195).w, 320);
  });
}

// --- sung lines (a song is one clip: its captions follow the clip's clock) ---------------------------------------

{
  const song = {
    id: "y10", speakerId: "piyo", jaRuby: "{月曜日|げつようび} {火曜日|かようび}", vi: "Thứ Hai, thứ Ba", durationSec: 20,
    lyrics: [
      { at: 0, jaRuby: "♪ {曜日|ようび}の うた ♪", vi: "♪ Bài hát các thứ ♪" },
      { at: 1.65, jaRuby: "{月曜日|げつようび}", vi: "Thứ Hai", speakerLabel: "みんな", telop: { ja: "月" } },
      { at: 5.65, jaRuby: "{火曜日|かようび}", vi: "Thứ Ba" },
    ],
  };

  test("lyricIndexAt: the lyric whose `at` has passed, -1 before the first or with none", () => {
    assert.equal(lyrics.lyricIndexAt(undefined, 3), -1);
    assert.equal(lyrics.lyricIndexAt([], 3), -1);
    assert.equal(lyrics.lyricIndexAt([{ at: 0.5, jaRuby: "a", vi: "a" }], 0.2), -1);
    assert.equal(lyrics.lyricIndexAt(song.lyrics, 0), 0);
    assert.equal(lyrics.lyricIndexAt(song.lyrics, 1.649), 0);
    assert.equal(lyrics.lyricIndexAt(song.lyrics, 1.65), 1, "a cue shows from its own time (float noise tolerated)");
    assert.equal(lyrics.lyricIndexAt(song.lyrics, 5.7), 2);
    assert.equal(lyrics.lyricIndexAt(song.lyrics, 99), 2, "the last lyric stays until the clip ends");
  });

  test("lineAtLyric: the caption bar shows the lyric's words, singer and telop, else the line's own", () => {
    const one = lyrics.lineAtLyric(song, 1);
    assert.equal(one.jaRuby, "{月曜日|げつようび}");
    assert.equal(one.vi, "Thứ Hai");
    assert.equal(one.speakerLabel, "みんな");
    assert.deepEqual(one.telop, { ja: "月" });
    assert.equal(one.id, "y10", "still the same line (voice, mouths and id unchanged)");
    const two = lyrics.lineAtLyric({ ...song, speakerLabel: "ピヨ" }, 2);
    assert.equal(two.speakerLabel, "ピヨ", "no singer on the cue: the line's");
    assert.equal(two.telop, undefined);
    assert.equal(lyrics.lineAtLyric(song, -1), song, "before the first cue: the line itself");
    assert.equal(lyrics.lineAtLyric({ ...song, lyrics: undefined }, 0).jaRuby, song.jaRuby);
  });

  test("hasTelop: a line's own telop or any lyric's", () => {
    assert.equal(lyrics.hasTelop(song), true);
    assert.equal(lyrics.hasTelop({ ...song, lyrics: song.lyrics.map(({ telop, ...l }) => l) }), false);
    assert.equal(lyrics.hasTelop({ id: "a", telop: { ja: "x" } }), true);
    assert.equal(lyrics.hasTelop(null), false);
  });
}

test("captionPages: a long line in parts cut at its punctuation, each shown from the pause the voice makes there", () => {
  const P = pages.PAGE_BUDGET.portrait;
  // gongitsune g41: two sentences, a pause of 0.55 s between them on the mouth timeline
  const line = {
    id: "g41", voice: "n", jaPlain: "",
    jaRuby: "{兵十|ひょうじゅう}は、{鉄砲|てっぽう}をばたりと{取|と}り{落|お}としました。{青|あお}いけむりが、まだつつ{口|ぐち}から{細|ほそ}く{出|で}ていました。",
    vi: "Hyōjū buông rơi khẩu súng. Làn khói xanh vẫn còn bay lên mảnh mai từ nòng súng.",
    mouth: "0.00:n 0.10:o 0.40:u 0.80:a 1.20:i 1.60:o 2.00:a 2.40:i 2.80:a 3.10:n 3.65:a 4.00:o 4.40:i 4.80:a 5.20:u 5.60:o 6.00:i 6.40:a 6.80:i 7.20:n",
    durationSec: 7.4,
  };
  const ps = pages.captionPages(line, P);
  assert.equal(ps.length, 2);
  assert.equal(ps[0].at, 0);
  assert.equal(ps[0].jaRuby, "{兵十|ひょうじゅう}は、{鉄砲|てっぽう}をばたりと{取|と}り{落|お}としました。", "cut at the sentence end, ruby kept whole");
  assert.equal(ps[1].jaRuby, "{青|あお}いけむりが、まだつつ{口|ぐち}から{細|ほそ}く{出|で}ていました。");
  assert.deepEqual(ps.map((p) => p.vi), ["Hyōjū buông rơi khẩu súng.", "Làn khói xanh vẫn còn bay lên mảnh mai từ nòng súng."], "the matching sentence");
  assert.equal(ps[1].at, 3.1, "from the pause between the sentences (the mouth shut at 3.10 s for 0.55 s)");
  // short lines, songs and lines without a voice to time the parts on stay whole
  assert.equal(pages.captionPages({ ...line, jaRuby: "{兵十|ひょうじゅう}は、{鉄砲|てっぽう}を{落|お}としました。", vi: "Hyōjū buông rơi khẩu súng." }, P), null);
  assert.equal(pages.captionPages({ ...line, lyrics: [{ at: 0, jaRuby: "a", vi: "a" }] }, P), null);
  assert.equal(pages.captionPages({ ...line, mouth: undefined, durationSec: undefined }, P), null);
  // no mouth: the share of the morae of the clip's length
  const byLength = pages.captionPages({ ...line, mouth: undefined }, P);
  assert.ok(byLength[1].at > 2.5 && byLength[1].at < 4.5, String(byLength[1].at));
  // never inside 「」: a quote with commas is not cut, and with no other place to cut the line stays whole
  const quoted = { ...line, jaRuby: "おじいさんは「{町|まち}で{笠|かさ}を{売|う}って、お{餅|もち}を{買|か}ってきますよ、ばあさん」と{言|い}ってでかけて{行|い}きました", vi: "Ông lão nói 'Tôi sẽ ra chợ bán nón rồi mua bánh mochi về nhé, bà nó' rồi lên đường đi ra chợ thật xa." };
  assert.equal(pages.captionPages(quoted, P), null);
  // a 16:10 video lets a line be longer before it is split
  assert.equal(pages.captionPages(line, pages.PAGE_BUDGET.landscape), null);
  // the same line object gives the same parts (made once)
  assert.equal(pages.captionPagesOf(line, P), pages.captionPagesOf(line, P));
});

test("captionPages: three parts for a very long line, the Vietnamese cut at the clause nearest the same share", () => {
  const P = pages.PAGE_BUDGET.portrait;
  const line = {
    id: "x", voice: "n", jaPlain: "",
    jaRuby: "{春子|はるこ}さんたちは、{私|わたし}を{喜|よろこ}ばせるために、いつもはしていない「{日本|にほん}の{生活|せいかつ}」をしてくれたのです。{私|わたし}は、{春子|はるこ}さんたちの{気持|きも}ちを{知|し}って、うれしくなりました。",
    vi: "Gia đình Haruko đã làm 'cuộc sống kiểu Nhật' mà bình thường họ chẳng làm, chỉ để khiến tôi vui. Hiểu được tấm lòng của họ, tôi càng thấy hạnh phúc hơn.",
    mouth: "0.00:n 0.25:a 1.52:n 2.07:a 4.11:n 4.60:i 5.86:n 6.41:i 7.67:n 8.51:o 9.72:n 10.35:a 11.07:n 11.67:a 14.04:n 14.73:u 15.80:n",
    durationSec: 16.2,
  };
  const ps = pages.captionPages(line, P);
  assert.equal(ps.length, 3);
  for (const p of ps) assert.ok(p.jaRuby.replace(/\{([^|}]*)\|[^}]*\}/g, "$1").length <= 36, p.jaRuby);
  assert.ok(ps.every((p) => p.vi.length > 10), JSON.stringify(ps.map((p) => p.vi)));
  assert.equal(ps.map((p) => p.vi).join(" "), line.vi, "every word of the Vietnamese, in order");
  assert.ok(ps[1].at > 0 && ps[2].at > ps[1].at && ps[2].at < 16.2, JSON.stringify(ps.map((p) => p.at)));
  assert.ok([1.52, 4.11, 5.86, 7.67, 9.72, 11.07, 14.04].includes(ps[1].at) && [4.11, 5.86, 7.67, 9.72, 11.07, 14.04].includes(ps[2].at), "on pauses");
  assert.ok(!ps[0].jaRuby.includes("「") || ps[0].jaRuby.includes("」"), "a quote is never cut");
});

test("easedValue: a set value a cue changed eases over its time (the stage curtains open, never jump)", () => {
  const st = (t, extra = {}) => ({ t, values: { curtain: 0 }, prev: { curtain: 1 }, since: { curtain: 2 }, ...extra });
  assert.equal(studioSets.easedValue(st(2), "curtain", 1, 1.8), 1, "at the cue: what it was");
  assert.ok(Math.abs(studioSets.easedValue(st(2.9), "curtain", 1, 1.8) - 0.5) < 1e-9, "halfway: half (smoothstep)");
  const early = studioSets.easedValue(st(2.2), "curtain", 1, 1.8);
  assert.ok(early > 0.9 && early < 1, "slow at the start");
  assert.equal(studioSets.easedValue(st(3.8), "curtain", 1, 1.8), 0);
  assert.equal(studioSets.easedValue(st(10), "curtain", 1, 1.8), 0, "done: stays at the new value");
  assert.equal(studioSets.easedValue({ t: 5, values: {}, prev: {}, since: {} }, "curtain", 1, 1.8), 1, "never set: the default");
  assert.equal(studioSets.easedValue({ t: 5, values: { curtain: 3 }, prev: {}, since: {} }, "curtain", 1, 1.8), 1, "clamped to 0..1");
  assert.ok(Math.abs(studioSets.easedValue(st(2.9, { prev: {} }), "curtain", 1, 1.8) - 0.5) < 1e-9, "no previous value: from the default");
});

// --- karaoke by mora ------------------------------------------------------------------------
test("karaoke: morae of kana (small kana join, marks are none, kanji are guessed) and mora onsets parse", () => {
  assert.deepEqual(kara.moraeOf("きょう"), { n: 2, exact: true });
  assert.deepEqual(kara.moraeOf("ラーメン、ね！"), { n: 5, exact: true });
  assert.deepEqual(kara.moraeOf("がっこう"), { n: 4, exact: true });
  assert.equal(kara.moraeOf("3時").exact, false);
  assert.deepEqual(kara.parseMoras("0.30:ン 0.10:コ  0.2:ニ bad x:y"), [
    { t: 0.1, kana: "コ" }, { t: 0.2, kana: "ニ" }, { t: 0.3, kana: "ン" },
  ]);
  assert.deepEqual(kara.parseMoras(""), []);
});

test("karaoke: with the voice's morae each character lights at its own mora, furigana too", () => {
  // お 月(つ き) さ ま 、 こ ん ば ん は 。 — 10 morae, said at 0.1 … 1.0 (a pause after ま)
  const moras = "0.1:オ 0.2:ツ 0.3:キ 0.4:サ 0.5:マ 0.7:コ 0.75:ン 0.8:バ 0.9:ン 1.0:ワ";
  const segs = kara.karaokeOf("お{月|つき}さま、こんばんは。", { moras });
  assert.deepEqual(segs.map((s) => [s.t, s.base, s.read]), [
    ["お", [0.1], []],
    ["月", [0.2], [0.2, 0.3]],
    ["さま、こんばんは。", [0.4, 0.5, 0.5, 0.7, 0.75, 0.8, 0.9, 1.0, 1.0], []],
  ]);
  // a two-kanji word lights kanji by kanji over its morae; a small kana with the one before it
  const kyou = kara.karaokeOf("{今日|きょう}は「はれ」", { moras: "0.1:キョ 0.2:ー 0.3:ワ 0.5:ハ 0.6:レ" });
  assert.deepEqual(kyou[0].base, [0.1, 0.2]);
  assert.deepEqual(kyou[0].read, [0.1, 0.1, 0.2]);
  assert.deepEqual(kyou[1].base, [0.3, 0.5, 0.5, 0.6, 0.6], "「 lights with what follows it, 」 with what came before");
  // 「〜: the mark after an opening bracket lights with it, never before it (natsu-matsuri l27)
  assert.deepEqual(kara.karaokeOf("は「〜を", { moras: "0.1 0.4" })[0].base, [0.1, 0.4, 0.4, 0.4]);
});

test("karaoke: other counts spread by share; a mouth alone spreads the morae over the time it speaks; none: null", () => {
  // the caption counts 4 morae, the voice said 8 (a reading of numbers, ttsText): every other onset
  const two = kara.karaokeOf("あいうえ", { moras: "0 0.1 0.2 0.3 0.4 0.5 0.6 0.7" });
  assert.deepEqual(two[0].base, [0, 0.2, 0.4, 0.6]);
  // a kanji without furigana is guessed, never exact: shared out the same way
  const guess = kara.karaokeOf("3時です", { moras: "0.1 0.2 0.3 0.4 0.5" });
  // 3 (2 guessed) 時 (2) で す = 6 morae over 5 said: 3 → 0.1, 時 → the third share, で, す the last ones
  assert.deepEqual(guess[0].base, [0.1, 0.2, 0.4, 0.5]);
  // a line voiced before `moras`: its mouth (0.1-0.5 speaking, a 0.3 s pause, 0.8-1.0) — the pause gets no mora
  const mouth = "0.00:n 0.10:a 0.30:i 0.50:n 0.80:o 1.00:n";
  assert.deepEqual(kara.voicedSpans(mouth), [[0.1, 0.5], [0.8, 1.0]]);
  assert.deepEqual(kara.karaokeOf("あいお", { mouth })[0].base, [0.1, 0.3, 0.8]);
  // a closure shorter than a pause (ん, っ, m / b / p) is speech
  assert.deepEqual(kara.voicedSpans("0.00:n 0.10:a 0.20:n 0.25:a 0.40:n"), [[0.1, 0.4]]);
  assert.equal(kara.karaokeOf("あい", {}), null);
  assert.equal(kara.karaokeOf("あい", null), null);
  assert.equal(kara.karaokeOf("。", { moras: "0.1" }), null, "nothing to say");
});

test("karaoke: a page or lyric lights within its own stretch of the clip", () => {
  const moras = "0.1 0.2 0.3 1.1 1.2 1.3";
  assert.deepEqual(kara.karaokeOf("かきく", { moras }, [1.0, 2.0])[0].base, [1.1, 1.2, 1.3]);
  assert.deepEqual(kara.karaokeOf("あいう", { moras }, [0, 1.0])[0].base, [0.1, 0.2, 0.3]);
  // no mora in the window: the mouth's stretch there, else nothing
  assert.equal(kara.karaokeOf("あ", { moras }, [5, 6]), null);
});

test("karaoke: the page's text (words cut into spans, furigana after their words) maps onto the times", () => {
  const segs = kara.karaokeOf("お{月|つき}さま、こんばんは。", { moras: "0.1 0.2 0.3 0.4 0.5 0.7 0.75 0.8 0.9 1.0" });
  const chunks = [
    { text: "お", kind: "base" },
    { text: "月", kind: "base" },
    { text: "つき", kind: "rt" },
    { text: "さま、", kind: "base" },
    { text: " ", kind: "base" }, // a space the phrases put between them: not in the caption, takes the time before
    { text: "こんばんは。", kind: "base" },
  ];
  assert.deepEqual(kara.chunkTimes(chunks, segs), [[0.1], [0.2], [0.2, 0.3], [0.4, 0.5, 0.5], [0.5], [0.7, 0.75, 0.8, 0.9, 1.0, 1.0]]);
  assert.equal(kara.sungPrefix([0.1, 0.2, 0.2, 0.3], 0.2), 3);
  assert.equal(kara.sungPrefix([0.1, 0.2], 0.05), 0);
  assert.equal(kara.sungPrefix([0.1, 0.2], Infinity), 2);
  assert.deepEqual(kara.segmentStarts(segs), [0.1, 0.2, 0.4]);
});

test("the outline the timeline reads: a tap spot's and a drag card's own lines are the game's", async () => {
  const { storyOutline } = await loadTsModule("src/engine/storyOutline.ts");
  const line = (id) => ({ id, voice: "tanu", jaRuby: "ひとつ", vi: "" });
  const out = storyOutline({ id: "x", scenes: [
    { id: "count", lines: [line("l1")], interaction: { type: "tap", hint: "Đếm", spots: [{ id: "a", x: 1, y: 1, line: line("t1") }, { id: "b", x: 9, y: 1 }], doneLine: line("d1") } },
    { id: "cards", lines: [], interaction: { type: "drag", items: [{ id: "c", from: [0, 0], to: [9, 9], line: line("k1") }], stepLines: [line("s1")] } },
  ] });
  assert.deepEqual(out.scenes.map((s) => s.gameLines), [["t1", "d1"], ["k1", "s1"]]);
});

test("the outline lists every character the lesson can show, once (glyphs: the exporter loads their font slices)", async () => {
  const { storyOutline } = await loadTsModule("src/engine/storyOutline.ts");
  const out = storyOutline({ id: "x", titleJa: "月見", titleVi: "Ngắm trăng", scenes: [
    { id: "a", titleCard: { title: "{夜|よる}" }, labels: [{ text: "うさぎ", sub: "con thỏ" }],
      lines: [{ id: "l1", voice: "tanu", jaRuby: "{餅|もち}だ", vi: "Bánh" }],
      interaction: { type: "tap", hint: "Chạm", spots: [{ id: "s", x: 1, y: 1, label: "団子" }] } },
  ] });
  // a caption, its furigana, a label, a card, a game's words and the titles: drawn later, loaded before frame 0
  for (const ch of "月見ắ夜よる餅もちだうさぎỏ団子Chạm") assert.ok(out.glyphs.includes(ch), `glyph ${ch}`);
  assert.equal(new Set(out.glyphs).size, [...out.glyphs].length, "each character once");
});

test("a sung line rests the scene's music while its band plays and brings it back after (bgmAroundLine)", () => {
  const song = { lyrics: [{ at: 0, jaRuby: "♪", vi: "" }] };
  assert.deepEqual(rt.bgmAroundLine(song, "koto"), { during: "none", after: "koto" });
  // the scene was silent already, the line names its own music, or it is a spoken line: nothing changes
  for (const [line, playing] of [[song, "none"], [song, null], [{ ...song, bgm: "happy" }, "koto"], [{ jaRuby: "あ" }, "koto"], [null, "koto"]]) {
    assert.deepEqual(rt.bgmAroundLine(line, playing), { during: null, after: null });
  }
});

test("an emote sits over the person who speaks when no bust is on stage (emotePerson)", () => {
  const people = { tanu: {}, piyo: {} };
  // a タヌ Studio scene: people only — the speaker's emote goes over the speaker, not into the sky
  assert.equal(rt.emotePerson({ voice: "tanu" }, people, 0), "tanu");
  // emoteWho wins; a bust on stage carries the emote as before; a narrator (no person) keeps the old place
  assert.equal(rt.emotePerson({ voice: "tanu", emoteWho: "piyo" }, people, 0), "piyo");
  assert.equal(rt.emotePerson({ voice: "tanu", emoteWho: "piyo" }, people, 2), "piyo");
  assert.equal(rt.emotePerson({ voice: "tanu" }, people, 1), null);
  assert.equal(rt.emotePerson({ voice: "narr" }, people, 0), null);
  assert.equal(rt.emotePerson({ voice: "toString" }, people, 0), null);
  assert.equal(rt.emotePerson({ voice: "tanu" }, undefined, 0), null);
  assert.equal(rt.emotePerson(null, people, 0), null);
});

test("a code-drawn world with overlays is redrawn at 30 fps live, its overlays never twice (worldCacheable, overlayPass)", () => {
  const live = { recordMode: false, procSet: true, motion: 0, bump: 0, slide: false };
  // petals / light rays no longer keep a scene from reusing its world (youbi-uta: every scene has one; 2.7 ms a frame)
  assert.equal(rt.worldCacheable(live), true);
  for (const off of [{ recordMode: true }, { procSet: false }, { motion: 1 }, { bump: 2 }, { slide: true }]) {
    assert.equal(rt.worldCacheable({ ...live, ...off }), false, JSON.stringify(off));
  }
  // an overlay under the cast is part of the world: drawn with it, not again over the cached picture that has it
  assert.equal(rt.overlayPass(false, false), "under");
  assert.equal(rt.overlayPass(false, true), "cached");
  // fireflies / fireworks go over the graded cast every frame
  assert.equal(rt.overlayPass(true, false), "lit");
  assert.equal(rt.overlayPass(true, true), "lit");
});

test("karaoke: subtitles carry the times (captionOf.kara), a song's per lyric; a line without timing none", () => {
  const cap = rt.captionOf({ jaRuby: "お{月|つき}さま", vi: "x", moras: "0.1 0.2 0.3 0.4 0.5" });
  assert.deepEqual(cap.kara, [[0.1], [0.2], [0.4, 0.5]]);
  assert.equal(rt.captionOf({ jaRuby: "あ", vi: "" }).kara, undefined);
  const song = rt.captionOf({
    jaRuby: "x", vi: "", moras: "0.5 0.6 2.1 2.2",
    lyrics: [{ at: 2.0, jaRuby: "まる", vi: "" }, { at: 0.4, jaRuby: "つき", vi: "" }],
  });
  assert.deepEqual(song.lyrics.map((l) => [l.at, l.kara]), [[0.4, [[0.5, 0.6]]], [2.0, [[2.1, 2.2]]]]);
});

test("karaoke: every voiced line of every lesson lights in order, inside its clip", () => {
  const root = path.join(webRoot, "public/stories");
  let lines = 0;
  for (const id of fs.readdirSync(root)) {
    const file = path.join(root, id, "story.json");
    if (!fs.existsSync(file)) continue;
    const story = JSON.parse(fs.readFileSync(file, "utf8"));
    const all = [];
    const visit = (node) => {
      if (Array.isArray(node)) node.forEach(visit);
      else if (node && typeof node === "object") {
        if (typeof node.audioUrl === "string" && node.jaRuby && (node.mouth || node.moras) && !node.lyrics) all.push(node);
        Object.values(node).forEach(visit);
      }
    };
    visit(story.scenes);
    visit(story.reading);
    for (const ln of all) {
      const segs = kara.karaokeOf(ln.jaRuby, ln);
      const where = `${id}/${ln.id}`;
      if (!segs) {
        // a mouth that never opens (a sigh, "…") has no speech to light
        assert.ok(kara.voicedSpans(ln.mouth).length === 0, `${where}: no karaoke`);
        continue;
      }
      const times = segs.flatMap((s) => s.base);
      for (let i = 1; i < times.length; i++) assert.ok(times[i] >= times[i - 1], `${where}: out of order at ${i}`);
      assert.ok(times[0] >= 0 && times[times.length - 1] <= (ln.durationSec ?? Infinity) + 1e-6, `${where}: outside its clip`);
      lines += 1;
    }
  }
  assert.ok(lines > 100, `only ${lines} voiced lines found`);
});

console.log(`\nALL ${passed} ENGINE TESTS PASSED!`);
