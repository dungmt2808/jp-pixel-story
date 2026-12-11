/*
 * ころころ村 — a one-minute motion demo: a fixed mascot cast walking, running, hopping and rolling
 * through a parallax village, shaking a kaki tree, catching and sharing the fruit, a close-up dialogue
 * with lip sync, and sunset into night. Every Japanese line teaches the verb the mascots act out.
 *
 *  index.html                 autoplay (a virtual cursor plays the interactions)
 *  index.html?interactive=1   you play: tap the tree, drag the kaki, tap the friends
 *  index.html?record=1        the recorder drives window.__frame(i) on a fixed 30 fps clock
 */
import * as MM from "./mm.js";
(function () {
  "use strict";
  const LW = 320, LH = 200, SC = 3, SW = LW * SC, SH = LH * SC, CAP = 120;
  const params = new URLSearchParams(location.search);
  const RECORD = params.get("record") === "1";
  const INTERACTIVE = params.get("interactive") === "1";

  // ---------------------------------------------------------------------------------- canvases
  const screen = document.getElementById("screen");
  screen.width = SW;
  screen.height = SH + CAP;
  const D = screen.getContext("2d");
  const lo = document.createElement("canvas");
  lo.width = LW; lo.height = LH;
  const L = lo.getContext("2d");
  const layer = document.createElement("canvas");
  layer.width = LW; layer.height = LH;
  const Y = layer.getContext("2d");
  const mask = document.createElement("canvas");
  mask.width = LW; mask.height = LH;
  const MK = mask.getContext("2d");
  const prev = document.createElement("canvas");
  prev.width = SW; prev.height = SH;
  const PV = prev.getContext("2d");
  for (const c of [D, L, Y, PV]) c.imageSmoothingEnabled = false;

  const JA = '"DotGothic16", "IPAGothic", sans-serif';
  const VI = '"BeVN", "Be Vietnam Pro", sans-serif';

  // ---------------------------------------------------------------------------------- state
  const FEET = MM.FEET;
  const S = {
    t: 0, cam: 0, follow: null, camLead: 110, camGoal: null, shot: "wide", tod: 0, todGoal: 0, todSpeed: 0.4,
    shake: 0, fruitsOn: MM.FRUITS.map(() => true), particles: [], items: [], tasks: [],
    caption: null, prompt: null, labels: [], counter: null, title: null, endCard: null,
    cursor: { x: 160, y: 120, visible: false, down: false, ripple: -9 }, fadeStart: -9, drag: null, caught: 0, fed: false, tapped: {},
    done: false, events: [], voice: {}, started: RECORD,
  };
  // ---------------------------------------------------------------------------------- sound (events)
  // Record mode only logs {t, kind, name}; record.cjs mixes them into the MP4. Live mode plays them.
  const audioCache = {};
  let bgmEl = null;
  function playLive(file, vol = 1, loop = false) {
    if (RECORD || !S.started) return null;
    try { const a = new Audio(file); a.volume = vol; a.loop = loop; a.play().catch(() => {}); return a; } catch (e) { return null; }
  }
  const SFXVOL = { pop: 0.5, boing: 0.45, whoosh: 0.35, rustle: 0.6, chime: 0.5, chomp: 0.55, ding: 0.45, tap: 0.5, blip: 0.3, bell: 0.4, swish: 0.35, step: 0.2 };
  function sfx(name) {
    S.events.push({ t: S.t, kind: "sfx", name, vol: SFXVOL[name] ?? 0.5 });
    playLive(`audio/sfx_${name}.wav`, SFXVOL[name] ?? 0.5);
  }
  function bgm(name) {
    S.events.push({ t: S.t, kind: "bgm", name });
    if (bgmEl) { bgmEl.pause(); bgmEl = null; }
    if (name !== "stop") bgmEl = playLive(`audio/bgm_${name}.wav`, name === "day" ? 0.28 : 0.35, true);
  }
  const cast = {
    tanu: MM.makeMascot("tanu", -40, FEET, { seed: 0.2 }),
    piyo: MM.makeMascot("piyo", -70, FEET + 3, { seed: 1.1 }),
    daifuku: MM.makeMascot("daifuku", -100, FEET + 5, { seed: 2.3 }),
  };
  const close = {
    tanu: MM.makeMascot("tanu", 92, 198, { s: 3, seed: 0.2 }),
    piyo: MM.makeMascot("piyo", 236, 198, { s: 3, facing: -1, seed: 1.1 }),
    daifuku: MM.makeMascot("daifuku", 164, 260, { s: 2.6, seed: 2.3 }),
  };
  for (const m of [...Object.values(cast), ...Object.values(close)]) { m.z = 0; m.vz = 0; m.goal = null; m.hold = null; m.emote = null; }
  close.tanu.turnOverride = 0.55;
  close.piyo.turnOverride = 0.55;

  // ---------------------------------------------------------------------------------- helpers
  const act = (m, a) => MM.setAction(m, a, S.t);
  function* wait(s) { const end = S.t + s; while (S.t < end - 1e-6) yield; }
  function* until(fn) { while (!fn()) yield; }
  function spawn(gen) { S.tasks.push(gen); }
  function walk(m, x, speed, action = "walk", then = "idle") { m.goal = { x, speed, action, then }; act(m, action); if (action === "run" || action === "roll") sfx("whoosh"); }
  function* walkTo(m, x, speed, action, then) { walk(m, x, speed, action, then); yield* until(() => !m.goal); }
  function jump(m, vz, action = "surprise") { m.vz = vz; m.z = Math.max(m.z, 0.01); act(m, action); sfx("boing"); }
  function emote(m, kind, dur = 1.4) { m.emote = { kind, start: S.t, dur }; }
  const kana = (ruby) => ruby.replace(/\{([^|}]+)\|([^}]+)\}/g, "$2");
  /** A line of dialogue (or narration when m is null): caption + lip sync; returns its display time. */
  function say(m, ruby, vi, who) {
    S.caption = { who: who || (m ? m.def.name : ""), color: m ? NAMECOL[m.key] : "#c9b37e", ruby, vi, start: S.t };
    let d = 1.6;
    const clip = S.voice[ruby];
    if (clip) {
      S.events.push({ t: S.t, kind: "voice", file: clip.file });
      playLive(clip.file, 1);
    }
    if (m) {
      const tl = MM.lipTimeline(kana(ruby));
      if (clip) { tl.env = clip.env; tl.audioDur = clip.dur; tl.scale = (clip.dur * 0.9) / Math.max(0.2, tl.duration); }
      m.lip = tl; m.lipStart = S.t;
      S.talker = m; S.talkUntil = S.t + (clip ? clip.dur : tl.duration);
      d = clip ? Math.max(1.3, clip.dur + 0.45) : Math.max(1.6, tl.duration + 0.7);
    } else d = clip ? Math.max(1.6, clip.dur + 0.55) : Math.max(2.0, kana(ruby).length * 0.11 + 0.9);
    return d;
  }
  function* sayW(m, ruby, vi, extra = 0) { yield* wait(say(m, ruby, vi) + extra); }
  function label(target, ruby, vi, dur = 2.6, dy = -14) { S.labels.push({ target, ruby, vi, start: S.t, dur, dy }); sfx("blip"); }
  function setPrompt(p) { S.prompt = p; if (p) sfx("bell"); }
  const NAMECOL = { tanu: "#e7a865", piyo: "#ffd84a", daifuku: "#ff8fa0" };
  function setShot(shot) {
    PV.drawImage(screen, 0, 0, SW, SH, 0, 0, SW, SH);
    S.fadeStart = S.t;
    S.shot = shot;
    S.labels = [];
    sfx("swish");
  }
  function dust(x, y, n = 5, world = true, s = 1) { MM.dustPuffs(S.particles, x, y, n, s, { col: "#f4e8cc", shade: "#d8c29a" }, world); }
  function sparkle(x, y, n = 6, world = true) {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; S.particles.push({ k: "spark", x, y, vx: Math.cos(a) * 26, vy: Math.sin(a) * 26 - 8, age: 0, life: 0.6, world }); }
  }
  function hearts(x, y, n = 3, world = true) {
    sfx("ding");
    for (let i = 0; i < n; i++) S.particles.push({ k: "heart", x: x + (i - 1) * 7, y, vx: (i - 1) * 4, vy: -18 - i * 4, age: -i * 0.15, life: 1.3, world });
  }
  function crumbs(x, y, world = true) {
    for (let i = 0; i < 4; i++) S.particles.push({ k: "crumb", x, y, vx: (i - 1.5) * 14, vy: -20 - i * 5, age: 0, life: 0.9, world, ground: y + 18 });
  }

  // ---------------------------------------------------------------------------------- input (user or bot)
  const TREE_BOX = () => ({ x0: MM.KAKI_X - 44 - S.cam, x1: MM.KAKI_X + 44 - S.cam, y0: MM.PATH_TOP - 96, y1: MM.PATH_TOP - 30 });
  function mascotAt(x, y) {
    let best = null, bd = 1e9;
    for (const m of Object.values(cast)) {
      const mx = m.x - S.cam, my = m.y - m.def.height / 2;
      const d = Math.hypot(mx - x, my - y);
      if (d < 20 && d < bd) { best = m; bd = d; }
    }
    return best;
  }
  function pointerDown(x, y) {
    const pr = S.prompt;
    S.cursor.ripple = S.t;
    sfx("tap");
    if (!pr) return;
    if (pr.kind === "shake") {
      const b = TREE_BOX();
      if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) shakeTree();
    } else if (pr.kind === "drag") {
      const it = S.items.find((i) => i.draggable && Math.hypot(i.x - S.cam - x, i.y - y) < 14);
      if (it) { S.drag = it; if (it.held) it.held.hold = null; it.held = null; }
    } else if (pr.kind === "tap") {
      const m = mascotAt(x, y);
      if (m) tapFriend(m);
    }
  }
  function pointerMove(x, y) { if (S.drag) { S.drag.x = x + S.cam; S.drag.y = y; } }
  function pointerUp(x, y) {
    if (!S.drag) return;
    const it = S.drag;
    S.drag = null;
    const d = cast.daifuku;
    if (Math.hypot(it.x - d.x, it.y - (d.y - 12)) < 26) feed(it);
    else { it.vy = 0; it.falling = true; }
  }
  let shakeCount = 0;
  const DROP_ORDER = [1, 0, 2];
  const HOME = { tanu: 630, piyo: 690, daifuku: 745 };
  function shakeTree() {
    S.shake = 1;
    sfx("rustle");
    shakeCount++;
    for (let i = 0; i < 4; i++) S.particles.push({ k: "leaf", x: MM.KAKI_X + (MM.hash(shakeCount * 7 + i) - 0.5) * 70, y: MM.PATH_TOP - 70 + MM.hash(i * 3 + shakeCount) * 20, vx: (MM.hash(i + shakeCount * 2) - 0.5) * 20, vy: 8, age: 0, life: 2.2, world: true });
    if (shakeCount % 2 === 0) {
      const n = shakeCount / 2 - 1;
      if (n < DROP_ORDER.length) {
        const fi = DROP_ORDER[n];
        S.fruitsOn[fi] = false;
        const [fx, fy] = MM.FRUITS[fi];
        const catcher = [cast.piyo, cast.tanu, cast.daifuku][n];
        const it = { k: "kaki", x: MM.KAKI_X + fx, y: MM.PATH_TOP + 2 + fy, vy: 0, falling: false, waiting: S.t, catcher, idx: n };
        S.items.push(it);
        // the friend runs under the falling fruit
        walk(catcher, it.x - 2, 70, "run", "catch");
        catcher.facing = it.x > catcher.x ? 1 : -1;
      }
    }
  }
  function caughtBy(it, m) {
    it.falling = false; it.waiting = null;
    it.held = m;
    m.hold = it;
    S.caught++;
    sfx("chime");
    sparkle(m.x, m.y - m.def.height - 4);
    if (m.key === "daifuku") { // the mochi cannot wait: one bite
      it.eating = S.t; act(m, "eat");
      spawn((function* () { yield* wait(1.3); act(m, "idle"); m.hold = null; it.k = "gone"; })());
      return;
    }
    act(m, "happy");
    emote(m, "note", 1.2);
    spawn((function* () { yield* wait(1.1); walk(m, HOME[m.key], 40, "walk", "idle"); yield* until(() => !m.goal); m.facing = m.key === "daifuku" ? -1 : 1; })());
  }
  function feed(it) {
    const d = cast.daifuku;
    it.held = d; it.eating = S.t; it.draggable = false;
    d.hold = it;
    S.fed = true;
  }
  function tapFriend(m) {
    if (S.tapped[m.key]) return;
    S.tapped[m.key] = true;
    if (m.key === "tanu") { act(m, "laugh"); say(cast.tanu, "くすぐったい！", "Nhột quá!"); emote(m, "note", 1.2); }
    else if (m.key === "piyo") { jump(m, 70, "surprise"); emote(m, "excl", 1.0); say(cast.piyo, "ピヨッ！", "Píu!"); }
    spawn((function* () { yield* wait(1.4); act(m, "idle"); })());
  }

  // bot: a virtual cursor that plays the interactions in autoplay
  function* botMove(x, y, dur = 0.45) {
    const c = S.cursor, x0 = c.x, y0 = c.y, t0 = S.t;
    c.visible = true;
    while (S.t < t0 + dur) { const k = (S.t - t0) / dur, e = k * k * (3 - 2 * k); c.x = x0 + (x - x0) * e; c.y = y0 + (y - y0) * e; pointerMove(c.x, c.y); yield; }
    c.x = x; c.y = y; pointerMove(x, y);
  }
  function* botTap(x, y) { yield* botMove(x, y); S.cursor.down = true; pointerDown(x, y); yield* wait(0.09); S.cursor.down = false; pointerUp(x, y); yield* wait(0.12); }
  function* botDrag(x0, y0, x1, y1) {
    yield* botMove(x0, y0);
    S.cursor.down = true; pointerDown(x0, y0); yield* wait(0.15);
    yield* botMove(x1, y1, 1.0);
    yield* wait(0.1); S.cursor.down = false; pointerUp(x1, y1);
  }

  // ---------------------------------------------------------------------------------- the script
  function* main() {
    const { tanu, piyo, daifuku } = cast;
    // A. title: the three friends drop in
    S.cam = 0;
    tanu.x = 128; piyo.x = 165; daifuku.x = 200;
    for (const m of [tanu, piyo, daifuku]) { m.hidden = true; act(m, "surprise"); }
    tanu.dropAt = 0.3; piyo.dropAt = 0.65; daifuku.dropAt = 1.0;
    bgm("day");
    S.title = { ja: "ころころ{村|むら}", sub: "うごく ことば  ·  Làng Tròn Vo — từ vựng chuyển động", start: 0 };
    yield* wait(2.2);
    for (const m of [tanu, piyo, daifuku]) act(m, "wave");
    emote(piyo, "note", 1.4);
    yield* wait(1.6);
    S.title = null;
    // B. walk / run / hop / roll through the village
    for (const m of [tanu, piyo, daifuku]) act(m, "idle");
    yield* sayW(tanu, "みんなで {柿|かき}の{木|き}へ {行|い}こう！", "Cả nhóm cùng đi tới cây hồng nào!", 0.1);
    S.follow = tanu; S.camLead = 110;
    walk(tanu, 2000, 36); walk(piyo, 2000, 36); walk(daifuku, 2000, 34);
    say(null, "タヌは {歩|ある}きます。", "Tanu đi bộ.", "ナレーター");
    label(tanu, "{歩|ある}く", "đi bộ", 2.6);
    yield* wait(3.0);
    walk(piyo, 690, 85, "run", "idle");
    emote(piyo, "excl", 0.9);
    say(null, "ピヨは {走|はし}ります！", "Piyo chạy!", "ナレーター");
    label(piyo, "{走|はし}る", "chạy", 2.4);
    yield* wait(2.6);
    S.follow = daifuku; S.camLead = 150;
    walk(daifuku, 2000, 40, "walk");
    say(null, "ダイフクは ぴょんぴょん {跳|と}びます。", "Daifuku nhảy tưng tưng.", "ナレーター");
    label(daifuku, "{跳|と}ぶ", "nhảy", 2.4);
    yield* wait(2.6);
    walk(daifuku, 745, 72, "roll", "idle");
    walk(tanu, 630, 70, "run", "idle");
    say(null, "ころころ {転|ころ}がります！", "Lăn lông lốc!", "ナレーター");
    label(daifuku, "{転|ころ}がる", "lăn", 2.4, -20);
    yield* wait(1.2);
    S.follow = null; S.camGoal = MM.KAKI_X - 165;
    yield* until(() => !tanu.goal && !daifuku.goal && !piyo.goal);
    tanu.facing = 1; piyo.facing = 1; daifuku.facing = -1;
    // C. the kaki tree: shake it, catch the fruit
    act(piyo, "lookup");
    emote(tanu, "excl", 1.0);
    jump(tanu, 50, "surprise");
    yield* wait(0.5);
    act(tanu, "lookup");
    S.labels.push({ fixed: [MM.KAKI_X - 6, MM.PATH_TOP - 98], ruby: "{柿|かき}の{木|き}", vi: "cây hồng", start: S.t, dur: 3.0 });
    yield* sayW(tanu, "あっ、{柿|かき}が なってる！", "Ơ, cây đang có quả hồng kìa!", 0.1);
    act(piyo, "happy");
    yield* sayW(piyo, "{食|た}べたい！", "Muốn ăn quá!", 0);
    act(piyo, "idle"); act(tanu, "idle");
    setPrompt({ kind: "shake", ja: "{木|き}を ゆらそう！", vi: "Chạm liên tục vào cây để rung" });
    S.counter = { have: () => S.caught, need: 3 };
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.4);
      for (let i = 0; i < 6; i++) {
        const b = TREE_BOX();
        yield* botTap((b.x0 + b.x1) / 2 + (i % 2 ? 12 : -10), b.y0 + 30 + (i % 3) * 4);
        yield* wait(i % 2 ? 1.5 : 0.25);
      }
      S.cursor.visible = false;
    })());
    let lastCaught = 0;
    while (S.caught < 3) {
      if (S.caught > lastCaught) {
        lastCaught = S.caught;
        if (S.caught === 1) { say(piyo, "とれた！", "Bắt được rồi!"); label(piyo, "{取|と}れる", "lấy được", 2.0); }
        if (S.caught === 2) say(tanu, "{取|と}れた！", "Mình lấy được rồi!");
      }
      if (S.shake > 0.95 && S.caught === 0 && !S.shookOnce) { S.shookOnce = true; S.labels.push({ fixed: [MM.KAKI_X + 24, MM.PATH_TOP - 80], ruby: "ゆらす", vi: "rung, lắc", start: S.t, dur: 2.2 }); }
      yield;
    }
    say(daifuku, "ぱくっ！", "Ực!");
    label(daifuku, "{食|た}べる", "ăn", 2.2);
    yield* wait(1.6);
    S.prompt = null; S.counter = null;
    act(tanu, "happy"); act(piyo, "happy");
    yield* sayW(null, "{柿|かき}が みっつ {取|と}れました。", "Hái được ba quả hồng.", 0);
    act(tanu, "idle"); act(piyo, "idle");
    // D. share with Daifuku (drag), then tap the friends
    act(daifuku, "cry");
    emote(daifuku, "sweat", 2.4);
    yield* sayW(daifuku, "もっと {食|た}べたい…", "Còn muốn ăn nữa cơ…", 0.1);
    act(daifuku, "idle"); daifuku.eyesOverride = "sad";
    const gift = tanu.hold;
    gift.draggable = true;
    setPrompt({ kind: "drag", ja: "ダイフクに {柿|かき}を あげよう", vi: "Kéo quả hồng của Tanu cho Daifuku" });
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.5);
      yield* botDrag(gift.x - S.cam, gift.y, daifuku.x - S.cam - 2, daifuku.y - 12);
      S.cursor.visible = false;
    })());
    yield* until(() => S.fed);
    S.prompt = null;
    daifuku.eyesOverride = null;
    act(daifuku, "eat");
    label(tanu, "あげる", "cho, tặng", 2.2);
    yield* sayW(daifuku, "いただきます！", "Con xin phép ăn ạ!", 0.4);
    act(daifuku, "happy");
    daifuku.hold = null;
    hearts(daifuku.x, daifuku.y - 30);
    emote(daifuku, "heart", 1.6);
    yield* sayW(daifuku, "おいしい！", "Ngon quá!", 0.2);
    act(daifuku, "idle");
    setPrompt({ kind: "tap", ja: "みんなに さわってみよう", vi: "Chạm vào Tanu và Piyo" });
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.3);
      yield* botTap(tanu.x - S.cam, tanu.y - 16);
      yield* wait(1.5);
      yield* botTap(piyo.x - S.cam, piyo.y - 12);
      yield* wait(0.6);
      S.cursor.visible = false;
    })());
    yield* until(() => S.tapped.tanu && S.tapped.piyo);
    yield* wait(1.6);
    S.prompt = null;
    // E. close-up dialogue (same characters at 3x, still crisp pixel art)
    setShot("close");
    act(close.tanu, "idle"); act(close.piyo, "idle");
    close.daifuku.hidden = true;
    yield* wait(0.5);
    yield* sayW(close.piyo, "タヌくん、ありがとう！", "Cảm ơn cậu nhé, Tanu!", 0);
    act(close.piyo, "bow");
    label(close.piyo, "お{辞儀|じぎ}", "cúi chào", 1.8, -6);
    yield* wait(1.7);
    act(close.piyo, "idle");
    act(close.tanu, "laugh");
    yield* sayW(close.tanu, "どういたしまして！", "Không có gì đâu!", 0);
    act(close.tanu, "idle");
    close.daifuku.hidden = false; close.daifuku.y = 198; close.daifuku.z = 0.01; close.daifuku.vz = 150; act(close.daifuku, "happy");
    yield* wait(0.3);
    act(close.tanu, "surprise"); act(close.piyo, "surprise");
    yield* wait(0.5);
    act(close.tanu, "laugh"); act(close.piyo, "happy");
    yield* sayW(close.daifuku, "ごちそうさまでした！", "Cảm ơn vì bữa ăn ngon!", 0.3);
    for (const k in close) act(close[k], "idle");
    // F. sunset -> night under the tree
    setShot("wide");
    S.cam = MM.KAKI_X - 165; S.camGoal = S.cam;
    tanu.x = 660; piyo.x = 690; daifuku.x = 722;
    tanu.facing = 1; piyo.facing = 1; daifuku.facing = -1;
    for (const m of [tanu, piyo, daifuku]) { act(m, "idle"); m.hold = null; m.emote = null; }
    S.items = [];
    S.todGoal = 1; S.todSpeed = 0.45;
    say(null, "{夕方|ゆうがた}に なりました。", "Trời đã về chiều.", "ナレーター");
    yield* wait(2.4);
    S.todGoal = 2; S.todSpeed = 0.45;
    bgm("night");
    act(daifuku, "yawn");
    yield* sayW(daifuku, "ふわぁ…", "Oáp…", 0.3);
    act(piyo, "yawn");
    say(null, "{夜|よる}に なりました。", "Đêm đã xuống.", "ナレーター");
    yield* wait(2.2);
    for (const m of [tanu, piyo, daifuku]) act(m, "sleep");
    emote(daifuku, "zzz", 9); emote(piyo, "zzz", 9); emote(tanu, "zzz", 9);
    label(tanu, "{寝|ね}る", "ngủ", 2.6);
    yield* sayW(null, "おやすみなさい。", "Chúc ngủ ngon.", 0);
    yield* wait(1.0);
    S.endCard = { start: S.t };
    bgm("stop");
    yield* wait(2.6);
    S.done = true;
  }

  // ---------------------------------------------------------------------------------- simulation
  const DT = 1 / 60;
  function step() {
    S.t += DT;
    // run script tasks
    for (let i = 0; i < S.tasks.length; i++) { const r = S.tasks[i].next(); if (r.done) { S.tasks.splice(i, 1); i--; } }
    const ms = S.shot === "wide" ? Object.values(cast) : Object.values(close);
    for (const m of [...Object.values(cast), ...Object.values(close)]) {
      if (m.dropAt != null && S.t >= m.dropAt) { m.hidden = false; m.z = 110; m.vz = 0; m.dropAt = null; }
      if (m.hidden) continue;
      if (m.goal) {
        const dx = m.goal.x - m.x;
        const stepx = Math.sign(dx) * Math.min(Math.abs(dx), m.goal.speed * DT);
        m.x += stepx; m.dist += Math.abs(stepx);
        if (Math.abs(dx) > 0.5) m.facing = dx > 0 ? 1 : -1;
        if (m.goal.action === "run" && Math.floor(m.dist / 22) !== Math.floor((m.dist - Math.abs(stepx)) / 22)) dust(m.x - m.facing * 6, m.y, 3, m.s === 1);
        if (Math.abs(m.goal.x - m.x) < 0.5) { const then = m.goal.then; m.goal = null; act(m, then); }
      }
      if (m.z > 0) {
        m.vz -= 420 * DT;
        m.z += m.vz * DT;
        if (m.z <= 0) { m.z = 0; m.vz = 0; m.landed = S.t; dust(m.x, m.y, 6, m.s === 1, m.s); sfx("pop"); if (m.action === "surprise" && !m.goal) act(m, "idle"); }
      }
    }
    // camera
    if (S.follow) { const goal = S.follow.x - S.camLead; S.cam += (goal - S.cam) * Math.min(1, DT * 3); }
    else if (S.camGoal != null) S.cam += (S.camGoal - S.cam) * Math.min(1, DT * 2.2);
    S.cam = Math.max(0, S.cam);
    // time of day
    if (S.tod !== S.todGoal) { const d = S.todGoal - S.tod; S.tod += Math.sign(d) * Math.min(Math.abs(d), S.todSpeed * DT); }
    S.shake = Math.max(0, S.shake - DT * 2.2);
    // items: falling kaki and catches
    for (const it of S.items) {
      if (it.eating != null) continue;
      if (it.held) continue;
      const m = it.catcher;
      if (it.waiting != null && !it.falling) {
        if ((m && Math.abs(m.x - it.x) < 5 && !m.goal) || S.t - it.waiting > 3) { it.falling = true; it.vy = -20; }
      }
      if (it.falling) {
        it.vy += 260 * DT; it.y += it.vy * DT;
        if (m && Math.abs(m.x - it.x) < 12 && it.y > m.y - m.def.height - 6) caughtBy(it, m);
        else if (it.y > FEET + 4) { it.y = FEET + 4; it.falling = false; it.vy = 0; dust(it.x, it.y, 3); }
      } else if (it.waiting != null && it.y >= FEET + 4 && m && Math.abs(m.x - it.x) < 8) caughtBy(it, m);
    }
    // particles
    for (const p of S.particles) {
      p.age += DT;
      if (p.age < 0) continue;
      if (p.k === "leaf") { p.vx = Math.sin(S.t * 3 + p.x) * 14; p.vy = 14; }
      else if (p.k === "crumb") { p.vy += 260 * DT; if (p.y > p.ground) { p.y = p.ground; p.vy *= -0.3; p.vx *= 0.5; } }
      else if (p.k === "dust") { p.vx *= 0.94; p.vy *= 0.92; }
      else if (p.k === "heart" || p.k === "note") { p.vx = Math.sin(p.age * 5) * 8; }
      else if (p.k === "spark") { p.vx *= 0.88; p.vy *= 0.88; }
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    S.particles = S.particles.filter((p) => p.age < p.life);
    // ambient: petals by day, leaves at sunset, fireflies at night
    if (S.shot === "wide") {
      const f = Math.floor(S.t * 60);
      if (S.tod < 1.3 && f % 9 === 0) S.particles.push({ k: "petal", x: S.cam + 330 + MM.hash(f) * 40, y: MM.hash(f * 1.7) * 120, vx: -22 - MM.hash(f * 3) * 12, vy: 9, age: 0, life: 12, world: true });
      if (S.tod > 1.4 && f % 14 === 0) S.particles.push({ k: "firefly", x: S.cam + MM.hash(f) * 320, y: 120 + MM.hash(f * 2.3) * 70, vx: 0, vy: -2, age: 0, life: 4 + MM.hash(f) * 2, world: true, seed: f });
    } else {
      const f = Math.floor(S.t * 60);
      if (f % 12 === 0) S.particles.push({ k: "petal", x: 330, y: MM.hash(f * 1.7) * 140, vx: -26, vy: 10, age: 0, life: 14, world: false });
    }
    // eating
    for (const it of S.items) if (it.eating != null && S.t - it.eating > 0.3 && S.t - it.eating < 1.6 && Math.floor((S.t - it.eating) * 5) !== Math.floor((S.t - it.eating - DT) * 5)) crumbs(cast.daifuku.x + 6, cast.daifuku.y - 10);
    for (const m of ms) {
      if (m.action === "eat") { const k = Math.floor((S.t - m.actionStart) / 0.2), k0 = Math.floor((S.t - DT - m.actionStart) / 0.2); if (k !== k0 && k % 2 === 1) sfx("chomp"); }
      MM.updatePose(m, S.t);
      // listeners look at whoever is talking and nod now and then
      const sp = S.talker;
      if (sp && sp !== m && S.t < S.talkUntil + 0.4 && ms.includes(sp) && (m.action === "idle" || m.action === "talk")) {
        m.pose.lookX = Math.sign(sp.x - m.x) * (m.facing || 1) * 0.8;
        const ph = (S.t - S.talkUntil + 9) % 2.6;
        if (ph < 0.45) m.pose.headTilt += Math.sin((ph / 0.45) * Math.PI) * 0.12;
      }
    }
  }

  // ---------------------------------------------------------------------------------- drawing (pixels)
  const EMO = {
    excl: { rows: ["..#..", "..#..", "..#..", ".....", "..#.."], col: "#e8473c" },
    note: { rows: ["..##.", "..#.#", "..#..", "###..", "##..."], col: "#4a7de0" },
    heart: { rows: [".#.#.", "#####", "#####", ".###.", "..#.."], col: "#ff5f86" },
    q: { rows: [".###.", "#...#", "...#.", ".....", "..#.."], col: "#4a7de0" },
  };
  function drawBubble(c, x, y, kind, k) {
    const e = EMO[kind];
    const bx = Math.round(x), by = Math.round(y);
    const w = 9 * k, h = 9 * k;
    c.fillStyle = "#3a2620"; c.fillRect(bx - 1, by - 1, w + 2, h + 2);
    c.fillStyle = "#ffffff"; c.fillRect(bx, by, w, h);
    c.fillStyle = "#3a2620"; c.fillRect(bx + 2 * k, by + h + 1, k * 2, k);
    c.fillStyle = "#ffffff"; c.fillRect(bx + 2 * k, by + h, k * 2, k);
    c.fillStyle = e.col;
    e.rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === "#") c.fillRect(bx + (2 + i) * k, by + (2 + j) * k, k, k); }));
  }
  function drawEmote(c, m, A) {
    const e = m.emote;
    if (!e || S.t - e.start > e.dur) return;
    const age = S.t - e.start;
    const k = m.s >= 2 ? 2 : 1;
    const [tx, ty] = A.top;
    const pop = age < 0.12 ? -3 : 0;
    if (e.kind === "zzz") {
      for (let i = 0; i < 3; i++) {
        const a = ((age * 0.6 + i / 3) % 1);
        const zx = tx + 6 * k + a * 10 * k, zy = ty - 2 - a * 16 * k;
        const z = [["###", "..#", ".#.", "#..", "###"]][0];
        c.fillStyle = MM.mix("#e8f0ff", "#9fb0e8", a);
        z.forEach((r, j) => [...r].forEach((ch, ii) => { if (ch === "#") c.fillRect(Math.round(zx + ii * k * (1 + i * 0.3)), Math.round(zy + j * k * (1 + i * 0.3)), k, k); }));
      }
      return;
    }
    if (e.kind === "sweat") {
      const sx = tx + 9 * k * (m.facing || 1), sy = ty + 8 * k + (age % 0.8) * 4;
      c.fillStyle = "#3a2620"; c.fillRect(sx - 1, sy - 1, 3 * k + 2, 4 * k + 2);
      c.fillStyle = "#8fd6ff"; c.fillRect(sx, sy + k, 3 * k, 3 * k); c.fillRect(sx + k, sy, k, k);
      c.fillStyle = "#ffffff"; c.fillRect(sx, sy + k, k, k);
      return;
    }
    if (EMO[e.kind]) drawBubble(c, tx + 7 * k * (m.facing || 1) - 4 * k, ty - 10 * k + pop + Math.round(Math.sin(age * 6)), e.kind, k);
  }
  function drawParticle(c, p) {
    const x = Math.round(p.world ? p.x - S.cam : p.x), y = Math.round(p.y);
    const a = p.age / p.life;
    if (p.age < 0) return;
    switch (p.k) {
      case "dust": { // a little cloud that rolls outward, rises a touch and shrinks away
        const k = p.s || 1, r = k * (1.6 + Math.sin(Math.min(1, a * 1.6) * Math.PI * 0.5) * 2.4) * (a > 0.6 ? 1 - (a - 0.6) * 2 : 1);
        if (r < 0.6) break;
        MM.disc(c, x, y + 1, r, p.shade || "#d8c29a");
        MM.disc(c, x - r * 0.2, y, r * 0.82, p.col || "#f4e8cc");
        break;
      }
      case "leaf": c.fillStyle = MM.palette(S.tod).kakiLeaf; c.fillRect(x, y, 2, 1); c.fillRect(x + 1, y + 1, 1, 1); break;
      case "petal": c.fillStyle = MM.palette(S.tod).petal; c.fillRect(x, y, 2, 1); if (Math.sin(p.age * 6) > 0) c.fillRect(x + 1, y + 1, 1, 1); break;
      case "spark": { c.fillStyle = a < 0.5 ? "#fff6b0" : "#ffd84a"; c.fillRect(x, y - 1, 1, 3); c.fillRect(x - 1, y, 3, 1); break; }
      case "heart": { if (a > 0.85 && Math.floor(p.age * 20) % 2) break; c.fillStyle = "#ff5f86"; for (const [i, j] of [[0, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [1, 3]]) c.fillRect(x + i, y + j, 1, 1); break; }
      case "crumb": c.fillStyle = "#ff9a3a"; c.fillRect(x, y, 1, 1); break;
      case "firefly": {
        const fx = x + Math.round(Math.sin(p.age * 1.3 + p.seed) * 6), fy = y + Math.round(Math.sin(p.age * 2.1 + p.seed * 2) * 3);
        const on = 0.5 + 0.5 * Math.sin(p.age * 4 + p.seed);
        const g = c.createRadialGradient(fx + 0.5, fy + 0.5, 0, fx + 0.5, fy + 0.5, 6);
        g.addColorStop(0, `rgba(220,255,140,${0.55 * on})`); g.addColorStop(1, "rgba(220,255,140,0)");
        c.fillStyle = g; c.fillRect(fx - 6, fy - 6, 13, 13);
        c.fillStyle = on > 0.3 ? "#f4ffb0" : "#b8d870"; c.fillRect(fx, fy, 1, 1);
        break;
      }
    }
  }

  function drawStage() {
    L.imageSmoothingEnabled = false;
    const wide = S.shot === "wide";
    if (wide) MM.drawWorld(L, S.cam, S.t, S.tod, S);
    else MM.drawCloseup(L, S.t, 0);
    // mascots on their own layer so the light grade can tint them
    Y.clearRect(0, 0, LW, LH);
    const ms = (wide ? Object.values(cast) : Object.values(close)).filter((m) => !m.hidden).sort((a, b) => a.y - b.y);
    const anchors = new Map();
    for (const m of ms) {
      const ox = wide ? S.cam : 0;
      const real = { ...m, x: m.x - ox, y: m.y, pose: { ...m.pose, hop: (m.pose.hop || 0) + m.z / m.s } };
      if (m.landed != null && S.t - m.landed < 0.18) real.pose.sq = (real.pose.sq || 0) + 0.22 * (1 - (S.t - m.landed) / 0.18);
      if (m.z > 0 && m.vz > 0) real.pose.sq = (real.pose.sq || 0) - 0.12;
      MM.groundShadow(Y, real.x, m.y, m.def.height * m.s, m.z);
      const A = MM.drawMascot(Y, real);
      anchors.set(m, A);
      if (m.hold && m.hold.k === "kaki") {
        const it = m.hold;
        if (it.eating != null) {
          const e = S.t - it.eating;
          if (e < 1.6) { const [mx, my] = A.mouth; MM.drawKaki(Y, mx + 3, my - 3, S.tod, false); if (e > 0.8) { Y.clearRect(Math.round(mx), Math.round(my - 6), 4, 6); } }
        } else { it.x = A.hand[0] + ox; it.y = A.hand[1] - 2; MM.drawKaki(Y, A.hand[0], A.hand[1] - 3, S.tod, m.s >= 2); }
      }
    }
    // grade: sunset warms, night cools and darkens the cast
    if (S.tod > 0.02 && wide) {
      MK.clearRect(0, 0, LW, LH);
      MK.drawImage(layer, 0, 0);
      const k = Math.min(1, S.tod), n = Math.max(0, S.tod - 1);
      const r = 255 - 10 * k - 120 * n, g = 255 - 50 * k - 95 * n, b = 255 - 85 * k - 10 * n;
      Y.globalCompositeOperation = "multiply";
      Y.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      Y.fillRect(0, 0, LW, LH);
      Y.globalCompositeOperation = "destination-in";
      Y.drawImage(mask, 0, 0);
      Y.globalCompositeOperation = "source-over";
    }
    L.drawImage(layer, 0, 0);
    // loose items (falling / on the ground / dragged)
    for (const it of S.items) {
      if (it.k !== "kaki" || it.held || it.eating != null) continue;
      const wob = it.waiting != null && !it.falling && it.y < FEET ? Math.round(Math.sin(S.t * 30) * 1) : 0;
      MM.drawKaki(L, it.x - S.cam + wob, it.y - 3, S.tod, false);
    }
    for (const m of ms) drawEmote(L, m, anchors.get(m));
    for (const p of S.particles) if (p.world === wide || (!p.world && !wide)) drawParticle(L, p);
    if (wide) MM.drawForeground(L, S.cam, S.t, S.tod);
    // interaction hints drawn in the pixel world (only while the prompt is active)
    if (S.prompt && S.prompt.kind === "shake") {
      const b = TREE_BOX();
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
      L.strokeStyle = `rgba(255,246,190,${0.35 + 0.4 * pulse})`;
      L.lineWidth = 1;
      L.setLineDash([3, 3]);
      L.strokeRect(Math.round(b.x0) + 0.5, Math.round(b.y0) + 0.5, Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0));
      L.setLineDash([]);
    }
    if (S.prompt && S.prompt.kind === "drag" && !S.drag) {
      const d = cast.daifuku;
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
      L.strokeStyle = `rgba(255,246,190,${0.4 + 0.4 * pulse})`;
      L.setLineDash([2, 2]);
      L.beginPath(); L.arc(Math.round(d.x - S.cam) + 0.5, Math.round(d.y - 12) + 0.5, 18 + pulse * 2, 0, Math.PI * 2); L.stroke();
      L.setLineDash([]);
    }
    return anchors;
  }

  // ---------------------------------------------------------------------------------- drawing (hi-res UI)
  function rubyParts(ruby) {
    const out = [];
    const re = /\{([^|}]+)\|([^}]+)\}/g;
    let i = 0, m;
    while ((m = re.exec(ruby))) { if (m.index > i) out.push({ b: ruby.slice(i, m.index) }); out.push({ b: m[1], r: m[2] }); i = re.lastIndex; }
    if (i < ruby.length) out.push({ b: ruby.slice(i) });
    return out;
  }
  function rubyWidth(c, ruby, size) {
    c.font = `${size}px ${JA}`;
    let w = 0;
    for (const p of rubyParts(ruby)) { const wb = c.measureText(p.b).width; c.font = `${size / 2}px ${JA}`; const wr = p.r ? c.measureText(p.r).width : 0; c.font = `${size}px ${JA}`; w += Math.max(wb, wr); }
    return w;
  }
  function drawRuby(c, ruby, x, y, size, color) {
    let cx = x;
    for (const p of rubyParts(ruby)) {
      c.font = `${size}px ${JA}`;
      const wb = c.measureText(p.b).width;
      c.font = `${size / 2}px ${JA}`;
      const wr = p.r ? c.measureText(p.r).width : 0;
      const w = Math.max(wb, wr);
      c.fillStyle = color;
      c.font = `${size}px ${JA}`;
      c.fillText(p.b, cx + (w - wb) / 2, y);
      if (p.r) { c.font = `${size / 2}px ${JA}`; c.fillStyle = color; c.fillText(p.r, cx + (w - wr) / 2, y - size * 0.98); }
      cx += w;
    }
    return cx - x;
  }
  function box(c, x, y, w, h, fill, stroke) {
    c.fillStyle = fill; c.fillRect(x, y, w, h);
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 3; c.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); }
  }

  function drawUI(anchors) {
    D.textBaseline = "alphabetic";
    // title card
    if (S.title) {
      const a = Math.min(1, (S.t - S.title.start) / 0.4);
      D.save();
      D.globalAlpha = a;
      // layout from the type sizes: ruby line on top, the title, the subtitle, all inside the box
      const size = 56, top = 44, pad = 22;
      const w = rubyWidth(D, S.title.ja, size);
      D.font = `18px ${VI}`;
      const bw = Math.max(w, D.measureText(S.title.sub).width) + 2 * pad + 24;
      const base = top + pad + size * 0.5 + size * 0.92;
      const bh = base - top + 50;
      D.fillStyle = "rgba(20,24,40,0.72)"; D.fillRect(SW / 2 - bw / 2, top, bw, bh);
      D.strokeStyle = "#f3e3b0"; D.lineWidth = 3; D.strokeRect(SW / 2 - bw / 2 + 1.5, top + 1.5, bw - 3, bh - 3);
      drawRuby(D, S.title.ja, SW / 2 - w / 2 + 4, base + 4, size, "#3a2620");
      drawRuby(D, S.title.ja, SW / 2 - w / 2, base, size, "#fff3c4");
      D.font = `18px ${VI}`; D.fillStyle = "#e8eefc";
      const sw = D.measureText(S.title.sub).width;
      D.fillText(S.title.sub, SW / 2 - sw / 2, base + 34);
      D.restore();
    }
    // prompt banner (top)
    if (S.prompt) {
      const pr = S.prompt;
      const wj = rubyWidth(D, pr.ja, 24);
      D.font = `16px ${VI}`;
      const wv = D.measureText(pr.vi).width;
      const w = Math.max(wj, wv) + 48 + (S.counter ? 130 : 0);
      const x = SW / 2 - w / 2;
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 5);
      box(D, x, 12, w, 74, "rgba(22,26,44,0.92)", `rgb(${233},${216 - pulse * 30},${166 - pulse * 40})`);
      drawRuby(D, pr.ja, x + 24, 52, 24, "#fff3c4");
      D.font = `16px ${VI}`; D.fillStyle = "#b9c6e6"; D.fillText(pr.vi, x + 24, 76);
      if (S.counter) {
        const have = S.counter.have();
        for (let i = 0; i < S.counter.need; i++) {
          const cx = x + w - 120 + i * 36, cy = 48;
          D.fillStyle = i < have ? "#ff8a2a" : "rgba(255,255,255,0.15)";
          D.beginPath(); D.arc(cx, cy, 12, 0, Math.PI * 2); D.fill();
          D.strokeStyle = "#3a2620"; D.lineWidth = 3; D.stroke();
          if (i < have) { D.fillStyle = "#3e7a32"; D.fillRect(cx - 6, cy - 15, 12, 4); }
        }
        D.font = `16px ${JA}`; D.fillStyle = "#e8d8a8"; D.fillText(`かき ${S.counter.have()}/${S.counter.need}`, x + w - 122, 78);
      }
    }
    // labels with a leader line (hidden on the title)
    for (const lb of S.labels) {
      const age = S.t - lb.start;
      if (age > lb.dur) continue;
      let tx, ty;
      if (lb.fixed) { tx = (lb.fixed[0] - S.cam) * SC; ty = lb.fixed[1] * SC; }
      else { const A = anchors.get(lb.target); if (!A) continue; tx = A.top[0] * SC; ty = A.top[1] * SC; }
      const pop = Math.min(1, age / 0.18);
      const wj = rubyWidth(D, lb.ruby, 22);
      D.font = `15px ${VI}`;
      const wv = D.measureText(lb.vi).width;
      const w = wj + wv + 40, h = 50;
      // fixed labels have no dy (it used to make `by` NaN, so they never showed)
      let bx = Math.round(tx - w / 2), by = Math.round(ty + (lb.dy || 0) * SC - h - 10);
      bx = Math.max(8, Math.min(SW - w - 8, bx));
      // a fixed label with no room above (the prompt banner, the top of the frame: the moon, a cloud) hangs below
      // its target; a label on a character keeps the old clamp so it never covers the face
      const below = lb.below || (lb.fixed && by < 96);
      if (below) by = Math.min(SH - h - 8, Math.round(ty) + 22);
      else by = Math.max(96, by);
      D.save();
      D.globalAlpha = pop * (age > lb.dur - 0.25 ? (lb.dur - age) / 0.25 : 1);
      D.strokeStyle = "#f3e3b0"; D.lineWidth = 3;
      D.beginPath(); D.moveTo(Math.round(tx) + 0.5, below ? by : by + h); D.lineTo(Math.round(tx) + 0.5, Math.round(ty) + (below ? 6 : -6)); D.stroke();
      D.fillStyle = "#f3e3b0"; D.fillRect(Math.round(tx) - 4, Math.round(ty) + (below ? 1 : -10), 9, 9);
      box(D, bx, by, w, h, "#2a2034", "#f3e3b0");
      drawRuby(D, lb.ruby, bx + 14, by + 40, 22, "#fff3c4");
      D.font = `15px ${VI}`; D.fillStyle = "#e7b86a"; D.fillText(lb.vi, bx + 26 + wj, by + 38);
      D.restore();
    }
    // virtual cursor
    if (S.cursor.visible) {
      const cx = Math.round(S.cursor.x * SC), cy = Math.round(S.cursor.y * SC);
      const rp = S.t - S.cursor.ripple;
      if (rp < 0.35) { D.strokeStyle = `rgba(255,246,200,${1 - rp / 0.35})`; D.lineWidth = 3; D.beginPath(); D.arc(cx, cy, 8 + rp * 70, 0, Math.PI * 2); D.stroke(); }
      const HAND = ["..##......", ".#ww#.....", ".#ww#.....", ".#ww###...", ".#ww#ww##.", "##ww#ww#w#", "#w#wwwwww#", "#wwwwwwww#", ".#wwwwww#.", "..######.."];
      const k = 3, dn = S.cursor.down ? 2 : 0;
      HAND.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== ".") { D.fillStyle = ch === "#" ? "#2a1a14" : "#ffffff"; D.fillRect(cx - 6 + i * k, cy - 2 + j * k + dn, k, k); } }));
    }
  }

  function drawCaption() {
    const y0 = SH;
    D.fillStyle = "#151a2a"; D.fillRect(0, y0, SW, CAP);
    D.fillStyle = "#2a3148"; D.fillRect(0, y0, SW, 3);
    const cp = S.caption;
    // brand chip
    D.font = `16px ${JA}`; D.fillStyle = "#5d6788"; D.fillText("ころころ村 · demo", SW - 160, y0 + CAP - 12);
    if (!cp) return;
    const age = S.t - cp.start;
    const a = Math.min(1, age / 0.15);
    D.save(); D.globalAlpha = a;
    let x = 36;
    if (cp.who) {
      D.font = `18px ${JA}`;
      const ww = D.measureText(cp.who).width + 22;
      D.fillStyle = cp.color; D.fillRect(x, y0 + 18, ww, 28);
      D.fillStyle = "#1b1424"; D.fillText(cp.who, x + 11, y0 + 39);
      x += ww + 18;
    }
    drawRuby(D, cp.ruby, x, y0 + 62, 32, "#fff8e6");
    D.font = `18px ${VI}`; D.fillStyle = "#9fb0d6"; D.fillText(cp.vi, x, y0 + 98);
    D.restore();
  }

  function render() {
    const anchors = drawStage();
    D.imageSmoothingEnabled = false;
    const shk = S.shake > 0.3 ? Math.round(Math.sin(S.t * 70) * 1) * SC : 0;
    D.fillStyle = "#000"; if (shk) D.fillRect(0, 0, SW, SH);
    D.drawImage(lo, 0, 0, LW, LH, shk, 0, SW, SH);
    // crossfade between shots
    const f = S.t - S.fadeStart;
    if (f < 0.5) { D.save(); D.globalAlpha = 1 - f / 0.5; D.drawImage(prev, 0, 0); D.restore(); }
    drawUI(anchors);
    if (S.endCard) {
      const a = Math.min(1, (S.t - S.endCard.start) / 1.0);
      D.fillStyle = `rgba(10,12,24,${a * 0.85})`; D.fillRect(0, 0, SW, SH);
      D.save(); D.globalAlpha = a;
      const w = rubyWidth(D, "ころころ{村|むら}", 48);
      drawRuby(D, "ころころ{村|むら}", SW / 2 - w / 2, SH / 2, 48, "#fff3c4");
      D.font = `18px ${VI}`; D.fillStyle = "#b9c6e6";
      const t2 = "Bản thử chuyển động — dàn mascot cố định, vẽ bằng code";
      D.fillText(t2, SW / 2 - D.measureText(t2).width / 2, SH / 2 + 44);
      D.restore();
    }
    drawCaption();
  }

  // ---------------------------------------------------------------------------------- run
  let frameNo = 0;
  window.__ready = fetch("audio/manifest.json").then((r) => r.json()).then((v) => { S.voice = v; }).catch(() => {}).then(() => { spawn(main()); return true; });
  window.__frame = function (i) { // record mode: advance the fixed clock to frame i (30 fps) and draw
    while (frameNo < i) { step(); step(); frameNo++; }
    render();
    return S.done;
  };
  window.__state = S;
  if (!RECORD) {
    let last = performance.now(), acc = 0;
    const loop = (now) => {
      acc += Math.min(0.1, (now - last) / 1000);
      last = now;
      if (S.started) while (acc >= DT) { step(); acc -= DT; } else acc = 0;
      render();
      if (!S.started) {
        D.fillStyle = "rgba(10,12,24,0.55)"; D.fillRect(0, 0, SW, SH);
        D.font = `28px ${JA}`; D.fillStyle = "#fff3c4";
        const tx = INTERACTIVE ? "▶ タップして はじめる  ·  Chạm để chơi" : "▶ タップして はじめる  ·  Chạm để xem";
        D.fillText(tx, SW / 2 - D.measureText(tx).width / 2, SH / 2);
      }
      if (!S.done) requestAnimationFrame(loop);
    };
    screen.addEventListener("pointerdown", () => { if (!S.started) S.started = true; }, { once: true });
    Promise.all([document.fonts.ready, window.__ready]).then(() => requestAnimationFrame(loop));
    // real input in interactive mode
    const toLo = (e) => { const r = screen.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * SW / SC, ((e.clientY - r.top) / r.height) * (SH + CAP) / SC]; };
    if (INTERACTIVE) {
      screen.addEventListener("pointerdown", (e) => { const [x, y] = toLo(e); S.cursor.x = x; S.cursor.y = y; pointerDown(x, y); });
      screen.addEventListener("pointermove", (e) => { const [x, y] = toLo(e); pointerMove(x, y); });
      screen.addEventListener("pointerup", (e) => { const [x, y] = toLo(e); pointerUp(x, y); });
    }
  }
})();
