/** Unit tests for the deterministic exporter's timeline / audio plan (no browser needed). */
import assert from "node:assert/strict";
import {
  buildAudioPlan,
  buildBgmPlan,
  buildLoudnessArgs,
  buildMuxArgs,
  findOverlaps,
  frameStepMs,
  loudnessFilter,
  loudnessPlan,
  parseArgs,
  parseLoudness,
  videoEncodeArgs,
} from "../lib/timeline.mjs";
import { captionWords, compileTimeline, timelineText } from "../lib/lessonTimeline.mjs";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("Running exporter timeline tests...");

test("frameStepMs never drifts: 30 steps at 30 fps sum to exactly 1000 ms", () => {
  let sum = 0;
  for (let i = 0; i < 30; i++) sum += frameStepMs(i, 30);
  assert.equal(sum, 1000);
  let sum24 = 0;
  for (let i = 0; i < 24 * 60; i++) sum24 += frameStepMs(i, 24);
  assert.equal(sum24, 60000);
});

test("buildAudioPlan places clips relative to video frame 0 (perfMs - t0)", () => {
  const events = [
    { type: "scene", perfMs: 1000 },
    { type: "voice", perfMs: 1000, audioUrl: "/s/a.mp3", durationSec: 2.5, lineId: "l1" },
    { type: "voice", perfMs: 3920.4, audioUrl: "/s/b.mp3", durationSec: 1.2, lineId: "l2" },
    { type: "voice", perfMs: 5000, audioUrl: "/s/missing.mp3", durationSec: 1 },
    { type: "voice", perfMs: 6000 }, // line without audio (subtitle only)
  ];
  const { clips, missing } = buildAudioPlan(events, 1000, (u) => (u.includes("missing") ? null : `/abs${u}`));
  assert.deepEqual(
    clips.map((c) => [c.lineId, c.offsetMs, c.durationMs, c.file]),
    [
      ["l1", 0, 2500, "/abs/s/a.mp3"],
      ["l2", 2920, 1200, "/abs/s/b.mp3"],
    ]
  );
  assert.deepEqual(missing, ["/s/missing.mp3"]);
});

test("buildAudioPlan refuses legacy events without perfMs (stage not on shared runtime)", () => {
  assert.throws(() => buildAudioPlan([{ type: "voice", timeMs: 5, audioUrl: "/a.mp3" }], 0, () => "/a"));
});

test("findOverlaps catches the old recorder bug (scenes advancing every ~2.4 s over 9-15 s clips)", () => {
  const oldBug = [
    { lineId: "l01", offsetMs: 7, durationMs: 13845 },
    { lineId: "l02", offsetMs: 3899, durationMs: 9003 },
    { lineId: "l03", offsetMs: 6321, durationMs: 14955 },
  ];
  assert.equal(findOverlaps(oldBug).length, 2);
  const fixed = [
    { lineId: "l01", offsetMs: 0, durationMs: 13845 },
    { lineId: "l02", offsetMs: 15726, durationMs: 9003 },
    { lineId: "l03", offsetMs: 25149, durationMs: 14955 },
  ];
  assert.deepEqual(findOverlaps(fixed), []);
  // MP3 encoder padding (a few ms) is tolerated
  assert.deepEqual(findOverlaps([{ offsetMs: 0, durationMs: 1030 }, { offsetMs: 1000, durationMs: 500 }]), []);
});

test("sound effects join the mix but never count as voices talking over each other", () => {
  const events = [
    { type: "voice", perfMs: 1000, audioUrl: "/v1.mp3", durationSec: 3 },
    { type: "sfx", perfMs: 1010, audioUrl: "/audio/sfx/shock.wav", lineId: "l1" },
    { type: "voice", perfMs: 4500, audioUrl: "/v2.mp3", durationSec: 2 },
  ];
  const { clips } = buildAudioPlan(events, 1000, (u) => `/abs${u}`);
  assert.deepEqual(clips.map((c) => [c.kind, c.offsetMs]), [["voice", 0], ["sfx", 10], ["voice", 3500]]);
  assert.deepEqual(findOverlaps(clips), []);
});

test("buildBgmPlan turns theme changes into back-to-back segments and drops silence", () => {
  const events = [
    { type: "bgm", perfMs: 1000, theme: "default" },
    { type: "voice", perfMs: 1200, audioUrl: "/a.mp3" },
    { type: "bgm", perfMs: 21000, theme: "none" },
    { type: "bgm", perfMs: 31000, theme: "depato_rain" },
  ];
  assert.deepEqual(buildBgmPlan(events, 1000, 60000), [
    { theme: "default", offsetMs: 0, durationMs: 20000 },
    { theme: "depato_rain", offsetMs: 30000, durationMs: 30000 },
  ]);
  assert.deepEqual(buildBgmPlan([], 0, 1000), []);
});

test("buildMuxArgs ducks the BGM under the voices with a side-chain compressor", () => {
  const args = buildMuxArgs("v.mp4", [{ file: "a.mp3", offsetMs: 500 }], "out.mp4", [
    { file: "bgm0.wav", offsetMs: 0, durationMs: 20000 },
  ]);
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.ok(args.includes("bgm0.wav"));
  assert.match(filter, /\[2:a\][^;]*afade=t=in[^;]*afade=t=out:st=19\.600[^;]*\[b0\]/);
  assert.match(filter, /sidechaincompress/);
  assert.match(filter, /\[fg\]\[bgd\]amix=inputs=2[^;]*\[aout\]/);
  // BGM alone (a story without voices) still produces an audio track
  const onlyBgm = buildMuxArgs("v.mp4", [], "o.mp4", [{ file: "b.wav", offsetMs: 0, durationMs: 1000 }]);
  assert.match(onlyBgm[onlyBgm.indexOf("-filter_complex") + 1], /volume=0\.32,apad\[aout\]/);
});

test("buildMuxArgs delays every clip by its offset and pads audio to the video length", () => {
  const args = buildMuxArgs("v.mp4", [
    { file: "a.mp3", offsetMs: 0 },
    { file: "b.mp3", offsetMs: 2920 },
  ], "out.mp4");
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.match(filter, /\[1:a\][^;]*adelay=0\|0\[a0\]/);
  assert.match(filter, /\[2:a\][^;]*adelay=2920\|2920\[a1\]/);
  assert.match(filter, /amix=inputs=2:normalize=0[^;]*apad\[aout\]/);
  assert.ok(args.includes("-shortest"));
  assert.equal(args.at(-1), "out.mp4");
  assert.deepEqual(buildMuxArgs("v.mp4", [], "o.mp4").slice(-6), ["-c:v", "copy", "-an", "-movflags", "+faststart", "o.mp4"]);
  // the sound at 48 kHz, moov first, and no level chain without a loudness plan
  assert.ok(args.includes("+faststart"));
  assert.equal(args[args.indexOf("-ar") + 1], "48000");
  assert.match(filter, /aresample=48000/);
  assert.equal(args[args.indexOf("-map", args.indexOf("-map") + 1) + 1], "[aout]");
});

test("videoEncodeArgs converts to BT.709 limited range and tags the stream so", () => {
  const args = videoEncodeArgs(30, "v.mp4");
  const vf = args[args.indexOf("-vf") + 1];
  assert.match(vf, /^crop=trunc\(iw\/2\)\*2:trunc\(ih\/2\)\*2,/, "even dimensions first (yuv420p)");
  assert.match(vf, /scale=out_color_matrix=bt709:out_range=tv/);
  assert.match(vf, /setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv/);
  for (const [flag, v] of [["-colorspace", "bt709"], ["-color_primaries", "bt709"], ["-color_trc", "bt709"], ["-color_range", "tv"], ["-pix_fmt", "yuv420p"]]) {
    assert.equal(args[args.indexOf(flag) + 1], v, flag);
  }
  assert.equal(args.at(-1), "v.mp4");
});

test("loudnessPlan: one gain to the target, a limiter on the peaks; silence and nothing measured are left alone", () => {
  assert.deepEqual(loudnessPlan({ lufs: -29.3, peakDb: -9.4 }), { gainDb: 13.3, limitDb: -2 });
  assert.deepEqual(loudnessPlan({ lufs: -12 }, { targetLufs: -16 }), { gainDb: -4, limitDb: -2 });
  assert.deepEqual(loudnessPlan({ lufs: -20 }, { targetLufs: -18 }), { gainDb: 2, limitDb: -2 });
  assert.deepEqual(loudnessPlan({ lufs: -65 }).gainDb, 24, "the gain is capped");
  for (const lufs of [null, undefined, -Infinity, NaN, -80]) assert.deepEqual(loudnessPlan({ lufs }), { gainDb: 0, limitDb: null });
  assert.equal(loudnessFilter({ gainDb: 0, limitDb: null }), "");
  assert.equal(loudnessFilter(null), "");
  const f = loudnessFilter({ gainDb: 13.3, limitDb: -2 });
  assert.match(f, /^volume=13\.3dB,alimiter=limit=0\.7943:/);
  assert.match(f, /level=0/, "no auto level: the limiter only catches peaks");
  assert.match(f, /latency=1/, "the look-ahead is compensated: no voice moves");
  const args = buildMuxArgs("v.mp4", [{ file: "a.mp3", offsetMs: 0 }], "o.mp4", [], { loudness: { gainDb: 3, limitDb: -2 } });
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.match(filter, /\[aout\]volume=3dB,alimiter=[^;]*\[alevel\]$/);
  assert.equal(args[args.indexOf("[alevel]") - 1], "-map");
});

test("buildLoudnessArgs measures the same mix over the video's length; parseLoudness reads the ebur128 summary", () => {
  const args = buildLoudnessArgs([{ file: "a.mp3", offsetMs: 250 }], [{ file: "b.wav", offsetMs: 0, durationMs: 4000 }], 4.5);
  const filter = args[args.indexOf("-filter_complex") + 1];
  assert.match(filter, /^\[0:a\][^;]*adelay=250\|250\[a0\]/, "no video input: the first clip is input 0");
  assert.match(filter, /\[1:a\][^;]*\[b0\]/);
  assert.match(filter, /sidechaincompress/);
  assert.match(filter, /\[aout\]atrim=0:4\.500,ebur128=peak=true:framelog=quiet\[m\]$/);
  assert.deepEqual(args.slice(-3), ["-f", "null", "-"]);
  const summary = `[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -29.3 LUFS\n    Threshold: -40.0 LUFS\n\n  Loudness range:\n    LRA:        10.9 LU\n\n  True peak:\n    Peak:       -9.4 dBFS`;
  assert.deepEqual(parseLoudness(summary), { lufs: -29.3, peakDb: -9.4 });
  assert.deepEqual(parseLoudness("    I:         -inf LUFS\n    Peak:       -inf dBFS"), { lufs: -Infinity, peakDb: -Infinity });
  assert.deepEqual(parseLoudness("nothing"), { lufs: null, peakDb: null });
});

test("parseArgs validates fps/width and rejects unknown flags", () => {
  const a = parseArgs(["node", "x", "--story", "s1", "--fps", "24", "--check"]);
  assert.equal(a.story, "s1");
  assert.equal(a.fps, 24);
  assert.equal(a.check, true);
  assert.equal(a.voiceOnly, false);
  assert.equal(parseArgs(["node", "x", "--voice-only"]).voiceOnly, true);
  assert.equal(parseArgs(["node", "x", "--local-fonts"]).localFonts, true);
  assert.equal(parseArgs(["node", "x", "--local-fonts", "--web-fonts"]).localFonts, false);
  assert.equal(a.lufs, -16);
  assert.equal(parseArgs(["node", "x", "--lufs", "-14"]).lufs, -14);
  assert.equal(parseArgs(["node", "x", "--lufs", "off"]).lufs, null);
  assert.throws(() => parseArgs(["node", "x", "--lufs", "0"]), /--lufs/);
  assert.equal(a.verifyFrames, 0);
  assert.equal(parseArgs(["node", "x", "--verify-frames", "4"]).verifyFrames, 4);
  assert.throws(() => parseArgs(["node", "x", "--verify-frames", "-1"]), /--verify-frames/);
  assert.equal(parseArgs(["node", "x", "--public", "/tmp/p"]).publicDir, "/tmp/p");
  assert.equal(parseArgs(["node", "x"]).publicDir, "");
  assert.throws(() => parseArgs(["node", "x", "--fps", "0"]));
  assert.throws(() => parseArgs(["node", "x", "--width", "100"]));
  assert.throws(() => parseArgs(["node", "x", "--bogus"]));
});

test("compileTimeline: scenes, lines (line / game kinds, speaker, words), the game's span, music, lines never played", () => {
  const T0 = 5000;
  const ev = (ms, e) => ({ perfMs: T0 + ms, timeMs: ms, ...e });
  const cap = (ja, speaker) => ({ ja: [{ t: ja.slice(0, 2), r: "x" }, { t: ja.slice(2) }], vi: "vi", ...(speaker ? { speaker } : {}) });
  const outline = {
    scenes: [
      { id: "intro", title: "Chào", lines: ["l01", "l02"], game: null, gameLines: [] },
      { id: "shop", title: "Mua", lines: ["l03", "l09"], game: { type: "drag", hint: "Kéo" }, gameLines: ["l04"] },
    ],
  };
  const events = [
    ev(0, { type: "scene", sceneIdx: 0 }),
    ev(600, { type: "voice", lineId: "l01", durationSec: 1.25, caption: cap("こんにちは", "タヌ") }),
    ev(2300, { type: "voice", lineId: "l02", durationSec: 0.8, caption: cap("はい") }),
    ev(3000, { type: "sfx", lineId: "tip:0" }),
    ev(4000, { type: "scene", sceneIdx: 1 }),
    ev(4500, { type: "voice", lineId: "l03", durationSec: 2, caption: cap("りんごをください", "ミケ") }),
    ev(7000, { type: "phase", phase: "interact", sceneIdx: 1 }),
    ev(9500, { type: "phase", phase: "done" }),
    ev(9600, { type: "voice", lineId: "l04", durationSec: 1, caption: cap("できた") }),
    ev(11000, { type: "done" }),
  ];
  const tl = compileTimeline({ events, t0: T0, outline, lessonSec: 12, bgm: [{ theme: "calm", offsetMs: 0, durationMs: 12000 }] });
  assert.equal(tl.durationSec, 12);
  assert.deepEqual(tl.scenes.map((s) => [s.idx, s.id, s.title, s.start, s.end, s.sec]), [[0, "intro", "Chào", 0, 4, 4], [1, "shop", "Mua", 4, 12, 8]]);
  assert.deepEqual(tl.scenes[0].lines[0], { id: "l01", kind: "line", start: 0.6, sec: 1.25, speaker: "タヌ", ja: "こんにちは", vi: "vi" });
  assert.deepEqual(tl.scenes[1].lines.map((l) => [l.id, l.kind, l.start]), [["l03", "line", 4.5], ["l04", "game", 9.6]]);
  assert.deepEqual(tl.scenes[1].game, { type: "drag", hint: "Kéo", start: 7, end: 9.5, sec: 2.5 });
  assert.equal(tl.scenes[0].game, null);
  assert.deepEqual(tl.bgm, [{ theme: "calm", start: 0, end: 12 }]);
  assert.deepEqual(tl.unplayed, ["shop/l09"], "a line of the outline the player never said");
  const text = timelineText(tl);
  assert.match(text, /^0:12\.0 in 2 scene\(s\)/);
  assert.match(text, /0:04\.0 ▸ scene 1 shop "Mua" — 8\.0 s/);
  assert.match(text, /  0:07\.0 🎮 drag "Kéo" \(2\.5 s\)\n  0:09\.6 l04 \(game\) できた \(1\.0 s\)/, "the game in time order among the lines");
  assert.match(text, /never played: shop\/l09/);
  // a game the lesson ended in: it lasts to the scene's end; no outline: ids of the events, kind "other"
  const open = compileTimeline({ events: events.slice(0, 7), t0: T0, outline: null, lessonSec: 8 });
  assert.equal(open.scenes[1].id, "scene1");
  assert.deepEqual([open.scenes[1].game.end, open.scenes[1].lines[0].kind], [8, "other"]);
  assert.equal(captionWords({ ja: "ふつう" }), "ふつう");
});

console.log(`\nALL ${passed} EXPORTER TIMELINE TESTS PASSED!`);
