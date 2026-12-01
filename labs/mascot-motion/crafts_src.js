/*
 * うごきの テスト：編む・釣る — two "hard" actions built from four layers:
 *   1. body keyframes from motions.json (weave_hat, hat_up, cast, wait_fish, reel, show_fish),
 *   2. props on anchors (the hat on the lap / in the hands / onto the head, the rod in the hand),
 *   3. prop state (hat progress, rod angle + bend from the keys, bobber states, the fish),
 *   4. small physics (the verlet fishing line, the fish's leap, ripples, splashes).
 * crafts.js is built from this file + shared parts of demo.js (`python3 build_theater.py crafts`).
 */
(function () {
  "use strict";
  const MM = window.MM;
  const LW = 320, LH = 200, SC = 3, SW = LW * SC, SH = LH * SC, CAP = 120;
  const params = new URLSearchParams(location.search);
  const RECORD = params.get("record") === "1";
  const INTERACTIVE = params.get("interactive") === "1";
//@@CANVASES@@
  const S = {
    t: 0, cam: 0, shot: "house", particles: [], tasks: [], caption: null, prompt: null, labels: [], counter: null, title: null, endCard: null,
    cursor: { x: 160, y: 120, visible: false, down: false, ripple: -9 }, fadeStart: -9, drag: null, done: false, events: [], voice: {}, started: RECORD,
    motionsOK: false, holding: false, kasa: null, rope: null, bob: null, fish: null, rodTip: null, struck: false, bite: null, fusumaOpen: 0, doorOpen: 0,
  };
//@@SOUND@@
  Object.assign(SFXVOL, { splash: 0.5, plop: 0.4, step: 0.25, loom: 0.25, pon: 0.35 });
  fetch("motions.json").then((r) => r.json()).then((js) => { for (const k in js) if (!k.startsWith("_")) MM.defineMotion(k, js[k]); S.motionsOK = true; });
  const mk = (key, o = {}) => Object.assign(MM.makeMascot(key, 0, 0, o), { z: 0, vz: 0, goal: null, emote: null, hidden: true, layer: "main" });
  const cast = { tanu: mk("tanu", { seed: 0.2 }), piyo: mk("piyo", { seed: 1.1 }), daifuku: mk("daifuku", { seed: 2.3 }) };
  const WHO = { tanu: "タヌ", ojii: "おじいさん（タヌ）", daifuku: "ダイフク", piyo: "ピヨ", narr: "ナレーター" };
  const NAMECOL = { tanu: "#e7a865", ojii: "#e7a865", daifuku: "#ff8fa0", piyo: "#ffd84a", narr: "#c9b37e" };

  const act = (m, a) => MM.setAction(m, a, S.t);
  function* wait(s) { const end = S.t + s; while (S.t < end - 1e-6) yield; }
  function* until(fn) { while (!fn()) yield; }
  function spawn(gen) { S.tasks.push(gen); }
  function emote(m, kind, dur = 1.4) { m.emote = { kind, start: S.t, dur }; }
  function label(target, ruby, vi, dur = 2.6, dy = -14) { S.labels.push({ target, ruby, vi, start: S.t, dur, dy }); sfx("blip"); }
  function setPrompt(p) { S.prompt = p; if (p) sfx("bell"); }
  const parseMouth = (s) => (s || "").split(/\s+/).filter(Boolean).map((tok) => { const [a, b] = tok.split(":"); return [Number(a), b]; });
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
    S.fadeStart = S.t; S.shot = shot; S.labels = []; S.particles = [];
    for (const m of Object.values(cast)) { m.hidden = true; m.emote = null; m.lip = null; }
    if (setup) setup();
    sfx("swish");
  }
  function show(m, x, y, s, facing, action = "idle") { Object.assign(m, { x, y, s, facing, hidden: false }); act(m, action); }
  function sparkle(x, y, n = 6) { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; S.particles.push({ k: "spark", x, y, vx: Math.cos(a) * 26, vy: Math.sin(a) * 26 - 8, age: 0, life: 0.6, world: true }); } }
  function splash(x, y, n = 8) {
    sfx("splash");
    for (let i = 0; i < n; i++) S.particles.push({ k: "drop", x, y, vx: (i - n / 2) * 9, vy: -40 - (i % 3) * 18, age: 0, life: 0.8, world: true, ground: y + 2 });
    for (let i = 0; i < 3; i++) S.particles.push({ k: "ripple", x, y: y + 1, vx: 0, vy: 0, age: -i * 0.18, life: 1.2, world: true });
  }

  // ---------------------------------------------------------------------------------- input
  function pointerDown(x, y) {
    S.cursor.ripple = S.t; sfx("tap");
    const pr = S.prompt;
    if (!pr) return;
    if (pr.kind === "hold") S.holding = true;
    if (pr.kind === "strike" && S.bite != null) S.struck = true;
  }
  function pointerMove() {}
  function pointerUp() { S.holding = false; }
//@@BOT@@
  // ---------------------------------------------------------------------------------- the script
  const lap = () => { const t = cast.tanu; return [t.x + t.facing * 4 * t.s, t.y - 3 * t.s]; };
  function* main() {
    const { tanu, piyo, daifuku } = cast;
    yield* until(() => S.motionsOK);
    // A. weaving a kasa by the hearth (hold to weave)
    setShot("house", () => { show(tanu, 92, 196, 2.2, 1, "sit"); tanu.costume = "ojiisan"; tanu.costumeOpts = {}; S.kasa = { p: 0, on: "lap" }; });
    bgm("winter");
    S.title = { ja: "うごきの テスト：{編|あ}む・{釣|つ}る", sub: "keyframe (dữ liệu) + đạo cụ gắn tay + trạng thái đạo cụ + vật lý dây", start: S.t };
    yield* wait(2.4);
    S.title = null;
    yield* sayW(tanu, "{笠|かさ}を {編|あ}みましょう。", "Nào, mình đan nón thôi.", "ojii");
    setPrompt({ kind: "hold", ja: "{長押|ながお}しで {笠|かさ}を {編|あ}もう", vi: "Nhấn giữ để đan nón (thả ra là dừng)" });
    if (!INTERACTIVE) spawn((function* () {
      const [lx, ly] = lap();
      yield* botMove(lx + 8, ly - 4); S.cursor.down = true; pointerDown(lx, ly);
      yield* wait(2.0); S.cursor.down = false; pointerUp();          // let go once: the hands stop
      yield* wait(0.8); S.cursor.down = true; pointerDown(lx, ly);
      yield* until(() => S.kasa.p >= 1); S.cursor.down = false; pointerUp(); S.cursor.visible = false;
    })());
    let labelled = false;
    while (S.kasa.p < 1) {
      const want = S.holding ? "weave_hat" : "sit";
      if (tanu.action !== want) act(tanu, want);
      if (S.holding && !labelled) { label(tanu, "{編|あ}む", "đan", 2.6); labelled = true; }
      yield;
    }
    S.prompt = null; S.holding = false;
    sfx("chime"); sparkle(...lap(), 10);
    S.kasa.on = "hands"; act(tanu, "hat_up");
    yield* sayW(tanu, "できた！", "Xong rồi!", "ojii", 0.1);
    S.kasa.on = "fly"; S.kasa.t0 = S.t;
    yield* wait(0.5);
    tanu.costumeOpts = { kasa: true }; S.kasa = null; sfx("pop"); act(tanu, "nod");
    label(tanu, "かぶる", "đội (nón)", 2.0);
    yield* wait(2.0);
    // B. fishing from the pier (cast, wait, tap when the float sinks, reel, the leap)
    setShot("pond", () => {
      show(piyo, 100, 151, 1.35, 1, "idle"); show(daifuku, 46, 152, 1.3, 1, "sit");
      S.rope = MM.makeRope(16, 26); S.bob = { state: "hang", x: 0, y: 0, vx: 0, vy: 0 }; S.fish = null; S.bite = null; S.struck = false;
    });
    bgm("day");
    yield* sayW(piyo, "{魚|さかな}を {釣|つ}るよ〜！", "Mình câu cá đây!", "piyo");
    act(piyo, "cast");
    label(piyo, "{釣|つ}る", "câu cá", 2.6);
    yield* until(() => S.bob.state === "float");
    act(piyo, "wait_fish");
    yield* wait(1.5);
    emote(piyo, "zzz", 1.2);
    yield* wait(1.9);
    // the bite
    S.bite = S.t; S.bob.state = "bite";
    emote(daifuku, "excl", 1.2); act(daifuku, "surprise");
    yield* sayW(daifuku, "ひいてる！", "Cá cắn câu kìa!", "daifuku", -0.3);
    setPrompt({ kind: "strike", ja: "{今|いま}だ！ タップ！", vi: "Phao chìm rồi — chạm ngay!" });
    if (!INTERACTIVE) spawn((function* () { yield* wait(0.4); yield* botTap(S.bob.x, S.bob.y - 6); S.cursor.visible = false; })());
    yield* until(() => S.struck);
    S.prompt = null;
    emote(piyo, "excl", 0.8); act(piyo, "reel"); act(daifuku, "sit");
    S.bob.state = "reel";
    yield* wait(1.5);
    // the leap: from the water to Piyo's wing
    S.fish = { state: "leap", t0: S.t, from: [S.bob.x, S.bob.y], held: false };
    S.bob.state = "fish";
    splash(S.bob.x, S.bob.y, 10);
    yield* wait(0.85);
    S.fish.state = "held";
    act(piyo, "show_fish"); sfx("chime"); sparkle(piyo.x + 10, piyo.y - 40, 10);
    yield* sayW(piyo, "{釣|つ}れた！", "Câu được rồi!", "piyo");
    emote(daifuku, "heart", 1.8); act(daifuku, "happy");
    yield* sayW(daifuku, "おいしそう…", "Trông ngon quá…", "daifuku", 0.4);
    S.endCard = { start: S.t, title: "{編|あ}む・{釣|つ}る", sub: "6 động tác viết bằng dữ liệu keyframe (motions.json) · đạo cụ + vật lý dây câu" };
    bgm("stop");
    yield* wait(2.6);
    S.done = true;
  }

  // ---------------------------------------------------------------------------------- simulation
  const DT = 1 / 60;
  function step() {
    S.t += DT;
    for (let i = 0; i < S.tasks.length; i++) { const r = S.tasks[i].next(); if (r.done) { S.tasks.splice(i, 1); i--; } }
    for (const m of Object.values(cast)) {
      if (m.hidden) continue;
      if (m.z > 0 || m.vz) { m.vz -= 420 * DT; m.z += m.vz * DT; if (m.z <= 0) { m.z = 0; m.vz = 0; } }
      // keyframe events of the motion being played (straws, the cast release, reel clicks)
      const ta = S.t - m.actionStart;
      for (const ev of MM.motionEvents(m.action, ta - DT, ta)) {
        if (ev === "strand" && S.kasa) { sfx("step"); const [lx, ly] = lap(); S.particles.push({ k: "straw", x: lx + (Math.random() < 0.5 ? -8 : 8), y: ly - 2, vx: (Math.sin(S.t * 7) * 20), vy: -30, age: 0, life: 0.7, world: true }); }
        if (ev === "release" && S.bob && S.bob.state === "hang") { S.bob.state = "fly"; S.bob.vx = 118; S.bob.vy = -86; sfx("whoosh"); }
        if (ev === "reel") sfx("loom");
      }
      MM.updatePose(m, S.t);
      const sp = S.talker;
      if (sp && sp !== m && S.t < S.talkUntil + 0.4 && (m.action === "idle" || m.action === "sit")) m.pose.lookX = Math.sign(sp.x - m.x) * m.facing * 0.8;
    }
    if (S.kasa && S.holding) S.kasa.p = Math.min(1, S.kasa.p + DT * 0.26);
    // bobber + line
    const b = S.bob;
    if (b && S.rodTip) {
      if (b.state === "fly") {
        b.vy += 260 * DT; b.x += b.vx * DT; b.y += b.vy * DT;
        if (b.y >= 170 && b.vy > 0) { b.y = 170; b.state = "float"; splash(b.x, b.y, 7); }
      } else if (b.state === "float") b.y = 170 + Math.sin(S.t * 2.6) * 0.7;
      else if (b.state === "bite") {
        const dip = Math.sin((S.t - S.bite) * 13) > 0.2;
        if (dip && !b.dipped) { sfx("plop"); S.particles.push({ k: "ripple", x: b.x, y: 171, vx: 0, vy: 0, age: 0, life: 1.0, world: true }); }
        b.dipped = dip; b.y = 170 + (dip ? 3 : 0); b.sink = dip ? 1 : 0;
      } else if (b.state === "reel") {
        b.x += (S.rodTip[0] + 26 - b.x) * Math.min(1, DT * 1.4); b.y = 171 + Math.sin(S.t * 20) * 1;
        if (Math.floor(S.t * 6) !== Math.floor((S.t - DT) * 6)) S.particles.push({ k: "drop", x: b.x, y: b.y, vx: (Math.random() - 0.5) * 30, vy: -30, age: 0, life: 0.5, world: true, ground: b.y + 2 });
      }
      if (b.state === "hang") { S.rope.pinEnd = null; MM.stepRope(S.rope, S.rodTip, DT); const e = S.rope.pts[S.rope.pts.length - 1]; b.x = e.x; b.y = e.y; }
      else { S.rope.pinEnd = b.state === "fish" && S.fishMouth ? S.fishMouth : [b.x, b.y - 4]; MM.stepRope(S.rope, S.rodTip, DT); }
    }
    for (const p of S.particles) {
      p.age += DT;
      if (p.age < 0) continue;
      if (p.k === "drop") { p.vy += 300 * DT; if (p.y > p.ground) p.age = p.life; }
      else if (p.k === "straw") { p.vy += 120 * DT; p.vx *= 0.96; }
      else if (p.k === "spark") { p.vx *= 0.88; p.vy *= 0.88; }
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    S.particles = S.particles.filter((p) => p.age < p.life);
  }

  // ---------------------------------------------------------------------------------- drawing
//@@PIXELDRAW@@
  function drawParticle2(c, p) {
    const x = Math.round(p.x), y = Math.round(p.y), a = p.age / p.life;
    if (p.age < 0) return;
    if (p.k === "drop") { c.fillStyle = a < 0.5 ? "#e8f6ff" : "#a8d8f2"; c.fillRect(x, y, 1, 2); return; }
    if (p.k === "ripple") { MM.drawRipple(c, x, y, 2 + a * 14, a < 0.5 ? "#d8f0fb" : "#9ad4f0"); return; }
    if (p.k === "straw") { MM.pxLine(c, x, y, x + 3, y - 2, "#e8c983"); return; }
    drawParticle(c, p);
  }
  function drawCast(list) {
    const anchors = new Map();
    for (const m of list.sort((a, b) => a.y - b.y)) {
      const real = { ...m, pose: { ...m.pose, hop: (m.pose.hop || 0) + m.z / m.s } };
      MM.groundShadow(L, m.x, m.y, m.def.height * m.s, m.z, S.shot === "pond" ? "rgba(60,40,20,0.25)" : undefined);
      anchors.set(m, MM.drawMascot(L, real));
    }
    return anchors;
  }
  function drawStage() {
    const vis = Object.values(cast).filter((m) => !m.hidden);
    let anchors;
    if (S.shot === "house") {
      MM.drawHouse(L, S.t, S); MM.drawFusuma(L, S.t, S); MM.drawHearth(L, S.t, S);
      anchors = drawCast(vis);
      const k = S.kasa, tanu = cast.tanu, A = anchors.get(tanu);
      if (k && A) {
        let pos = lap(), scale = tanu.s;
        if (k.on === "hands") pos = [A.top[0], A.top[1] - 3 * tanu.s];
        if (k.on === "fly") { const u = Math.min(1, (S.t - k.t0) / 0.5), from = [A.top[0], A.top[1] - 3 * tanu.s]; pos = [from[0] + (A.top[0] - from[0]) * u, from[1] + (A.top[1] + 10 * tanu.s - from[1]) * u - Math.sin(u * Math.PI) * 10]; }
        const hat = MM.drawKasaWork(L, pos[0], pos[1], scale * 1.15, k.p, S.t);
        if (k.on === "lap" && tanu.action === "weave_hat") { // straw strands from the rim to both hands
          MM.pxLine(L, ...hat.rim(-0.4), A.hand[0], A.hand[1], "#e8c983");
          MM.pxLine(L, ...hat.rim(Math.PI + 0.4), A.handF[0], A.handF[1], "#e8c983");
        }
        if (S.prompt && S.prompt.kind === "hold") { // progress meter over the head
          const bx = Math.round(A.top[0] - 20), by = Math.round(A.top[1] - 14);
          MM.R(L, bx - 1, by - 1, 42, 6, "#2a1e16"); MM.R(L, bx, by, 40, 4, "#5a4a3a"); MM.R(L, bx, by, Math.round(40 * k.p), 4, "#f2c14e"); MM.R(L, bx, by, Math.round(40 * k.p), 1, "#fff0a8");
        }
      }
      MM.houseLight(L, S.t);
    } else {
      MM.drawPond(L, S.t);
      if (S.fish && S.fish.state === "leap") drawFishNow(null);
      MM.drawPier(L, S.t);
      // bucket next to Daifuku
      MM.R(L, 68, 141, 12, 10, "#3a2620"); MM.R(L, 69, 142, 10, 8, "#8aa0b8"); MM.R(L, 69, 142, 10, 2, "#b8c8da");
      anchors = drawCast(vis);
      const piyo = cast.piyo, A = anchors.get(piyo);
      if (A && S.rope) {
        const a = piyo.pose.rodA ?? -0.9, bend = piyo.pose.rodBend ?? 0;
        S.rodTip = MM.drawRod(L, A.hand, piyo.facing, a, bend, piyo.s);
        MM.drawRope(L, S.rope);
        if (S.bob && S.bob.state !== "fish") MM.drawBobber(L, S.bob.x, S.bob.y, S.bob.sink || 0);
        if (S.fish && S.fish.state === "held") drawFishNow(A);
      }
      if (S.prompt && S.prompt.kind === "strike") {
        const pulse = 0.5 + 0.5 * Math.sin(S.t * 8);
        L.strokeStyle = `rgba(255,246,190,${0.5 + 0.4 * pulse})`; L.setLineDash([2, 2]);
        L.beginPath(); L.arc(Math.round(S.bob.x) + 0.5, Math.round(S.bob.y) - 1.5, 10 + pulse * 3, 0, Math.PI * 2); L.stroke(); L.setLineDash([]);
      }
    }
    for (const m of vis) if (anchors.get(m)) drawEmote(L, m, anchors.get(m));
    for (const p of S.particles) drawParticle2(L, p);
    return anchors;
  }
  function drawFishNow(A) {
    const f = S.fish, piyo = cast.piyo;
    let x, y, rot, flip = -1;
    if (f.state === "leap") {
      const u = Math.min(1, (S.t - f.t0) / 0.85), to = [piyo.x + 14, piyo.y - 34];
      x = f.from[0] + (to[0] - f.from[0]) * u; y = f.from[1] + (to[1] - f.from[1]) * u - Math.sin(u * Math.PI) * 46;
      const vx = to[0] - f.from[0], vy = (to[1] - f.from[1]) - Math.cos(u * Math.PI) * 46 * Math.PI;
      rot = Math.atan2(vy, -vx) * 0.8; flip = -1;
    } else { x = A.hand[0] + 2; y = A.hand[1] + 12; rot = -1.3; flip = 1; }
    MM.drawFish(L, x, y, piyo.s * 0.95, rot, flip, Math.sin(S.t * 22));
    S.fishMouth = [x + (f.state === "leap" ? -6 : 1), y - (f.state === "leap" ? 0 : 8)];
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
      const w = rubyWidth(D, S.endCard.title, 48);
      drawRuby(D, S.endCard.title, SW / 2 - w / 2, SH / 2, 48, "#fff3c4");
      D.font = `17px ${VI}`; D.fillStyle = "#b9c6e6";
      D.fillText(S.endCard.sub, SW / 2 - D.measureText(S.endCard.sub).width / 2, SH / 2 + 44);
      D.restore();
    }
    drawCaption();
  }
//@@RUN@@
