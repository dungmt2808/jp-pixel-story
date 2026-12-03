/**
 * Zero-dependency frontend unit tests for ruby.ts & dictation.ts.
 * Uses esbuild (already bundled by Vite) to transpile TS in memory and Node's built-in assert.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return import(dataUrl);
}

const ruby = await loadTsModule("src/utils/ruby.ts");
const dict = await loadTsModule("src/utils/dictation.ts");
const rd = await loadTsModule("src/utils/readingText.ts");
const examTerms = await loadTsModule("src/utils/examTerms.ts");
const furigana = await loadTsModule("src/utils/furigana.ts");
const srsDeck = await loadTsModule("src/utils/srsDeck.ts");
const assetUrl = await loadTsModule("src/utils/assetUrl.ts");
const preview = await loadTsModule("src/utils/studioPreview.ts");
const shared = await loadTsModule("src/utils/sharedLesson.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("Running jp-pixel-story frontend unit tests...");

test("parseRuby parses compact {漢字|かんじ} strings accurately", () => {
  const segs = ruby.parseRuby("{今日|きょう}は{雨|あめ}です。");
  assert.deepEqual(segs, [
    { t: "今日", r: "きょう" },
    { t: "は" },
    { t: "雨", r: "あめ" },
    { t: "です。" },
  ]);
});

test("parseRuby passes through legacy RubySegment[] unchanged", () => {
  const legacy = [{ t: "日本", r: "にほん" }, { t: "の" }];
  assert.deepEqual(ruby.parseRuby(legacy), legacy);
});

test("rubyToPlain & rubyToKana extract exact plain Kanji and Hiragana", () => {
  const input = "{前山|まえやま}ガラス{美術館|びじゅつかん}";
  assert.equal(ruby.rubyToPlain(input), "前山ガラス美術館");
  assert.equal(ruby.rubyToKana(input), "まえやまガラスびじゅつかん");
});

test("gradeJapaneseDictation accepts exact Kanji match with punctuation ignored", () => {
  const res = dict.gradeJapaneseDictation(
    "今日は雨です",
    "今日は、雨です。",
    "きょうは、あめです。"
  );
  assert.equal(res.exactMatch, true);
  assert.equal(res.accuracyPct, 100);
  assert.equal(res.matchedMode, "kanji");
});

test("gradeJapaneseDictation accepts pure Hiragana & Katakana equivalence", () => {
  const res = dict.gradeJapaneseDictation(
    "きょうはあめです",
    "今日は雨です。",
    "きょうはあめです。"
  );
  assert.equal(res.exactMatch, true);
  assert.equal(res.accuracyPct, 100);
  assert.equal(res.matchedMode, "kana");
});

test("gradeJapaneseDictation flags typos and returns <100% accuracy", () => {
  const res = dict.gradeJapaneseDictation(
    "きょうはゆきです",
    "今日は雨です。",
    "きょうはあめです。"
  );
  assert.equal(res.exactMatch, false);
  assert.ok(res.accuracyPct > 50 && res.accuracyPct < 100);
  assert.ok(res.diff.some((d) => d.status === "wrong" || d.status === "missing"));
});

test("gradeJapaneseDictation handles empty input safely", () => {
  const res = dict.gradeJapaneseDictation("   ", "雨です。", "あめです。");
  assert.equal(res.exactMatch, false);
  assert.equal(res.accuracyPct, 0);
});

test("buildProgressiveHint reveals next 3 kana characters incrementally", () => {
  assert.equal(dict.buildProgressiveHint("", "きょうはあめです。"), "きょう");
  assert.equal(dict.buildProgressiveHint("きょう", "きょうはあめです。"), "きょうはあめ");
});

test("splitRubyIntoTiles + shuffleTiles produces deterministic non-trivial phrase tiles", () => {
  const tiles = dict.splitRubyIntoTiles(
    "{先週|せんしゅう}、さくらデパートへ{買|か}い{物|もの}に{行|い}きました。"
  );
  assert.ok(tiles.length >= 3 && tiles.length <= 7);
  const rejoined = tiles.map((t) => t.plain).join("");
  assert.equal(rejoined, "先週さくらデパートへ買い物に行きました");

  const s1 = dict.shuffleTiles(tiles, "sent_01");
  const s2 = dict.shuffleTiles(tiles, "sent_01");
  assert.deepEqual(
    s1.map((t) => t.id),
    s2.map((t) => t.id)
  );
});


const plainOf = (chunk) => chunk.segs.map((s) => s.t).join("");

test("chunkByVocab wraps vocab words and keeps ruby groups whole", () => {
  const vocab = [
    { id: "hanami", word: "お花見" },
    { id: "rainen", word: "来年" },
  ];
  const chunks = rd.chunkByVocab("{来年|らいねん}もお{花見|はなみ}をしたい。", vocab);
  assert.deepEqual(
    chunks.map((c) => [plainOf(c), c.vocabId ?? null]),
    [["来年", "rainen"], ["も", null], ["お花見", "hanami"], ["をしたい。", null]]
  );
  // furigana of the wrapped kanji group survives
  assert.deepEqual(chunks[2].segs, [{ t: "お" }, { t: "花見", r: "はなみ" }]);
  // every character is kept, in order
  assert.equal(chunks.map(plainOf).join(""), "来年もお花見をしたい。");
});

test("chunkByVocab widens a match that cuts a ruby group and prefers the longest spelling", () => {
  // 弁 alone would cut {弁当|べんとう}; the chunk must contain the whole group
  const chunks = rd.chunkByVocab("お{弁当|べんとう}です", [{ id: "ben", word: "弁" }]);
  assert.deepEqual(chunks.map((c) => [plainOf(c), c.vocabId ?? null]), [["お", null], ["弁当", "ben"], ["です", null]]);
  const longest = rd.chunkByVocab("{和食|わしょく}を", [
    { id: "wa", word: "和" },
    { id: "washoku", word: "和食" },
  ]);
  assert.equal(longest[0].vocabId, "washoku");
});

test("vocabNeedles strips notes and tails, adds explicit forms", () => {
  assert.deepEqual(rd.vocabNeedles({ id: "f", word: "風呂 (お湯)" }), ["風呂"]);
  assert.deepEqual(rd.vocabNeedles({ id: "n", word: "なかなか〜ない" }), ["なかなか"]);
  assert.deepEqual(rd.vocabNeedles({ id: "c", word: "違う", forms: ["違って"] }), ["違って", "違う"]);
  const chunks = rd.chunkByVocab("{生活|せいかつ}と{違|ちが}って", [{ id: "c", word: "違う", forms: ["違って"] }]);
  assert.equal(chunks.find((c) => c.vocabId === "c") && plainOf(chunks.find((c) => c.vocabId === "c")), "違って");
});

test("readingChapters falls back to one chapter; chapterImage resolves the scene backdrop", () => {
  const story = {
    scenes: [
      { id: "s1", backdrop: "proc:airport_train" },
      { id: "s2", backdrop: "bg:park" },
    ],
    assets: { backgrounds: { park: "/bg/park.png" }, portraits: {} },
    reading: { sectionTitle: "T", sentences: [{ id: "a" }, { id: "b" }], vocab: [] },
  };
  const [only] = rd.readingChapters(story);
  assert.deepEqual(only.sentenceIds, ["a", "b"]);
  assert.equal(rd.chapterImage(only, story), "/bg/park.png");
  assert.equal(rd.chapterImage({ id: "x", title: "", sentenceIds: [], scene: "s1" }, story), undefined);
  // declared chapters drop unknown sentence ids and empty chapters
  story.reading.chapters = [
    { id: "c1", title: "一", sentenceIds: ["a", "zzz"] },
    { id: "c2", title: "二", sentenceIds: ["nope"] },
  ];
  assert.deepEqual(rd.readingChapters(story).map((c) => [c.id, c.sentenceIds]), [["c1", ["a"]]]);
  assert.equal(rd.sceneIndex(story, "s2"), 1);
  assert.equal(rd.sceneIndex(story, undefined), -1);
});

test("quizScore counts only the first answer of each question", () => {
  const quiz = [{ id: "q1", correctIndex: 1 }, { id: "q2", correctIndex: 0 }, { id: "q3", correctIndex: 2 }];
  assert.deepEqual(rd.quizScore({ q1: 1, q2: 2 }, quiz), { correct: 1, answered: 2, total: 3 });
});

test("extractExamTerm and formatting handle monthly, yearly, mock, and fallback JLPT exams", () => {
  assert.equal(examTerms.extractExamTerm({ id: "a", level: "JLPT N4 · 07/2026", titleJa: "JLPT N4 (07/2026)" }), "07/2026");
  assert.equal(examTerms.extractExamTerm({ id: "b", level: "JLPT N4 · 2018", titleJa: "JLPT N4 (2018)" }), "2018");
  assert.equal(examTerms.extractExamTerm({ id: "c", level: "JLPT N4 · LĐ-01", titleJa: "JLPT N4 (LĐ-01)" }), "LĐ-01");
  assert.equal(examTerms.extractExamTerm({ id: "d", level: "JLPT N4", titleJa: "JLPT N4 模擬 (Extra-02)" }), "Extra-02");
  assert.equal(examTerms.extractExamTerm({ id: "e", level: "JLPT N4", titleJa: "JLPT N4" }), "Khác");

  assert.equal(examTerms.formatExamTermTitle("N4", "07/2026"), "JLPT N4 · Kỳ tháng 07/2026");
  assert.equal(examTerms.formatExamTermTitle("N4", "2018"), "JLPT N4 · Đề năm 2018");
  assert.equal(examTerms.formatExamTermTitle("N4", "LĐ-01"), "JLPT N4 · Đề luyện LĐ-01");
  assert.equal(examTerms.examEyebrow("LĐ-01"), "Đề thi thử");
  assert.equal(examTerms.examEyebrow("2010"), "Đề thi chính thức");
});

test("groupJlptExams separates 2010, 2018, LĐ-01 in real catalog with zero 'Khác' groups and isolates levels", () => {
  const idx = JSON.parse(fs.readFileSync(path.join(webRoot, "public/stories/index.json"), "utf8"));
  const jlptEntries = idx.stories.filter((s) => s.category === "jlpt");
  const groups = examTerms.groupJlptExams(idx.stories);

  assert.equal(groups.some((g) => g.term === "Khác"), false, "no JLPT entry should fall back to Khác");
  assert.equal(groups.reduce((sum, g) => sum + g.items.length, 0), jlptEntries.length);

  for (const term of ["2010", "2018", "LĐ-01"]) {
    const g = groups.find((x) => x.term === term);
    assert.ok(g, `expected group for ${term}`);
    assert.equal(g.items.length, 3, `expected 3 modules for ${term}`);
  }

  const multiLevel = examTerms.groupJlptExams([
    { id: "n4-g", category: "jlpt", level: "JLPT N4 · 07/2025", titleJa: "N4" },
    { id: "n5-g", category: "jlpt", level: "JLPT N5 · 07/2025", titleJa: "N5" },
  ]);
  assert.equal(multiLevel.length, 2);
  assert.notEqual(multiLevel[0].key, multiLevel[1].key);
});

test("Smart Furigana hides N5 kanji readings while keeping N4+ kanji ruby", () => {
  assert.equal(furigana.shouldShowRuby({ t: "先生", r: "せんせい" }, "all"), true);
  assert.equal(furigana.shouldShowRuby({ t: "先生", r: "せんせい" }, "off"), false);
  assert.equal(furigana.shouldShowRuby({ t: "先生", r: "せんせい" }, "smart"), false);
  assert.equal(furigana.shouldShowRuby({ t: "時間", r: "じかん" }, "smart"), false);
  assert.equal(furigana.shouldShowRuby({ t: "約束", r: "やくそく" }, "smart"), true);
  assert.equal(furigana.shouldShowRuby({ t: "図書館", r: "としょかん" }, "smart"), true);
  assert.equal(furigana.shouldShowRuby({ t: "今日", r: "きょう" }, true), true);
  assert.equal(furigana.shouldShowRuby({ t: "は" }, "smart"), false);
  assert.equal(furigana.nextFuriganaMode("all"), "smart");
  assert.equal(furigana.nextFuriganaMode("smart"), "off");
  assert.equal(furigana.nextFuriganaMode("off"), "all");
  assert.equal(furigana.furiganaShortLabel("smart"), "ふ N4+");
});

test("SRS SM-2 deck scheduling, toggle, and Anki TSV export (zero Romaji)", () => {
  const vocab = {
    id: "v1",
    word: "約束",
    reading: "やくそく",
    romaji: "yakusoku",
    level: "N4",
    partOfSpeech: "Danh từ",
    meaningVi: "Lời hứa",
    note: "Ghi chú",
    hanViet: "ƯỚC THÚC",
  };
  const now = 1_700_000_000_000;
  const card = srsDeck.createSrsCard(vocab, { storyId: "hanami", exampleJa: "約束した。", exampleVi: "Đã hứa." }, now);
  assert.equal(card.id, "hanami:v1");
  assert.equal(srsDeck.isCardDue(card, now), true);

  const g1 = srsDeck.reviewSrsCard(card, "good", now);
  assert.equal(g1.reps, 1);
  assert.equal(g1.intervalDays, 1);
  const g2 = srsDeck.reviewSrsCard(g1, "good", now);
  assert.equal(g2.reps, 2);
  assert.equal(g2.intervalDays, 6);
  const again = srsDeck.reviewSrsCard(g2, "again", now);
  assert.equal(again.reps, 0);
  assert.equal(again.intervalDays, 1);
  assert.ok(again.ease >= 1.3 && again.ease < g2.ease);

  const added = srsDeck.toggleSrsCard([], card);
  assert.equal(added.saved, true);
  assert.equal(added.deck.length, 1);
  const removed = srsDeck.toggleSrsCard(added.deck, card);
  assert.equal(removed.saved, false);
  assert.equal(removed.deck.length, 0);

  const tsv = srsDeck.formatAnkiTsv([card]);
  assert.ok(tsv.startsWith("#separator:tab\n#html:false\n"));
  assert.ok(tsv.includes("約束\tやくそく\tƯỚC THÚC\tLời hứa\t約束した。\tĐã hứa.\tjp-pixel-story N4 hanami"));
  assert.equal(tsv.includes("yakusoku"), false, "Anki TSV must never include Romaji");
});

test("resolveAssetUrlWithBase routes heavy story media to CDN when configured", () => {
  assert.equal(assetUrl.resolveAssetUrlWithBase("/stories/demo/audio/l1.mp3", "/jp-pixel-story/"), "/jp-pixel-story/stories/demo/audio/l1.mp3");
  assert.equal(
    assetUrl.resolveAssetUrlWithBase("/stories/demo/audio/l1.mp3", "/jp-pixel-story/", "https://cdn.example.com/media"),
    "https://cdn.example.com/media/stories/demo/audio/l1.mp3"
  );
  assert.equal(
    assetUrl.resolveAssetUrlWithBase("stories/demo/story.json", "/jp-pixel-story/", "https://cdn.example.com/media/"),
    "/jp-pixel-story/stories/demo/story.json"
  );
  assert.equal(
    assetUrl.resolveAssetUrlWithBase("https://other.example/a.mp3", "/", "https://cdn.example.com"),
    "https://other.example/a.mp3"
  );
});

test("studio preview: only inside a frame, only from the same origin or between loopback ports", () => {
  assert.equal(preview.isStudioPreview("?story=tsukimi&preview=studio", true), true);
  assert.equal(preview.isStudioPreview("?story=tsukimi&preview=studio", false), false, "a top-level page never waits");
  assert.equal(preview.isStudioPreview("?story=tsukimi", true), false);
  assert.equal(preview.trustedPreviewOrigin("https://me.github.io", "https://me.github.io"), true);
  assert.equal(preview.trustedPreviewOrigin("http://127.0.0.1:8765", "http://localhost:5173"), true);
  assert.equal(preview.trustedPreviewOrigin("https://evil.example", "https://me.github.io"), false);
  assert.equal(preview.trustedPreviewOrigin("https://evil.example", "http://127.0.0.1:5173"), false);
  assert.equal(preview.trustedPreviewOrigin("null", "http://127.0.0.1:5173"), false);
});

// a lesson sent as a link: タヌ Studio packs it (labs/mascot-motion/lesson.js), the app reads it back
{
  const lessonSrc = fs.readFileSync(path.resolve(webRoot, "../labs/mascot-motion/lesson.js"), "utf8");
  const sandbox = { window: undefined };
  new Function("window", lessonSrc)(sandbox);
  const L = sandbox.MM.Lesson;
  const story = L.newStory({ id: "shared-demo", titleJa: "ともだち", titleVi: "Bạn bè" });
  story.scenes[1].lines[0].audioUrl = "stories/shared-demo/audio/l02-abc.mp3";
  story.scenes[1].lines[1].audioUrl = "https://evil.example/track.mp3";
  story.assets.backgrounds = { yard: "//evil.example/x.png", room: "stories/shared-demo/room.png", up: "../../secret.png" };
  const link = await L.shareUrl("https://example.org/jp/?story=old&mode=reading", story);
  const u = new URL(link);
  const back = await shared.readSharedLesson(u.hash, "shared-demo");
  const wrongId = await shared.readSharedLesson(u.hash, "other");
  const broken = await shared.readSharedLesson("#lesson=AAAA", "shared-demo");
  test("shared lesson link: Studio packs the story into #lesson=, the app plays it; only relative media survive", () => {
    assert.equal(u.searchParams.get("story"), "shared-demo");
    assert.equal(u.searchParams.get("mode"), null);
    assert.ok(back && back.scenes.length === 2 && back.titleJa === "ともだち");
    assert.equal(back.scenes[1].lines[0].audioUrl, "stories/shared-demo/audio/l02-abc.mp3");
    assert.equal(back.scenes[1].lines[1].audioUrl, undefined);
    assert.deepEqual(back.assets.backgrounds, { room: "stories/shared-demo/room.png" });
    assert.equal(wrongId, null);
    assert.equal(broken, null);
    assert.equal(shared.sharedLessonParam("#other=1"), null);
    for (const bad of ["javascript:alert(1)", "data:audio/mp3;base64,AA", "//cdn.x/a.mp3", "a/../../b.mp3", "C:\\x.mp3"]) assert.equal(shared.safeMediaPath(bad), false, bad);
    assert.equal(shared.safeMediaPath("stories/a/audio/l01.mp3"), true);
  });
}

console.log(`\nALL ${passed} FRONTEND TESTS PASSED!`);
