/*
 * タヌ劇場「鶴の恩返し」 — the fixed mascot cast plays a folktale: ネコ座長 (a guest from the kit) opens
 * the curtains, タヌ and ダイフク turn into the old couple with a ぽん, ピヨ comes back as the girl and
 * turns out to be the crane (another guest), and everyone takes a curtain call. Voices: local VOICEVOX,
 * mouths from its mora timeline. theater.js is built from this file + shared parts of demo.js
 * (`python3 build_theater.py`).
 */
import * as MM from "./mm.js";
(function () {
  "use strict";
  const LW = 320, LH = 200, SC = 3, SW = LW * SC, SH = LH * SC, CAP = 120;
  const params = new URLSearchParams(location.search);
  const RECORD = params.get("record") === "1";
  const INTERACTIVE = params.get("interactive") === "1";
//@@CANVASES@@
  // ---------------------------------------------------------------------------------- state
  const S = {
    t: 0, cam: 0, follow: null, camLead: 120, camGoal: null, shot: "stage", particles: [], tasks: [],
    caption: null, prompt: null, labels: [], counter: null, title: null, endCard: null,
    cursor: { x: 160, y: 120, visible: false, down: false, ripple: -9 }, fadeStart: -9, drag: null,
    done: false, events: [], voice: {}, started: RECORD,
    curtain: 0, curtainGoal: 0, night: 0, doorOpen: 0, doorGoal: 0, fusumaOpen: 0, fusumaGoal: null, cloth: 0, weaving: false,
    trapOpen: 0, trapShake: 0, trapTaps: 0, footprints: [], doorTapped: false, waved: false, peeked: false,
  };
//@@SOUND@@
  Object.assign(SFXVOL, { pon: 0.35, crane: 0.4, knock: 0.6, door: 0.4, loom: 0.3, applause: 0.22, curtain: 0.3 });
  const DEFS = MM.DEFS;
  const mk = (key, x, y, o = {}) => Object.assign(MM.makeMascot(key, x, y, o), { z: 0, vz: 0, goal: null, emote: null, hidden: true, layer: "main", fly: null });
  const cast = {
    tanu: mk("tanu", 110, 176, { seed: 0.2 }),
    daifuku: mk("daifuku", 160, 178, { seed: 2.3 }),
    piyo: mk("piyo", 210, 177, { seed: 1.1 }),
    neko: mk("neko", 360, 192, { seed: 0.7, s: 1.7, facing: -1 }),
    tsuru: mk("tsuru", MM.TRAP_X + 2, 174, { seed: 1.9 }),
  };
  cast.neko.layer = "front";
  const WHO = { neko: "ネコ座長", tanu: "タヌ", ojii: "おじいさん（タヌ）", daifuku: "ダイフク", obaa: "おばあさん（ダイフク）", piyo: "ピヨ", musume: "むすめ（ピヨ）", tsuru: "つる（ピヨ）", narr: "ナレーター" };
  const NAMECOL = { neko: "#c8ccd8", tanu: "#e7a865", ojii: "#e7a865", daifuku: "#ff8fa0", obaa: "#ff8fa0", piyo: "#ffd84a", musume: "#ffd84a", tsuru: "#ffd84a", narr: "#c9b37e" };

  // ---------------------------------------------------------------------------------- helpers
  const act = (m, a) => MM.setAction(m, a, S.t);
  function* wait(s) { const end = S.t + s; while (S.t < end - 1e-6) yield; }
  function* until(fn) { while (!fn()) yield; }
  function spawn(gen) { S.tasks.push(gen); }
  function walk(m, x, speed, action = "walk", then = "idle") { m.goal = { x, speed, action, then }; act(m, action); }
  function jump(m, vz, action = "surprise") { m.vz = vz; m.z = Math.max(m.z, 0.01); act(m, action); sfx("boing"); }
  function emote(m, kind, dur = 1.4) { m.emote = { kind, start: S.t, dur }; }
  function label(target, ruby, vi, dur = 2.6, dy = -14) { S.labels.push({ target, ruby, vi, start: S.t, dur, dy }); sfx("blip"); }
  function setPrompt(p) { S.prompt = p; if (p) sfx("bell"); }
  const parseMouth = (s) => (s || "").split(/\s+/).filter(Boolean).map((tok) => { const [a, b] = tok.split(":"); return [Number(a), b]; });
  /** a line in a role voice: caption (role + actor), the VOICEVOX clip and its mora lip sync */
  function say(m, ruby, vi, voice) {
    S.caption = { who: WHO[voice], color: NAMECOL[voice], ruby, vi, start: S.t };
    const clip = S.voice[`${voice}|${ruby}`];
    if (clip) { S.events.push({ t: S.t, kind: "voice", file: clip.file }); playLive(clip.file, 1); }
    const dur = clip ? clip.dur : 1.2 + ruby.length * 0.08;
    if (m) { m.lip = { vv: parseMouth(clip && clip.mouth), audioDur: dur, marks: [], duration: dur }; m.lipStart = S.t; S.talker = m; S.talkUntil = S.t + dur; }
    return Math.max(1.3, dur + 0.4);
  }
  function* sayW(m, ruby, vi, voice, extra = 0) { yield* wait(say(m, ruby, vi, voice) + extra); }
  function setShot(shot, setup) {
    PV.drawImage(screen, 0, 0, SW, SH, 0, 0, SW, SH);
    S.fadeStart = S.t;
    S.shot = shot;
    S.labels = [];
    S.particles = [];
    S.follow = null; S.camGoal = null; S.cam = 0;
    for (const m of Object.values(cast)) { m.hidden = true; m.goal = null; m.emote = null; m.fly = null; m.z = 0; m.lip = null; }
    if (setup) setup();
    sfx("swish");
  }
  function show(m, x, y, s, facing, action = "idle", layer = "main") { Object.assign(m, { x, y, s, facing, hidden: false, layer }); act(m, action); }
  const GROUNDS = { snow: { col: "#ffffff", shade: "#c9d5e6" }, snownight: { col: "#a9b6d8", shade: "#7d8cb4" }, stage: { col: "#ffffff", shade: "#c9d5e6" }, house: { col: "#b48c64", shade: "#8a6644" }, call: { col: "#d9b088", shade: "#a8784c" } };
  function dust(x, y, n = 5, s = 1) { MM.dustPuffs(S.particles, x, y, n, s, GROUNDS[S.shot] || GROUNDS.snow, true); }
  function sparkle(x, y, n = 6) { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; S.particles.push({ k: "spark", x, y, vx: Math.cos(a) * 26, vy: Math.sin(a) * 26 - 8, age: 0, life: 0.6, world: true }); } }
  /** ぽん！ a puff of smoke hides the swap (costume on/off, or another body altogether) */
  function poof(m, change) {
    sfx("pon");
    const cx = m.x, cy = m.y - m.def.height * m.s * 0.5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      S.particles.push({ k: "smoke", x: cx + Math.cos(a) * 6 * m.s, y: cy + Math.sin(a) * 7 * m.s, vx: Math.cos(a) * 22 * m.s, vy: Math.sin(a) * 14 * m.s - 6, age: 0, life: 0.75, r: (4 + (i % 3) * 2) * m.s, world: true });
    }
    if (m.key === "tanu") S.particles.push({ k: "leafspin", x: cx, y: cy - 10 * m.s, vx: 0, vy: -50, age: 0, life: 0.6, world: true });
    sparkle(cx, cy, 8);
    spawn((function* () { yield* wait(0.14); change(); })());
  }

  // ---------------------------------------------------------------------------------- input (user or bot)
  const trapScreen = () => [MM.TRAP_X - S.cam, MM.SNOW_GROUND - 8];
  function pointerDown(x, y) {
    S.cursor.ripple = S.t;
    sfx("tap");
    const pr = S.prompt;
    if (!pr) return;
    if (pr.kind === "trap") {
      const [tx, ty] = trapScreen();
      if (Math.hypot(x - tx, y - ty) < 24 && S.trapTaps < 3) {
        S.trapTaps++; S.trapShake = 1; sfx("rustle");
        jump(cast.tsuru, 30, "trapped");
      }
    } else if (pr.kind === "door") {
      const d = MM.DOOR;
      if (x > d.x0 && x < d.x1 && y > d.y0 && y < d.y1) S.doorTapped = true;
    } else if (pr.kind === "fusuma") {
      const f = MM.FUSUMA;
      if (x > f.x0 && x < f.x1 + 6 && y > f.y0 && y < f.y1) S.drag = { x0: x, open0: S.fusumaOpen };
    } else if (pr.kind === "wave") S.waved = true;
  }
  function pointerMove(x, y) {
    if (S.drag) { S.fusumaOpen = Math.max(0, Math.min(1, S.drag.open0 + (S.drag.x0 - x) / 60)); S.fusumaGoal = null; }
  }
  function pointerUp() { S.drag = null; }
//@@BOT@@
  // ---------------------------------------------------------------------------------- the script
  function* main() {
    const { tanu, daifuku, piyo, neko, tsuru } = cast;
    // A. the stage: ネコ座長 opens the show in front of the curtains
    S.shot = "stage"; S.curtain = 0;
    bgm("day");
    show(neko, 380, 192, 1.7, -1, "idle", "front");
    walk(neko, 160, 80);
    yield* until(() => !neko.goal);
    act(neko, "wave");
    yield* sayW(neko, "タヌ{劇場|げきじょう}へ ようこそ！", "Chào mừng đến Nhà hát Tanu!", "neko");
    S.title = { ja: "タヌ{劇場|げきじょう}「{鶴|つる}の{恩返|おんがえ}し」", sub: "Nhà hát Tanu — Hạc trả ơn  ·  dàn mascot cố định đóng vai", start: S.t };
    act(neko, "bow");
    yield* sayW(neko, "はじまり、はじまり〜！", "Xin mời, vở diễn bắt đầu!", "neko", 0.3);
    S.title = null;
    walk(neko, -50, 110, "run", "idle");
    sfx("curtain"); sfx("applause");
    S.curtainGoal = 1;
    // B. behind the curtains: the cast drops in and takes its roles
    show(tanu, 110, 176, 1, 1, "surprise"); show(daifuku, 162, 178, 1, -1, "surprise"); show(piyo, 214, 177, 1, -1, "surprise");
    for (const [m, at] of [[tanu, 0.5], [daifuku, 0.8], [piyo, 1.1]]) { m.hidden = true; m.dropAt = S.t + at; }
    yield* until(() => S.curtain > 0.98 && !piyo.hidden && piyo.z === 0);
    for (const m of [tanu, daifuku, piyo]) act(m, "idle");
    piyo.facing = -1;
    yield* sayW(tanu, "ぼくは おじいさんに {化|ば}けるよ！", "Tớ sẽ hóa thành ông lão!", "tanu");
    act(tanu, "wave");
    yield* wait(0.4);
    poof(tanu, () => { tanu.costume = "ojiisan"; tanu.costumeOpts = { kasa: true }; act(tanu, "idle"); });
    yield* wait(0.5);
    label(tanu, "{化|ば}ける", "hóa thân", 2.4);
    yield* sayW(daifuku, "わたしは おばあさんに なるね。", "Còn tớ thành bà lão nhé.", "daifuku");
    poof(daifuku, () => { daifuku.costume = "obaasan"; act(daifuku, "happy"); });
    yield* wait(0.9);
    act(daifuku, "idle");
    act(piyo, "happy");
    yield* sayW(piyo, "ピヨは？ ピヨは？", "Còn Piyo? Còn Piyo thì sao?", "piyo");
    act(piyo, "idle");
    yield* sayW(daifuku, "ピヨちゃんの {出番|でばん}は あとでね。", "Lượt của Piyo để sau nhé.", "obaa");
    act(piyo, "cry"); emote(piyo, "sweat", 1.2);
    yield* wait(0.9);
    walk(piyo, 380, 90, "run", "idle"); walk(daifuku, -40, 40, "walk", "idle");
    yield* wait(1.4);
    // C. a snowy day: the old man finds a crane in a trap
    setShot("snow", () => {
      show(tanu, 40, 176, 1, 1, "walk"); tanu.costume = "ojiisan"; tanu.costumeOpts = { kasa: true };
      show(tsuru, MM.TRAP_X + 2, 174, 1, -1, "trapped");
      S.follow = tanu; S.camLead = 110;
    });
    bgm("koto");
    walk(tanu, 268, 30);
    yield* sayW(null, "むかし むかし、ある {雪|ゆき}の {日|ひ}の こと。", "Ngày xửa ngày xưa, vào một ngày tuyết rơi.", "narr", 0.2);
    yield* until(() => tanu.x > 190);
    sfx("crane");
    yield* until(() => !tanu.goal);
    S.follow = null; S.camGoal = 150;
    emote(tanu, "excl", 1.0); jump(tanu, 45, "surprise");
    yield* wait(0.6);
    act(tanu, "point");
    S.labels.push({ fixed: [MM.TRAP_X, MM.SNOW_GROUND - 30], ruby: "わな", vi: "cái bẫy", start: S.t, dur: 2.6 });
    yield* sayW(tanu, "おや、{鶴|つる}が わなに かかって いる。", "Ồ, con hạc bị mắc bẫy rồi.", "ojii");
    act(tanu, "idle");
    setPrompt({ kind: "trap", ja: "わなを はずして あげよう", vi: "Chạm vào bẫy 3 lần để gỡ" });
    S.counter = { have: () => S.trapTaps, need: 3, label: "わな" };
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.5);
      for (let i = 0; i < 3; i++) { const [x, y] = trapScreen(); yield* botTap(x + (i - 1) * 3, y - 2); yield* wait(0.45); }
      S.cursor.visible = false;
    })());
    yield* until(() => S.trapTaps >= 3);
    yield* wait(0.3);
    S.prompt = null; S.counter = null; S.trapOpen = 1;
    sfx("chime"); sparkle(MM.TRAP_X, MM.SNOW_GROUND - 6, 10);
    act(tsuru, "happy");
    label(tanu, "{助|たす}ける", "cứu giúp", 2.4);
    yield* wait(0.8);
    act(tsuru, "bow");
    yield* wait(1.1);
    sfx("crane");
    tsuru.facing = 1; act(tsuru, "fly"); tsuru.fly = { vx: 34, vz: 26 };
    act(tanu, "wave");
    yield* sayW(tanu, "{気|き}を つけて お{帰|かえ}り。", "Về cẩn thận nhé.", "ojii", 0.6);
    // D. that night: someone knocks
    setShot("house", () => {
      show(tanu, 94, 190, 1.35, 1, "sit"); tanu.costume = "ojiisan"; tanu.costumeOpts = {};
      show(daifuku, 228, 191, 1.35, -1, "sit"); daifuku.costume = "obaasan";
      S.doorOpen = 0; S.doorGoal = 0; S.fusumaOpen = 0; S.fusumaGoal = null;
    });
    bgm("winter");
    yield* sayW(null, "その {夜|よる}の こと…", "Đêm hôm đó…", "narr", 0.2);
    sfx("knock");
    yield* wait(0.6);
    tanu.facing = -1;
    emote(tanu, "q", 1.2); emote(daifuku, "q", 1.2);
    yield* sayW(daifuku, "だれかしら？", "Ai thế nhỉ?", "obaa");
    sfx("knock");
    setPrompt({ kind: "door", ja: "{戸|と}を あけて あげよう", vi: "Chạm vào cánh cửa để mở" });
    if (!INTERACTIVE) spawn((function* () { yield* wait(0.5); yield* botTap((MM.DOOR.x0 + MM.DOOR.x1) / 2, 116); yield* wait(0.3); S.cursor.visible = false; })());
    yield* until(() => S.doorTapped);
    S.prompt = null;
    S.doorGoal = 1; sfx("door");
    show(piyo, 42, 178, 1.25, 1, "shiver"); piyo.costume = "musume";
    yield* wait(0.7);
    yield* sayW(piyo, "{道|みち}に {迷|まよ}って しまいました…", "Cháu bị lạc đường mất rồi…", "musume");
    label(piyo, "{迷|まよ}う", "lạc đường", 2.4);
    act(daifuku, "happy");
    yield* sayW(daifuku, "まあ、{寒|さむ}かったでしょう。お{入|はい}り。", "Ôi, chắc lạnh lắm. Vào đi cháu.", "obaa");
    act(daifuku, "sit");
    // she walks in behind the irori (the hearth hides her feet)
    walk(piyo, 70, 40, "walk", "idle");
    yield* until(() => !piyo.goal);
    Object.assign(piyo, { layer: "mid", y: 167, s: 1.15 });
    walk(piyo, 172, 40, "walk", "idle");
    yield* wait(0.5);
    S.doorGoal = 0; sfx("door");
    yield* until(() => !piyo.goal);
    piyo.facing = 1; tanu.facing = 1; daifuku.facing = -1;
    // E. "never look in": the weaving room
    yield* sayW(piyo, "はたを {織|お}ります。{決|けっ}して のぞかないで くださいね。", "Cháu sẽ dệt vải. Xin ông bà đừng bao giờ nhìn trộm nhé.", "musume");
    S.fusumaGoal = 0.5; sfx("door");
    piyo.facing = 1;
    walk(piyo, 240, 34);
    yield* until(() => !piyo.goal);
    Object.assign(piyo, { layer: "back", s: 1.15, y: 156 });
    walk(piyo, 262, 20);
    yield* until(() => !piyo.goal);
    S.fusumaGoal = 0; sfx("door");
    yield* until(() => S.fusumaOpen < 0.02);
    // behind the closed fusuma the girl is a crane again
    piyo.def = DEFS.tsuru; piyo.costume = null; piyo.facing = 1; act(piyo, "weave"); S.weaving = true;
    yield* sayW(null, "とん からり、とん からり…", "Lách cách, lách cách… tiếng khung cửi.", "narr", 0.2);
    tanu.facing = 1; daifuku.facing = -1;
    emote(daifuku, "q", 1.6); act(tanu, "think");
    yield* sayW(daifuku, "なにを して いるのかしら…", "Cô bé đang làm gì nhỉ…", "obaa");
    setPrompt({ kind: "fusuma", ja: "ふすまを そっと あけて みよう", vi: "Kéo cửa giấy sang trái để nhìn trộm" });
    if (!INTERACTIVE) spawn((function* () { yield* wait(0.5); yield* botDrag(MM.FUSUMA.x1 - 4, 112, MM.FUSUMA.x1 - 52, 112); S.cursor.visible = false; })());
    yield* until(() => S.fusumaOpen > 0.55);
    S.prompt = null; S.drag = null; S.fusumaGoal = Math.max(0.6, S.fusumaOpen);
    S.weaving = false;
    sfx("crane"); emote(piyo, "excl", 1.2); act(piyo, "surprise");
    jump(tanu, 50, "surprise"); jump(daifuku, 50, "surprise");
    for (let i = 0; i < 8; i++) S.particles.push({ k: "feather", x: 262 + (i - 4) * 3, y: 120 + (i % 3) * 6, vx: (i - 4) * 5, vy: -6, age: 0, life: 2.4, world: true });
    label(daifuku, "のぞく", "nhìn trộm", 2.4);
    yield* wait(0.6);
    yield* sayW(daifuku, "まあ！ {鶴|つる}だったのね！", "Trời! Thì ra là con hạc!", "obaa");
    act(piyo, "idle"); act(tanu, "sit"); act(daifuku, "sit");
    yield* sayW(piyo, "{見|み}られて しまいましたね…", "Bị ông bà thấy mất rồi…", "tsuru");
    yield* sayW(piyo, "おじいさん、おばあさん、さようなら。", "Ông ơi, bà ơi, tạm biệt.", "tsuru", 0.2);
    // F. the crane flies home over the snowy night
    setShot("snownight", () => {
      S.night = 1; S.cam = MM.HOUSE_X - 160;
      show(tanu, MM.HOUSE_X - 30, 176, 1, 1, "lookup"); tanu.costume = "ojiisan"; tanu.costumeOpts = {};
      show(daifuku, MM.HOUSE_X + 30, 177, 1, -1, "lookup"); daifuku.costume = "obaasan";
      show(tsuru, MM.HOUSE_X, 160, 1, 1, "fly"); tsuru.z = 6; tsuru.fly = { vx: 22, vz: 16 };
    });
    sfx("crane");
    setPrompt({ kind: "wave", ja: "{手|て}を ふって {見送|みおく}ろう", vi: "Chạm để vẫy tay tiễn chim hạc" });
    if (!INTERACTIVE) spawn((function* () { yield* wait(0.8); yield* botTap(230, 70); yield* wait(0.3); S.cursor.visible = false; })());
    yield* until(() => S.waved);
    S.prompt = null;
    act(tanu, "wave"); act(daifuku, "wave");
    label(tanu, "{見送|みおく}る", "tiễn", 2.4);
    yield* sayW(daifuku, "さようなら〜！", "Tạm biệt!", "obaa", 0.2);
    yield* sayW(null, "{鶴|つる}は {空|そら}へ {帰|かえ}って いきました。", "Con hạc bay về trời.", "narr", 0.6);
    S.curtain = 1; S.curtainGoal = 0; sfx("curtain");
    yield* until(() => S.curtain < 0.02);
    // G. curtain call: ぽん, everyone is themselves again
    setShot("call", () => {
      S.curtain = 0; S.night = 0;
      show(piyo, 96, 192, 1.5, 1, "idle", "front"); piyo.def = DEFS.tsuru; piyo.costume = null;
      show(tanu, 158, 192, 1.5, 1, "idle", "front"); tanu.costume = "ojiisan"; tanu.costumeOpts = { kasa: true };
      show(daifuku, 216, 192, 1.5, -1, "idle", "front"); daifuku.costume = "obaasan";
      show(neko, 272, 192, 1.5, -1, "idle", "front");
    });
    bgm("day");
    sfx("applause");
    yield* sayW(neko, "みなさん、いかがでしたか？", "Mọi người thấy thế nào?", "neko");
    poof(tanu, () => { tanu.costume = null; act(tanu, "happy"); });
    yield* wait(0.35);
    poof(daifuku, () => { daifuku.costume = null; act(daifuku, "happy"); });
    yield* wait(0.35);
    poof(piyo, () => { piyo.def = DEFS.piyo; act(piyo, "happy"); });
    yield* wait(0.6);
    yield* sayW(piyo, "じつは ピヨでした！", "Thật ra là Piyo đó!", "piyo");
    for (const m of [tanu, daifuku, piyo]) act(m, "idle");
    for (const m of [tanu, daifuku, piyo, neko]) act(m, "bow");
    label(tanu, "お{辞儀|じぎ}", "cúi chào", 2.2);
    sfx("applause");
    yield* sayW(tanu, "ありがとうございました！", "Cảm ơn mọi người đã xem!", "tanu");
    for (const m of [tanu, daifuku, piyo]) act(m, "happy");
    act(neko, "wave");
    yield* sayW(neko, "おしまい！", "Hết!", "neko", 0.6);
    S.endCard = { start: S.t, title: "タヌ{劇場|げきじょう}", sub: "Dàn mascot cố định · vai diễn bằng tủ đồ + ぽん · khách mời từ bộ dựng · giọng VOICEVOX" };
    bgm("stop");
    yield* wait(2.6);
    S.done = true;
  }

  // ---------------------------------------------------------------------------------- simulation
  const DT = 1 / 60;
  function step() {
    S.t += DT;
    for (let i = 0; i < S.tasks.length; i++) { const r = S.tasks[i].next(); if (r.done) { S.tasks.splice(i, 1); i--; } }
    const all = Object.values(cast);
    for (const m of all) {
      if (m.dropAt != null && S.t >= m.dropAt) { m.hidden = false; m.z = 110; m.vz = 0; m.dropAt = null; }
      if (m.hidden) continue;
      if (m.goal) {
        const dx = m.goal.x - m.x;
        const st = Math.sign(dx) * Math.min(Math.abs(dx), m.goal.speed * DT);
        m.x += st; m.dist += Math.abs(st);
        if (Math.abs(dx) > 0.5) m.facing = dx > 0 ? 1 : -1;
        if (m.goal.action === "run" && Math.floor(m.dist / 22) !== Math.floor((m.dist - Math.abs(st)) / 22)) dust(m.x - m.facing * 6, m.y, 3);
        if (S.shot === "snow" && Math.floor(m.dist / 7) !== Math.floor((m.dist - Math.abs(st)) / 7)) S.footprints.push({ x: m.x + (S.footprints.length % 2 ? 3 : -3), y: m.y + 1 + (S.footprints.length % 2) });
        if (Math.abs(m.goal.x - m.x) < 0.5) { const then = m.goal.then; m.goal = null; act(m, then); }
      }
      if (m.fly) { m.x += m.fly.vx * DT; m.z += m.fly.vz * DT; m.dist += m.fly.vx * DT; }
      else if (m.z > 0) {
        m.vz -= 420 * DT; m.z += m.vz * DT;
        if (m.z <= 0) { m.z = 0; m.vz = 0; m.landed = S.t; dust(m.x, m.y, 6, m.s); sfx("pop"); if (m.action === "surprise" && !m.goal) act(m, S.shot === "house" ? "sit" : "idle"); }
      }
    }
    if (S.follow) S.cam += (S.follow.x - S.camLead - S.cam) * Math.min(1, DT * 3);
    else if (S.camGoal != null) S.cam += (S.camGoal - S.cam) * Math.min(1, DT * 2);
    S.cam = Math.max(0, S.cam);
    if (S.curtain !== S.curtainGoal) S.curtain += Math.sign(S.curtainGoal - S.curtain) * Math.min(Math.abs(S.curtainGoal - S.curtain), DT * 0.7);
    S.doorOpen += Math.sign(S.doorGoal - S.doorOpen) * Math.min(Math.abs(S.doorGoal - S.doorOpen), DT * 1.6);
    if (S.fusumaGoal != null && !S.drag) S.fusumaOpen += Math.sign(S.fusumaGoal - S.fusumaOpen) * Math.min(Math.abs(S.fusumaGoal - S.fusumaOpen), DT * 1.2);
    S.trapShake = Math.max(0, S.trapShake - DT * 3);
    if (S.weaving) {
      S.cloth = Math.min(1, S.cloth + DT * 0.08);
      if (Math.floor(S.t / 0.55) !== Math.floor((S.t - DT) / 0.55)) sfx("loom");
    }
    for (const p of S.particles) {
      p.age += DT;
      if (p.k === "smoke") { p.vx *= 0.9; p.vy *= 0.9; }
      else if (p.k === "dust") { p.vx *= 0.94; p.vy *= 0.92; }
      else if (p.k === "spark") { p.vx *= 0.88; p.vy *= 0.88; }
      else if (p.k === "feather") { p.vx = Math.sin(p.age * 3 + p.x) * 10; p.vy = 9; }
      else if (p.k === "leafspin") { p.vy += 120 * DT; }
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    S.particles = S.particles.filter((p) => p.age < p.life);
    for (const m of all) {
      if (m.hidden) continue;
      MM.updatePose(m, S.t);
      const sp = S.talker;
      if (sp && sp !== m && !sp.hidden && S.t < S.talkUntil + 0.4 && (m.action === "idle" || m.action === "sit" || m.action === "lookup")) {
        m.pose.lookX = Math.sign(sp.x - m.x) * (m.facing || 1) * 0.8;
        const ph = (S.t - S.talkUntil + 9) % 2.6;
        if (ph < 0.45) m.pose.headTilt += Math.sin((ph / 0.45) * Math.PI) * 0.12;
      }
    }
  }

  // ---------------------------------------------------------------------------------- drawing (pixels)
//@@PIXELDRAW@@
  function drawParticle2(c, p) {
    const x = Math.round(p.x - S.cam), y = Math.round(p.y), a = p.age / p.life;
    if (p.k === "smoke") {
      const r = p.r * (0.7 + a * 0.8);
      MM.disc(c, x, y + 1, r + 1, a < 0.6 ? "#c9c4d6" : "#d9d6e2");
      MM.disc(c, x, y, r, a < 0.5 ? "#ffffff" : "#f1eff6");
      return;
    }
    if (p.k === "feather") { c.fillStyle = "#ffffff"; c.fillRect(x, y, 3, 1); c.fillStyle = "#c9d2e2"; c.fillRect(x + 1, y + 1, 1, 1); return; }
    if (p.k === "leafspin") { c.fillStyle = Math.floor(p.age * 20) % 2 ? MM.COLORS.leaf : MM.COLORS.leafD; c.fillRect(x - 2, y, 5, 2); return; }
    drawParticle(c, p);
  }
  function drawCast(list) {
    const anchors = new Map();
    Y.clearRect(0, 0, LW, LH);
    for (const m of list.sort((a, b) => a.y - b.y)) {
      const real = { ...m, x: m.x - S.cam, pose: { ...m.pose, hop: (m.pose.hop || 0) + m.z / m.s } };
      if (m.landed != null && S.t - m.landed < 0.18) real.pose.sq = (real.pose.sq || 0) + 0.22 * (1 - (S.t - m.landed) / 0.18);
      if (m.z > 0 && m.vz > 0) real.pose.sq = (real.pose.sq || 0) - 0.12;
      if (!m.fly) {
        MM.groundShadow(Y, real.x, m.y, m.def.height * m.s, m.z, S.shot === "snow" || S.shot === "stage" ? "rgba(70,90,140,0.22)" : undefined);
      }
      anchors.set(m, MM.drawMascot(Y, real));
    }
    if (S.shot === "snownight" || (S.night > 0.5 && S.shot === "stage")) {
      MK.clearRect(0, 0, LW, LH); MK.drawImage(layer, 0, 0);
      Y.globalCompositeOperation = "multiply"; Y.fillStyle = "rgb(150,160,215)"; Y.fillRect(0, 0, LW, LH);
      Y.globalCompositeOperation = "destination-in"; Y.drawImage(mask, 0, 0);
      Y.globalCompositeOperation = "source-over";
    }
    L.drawImage(layer, 0, 0);
    return anchors;
  }
  function drawStage() {
    const sh = S.shot;
    const vis = Object.values(cast).filter((m) => !m.hidden);
    const by = (layer) => vis.filter((m) => m.layer === layer);
    let anchors = new Map();
    const merge = (a) => { for (const [k, v] of a) anchors.set(k, v); };
    if (sh === "stage" || sh === "snow" || sh === "snownight") {
      MM.drawSnowfield(L, S.cam, S.t, S);
      merge(drawCast(by("main")));
      MM.drawSnowFront(L, S.cam, S.t, S);
      if (sh === "stage" || S.curtainGoal < 1 && sh === "snownight") MM.drawCurtains(L, S.t, S.curtain);
      merge(drawCast(by("front")));
    } else if (sh === "house") {
      MM.drawHouse(L, S.t, S);
      merge(drawCast(by("back")));
      MM.drawFusuma(L, S.t, S);
      merge(drawCast(by("mid")));
      MM.drawHearth(L, S.t, S);
      merge(drawCast(by("main")));
      MM.houseLight(L, S.t);
    } else if (sh === "call") {
      MM.drawStageSet(L, S.t);
      MM.drawCurtains(L, S.t, 0);
      merge(drawCast(by("front")));
    }
    for (const m of vis) if (anchors.get(m)) drawEmote(L, m, anchors.get(m));
    for (const p of S.particles) drawParticle2(L, p);
    if (S.prompt && !S.drag) {
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
      L.strokeStyle = `rgba(255,246,190,${0.4 + 0.4 * pulse})`;
      L.setLineDash([3, 3]);
      if (S.prompt.kind === "trap") { const [tx, ty] = trapScreen(); L.beginPath(); L.arc(Math.round(tx) + 0.5, Math.round(ty) + 0.5, 16 + pulse * 2, 0, Math.PI * 2); L.stroke(); }
      if (S.prompt.kind === "door") { const d = MM.DOOR; L.strokeRect(d.x0 + 0.5, d.y0 + 0.5, d.x1 - d.x0, d.y1 - d.y0); }
      if (S.prompt.kind === "fusuma") {
        const f = MM.FUSUMA; L.strokeRect(f.x0 + 0.5, f.y0 + 0.5, f.x1 - f.x0, f.y1 - f.y0);
        L.fillStyle = `rgba(255,246,190,${0.5 + 0.4 * pulse})`;
        for (let k = 0; k < 3; k++) L.fillRect(f.x1 - 20 - k * 6 - Math.round(pulse * 4), 108, 3, 1);
      }
      L.setLineDash([]);
    }
    return anchors;
  }

  // ---------------------------------------------------------------------------------- drawing (hi-res UI)
//@@UI@@
  function render() {
    const anchors = drawStage();
    D.imageSmoothingEnabled = false;
    D.drawImage(lo, 0, 0, LW, LH, 0, 0, SW, SH);
    const f = S.t - S.fadeStart;
    if (f < 0.5) { D.save(); D.globalAlpha = 1 - f / 0.5; D.drawImage(prev, 0, 0); D.restore(); }
    drawUI(anchors);
    if (S.endCard) {
      const a = Math.min(1, (S.t - S.endCard.start) / 1.0);
      D.fillStyle = `rgba(10,12,24,${a * 0.85})`; D.fillRect(0, 0, SW, SH);
      D.save(); D.globalAlpha = a;
      const w = rubyWidth(D, S.endCard.title, 48);
      drawRuby(D, S.endCard.title, SW / 2 - w / 2, SH / 2, 48, "#fff3c4");
      D.font = `17px ${VI}`; D.fillStyle = "#b9c6e6";
      D.fillText(S.endCard.sub, SW / 2 - D.measureText(S.endCard.sub).width / 2, SH / 2 + 44);
      D.restore();
    }
    drawCaption();
  }
//@@RUN@@
