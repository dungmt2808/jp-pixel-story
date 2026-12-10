/** Unit tests for a video's credits (lib/endCredits.mjs): the end card and the description to post with it. */
import assert from "node:assert/strict";
import { creditsSpec, descriptionText, endCreditsMarkup, endCreditsOpacity, hashtags } from "../lib/endCredits.mjs";
import { parseArgs } from "../lib/timeline.mjs";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("Running exporter credits tests...");

const shown = {
  story: "youbi-uta",
  title: "ようびの うた — Bài hát các thứ",
  titleJa: "ようびの うた",
  titleVi: "Bài hát các thứ",
  level: "JLPT N5",
  voices: ["VOICEVOX:春日部つむぎ", "VOICEVOX:ずんだもん"],
  voiceRoles: [{ credit: "VOICEVOX:春日部つむぎ", roles: ["ピヨ"] }, { credit: "VOICEVOX:ずんだもん", roles: ["タヌ", "ナレーター"] }],
  author: "Lớp cô Lan <tác giả>",
  license: "CC BY 4.0",
};

test("the end card names every voice with whom it plays, the author and the licence", () => {
  const spec = creditsSpec(shown);
  assert.equal(spec.title, "ようびの うた");
  assert.equal(spec.subtitle, "Bài hát các thứ · JLPT N5");
  assert.deepEqual(spec.groups.map((g) => g.label), ["Giọng đọc", "Tác giả", "Giấy phép nội dung"]);
  assert.deepEqual(spec.groups[0].rows, [{ main: "VOICEVOX:春日部つむぎ", detail: "ピヨ" }, { main: "VOICEVOX:ずんだもん", detail: "タヌ, ナレーター" }]);
  const { html, css } = endCreditsMarkup(spec, "9:16");
  assert.ok(html.includes('class="jp-endcredits portrait"') && html.includes("opacity:0"));
  assert.ok(html.includes("VOICEVOX:ずんだもん") && html.includes("タヌ, ナレーター"));
  assert.ok(html.includes("Lớp cô Lan &lt;tác giả&gt;"), "text is escaped");
  assert.ok(/\.jp-endcredits\{position:absolute;inset:0;z-index:60/.test(css));
  assert.ok(!endCreditsMarkup(spec, "16:10").html.includes("portrait"));
  // 9:16: centred in the apps' safe box (x 120-888, y 288-1248 of 1080x1920 = 11.1-82.2 x 26.7-115.6 cqw)
  assert.match(css, /\.jp-endcredits\.portrait\{padding:26\.7cqw 17\.8cqw 62\.3cqw 11\.2cqw\}/);
  assert.ok(!endCreditsMarkup(spec, "16:10").css.includes(".jp-endcredits.portrait{padding"));
});

test("a package's credits join the card (not its voices twice); an old page's credits (voices only) still work", () => {
  const pkg = { manifest: { credits: [{ group: "voice", credit: "VOICEVOX:春日部つむぎ" }, { group: "art", credit: "Bé Na", detail: "tranh", license: "CC BY" }], license: { content: "CC BY-SA 4.0" } } };
  const spec = creditsSpec({ titleJa: "x", voices: ["VOICEVOX:もち子さん"] }, pkg);
  assert.deepEqual(spec.groups.map((g) => g.label), ["Giọng đọc", "Hình ảnh", "Giấy phép nội dung"]);
  assert.deepEqual(spec.groups[0].rows, [{ main: "VOICEVOX:もち子さん", detail: "" }]);
  assert.deepEqual(spec.groups[1].rows, [{ main: "Bé Na", detail: "tranh · CC BY" }]);
  assert.equal(spec.groups[2].rows[0].main, "CC BY-SA 4.0");
  assert.deepEqual(creditsSpec(null).groups, []);
});

test("the card fades in over 0.5 s, then holds", () => {
  assert.ok(endCreditsOpacity(0, 30) > 0 && endCreditsOpacity(0, 30) < 0.1);
  assert.equal(endCreditsOpacity(14, 30), 1);
  assert.equal(endCreditsOpacity(100, 30), 1);
  assert.equal(endCreditsOpacity(0, 30, 0), 1);
});

test("the description: title, what it teaches, every credit, hashtags", () => {
  const spec = creditsSpec(shown);
  const text = descriptionText(spec, { about: "Bài học có hát." });
  const lines = text.trim().split("\n");
  assert.equal(lines[0], "ようびの うた — Bài hát các thứ · JLPT N5");
  assert.ok(text.includes("Bài học có hát."));
  assert.ok(text.includes("Giọng đọc: VOICEVOX:春日部つむぎ (ピヨ), VOICEVOX:ずんだもん (タヌ, ナレーター)"));
  assert.ok(text.includes("Giấy phép nội dung: CC BY 4.0"));
  assert.equal(lines.at(-1), "#tiengnhat #hoctiengnhat #JLPTN5 #VOICEVOX");
  assert.deepEqual(hashtags(creditsSpec({ titleJa: "x", level: "N3?" })), ["#tiengnhat", "#hoctiengnhat"]);
});

test("--credits-sec / --no-end-credits", () => {
  assert.equal(parseArgs(["node", "x"]).creditsSec, 4);
  assert.equal(parseArgs(["node", "x", "--credits-sec", "6"]).creditsSec, 6);
  assert.equal(parseArgs(["node", "x", "--no-end-credits"]).creditsSec, 0);
});

console.log(`\nALL ${passed} CREDITS TESTS PASSED!`);
