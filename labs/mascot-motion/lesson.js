/*
 * Lesson (an ES module: `import { Lesson } from "./lesson.js"`): the Studio's lesson tab helpers (pure, no DOM;
 * tests/studio.test.mjs and lesson_cli.mjs import them in Node).
 *
 * quickCheck(story, {codeActions, motions}) is the part of mcp-server/content_validator.py the Studio can run by
 * itself (the website has no Python): the story's shape, unique ids, furigana on every spoken line, ruby in
 * plain-text fields, cue people that are not in the scene, and above all every mascot action a lesson plays
 * against the motions as they are in the Studio NOW (rename or delete a motion and the lessons that use it
 * light up before anything is saved). The full validator runs through studio_server.py (/api/validate).
 */
import { FEET } from "./world.js";
import { SNOW_GROUND } from "./world2.js";

const PERSON_POSES = ["stand", "walk", "run", "sit", "wave", "jump"];
const KANJI = /[一-龯]/;
const RUBY = /\{([^|{}]+)\|([^{}]+)\}/g;
const HAS_RUBY = /\{[^|{}]+\|[^{}]+\}/;

/** action names a motion pack registers: a solo motion by its name, a duet as <name>.A / <name>.B */
function packActions(pack) {
  const out = [];
  for (const [k, v] of Object.entries(pack || {})) {
    if (k.startsWith("_")) continue;
    if (v && typeof v === "object" && v.tracks) for (const role of Object.keys(v.tracks)) out.push(`${k}.${role}`);
    else out.push(k);
  }
  return out;
}

// ---- voice: what a clip says (the same text and voice settings as mcp-server/tts_spec.story_line_spec)
const HIGHLIGHT = /<<[a-z0-9]+:(.*?)>>/g;
const plainOf = (jr) => (typeof jr === "string" ? jr.replace(HIGHLIGHT, "$1").replace(RUBY, "$1") : "");
const noSpace = (t) => String(t).replace(/[\s\u3000]/g, "");
/** the text VOICEVOX reads for a line: ttsText, else jaPlain, else the kanji of ja / jaRuby */
function spokenText(line) {
  if (!isObj(line)) return "";
  const raw = typeof line.ja === "string" ? line.ja : typeof line.jaRuby === "string" ? line.jaRuby : "";
  return line.ttsText || line.jaPlain || plainOf(raw);
}
/** the text of a ruby field: {漢字|かんじ} → 漢字, or the `t` of each {t, r} of the list form */
const rubyText = (raw) => (typeof raw === "string" ? plainOf(raw) : Array.isArray(raw) ? raw.map((x) => (isObj(x) ? String(x.t ?? "") : typeof x === "string" ? x : "")).join("") : "");
/**
 * the words a learner sees for a line: the kanji of ja / jaRuby (what the subtitle shows), else jaPlain, spaces aside
 * (the same as mcp-server/tts_spec.shown_words). jaRuby comes first: a jaRuby edited alone in the JSON is new words.
 */
function shownWords(line) {
  if (!isObj(line)) return "";
  const raw = typeof line.ja === "string" ? line.ja : line.jaRuby;
  return noSpace(rubyText(raw) || (typeof line.jaPlain === "string" ? line.jaPlain : ""));
}
/**
 * ttsFor: the words a line's reading (ttsText) — and the clip made from it — was written for. voicevox_generate_story_audio
 * and the Studio's 🔊 write it with the clip, the Studio when the author types a reading, and a save keeps it when it
 * takes an old clip away: so a reopened lesson still knows the reading is the old sentence's (it used to forget at
 * the first save and play the old clip under new words). null: none recorded (a line voiced before ttsFor existed).
 */
const readingFor = (line) => (isObj(line) && line.ttsText && typeof line.ttsFor === "string" ? noSpace(line.ttsFor) : null);
/**
 * text + voice settings of a line: a clip made for one signature does not fit another. With a ttsText (how VOICEVOX
 * should read the line) the clip reads the ttsText, but it was made FOR the words shown then: new words with the same
 * ttsText are a stale clip too (gongitsune g05 edited to こんにちは。 kept reading the old sentence about ごん).
 * `words`: the words the clip was made for, when they are not the line's words now (ttsFor of story.json on disk).
 */
function voiceSig(line, voices, words) {
  const v = (isObj(voices) && voices[line.voice || "narrator"]) || { speakerId: 13, speedScale: 0.92 };
  const pick = (k, d) => (line[k] ?? v[k] ?? d);
  return JSON.stringify([spokenText(line), pick("speakerId", 13), pick("speedScale", 0.92), pick("pitchScale", 0), pick("intonationScale", 1.12), pick("pauseLengthScale", 1.12), line.ttsText ? (words ?? shownWords(line)) : null]);
}
/**
 * The words of a line changed but its ttsText is still the reading made for the old words: making the voice again
 * would read the old sentence. The author confirms the reading (edits it, or drops it to read the new words) first.
 * Known from ttsFor (story.json), else — a line voiced before ttsFor — from the clip the lesson was opened with.
 */
function oldReading(line, story, baseline) {
  if (!isObj(line) || !line.ttsText) return false;
  const rf = readingFor(line);
  if (rf != null) return rf !== shownWords(line);
  if (!line.audioUrl || !baseline || baseline[line.audioUrl] === undefined) return false;
  let was;
  try { was = JSON.parse(baseline[line.audioUrl]); } catch (e) { return false; }
  return Array.isArray(was) && was[0] === line.ttsText && was[6] != null && was[6] !== shownWords(line);
}
/**
 * audioUrl → the signature it was made for, from the story as it is on disk (taken when a lesson is opened): the
 * line's voice settings, and for a reading the words in its ttsFor (a lesson saved with new words under an old clip
 * is still a stale clip when opened again)
 */
function audioBaseline(story) {
  const out = {};
  if (!isObj(story) || !Array.isArray(story.scenes)) return out;
  for (const sc of story.scenes) {
    if (!isObj(sc)) continue;
    try { for (const { line } of spokenLines(sc)) if (isObj(line) && typeof line.audioUrl === "string" && line.audioUrl) out[line.audioUrl] = voiceSig(line, story.voices, readingFor(line) ?? undefined); } catch (e) { /* broken shape: no baseline */ }
  }
  return out;
}
/** is this line's clip one made for other words or another voice? */
const isStale = (line, story, baseline) => !!(baseline && isObj(line) && line.audioUrl && baseline[line.audioUrl] !== undefined && baseline[line.audioUrl] !== voiceSig(line, story.voices));
/** a line without its clip: held as long as its text needs (what the preview plays and what a save keeps) */
function dropClip(line) {
  delete line.audioUrl; delete line.mouth; delete line.moras; delete line.ttsHash;
  line.durationSec = Math.max(1.5, 0.5 + 0.16 * noSpace(spokenText(line)).length);
}

/**
 * The story the preview plays: a line whose words or voice changed since its clip was made plays WITHOUT that clip
 * (no old voice, no old mouth shapes; it is held as long as its text needs) until voicevox_generate_story_audio
 * makes the new one. Returns {story, stale: ["scene/line", …]}.
 */
function previewStory(story, baseline) {
  const copy = JSON.parse(JSON.stringify(story));
  // the same step as a save (dropStaleClips): a 📦 package or a 🔗 link of a line whose words changed keeps its old
  // reading marked (ttsFor) — without it, the package's story.json opened in the Studio voiced the old sentence
  // under the new words and every check passed
  return { story: copy, stale: dropStaleClips(copy, baseline) };
}
/**
 * Before a save (in place): every clip of other words or another voice comes off its line — story.json never pairs
 * new words with an old clip (the app, a package or an MP4 would play the old sentence). A reading kept from the old
 * words keeps saying so: its ttsFor is set to the words the clip was made for, so the reopened lesson still asks for
 * the reading to be confirmed before a voice is made. Returns ["scene/line", …] of the clips taken off.
 */
function dropStaleClips(story, baseline) {
  const out = [];
  if (!isObj(story) || !Array.isArray(story.scenes)) return out;
  for (const sc of story.scenes) {
    if (!isObj(sc)) continue;
    for (const { where, line } of spokenLines(sc)) {
      if (!isStale(line, story, baseline)) continue;
      if (line.ttsText && readingFor(line) == null) {
        let was = null;
        try { was = JSON.parse(baseline[line.audioUrl]); } catch (e) { was = null; }
        if (Array.isArray(was) && was[0] === line.ttsText && typeof was[6] === "string") line.ttsFor = was[6];
      }
      out.push(`${sc.id}/${line.id || where}`);
      dropClip(line);
    }
  }
  return out;
}
/**
 * A JSON edit of a scene: a line whose ttsText the author changed (or a new line with one) has a reading written for
 * the words it has now (its ttsFor follows), unless the edit set ttsFor itself. `before`: the scene before the edit.
 * A line written with its jaRuby only (a tap spot's line, a doneLine typed in the JSON) gets the jaPlain the form's
 * lines have, and a cast voice its speakerLabel: they were voiced, but saved with a [Schema] warning each.
 */
function confirmEditedReadings(before, after) {
  const old = Object.create(null); // line ids are the author's words ("constructor" is one an object already has)
  if (isObj(before)) for (const { line } of spokenLines(before)) if (isObj(line) && line.id) old[line.id] = line;
  if (!isObj(after)) return after;
  for (const { line } of spokenLines(after)) {
    if (!isObj(line)) continue;
    if (typeof line.jaRuby === "string" && line.jaPlain == null && !rubyProblems(line.jaRuby).some((p) => p.startsWith("dấu"))) line.jaPlain = noSpace(plainOf(line.jaRuby));
    if (line.speakerLabel == null && typeof line.voice === "string" && SPEAKER[line.voice]) line.speakerLabel = SPEAKER[line.voice];
    if (!line.ttsText) { delete line.ttsFor; continue; }
    const b = line.id ? old[line.id] : null;
    if (!b ? line.ttsFor == null : b.ttsText !== line.ttsText && b.ttsFor === line.ttsFor) line.ttsFor = shownWords(line);
  }
  return after;
}

function actionSet(opts, story) {
  return new Set([...(opts.codeActions || []), ...packActions(opts.motions), ...packActions(story && story.mascotMotions)]);
}

/** furigana problems of a {漢字|かんじ} string: kanji left outside a ruby block, broken braces */
function rubyProblems(text) {
  if (typeof text !== "string") return [];
  const out = [];
  const rest = text.replace(RUBY, "");
  if (/[{}|]/.test(rest)) out.push("dấu { | } lẻ");
  const bare = [...rest].filter((c) => KANJI.test(c));
  if (bare.length) out.push(`kanji chưa có furigana: ${[...new Set(bare)].join("")}`);
  return out;
}

/** a list field as typed in JSON: anything that is not a list ({} …) is no list — structureIssues reports it */
const listOf = (v) => (Array.isArray(v) ? v : []);
/** every spoken line of a scene with where it sits: lines, doneLine, stepLines, tap lines, drag item lines */
function spokenLines(sc) {
  const out = [];
  listOf(sc.lines).forEach((l, i) => out.push({ where: `lines[${i}]`, line: l }));
  listOf(isObj(sc.minigame) && sc.minigame.choices).forEach((c, i) => c && c.responseLine && out.push({ where: `minigame.choices[${i}].responseLine`, line: c.responseLine }));
  const inter = isObj(sc.interaction) ? sc.interaction : {};
  if (inter.doneLine) out.push({ where: "interaction.doneLine", line: inter.doneLine });
  listOf(inter.doneLines).forEach((l, i) => l && out.push({ where: `interaction.doneLines[${i}]`, line: l }));
  listOf(inter.spots).forEach((sp, i) => sp && sp.line && out.push({ where: `interaction.spots[${i}].line`, line: sp.line }));
  listOf(inter.items).forEach((it, i) => it && it.line && out.push({ where: `interaction.items[${i}].line`, line: it.line }));
  listOf(inter.stepLines).forEach((l, i) => l && out.push({ where: `interaction.stepLines[${i}]`, line: l }));
  for (const [pid, p] of Object.entries(isObj(sc.people) ? sc.people : {})) if (p && p.onTap && p.onTap.line) out.push({ where: `${pid}.onTap.line`, line: p.onTap.line });
  return out;
}

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const listOfObjs = (v) => Array.isArray(v) && v.every(isObj);
const where = (sc, si) => (isObj(sc) && typeof sc.id === "string" && sc.id ? sc.id : `scenes[${si}]`);

/**
 * The shape of a story before any content check (the same rules as content_validator.story_structure_issues):
 * every list / object the checks walk has the right type, every scene and line has an id. A half-typed edit gives
 * these messages, and quickCheck stops here instead of throwing (a crash used to leave the last green result up).
 */
function structureIssues(story) {
  const out = [];
  if (!isObj(story)) return ["[Cấu trúc] story.json: phải là một object { … }"];
  if (!Array.isArray(story.scenes)) return ["[Cấu trúc] story.json: `scenes` phải là một mảng [ … ]"];
  for (const k of ["assets", "voices", "mascotMotions", "mascotCast"]) if (k in story && !isObj(story[k])) out.push(`[Cấu trúc] story.json: \`${k}\` phải là object`);
  const line = (w, ln, needId) => {
    if (!isObj(ln)) { out.push(`[Cấu trúc] ${w}: một câu phải là object`); return; }
    if (needId && !(typeof ln.id === "string" && ln.id)) out.push(`[Cấu trúc] ${w}.id: thiếu (mỗi câu cần id dạng chuỗi)`);
    if (ln.jaRuby != null && typeof ln.jaRuby !== "string" && !listOfObjs(ln.jaRuby)) out.push(`[Cấu trúc] ${w}.jaRuby: chuỗi {漢字|かんじ} (hoặc mảng {t, r})`);
    for (const k of ["audioUrl", "jaPlain", "vi", "speaker"]) if (ln[k] != null && typeof ln[k] !== "string") out.push(`[Cấu trúc] ${w}.${k}: phải là chuỗi`);
  };
  story.scenes.forEach((sc, si) => {
    const w = where(sc, si);
    if (!isObj(sc)) { out.push(`[Cấu trúc] scenes[${si}]: một cảnh phải là object`); return; }
    if (!(typeof sc.id === "string" && sc.id)) out.push(`[Cấu trúc] ${w}.id: thiếu (mỗi cảnh cần id dạng chuỗi)`);
    if (sc.lines != null) {
      if (!Array.isArray(sc.lines)) out.push(`[Cấu trúc] ${w}/lines: phải là mảng [ … ]`);
      else sc.lines.forEach((ln, li) => line(`${w}/lines[${li}]`, ln, true));
    }
    for (const [k, kind] of [["people", "o"], ["cast", "o"], ["titleCard", "o"], ["interaction", "o"], ["minigame", "o"], ["cues", "a"], ["labels", "a"], ["overlays", "a"]]) {
      if (sc[k] != null && (kind === "o" ? !isObj(sc[k]) : !Array.isArray(sc[k]))) out.push(`[Cấu trúc] ${w}/${k}: phải là ${kind === "o" ? "object" : "mảng"}`);
    }
    if (sc.stamp != null && typeof sc.stamp !== "string" && !isObj(sc.stamp)) out.push(`[Cấu trúc] ${w}/stamp: chuỗi hoặc object`);
    if (sc.summary != null && typeof sc.summary !== "string") out.push(`[Cấu trúc] ${w}/summary: phải là chuỗi`);
    if (Array.isArray(sc.labels) && !listOfObjs(sc.labels)) out.push(`[Cấu trúc] ${w}/labels: mỗi nhãn phải là object`);
    if (isObj(sc.people)) for (const [pid, pd] of Object.entries(sc.people)) {
      if (!isObj(pd)) { out.push(`[Cấu trúc] ${w}/people.${pid}: phải là object`); continue; }
      if (pd.onTap != null && !isObj(pd.onTap)) out.push(`[Cấu trúc] ${w}/people.${pid}.onTap: phải là object`);
      else if (pd.onTap && pd.onTap.line != null) line(`${w}/people.${pid}.onTap.line`, pd.onTap.line, false);
    }
    if (Array.isArray(sc.cues)) sc.cues.forEach((cue, ci) => {
      if (!isObj(cue)) out.push(`[Cấu trúc] ${w}/cues[${ci}]: phải là object`);
      else if (cue.people != null && !listOfObjs(cue.people)) out.push(`[Cấu trúc] ${w}/cues[${ci}].people: mảng các object {who, …}`);
    });
    const inter = sc.interaction;
    if (isObj(inter)) {
      for (const k of ["items", "spots"]) if (inter[k] != null && !listOfObjs(inter[k])) out.push(`[Cấu trúc] ${w}/interaction.${k}: mảng các object`);
      for (const k of ["doneLines", "stepLines"]) if (inter[k] != null && !Array.isArray(inter[k])) out.push(`[Cấu trúc] ${w}/interaction.${k}: phải là mảng`);
      for (const k of ["hold", "slide", "turn", "pump"]) if (inter[k] != null && !isObj(inter[k])) out.push(`[Cấu trúc] ${w}/interaction.${k}: phải là object`);
      if (inter.doneLine != null) line(`${w}/interaction.doneLine`, inter.doneLine, false);
    }
    const mg = sc.minigame;
    if (isObj(mg) && mg.choices != null) {
      if (!listOfObjs(mg.choices)) out.push(`[Cấu trúc] ${w}/minigame.choices: mảng các object`);
      else mg.choices.forEach((ch, ci) => {
        if (!(typeof ch.id === "string" && ch.id)) out.push(`[Cấu trúc] ${w}/minigame.choices[${ci}].id: thiếu (mỗi lựa chọn cần id dạng chuỗi)`);
        if (ch.responseLine != null) line(`${w}/minigame.choices[${ci}].responseLine`, ch.responseLine, false);
      });
    }
  });
  return out;
}

/** quickCheck that never throws: a crash it did not foresee is an issue too (never a stale green result) */
function quickCheck(story, opts = {}) {
  try {
    const structure = structureIssues(story);
    if (structure.length) return { ok: false, issues: structure, warnings: [] };
    return contentCheck(story, opts);
  } catch (e) {
    return { ok: false, issues: [`[Kiểm tra] lỗi khi kiểm tra: ${(e && e.message) || e} — dạng story này kiểm tra nhanh chưa biết; sửa JSON hoặc báo lại`], warnings: [] };
  }
}

function contentCheck(story, opts) {
  const issues = [], warnings = [];
  const actions = actionSet(opts, story);
  const sceneIds = new Set(), lineIds = new Set();
  const near = (a) => [...actions].filter((n) => n.split(".")[0].slice(0, 3) === String(a).slice(0, 3)).sort().slice(0, 5);
  // opts.mascots: the characters the studio knows (cast + guests); a lesson's own guests travel in story.mascotCast
  const ownGuests = isObj(story.mascotCast) && isObj(story.mascotCast.guests) ? Object.keys(story.mascotCast.guests) : [];
  const mascots = Array.isArray(opts.mascots) ? new Set([...opts.mascots, ...ownGuests]) : null;
  const action = (where, a) => {
    if (!a || actions.has(a) || PERSON_POSES.includes(a)) return;
    const n = near(a);
    issues.push(`[Mascot Action] ${where}: '${a}' không có (động tác code, motions.json hay story.mascotMotions)${n.length ? `; gần giống: ${n.join(", ")}` : ""}`);
  };
  story.scenes.forEach((sc, si) => {
    const sid = (sc && sc.id) || `#${si}`;
    if (!sc || typeof sc !== "object") { issues.push(`[Scene] #${si}: không phải object`); return; }
    if (!sc.id) issues.push(`[Scene] #${si}: thiếu id`);
    else if (sceneIds.has(sc.id)) issues.push(`[Scene] ${sc.id}: id trùng`);
    sceneIds.add(sc.id);
    for (const { where, line } of spokenLines(sc)) {
      if (!line || typeof line !== "object") { issues.push(`[Line] ${sid}/${where}: không phải object`); continue; }
      if (where.startsWith("lines[")) {
        if (!line.id) issues.push(`[Line] ${sid}/${where}: thiếu id`);
        else if (lineIds.has(line.id)) issues.push(`[Line] ${sid}/${line.id}: id câu trùng`);
        if (line.id) lineIds.add(line.id);
      }
      for (const p of rubyProblems(line.jaRuby)) issues.push(`[Furigana] ${sid}/${line.id || where}: ${p}`);
      // jaPlain is the text of jaRuby, with a ttsText too (the dictation grades against it; without one the voice reads
      // it): a jaRuby edited alone would keep the old words there (and in the clip and its ttsHash)
      if (typeof line.jaRuby === "string" && typeof line.jaPlain === "string" && noSpace(plainOf(line.jaRuby)) !== noSpace(line.jaPlain)) {
        issues.push(`[jaPlain] ${sid}/${line.id || where}: jaPlain "${line.jaPlain}" không khớp jaRuby "${plainOf(line.jaRuby)}" — ${line.ttsText ? "bài Nghe chép chấm theo jaPlain" : "giọng đọc theo jaPlain"}, sửa cả hai`);
      }
      if (line.ttsFor != null && typeof line.ttsFor !== "string") issues.push(`[Cấu trúc] ${sid}/${line.id || where}.ttsFor: phải là chuỗi (chữ của câu khi tạo cách đọc / giọng)`);
      if (!noSpace(spokenText(line))) issues.push(`[Câu trống] ${sid}/${line.id || where}: chưa có chữ tiếng Nhật`);
      if (line.voice && isObj(story.voices) && !story.voices[line.voice]) issues.push(`[Voice] ${sid}/${line.id || where}: giọng '${line.voice}' không có trong story.voices`);
      if (oldReading(line, story, opts.audioBaseline)) {
        issues.push(`[ttsText] ${sid}/${line.id || where}: chữ đã đổi nhưng ttsText "${line.ttsText}" vẫn là cách đọc của câu cũ — sửa cách đọc (hoặc bỏ để đọc theo chữ mới) rồi tạo giọng lại (xem thử: phát không tiếng)`);
      } else if (!line.audioUrl) {
        // opts.audioLater (lesson_cli, the MCP tools): the lines without a voice are listed once, as needsVoice
        if (!opts.audioLater) warnings.push(`[Audio] ${sid}/${line.id || where}: chưa có giọng (nút 🔊 — lesson_voice qua MCP)`);
      }
      else if (isStale(line, story, opts.audioBaseline)) {
        issues.push(`[Audio cũ] ${sid}/${line.id || where}: chữ hoặc giọng đã đổi, ${line.audioUrl} vẫn đọc câu cũ — tạo lại giọng: nút 🔊 (lesson_voice qua MCP) (xem thử: phát không tiếng)`);
      }
    }
    // a card's / spot's word is drawn with furigana like a line: a bare 鳥居 passed here and the validator refused the save
    const inter = isObj(sc.interaction) ? sc.interaction : null;
    if (inter) [...(Array.isArray(inter.items) ? inter.items : []), ...(Array.isArray(inter.spots) ? inter.spots : [])].forEach((it, k) => {
      if (isObj(it) && typeof it.label === "string") for (const p of rubyProblems(it.label)) issues.push(`[Furigana] ${sid}/interaction ${it.id || k}.label: ${p}`);
    });
    for (const [a, b] of dragClashes(sc)) issues.push(`[Drag Clash] ${sid}: '${a}' và '${b}' cách nhau ≤ 18 px — bấm vào sẽ nhặt nhầm món; để xa nhau hơn`);
    if (typeof sc.stamp === "string" && HAS_RUBY.test(sc.stamp)) issues.push(`[Raw Ruby] ${sid}.stamp: trường chữ thường, viết không có {…|…}`);
    for (const fld of ["subtitle", "credit"]) {
      const v = sc.titleCard && sc.titleCard[fld];
      if (typeof v === "string" && HAS_RUBY.test(v)) issues.push(`[Raw Ruby] ${sid}.titleCard.${fld}: trường chữ thường, viết không có {…|…}`);
    }
    const people = sc.people || {};
    for (const [pid, p] of Object.entries(people)) {
      if (!p || !String(p.kind || "").startsWith("mascot:")) continue;
      const key = String(p.kind).slice(7);
      if (mascots && !mascots.has(key)) issues.push(`[Unknown Mascot] ${sid}/${pid}: nhân vật '${key}' không có (dàn chính, khách ở tab Nhân vật hay story.mascotCast) — khách bị xoá / đổi mã?`);
      action(`${sid}/${pid}.pose`, p.pose);
      if (p.onTap) { action(`${sid}/${pid}.onTap.do`, p.onTap.do); action(`${sid}/${pid}.onTap.over`, p.onTap.over); }
    }
    (sc.cues || []).forEach((cue, ci) => {
      const nLines = Array.isArray(sc.lines) ? sc.lines.length : 0;
      // a song line's dancers sway in its time: sing_sway is 120 BPM in 4/4, a 132 BPM waltz bounced off the beat
      const sung = cue && Number.isInteger(cue.line) && Array.isArray(sc.lines) && isObj(sc.lines[cue.line]) && isObj(sc.lines[cue.line].songScore) ? sc.lines[cue.line] : null;
      const want = sung ? songDanceName(sung.songScore) : null;
      if (want) for (const mv of (cue && cue.people) || []) {
        if (isObj(mv) && typeof mv.do === "string" && /^sing_sway/.test(mv.do) && mv.do !== want) warnings.push(`[Dance] ${sid}/${sung.id}: ${mv.who} nhún '${mv.do}' nhưng bài hát ${sung.songScore.bpm} BPM ${sung.songScore.time || "4/4"} — dùng '${want}' (lesson_song / ♪ Bài hát tạo nó)`);
      }
      if (cue && Number.isInteger(cue.line) && !(cue.line >= 0 && cue.line < nLines)) issues.push(`[Bad Cue] ${sid}/cues[${ci}]: câu ${cue.line} không có (cảnh có ${nLines} câu) — không bao giờ chạy`);
      for (const mv of (cue && cue.people) || []) {
        if (!mv || !mv.who) continue;
        if (!people[mv.who]) { issues.push(`[Cue] ${sid}/cues[${ci}]: '${mv.who}' không có trong scene.people`); continue; }
        if (!String(people[mv.who].kind || "").startsWith("mascot:")) continue;
        for (const fld of ["do", "pose", "then", "over"]) if (!(fld === "then" && mv[fld] === "exit")) action(`${sid}/cues[${ci}] ${mv.who}.${fld}`, mv[fld]);
      }
    });
    for (const [side, actor] of Object.entries(sc.cast || {})) {
      if (actor && typeof actor === "object" && actor.mascot && actor.mascot !== "stackchan") action(`${sid}/cast.${side}.mascotAction`, actor.mascotAction);
    }
  });
  return { ok: !issues.length, issues, warnings };
}

/** a one-line summary of a scene for the list */
function sceneInfo(sc) {
  if (!sc || typeof sc !== "object") return "";
  const parts = [`${Array.isArray(sc.lines) ? sc.lines.length : 0} câu`];
  const people = isObj(sc.people) ? Object.keys(sc.people) : [];
  if (people.length) parts.push(people.join(", "));
  if (sc.interaction && sc.interaction.type) parts.push(`⚑ ${sc.interaction.type}`);
  return parts.join(" · ");
}

/** which scene a message is about (by "<scene id>/", "<scene id>.", "scenes[3]" or "#3" at its start, after the [Tag]) */
function sceneOf(msg, story) {
  const m = /^\[[^\]]+\]\s+([^/.:\s]+)/.exec(msg);
  if (!m || !story || !Array.isArray(story.scenes)) return -1;
  const at = /^(?:scenes\[(\d+)\]|#(\d+))$/.exec(m[1]);
  if (at) { const i = Number(at[1] ?? at[2]); return i < story.scenes.length ? i : -1; }
  return story.scenes.findIndex((sc) => sc && sc.id === m[1]);
}

/** offset of the first JSON syntax error in `text` (browsers do not always say where), or -1 */
function jsonErrorAt(text) {
  let i = 0;
  const ws = () => { while (i < text.length && " \t\n\r".includes(text[i])) i++; };
  const fail = () => { throw i; };
  const str = () => {
    if (text[i] !== '"') fail();
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\\") i++;
      else if (text[i] < " ") fail();
      i++;
    }
    if (i >= text.length) fail();
    i++;
  };
  const val = () => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++; ws();
      if (text[i] === "}") { i++; return; }
      for (;;) { ws(); str(); ws(); if (text[i] !== ":") fail(); i++; val(); ws(); if (text[i] === ",") { i++; continue; } if (text[i] === "}") { i++; return; } fail(); }
    }
    if (c === "[") {
      i++; ws();
      if (text[i] === "]") { i++; return; }
      for (;;) { val(); ws(); if (text[i] === ",") { i++; continue; } if (text[i] === "]") { i++; return; } fail(); }
    }
    if (c === '"') return str();
    const m = /^(-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
    if (!m) fail();
    i += m[0].length;
  };
  try { val(); ws(); return i < text.length ? i : -1; } catch (at) { return typeof at === "number" ? at : 0; }
}

/** JSON.parse with the line and column of the error, for the editor */
function parseScene(text) {
  let v;
  try { v = JSON.parse(text); } catch (e) {
    const msg = String(e.message || e).replace(/ at position \d+.*$/, "").replace(/, (\.\.\.)?".*" is not valid JSON$/, "").replace(/^JSON\.parse: /, "");
    const at = jsonErrorAt(text);
    if (at < 0) return { error: `JSON lỗi: ${msg}` };
    const before = text.slice(0, at);
    const line = before.split("\n").length, col = at - before.lastIndexOf("\n");
    return { error: `JSON lỗi ở dòng ${line}, cột ${col}: ${msg}` };
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "một cảnh là một object { … }" };
  return { scene: v };
}

/** short stable hash of a string (FNV-1a, 32 bit, hex): tells a draft which version of story.json it started from */
function hashText(text) {
  let h = 0x811c9dc5;
  const s = String(text);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** JSON paths where `a` and `b` differ (scenes[1].lines[0].jaRuby, …), at most `limit`: what a conflict is about */
function diffPaths(a, b, limit = 12) {
  const out = [];
  const walk = (x, y, path) => {
    if (out.length >= limit) return;
    if (x === y) return;
    const ox = x && typeof x === "object", oy = y && typeof y === "object";
    if (!ox || !oy || Array.isArray(x) !== Array.isArray(y)) { out.push(path || "(gốc)"); return; }
    const key = (k) => (Array.isArray(x) ? `${path}[${k}]` : path ? `${path}.${k}` : k);
    const keys = Array.isArray(x) ? [...Array(Math.max(x.length, y.length)).keys()] : [...new Set([...Object.keys(x), ...Object.keys(y)])];
    for (const k of keys) {
      if (out.length >= limit) return;
      // a scene is named by its id, not only its index: "scenes[1 engawa_count].lines[0].jaRuby"
      const sub = path === "scenes" && Array.isArray(x) ? `scenes[${k}${(x[k] && x[k].id) || (y[k] && y[k].id) ? " " + ((x[k] && x[k].id) || y[k].id) : ""}]` : key(k);
      if (!(k in x) || !(k in y)) out.push(sub);
      else walk(x[k], y[k], sub);
    }
  };
  walk(a, b, "");
  return out;
}

// ---- a new lesson from the template: two scenes (a title over ころころ村, then タヌ and ピヨ talking), the
// voices of the mascot cast, an empty reading page. Everything a lesson needs to play, check and be saved.
const LESSON_ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const VOICES = {
  narr: { label: "ナレーター (青山龍星)", speakerId: 84, speedScale: 1.0, pitchScale: 0.0, intonationScale: 1.05, pauseLengthScale: 1.08 },
  tanu: { label: "タヌ (ずんだもん)", speakerId: 3, speedScale: 1.0, pitchScale: 0.0, intonationScale: 1.15, pauseLengthScale: 1.08 },
  piyo: { label: "ピヨ (春日部つむぎ)", speakerId: 8, speedScale: 1.05, pitchScale: 0.02, intonationScale: 1.2, pauseLengthScale: 1.08 },
  daifuku: { label: "ダイフク (もち子さん)", speakerId: 80, speedScale: 1.2, pitchScale: 0.0, intonationScale: 1.1, pauseLengthScale: 1.08 },
  // the rest of the cast speaks too (a stall keeper, the crane of a folk tale): before, only the three mascots had a
  // voice, and a line of ネコ座長 could not be written at all
  neko: { label: "ネコ座長 (猫使アル)", speakerId: 56, speedScale: 1.0, pitchScale: 0.0, intonationScale: 1.15, pauseLengthScale: 1.08 },
  tsuru: { label: "つる (冥鳴ひまり)", speakerId: 14, speedScale: 0.95, pitchScale: 0.0, intonationScale: 1.1, pauseLengthScale: 1.1 },
};
const SPEAKER = { narr: "ナレーター", tanu: "タヌ", piyo: "ピヨ", daifuku: "ダイフク", neko: "ネコ座長", tsuru: "つる" };
/** the name a caption shows for a voice: the cast's own, else the `name` a lesson voice was given (add_voice) */
const speakerName = (story, voice) => SPEAKER[voice] || (isObj(story) && isObj(story.voices) && isObj(story.voices[voice]) && story.voices[voice].name) || voice;
const MASCOT_Y = { tanu: 174, piyo: 176, daifuku: 178 };

/** a line object: jaPlain is the text of jaRuby (what VOICEVOX reads) */
function makeLine(id, voice, jaRuby, vi) {
  return { id, voice, speakerLabel: SPEAKER[voice] || voice, jaPlain: noSpace(plainOf(jaRuby)), jaRuby, vi };
}

function newStory({ id, titleJa, titleVi, level = "JLPT N5" }) {
  if (!LESSON_ID.test(id || "")) throw new Error("id: 2-41 ký tự a-z 0-9 -, bắt đầu bằng chữ hoặc số");
  level = levelOf(level);
  // the title card shows furigana ({一日|いちにち}のあいさつ); the catalog and the reader take the plain words. Bare
  // kanji made a lesson the validator refused at its first save ([Missing Furigana] intro/titleCard)
  const titleRuby = String(titleJa || "").trim() || "はじめまして";
  const bad = rubyProblems(titleRuby);
  if (bad.length) throw new Error(`tên bài: ${bad.join("; ")} — viết {漢字|かんじ}, ví dụ {一日|いちにち}のあいさつ`);
  const title = plainOf(titleRuby);
  const vi = String(titleVi || "").trim() || "Bài mới";
  const village = { cam: 430, tod: 0.25 };
  const mascot = (who, x, face, seed) => ({ kind: `mascot:${who}`, x, y: MASCOT_Y[who] || 176, scale: 1.4, face, pose: "idle", seed });
  return {
    id, engine: "cinema", series: "タヌ Studio", titleJa: title, titleVi: vi, level, author: "タヌ Studio", palette: "tsukimi",
    voices: JSON.parse(JSON.stringify(VOICES)),
    assets: { backgrounds: {}, portraits: {}, items: {} },
    cast: {},
    characterCard: { nameJa: "タヌ・ピヨ", subtitle: "ころころ{村|むら}の なかよし", facts: [] },
    scenes: [
      { id: "intro", type: "cinema_intro", backdrop: "set:village", actors: [], set: { ...village },
        titleCard: { title: titleRuby, subtitle: vi, credit: `タヌ劇場 · ${level.replace("JLPT ", "")}` }, actionLabel: "BẮT ĐẦU",
        lines: [makeLine("l01", "narr", "{今日|きょう}は いい {天気|てんき}です。", "Hôm nay trời đẹp.")] },
      { id: "talk", type: "cinema_dialogue", backdrop: "set:village", actors: [], set: { ...village },
        people: { tanu: mascot("tanu", 120, "right", 0.2), piyo: mascot("piyo", 200, "left", 1.1) },
        cues: [{ line: 0, people: [{ who: "tanu", do: "wave" }] }],
        lines: [makeLine("l02", "tanu", "こんにちは、ピヨ！", "Chào Piyo!"), makeLine("l03", "piyo", "こんにちは、タヌ！", "Chào Tanu!")] },
    ],
    reading: { sectionTitle: title, subtitle: `Bài đọc · ${vi}`, sentences: [], vocab: [], grammar: [], quiz: [] },
  };
}

const LEVELS = ["JLPT N5", "JLPT N4", "JLPT N3", "JLPT N2", "JLPT N1"];
/** 'JLPT N4' (also 'N4', 'jlpt n4'), or an error naming the five */
function levelOf(v) {
  const lv = String(v || "").trim().toUpperCase().replace(/^N([1-5])$/, "JLPT N$1").replace(/^JLPT\s*N/, "JLPT N");
  if (!LEVELS.includes(lv)) throw new Error(`trình độ: một trong ${LEVELS.join(", ")}`);
  return lv;
}
/**
 * The lesson's name and level, and what shows them: the intro's title card (title with furigana, subtitle, the
 * `タヌ劇場 · N5` credit newStory wrote) and the reader's heading follow when they still showed the old values.
 * A lesson made as N5 kept `タヌ劇場 · N5` on its title card after its level changed (Studio had no field for it).
 * {titleJa?: '{雪|ゆき}の…' | plain, titleVi?, level?: 'JLPT N4'} → the fields changed
 */
function setStoryInfo(story, info = {}) {
  const changed = [];
  const card = isObj(story.scenes && story.scenes[0]) && isObj(story.scenes[0].titleCard) ? story.scenes[0].titleCard : null;
  const reading = isObj(story.reading) ? story.reading : null;
  if (typeof info.titleJa === "string") {
    const ruby = info.titleJa.trim();
    if (!ruby) throw new Error("tên bài (日本語) trống");
    // with furigana: checked, the card shows it; plain words (the catalog's own) leave the card as it is
    const withRuby = ruby.includes("{");
    const bad = withRuby ? rubyProblems(ruby) : [];
    if (bad.length) throw new Error(`tên bài: ${bad.join("; ")} — viết {漢字|かんじ}, ví dụ {一日|いちにち}のあいさつ`);
    const old = story.titleJa;
    story.titleJa = plainOf(ruby);
    if (withRuby && card && plainOf(String(card.title || "")) === old) card.title = ruby;
    if (reading && reading.sectionTitle === old) reading.sectionTitle = story.titleJa;
    changed.push("titleJa");
  }
  if (typeof info.titleVi === "string") {
    const vi = info.titleVi.trim();
    if (!vi) throw new Error("tên bài (Việt) trống");
    const old = story.titleVi;
    story.titleVi = vi;
    if (card && card.subtitle === old) card.subtitle = vi;
    if (reading && reading.subtitle === `Bài đọc · ${old}`) reading.subtitle = `Bài đọc · ${vi}`;
    changed.push("titleVi");
  }
  if (typeof info.level === "string") {
    const lv = levelOf(info.level);
    const old = String(story.level || "");
    story.level = lv;
    const short = (l) => l.replace(/^JLPT /, "");
    if (card && typeof card.credit === "string" && old && card.credit.endsWith(` · ${short(old)}`))
      card.credit = card.credit.slice(0, -short(old).length) + short(lv);
    changed.push("level");
  }
  return changed;
}

/** a vocab item's spellings the reader looks for (web/src/utils/readingText.ts vocabNeedles) */
function vocabNeedles(v) {
  const base = String((isObj(v) && v.word) || "").replace(/\s*[(（][^)）]*[)）]\s*/g, "").split(/[〜~]/)[0].trim();
  return [...new Set([...listOf(isObj(v) && v.forms).filter((f) => typeof f === "string" && f), base].filter(Boolean))];
}
const READING_CLIP = ["ttsText", "audioUrl", "durationSec", "ttsHash", "mouth", "moras"];
/**
 * The reader (Bài đọc) made from the lesson's own spoken lines, with their clips: a sentence per line (games' lines
 * too; songs and `skip` left out), a chapter per scene. vocab / grammar / quiz are given (or kept from the reader
 * before); each sentence lights the vocab it says. Before this a Studio lesson had an empty reader and an agent copied
 * every line's audio, mouth and moras into story.reading by hand.
 * opts: {skip?: [line ids], titles?: {<scene id>: '{漢字|かんじ}…' | {title, titleVi}}, vocab?, grammar?, quiz?}
 */
function readingFromLines(story, opts = {}) {
  const skip = new Set(listOf(opts.skip));
  const titles = isObj(opts.titles) ? opts.titles : {};
  const old = isObj(story.reading) ? story.reading : {};
  const vocab = Array.isArray(opts.vocab) ? opts.vocab : listOf(old.vocab);
  const sentences = [], chapters = [], unvoiced = [];
  for (const sc of listOf(story.scenes)) {
    if (!isObj(sc)) continue;
    const ids = [];
    for (const { line } of spokenLines(sc)) {
      if (!isObj(line) || skip.has(line.id) || line.lyrics || line.songScore) continue;
      const ruby = typeof line.jaRuby === "string" ? line.jaRuby.trim() : "";
      if (!ruby) continue;
      const sent = { id: `r${String(sentences.length + 1).padStart(2, "0")}`, voice: line.voice || "narr",
        ...(line.speakerLabel ? { speakerLabel: line.speakerLabel } : {}),
        jaPlain: typeof line.jaPlain === "string" ? line.jaPlain : noSpace(plainOf(ruby)), jaRuby: ruby, vi: line.vi || "" };
      for (const k of READING_CLIP) if (line[k] !== undefined) sent[k] = line[k];
      const hits = vocab.filter((v) => isObj(v) && v.id && vocabNeedles(v).some((n) => sent.jaPlain.includes(n))).map((v) => v.id);
      if (hits.length) sent.highlightVocabIds = hits;
      sentences.push(sent); ids.push(sent.id);
      if (!sent.audioUrl) unvoiced.push(line.id); // the LINE to voice (lesson_voice / 🔊), then build again
    }
    if (!ids.length) continue;
    const t = titles[sc.id];
    const before = listOf(old.chapters).find((c) => isObj(c) && c.scene === sc.id) || {};
    const k = chapters.length + 1;
    const title = (isObj(t) ? t.title : typeof t === "string" ? t : before.title) || `{第|だい}${k}{章|しょう}`;
    const bad = rubyProblems(title);
    if (bad.length) throw new Error(`chapter title of ${sc.id}: ${bad.join("; ")} — {漢字|かんじ}`);
    const titleVi = (isObj(t) && t.titleVi) || before.titleVi || (typeof sc.stamp === "string" ? sc.stamp : "");
    chapters.push({ id: `ch${k}`, title, ...(titleVi ? { titleVi } : {}), sentenceIds: ids, scene: sc.id });
  }
  story.reading = {
    sectionTitle: old.sectionTitle || story.titleJa, subtitle: old.subtitle || `Bài đọc · ${story.titleVi}`,
    sentences, chapters, vocab,
    // exampleJa (the plain words the reader and the schema want) follows exampleRuby when it is not written
    grammar: (Array.isArray(opts.grammar) ? opts.grammar : listOf(old.grammar)).map((g) => (isObj(g) && typeof g.exampleRuby === "string" && g.exampleJa == null ? { ...g, exampleJa: noSpace(plainOf(g.exampleRuby)) } : g)),
    quiz: Array.isArray(opts.quiz) ? opts.quiz : listOf(old.quiz),
  };
  return { sentences: sentences.length, chapters: chapters.length, unvoiced };
}

/** the stories/index.json entry of a lesson */
function catalogEntry(story) {
  const scenes = (story && Array.isArray(story.scenes) ? story.scenes : []);
  return {
    id: story.id, category: "story", kind: "engine", artBadge: "🐾 TẠO TRONG STUDIO",
    titleJa: story.titleJa, titleVi: story.titleVi, level: story.level,
    description: `Bài soạn trong タヌ Studio: ${story.titleVi}.`,
    sceneCount: scenes.length,
    vocabCount: ((story.reading && story.reading.vocab) || []).length,
    grammarCount: ((story.reading && story.reading.grammar) || []).length,
    quizCount: ((story.reading && story.reading.quiz) || []).length,
  };
}

/** the app URL that plays `id` from `scene` with the studio's unsaved story (see web/src/utils/studioPreview.ts) */
// ---- authoring: staged scenes, lines, furigana, mini-games (the Studio's lesson form and 320×200 stage)

/**
 * A backdrop of the Scene tab (studio.js BACKDROPS) as the set a lesson plays: the app draws them with the same lab
 * code (web/src/engine/proc/tsukimi.ts, studioSets.ts). {name, values} (`backdrop: "set:<name>"`, `set: values`).
 */
function setOfBackdrop(set, params) {
  const p = isObj(params) ? params : {};
  const n = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  switch (set) {
    case "village": return { name: "village", values: { cam: n(p.cam, 40), tod: n(p.tod, 0), ...(n(p.matsuri, 0) >= 0.5 ? { matsuri: true } : {}) } };
    case "engawa": {
      const v = { plate: Math.round(n(p.plate, 1)), tray: Math.round(n(p.dango, 6)) };
      if (n(p.clear, 1) >= 0.5) v.clear = true;
      return { name: "engawa", values: v };
    }
    case "moon": return { name: "moon_close", values: { rabbit: n(p.rabbit, 1) } };
    case "snow": return { name: "snow", values: { cam: n(p.cam, 200), night: n(p.night, 0) } };
    case "house": return { name: "house", values: { fusuma: n(p.fusuma, 0), door: n(p.door, 0) } };
    case "stage": return { name: "stage", values: { curtain: n(p.curtain, 0) } };
    case "closeup": return { name: "closeup", values: { tod: n(p.tod, 0) } };
    case "pond": return { name: "pond", values: {} };
    default: return { name: "plain", values: {} };
  }
}
/** the other way: the Studio backdrop that draws a lesson scene's set (null: a painted bg / another set) */
function backdropOfScene(sc) {
  const bd = isObj(sc) && typeof sc.backdrop === "string" ? sc.backdrop : "";
  if (!bd.startsWith("set:")) return null;
  const v = isObj(sc.set) ? sc.set : {};
  switch (bd.slice(4)) {
    case "village": return { set: "village", params: { cam: v.cam ?? 430, tod: v.tod ?? 0, matsuri: v.matsuri ? 1 : 0 } };
    case "engawa": return { set: "engawa", params: { clear: v.clear ? 1 : 0, plate: v.plate ?? 7, dango: v.tray ?? 0 } };
    case "moon_close": return { set: "moon", params: { rabbit: v.rabbit ?? 1 } };
    case "snow": return { set: "snow", params: { cam: v.cam ?? 200, night: v.night ?? 0 } };
    case "house": return { set: "house", params: { fusuma: v.fusuma ?? 0, door: v.door ?? 0 } };
    case "stage": return { set: "stage", params: { curtain: v.curtain ?? 1 } };
    case "closeup": return { set: "closeup", params: { tod: v.tod ?? 0 } };
    case "pond": return { set: "pond", params: {} };
    case "plain": return { set: "plain", params: {} };
    default: return null;
  }
}

/** where people stand on each Studio backdrop (the y of their feet, 320×200): studio.js BACKDROPS reads it too */
const SET_FEET = { plain: 182, village: FEET, snow: SNOW_GROUND, house: 190, stage: 192, pond: 151, closeup: 196, engawa: 186, moon: 196 };
/** each Studio set's knobs, [min, max, step, what]: the Studio's sliders, lesson_list and set_backdrop read them */
const SET_KNOBS = {
  plain: {},
  village: { tod: [0, 2, 0.01, "giờ (0 ngày → 1 hoàng hôn → 2 đêm)"], cam: [0, 900, 1, "máy quay x"],
    matsuri: [0, 1, 1, "lễ hội: quầy 屋台 (máy quay x 230…820) và đèn lồng 提灯, sáng về đêm"] },
  snow: { night: [0, 1, 0.01, "đêm"], cam: [0, 900, 1, "máy quay x"] },
  house: { fusuma: [0, 1, 0.01, "mở fusuma"], door: [0, 1, 0.01, "mở cửa"] },
  stage: { curtain: [0, 1, 0.01, "mở rèm"] },
  pond: {},
  closeup: { tod: [0, 2, 0.01, "giờ (0 ngày → 1 hoàng hôn → 2 đêm)"] },
  engawa: { clear: [0, 1, 0.01, "mây tan"], dango: [0, 6, 1, "dango trên sanbō (bài lưu là set.tray)"], plate: [0, 7, 1, "dango trên đĩa"] },
  moon: { rabbit: [0, 1, 0.01, "thỏ giã bánh"] },
};
/** what is wrong with a set's knobs as typed (a name the set has not, a value off its range): [] when fine */
function knobProblems(set, params) {
  const knobs = SET_KNOBS[set];
  if (!knobs) return [`set '${set}': ${Object.keys(SET_KNOBS).join(", ")}`];
  const out = [];
  for (const [k, v] of Object.entries(isObj(params) ? params : {})) {
    const kn = knobs[k];
    if (!kn) out.push(`${set} has no knob '${k}' (${Object.keys(knobs).join(", ") || "none"})`);
    else if (typeof v !== "number" || !Number.isFinite(v) || v < kn[0] || v > kn[1]) out.push(`${k} ${JSON.stringify(v)}: ${kn[0]}…${kn[1]} — ${kn[3]}`);
  }
  return out;
}
/** a set and its knobs as story.json stores them (backdrop "set:moon_close", set.tray, clear: true) read as the
 *  Studio's own (set_backdrop: "moon", dango, clear 1): what lesson_get shows of a scene can be passed back as it is */
const SET_ALIASES = { moon_close: "moon" };
const KNOB_ALIASES = { engawa: { tray: "dango" } };
function knobArgs(set, params) {
  const raw = String(set ?? "").replace(/^set:/, "");
  const name = SET_ALIASES[raw] || raw;
  const out = {};
  for (const [k, v] of Object.entries(isObj(params) ? params : {})) out[(KNOB_ALIASES[name] || {})[k] || k] = typeof v === "boolean" ? (v ? 1 : 0) : v;
  return { set: name, params: out };
}
/** the ground of a scene's set (176 on a painted background or a set the Studio does not draw) */
function feetOf(sc) {
  const b = backdropOfScene(sc);
  return b && SET_FEET[b.set] != null ? SET_FEET[b.set] : 176;
}
/** another Studio backdrop for a scene: people standing on the old ground (±14 px) stand on the new one */
function setBackdrop(sc, set, params) {
  const cur = backdropOfScene(sc);
  const oldFeet = cur && SET_FEET[cur.set] != null ? SET_FEET[cur.set] : null;
  const s = setOfBackdrop(set, params);
  sc.backdrop = `set:${s.name}`;
  sc.set = s.values;
  const feet = feetOf(sc);
  if (oldFeet != null) for (const p of Object.values(isObj(sc.people) ? sc.people : {})) if (isObj(p) && Math.abs((p.y ?? oldFeet) - oldFeet) <= 14) p.y = Math.round(feet + ((p.y ?? oldFeet) - oldFeet));
  return s;
}
/** a mascot joins a scene where "+ nhân vật" puts one: id `who` (who_2 …), mid-stage on the set's ground, idle */
function addPerson(sc, who, seed = Math.random()) {
  sc.people = isObj(sc.people) ? sc.people : {};
  const pid = uniqueId(who, new Set(Object.keys(sc.people)));
  sc.people[pid] = { kind: `mascot:${who}`, x: 160, y: feetOf(sc), scale: 1.4, face: "left", pose: "idle", seed: Math.round(seed * 100) / 100 };
  return pid;
}

function uniqueId(base, taken) {
  const b = String(base || "x").replace(/[^\w-]+/g, "_") || "x";
  if (!taken.has(b)) return b;
  for (let k = 2; ; k++) if (!taken.has(`${b}_${k}`)) return `${b}_${k}`;
}
const sceneIds = (story) => new Set((story.scenes || []).map((sc) => sc && sc.id).filter(Boolean));
/** every line id of the story (lines, done / step / tap lines): a new line takes the next free l<NN> */
function lineIds(story) {
  const out = new Set();
  for (const sc of story.scenes || []) if (isObj(sc)) for (const { line } of spokenLines(sc)) if (isObj(line) && line.id) out.add(line.id);
  return out;
}
function nextLineId(story) {
  const ids = lineIds(story);
  let n = 0;
  for (const id of ids) { const m = /^l(\d+)$/.exec(id); if (m) n = Math.max(n, Number(m[1])); }
  for (n += 1; ids.has(`l${String(n).padStart(2, "0")}`); n++);
  return `l${String(n).padStart(2, "0")}`;
}
/** a voice the story can speak with: the mascot's own (VOICES) is added to story.voices when first used */
function ensureVoice(story, voice) {
  story.voices = isObj(story.voices) ? story.voices : {};
  if (!story.voices[voice] && VOICES[voice]) story.voices[voice] = JSON.parse(JSON.stringify(VOICES[voice]));
  return !!story.voices[voice];
}
/** who may speak in a scene: the narrator, then the scene's mascots that have a voice */
function speakersOf(story, sc) {
  const out = ["narr"];
  for (const p of Object.values((isObj(sc) && sc.people) || {})) {
    const who = isObj(p) && String(p.kind || "").startsWith("mascot:") ? p.kind.slice(7) : null;
    if (who && VOICES[who] && !out.includes(who)) out.push(who);
  }
  for (const v of Object.keys((isObj(story) && story.voices) || {})) if (!out.includes(v)) out.push(v);
  return out;
}

/** the people of a scene who cannot speak yet: a guest mascot (`mascot:<key>` with no Studio voice) whose id is not a
 * lesson voice — its lines could not be written (the speaker list had no entry for it) until it gets one (addVoice) */
function voicelessPeople(story, sc) {
  const voices = (isObj(story) && isObj(story.voices) && story.voices) || {};
  const out = [];
  for (const [pid, p] of Object.entries((isObj(sc) && sc.people) || {})) {
    const who = isObj(p) && String(p.kind || "").startsWith("mascot:") ? p.kind.slice(7) : null;
    if (!who || VOICES[pid] || VOICES[who] || voices[pid]) continue;
    out.push(pid);
  }
  return out;
}

/**
 * A lesson voice (story.voices[voice]): a guest's (voice = its person id) or another narrator, any VOICEVOX talk style
 * (speakerId < 3000; credited VOICEVOX:<character>). `name` is the caption's speaker. On a cast voice (tanu, neko …) it
 * changes how that voice speaks in this lesson. The MCP op add_voice and the Studio's "giọng…" of a guest.
 * Returns {voice, speakerId, label, name?, lines: ids of the lines this voice speaks}.
 */
const VOICE_RANGE = { speedScale: [0.5, 2], pitchScale: [-0.15, 0.15], intonationScale: [0, 2], pauseLengthScale: [0, 2] };
function addVoice(story, voice, speakerId, opts = {}) {
  const v = typeof voice === "string" ? voice.trim() : "";
  if (!/^[A-Za-z][\w-]{0,39}$/.test(v)) throw new Error("voice: a short id (a-z 0-9 _ -) — the person id of the guest who speaks, or e.g. narr2");
  if (!Number.isInteger(speakerId) || speakerId < 0 || speakerId >= 3000) throw new Error("speakerId: a VOICEVOX talk style id (voicevox_list_speakers): ずんだもん 3, 猫使アル 55, 冥鳴ひまり 14 …");
  story.voices = isObj(story.voices) ? story.voices : {};
  const base = isObj(story.voices[v]) ? story.voices[v] : isObj(VOICES[v]) ? VOICES[v] : { speedScale: 1.0, pitchScale: 0.0, intonationScale: 1.1, pauseLengthScale: 1.08 };
  const spec = { ...JSON.parse(JSON.stringify(base)), speakerId };
  for (const [k, [lo, hi]] of Object.entries(VOICE_RANGE)) {
    if (opts[k] === undefined) continue;
    if (typeof opts[k] !== "number" || !(opts[k] >= lo && opts[k] <= hi)) throw new Error(`${k}: ${lo}…${hi}`);
    spec[k] = opts[k];
  }
  if (opts.name !== undefined) spec.name = String(opts.name).trim() || undefined;
  spec.label = opts.label !== undefined ? String(opts.label) : spec.name ? `${spec.name} (VOICEVOX ${speakerId})` : base.label || v;
  if (spec.name === undefined) delete spec.name;
  story.voices[v] = spec;
  const lines = [];
  for (const sc of story.scenes || []) if (isObj(sc)) for (const { line } of spokenLines(sc)) if (isObj(line) && line.voice === v) {
    if (spec.name && !SPEAKER[v]) line.speakerLabel = spec.name;
    lines.push(line.id);
  }
  return { voice: v, speakerId: spec.speakerId, label: spec.label, ...(spec.name ? { name: spec.name } : {}), lines };
}

/**
 * A scene staged in the Scene tab (scenes.json: {set, params, actors: [{who, action, x, y, s, facing, costume}]})
 * as a lesson scene: the same set, each actor a `people` mascot where it stood, facing and doing what it did.
 * No lines yet (it holds 3 s until the author adds some).
 */
/** seconds until the last one-shot action of a staged scene ends (a hug, a cast): the scene holds that long */
function stagedActionSec(staged, motions) {
  let sec = 0;
  for (const a of (staged && staged.actors) || []) {
    const mo = isObj(motions) && a && typeof a.action === "string" ? motions[a.action] : null;
    if (isObj(mo) && !mo.loop && mo.dur > 0) sec = Math.max(sec, mo.dur);
  }
  return sec;
}
/** `motions`: the motion pack (name → motion, duet roles as <name>.A / .B) to hold the scene until a one-shot action ends */
function stagedToScene(story, name, staged, motions) {
  const set = setOfBackdrop(staged && staged.set, staged && staged.params);
  const people = {};
  ((staged && staged.actors) || []).forEach((a, i) => {
    if (!isObj(a) || !a.who) return;
    const pid = uniqueId(a.who, new Set(Object.keys(people)));
    const def = { kind: `mascot:${a.who}`, x: Math.round(a.x), y: Math.round(a.y), scale: Math.round((a.s || 1.4) * 100) / 100, face: (a.facing || 1) > 0 ? "right" : "left", pose: a.action || "idle", seed: Math.round(((0.2 + i * 0.37) % 1) * 100) / 100 };
    if (a.costume) def.costume = a.costume;
    people[pid] = def;
  });
  const hold = Math.max(3, Math.ceil((stagedActionSec(staged, motions) + 0.8) * 10) / 10);
  return { id: uniqueId(name || "scene", sceneIds(story)), type: "cinema_dialogue", backdrop: `set:${set.name}`, actors: [], set: set.values, people, holdSec: hold, lines: [] };
}

/** a scene to go on with: the same set and people (where they stand now), no lines yet */
function sceneLike(story, sc) {
  const out = { id: uniqueId("scene", sceneIds(story)), type: "cinema_dialogue", backdrop: (isObj(sc) && sc.backdrop) || "set:plain", actors: [], holdSec: 3, lines: [] };
  if (isObj(sc) && isObj(sc.set)) out.set = JSON.parse(JSON.stringify(sc.set));
  if (isObj(sc) && isObj(sc.people)) out.people = peopleAtEnd(sc);
  return out;
}

/**
 * The people of a scene as they stand when it ends (the next scene of "+ cảnh" / add_scene starts there): its cues in
 * order (a cue on line n plays when line n starts, + delay; `at` cues by their seconds, before the lines) — a walk
 * ends at walkTo facing the way it went, in its `then` pose; `face`, `pose`, `x`, `y`, `costume` stay; one who
 * left (`then: "exit"`, `show: false`, `fadeOut`, or off the stage) is not in the next scene. Before, the new scene
 * copied where people STARTED: visitors who had walked in stood off stage again, and one who had left came back.
 */
function peopleAtEnd(sc) {
  const people = JSON.parse(JSON.stringify((isObj(sc) && isObj(sc.people) && sc.people) || {}));
  const cues = (isObj(sc) && Array.isArray(sc.cues) ? sc.cues : []).filter(isObj)
    .map((c, k) => ({ c, k, line: typeof c.line === "number" ? c.line : -1, t: (typeof c.at === "number" ? c.at : 0) + (Number(c.delay) || 0) }))
    .sort((a, b) => a.line - b.line || a.t - b.t || a.k - b.k);
  const gone = new Set();
  for (const { c } of cues) for (const mv of Array.isArray(c.people) ? c.people : []) {
    if (!isObj(mv) || !isObj(people[mv.who])) continue;
    const p = people[mv.who];
    if (mv.show === false || mv.fadeOut) gone.add(mv.who);
    if (mv.show === true || mv.fadeIn) gone.delete(mv.who);
    if (typeof mv.x === "number") p.x = mv.x;
    if (typeof mv.y === "number") p.y = mv.y;
    if (mv.face === "left" || mv.face === "right") p.face = mv.face;
    if (typeof mv.pose === "string" && mv.pose) p.pose = mv.pose;
    if (mv.costume !== undefined) { if (mv.costume) p.costume = mv.costume; else delete p.costume; }
    if (typeof mv.walkTo === "number" || typeof mv.walkToY === "number") {
      gone.delete(mv.who);
      const toX = typeof mv.walkTo === "number" ? mv.walkTo : p.x;
      if (toX !== p.x) p.face = toX > p.x ? "right" : "left";
      p.x = toX;
      if (typeof mv.walkToY === "number") p.y = mv.walkToY;
      if (mv.then === "exit") gone.add(mv.who);
      else if (typeof mv.then === "string" && mv.then && mv.then !== "stand") p.pose = mv.then;
      else if (mv.then === "stand" || String(p.kind || "").startsWith("mascot:")) p.pose = String(p.kind || "").startsWith("mascot:") ? "idle" : "stand";
    }
  }
  for (const [pid, p] of Object.entries(people)) if (gone.has(pid) || (typeof p.x === "number" && (p.x < -20 || p.x > 340))) delete people[pid];
  return people;
}
/** a line's clip: "none" (not made yet), "stale" (made for other words or another voice), "ok" */
function lineAudioState(line, story, baseline) {
  if (!isObj(line) || !line.audioUrl) return "none";
  return isStale(line, story, baseline) ? "stale" : "ok";
}
/** every spoken line of the story by id (to merge the clips the server made) */
function linesById(story) {
  const out = Object.create(null); // a line "constructor" was never listed (out.constructor is Object), and 🔊 wrote its voice onto Object
  for (const sc of (isObj(story) && story.scenes) || []) if (isObj(sc)) for (const { line } of spokenLines(sc)) if (isObj(line) && line.id && !out[line.id]) out[line.id] = line;
  return out;
}

/**
 * set a line's words: jaPlain follows jaRuby (also with a ttsText: the clip then counts as made for other words, and
 * the ttsText must be confirmed — oldReading — before a voice is made again)
 */
function setLineText(line, jaRuby) {
  line.jaRuby = String(jaRuby);
  line.jaPlain = noSpace(plainOf(line.jaRuby));
  return line;
}
/** how VOICEVOX reads the line ("" = read the words themselves): a reading typed now is the reading of these words */
function setLineReading(line, ttsText) {
  const t = String(ttsText || "").trim();
  if (t) { line.ttsText = t; line.ttsFor = shownWords(line); }
  else { delete line.ttsText; delete line.ttsFor; }
  return line;
}
function setLineVoice(story, line, voice) {
  ensureVoice(story, voice);
  line.voice = voice;
  line.speakerLabel = SPEAKER[voice] || (isObj(story.voices) && isObj(story.voices[voice]) && story.voices[voice].name) || line.speakerLabel || voice;
  return line;
}
function addLine(story, sc, voice, jaRuby, vi) {
  const v = voice || speakersOf(story, sc)[1] || "narr";
  ensureVoice(story, v);
  const ln = makeLine(nextLineId(story), v, jaRuby || "", vi || "");
  ln.speakerLabel = speakerName(story, v);
  if (!Array.isArray(sc.lines)) sc.lines = [];
  sc.lines.push(ln);
  return ln;
}

// ---- who does what on a line: cues { line: i, delay?, people: [{ who, do }] } (web/src/engine/cues.ts), made by the form
const LINE_CUE_KEYS = new Set(["line", "delay", "people"]);
const MOVE_FIELDS = ["do", "over", "pose", "walkTo", "show", "fadeOut", "fadeIn", "hop", "bow", "shiver", "face"];
/** a short label of a person move: "bow", "+wave" (over the current action), "→ 200" (walk) */
function moveLabel(mv) {
  if (mv.do) return String(mv.do);
  if (mv.over) return `+${mv.over}`;
  if (mv.pose) return String(mv.pose);
  if (mv.walkTo != null) return `→ ${Math.round(mv.walkTo)}${mv.then && mv.then !== "stand" ? ` · ${mv.then}` : ""}`;
  const k = MOVE_FIELDS.find((f) => mv[f] !== undefined);
  return k ? `${k} ${mv[k]}` : "?";
}
/** the people moves cued when line i starts: [{ ci, mi, who, label, action, delay, editable }] (editable: a plain `do` the form made) */
function lineActions(sc, i) {
  const out = [];
  (isObj(sc) && Array.isArray(sc.cues) ? sc.cues : []).forEach((cue, ci) => {
    if (!isObj(cue) || cue.line !== i || !Array.isArray(cue.people)) return;
    cue.people.forEach((mv, mi) => {
      if (!isObj(mv) || !mv.who) return;
      const delay = Number(cue.delay) || 0;
      out.push({ ci, mi, who: mv.who, label: moveLabel(mv), action: mv.do || mv.over || mv.pose || null, delay, editable: !!mv.do && Object.keys(mv).every((k) => k === "who" || k === "do") });
    });
  });
  return out.sort((a, b) => a.delay - b.delay || a.ci - b.ci || a.mi - b.mi);
}
/** `who` plays `action` when line i starts (+ delay s): into that line's plain cue, replacing what `who` did there */
function addLineAction(sc, i, who, action, delay = 0) {
  if (!isObj(sc) || !who || !action) return null;
  const d = Math.max(0, Math.round((Number(delay) || 0) * 10) / 10);
  if (!Array.isArray(sc.cues)) sc.cues = [];
  let cue = sc.cues.find((c) => isObj(c) && c.line === i && (Number(c.delay) || 0) === d && Array.isArray(c.people) && Object.keys(c).every((k) => LINE_CUE_KEYS.has(k)));
  if (!cue) {
    cue = { line: i, ...(d ? { delay: d } : {}), people: [] };
    sc.cues.push(cue);
  }
  cue.people = cue.people.filter((mv) => !(isObj(mv) && mv.who === who && mv.do && Object.keys(mv).every((k) => k === "who" || k === "do")));
  const mv = { who, do: action };
  cue.people.push(mv);
  return mv;
}
/** the sways (sing_sway…) cued on line i go, before a song sung again cues its singers anew: someone who no longer
 *  sings stops swaying. Returns who stopped. */
function clearSongSway(sc, i) {
  const out = [];
  if (!isObj(sc) || !Array.isArray(sc.cues)) return out;
  for (const cue of sc.cues) {
    if (!isObj(cue) || cue.line !== i || !Array.isArray(cue.people)) continue;
    cue.people = cue.people.filter((mv) => {
      const sway = isObj(mv) && typeof mv.do === "string" && /^sing_sway/.test(mv.do) && Object.keys(mv).every((k) => k === "who" || k === "do");
      if (sway) out.push(mv.who);
      return !sway;
    });
  }
  sc.cues = sc.cues.filter((c) => !(isObj(c) && c.line === i && Array.isArray(c.people) && !c.people.length && Object.keys(c).every((k) => LINE_CUE_KEYS.has(k))));
  return out;
}
/** a song's sway re-timed to its tempo (sing_sway_132, sing_sway_waltz_96 — lesson_song / ♪ Bài hát put them in
 *  story.mascotMotions): the ones no cue or pose plays any more go, `keep` stays */
const SONG_DANCE = /^sing_sway(_waltz)?_\d+(_\d)?$/;
function pruneSongDances(story, keep) {
  if (!isObj(story) || !isObj(story.mascotMotions)) return [];
  const used = new Set([keep]);
  for (const sc of story.scenes || []) {
    if (!isObj(sc)) continue;
    for (const cue of Array.isArray(sc.cues) ? sc.cues : []) for (const mv of (isObj(cue) && cue.people) || []) if (isObj(mv)) for (const k of ["do", "over", "pose", "then"]) if (mv[k]) used.add(String(mv[k]));
    for (const p of Object.values(sc.people || {})) if (isObj(p) && p.pose) used.add(String(p.pose));
  }
  const gone = Object.keys(story.mascotMotions).filter((k) => SONG_DANCE.test(k) && !used.has(k));
  for (const k of gone) delete story.mascotMotions[k];
  if (!Object.keys(story.mascotMotions).length) delete story.mascotMotions;
  return gone;
}
/** the sway a song line's dancers should play: sing_sway (4/4) / sing_sway_waltz (3/4), `_<bpm>` off 120 BPM */
function songDanceName(score) {
  if (!isObj(score)) return null;
  const bpm = Math.round(Number(score.bpm) * 10) / 10;
  if (!(bpm > 0)) return null;
  const base = String(score.time || "4/4") === "3/4" || score.time === 3 ? "sing_sway_waltz" : "sing_sway";
  return Math.abs(bpm - 120) < 0.05 ? base : `${base}_${String(bpm).replace(".", "_")}`;
}
/** a cue that does nothing any more (no people, no set / backdrop / cut) goes */
const cueDoesSomething = (c) => isObj(c) && Object.keys(c).some((k) => !["line", "doneLine", "done", "at", "delay", "choice", "spot", "step", "ifChoice", "people"].includes(k) || (k === "people" && c.people.length));
function tidyCues(sc) {
  if (!Array.isArray(sc.cues)) return;
  sc.cues = sc.cues.filter((c) => !isObj(c) || cueDoesSomething(c));
  if (!sc.cues.length) delete sc.cues;
}
/** take away the move `mi` of cue `ci` (lineActions' ci / mi) */
function removeLineAction(sc, ci, mi) {
  const cue = isObj(sc) && Array.isArray(sc.cues) ? sc.cues[ci] : null;
  if (!isObj(cue) || !Array.isArray(cue.people) || !cue.people[mi]) return false;
  cue.people.splice(mi, 1);
  tidyCues(sc);
  return true;
}
/**
 * Everything in a scene anchored on a line index, as [object, key]: cues `line` (a move when the line starts), tips
 * `after` (the mascot's tip after the line is said; -1 = before the first) and labels `afterLine` (a tag shown once
 * the line starts). Moving or deleting a line moves them all, or a grammar tip shows after the wrong sentence.
 */
function lineAnchors(sc) {
  const out = [];
  for (const c of Array.isArray(sc.cues) ? sc.cues : []) if (isObj(c) && typeof c.line === "number") out.push([c, "line"]);
  for (const t of Array.isArray(sc.tips) ? sc.tips : []) if (isObj(t) && typeof t.after === "number") out.push([t, "after"]);
  for (const l of Array.isArray(sc.labels) ? sc.labels : []) if (isObj(l) && typeof l.afterLine === "number") out.push([l, "afterLine"]);
  return out;
}
/** line i up (d = -1) or down (d = 1): what is anchored on a line moves with it (cues, tips, labels) */
function moveLine(sc, i, d) {
  const j = i + d;
  if (!isObj(sc) || !Array.isArray(sc.lines) || i < 0 || j < 0 || i >= sc.lines.length || j >= sc.lines.length) return false;
  [sc.lines[i], sc.lines[j]] = [sc.lines[j], sc.lines[i]];
  for (const [o, k] of lineAnchors(sc)) {
    if (o[k] === i) o[k] = j;
    else if (o[k] === j) o[k] = i;
  }
  return true;
}
/**
 * delete line i with what happens on it (its cues); later anchors move up one. A tip said after line i now comes after
 * the line before it (-1: before the first); a label shown when line i started now shows when the next one starts.
 */
function removeLine(sc, i) {
  if (!isObj(sc) || !Array.isArray(sc.lines) || i < 0 || i >= sc.lines.length) return false;
  sc.lines.splice(i, 1);
  if (Array.isArray(sc.cues)) sc.cues = sc.cues.filter((c) => !(isObj(c) && c.line === i));
  for (const [o, k] of lineAnchors(sc)) {
    if (o[k] > i || (k === "after" && o[k] === i)) o[k] -= 1;
  }
  if (Array.isArray(sc.cues) && !sc.cues.length) delete sc.cues;
  return true;
}
/** a person leaves the scene: their moves in cues go too */
function removePerson(sc, pid) {
  if (!isObj(sc) || !isObj(sc.people)) return false;
  delete sc.people[pid];
  for (const c of Array.isArray(sc.cues) ? sc.cues : []) if (isObj(c) && Array.isArray(c.people)) c.people = c.people.filter((m) => !(isObj(m) && m.who === pid));
  tidyCues(sc);
  return true;
}
/**
 * Furigana for a part of a line: text [start, end) becomes {text|reading}. Refuses (returns null) a selection that
 * is empty, cuts into an existing {…|…} block, or holds braces.
 */
function addRuby(text, start, end, reading) {
  const t = String(text), r = String(reading || "").trim();
  const a = Math.max(0, Math.min(start, end)), b = Math.min(t.length, Math.max(start, end));
  const base = t.slice(a, b);
  if (!base.trim() || !r || /[{}|]/.test(base + r)) return null;
  let depth = 0;
  for (let i = 0; i < a; i++) depth += t[i] === "{" ? 1 : t[i] === "}" ? -1 : 0;
  if (depth > 0) return null;
  return `${t.slice(0, a)}{${base}|${r}}${t.slice(b)}`;
}
/** a jaRuby string as segments for showing it: [{t}, {t, r}, …] */
function rubySegments(text) {
  const out = [];
  const t = String(text || "");
  let last = 0;
  for (const m of t.matchAll(RUBY)) {
    if (m.index > last) out.push({ t: t.slice(last, m.index) });
    out.push({ t: m[1], r: m[2] });
    last = m.index + m[0].length;
  }
  if (last < t.length) out.push({ t: t.slice(last) });
  return out;
}

/** a drag-and-drop game: word cards (no art needed) carried to their places; items stay > 18 px apart */
function addDragGame(sc) {
  sc.interaction = { type: "drag", hint: "KÉO THẺ CHỮ VÀO ĐÚNG CHỖ", items: [] };
  addDragItem(sc);
  return sc.interaction;
}
function addDragItem(sc) {
  if (!Array.isArray(sc.interaction.items)) sc.interaction.items = Object.values(isObj(sc.interaction.items) ? sc.interaction.items : {}).filter(isObj);
  const items = sc.interaction.items;
  const ids = new Set(items.map((it) => it.id));
  const k = items.length;
  const it = { id: uniqueId(`w${k + 1}`, ids), from: [40 + ((k * 34) % 240), 182], to: [160, 96 + ((k * 24) % 72)], label: "ことば", labelVi: "từ" };
  items.push(it);
  return it;
}
function addTapGame(sc) {
  sc.interaction = { type: "tap", hint: "CHẠM VÀO ĐÚNG CHỖ", spots: [] };
  addTapSpot(sc);
  return sc.interaction;
}
function addTapSpot(sc) {
  if (!Array.isArray(sc.interaction.spots)) sc.interaction.spots = Object.values(isObj(sc.interaction.spots) ? sc.interaction.spots : {}).filter(isObj);
  const spots = sc.interaction.spots;
  const ids = new Set(spots.map((sp) => sp.id));
  const k = spots.length;
  const sp = { id: uniqueId(`s${k + 1}`, ids), x: 80 + ((k * 60) % 180), y: 90, r: 14, label: "ここ", labelVi: "chỗ này" };
  spots.push(sp);
  return sp;
}
/** drag items closer than 18 px: a press picks up the wrong one (cinemaUi pickDragItem; validator [Drag Clash]) */
function dragClashes(sc) {
  const items = listOf(isObj(sc) && isObj(sc.interaction) && sc.interaction.items).filter((it) => isObj(it) && Array.isArray(it.from));
  const out = [];
  items.forEach((a, i) => items.slice(i + 1).forEach((b) => {
    if (a.pool != null && a.pool === b.pool) return;
    if (Math.hypot(a.from[0] - b.from[0], a.from[1] - b.from[1]) <= 18) out.push([a.id, b.id]);
  }));
  return out;
}

// ---- sharing: the whole lesson in a link (#lesson=<deflate-raw, base64url>), read by web/src/utils/sharedLesson.ts
const b64url = (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
async function packLesson(story) {
  const data = new TextEncoder().encode(JSON.stringify(story));
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return b64url(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function shareUrl(appUrl, story) {
  const u = new URL(appUrl);
  u.search = "";
  u.searchParams.set("story", story.id);
  u.hash = `lesson=${await packLesson(story)}`;
  return u.toString();
}

function previewUrl(appUrl, id, scene, line) {
  const u = new URL(appUrl);
  u.searchParams.set("story", id);
  u.searchParams.set("scene", String(scene || 0));
  if (line > 0) u.searchParams.set("line", String(line));
  u.searchParams.set("preview", "studio");
  u.searchParams.set("v", String(Date.now()));
  return u.toString();
}

// ---- the sound of a motion event in the Studio, as the episodes play it (crafts.js: a straw strand / brush stroke
// steps, the reel's loom, a cast whooshes; tsukimi.js: grab pops, chomp bites; hug.js / lessons: hug dings). Only
// files of audio/ (SFX_FILES): an event with no sound of its own — or one an author typed — is a short blip in the
// Studio, never a request for audio/sfx_<event> (weave_hat asked for sfx_strand.mp3 and got a 404 on the site).
const SFX_FILES = ["applause", "bell", "blip", "boing", "chime", "chomp", "crane", "curtain", "ding", "door", "knock", "loom", "plop", "pon", "pop", "rustle", "splash", "step", "swish", "tap", "whoosh"];
const EVENT_SFX = { strand: "step", stroke: "step", reel: "loom", release: "whoosh", puff: "whoosh", grab: "pop", chomp: "chomp", hug: "ding" };
/** the audio/sfx_<name> file an event plays, or null (no such sound: the caller blips) */
function eventSfx(ev) {
  const name = Object.prototype.hasOwnProperty.call(EVENT_SFX, ev) ? EVENT_SFX[ev] : ev;
  return SFX_FILES.includes(name) ? name : null;
}

export const Lesson = { LESSON_ID, plainOf, SFX_FILES, EVENT_SFX, eventSfx, VOICES, SPEAKER, speakerName, makeLine, newStory, LEVELS, setStoryInfo, readingFromLines, vocabNeedles, catalogEntry, setOfBackdrop, backdropOfScene, SET_FEET, SET_KNOBS, knobProblems, feetOf, setBackdrop, addPerson, sceneLike, peopleAtEnd, lineAudioState, linesById, nextLineId, ensureVoice, speakersOf, voicelessPeople, addVoice, stagedToScene, stagedActionSec,
  setLineText, setLineReading, oldReading, setLineVoice, addLine, lineActions, addLineAction, removeLineAction, moveLine, removeLine, removePerson, moveLabel, addRuby, rubySegments, addDragGame, addDragItem, addTapGame, addTapSpot, dragClashes, pruneSongDances, songDanceName, clearSongSway, knobArgs, packLesson, shareUrl, PERSON_POSES, packActions, rubyProblems, spokenLines, spokenText, shownWords, voiceSig, audioBaseline, previewStory, dropStaleClips, confirmEditedReadings, structureIssues, quickCheck, sceneInfo, sceneOf, parseScene, previewUrl, hashText, diffPaths,
  PREVIEW_READY: "jp-preview-ready", PREVIEW_STORY: "jp-story-preview" };
