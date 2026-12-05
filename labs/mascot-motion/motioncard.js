/*
 * Motion cards — a motion of motions.json packed so ANOTHER AI (or a person) can read it, change it and give it
 * back, and the studio / CLI can check it before it goes in. Format "tanu-motion/1":
 *
 *   { "format": "tanu-motion/1", "name": "sob", "kind": "motion" | "duet",
 *     "motion": { ...exactly the motions.json entry... (may carry "checks") },
 *     "timeline": [ "t=0.00 · start · armR 0.7 (near/right arm angle…), eyes squeeze", ... ],   // readable keys
 *     "guide": { units, fields: {armR: {range, doc}}, eyes, mouths, eases, actions, rules: [...], checks: {...} },
 *     "preview": { "frames": "sob.frames.png", "times": [0, 0.25, ...], "character": "tanu" } }
 *
 * checks: what the motion must DO, verified on the drawn character (MoVer-style: the animation comes with the
 * program that checks it, and failed checks go back to whoever wrote it). One check:
 *   { "at": 0.5 | "start" | "end" | "all" | [0.2, 0.6], "any": false, "who": "A" | "B",
 *     "expect": "handR.y > top.y", "why": "the hand is raised above the head" }
 * Operands are in BODY UNITS from the feet: x forward (the way the character faces), y UP. A character is about 34
 * units tall. Anchors: handR handL (screen right / left arm while facing right; R = the near arm), top (top of the
 * head), mouth, eyeL eyeR, shR shL (shoulders), feet (0, 0); every pose field (armR, hop, sq, eyes, mouth …) at
 * that time; `gap` = distance between the two characters of a duet. Expressions: a op b, a and b sums of terms
 * (number | name | name.x | name.y, joined by + -), op one of < <= > >= == !=  (== on numbers allows ±0.5).
 * Over a time range every frame (30 fps) must pass, or one frame with "any": true.
 *
 * Works in the studio (window.MM) and in Node (motion_card.mjs loads mascots.js + keyframes.js + this file).
 */
(function () {
  "use strict";
  const MM = window.MM;
  const FORMAT = "tanu-motion/1";
  const FPS = 30;
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const isDuet = (m) => !!(m && m.tracks);

  // ------------------------------------------------------------------------------ guide (shared with the AI prompt)
  const RULES = [
    "Keys: the first key at t = 0, the last at t = dur, in time order, 3-10 keys per track, numbers with at most 3 decimals.",
    "A field a key leaves out carries over from the keys before it. \"ease\" is how the motion ARRIVES at that key (default inOut).",
    "A loop's last key repeats the first key's values so the loop does not pop.",
    "Arm angles are radians: 0 hangs down, 1.57 points forward, 2.4-3 raised above the head, negative swings back.",
    "Animate like a 2D animator: a small anticipation the other way before a big move, the action, overshoot, settle. " +
      "ease \"back\" overshoots, \"out\" for a hit or throw, \"in\" for a fall, \"bounce\" for a landing, \"step\" for a snap.",
    "Squash (sq > 0) on landings and before jumps, stretch (sq < 0) in the air; lean into the movement.",
    "Change eyes / mouth only where the feeling changes.",
    "main: the arm that does the work (\"R\" or \"L\" = screen side), drawn in front of the body; the other arm supports from behind.",
    "base: a library action the keys are layered on (e.g. \"sit\" for work on the floor); keys override only what they name.",
    "Duets: tracks A and B play together; x = body units walked toward the partner (gait 1 while walking); " +
      "reachR / reachL = 1 when that hand rests on the partner at its contact point.",
  ];
  const CHECK_GUIDE = {
    what: "checks: what the motion must DO, verified on the drawn character at those times. Keep the ones you were given (they describe the intent); add checks for what you change.",
    units: "body units from the feet: x forward (the way it faces), y UP; a character is about 34 tall",
    anchors: "handR handL (R = the near / screen-right arm), top, mouth, eyeL, eyeR, shR, shL, feet; pose fields (armR, hop, sq, eyes, mouth …); gap (duets)",
    at: "a time in s | \"start\" | \"end\" | \"all\" | [from, to] (every frame at 30 fps must pass; \"any\": true = one frame is enough)",
    expect: "a op b — a, b: number | name | name.x | name.y joined by + -; op: < <= > >= == != (== on numbers allows ±0.5)",
    examples: [
      { at: [0.4, 0.6], expect: "handR.y > top.y", why: "the right hand is raised above the head" },
      { at: "end", expect: "hop == 0", why: "lands back on the ground" },
      { at: "all", any: true, expect: "eyes == happy", why: "it smiles at some point" },
    ],
  };
  function guide() {
    const fields = {};
    for (const [f, [a, b]] of Object.entries(MM.RANGE)) fields[f] = { range: [a, b], doc: MM.FIELD_DOC[f] || "" };
    return {
      character: "round chibi pixel mascots about 34 px tall (タヌ a tanuki, ピヨ a chick whose arms are wings, ダイフク a mochi, guests); one motion plays on every character",
      motion: '{"dur": s, "loop": bool, "base"?: action, "main"?: "R"|"L", "interp"?: "hold"|"channel", "keys": [KEY…], "checks"?: [CHECK…]}',
      duet: '{"dur": s, "sep": start distance (≈37), "tracks": {"A": [KEY…], "B": [KEY…]}, "main": {"A": "R", "B": "L"}, "contact"?: {"A": {"R": [x, y, maxLen]}}, "checks"?: [...]}',
      key: '{"t": s, "ease"?: name or [x1,y1,x2,y2], "eases"?: {field: ease}, "emit"?: event, "eyes"?: name, "mouth"?: name, …pose numbers}',
      fields,
      eyes: [...MM.EYES],
      mouths: [...MM.MOUTHS],
      eases: Object.keys(MM.EASE),
      actions: Object.keys(MM.ACT).filter((n) => !n.includes(".") && !n.startsWith("__")),
      rules: RULES,
      checks: CHECK_GUIDE,
    };
  }

  // ------------------------------------------------------------------------------ readable timeline
  const SHORT = {
    armR: "R arm", armL: "L arm", armFront: "far arm in front", sq: "squash", lean: "lean", hop: "hop", headTilt: "head tilt",
    headX: "head x", headY: "head y", legL: "L foot lift", legR: "R foot lift", tail: "tail", leaf: "leaf", turn: "turn",
    lookX: "look x", lookY: "look y", blush: "blush", cheek: "cheeks", tears: "tears", worry: "worry brows", reachR: "R hand on partner",
    reachL: "L hand on partner", x: "walked", gait: "walking",
  };
  function armWords(v) {
    if (v <= -0.3) return "swung back";
    if (v < 0.5) return "hanging";
    if (v < 1.2) return "half raised";
    if (v < 2.0) return "forward";
    if (v < 2.6) return "raised high";
    return "straight up";
  }
  function keyLine(k, prev, i, n) {
    const parts = [];
    for (const [f, v] of Object.entries(k)) {
      if (f === "t" || f === "ease" || f === "eases" || f === "emit") continue;
      if (prev && prev[f] === v) continue;
      if (f === "eyes" || f === "mouth") { parts.push(`${f} ${v}`); continue; }
      const hint = f === "armR" || f === "armL" ? ` (${armWords(v)})` : f === "sq" ? (v > 0.02 ? " (squashed)" : v < -0.02 ? " (stretched)" : "") : "";
      parts.push(`${SHORT[f] || f} ${v}${hint}`);
    }
    const tag = i === 0 ? "start" : i === n - 1 ? "end" : `ease ${JSON.stringify(k.ease ?? "inOut")}`;
    return `t=${Number(k.t).toFixed(2)} · ${tag}${k.emit ? ` · emits "${k.emit}"` : ""} · ${parts.join(", ") || "(holds)"}`;
  }
  function timeline(motion) {
    const tracks = isDuet(motion) ? Object.entries(motion.tracks) : [["", motion.keys || []]];
    const out = [];
    for (const [role, keys] of tracks) {
      let acc = null;
      keys.forEach((k, i) => {
        out.push(`${role ? role + " " : ""}${keyLine(k, acc, i, keys.length)}`);
        acc = { ...(acc || {}), ...k };
      });
    }
    return out;
  }

  // ------------------------------------------------------------------------------ card <-> json
  /** where things are on each character standing still, and with an arm raised: numbers to write checks with */
  function bodyRef(keys) {
    const out = {};
    const pick = (A) => Object.fromEntries(["top", "mouth", "handR", "handL", "shR"].filter((k) => A[k]).map((k) => [k, { x: Math.round(A[k].x * 10) / 10, y: Math.round(A[k].y * 10) / 10 }]));
    for (const key of keys) {
      if (!MM.DEFS[key]) continue;
      const rest = sampleAt("idle", { dur: 1 }, 0, { A: key }).A;
      const up = withMotion({ dur: 1, keys: [{ t: 0, armR: 2.9 }, { t: 1, armR: 2.9 }] }, (tmp, m) => sampleAt(tmp, m, 0.5, { A: key }).A);
      out[key] = { standing: pick(rest), armR_2_9: { handR: pick(up).handR } };
    }
    return out;
  }
  function make(name, motion, opts = {}) {
    const m = clone(motion);
    for (const k of Object.keys(m)) if (k.startsWith("_")) delete m[k];
    const g = guide();
    g.body = {
      note: "body units from the feet, x forward, y up. Arms are short: a paw raised high (armR 2.9) reaches about the eyes, not above the head.",
      ...bodyRef(opts.characters || ["tanu", "piyo", "daifuku"]),
    };
    return {
      format: FORMAT,
      name,
      kind: isDuet(m) ? "duet" : "motion",
      motion: m,
      timeline: timeline(m),
      guide: g,
      ...(opts.preview ? { preview: opts.preview } : {}),
    };
  }
  /** a card, {name, motion}, {"<name>": motion} or a bare motion (as text or object) -> {name, motion} */
  function parse(input, fallbackName = "imported_motion") {
    let js = input;
    if (typeof input === "string") {
      try { js = JSON.parse(input); } catch (e) {
        const m = input.match(/\{[\s\S]*\}/); // an answer with prose around the JSON
        if (!m) throw new Error("không đọc được JSON");
        js = JSON.parse(m[0]);
      }
    }
    if (Array.isArray(js)) js = js[0];
    if (!js || typeof js !== "object") throw new Error("JSON rỗng");
    if (js.format && js.format !== FORMAT) throw new Error(`định dạng ${js.format} (cần ${FORMAT})`);
    let name = js.name || fallbackName, motion = null;
    if (js.motion && typeof js.motion === "object") motion = js.motion;
    else if (js.keys || js.tracks) motion = js;
    else {
      const k = Object.keys(js).find((q) => js[q] && typeof js[q] === "object" && (js[q].keys || js[q].tracks));
      if (k) { name = k; motion = js[k]; }
    }
    if (!motion) throw new Error("JSON không có motion (keys / tracks)");
    motion = clone(motion);
    for (const k of Object.keys(motion)) if (k.startsWith("_")) delete motion[k];
    name = String(name).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || fallbackName;
    if (!/^[a-z]/.test(name)) name = "m_" + name;
    return { name, motion };
  }

  // ------------------------------------------------------------------------------ diff
  const fmt = (v) => (typeof v === "number" ? String(r3(v)) : JSON.stringify(v));
  function diff(before, after) {
    if (!before) return ["(động tác mới)"];
    const out = [];
    for (const f of ["dur", "loop", "base", "main", "interp", "sep", "layerOrder"]) {
      const a = before[f], b = after[f];
      if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${f}: ${a === undefined ? "—" : fmt(a)} → ${b === undefined ? "—" : fmt(b)}`);
    }
    if (JSON.stringify(before.contact) !== JSON.stringify(after.contact)) out.push("contact đổi");
    if (JSON.stringify(before.checks || []) !== JSON.stringify(after.checks || [])) out.push(`checks: ${(before.checks || []).length} → ${(after.checks || []).length}`);
    const tracksA = isDuet(before) ? before.tracks : { "": before.keys || [] };
    const tracksB = isDuet(after) ? after.tracks : { "": after.keys || [] };
    for (const role of new Set([...Object.keys(tracksA), ...Object.keys(tracksB)])) {
      const ka = tracksA[role] || [], kb = tracksB[role] || [];
      const tag = role ? `${role} ` : "";
      const n = Math.max(ka.length, kb.length);
      for (let i = 0; i < n; i++) {
        const a = ka[i], b = kb[i];
        if (!a) { out.push(`${tag}+ key ${i + 1} t=${fmt(b.t)}: ${Object.keys(b).filter((f) => f !== "t").map((f) => `${f} ${fmt(b[f])}`).join(", ")}`); continue; }
        if (!b) { out.push(`${tag}- key ${i + 1} t=${fmt(a.t)}`); continue; }
        const ch = [];
        for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (JSON.stringify(a[f]) === JSON.stringify(b[f])) continue;
          ch.push(`${f} ${a[f] === undefined ? "—" : fmt(a[f])} → ${b[f] === undefined ? "—" : fmt(b[f])}`);
        }
        if (ch.length) out.push(`${tag}key ${i + 1} (t=${fmt(b.t)}): ${ch.join(", ")}`);
      }
    }
    return out.length ? out : ["(không đổi)"];
  }

  // ------------------------------------------------------------------------------ checks (structure + meaning)
  /** a throwaway canvas: the studio's real one, or the Node stand-in installed by motion_card.mjs */
  let probeCanvas = null;
  function probeCtx() {
    if (!probeCanvas) {
      probeCanvas = document.createElement("canvas");
      probeCanvas.width = 320; probeCanvas.height = 200;
    }
    return probeCanvas.getContext("2d");
  }
  const TMP = "__card_probe";
  /** register a copy of the motion under a temporary name, run fn, always unregister */
  function withMotion(motion, fn) {
    const m = clone(motion);
    try {
      if (isDuet(m)) MM.defineDuet(TMP, m); else MM.defineMotion(TMP, m);
      return fn(TMP, m);
    } finally {
      MM.unregisterMotion(TMP);
    }
  }
  /** the drawn character(s) at time t: anchors in body units (x forward, y up from the feet) + the pose */
  function sampleAt(name, motion, t, who) {
    const s = 3, ctx = probeCtx();
    const one = (action, key, x, facing, partner) => {
      const m = MM.makeMascot(key, x, 180, { s, facing, seed: 0.3 });
      m.action = action; m.actionStart = 0; m.dist = t * 30; m.prevAction = null;
      if (partner) { m.baseX = x; m.dir = facing; }
      MM.updatePose(m, t);
      if (partner) { m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s; }
      return m;
    };
    const toBody = (m, A) => {
      const out = {};
      for (const [k, p] of Object.entries(A)) {
        if (!Array.isArray(p)) continue;
        out[k] = { x: ((p[0] - A.feet[0]) / m.s) * (m.facing || 1), y: (A.feet[1] - p[1]) / m.s };
      }
      out.handR = out.hand; out.handL = out.handF; out.shR = out.sh; out.shL = out.shF;
      return out;
    };
    if (isDuet(motion)) {
      const sep = (motion.sep || 37.4) * s;
      const A = one(`${name}.A`, who.A, 160 - sep / 2, 1, true), B = one(`${name}.B`, who.B, 160 + sep / 2, -1, true);
      if (MM.duetContact) MM.duetContact(name, A, B);
      const aA = MM.drawMascot(ctx, A), aB = MM.drawMascot(ctx, B);
      const gap = Math.abs(aA.feet[0] - aB.feet[0]) / s;
      return { A: { ...toBody(A, aA), pose: A.pose, gap }, B: { ...toBody(B, aB), pose: B.pose, gap } };
    }
    const m = one(name, who.A, 160, 1, false);
    const A = MM.drawMascot(ctx, m);
    return { A: { ...toBody(m, A), pose: m.pose } };
  }
  // a tiny, safe expression reader: sums of terms on both sides of one comparison
  const OPS = ["<=", ">=", "==", "!=", "<", ">"];
  function readSide(src, env) {
    const toks = src.replace(/-/g, " - ").replace(/\+/g, " + ").trim().split(/\s+/).filter(Boolean);
    let total = null, sign = 1, str = null;
    for (const tok of toks) {
      if (tok === "+") { sign = 1; continue; }
      if (tok === "-") { sign = -1; continue; }
      let v;
      if (/^-?\d+(\.\d+)?$/.test(tok)) v = Number(tok);
      else {
        const [a, b] = tok.split(".");
        const base = env[a] !== undefined ? env[a] : env.pose[a];
        if (base === undefined) {
          if (/^[a-z_]+$/i.test(tok) && !b) { str = tok; continue; } // a bare word: eyes == happy
          throw new Error(`không biết "${tok}"`);
        }
        v = b ? (base && typeof base === "object" ? base[b] : undefined) : base;
        if (v === undefined) throw new Error(`"${tok}" không có giá trị`);
        if (typeof v === "string") { str = v; continue; }
      }
      total = (total ?? 0) + sign * v;
      sign = 1;
    }
    return total === null ? str : total;
  }
  function evalExpect(expr, env) {
    const op = OPS.find((o) => expr.includes(o));
    if (!op) throw new Error(`"${expr}" thiếu phép so sánh (${OPS.join(" ")})`);
    const [l, r] = expr.split(op);
    const a = readSide(l, env), b = readSide(r, env);
    const num = typeof a === "number" && typeof b === "number";
    let ok;
    switch (op) {
      case "<": ok = a < b; break;
      case "<=": ok = a <= b; break;
      case ">": ok = a > b; break;
      case ">=": ok = a >= b; break;
      case "==": ok = num ? Math.abs(a - b) <= 0.5 : String(a) === String(b); break;
      default: ok = num ? Math.abs(a - b) > 0.5 : String(a) !== String(b);
    }
    return { ok, a: typeof a === "number" ? r2(a) : a, b: typeof b === "number" ? r2(b) : b };
  }
  function times(at, dur) {
    if (at === "start") return [0];
    if (at === "end") return [dur];
    let [a, b] = at === "all" || at === undefined ? [0, dur] : Array.isArray(at) ? at : [Number(at), Number(at)];
    a = Math.max(0, Math.min(dur, a)); b = Math.max(a, Math.min(dur, b));
    const out = [];
    for (let t = a; t <= b + 1e-9; t += 1 / FPS) out.push(r3(t));
    if (out[out.length - 1] < b - 1e-6) out.push(b);
    return out;
  }
  /** structure errors (checkMotion / checkDuet), the built-in loop check, then every check of motion.checks */
  function validate(name, motion, opts = {}) {
    const who = { A: opts.charA || "tanu", B: opts.charB || "piyo" };
    const errors = (isDuet(motion) ? MM.checkDuet(name, clone(motion)) : MM.checkMotion(name, clone(motion))).slice();
    const results = [];
    if (errors.length) return { ok: false, errors, checks: results };
    // a loop must come back to where it started (else it pops every cycle)
    if (motion.loop && !isDuet(motion)) {
      const ks = motion.keys, first = {}, last = {};
      for (const k of ks) Object.assign(last, k);
      for (const k of ks) for (const [f, v] of Object.entries(k)) if (!(f in first)) first[f] = v;
      const pops = Object.keys(MM.RANGE).filter((f) => typeof first[f] === "number" && Math.abs(first[f] - last[f]) > 0.02);
      if (pops.length) errors.push(`${name}: loop pops — the last key differs from the first on ${pops.map((f) => `${f} ${first[f]}→${last[f]}`).join(", ")}`);
    }
    const checks = Array.isArray(motion.checks) ? motion.checks : [];
    if (checks.length) {
      withMotion(motion, (tmp, m) => {
        const memo = new Map();
        const at = (t) => { if (!memo.has(t)) memo.set(t, sampleAt(tmp, m, t, who)); return memo.get(t); };
        for (const c of checks) {
          const res = { expect: c.expect, why: c.why || "", ok: false, detail: "" };
          try {
            if (typeof c.expect !== "string") throw new Error("thiếu \"expect\"");
            const role = c.who === "B" ? "B" : "A";
            const ts = times(c.at, m.dur);
            let pass = c.any ? false : true, fail = null, hit = null;
            for (const t of ts) {
              const env = at(t)[role];
              if (!env) throw new Error(`không có vai ${role}`);
              const r = evalExpect(c.expect, env);
              if (r.ok && c.any) { pass = true; hit = { t, ...r }; break; }
              if (!r.ok && !c.any) { pass = false; fail = { t, ...r }; break; }
            }
            res.ok = pass;
            res.detail = pass ? (hit ? `đạt tại t=${hit.t}` : `đạt (${ts.length} khung)`) : fail ? `sai tại t=${fail.t}: ${fail.a} vs ${fail.b}` : `không khung nào đạt trong ${ts.length} khung`;
          } catch (e) {
            res.detail = `lỗi: ${e.message}`;
          }
          results.push(res);
        }
      });
    }
    const failed = results.filter((r) => !r.ok);
    return { ok: !errors.length && !failed.length, errors, checks: results };
  }
  /** one message for a model: what to fix */
  function problems(v) {
    return [...v.errors, ...v.checks.filter((c) => !c.ok).map((c) => `check "${c.expect}"${c.why ? ` (${c.why})` : ""} — ${c.detail}`)];
  }

  // ------------------------------------------------------------------------------ the prompt for another AI
  function prompt(card, request = "") {
    return [
      `You are editing an animation of a procedural pixel-art mascot. Below is a motion card (format ${FORMAT}):`,
      "- `motion` is the data to edit (the exact entry of motions.json), `timeline` describes its keys in words,",
      "- `guide` lists every pose field with its range and meaning, the eyes / mouths / eases / actions you may use, and the rules,",
      "- `motion.checks` say what the motion must do; they are verified on the drawn character when you give it back.",
      card.preview ? `- the image ${card.preview.frames} shows the character at t = ${card.preview.times.join(", ")} s (left to right).` : "",
      "",
      request ? `Change requested: ${request}` : "Improve the motion where it looks stiff, keep its intent.",
      "",
      "Answer with ONLY the whole card as JSON, the same format, `name` unchanged unless asked; edit `motion` (and add checks",
      "for what you changed). Every number stays inside its range. Do not add fields that are not in the guide.",
      "",
      JSON.stringify(card, null, 1),
    ].filter((l) => l !== "").join("\n");
  }

  MM.MotionCard = { FORMAT, make, parse, diff, validate, problems, prompt, timeline, guide, RULES, CHECK_GUIDE, sampleAt: (name, motion, t, who) => withMotion(motion, (tmp, m) => sampleAt(tmp, m, t, who || { A: "tanu", B: "piyo" })) };

  // ------------------------------------------------------------------------------ character cards
  // A guest character (characters.json "guests") packed the same way, format "tanu-character/1":
  //   { "format": "tanu-character/1", "key": "kaeru", "spec": { kind, name, colors, … }, "guide": { fields, rules },
  //     "preview": { "frames": "kaeru.sheet.png", "cells": ["idle", "walk", …] } }
  // The studio's ✨ AI character prompt, its paste box and character_card.mjs (the MCP tools) read and check it here.
  const CHAR_FORMAT = "tanu-character/1";
  const KEY = /^[a-z][a-z0-9_]{1,23}$/;
  function charGuide() {
    const S = MM.GUEST_SCHEMA;
    return {
      kinds: {
        biped: `"biped" (a round chibi animal on short legs): {"kind": "biped", "name": katakana, "ears": ${JSON.stringify(S.biped.ears)}, "tail": ${JSON.stringify(S.biped.tail)}, "whiskers": bool, "stripes": bool, "bowtie": "#rrggbb" or omit, "height": 24-44 (default 34), "colors": {${S.biped.colors.join(", ")}}}`,
        bird: `"bird" (a tall wading bird): {"kind": "bird", "name": katakana, "colors": {${S.bird.colors.join(", ")}}}`,
      },
      colors: {
        biped: "fur = main colour, furD = its shadow (darker, a bit more saturated), furL = highlight, belly / bellyD = muzzle and belly, dark / darkD = ear tips, stripes, tail tip; ear (inner ear), nose, paw are optional",
        bird: "body / bodyD = feathers and their shadow, tail / tip = tail feathers, neck, crown = the cap, beak / beakD, leg",
      },
      rules: [
        "Colours are #rrggbb, soft and friendly (pastel body, readable against the dark outline #3a2620).",
        "Every shadow tone (furD, bellyD, darkD, bodyD, beakD) is clearly darker than its base.",
        "key: lowercase letters, digits and _ (2-24), not one of the main cast.",
      ],
      schema: S,
    };
  }
  function makeCharacter(key, spec, opts = {}) {
    return { format: CHAR_FORMAT, key, spec: clone(spec), guide: charGuide(), ...(opts.preview ? { preview: opts.preview } : {}) };
  }
  /** a card, {key, spec}, or a bare spec (as text or object) -> {key, spec}; a missing kind is a biped */
  function parseCharacter(input, fallbackKey = "guest") {
    let js = input;
    if (typeof input === "string") {
      try { js = JSON.parse(input); } catch (e) {
        const m = input.match(/\{[\s\S]*\}/);
        if (!m) throw new Error("không đọc được JSON");
        js = JSON.parse(m[0]);
      }
    }
    if (Array.isArray(js)) js = js[0];
    if (!js || typeof js !== "object") throw new Error("không đọc được JSON");
    if (js.format && js.format !== CHAR_FORMAT) throw new Error(`định dạng ${js.format} (cần ${CHAR_FORMAT})`);
    let key = js.key || fallbackKey;
    let spec = js.spec;
    if (!spec && (js.colors || js.kind)) { spec = { ...js }; delete spec.key; delete spec.format; }
    if (!spec || typeof spec !== "object") throw new Error("JSON không có spec nhân vật");
    spec = clone(spec);
    if (!spec.kind) spec.kind = "biped";
    return { key: String(key), spec };
  }
  const lum = (hex) => { const n = parseInt(String(hex).slice(1), 16); return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); };
  /** errors (it cannot be cast: mascots.js checkCharacter, a main-cast key) and warnings (shadows not darker) */
  function validateCharacter(key, spec) {
    const errors = MM.checkCharacter(key, spec || {});
    if ((MM.BUILTIN_DEFS || []).includes(key)) errors.push(`${key}: a main-cast character — pick another key`);
    const warnings = [];
    const c = (spec && spec.colors) || {};
    const pairs = spec && spec.kind === "bird" ? [["body", "bodyD"], ["beak", "beakD"]] : [["fur", "furD"], ["belly", "bellyD"], ["dark", "darkD"]];
    for (const [a, b] of pairs) if (/^#[0-9a-f]{6}$/i.test(c[a] || "") && /^#[0-9a-f]{6}$/i.test(c[b] || "") && lum(c[b]) >= lum(c[a]) - 6) warnings.push(`${key}: colors.${b} ${c[b]} is not darker than ${a} ${c[a]} (the shading reads flat)`);
    return { ok: !errors.length, errors, warnings };
  }
  /** the studio's ✨ prompt: a new character from a description, or (card) a change to this one */
  function characterPrompt(request, card) {
    const g = charGuide();
    const ex = ["neko", "tsuru"].filter((k) => MM.DEFS[k] && MM.DEFS[k].spec).map((k) => `"${k}": ${JSON.stringify(MM.DEFS[k].spec)}`).join("\n");
    if (card) {
      return [
        `You are editing a guest character of a procedural pixel-art mascot cast (round chibi animals about 32 px tall, two-tone shading, dark outline). Below is a character card (format ${CHAR_FORMAT}):`,
        "- `spec` is the data to edit (the exact entry of characters.json guests), `guide` lists every field and the rules.",
        card.preview ? `- the image ${card.preview.frames} shows it as ${card.preview.cells.join(", ")} (left to right).` : "",
        "",
        `Change requested: ${request || "make it more charming, keep who it is"}`,
        "",
        "Answer with ONLY the whole card as JSON, the same format, `key` unchanged unless asked. Use only the fields of the guide.",
        "",
        JSON.stringify(card, null, 1),
      ].filter((l) => l !== "").join("\n");
    }
    return [
      "You design a guest character for a procedural pixel-art mascot cast (round chibi animals about 32 px tall, two-tone shading, dark outline).",
      'Answer with ONLY one JSON object: {"key": "lowercase_id", "spec": SPEC}.',
      `SPEC for kind ${g.kinds.biped}`,
      `  ${g.colors.biped}.`,
      `SPEC for kind ${g.kinds.bird}`,
      ...g.rules.slice(0, 2),
      "Examples:", ex,
      `Request (may be Vietnamese or Japanese): ${request}`,
    ].join("\n");
  }
  MM.CharacterCard = { FORMAT: CHAR_FORMAT, KEY, make: makeCharacter, parse: parseCharacter, validate: validateCharacter, prompt: characterPrompt, guide: charGuide };
})();
