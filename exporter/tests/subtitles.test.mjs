/** Subtitles of a video (lib/subtitles.mjs): cues from the player's voice events, SRT / VTT in three ways. */
import assert from "node:assert/strict";
import { buildCues, captionText, subtitleFiles, toSrt, toVtt } from "../lib/subtitles.mjs";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const ja = [{ t: "お" }, { t: "月見", r: "つきみ" }, { t: "しよう！" }];
const t0 = 1000;
const events = [
  { type: "scene", perfMs: 1000, sceneIdx: 0 },
  { type: "voice", perfMs: 1500, durationSec: 1.6, lineId: "l1", caption: { ja, vi: "Ngắm trăng nhé!", speaker: "タヌ" } },
  { type: "sfx", perfMs: 1600, audioUrl: "/sfx/pop.mp3" },
  // the next line starts 0.3 s after l1 ends: l1's caption is held until just before it, not 0.7 s longer
  { type: "voice", perfMs: 3400, durationSec: 1.0, lineId: "l2", caption: { ja: [{ t: "<<v1:約束>>", r: "やくそく" }], vi: "Hứa nhé." } },
  // a song: one cue per lyric, from its `at` to the next
  { type: "voice", perfMs: 6000, durationSec: 4, lineId: "song", caption: { ja: [{ t: "うた" }], vi: "bài hát", lyrics: [
    { at: 0.5, ja: [{ t: "月", r: "つき" }, { t: "がでた" }], vi: "Trăng lên", speaker: "ピヨ" },
    { at: 2.0, ja: [{ t: "まるい" }], vi: "Tròn" },
  ] } },
];

test("captions read as words, words(kana) and <ruby> — highlights show their words", () => {
  assert.equal(captionText(ja, "plain"), "お月見しよう！");
  assert.equal(captionText(ja, "kana"), "お月見(つきみ)しよう！");
  assert.equal(captionText(ja, "ruby"), "お<ruby>月見<rt>つきみ</rt></ruby>しよう！");
  assert.equal(captionText([{ t: "<<v1:約束>>" }], "plain"), "約束");
});

test("cues follow the voices: held after a line, never into the next; a song is cued by its lyrics", () => {
  const cues = buildCues(events, t0, 12000);
  assert.deepEqual(cues.map((c) => [c.lineId, c.startMs, c.endMs]), [
    ["l1", 500, 2360], // ends at 2100 + hold, cut 40 ms before l2 (2400)
    ["l2", 2400, 4100], // 1.0 s + 0.7 s hold: nothing follows until 5000
    ["song", 5500, 6960], // lyric 1: 0.5 s → 2.0 s into the clip (40 ms before the next lyric)
    ["song", 7000, 9000], // lyric 2 → the clip's end (no hold on a sung line)
  ]);
  assert.equal(cues[2].speaker, "ピヨ");
});

test("SRT and VTT: numbered cues with comma / dot times, ruby and speakers in VTT", () => {
  const cues = buildCues(events, t0, 12000);
  const srt = toSrt(cues, "ja", "plain");
  assert.ok(srt.startsWith("1\n00:00:00,500 --> 00:00:02,360\nお月見しよう！\n"), srt);
  assert.ok(toSrt(cues, "ja", "kana").includes("月(つき)がでた"));
  assert.ok(toSrt(cues, "vi").includes("2\n00:00:02,400 --> 00:00:04,100\nHứa nhé.\n"));
  const vtt = toVtt(cues, "ja");
  assert.ok(vtt.startsWith("WEBVTT\n\n00:00:00.500 --> 00:00:02.360\n<v タヌ>お<ruby>月見<rt>つきみ</rt></ruby>しよう！\n"), vtt);
  assert.deepEqual(Object.keys(subtitleFiles("/x/out/a-9x16.mp4", cues)).map((f) => f.slice(7)),
    ["a-9x16.ja.srt", "a-9x16.ja-kana.srt", "a-9x16.ja.vtt", "a-9x16.vi.srt", "a-9x16.vi.vtt"]);
});

test("karaoke: a caption with mora times gets WebVTT timestamps where each mora starts, inside its cue", () => {
  const kara = [[0.1], [0.25, 0.4], [0.7, 0.8, 0.9, 1.0, 1.1]]; // お / 月見 (つ, み) / しよう！
  const cues = buildCues([{ type: "voice", perfMs: 1500, durationSec: 1.6, lineId: "l1", caption: { ja, vi: "x", kara } }], t0, 9000);
  assert.equal(cues[0].clipMs, 500);
  const vtt = toVtt(cues, "ja");
  // a ruby starts once (月見 at つ); ！ (no mora) shares う's time, so it gets none of its own
  assert.ok(
    vtt.includes(
      "00:00:00.500 --> 00:00:02.800\n<00:00:00.600>お<00:00:00.750><ruby>月見<rt>つきみ</rt></ruby><00:00:01.200>し<00:00:01.300>よ<00:00:01.400>う<00:00:01.500>！\n"
    ),
    vtt
  );
  // nothing at or before the cue's start
  const early = captionText(ja, "ruby", { kara: [[0], [0.25, 0.4], [0.7, 0.8, 0.9, 1.0, 1.1]], clipMs: 500, startMs: 500, endMs: 9000 });
  assert.ok(early.startsWith("お<00:00:00.750>"), early);
  // SRT and the Vietnamese have none
  assert.ok(!toSrt(cues, "ja").includes("<0"));
  assert.ok(!toVtt(cues, "vi").includes("<0"));
  // a time past the cue's end is left out (a player rejects it)
  assert.ok(!captionText(ja, "ruby", { kara: [[0], [5], [9]], clipMs: 0, startMs: 0, endMs: 1000 }).includes("<0"));
});

test("no captions (an old page, a silent lesson): no cues", () => {
  assert.deepEqual(buildCues([{ type: "voice", perfMs: 10, durationSec: 1 }], 0), []);
});

console.log(`\nALL ${passed} SUBTITLE TESTS PASSED!`);
