/*
 * Motions as DATA: keyframes of pose parameters (the same numbers every action uses: arms, lean,
 * squash, hop, head tilt, eyes, mouth... plus prop parameters such as rodA / rodBend), eased between
 * keys. A motion can sit on a `base` action (e.g. "sit") and only move what it names, so one file
 * works for every character of the cast. motions.json holds them; an AI can write new ones from a
 * text description because the format is small and checked (MM.checkMotion).
 *
 *   { "dur": 0.7, "loop": true, "base": "sit",
 *     "keys": [ {"t": 0, "armR": 0.9, "armL": 1.5}, {"t": 0.35, "armR": 1.5, "armL": 0.9, "ease": "inOut"}, ... ] }
 */
(function () {
  "use strict";
  const MM = window.MM;
  const EASE = {
    linear: (k) => k,
    in: (k) => k * k,
    out: (k) => 1 - (1 - k) * (1 - k),
    inOut: (k) => k * k * (3 - 2 * k),
    back: (k) => { const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); },
    bounce: (k) => { const n = 7.5625, d = 2.75; if (k < 1 / d) return n * k * k; if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75; if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375; return n * (k -= 2.625 / d) * k + 0.984375; },
    step: () => 0,
  };
  MM.EASE = EASE;
  // ranges an AI-written motion must stay inside (checked before it plays)
  const RANGE = { armL: [-1.2, 3.2], armR: [-1.2, 3.2], armFront: [0, 1], armMain: [0, 1], armRLen: [0.6, 2.8], armLLen: [0.6, 6], reachR: [0, 1], reachL: [0, 1], armRX: [-3, 4.5], armRY: [-3, 4], armRBend: [-1, 1], x: [-80, 80], gait: [0, 1], lean: [-0.8, 0.8], sq: [-0.3, 0.3], hop: [0, 30], headTilt: [-0.5, 0.5], headX: [-3, 3], headY: [-4, 4],
    legL: [-2, 5], legR: [-2, 5], footLx: [-5, 5], footRx: [-5, 5], tail: [-2, 2], leaf: [-1.5, 1.5], turn: [0, 1], lookX: [-1, 1], lookY: [-1, 1], blush: [0, 2], cheek: [0, 1.5],
    rodA: [-3.2, 1.2], rodBend: [0, 1.2], tears: [0, 1.5], worry: [0, 1] };
  const EYES = ["dot", "blink", "happy", "closed", "wide", "squeeze", "sad", "spiral", "star", "teary"];
  const MOUTHS = ["smile", "w", "open", "a", "e", "i", "o", "u", "flat", "wavy", "frown", "grin", "chomp", "chew", "small", "wail"];
  MM.RANGE = RANGE; MM.EYES = EYES; MM.MOUTHS = MOUTHS;
  // what each field does (the studio's tooltips and the AI prompt read this)
  MM.FIELD_DOC = {
    armR: "near/right arm angle, rad (0 down, 1.57 forward, 3 straight up)", armL: "far/left arm angle, rad (same as armR)",
    armFront: "1 = far arm comes in front too (two-handed work)", armMain: "1 = far arm is the main one (set by \"main\")",
    armRLen: "right arm length x", armLLen: "left arm length x", reachR: "weight of the right hand on the contact point (duets)",
    reachL: "weight of the left hand on the contact point (duets)", armRX: "right shoulder shift x (px)", armRY: "right shoulder shift y (px)",
    armRBend: "right elbow bend", x: "duets: units walked toward the partner", gait: "duets: 1 = feet walk",
    lean: "body lean, rad (+ forward)", sq: "squash (+) / stretch (-)", hop: "jump height, px", headTilt: "head tilt, rad",
    headX: "head shift x", headY: "head shift y", legL: "left foot lift", legR: "right foot lift", footLx: "left foot x", footRx: "right foot x",
    tail: "tail swing", leaf: "leaf / tuft swing", turn: "0 = faces the viewer, 1 = faces its direction", lookX: "pupils x", lookY: "pupils y (-1 up)",
    blush: "cheek blush", cheek: "puffed cheeks", rodA: "fishing rod angle (prop)", rodBend: "rod bend (prop)",
    tears: "tears: 0.25 a pool on the lower lid, 0.7+ a stream down the cheek and falling drops, 1.2+ a wider stream",
    worry: "sad brows: 1 = the inner ends raised (sad / teary eyes always have them)",
  };  MM.checkMotion = function checkMotion(name, m) {
    const errs = [];
    if (!(m.dur > 0 && m.dur <= 20)) errs.push(`${name}: dur ${m.dur} not in (0, 20]`);
    if (!Array.isArray(m.keys) || m.keys.length < 2) errs.push(`${name}: needs at least 2 keys`);
    let last = -1;
    for (const k of m.keys || []) {
      if (!(k.t >= 0 && k.t <= m.dur + 1e-6) || k.t < last) errs.push(`${name}: key t=${k.t} out of order / range`);
      last = k.t;
      for (const [f, v] of Object.entries(k)) {
        if (f === "t") continue;
        if (f === "ease") { if (!EASE[v]) errs.push(`${name}: unknown ease ${v}`); continue; }
        if (f === "eyes") { if (!EYES.includes(v)) errs.push(`${name}: unknown eyes ${v}`); continue; }
        if (f === "mouth") { if (!MOUTHS.includes(v)) errs.push(`${name}: unknown mouth ${v}`); continue; }
        if (f === "emit") continue; // events: sfx / particles at this key
        const r = RANGE[f];
        if (!r) errs.push(`${name}: unknown field ${f}`);
        else if (!(v >= r[0] && v <= r[1])) errs.push(`${name}: ${f}=${v} outside ${r}`);
      }
    }
    if (m.base && !MM.ACT[m.base] && !MM.MOTIONS[m.base]) errs.push(`${name}: unknown base ${m.base}`);
    if (m.main && m.main !== "R" && m.main !== "L") errs.push(`${name}: main must be "R" or "L" (screen side)`);
    return errs;
  };
  MM.MOTIONS = {};
  /** pose fields of motion `m` at time t (fields a key leaves out carry over from the keys before it) */
  MM.playKeys = function playKeys(m, t) {
    const T = m.loop ? ((t % m.dur) + m.dur) % m.dur : Math.max(0, Math.min(t, m.dur));
    const keys = m._filled;
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1].t <= T) i++;
    const a = keys[i], b = keys[i + 1];
    const k = b.t > a.t ? Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t))) : 1;
    const e = (EASE[b.ease] || EASE.inOut)(k);
    const out = {};
    for (const f in a) {
      if (f === "t" || f === "ease" || f === "emit") continue;
      const va = a[f], vb = b[f];
      out[f] = typeof va === "number" && typeof vb === "number" ? va + (vb - va) * e : (k < 1 ? va : vb);
    }
    return out;
  };
  MM.defineMotion = function defineMotion(name, m) {
    const errs = MM.checkMotion(name, m);
    if (errs.length) { console.error(errs.join("\n")); throw new Error(errs[0]); }
    const filled = [];
    let acc = {};
    for (const k of m.keys) { acc = { ...acc, ...k }; filled.push({ ...acc, ease: k.ease, emit: k.emit }); }
    // fields first named later still need a value at the start: take their first value
    for (const k of filled) for (const f of Object.keys(acc)) if (!(f in k)) { const first = m.keys.find((q) => f in q); k[f] = first[f]; }
    m._filled = filled;
    MM.MOTIONS[name] = m;
    MM.ACT[name] = (t, mascot) => {
      const k = MM.playKeys(m, t);
      const out = { ...(m.base ? MM.ACT[m.base](t, mascot) : {}), ...k };
      // "main": "R" | "L" (screen side): that arm is the main one, drawn in front; the other supports from behind
      if (m.main) out.armMain = (m.main === "R") === ((mascot.facing || 1) === 1) ? 0 : 1;
      if (k.gait > 0) { // footsteps follow the distance actually travelled (the scene moves x)
        const w = MM.ACT.walk(t, mascot);
        for (const f of ["legL", "legR", "footLx", "footRx", "hop", "tail", "leaf"]) if (w[f] != null) out[f] = (k[f] ?? 0) * (1 - k.gait) + w[f] * k.gait;
      }
      return out;
    };
  };
  /** a two-person motion: one file, a track per role, played in sync ("hug_duet.A", "hug_duet.B") */
  MM.DUETS = {};
  MM.checkDuet = function checkDuet(name, d) {
    const errs = [];
    if (!d.tracks || !d.tracks.A || !d.tracks.B) errs.push(`${name}: a duet needs tracks A and B`);
    if (d.sep != null && !(d.sep >= 5 && d.sep <= 120)) errs.push(`${name}: sep ${d.sep} not in [5, 120] (start distance, body units)`);
    for (const role in d.tracks || {}) errs.push(...MM.checkMotion(`${name}.${role}`, { dur: d.dur, base: d.base, main: (d.main || {})[role], keys: d.tracks[role] }));
    for (const [role, c] of Object.entries(d.contact || {})) {
      if (role !== "A" && role !== "B") { errs.push(`${name}: contact role ${role} (A or B)`); continue; }
      for (const [hand, v] of Object.entries(c)) {
        if (hand !== "R" && hand !== "L") errs.push(`${name}: contact.${role}.${hand} (R or L)`);
        else if (!Array.isArray(v) || v.length < 2 || v.length > 3 || v.some((n) => !(Math.abs(n) <= 40))) errs.push(`${name}: contact.${role}.${hand} = [x, y, maxLen?] within ±40`);
      }
    }
    return errs;
  };
  MM.defineDuet = function defineDuet(name, d) {
    const errs = MM.checkDuet(name, d);
    if (errs.length) { console.error(errs.join("\n")); throw new Error(errs[0]); }
    MM.DUETS[name] = d;
    for (const role in d.tracks) MM.defineMotion(`${name}.${role}`, { dur: d.dur, base: d.base, main: (d.main || {})[role], keys: d.tracks[role] });
  };
  MM.unregisterMotion = function unregisterMotion(name) {
    delete MM.MOTIONS[name];
    delete MM.DUETS[name];
    const builtin = MM.BUILTIN_ACT || [];
    if (!builtin.includes(name)) delete MM.ACT[name];
    for (const role of ["A", "B"]) {
      const sub = `${name}.${role}`;
      delete MM.MOTIONS[sub];
      if (!builtin.includes(sub)) delete MM.ACT[sub];
    }
  };
  MM.clearMotions = function clearMotions(keepPrefix = "__") {
    const names = new Set([...Object.keys(MM.MOTIONS), ...Object.keys(MM.DUETS)]);
    for (const k of names) {
      if (keepPrefix && k.startsWith(keepPrefix)) continue;
      MM.unregisterMotion(k.replace(/\.[AB]$/, ""));
    }
  };
  MM.loadMotions = function loadMotions(js) {
    for (const k in js) { if (k.startsWith("_")) continue; if (js[k].tracks) MM.defineDuet(k, js[k]); else MM.defineMotion(k, js[k]); }
  };
  /** motions.json + characters.json (the studio's saved cast: palette, guests); a missing characters.json is fine */
  MM.loadData = async function loadData() {
    const js = await fetch("motions.json").then((r) => r.json());
    try { const r = await fetch("characters.json"); if (r.ok && MM.loadCharacters) MM.loadCharacters(await r.json()); } catch (e) { /* optional */ }
    MM.loadMotions(js);
    return js;
  };
  /** duet: x (units toward the partner) moves the pair; m.baseX and m.dir (+1 / -1: where the partner is) come from the scene */
  MM.duetPlace = function duetPlace(m) {
    const nx = m.baseX + m.dir * (m.pose.x || 0) * m.s;
    m.dist += Math.abs(nx - m.x) / m.s; m.x = nx;
  };
  /**
   * Duet contact as data: "contact": {"A": {"R": [x, y, maxLen]}} = A's right hand rests on the partner at (x, y),
   * in the PARTNER's units (x along the way the partner faces, y up from its feet), weighted by A's reachR / reachL.
   * A bird's far wing (def.wingReach) bends round the partner instead of reaching.
   */
  MM.duetContact = function duetContact(name, A, B) {
    const d = MM.DUETS[name];
    if (!d || !d.contact) return;
    for (const [role, m, o] of [["A", A, B], ["B", B, A]]) {
      const c = d.contact[role];
      if (!c) continue;
      for (const hand of ["R", "L"]) {
        if (!c[hand]) continue;
        const [lx, ly, maxLen] = c[hand];
        const T = [o.x + lx * o.s * (o.facing || 1), o.y + ly * o.s];
        if (hand === "L" && m.def.wingReach) {
          const w = Math.max(0, Math.min(1, m.pose.reachL || 0)), aL = m.pose.armL || 0;
          if (w > 0.02) {
            const def = [-9.4 - aL * 0.8, -7.6 - aL * 2.4], tx = ((T[0] - m.x) / m.s) * (m.facing || 1), ty = (T[1] - m.y) / m.s;
            m.pose.wingLX = def[0] + (tx - def[0]) * w; m.pose.wingLY = def[1] + (ty - def[1]) * w;
          } else { delete m.pose.wingLX; delete m.pose.wingLY; }
        } else MM.applyReach(m, T, hand, maxLen);
      }
    }
  };
  /** draw a duet in contact order: B's main arm behind A, A's body, B's body, A's main arm over B */
  MM.drawDuet = function drawDuet(A, B, draw) {
    if ((A.pose.reachR || 0) > 0.3) { draw(B, { only: "armN" }); draw(A, { skip: "armN" }); draw(B, { skip: "armN" }); draw(A, { only: "armN" }); }
    else { draw(A); draw(B); }
  };
  /** events (sfx, particles) of the keys crossed between t0 and t1 */
  MM.motionEvents = function motionEvents(name, t0, t1) {
    const m = MM.MOTIONS[name];
    if (!m) return [];
    const out = [];
    const wrap = (t) => (m.loop ? ((t % m.dur) + m.dur) % m.dur : t);
    const a = wrap(t0), b = wrap(t1);
    for (const k of m.keys) if (k.emit && (a <= b ? k.t > a && k.t <= b : k.t > a || k.t <= b)) out.push(k.emit);
    return out;
  };
})();
