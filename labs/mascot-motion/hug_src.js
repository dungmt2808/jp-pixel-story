/*
 * ぎゅっ — a hug taken from a video: hug_duet in motions.json (two tracks, A = タヌ, B = ピヨ) was
 * written from a Veo clip (separation by colour tracking, poses read every 0.25 s). The scene only
 * places the two on the stage and adds what a copied motion cannot know: the near hand ON the partner
 * (MM.applyReach) and the near arm drawn OVER the partner (split rendering).
 * hug.js is built from this file + shared parts of demo.js (`python3 build_theater.py hug`).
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
    t: 0, cam: 0, particles: [], tasks: [], caption: null, prompt: null, labels: [], counter: null, title: null, endCard: null,
    cursor: { x: 160, y: 120, visible: false, down: false, ripple: -9 }, fadeStart: -9, drag: null, done: false, events: [], voice: {}, started: RECORD,
    motionsOK: false, t0: null,
  };
//@@SOUND@@
  fetch("motions.json").then((r) => r.json()).then((js) => { MM.loadMotions(js); S.motionsOK = true; });
  const SCALE = 2.1, FEET = MM.FEET + 2;
  const mk = (key, seed) => Object.assign(MM.makeMascot(key, 0, FEET, { s: SCALE, seed }), { z: 0, emote: null, baseX: 0, dir: 1 });
  const tanu = mk("tanu", 0.2), piyo = mk("piyo", 1.1);
  tanu.baseX = 112; tanu.dir = 1; tanu.facing = 1;
  piyo.baseX = 112 + 37.4 * SCALE; piyo.dir = -1; piyo.facing = -1; piyo.y = FEET + 1;
  const cast = { tanu, piyo };
  const WHO = { tanu: "タヌ", piyo: "ピヨ" };
  const NAMECOL = { tanu: "#e7a865", piyo: "#ffd84a" };
  const act = (m, a) => MM.setAction(m, a, S.t);
  function* wait(s) { const end = S.t + s; while (S.t < end - 1e-6) yield; }
  function* until(fn) { while (!fn()) yield; }
  function spawn(gen) { S.tasks.push(gen); }
  function label(target, ruby, vi, dur = 2.6, dy = -14) { S.labels.push({ target, ruby, vi, start: S.t, dur, dy }); sfx("blip"); }
  const parseMouth = (s) => (s || "").split(/\s+/).filter(Boolean).map((tok) => { const [a, b] = tok.split(":"); return [Number(a), b]; });
  function say(m, ruby, vi, voice) {
    S.caption = { who: WHO[voice], color: NAMECOL[voice], ruby, vi, start: S.t };
    const clip = S.voice[`${voice}|${ruby}`];
    if (clip) { S.events.push({ t: S.t, kind: "voice", file: clip.file }); playLive(clip.file, 1); }
    const dur = clip ? clip.dur : 1.0;
    m.lip = { vv: parseMouth(clip && clip.mouth), audioDur: dur, marks: [], duration: dur }; m.lipStart = S.t;
  }
  function hearts(x, y) { sfx("ding"); for (let i = 0; i < 4; i++) S.particles.push({ k: "heart", x: x + (i - 1.5) * 8, y, vx: (i - 1.5) * 5, vy: -20 - i * 4, age: -i * 0.15, life: 1.4, world: true }); }
  function pointerDown() {} function pointerMove() {} function pointerUp() {}
//@@BOT@@
  function* main() {
    yield* until(() => S.motionsOK);
    bgm("day");
    S.t0 = S.t;
    act(tanu, "hug_duet.A"); act(piyo, "hug_duet.B");
    yield* wait(0.8); say(tanu, "ピヨ〜！", "Piyo ơi~!", "tanu");
    yield* wait(0.8); say(piyo, "タヌくん！", "Tanu!", "piyo");
    yield* wait(1.9); label(tanu, "{抱|だ}きしめる", "ôm (chặt)", 2.8, -10);
    yield* wait(0.9); say(piyo, "あったかい…", "Ấm quá…", "piyo");
    yield* wait(3.0); label(tanu, "{手|て}を {振|ふ}る", "vẫy tay", 2.4);
    say(tanu, "またね！", "Hẹn gặp lại nhé!", "tanu");
    yield* wait(0.8); say(piyo, "またね〜！", "Hẹn gặp lại~!", "piyo");
    yield* wait(1.4);
    S.done = true;
  }
  const DT = 1 / 60;
  function step() {
    S.t += DT;
    for (let i = 0; i < S.tasks.length; i++) { const r = S.tasks[i].next(); if (r.done) { S.tasks.splice(i, 1); i--; } }
    for (const m of [tanu, piyo]) {
      const ta = S.t - m.actionStart;
      for (const ev of MM.motionEvents(m.action, ta - DT, ta)) if (ev === "hug") hearts((tanu.x + piyo.x) / 2, FEET - 70);
      MM.updatePose(m, S.t);
      const nx = m.baseX + m.dir * (m.pose.x || 0) * m.s;
      m.dist += Math.abs(nx - m.x) / m.s; m.x = nx;
    }
    // the hand rests on the partner's back, whatever small offset the copied motion has
    MM.applyReach(tanu, [piyo.x - 0.5 * piyo.s, piyo.y - 6 * piyo.s], "R", 1.8);       // in front of Piyo
    MM.applyReach(tanu, [piyo.x + 13.2 * piyo.s, piyo.y - 8.5 * piyo.s], "L", 9);    // left arm round Piyo's back: the paw peeks out at belly height
    // Piyo's far wing round Tanu's back: it shows at Tanu's left side (drawn behind Tanu)
    const w = Math.max(0, Math.min(1, piyo.pose.reachL || 0));
    if (w > 0.02) {
      const def = [-9.4 - (piyo.pose.armL || 0) * 0.8, -7.6 - (piyo.pose.armL || 0) * 2.4];
      const tx = ((tanu.x - 10.5 * tanu.s) - piyo.x) / piyo.s * piyo.facing, ty = ((tanu.y - 10 * tanu.s) - piyo.y) / piyo.s;
      piyo.pose.wingLX = def[0] + (tx - def[0]) * w; piyo.pose.wingLY = def[1] + (ty - def[1]) * w;
    } else { delete piyo.pose.wingLX; delete piyo.pose.wingLY; }
    for (const p of S.particles) { p.age += DT; if (p.age < 0) continue; if (p.k === "heart") p.vx = Math.sin(p.age * 5) * 8; p.x += p.vx * DT; p.y += p.vy * DT; }
    S.particles = S.particles.filter((p) => p.age < p.life);
  }
//@@PIXELDRAW@@
  function drawStage() {
    MM.drawWorld(L, 40, S.t, 0, { shake: 0, fruitsOn: [] });
    const anchors = new Map();
    const draw = (m, extra = {}) => { const A = MM.drawMascot(L, { ...m, ...extra }); if (!extra.only) anchors.set(m, A); };
    for (const m of [tanu, piyo]) MM.groundShadow(L, m.x, m.y, m.def.height * m.s, 0);
    // a hug: Piyo's near wing goes round Tanu's back (behind Tanu), Tanu's near arm over Piyo's front
    if ((tanu.pose.reachR || 0) > 0.3) { draw(piyo, { only: "armN" }); draw(tanu, { skip: "armN" }); draw(piyo, { skip: "armN" }); draw(tanu, { only: "armN" }); }
    else { draw(tanu); draw(piyo); }
    MM.drawForeground(L, 40, S.t, 0);
    for (const p of S.particles) drawParticle(L, p);
    return anchors;
  }
//@@UI@@
  function render() {
    const anchors = drawStage();
    D.imageSmoothingEnabled = false;
    D.drawImage(lo, 0, 0, LW, LH, 0, 0, SW, SH);
    drawUI(anchors);
    D.font = `16px ${VI}`; D.fillStyle = "rgba(255,255,255,0.85)";
    D.fillText(`hug_duet · t = ${S.t0 == null ? "0.0" : Math.max(0, S.t - S.t0).toFixed(1)} s`, 14, 24);
    drawCaption();
  }
//@@RUN@@
