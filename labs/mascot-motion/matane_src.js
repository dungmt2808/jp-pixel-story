/*
 * またね — a sad story for the fixed cast (and a test of their sad faces): Piyo has to move far away.
 * N4: 引っ越す, さびしい, 泣く, 〜ないで, 手紙, わたす, 忘れない, また 会おうね, 同じ.
 * Faces come from the expression set (tears, worry brows, teary eyes, the wail mouth) through
 * motions written as data (motions.json: sad_stand / sad_sit, worried, shock, hold_tears, sob,
 * tearful_smile, wave_bye, write_letter, rub_eyes, read_letter, hug_bye = hug_duet with farewell faces).
 * Interactions: hold to write the letter (a tear falls on it), drag the letter to Piyo, tap to wave.
 * matane.js is built from this file + shared parts of demo.js (`python3 build_theater.py matane`).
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
  const WORLD = { shake: 0, fruitsOn: MM.FRUITS.map((_, i) => i % 3 !== 1), fullMoon: false };
  const S = {
    t: 0, cam: 0, tod: 1, shot: "wide", particles: [], tasks: [], caption: null, prompt: null, labels: [], counter: null,
    title: null, endCard: null, cursor: { x: 160, y: 120, visible: false, down: false, ripple: -9 }, fadeStart: -9, drag: null, done: false,
    events: [], voice: {}, started: RECORD, motionsOK: false, anchors: new Map(),
    overcast: 0, moonClear: 1, clouds: MM.TSUKI_CLOUDS.map(() => ({ off: 0, a: 0, gone: true })), rain: false, placed: 0, sanbo: false,
    letter: { p: 0, blot: null, folded: false, where: "none" }, holding: false, writeLock: false, waves: 0, duet: false, bundle: false,
  };
//@@SOUND@@
  Object.assign(SFXVOL, { plop: 0.45, swish: 0.3, ding: 0.3 });
  MM.loadData().then(() => { S.motionsOK = true; });
  const mk = (key, o = {}) => Object.assign(MM.makeMascot(key, 0, 0, o), { z: 0, vz: 0, goal: null, emote: null, hidden: true, rest: "idle" });
  const cast = { tanu: mk("tanu", { seed: 0.2 }), piyo: mk("piyo", { seed: 1.1 }), daifuku: mk("daifuku", { seed: 2.3 }) };
  const WHO = { tanu: "タヌ", tanu_sad: "タヌ", piyo: "ピヨ", piyo_sad: "ピヨ", daifuku: "ダイフク", daifuku_cry: "ダイフク", narr: "ナレーター" };
  const NAMECOL = { tanu: "#e7a865", tanu_sad: "#e7a865", piyo: "#ffd84a", piyo_sad: "#ffd84a", daifuku: "#ff8fa0", daifuku_cry: "#ff8fa0", narr: "#c9b37e" };

  // ---------------------------------------------------------------------------------- helpers
  const act = (m, a) => MM.setAction(m, a, S.t);
  const replay = (m, a) => { if (m.action === a) m.actionStart = S.t; else act(m, a); };
  function* wait(s) { const end = S.t + s; while (S.t < end - 1e-6) yield; }
  function* until(fn) { while (!fn()) yield; }
  function spawn(gen) { S.tasks.push(gen); }
  function emote(m, kind, dur = 1.4) { m.emote = { kind, start: S.t, dur }; }
  function label(target, ruby, vi, dur = 2.6, dy = -14) { S.labels.push({ target, ruby, vi, start: S.t, dur, dy }); sfx("blip"); }
  function fixedLabel(x, y, ruby, vi, dur = 2.6, below = false) { S.labels.push({ fixed: [x, y], ruby, vi, start: S.t, dur, dy: 0, below }); sfx("blip"); }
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
    return Math.max(1.2, dur + 0.4);
  }
  function* sayW(m, ruby, vi, voice, extra = 0) { yield* wait(say(m, ruby, vi, voice) + extra); }
  function setShot(shot, setup) {
    PV.drawImage(screen, 0, 0, SW, SH, 0, 0, SW, SH);
    S.fadeStart = S.t; S.shot = shot; S.labels = []; S.particles = []; S.duet = false; S.cam = 0; S.caption = null;
    for (const m of Object.values(cast)) { m.hidden = true; m.emote = null; m.lip = null; m.goal = null; m.z = 0; m.vz = 0; m.turnOverride = null; }
    if (setup) setup(); // world shots (wide, mid) set S.cam here
    sfx("swish");
  }
  function show(m, x, y, s, facing, action = "idle") { Object.assign(m, { x, y, s, facing, hidden: false, rest: /sit/.test(action) ? "sit" : "idle" }); act(m, action); }
  function walk(m, x, speed, action = "walk", then = "idle") { m.goal = { x, speed, action, then }; act(m, action); }
  function sparkle(x, y, n = 6) { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; S.particles.push({ k: "spark", x, y, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24 - 8, age: 0, life: 0.6, world: true }); } }
  const anchorOf = (m) => S.anchors.get(m);
  const LETTER = [142, 190]; // on the engawa floor, in front of Tanu

  // ---------------------------------------------------------------------------------- input (user or bot)
  function pointerDown(x, y) {
    S.cursor.ripple = S.t; sfx("tap");
    const pr = S.prompt;
    if (!pr) return;
    if (pr.kind === "hold") S.holding = true;
    if (pr.kind === "give" && S.letter.where === "tanu") {
      const A = anchorOf(cast.tanu);
      if (A && Math.hypot(x - (A.hand[0]), y - A.hand[1]) < 18) { S.drag = { x, y }; S.letter.where = "drag"; sfx("pop"); }
    }
    if (pr.kind === "wave") { S.waves++; for (const m of [cast.tanu, cast.daifuku]) replay(m, "wave_bye"); sparkle(cast.tanu.x - S.cam + 6, cast.tanu.y - 30, 5); }
  }
  function pointerMove(x, y) { if (S.drag) { S.drag.x = x; S.drag.y = y; } }
  function pointerUp() {
    S.holding = false;
    if (!S.drag) return;
    const d = S.drag, p = cast.piyo;
    S.drag = null;
    if (Math.abs(d.x - (p.x - S.cam)) < 26 && d.y > p.y - p.def.height * p.s - 6 && d.y < p.y + 4) { S.letter.where = "piyo"; sfx("chime"); } // screen coords, like the pointer
    else S.letter.where = "tanu";
  }
//@@BOT@@
  // ---------------------------------------------------------------------------------- the script
  function* main() {
    const { tanu, piyo, daifuku } = cast;
    yield* until(() => S.motionsOK);

    // A. sunset in the village: Piyo sits alone under the kaki tree
    setShot("wide", () => {
      S.cam = 470; S.tod = 1.0;
      show(piyo, MM.KAKI_X - 6, FEET + 1, 1, -1, "sad_sit");
      show(tanu, S.cam - 20, FEET, 1, 1, "walk"); show(daifuku, S.cam - 48, FEET + 3, 1, 1, "walk");
      walk(tanu, MM.KAKI_X - 52, 26); walk(daifuku, MM.KAKI_X - 78, 25);
    });
    bgm("sad");
    S.title = { ja: "またね", sub: "Hẹn gặp lại — một câu chuyện buồn: さびしい・泣く・忘れない", start: S.t };
    yield* wait(3.2);
    S.title = null;
    label(piyo, "{元気|げんき}が ない", "ỉu xìu, không vui", 2.8);
    yield* sayW(null, "{夕方|ゆうがた}。ピヨは {元気|げんき}が ありません。", "Chiều tà. Piyo trông ỉu xìu.", "narr");
    yield* until(() => !tanu.goal && !daifuku.goal);
    act(tanu, "worried"); act(daifuku, "worried");
    yield* sayW(tanu, "ピヨ、どうしたの？", "Piyo, cậu sao thế?", "tanu", 0.2);

    // B. close-up at sunset: the news
    setShot("close", () => {
      S.tod = 1.0;
      show(tanu, 92, 198, 3, 1, "worried"); show(piyo, 236, 198, 3, -1, "sad_stand");
      tanu.turnOverride = 0.55; piyo.turnOverride = 0.55;
    });
    yield* wait(0.8);
    yield* sayW(piyo, "あのね…", "Tớ… nói này…", "piyo_sad", 0.3);
    act(piyo, "hold_tears");
    label(piyo, "{引|ひ}っ{越|こ}す", "chuyển nhà (đi xa)", 3.0, -6);
    yield* sayW(piyo, "ピヨ、あした {遠|とお}くの {町|まち}へ {引|ひ}っ{越|こ}すの。", "Ngày mai Piyo phải chuyển đến một thị trấn xa lắm.", "piyo_sad", 0.2);
    act(tanu, "shock");
    yield* wait(0.5);
    yield* sayW(tanu, "え…？ あした？", "Hả…? Ngày mai sao?", "tanu", 0.3);
    show(daifuku, 164, 201, 2.4, 1, "hold_tears"); daifuku.z = 0.01; daifuku.vz = 150; sfx("boing");
    yield* wait(0.7);
    label(daifuku, "{行|い}かないで", "đừng đi mà", 2.8, -6);
    yield* sayW(daifuku, "いやだ… {行|い}かないで…！", "Không chịu đâu… cậu đừng đi mà…!", "daifuku_cry");
    act(daifuku, "sob");
    act(piyo, "sob");
    label(piyo, "さびしい", "buồn, cô đơn", 2.6, -6);
    yield* sayW(piyo, "ピヨも… さびしいよ…", "Piyo cũng… buồn lắm…", "piyo_sad", 0.4);
    act(tanu, "hold_tears");
    yield* wait(1.6);
    act(tanu, "tearful_smile");
    label(tanu, "{泣|な}く", "khóc", 2.4, -6);
    yield* sayW(tanu, "{泣|な}かないで。ずっと ともだちだよ。", "Đừng khóc nữa. Mình mãi là bạn mà.", "tanu_sad", 0.6);

    // C. that night it rains: Tanu writes a letter (hold), and a tear falls on it
    setShot("engawa", () => {
      S.overcast = 1; S.rain = true; S.sanbo = false; S.letter = { p: 0, blot: null, folded: false, where: "floor" };
      show(tanu, 112, 187, 1.9, 1, "sad_sit");
    });
    bgm("rain");
    yield* sayW(null, "その {夜|よる}、{雨|あめ}が {降|ふ}りました。", "Đêm hôm đó, trời đổ mưa.", "narr", 0.3);
    fixedLabel(LETTER[0], LETTER[1] - 12, "{手紙|てがみ}", "lá thư", 2.6);
    yield* sayW(tanu, "ピヨに {手紙|てがみ}を {書|か}こう。", "Mình sẽ viết cho Piyo một lá thư.", "tanu_sad");
    setPrompt({ kind: "hold", ja: "{長押|ながお}しで {手紙|てがみ}を {書|か}こう", vi: "Nhấn giữ để viết thư (thả ra là dừng)" });
    if (!INTERACTIVE) spawn((function* () {
      yield* botMove(LETTER[0] + 4, LETTER[1] - 8); S.cursor.down = true; pointerDown(LETTER[0], LETTER[1] - 6);
      yield* until(() => S.letter.p >= 1); S.cursor.down = false; pointerUp(); S.cursor.visible = false;
    })());
    let teared = false;
    while (S.letter.p < 1) {
      if (!S.writeLock) { const want = S.holding ? "write_letter" : "sad_sit"; if (tanu.action !== want) act(tanu, want); }
      if (!teared && S.letter.p >= 0.5) {
        teared = true; S.writeLock = true;
        act(tanu, "hold_tears_sit");
        yield* wait(0.9);
        const A = anchorOf(tanu), [ex, ey] = A ? A.eyeR : [tanu.x + 8, tanu.y - 50];
        const y0 = ey + 5, fall = Math.sqrt((2 * Math.max(6, LETTER[1] - 7 - y0)) / 240); // it lands on the paper
        S.particles.push({ k: "teardrop", x: ex + 2, y: y0, vx: (LETTER[0] - 5 - (ex + 2)) / fall, vy: 0, age: 0, life: 3, world: true, ground: LETTER[1] - 7 });
        yield* until(() => S.letter.blot);
        fixedLabel(LETTER[0] - 4, LETTER[1] - 10, "なみだ", "nước mắt", 2.4);
        act(tanu, "rub_eyes");
        yield* sayW(tanu, "…ぐすっ", "…hức", "tanu_sad", 0.6);
        S.writeLock = false;
      }
      yield;
    }
    S.prompt = null;
    act(tanu, "sad_sit");
    yield* wait(0.4);
    S.letter.folded = true; sfx("swish"); sparkle(LETTER[0], LETTER[1] - 6, 8);
    act(tanu, "tearful_smile_sit");
    yield* sayW(tanu, "できた。", "Xong rồi.", "tanu_sad", 0.6);

    // D. the next morning: give the letter (drag), a farewell hug
    setShot("mid", () => {
      // the cast stands in frame px (like hug.html); only the village behind scrolls (bgCam)
      S.rain = false; S.bgCam = 40; S.tod = 0.04; S.bundle = true; S.letter = { p: 1, blot: [12, 6], folded: true, where: "tanu" };
      const s = 2.1;
      show(daifuku, 46, FEET - 3, 1.6, 1, "sad_stand");
      show(tanu, 112, FEET + 2, s, 1, "sad_stand"); show(piyo, 112 + 37.4 * s, FEET + 3, s, -1, "sad_stand");
      tanu.baseX = 112; tanu.dir = 1; piyo.baseX = 112 + 37.4 * s; piyo.dir = -1;
    });
    bgm("sad");
    yield* sayW(null, "{次|つぎ}の {朝|あさ}。", "Sáng hôm sau.", "narr", 0.2);
    label(tanu, "わたす", "trao, đưa", 2.6);
    setPrompt({ kind: "give", ja: "ピヨに {手紙|てがみ}を わたそう", vi: "Kéo lá thư của Tanu trao cho Piyo" });
    if (!INTERACTIVE) spawn((function* () {
      yield* wait(0.6);
      const A = anchorOf(tanu);
      yield* botDrag(A.hand[0], A.hand[1], piyo.x - S.cam - 4, piyo.y - 30);
      S.cursor.visible = false;
    })());
    yield* until(() => S.letter.where === "piyo");
    S.prompt = null;
    act(piyo, "read_letter"); act(tanu, "hold_tears");
    yield* wait(1.4);
    act(piyo, "tearful_smile");
    label(piyo, "{忘|わす}れない", "không quên", 2.6);
    yield* sayW(piyo, "ありがとう。ずっと {忘|わす}れないよ。", "Cảm ơn cậu. Tớ sẽ không bao giờ quên đâu.", "piyo_sad", 0.3);
    S.letter.where = "hidden"; sparkle(piyo.x + 8 * piyo.facing * -1, piyo.y - 24, 6); sfx("pop");
    act(daifuku, "hold_tears");
    yield* sayW(daifuku, "また {会|あ}えるよね？", "Mình sẽ gặp lại nhau, đúng không?", "daifuku_cry", 0.1);
    yield* sayW(piyo, "うん。ぜったい！", "Ừ. Nhất định!", "piyo", 0.2);
    // the hug (hug_duet's motion, farewell faces)
    S.duet = true;
    act(tanu, "hug_bye.A"); act(piyo, "hug_bye.B");
    yield* wait(3.7);
    say(tanu, "ピヨ…", "Piyo…", "tanu_sad");
    yield* wait(1.3);
    say(piyo, "タヌくん…", "Tanu…", "piyo_sad");
    yield* wait(3.8);
    S.duet = false;
    act(tanu, "wave_bye"); act(daifuku, "wave_bye");
    piyo.facing = 1; walk(piyo, 380, 40, "walk", "idle");
    yield* wait(1.6);

    // E. the path: Piyo walks away, turns and waves (tap to wave back)
    setShot("wide", () => {
      S.cam = 380; S.tod = 0.04;
      show(tanu, S.cam + 92, FEET, 1, 1, "hold_tears"); show(daifuku, S.cam + 68, FEET + 3, 1, 1, "hold_tears");
      show(piyo, S.cam + 150, FEET + 1, 1, 1, "walk"); walk(piyo, S.cam + 262, 30, "walk", "idle");
    });
    yield* until(() => !piyo.goal);
    piyo.facing = -1; act(piyo, "wave_bye");
    yield* sayW(piyo, "またね〜！", "Hẹn gặp lại nhé~!", "piyo", 0.1);
    setPrompt({ kind: "wave", ja: "タップして {手|て}を ふろう", vi: "Chạm để vẫy tay tạm biệt Piyo (3 lần)" });
    if (!INTERACTIVE) spawn((function* () {
      for (let i = 0; i < 3; i++) { yield* wait(i ? 0.9 : 0.5); yield* botTap(tanu.x - S.cam + 2, tanu.y - 22); }
      S.cursor.visible = false;
    })());
    yield* until(() => S.waves >= 3);
    S.prompt = null;
    label(tanu, "{元気|げんき}でね", "giữ gìn sức khỏe nhé", 2.6);
    yield* sayW(tanu, "{元気|げんき}でね〜！", "Giữ gìn sức khỏe nhé~!", "tanu_sad", 0.2);
    piyo.facing = 1; walk(piyo, S.cam + 360, 30, "walk", "idle");
    yield* wait(2.6);
    act(tanu, "hold_tears"); act(daifuku, "hold_tears");
    yield* wait(1.4);

    // F. close-up: when Piyo is gone
    setShot("close", () => {
      S.tod = 0.04;
      show(tanu, 110, 198, 3, 1, "hold_tears"); tanu.turnOverride = 0.55;
    });
    yield* wait(1.0);
    act(tanu, "sob");
    yield* sayW(tanu, "ピヨ…", "Piyo…", "tanu_sad", 0.4);
    show(daifuku, 238, 198, 2.6, -1, "sob"); daifuku.z = 0.01; daifuku.vz = 140; sfx("boing");
    yield* wait(0.5);
    yield* sayW(daifuku, "うわーん…！", "Huhuhu…!", "daifuku_cry", 0.8);
    act(tanu, "hold_tears");
    yield* wait(1.0);
    act(tanu, "tearful_smile"); act(daifuku, "tearful_smile");
    yield* sayW(tanu, "…また {会|あ}えるよね。", "…Rồi mình sẽ gặp lại cậu ấy thôi.", "tanu_sad", 0.6);

    // G. night on the engawa, and far away: the same moon
    setShot("engawa", () => {
      S.overcast = 0; S.rain = false; S.moonClear = 1; S.sanbo = true; S.placed = 3; S.letter = { p: 0, blot: null, folded: false, where: "none" };
      show(tanu, 98, 186, 1.7, 1, "sad_sit"); show(daifuku, 214, 187, 1.7, 1, "sad_sit");
    });
    bgm("night");
    yield* sayW(null, "ピヨの いない {夜|よる}。", "Một đêm không có Piyo.", "narr", 0.4);
    act(tanu, "moon_gaze"); act(daifuku, "moon_gaze");
    yield* wait(0.8);
    label(tanu, "{同|おな}じ", "cùng (một)", 2.6);
    yield* sayW(tanu, "ピヨも {同|おな}じ {月|つき}を {見|み}てるかな。", "Không biết Piyo có đang ngắm cùng một vầng trăng không nhỉ.", "tanu_sad", 0.5);
    setShot("far", () => {
      S.farCam = 560;
      show(piyo, 196, 178, 1.7, 1, "read_letter"); S.letter = { p: 1, blot: [12, 6], folded: true, where: "piyo" };
    });
    bgm("winter");
    yield* wait(1.6);
    act(piyo, "tearful_gaze"); S.letter.where = "none";
    label(piyo, "また {会|あ}おうね", "hẹn gặp lại nhé", 3.0);
    yield* sayW(piyo, "タヌくん、ダイフク… また {会|あ}おうね。", "Tanu, Daifuku… hẹn gặp lại nhé.", "piyo_sad", 1.4);
    S.endCard = { start: S.t, title: "またね", sub: "さびしい・泣く・忘れない・また 会おうね — buồn, khóc, không quên, hẹn gặp lại" };
    bgm("stop");
    yield* wait(3.4);
    S.done = true;
  }

  // ---------------------------------------------------------------------------------- simulation
  const DT = 1 / 60;
  function step() {
    S.t += DT;
    for (let i = 0; i < S.tasks.length; i++) { const r = S.tasks[i].next(); if (r.done) { S.tasks.splice(i, 1); i--; } }
    if (S.prompt && S.prompt.kind === "hold" && S.holding && !S.writeLock) S.letter.p = Math.min(1, S.letter.p + DT * 0.2);
    const { tanu, piyo } = cast;
    for (const m of Object.values(cast)) {
      if (m.hidden) continue;
      if (m.goal) {
        const dx = m.goal.x - m.x, stepx = Math.sign(dx) * Math.min(Math.abs(dx), m.goal.speed * DT);
        m.x += stepx; m.dist += Math.abs(stepx);
        if (Math.abs(dx) > 0.5) m.facing = dx > 0 ? 1 : -1;
        if (Math.abs(m.goal.x - m.x) < 0.5) { const then = m.goal.then; m.goal = null; act(m, then); }
      }
      if (m.z > 0 || m.vz) { m.vz -= 420 * DT; m.z += m.vz * DT; if (m.z <= 0) { m.z = 0; m.vz = 0; m.landed = S.t; sfx("pop"); } }
      const ta = S.t - m.actionStart;
      for (const ev of MM.motionEvents(m.action, ta - DT, ta)) if (ev === "stroke") sfx("step");
      MM.updatePose(m, S.t);
      if (S.duet && (m === tanu || m === piyo)) MM.duetPlace(m);
      const sp = S.talker;
      if (sp && sp !== m && !sp.hidden && S.t < S.talkUntil + 0.4 && /sad|worried|hold_tears|idle/.test(m.action)) m.pose.lookX = Math.sign(sp.x - m.x) * m.facing * 0.7;
    }
    if (S.duet) MM.duetContact("hug_bye", tanu, piyo);
    // rain on the garden, drips off the eaves
    if (S.shot === "engawa" && S.rain) {
      for (let i = 0; i < 5; i++) S.particles.push({ k: "rain", x: 72 + Math.random() * 280, y: -4 - Math.random() * 20, vx: -26, vy: 300, age: 0, life: 1, world: true });
      if (Math.random() < 0.18) S.particles.push({ k: "rain", x: 70 + Math.floor(Math.random() * 9) * 28, y: 9, vx: 0, vy: 160, age: 0, life: 1.2, world: true, drip: true });
    }
    const f = Math.floor(S.t * 60);
    if ((S.shot === "wide" || S.shot === "close") && S.tod > 0.5 && f % 40 === 0) S.particles.push({ k: "leaf", x: (S.shot === "wide" ? S.cam : 0) + 20 + MM.hash(f) * 300, y: -4, vx: 0, vy: 14, age: 0, life: 14, world: S.shot === "wide" });
    for (const p of S.particles) {
      p.age += DT;
      if (p.age < 0) continue;
      if (p.k === "rain") { p.vy += p.drip ? 300 * DT : 0; if (p.y > E.floor - 2) { p.age = p.life; if (Math.random() < 0.3) S.particles.push({ k: "splash", x: p.x, y: E.floor - 3, vx: 0, vy: 0, age: 0, life: 0.18, world: true }); } }
      else if (p.k === "teardrop") { p.vy += 240 * DT; if (p.y >= p.ground) { p.age = p.life; S.letter.blot = [Math.max(3, Math.min(25, Math.round(p.x - (LETTER[0] - 14)))), 6]; sfx("plop"); } }
      else if (p.k === "leaf") { p.vx = Math.sin(S.t * 1.7 + p.x) * 12; p.vy = 12; }
      else if (p.k === "spark") { p.vx *= 0.88; p.vy *= 0.88; }
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    S.particles = S.particles.filter((p) => p.age < p.life);
  }

  // ---------------------------------------------------------------------------------- drawing
//@@PIXELDRAW@@
  function drawParticle2(c, p) {
    if (p.age < 0) return;
    const x = Math.round(p.world ? p.x - S.cam : p.x), y = Math.round(p.y);
    if (p.k === "rain") { c.fillStyle = p.drip ? "rgba(200,214,240,0.75)" : "rgba(170,186,220,0.45)"; c.fillRect(x, y, 1, p.drip ? 2 : 4); return; }
    if (p.k === "splash") { c.fillStyle = "rgba(200,214,240,0.6)"; c.fillRect(x - 1, y, 1, 1); c.fillRect(x + 1, y, 1, 1); return; }
    if (p.k === "teardrop") { MM.disc(c, x, y, 1.6, "#3c8fe0"); MM.disc(c, x, y, 1.1, "#7cc8ff"); return; }
    drawParticle(c, p);
  }
  /** multiply the cast layer by a light colour (alpha kept), then a soft warm rim from the lamp */
  function grade(rgb, warm) {
    MK.clearRect(0, 0, LW, LH);
    MK.drawImage(layer, 0, 0);
    Y.globalCompositeOperation = "multiply";
    Y.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
    Y.fillRect(0, 0, LW, LH);
    Y.globalCompositeOperation = "destination-in";
    Y.drawImage(mask, 0, 0);
    if (warm) { Y.globalCompositeOperation = "source-atop"; MM.softGlow(Y, 26, 168, 130, "255,196,120", warm); }
    Y.globalCompositeOperation = "source-over";
  }
  const todGrade = (tod) => { const k = Math.min(1, tod), n = Math.max(0, tod - 1); return [255 - 10 * k - 120 * n, 255 - 50 * k - 95 * n, 255 - 85 * k - 10 * n]; };
  function drawStage() {
    L.imageSmoothingEnabled = false;
    const anchors = new Map();
    const shot = S.shot, ox = shot === "wide" ? S.cam : 0, wcam = shot === "mid" ? S.bgCam : S.cam;
    if (shot === "wide" || shot === "mid") MM.drawWorld(L, wcam, S.t, S.tod, WORLD);
    else if (shot === "close") MM.drawCloseup(L, S.t, S.tod);
    else if (shot === "engawa") MM.drawEngawa(L, S.t, S);
    else if (shot === "far") MM.drawSnowfield(L, S.farCam, S.t, { night: 1, footprints: [], trapOpen: 0, trapShake: 0 });
    for (const p of S.particles) if (p.k === "rain" || p.k === "splash") drawParticle2(L, p); // in the garden, behind the cast
    if (shot === "engawa" && S.letter.where === "floor") { MM.drawLetter(L, LETTER[0], LETTER[1], S.letter); MM.softGlow(L, LETTER[0], LETTER[1] - 6, 22, "255,214,150", 0.18); }
    Y.clearRect(0, 0, LW, LH);
    const vis = Object.values(cast).filter((m) => !m.hidden);
    const real = (m, extra = {}) => ({ ...m, x: m.x - ox, pose: { ...m.pose, hop: (m.pose.hop || 0) + m.z / m.s }, ...extra });
    const drawOne = (m, extra = {}) => { const A = MM.drawMascot(Y, real(m, extra)); if (!extra.only) anchors.set(m, A); };
    const bundle = (m) => { if (S.bundle && m === cast.piyo) MM.drawBundle(Y, m.x - ox - m.facing * 10.5 * m.s, m.y - 11 * m.s, m.s / 1.5); };
    const items = vis.filter((m) => !(S.duet && (m === cast.tanu || m === cast.piyo))).map((m) => ({ y: m.y, m }));
    if (S.duet) items.push({ y: cast.tanu.y, duet: true });
    if (shot === "engawa") {
      items.push({ y: E.vase[1], draw: () => MM.drawSusukiVase(Y, E.vase[0], E.vase[1], S.t) });
      if (S.sanbo) items.push({ y: E.tray[1], draw: () => MM.drawSanbo(Y, E.tray[0], E.tray[1], S.placed) });
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) {
      if (it.draw) { it.draw(); continue; }
      if (it.duet) {
        for (const m of [cast.tanu, cast.piyo]) MM.groundShadow(Y, m.x - ox, m.y, m.def.height * m.s, 0);
        bundle(cast.piyo);
        MM.drawDuet(cast.tanu, cast.piyo, drawOne);
        continue;
      }
      const m = it.m;
      MM.groundShadow(Y, m.x - ox, m.y, m.def.height * m.s, m.z, shot === "engawa" ? "rgba(30,18,12,0.3)" : undefined);
      bundle(m);
      drawOne(m);
    }
    if (shot === "wide" || shot === "close") grade(todGrade(S.tod));
    else if (shot === "engawa") grade(S.rain ? [168, 176, 212] : [222, 226, 246], S.rain ? 0.38 : 0.3);
    else if (shot === "far") grade([212, 218, 246]);
    L.drawImage(layer, 0, 0);
    // the letter in a hand / being dragged
    const lw = S.letter.where;
    if (lw === "tanu" || lw === "piyo") { const A = anchors.get(lw === "tanu" ? cast.tanu : cast.piyo); if (A) MM.drawLetterHeld(L, A.hand[0] + (lw === "piyo" ? -6 * cast.piyo.facing : 2), A.hand[1] - 2); }
    if (S.drag) MM.drawLetterHeld(L, S.drag.x, S.drag.y);
    // the brush in Tanu's hand while writing
    if (shot === "engawa" && /write/.test(cast.tanu.action)) { const A = anchors.get(cast.tanu); if (A) { MM.R(L, A.hand[0] + 1, A.hand[1] - 5, 1, 7, "#6a4b34"); MM.R(L, A.hand[0] + 1, A.hand[1] + 2, 1, 2, "#1a1410"); } }
    for (const m of vis) if (anchors.get(m)) drawEmote(L, m, anchors.get(m));
    if (shot === "wide" || shot === "mid") MM.drawForeground(L, wcam, S.t, S.tod);
    if (shot === "far") MM.drawSnowFront(L, S.farCam, S.t, { night: 1 });
    // interaction hints, only while that prompt is up
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 6);
    if (S.prompt && S.prompt.kind === "hold") {
      const A = anchors.get(cast.tanu);
      if (A) { const bx = Math.round(A.top[0] - 20), by = Math.round(A.top[1] - 12); MM.R(L, bx - 1, by - 1, 42, 6, "#2a1e16"); MM.R(L, bx, by, 40, 4, "#5a4a3a"); MM.R(L, bx, by, Math.round(40 * S.letter.p), 4, "#f2c14e"); MM.R(L, bx, by, Math.round(40 * S.letter.p), 1, "#fff0a8"); }
      if (!S.holding) MM.softGlow(L, LETTER[0], LETTER[1] - 6, 18, "255,240,170", 0.15 + 0.12 * pulse);
    }
    if (S.prompt && S.prompt.kind === "give" && !S.drag) {
      const p = cast.piyo;
      L.strokeStyle = `rgba(255,246,190,${0.4 + 0.4 * pulse})`; L.setLineDash([2, 2]);
      L.beginPath(); L.arc(Math.round(p.x - ox) + 0.5, Math.round(p.y - 26) + 0.5, 24 + pulse * 2, 0, Math.PI * 2); L.stroke(); L.setLineDash([]);
    }
    if (S.prompt && S.prompt.kind === "wave") {
      const t = cast.tanu;
      L.strokeStyle = `rgba(255,246,190,${0.45 + 0.4 * pulse})`; L.setLineDash([2, 2]);
      L.beginPath(); L.arc(Math.round(t.x - ox) + 0.5, Math.round(t.y - 18) + 0.5, 16 + pulse * 2, 0, Math.PI * 2); L.stroke(); L.setLineDash([]);
    }
    for (const p of S.particles) if (p.k !== "rain" && p.k !== "splash") drawParticle2(L, p);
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
    if (f < 0.6) { D.save(); D.globalAlpha = 1 - f / 0.6; D.drawImage(prev, 0, 0); D.restore(); }
    drawUI(anchors);
    if (S.endCard) {
      const a = Math.min(1, (S.t - S.endCard.start) / 1.2);
      D.fillStyle = `rgba(10,12,24,${a * 0.85})`; D.fillRect(0, 0, SW, SH);
      D.save(); D.globalAlpha = a;
      const w = rubyWidth(D, S.endCard.title, 60);
      drawRuby(D, S.endCard.title, SW / 2 - w / 2, SH / 2, 60, "#fff3c4");
      D.font = `17px ${VI}`; D.fillStyle = "#b9c6e6";
      D.fillText(S.endCard.sub, SW / 2 - D.measureText(S.endCard.sub).width / 2, SH / 2 + 50);
      D.restore();
    }
    drawCaption();
  }
//@@RUN@@
