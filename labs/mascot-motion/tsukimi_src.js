/*
 * お月見 — the fixed cast on the night of the full moon (十五夜). An N5 lesson on counting things
 * with 〜つ (ひとつ … むっつ), あと, まるい / きれい, built with the mascot workflow:
 *   set + props (world3.js: engawa, moon, clouds, dango, sanbō, susuki), motions as data
 *   (motions.json: count_up, blow, moon_gaze, sneak_eat), VOICEVOX lines with mora lip sync
 *   (gen_voices_vv.py tsukimi), deterministic recording (PAGE=tsukimi.html node record.cjs).
 * Interactions: drag dango from the plate onto the sanbō (counted aloud), tap the clouds so Piyo
 * blows them off the moon.
 * tsukimi.js is built from this file + shared parts of demo.js (`python3 build_theater.py tsukimi`).
 */
import * as MM from "./mm.js";
(function () {
  "use strict";
  const LW = 320, LH = 200, SC = 3, SW = LW * SC, SH = LH * SC, CAP = 120;
  const params = new URLSearchParams(location.search);
  const RECORD = params.get("record") === "1";
  const INTERACTIVE = params.get("interactive") === "1";
//@@CANVASES@@
  const FEET = MM.FEET, E = MM.ENGAWA;
  const WORLD = { shake: 0, fruitsOn: MM.FRUITS.map(() => true), fullMoon: true };
  const S = {
    t: 0, cam: 0, tod: 1, todGoal: 1, todSpeed: 0.1, shot: "wide", particles: [], tasks: [], caption: null, prompt: null, labels: [], counter: null,
    title: null, endCard: null, cursor: { x: 160, y: 120, visible: false, down: false, ripple: -9 }, fadeStart: -9, drag: null, done: false,
    events: [], voice: {}, started: RECORD, motionsOK: false, anchors: new Map(),
    plate: 7, placed: 0, flying: [], clouds: MM.TSUKI_CLOUDS.map(() => ({ off: 0, a: 1, gone: false, v: 0 })), moonClear: 0, moonGoal: 0,
    rabbit: 0, rabbitGoal: 0, blowAt: null, blowTarget: -1,
  };
//@@SOUND@@
  Object.assign(SFXVOL, { pon: 0.4, plop: 0.35, whoosh: 0.4, chime: 0.45 });
  MM.loadData().then(() => { S.motionsOK = true; });
  const mk = (key, o = {}) => Object.assign(MM.makeMascot(key, 0, 0, o), { z: 0, vz: 0, goal: null, emote: null, hidden: true, rest: "idle" });
  const cast = { tanu: mk("tanu", { seed: 0.2 }), piyo: mk("piyo", { seed: 1.1 }), daifuku: mk("daifuku", { seed: 2.3 }) };
  const WHO = { tanu: "タヌ", daifuku: "ダイフク", piyo: "ピヨ", narr: "ナレーター" };
  const NAMECOL = { tanu: "#e7a865", daifuku: "#ff8fa0", piyo: "#ffd84a", narr: "#c9b37e" };

  // ---------------------------------------------------------------------------------- helpers
  const act = (m, a) => MM.setAction(m, a, S.t);
  const replay = (m, a) => { if (m.action === a) m.actionStart = S.t; else act(m, a); };
  function* wait(s) { const end = S.t + s; while (S.t < end - 1e-6) yield; }
  function* until(fn) { while (!fn()) yield; }
  function spawn(gen) { S.tasks.push(gen); }
  function emote(m, kind, dur = 1.4) { m.emote = { kind, start: S.t, dur }; }
  function label(target, ruby, vi, dur = 2.6, dy = -14) { S.labels.push({ target, ruby, vi, start: S.t, dur, dy }); sfx("blip"); }
  function fixedLabel(x, y, ruby, vi, dur = 2.6, tag = null, below = false) {
    if (tag) S.labels = S.labels.filter((l) => l.tag !== tag);
    S.labels.push({ fixed: [x, y], ruby, vi, start: S.t, dur, dy: 0, tag, below }); sfx("blip");
  }
  function setPrompt(p) { S.prompt = p; if (p) sfx("bell"); }
  const parseMouth = (s) => (s || "").split(/\s+/).filter(Boolean).map((tok) => { const [a, b] = tok.split(":"); return [Number(a), b]; });
  /** a line in a role's VOICEVOX voice (m = null: off screen); returns how long to hold it */
  function say(m, ruby, vi, voice) {
    S.caption = { who: WHO[voice], color: NAMECOL[voice], ruby, vi, start: S.t };
    const clip = S.voice[`${voice}|${ruby}`];
    if (clip) { S.events.push({ t: S.t, kind: "voice", file: clip.file }); playLive(clip.file, 1); }
    const dur = clip ? clip.dur : 1.2 + ruby.length * 0.08;
    if (m) { m.lip = { vv: parseMouth(clip && clip.mouth), audioDur: dur, marks: [], duration: dur }; m.lipStart = S.t; }
    S.talker = m; S.talkUntil = S.t + dur;
    return Math.max(1.2, dur + 0.35);
  }
  function* sayW(m, ruby, vi, voice, extra = 0) { yield* wait(say(m, ruby, vi, voice) + extra); }
  function setShot(shot, setup) {
    PV.drawImage(screen, 0, 0, SW, SH, 0, 0, SW, SH);
    S.fadeStart = S.t; S.shot = shot; S.labels = []; S.particles = []; S.flying = [];
    for (const m of Object.values(cast)) { m.hidden = true; m.emote = null; m.lip = null; m.goal = null; m.z = 0; m.vz = 0; }
    if (setup) setup();
    sfx("swish");
  }
  function show(m, x, y, s, facing, action = "idle") { Object.assign(m, { x, y, s, facing, hidden: false, rest: action === "sit" ? "sit" : "idle" }); act(m, action); }
  function walk(m, x, speed, action = "walk", then = "idle") { m.goal = { x, speed, action, then }; act(m, action); }
  function jump(m, vz, action = "surprise") { m.vz = vz; m.z = Math.max(m.z, 0.01); act(m, action); sfx("boing"); }
  function sparkle(x, y, n = 6) { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; S.particles.push({ k: "spark", x, y, vx: Math.cos(a) * 26, vy: Math.sin(a) * 26 - 8, age: 0, life: 0.6, world: true }); } }
  function hearts(x, y, n = 3) { sfx("ding"); for (let i = 0; i < n; i++) S.particles.push({ k: "heart", x: x + (i - 1) * 7, y, vx: (i - 1) * 4, vy: -18 - i * 4, age: -i * 0.15, life: 1.3, world: true }); }
  function crumbs(x, y) { for (let i = 0; i < 4; i++) S.particles.push({ k: "crumb2", x, y, vx: (i - 1.5) * 14, vy: -20 - i * 5, age: 0, life: 0.8, world: true, ground: y + 14 }); }
  const trayTop = () => E.tray[1] - 15;
  const slotXY = (i) => [E.tray[0] + MM.TRAY_SLOTS[i][0], trayTop() + MM.TRAY_SLOTS[i][1]];
  const mouthOf = (m) => { const A = S.anchors.get(m); return A ? A.mouth : [m.x, m.y - m.def.height * m.s * 0.5]; };

  // ---------------------------------------------------------------------------------- input (user or bot)
  const nearPlate = (x, y) => Math.abs(x - E.plate[0]) < 20 && y > E.plate[1] - 22 && y < E.plate[1] + 6;
  const nearTray = (x, y) => Math.abs(x - E.tray[0]) < 26 && y > E.tray[1] - 54 && y < E.tray[1] + 6;
  const cloudAt = (x, y) => MM.TSUKI_CLOUDS.findIndex(([cx, cy, r], i) => !S.clouds[i].gone && Math.hypot(x - cx, (y - cy) * 1.4) < r * 1.8);
  function pointerDown(x, y) {
    S.cursor.ripple = S.t; sfx("tap");
    const pr = S.prompt;
    if (!pr) return;
    if (pr.kind === "drag" && !S.drag && S.plate > 0 && S.placed < pr.upTo && nearPlate(x, y)) { S.plate--; S.drag = { x, y }; sfx("pop"); }
    if (pr.kind === "tap" && S.blowAt == null) { const i = cloudAt(x, y); if (i >= 0) blowCloud(i); }
  }
  function pointerMove(x, y) { if (S.drag) { S.drag.x = x; S.drag.y = y; } }
  function pointerUp() {
    if (!S.drag) return;
    const d = S.drag;
    S.drag = null;
    if (nearTray(d.x, d.y) && S.placed < 6) { S.placed++; sfx("plop"); sparkle(...slotXY(S.placed - 1), 6); }
    else { S.plate++; S.flying.push({ from: [d.x, d.y], to: [E.plate[0], E.plate[1] - 8], t0: S.t, dur: 0.25 }); }
  }
  function blowCloud(i) {
    const piyo = cast.piyo;
    S.blowAt = S.t; S.blowTarget = i;
    piyo.facing = 1;
    replay(piyo, "blow");
  }
//@@BOT@@
  // ---------------------------------------------------------------------------------- the script
  // every counted line is a literal say() so gen_voices_vv.py finds and voices it
  const COUNT = [
    () => say(cast.piyo, "ひとつ！", "Một cái!", "piyo"),
    () => say(cast.piyo, "ふたつ！", "Hai cái!", "piyo"),
    () => say(cast.piyo, "みっつ！", "Ba cái!", "piyo"),
    () => say(cast.piyo, "よっつ！", "Bốn cái!", "piyo"),
    () => say(cast.piyo, "いつつ！", "Năm cái!", "piyo"),
    () => say(cast.piyo, "むっつ！", "Sáu cái!", "piyo"),
  ];
  const COUNT_TAG = [["ひとつ", "1 cái"], ["ふたつ", "2 cái"], ["みっつ", "3 cái"], ["よっつ", "4 cái"], ["いつつ", "5 cái"], ["むっつ", "6 cái"]];
  function onCount(n) {
    replay(cast.piyo, "count_up");
    COUNT[n - 1]();
    fixedLabel(E.tray[0], trayTop() - 22, COUNT_TAG[n - 1][0], COUNT_TAG[n - 1][1], 1.6, "count");
    act(cast.tanu, "nod");
    spawn((function* () { yield* wait(0.9); if (cast.tanu.action === "nod") act(cast.tanu, "sit"); })());
  }
  /** count every dango placed until there are `upTo` on the stand (the bot plays it in autoplay) */
  function* fillTray(upTo) {
    setPrompt({ kind: "drag", upTo, ja: "お{団子|だんご}を {三方|さんぼう}に のせよう", vi: "Kéo bánh dango từ đĩa lên khay sanbō" });
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.5);
      while (S.placed < upTo) {
        yield* botDrag(E.plate[0] + 2, E.plate[1] - 9, E.tray[0], trayTop() - 14);
        yield* wait(0.95);
      }
      S.cursor.visible = false;
    })());
    let seen = S.placed;
    while (S.placed < upTo || seen < S.placed) {
      if (S.placed > seen) { seen = S.placed; onCount(seen); }
      yield;
    }
    yield* wait(1.0);
    S.prompt = null;
  }
  function* main() {
    const { tanu, piyo, daifuku } = cast;
    yield* until(() => S.motionsOK);
    // A. dusk falls on the village; the three walk home under the rising full moon
    setShot("wide", () => {
      S.cam = 430; S.tod = 1.0; S.todGoal = 1.8; S.todSpeed = 0.085;
      show(daifuku, S.cam - 72, FEET + 4, 1, 1, "walk"); show(piyo, S.cam - 44, FEET + 2, 1, 1, "walk"); show(tanu, S.cam - 14, FEET, 1, 1, "walk");
      walk(tanu, S.cam + 196, 30); walk(piyo, S.cam + 166, 30); walk(daifuku, S.cam + 136, 28);
    });
    bgm("koto");
    S.title = { ja: "お{月見|つきみ}", sub: "Ngắm trăng rằm — đếm đồ vật: ひとつ・ふたつ・みっつ…", start: S.t };
    yield* wait(3.0);
    S.title = null;
    yield* sayW(null, "{今夜|こんや}は、{十五夜|じゅうごや}です。", "Đêm nay là đêm rằm tháng Tám.", "narr");
    fixedLabel(62 + S.cam, 34, "{満月|まんげつ}", "trăng tròn", 2.6);
    yield* until(() => !tanu.goal && !piyo.goal && !daifuku.goal);
    tanu.facing = -1; act(tanu, "wave");
    yield* sayW(tanu, "みんなで お{月見|つきみ}を しよう！", "Cả nhóm cùng ngắm trăng nào!", "tanu");
    act(tanu, "happy"); act(piyo, "happy"); act(daifuku, "happy"); emote(piyo, "note", 1.2);
    label(tanu, "お{月見|つきみ}", "ngắm trăng", 2.2);
    yield* wait(1.8);

    // B. on the engawa: put the dango on the sanbō, counting them (drag)
    setShot("engawa", () => {
      S.cam = 0; S.tod = 2;
      show(tanu, 98, 186, 1.7, 1, "sit"); show(daifuku, 216, 187, 1.7, -1, "sit"); show(piyo, 266, 185, 1.7, -1, "sit");
    });
    yield* wait(0.9);
    fixedLabel(E.plate[0], E.plate[1] - 14, "お{団子|だんご}", "bánh dango", 2.4);
    act(piyo, "count_up");
    yield* sayW(piyo, "お{団子|だんご}を {並|なら}べよう！", "Mình xếp bánh dango nào!", "piyo");
    fixedLabel(E.tray[0], trayTop() - 4, "{三方|さんぼう}", "khay sanbō", 2.2);
    yield* fillTray(5);
    // Daifuku cannot wait: one dango is gone
    emote(daifuku, "heart", 1.2);
    yield* wait(1.0);
    act(daifuku, "sneak_eat");                     // emits grab (the top dango flies into its mouth) and chomp
    yield* wait(0.55);
    say(daifuku, "ぱくっ！", "Ực!", "daifuku");
    yield* wait(1.1);
    fixedLabel(E.tray[0], trayTop() - 22, "よっつ", "4 cái", 1.8, "count");
    jump(piyo, 60, "surprise"); emote(piyo, "excl", 1.0);
    yield* sayW(piyo, "あっ！ ダイフク！", "Ơ kìa, Daifuku!", "piyo");
    act(daifuku, "sit"); emote(daifuku, "sweat", 2.4);
    label(daifuku, "{食|た}べちゃった", "lỡ ăn mất", 2.6);
    yield* sayW(daifuku, "えへへ… ひとつ {食|た}べちゃった。", "Hì hì… tớ lỡ ăn mất một cái rồi.", "daifuku", 0.1);
    act(tanu, "laugh");
    label(tanu, "あと ふたつ", "còn hai cái nữa", 2.2);
    yield* sayW(tanu, "あと ふたつ！", "Còn hai cái nữa!", "tanu");
    act(tanu, "sit");
    yield* fillTray(6);
    for (const m of [tanu, piyo, daifuku]) act(m, "happy");
    sfx("chime"); sparkle(E.tray[0], trayTop() - 12, 12);
    yield* sayW(null, "お{団子|だんご}が むっつ {並|なら}びました。", "Sáu chiếc bánh dango đã xếp xong.", "narr");

    // C. clouds hide the moon: tap them and Piyo blows them away
    for (const m of [tanu, piyo, daifuku]) { m.facing = 1; act(m, "moon_gaze"); }
    yield* wait(0.6);
    fixedLabel(MM.TSUKI_CLOUDS[0][0], MM.TSUKI_CLOUDS[0][1] + 6, "{雲|くも}", "mây", 2.6);
    yield* sayW(tanu, "でも、{雲|くも}で {月|つき}が {見|み}えないね。", "Nhưng mây che mất, chẳng thấy trăng đâu.", "tanu");
    jump(piyo, 70, "happy");
    yield* sayW(piyo, "ピヨが ふきとばす！", "Để Piyo thổi bay mây đi!", "piyo");
    act(piyo, "sit");
    setPrompt({ kind: "tap", ja: "{雲|くも}を タップして ふきとばそう", vi: "Chạm vào từng đám mây — Piyo sẽ thổi bay" });
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.5);
      for (const i of [0, 1, 2]) {
        yield* until(() => S.blowAt == null);
        const [cx, cy] = MM.TSUKI_CLOUDS[i];
        yield* botTap(cx, cy);
        yield* wait(0.3);
      }
      S.cursor.visible = false;
    })());
    yield* until(() => S.clouds.every((c) => c.gone) && S.blowAt == null);
    S.prompt = null;
    // the full moon
    S.moonGoal = 1; bgm("night"); sfx("chime"); sparkle(E.moon[0], E.moon[1], 14);
    for (const m of [tanu, piyo, daifuku]) act(m, "moon_gaze");
    yield* wait(1.4);
    fixedLabel(E.moon[0], E.moon[1] + 4, "まるい", "tròn", 2.6);
    yield* sayW(piyo, "わあ、まるい {月|つき}！", "Oa, trăng tròn quá!", "piyo");
    label(tanu, "きれい", "đẹp", 2.4);
    yield* sayW(tanu, "きれいですね。", "Đẹp quá nhỉ.", "tanu", 0.5);

    // D. the moon close-up: a rabbit pounding mochi
    setShot("moon", () => { S.rabbit = 0; S.rabbitGoal = 0; });
    yield* wait(1.0);
    S.rabbitGoal = 1;
    yield* wait(0.8);
    yield* sayW(null, "{月|つき}に うさぎが いるよ。", "Trên mặt trăng có một chú thỏ đấy.", "tanu");
    fixedLabel(MM.MOON_CLOSE.ears[0], MM.MOON_CLOSE.ears[1], "うさぎ", "con thỏ", 2.6);
    yield* wait(0.8);
    fixedLabel(MM.MOON_CLOSE.usuFoot[0], MM.MOON_CLOSE.usuFoot[1], "おもちを つく", "giã bánh mochi", 3.0, null, true);
    yield* sayW(null, "ほんとうだ！ おもちを ついてる！", "Thật kìa! Nó đang giã bánh mochi!", "piyo", 0.6);

    // E. back on the engawa: Daifuku is a mochi too
    setShot("engawa", () => {
      show(tanu, 98, 186, 1.7, 1, "moon_gaze"); show(daifuku, 216, 187, 1.7, -1, "sit"); show(piyo, 266, 185, 1.7, -1, "sit");
    });
    yield* wait(0.6);
    emote(daifuku, "q", 1.8);
    yield* sayW(daifuku, "おもち…？ ぼくの こと？", "Mochi…? Nói tớ đấy à?", "daifuku", 0.2);
    tanu.facing = 1; act(tanu, "laugh"); act(piyo, "laugh"); emote(daifuku, "sweat", 1.8); daifuku.eyesOverride = "squeeze";
    yield* wait(1.6);
    daifuku.eyesOverride = null;
    for (const m of [tanu, piyo, daifuku]) act(m, "sit");
    yield* sayW(tanu, "みんなで {食|た}べよう！", "Cả nhóm cùng ăn nào!", "tanu");
    for (const m of [tanu, piyo, daifuku]) act(m, "happy");
    yield* sayW(tanu, "いただきます！", "Mời cả nhà ăn!", "tanu");
    // each takes a dango from the top of the stand
    for (const m of [tanu, daifuku, piyo]) {
      if (S.placed > 0) { S.placed--; S.flying.push({ from: slotXY(S.placed), toM: m, t0: S.t, dur: 0.3 }); sfx("pop"); }
      act(m, "eat");
      yield* wait(0.25);
    }
    yield* wait(0.9);
    for (const m of [tanu, piyo, daifuku]) { act(m, "happy"); emote(m, "heart", 1.6); }
    hearts(E.tray[0], trayTop() - 30, 3);
    yield* wait(2.0);
    S.endCard = { start: S.t, title: "お{月見|つきみ}", sub: "ひとつ・ふたつ・みっつ・よっつ・いつつ・むっつ — đếm đồ vật bằng 〜つ" };
    bgm("stop");
    yield* wait(3.0);
    S.done = true;
  }

  // ---------------------------------------------------------------------------------- simulation
  const DT = 1 / 60;
  function onMotionEvent(ev, m) {
    if (ev === "puff" && S.blowTarget >= 0) {
      const c = S.clouds[S.blowTarget], [cx, cy] = MM.TSUKI_CLOUDS[S.blowTarget];
      c.gone = true; c.v = 40;
      S.moonGoal = S.clouds.filter((q) => q.gone).length / 3;
      sfx("whoosh");
      say(cast.piyo, "ふーっ！", "Phù!", "piyo");
      const [mx, my] = mouthOf(m);
      for (let i = 0; i < 7; i++) {
        const dx = cx - mx, dy = cy - my, d = Math.hypot(dx, dy) || 1, sp = 170 + i * 14;
        S.particles.push({ k: "gust", x: mx + (i - 3) * 2, y: my - i, vx: (dx / d) * sp + (i - 3) * 6, vy: (dy / d) * sp, age: -i * 0.03, life: 0.55, world: true });
      }
    }
    if (ev === "grab" && S.placed > 0) { S.placed--; S.flying.push({ from: slotXY(S.placed), toM: m, t0: S.t, dur: 0.25 }); sfx("pop"); }
    if (ev === "chomp") { sfx("chomp"); const [x, y] = mouthOf(m); crumbs(x, y + 2); }
  }
  function step() {
    S.t += DT;
    for (let i = 0; i < S.tasks.length; i++) { const r = S.tasks[i].next(); if (r.done) { S.tasks.splice(i, 1); i--; } }
    if (S.tod !== S.todGoal) { const d = S.todGoal - S.tod; S.tod += Math.sign(d) * Math.min(Math.abs(d), S.todSpeed * DT); }
    S.moonClear += (S.moonGoal - S.moonClear) * Math.min(1, DT * 1.6);
    S.rabbit += (S.rabbitGoal - S.rabbit) * Math.min(1, DT * 1.4);
    if (S.shot === "moon" && S.rabbit > 0.4 && MM.rabbitHit(S.t - DT, S.t)) sfx("pon");
    for (const c of S.clouds) if (c.gone) { c.v += 110 * DT; c.off += c.v * DT; c.a = Math.max(0, c.a - DT * 0.9); }
    if (S.blowAt != null && S.t - S.blowAt > 1.05) S.blowAt = null;
    for (const m of Object.values(cast)) {
      if (m.hidden) continue;
      if (m.goal) {
        const dx = m.goal.x - m.x, stepx = Math.sign(dx) * Math.min(Math.abs(dx), m.goal.speed * DT);
        m.x += stepx; m.dist += Math.abs(stepx);
        if (Math.abs(dx) > 0.5) m.facing = dx > 0 ? 1 : -1;
        if (Math.abs(m.goal.x - m.x) < 0.5) { const then = m.goal.then; m.goal = null; act(m, then); }
      }
      if (m.z > 0 || m.vz) {
        m.vz -= 420 * DT; m.z += m.vz * DT;
        if (m.z <= 0) { m.z = 0; m.vz = 0; m.landed = S.t; sfx("pop"); if ((m.action === "surprise" || m.action === "happy") && !m.goal) act(m, m.rest); }
      }
      const ta = S.t - m.actionStart;
      for (const ev of MM.motionEvents(m.action, ta - DT, ta)) onMotionEvent(ev, m);
      MM.updatePose(m, S.t);
      const sp = S.talker;
      if (sp && sp !== m && !sp.hidden && S.t < S.talkUntil + 0.4 && (m.action === "idle" || m.action === "sit")) m.pose.lookX = Math.sign(sp.x - m.x) * m.facing * 0.8;
    }
    S.flying = S.flying.filter((f) => S.t - f.t0 < f.dur);
    for (const p of S.particles) {
      p.age += DT;
      if (p.age < 0) continue;
      if (p.k === "crumb2") { p.vy += 260 * DT; if (p.y > p.ground) { p.y = p.ground; p.vy *= -0.3; p.vx *= 0.5; } }
      else if (p.k === "spark") { p.vx *= 0.88; p.vy *= 0.88; }
      else if (p.k === "heart") p.vx = Math.sin(p.age * 5) * 8;
      else if (p.k === "gust") { p.vx *= 0.985; p.vy *= 0.985; }
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    S.particles = S.particles.filter((p) => p.age < p.life);
    // ambient: fireflies over the garden at night
    const f = Math.floor(S.t * 60);
    if ((S.shot === "engawa" || (S.shot === "wide" && S.tod > 1.4)) && f % 16 === 0)
      S.particles.push({ k: "firefly", x: S.cam + 70 + MM.hash(f) * 250, y: (S.shot === "wide" ? 120 : 132) + MM.hash(f * 2.3) * 28, vx: 0, vy: -2, age: 0, life: 4 + MM.hash(f) * 2, world: true, seed: f });
  }

  // ---------------------------------------------------------------------------------- drawing
//@@PIXELDRAW@@
  function drawParticle2(c, p) {
    if (p.age < 0) return;
    const x = Math.round(p.x - S.cam), y = Math.round(p.y), a = p.age / p.life;
    if (p.k === "gust") { c.fillStyle = a < 0.5 ? "rgba(236,244,255,0.9)" : "rgba(200,214,250,0.6)"; const n = Math.hypot(p.vx, p.vy) || 1; for (let i = 0; i < 4; i++) c.fillRect(Math.round(x - (p.vx / n) * i * 1.5), Math.round(y - (p.vy / n) * i * 1.5), 1, 1); return; }
    if (p.k === "crumb2") { c.fillStyle = "#f6f3ea"; c.fillRect(x, y, 1, 1); return; }
    drawParticle(c, p);
  }
  /** multiply the cast layer by a light colour (alpha kept), then a soft warm rim from the shoji lamp */
  function grade(rgb, warm) {
    MK.clearRect(0, 0, LW, LH);
    MK.drawImage(layer, 0, 0);
    Y.globalCompositeOperation = "multiply";
    Y.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
    Y.fillRect(0, 0, LW, LH);
    Y.globalCompositeOperation = "destination-in";
    Y.drawImage(mask, 0, 0);
    if (warm) { Y.globalCompositeOperation = "source-atop"; MM.softGlow(Y, 26, 168, 120, "255,196,120", warm); }
    Y.globalCompositeOperation = "source-over";
  }
  function drawStage() {
    L.imageSmoothingEnabled = false;
    const anchors = new Map();
    if (S.shot === "moon") {
      MM.drawMoonClose(L, S.t, S);
    } else {
      const wide = S.shot === "wide", ox = wide ? S.cam : 0;
      if (wide) MM.drawWorld(L, S.cam, S.t, S.tod, WORLD);
      else MM.drawEngawa(L, S.t, S);
      for (const p of S.particles) if (p.k === "firefly") drawParticle2(L, p); // in the garden, behind the cast
      Y.clearRect(0, 0, LW, LH);
      const vis = Object.values(cast).filter((m) => !m.hidden);
      const items = vis.map((m) => ({ y: m.y, m }));
      if (!wide) items.push(
        { y: E.vase[1], draw: () => MM.drawSusukiVase(Y, E.vase[0], E.vase[1], S.t) },
        { y: E.plate[1], draw: () => MM.drawPlate(Y, E.plate[0], E.plate[1], S.plate) },
        { y: E.tray[1], draw: () => MM.drawSanbo(Y, E.tray[0], E.tray[1], S.placed) });
      items.sort((a, b) => a.y - b.y);
      for (const it of items) {
        if (it.draw) { it.draw(); continue; }
        const m = it.m;
        const real = { ...m, x: m.x - ox, pose: { ...m.pose, hop: (m.pose.hop || 0) + m.z / m.s } };
        if (m.landed != null && S.t - m.landed < 0.18) real.pose.sq = (real.pose.sq || 0) + 0.22 * (1 - (S.t - m.landed) / 0.18);
        MM.groundShadow(Y, real.x, m.y, m.def.height * m.s, m.z, wide ? undefined : "rgba(30,18,12,0.3)");
        anchors.set(m, MM.drawMascot(Y, real));
      }
      if (wide) { const k = Math.min(1, S.tod), n = Math.max(0, S.tod - 1); grade([255 - 10 * k - 120 * n, 255 - 50 * k - 95 * n, 255 - 85 * k - 10 * n]); }
      else grade([206 + 18 * S.moonClear, 212 + 16 * S.moonClear, 246], 0.3);
      L.drawImage(layer, 0, 0);
      // dango in flight (back to the plate, or into a mouth)
      for (const f of S.flying) {
        const u = Math.min(1, (S.t - f.t0) / f.dur), to = f.toM ? (anchors.get(f.toM) || {}).mouth || f.from : f.to;
        MM.drawDango(L, f.from[0] + (to[0] - f.from[0]) * u, f.from[1] + (to[1] - f.from[1]) * u - Math.sin(u * Math.PI) * 10, 4.5 - (f.toM ? u * 1.5 : 0));
      }
      if (S.drag) MM.drawDango(L, S.drag.x, S.drag.y - 2, 4.5);
      for (const m of vis) if (anchors.get(m)) drawEmote(L, m, anchors.get(m));
      if (wide) MM.drawForeground(L, S.cam, S.t, S.tod);
      // interaction hints, only while that prompt is up
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
      if (S.prompt && S.prompt.kind === "drag" && !S.drag) {
        L.strokeStyle = `rgba(255,246,190,${0.4 + 0.4 * pulse})`; L.setLineDash([2, 2]);
        L.beginPath(); L.arc(E.tray[0] + 0.5, trayTop() - 10.5, 20 + pulse * 2, 0, Math.PI * 2); L.stroke();
        L.setLineDash([]);
        MM.softGlow(L, E.plate[0], E.plate[1] - 7, 18, "255,240,170", 0.18 + 0.12 * pulse);
      }
      if (S.prompt && S.prompt.kind === "tap") {
        L.strokeStyle = `rgba(255,246,190,${0.45 + 0.4 * pulse})`; L.setLineDash([2, 2]);
        MM.TSUKI_CLOUDS.forEach(([cx, cy, r], i) => { if (!S.clouds[i].gone) { L.beginPath(); L.arc(cx + 0.5, cy + 0.5, r * 1.6 + pulse * 2, 0, Math.PI * 2); L.stroke(); } });
        L.setLineDash([]);
      }
    }
    for (const p of S.particles) if (p.k !== "firefly" || S.shot === "moon") drawParticle2(L, p);
    S.anchors = anchors;
    return anchors;
  }

  // ---------------------------------------------------------------------------------- UI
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
      const w = rubyWidth(D, S.endCard.title, 56);
      drawRuby(D, S.endCard.title, SW / 2 - w / 2, SH / 2, 56, "#fff3c4");
      D.font = `18px ${VI}`; D.fillStyle = "#b9c6e6";
      D.fillText(S.endCard.sub, SW / 2 - D.measureText(S.endCard.sub).width / 2, SH / 2 + 48);
      D.restore();
    }
    drawCaption();
  }
//@@RUN@@
