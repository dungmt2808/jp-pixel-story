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

  function quickCheck(story, opts = {}) {
    const issues = [], warnings = [];
    if (!story || typeof story !== "object" || !Array.isArray(story.scenes)) return { ok: false, issues: ["story.json phải là object có mảng `scenes`"], warnings };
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
        if (!line.audioUrl) warnings.push(`[Audio] ${sid}/${line.id || where}: chưa có audio (chạy voicevox_generate_story_audio)`);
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
    const parts = [`${(sc.lines || []).length} câu`];
    const people = Object.keys(sc.people || {});
    if (people.length) parts.push(people.join(", "));
    if (sc.interaction && sc.interaction.type) parts.push(`⚑ ${sc.interaction.type}`);
    return parts.join(" · ");
  }

  /** which scenes a message is about (by "<scene id>/" or "<scene id>." at its start, after the [Tag]) */
  function sceneOf(msg, story) {
    const m = /^\[[^\]]+\]\s+([^/.:\s]+)/.exec(msg);
    if (!m || !story || !Array.isArray(story.scenes)) return -1;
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

  MM.Lesson = { PERSON_POSES, packActions, rubyProblems, spokenLines, quickCheck, sceneInfo, sceneOf, parseScene, previewUrl, hashText, diffPaths,
    PREVIEW_READY: "jp-preview-ready", PREVIEW_STORY: "jp-story-preview" };
})(typeof window !== "undefined" ? window : globalThis);
