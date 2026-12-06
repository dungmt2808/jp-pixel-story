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
const pkgMod = await loadTsModule("src/utils/lessonPackage.ts");
const creditsMod = await loadTsModule("src/utils/credits.ts");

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

// ---- lesson packages (utils/lessonPackage.ts; the Python side is mcp-server/lesson_package.py)
{
  const zlib = await import("node:zlib");
  const crypto = await import("node:crypto");
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  /** a zip like Python's zipfile: entries [name, bytes, deflate?] */
  const makeZip = (entries, { flags = 0 } = {}) => {
    const parts = [], central = [];
    let off = 0;
    for (const [name, data, deflate] of entries) {
      const nm = Buffer.from(name, "utf8"), body = deflate ? zlib.deflateRawSync(data) : Buffer.from(data);
      const crc = zlib.crc32 ? zlib.crc32(data) : 0;
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags | 0x800, 6); lh.writeUInt16LE(deflate ? 8 : 0, 8);
      lh.writeUInt32LE(crc >>> 0, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags | 0x800, 8); ch.writeUInt16LE(deflate ? 8 : 0, 10);
      ch.writeUInt32LE(crc >>> 0, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
      parts.push(lh, nm, body);
      central.push(ch, nm);
      off += 30 + nm.length + body.length;
    }
    const cd = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
    return new Uint8Array(Buffer.concat([...parts, cd, end]));
  };
  const clip = Buffer.concat([Buffer.from("ID3"), crypto.randomBytes(900)]);
  const meta = Buffer.from(JSON.stringify({ frameWidth: 16, frameHeight: 16, frameCount: 2, spritesheet: "spritesheet.png", clips: { idle: [0, 1] } }));
  const png = Buffer.from("\x89PNG fake");
  const story = (extra = {}) => ({
    id: "goi-demo", engine: "cinema", titleJa: "つつむ", voices: { tanu: { speakerId: 3, label: "タヌ (ずんだもん)" } },
    assets: { sprites: { yui: "/stories/goi-demo/assets/sprites/yui/meta.json" } },
    scenes: [{ id: "a", lines: [{ id: "l01", voice: "tanu", jaRuby: "こんにちは", audioUrl: "/stories/goi-demo/audio/l01.mp3" }] }],
    ...extra,
  });
  const pack = (st, { files: extraFiles = {}, tamper = null, manifestPatch = {} } = {}) => {
    const files = {
      "stories/goi-demo/story.json": Buffer.from(JSON.stringify(st)),
      "stories/goi-demo/audio/l01.mp3": clip,
      "stories/goi-demo/assets/sprites/yui/meta.json": meta,
      "stories/goi-demo/assets/sprites/yui/spritesheet.png": png,
      "CREDITS.md": Buffer.from("# credits\n"),
      ...extraFiles,
    };
    const manifest = {
      format: "jp-pixel-lesson", version: 1, id: "goi-demo", story: "stories/goi-demo/story.json",
      catalog: { id: "goi-demo", titleJa: "つつむ", titleVi: "Gói", level: "N5" }, credits: [{ group: "voice", credit: "VOICEVOX:ずんだもん" }],
      files: Object.keys(files).sort().map((p) => ({ path: p, bytes: files[p].length, sha256: sha(files[p]) })),
      ...manifestPatch,
    };
    if (tamper) files[tamper] = Buffer.concat([files[tamper].subarray(0, -1), Buffer.from([files[tamper].at(-1) ^ 1])]);
    return makeZip([["manifest.json", Buffer.from(JSON.stringify(manifest)), true], ...Object.keys(files).sort().map((p) => [p, files[p], p.endsWith(".json") || p.endsWith(".md")])]);
  };
  const rejects = async (zip, re) => {
    try {
      await pkgMod.openLessonPackage(zip, "x.zip");
    } catch (e) {
      assert.ok(e instanceof pkgMod.PackageError, `PackageError, got ${e}`);
      assert.match(e.message, re);
      return;
    }
    assert.fail(`opened, expected ${re}`);
  };

  const opened = await pkgMod.openLessonPackage(pack(story()), "goi-demo.lesson.zip");
  test("lesson package: a zip of the story, its clip, a sprite meta + sheet opens, every file checked", () => {
    assert.equal(opened.manifest.id, "goi-demo");
    assert.equal(opened.story.titleJa, "つつむ");
    assert.equal(opened.files.size, 5);
    assert.deepEqual(Buffer.from(opened.files.get("stories/goi-demo/audio/l01.mp3")), clip);
    const entry = pkgMod.packageCatalogEntry(opened);
    assert.equal(entry.kind, "engine");
    assert.equal(entry.titleVi, "Gói");
    assert.equal(entry.sceneCount, 1);
  });
  await rejects(pack(story(), { tamper: "stories/goi-demo/audio/l01.mp3" }), /sha256/);
  await rejects(pack(story(), { files: { "stories/goi-demo/../../evil.js": Buffer.from("x") } }), /không hợp lệ/);
  await rejects(pack(story({ scenes: [{ id: "a", lines: [{ id: "l01", voice: "tanu", jaRuby: "あ", audioUrl: "/stories/goi-demo/audio/zzz.mp3" }] }] })), /zzz\.mp3/);
  await rejects(pack(story({ assets: { sprites: { yui: "/stories/goi-demo/assets/sprites/yui/meta.json" }, backgrounds: { x: "https://cdn.example/x.png" } } })), /http/);
  await rejects(pack(story(), { manifestPatch: { version: 2 } }), /phiên bản 2/);
  await rejects(pack(story(), { manifestPatch: { format: "other" } }), /manifest\.format/);
  await rejects(pack(story({ id: "khac" })), /khác manifest\.id/);
  {
    // a file the manifest does not list
    const z = pack(story());
    const entries = [];
    const files = await pkgMod.readZip(z);
    for (const [n, d] of files) entries.push([n, Buffer.from(d), false]);
    entries.push(["stories/goi-demo/extra.mp3", Buffer.from("x"), false]);
    await rejects(makeZip(entries), /không có trong manifest/);
    await rejects(makeZip(entries.slice(0, 3), { flags: 1 }), /mã hoá/);
    await rejects(z.subarray(0, z.length - 30), /zip/);
  }
  test("lesson package: sha256 in plain JS (pages on plain http) equals node's", () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 70000]) {
      const b = crypto.randomBytes(n);
      assert.equal(pkgMod.sha256Js(new Uint8Array(b)), sha(b), `${n} bytes`);
    }
  });
  test("lesson package: media a story names (as lesson_package.media_refs) and what metas / rigs load", () => {
    const st = { a: "/stories/x/audio/l01.mp3", b: ["stories/x/assets/bg.png", " /shared/k/s.png "], c: "https://cdn/x.mp3", d: "nope.mp3", e: "/stories/x/a b.mp3" };
    assert.deepEqual(pkgMod.mediaRefs(st), ["shared/k/s.png", "stories/x/assets/bg.png", "stories/x/audio/l01.mp3"]);
    assert.deepEqual(pkgMod.remoteRefs(st), ["https://cdn/x.mp3"]);
    // credits are text, never loaded: a source link ending in .png does not stop a package (PR #12 review)
    const credited = { ...st, source: "https://example.org/scan.png", author: "/stories/x/me.png", scenes: [{ titleCard: { credit: "https://e.org/c.jpg" } }] };
    assert.deepEqual(pkgMod.remoteRefs(credited), ["https://cdn/x.mp3"]);
    assert.deepEqual(pkgMod.mediaRefs(credited), pkgMod.mediaRefs(st));
    const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
    assert.deepEqual(pkgMod.companionFiles("stories/x/s/meta.json", enc({ frameWidth: 8, clips: {}, spritesheet: "sheet.png" })), ["stories/x/s/sheet.png"]);
    assert.deepEqual(pkgMod.companionFiles("stories/x/r/rig.json", enc({ frameWidth: 8, neckRow: 3, body: { image: "b.png" }, head: { sheet: "h.png" } })), ["stories/x/r/b.png", "stories/x/r/h.png"]);
    assert.deepEqual(pkgMod.companionFiles("stories/x/r/rig.json", enc({ frameWidth: 8, clips: {}, spritesheet: "../../evil.png" })), []);
  });
  test("asset overrides: a package's blob URLs stand in for its site paths, then the site again", () => {
    assetUrl.setAssetOverrides(new Map([["stories/goi-demo/audio/l01.mp3", "blob:x/1"]]));
    assert.equal(assetUrl.resolveAssetUrl("/stories/goi-demo/audio/l01.mp3"), "blob:x/1");
    assert.equal(assetUrl.resolveAssetUrl("stories/goi-demo/audio/l01.mp3"), "blob:x/1");
    assert.equal(assetUrl.resolveAssetUrl("./stories/goi-demo/audio/l01.mp3"), "blob:x/1");
    assert.equal(assetUrl.resolveAssetUrl("stories/other/a.mp3"), "./stories/other/a.mp3");
    assetUrl.setAssetOverrides(null);
    assert.equal(assetUrl.resolveAssetUrl("/stories/goi-demo/audio/l01.mp3"), "./stories/goi-demo/audio/l01.mp3");
  });
  test("voice credits: VOICEVOX:<character> per voice, distinct clips, as the package's CREDITS.md (tsukimi)", () => {
    const tsukimi = JSON.parse(fs.readFileSync(path.join(webRoot, "public/stories/tsukimi/story.json"), "utf8"));
    const got = creditsMod.voiceCredits(tsukimi).map((c) => [c.credit, c.roles.join(","), c.lines]);
    assert.deepEqual(got, [
      ["VOICEVOX:春日部つむぎ", "ピヨ", 15],
      ["VOICEVOX:ずんだもん", "タヌ", 7],
      ["VOICEVOX:もち子さん", "ダイフク", 3],
      ["VOICEVOX:青山龍星", "ナレーター", 2],
    ]);
    const unknown = creditsMod.voiceCredits({ voices: { n: { speakerId: 999 } }, scenes: [{ lines: [{ voice: "n", jaRuby: "あ", audioUrl: "/a.mp3" }, { voice: "n", jaRuby: "い" }] }] });
    assert.deepEqual(unknown.map((c) => [c.credit, c.lines]), [["VOICEVOX (speaker 999)", 1]]);
  });

  test("voice credits: a song's singers are credited with its voice (ようびの うた: ずんだもん 3003, もち子さん 3080 sing along)", () => {
    const youbi = JSON.parse(fs.readFileSync(path.join(webRoot, "public/stories/youbi-uta/story.json"), "utf8"));
    const got = creditsMod.voiceCredits(youbi).map((c) => [c.credit, c.roles.join(","), c.speakerIds.join(",")]);
    assert.deepEqual(got, [
      ["VOICEVOX:春日部つむぎ", "ピヨ", "8,3008"],
      ["VOICEVOX:ずんだもん", "タヌ", "3,3003"],
      ["VOICEVOX:青山龍星", "ナレーター", "84"],
      ["VOICEVOX:もち子さん", "ダイフク", "80,3080"],
    ]);
    const only = creditsMod.voiceCredits({
      voices: { a: { speakerId: 8, label: "A" } },
      scenes: [{ lines: [{ voice: "a", speakerLabel: "みんな ♪", jaRuby: "ら", audioUrl: "/s.mp3", lyrics: [{ at: 0, jaRuby: "ら", vi: "la" }], singers: { b: 3080 } }] }],
    });
    assert.deepEqual(only.map((c) => [c.credit, c.roles.join(","), c.lines]), [["VOICEVOX:もち子さん", "b", 1], ["VOICEVOX:春日部つむぎ", "A", 1]]);
  });
}

{
  // the portrait caption keeps a phrase on one line (.ruby-phrase is nowrap there): phrases end at spaces and after
  // 、。！？, and a long one (a sentence without spaces: the JLPT lessons) may wrap inside — kept whole, it ran
  // past the caption's edges and was cut even shrunk to ×0.6
  const rt = await loadTsModule("src/components/RubyText.tsx");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const html = (text) => renderToStaticMarkup(createElement(rt.RubyText, { segments: text, showFurigana: true, phrases: true }));
  const spans = (h) => [...h.matchAll(/<span class="(ruby-phrase[^"]*)">(.*?)<\/span>(?=<span class="ruby-phrase|<wbr|\s|$)/g)].map((m) => [m[1], m[2].replace(/<rt>.*?<\/rt>|<rp>.*?<\/rp>|<[^>]+>/g, "")]);
  test("RubyText phrases: at spaces and after 、。！？; a phrase longer than LONG_PHRASE may wrap", () => {
    assert.deepEqual(spans(html("夜に なりました。お{月|つき}さまが")), [["ruby-phrase", "夜に"], ["ruby-phrase", "なりました。"], ["ruby-phrase", "お月さまが"]]);
    const long = spans(html("ええ、{親切|しんせつ}な{心|こころ}は、いつでも{温|あたた}かい{春|はる}を{運|はこ}んできてくれますね。"));
    assert.deepEqual(long.map((x) => x[1]), ["ええ、", "親切な心は、", "いつでも温かい春を運んできてくれますね。"]);
    assert.deepEqual(long.map((x) => x[0]), ["ruby-phrase", "ruby-phrase", "ruby-phrase long"]);
    assert.ok(rt.LONG_PHRASE >= 10 && rt.LONG_PHRASE <= 16);
    // a break between phrases that touch (no space): <wbr>
    assert.equal((html("ええ、{親切|しんせつ}な{心|こころ}は、いつも").match(/<wbr\/>/g) || []).length, 2);
  });
}

console.log(`\nALL ${passed} FRONTEND TESTS PASSED!`);
