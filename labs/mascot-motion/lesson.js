/*
 * MM.Lesson: the Studio's lesson tab helpers (pure, no DOM; tests/studio.test.mjs runs them in Node).
 *
 * quickCheck(story, {codeActions, motions}) is the part of mcp-server/content_validator.py the Studio can run by
 * itself (the website has no Python): the story's shape, unique ids, furigana on every spoken line, ruby in
 * plain-text fields, cue people that are not in the scene, and above all every mascot action a lesson plays
 * against the motions as they are in the Studio NOW (rename or delete a motion and the lessons that use it
 * light up before anything is saved). The full validator runs through studio_server.py (/api/validate).
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});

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
  /** text + voice settings of a line: a clip made for one signature does not fit another */
  function voiceSig(line, voices) {
    const v = (isObj(voices) && voices[line.voice || "narrator"]) || { speakerId: 13, speedScale: 0.92 };
    const pick = (k, d) => (line[k] ?? v[k] ?? d);
    return JSON.stringify([spokenText(line), pick("speakerId", 13), pick("speedScale", 0.92), pick("pitchScale", 0), pick("intonationScale", 1.12), pick("pauseLengthScale", 1.12)]);
  }
  /** audioUrl → the signature it was made for, from the story as it is on disk (taken when a lesson is opened) */
  function audioBaseline(story) {
    const out = {};
    if (!isObj(story) || !Array.isArray(story.scenes)) return out;
    for (const sc of story.scenes) {
      if (!isObj(sc)) continue;
      try { for (const { line } of spokenLines(sc)) if (isObj(line) && typeof line.audioUrl === "string" && line.audioUrl) out[line.audioUrl] = voiceSig(line, story.voices); } catch (e) { /* broken shape: no baseline */ }
    }
    return out;
  }
  /** is this line's clip one made for other words or another voice? */
  const isStale = (line, story, baseline) => !!(baseline && isObj(line) && line.audioUrl && baseline[line.audioUrl] !== undefined && baseline[line.audioUrl] !== voiceSig(line, story.voices));

  /**
   * The story the preview plays: a line whose words or voice changed since its clip was made plays WITHOUT that clip
   * (no old voice, no old mouth shapes; it is held as long as its text needs) until voicevox_generate_story_audio
   * makes the new one. Returns {story, stale: ["scene/line", …]}.
   */
  function previewStory(story, baseline) {
    const copy = JSON.parse(JSON.stringify(story));
    const stale = [];
    for (const sc of copy.scenes || []) {
      if (!isObj(sc)) continue;
      for (const { where, line } of spokenLines(sc)) {
        if (!isStale(line, copy, baseline)) continue;
        stale.push(`${sc.id}/${line.id || where}`);
        delete line.audioUrl; delete line.mouth; delete line.ttsHash;
        line.durationSec = Math.max(1.5, 0.5 + 0.16 * noSpace(spokenText(line)).length);
      }
    }
    return { story: copy, stale };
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

  /** every spoken line of a scene with where it sits: lines, doneLine, stepLines, tap lines */
  function spokenLines(sc) {
    const out = [];
    (sc.lines || []).forEach((l, i) => out.push({ where: `lines[${i}]`, line: l }));
    ((sc.minigame && sc.minigame.choices) || []).forEach((c, i) => c && c.responseLine && out.push({ where: `minigame.choices[${i}].responseLine`, line: c.responseLine }));
    const inter = sc.interaction || {};
    if (inter.doneLine) out.push({ where: "interaction.doneLine", line: inter.doneLine });
    (inter.doneLines || []).forEach((l, i) => l && out.push({ where: `interaction.doneLines[${i}]`, line: l }));
    (inter.spots || []).forEach((sp, i) => sp && sp.line && out.push({ where: `interaction.spots[${i}].line`, line: sp.line }));
    (inter.stepLines || []).forEach((l, i) => l && out.push({ where: `interaction.stepLines[${i}]`, line: l }));
    for (const [pid, p] of Object.entries(sc.people || {})) if (p && p.onTap && p.onTap.line) out.push({ where: `${pid}.onTap.line`, line: p.onTap.line });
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
        // the voice reads jaPlain: a jaRuby edited alone would keep the old words in the clip (and its ttsHash)
        if (typeof line.jaRuby === "string" && typeof line.jaPlain === "string" && !line.ttsText && noSpace(plainOf(line.jaRuby)) !== noSpace(line.jaPlain)) {
          issues.push(`[jaPlain] ${sid}/${line.id || where}: jaPlain "${line.jaPlain}" không khớp jaRuby "${plainOf(line.jaRuby)}" — giọng đọc theo jaPlain, sửa cả hai`);
        }
        if (!line.audioUrl) warnings.push(`[Audio] ${sid}/${line.id || where}: chưa có audio (chạy voicevox_generate_story_audio)`);
        else if (isStale(line, story, opts.audioBaseline)) {
          issues.push(`[Audio cũ] ${sid}/${line.id || where}: chữ hoặc giọng đã đổi, ${line.audioUrl} vẫn đọc câu cũ — lưu rồi chạy voicevox_generate_story_audio (xem thử: phát không tiếng)`);
        }
      }
      if (typeof sc.stamp === "string" && HAS_RUBY.test(sc.stamp)) issues.push(`[Raw Ruby] ${sid}.stamp: trường chữ thường, viết không có {…|…}`);
      for (const fld of ["subtitle", "credit"]) {
        const v = sc.titleCard && sc.titleCard[fld];
        if (typeof v === "string" && HAS_RUBY.test(v)) issues.push(`[Raw Ruby] ${sid}.titleCard.${fld}: trường chữ thường, viết không có {…|…}`);
      }
      const people = sc.people || {};
      for (const [pid, p] of Object.entries(people)) {
        if (!p || !String(p.kind || "").startsWith("mascot:")) continue;
        action(`${sid}/${pid}.pose`, p.pose);
        if (p.onTap) { action(`${sid}/${pid}.onTap.do`, p.onTap.do); action(`${sid}/${pid}.onTap.over`, p.onTap.over); }
      }
      (sc.cues || []).forEach((cue, ci) => {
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

  /** the app URL that plays `id` from `scene` with the studio's unsaved story (see web/src/utils/studioPreview.ts) */
  function previewUrl(appUrl, id, scene) {
    const u = new URL(appUrl);
    u.searchParams.set("story", id);
    u.searchParams.set("scene", String(scene || 0));
    u.searchParams.set("preview", "studio");
    u.searchParams.set("v", String(Date.now()));
    return u.toString();
  }

  MM.Lesson = { PERSON_POSES, packActions, rubyProblems, spokenLines, spokenText, voiceSig, audioBaseline, previewStory, structureIssues, quickCheck, sceneInfo, sceneOf, parseScene, previewUrl, hashText, diffPaths,
    PREVIEW_READY: "jp-preview-ready", PREVIEW_STORY: "jp-story-preview" };
})(typeof window !== "undefined" ? window : globalThis);
