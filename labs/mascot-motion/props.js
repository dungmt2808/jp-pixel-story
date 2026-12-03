/*
 * Props with their own state, attached to a character's anchors (hand, lap): the straw hat being
 * woven (progress 0..1), the fishing rod (angle + bend from the motion keys), the line (a verlet rope
 * from the rod tip), the bobber, the fish, ripples and splashes. Reusable: the rope is the same for a
 * kite string or a washing line.
 */
(function () {
  "use strict";
  const MM = window.MM;
  const { R, disc } = MM;
  const OUT = MM.OUTLINE;

  function px(c, x, y, col, w = 1) { c.fillStyle = col; c.fillRect(Math.round(x - (w >> 1)), Math.round(y - (w >> 1)), w, w); }
  function line(c, x0, y0, x1, y1, col, w = 1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (let g = 0; g < 900; g++) {
      px(c, x0, y0, col, w);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  MM.pxLine = line;

  // ---------------------------------------------------------------------------------- the straw hat
  /** a kasa in the making, lying on a lap: rings of straw appear as `p` goes 0 -> 1 */
  MM.drawKasaWork = function drawKasaWork(c, x, y, s, p, t) {
    const R0 = 11.5 * s * (0.3 + 0.7 * Math.min(1, p));
    const ry = R0 * 0.42;
    disc(c, x, y + 1, R0 + 1, OUT, ry + 1);
    disc(c, x, y, R0, "#d9b56a", ry);
    disc(c, x + R0 * 0.15, y + ry * 0.25, R0 * 0.85, "#c9a058", ry * 0.75);
    const rings = 2 + Math.floor(p * 6);
    for (let k = 1; k <= rings; k++) {
      const rr = R0 * (k / (rings + 0.6));
      const pts = 28;
      for (let a = 0; a < pts; a++) {
        const th = (a / pts) * Math.PI * 2;
        if (a % 2) px(c, x + Math.cos(th) * rr, y + Math.sin(th) * rr * 0.42, k % 2 ? "#a87e3e" : "#e8c983");
      }
    }
    // the crown rises as the hat closes
    const crown = R0 * 0.32 * Math.min(1, p * 1.4);
    if (crown > 1) { for (let k = 0; k < crown; k++) R(c, x - (crown - k) * 0.9, y - k, (crown - k) * 1.8, 1, k % 2 ? "#e2c27a" : "#cfa860"); }
    // loose straws sticking out of the open edge
    const loose = Math.round(7 * (1 - p));
    for (let i = 0; i < loose; i++) {
      const th = -0.3 + i * 0.9 + Math.sin(t * 2 + i) * 0.05;
      const x0 = x + Math.cos(th) * R0, y0 = y + Math.sin(th) * ry;
      line(c, x0, y0, x0 + Math.cos(th) * 5 * s, y0 + Math.sin(th) * 2 * s - 2 * s, "#e8c983", s >= 2 ? 2 : 1);
    }
    return { rim: (th) => [x + Math.cos(th) * R0, y + Math.sin(th) * ry], R: R0 };
  };

  // ---------------------------------------------------------------------------------- rod + line
  /** bamboo rod from the hand: angle a (0 = forward, negative = up), bend pulls the tip down; returns the tip */
  MM.drawRod = function drawRod(c, hand, facing, a, bend, s) {
    const L = 34 * s;
    const dx = Math.cos(a) * facing, dy = Math.sin(a);
    const tip = [hand[0] + dx * L, hand[1] + dy * L + bend * L * 0.38];
    const mid = [hand[0] + dx * L * 0.55, hand[1] + dy * L * 0.55 + bend * L * 0.05];
    let prev = hand;
    for (let k = 1; k <= 14; k++) {
      const u = k / 14;
      const p = [(1 - u) * (1 - u) * hand[0] + 2 * u * (1 - u) * mid[0] + u * u * tip[0], (1 - u) * (1 - u) * hand[1] + 2 * u * (1 - u) * mid[1] + u * u * tip[1]];
      line(c, prev[0], prev[1], p[0], p[1], u < 0.5 ? "#7a5a2e" : "#9c7a42", u < 0.35 && s >= 1.5 ? 2 : 1);
      if (k % 4 === 0) px(c, p[0], p[1], "#4e3a1c");
      prev = p;
    }
    return tip;
  };
  /** verlet rope: point 0 follows the rod tip; the end is free or pinned (to the bobber) */
  MM.makeRope = function makeRope(n, len) {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push({ x: 0, y: i * (len / n), px: 0, py: i * (len / n) });
    return { pts, n, len, pinEnd: null };
  };
  MM.stepRope = function stepRope(rope, tip, dt, g = 320) {
    const P = rope.pts;
    for (let i = 1; i < P.length; i++) {
      const p = P[i];
      const vx = (p.x - p.px) * 0.985, vy = (p.y - p.py) * 0.985;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + g * dt * dt;
    }
    let rest = rope.len / rope.n;
    if (rope.pinEnd) rest = Math.max(rest, (Math.hypot(rope.pinEnd[0] - tip[0], rope.pinEnd[1] - tip[1]) * 1.04) / rope.n);
    for (let it = 0; it < 10; it++) {
      P[0].x = tip[0]; P[0].y = tip[1];
      if (rope.pinEnd) { P[P.length - 1].x = rope.pinEnd[0]; P[P.length - 1].y = rope.pinEnd[1]; }
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6, diff = (d - rest) / d;
        const wa = i === 0 ? 0 : 0.5, wb = i + 1 === P.length - 1 && rope.pinEnd ? 0 : 0.5;
        const sum = wa + wb || 1;
        a.x += dx * diff * (wa / sum); a.y += dy * diff * (wa / sum);
        b.x -= dx * diff * (wb / sum); b.y -= dy * diff * (wb / sum);
      }
    }
    P[0].x = tip[0]; P[0].y = tip[1];
  };
  MM.drawRope = function drawRope(c, rope, col = "#f6f6ee") {
    const P = rope.pts;
    for (let i = 0; i < P.length - 1; i++) line(c, P[i].x, P[i].y, P[i + 1].x, P[i + 1].y, col);
  };
  MM.drawBobber = function drawBobber(c, x, y, sink = 0) {
    const h = Math.max(0, 3 - sink * 3);
    disc(c, x, y - 1, 2.6, OUT, 2.6);
    R(c, x - 2, y - 3, 4, 2, "#ff4f5e");
    if (h > 1) R(c, x - 2, y - 1, 4, Math.round(h * 0.6), "#ffffff");
    R(c, x, y - 5, 1, 2, OUT);
  };

  // ---------------------------------------------------------------------------------- fish, ripples, splash
  /** a pixel fish (body ellipse + tail), rotated, rasterised pixel by pixel with a 1 px outline */
  MM.drawFish = function drawFish(c, x, y, s, rot, flip = 1, wiggle = 0) {
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const inBody = (u, v) => (u * u) / 42 + (v * v) / 7.8 <= 1;
    const tw = wiggle * 1.6;
    const inTail = (u, v) => u <= -4.6 && u >= -10 && Math.abs(v - tw * (-u - 4.6) / 5.4) <= (-u - 4.6) * 0.68;
    const kind = (X, Y) => { // frame px -> local fish units
      const dx = (X + 0.5 - x) / s * flip, dy = (Y + 0.5 - y) / s;
      const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
      if (inBody(u, v)) return v > 1.0 ? 3 : u > 3.3 && u < 4.4 && v > -1.2 && v < 0 ? 4 : 1;
      if (inTail(u, v)) return 2;
      return 0;
    };
    const r = Math.ceil(12 * s);
    const X0 = Math.round(x) - r, Y0 = Math.round(y) - r;
    const grid = [];
    for (let j = 0; j < 2 * r; j++) { grid.push([]); for (let i = 0; i < 2 * r; i++) grid[j].push(kind(X0 + i, Y0 + j)); }
    const col = { 1: "#9cc4e8", 2: "#6f9cc8", 3: "#e4f0fa", 4: OUT };
    for (let j = 0; j < 2 * r; j++) for (let i = 0; i < 2 * r; i++) {
      const k = grid[j][i];
      if (k) { c.fillStyle = col[k]; c.fillRect(X0 + i, Y0 + j, 1, 1); continue; }
      const nb = (grid[j - 1] && grid[j - 1][i]) || (grid[j + 1] && grid[j + 1][i]) || grid[j][i - 1] || grid[j][i + 1];
      if (nb) { c.fillStyle = OUT; c.fillRect(X0 + i, Y0 + j, 1, 1); }
    }
  };
  MM.drawRipple = function drawRipple(c, x, y, r, col) {
    c.fillStyle = col;
    const n = Math.max(10, Math.round(r * 3));
    for (let i = 0; i < n; i++) { const th = (i / n) * Math.PI * 2; c.fillRect(Math.round(x + Math.cos(th) * r), Math.round(y + Math.sin(th) * r * 0.32), 1, 1); }
  };

  // ---------------------------------------------------------------------------------- motion events, as pure functions of time
  // A keyframe's `emit` (motions.json) happens at a known time: actionStart + key.t. The episodes push particles
  // and step a simulation; the lessons and the Studio's Scene tab draw the same things from the time since the
  // event instead (no particle list, no step), so a frame depends only on (time, state) and an exported video
  // or a seek lands on the same picture.

  /** the hearts of a hug (hug.js `hearts`): four hearts rising from (x, y), `age` seconds after the `hug` event */
  MM.HEARTS_SEC = 1.4 + 3 * 0.15;
  MM.drawHeartsAt = function drawHeartsAt(c, x, y, age) {
    c.fillStyle = "#ff5f86";
    for (let i = 0; i < 4; i++) {
      const a = age - i * 0.15;
      if (a < 0 || a >= 1.4) continue;
      if (a / 1.4 > 0.85 && Math.floor(a * 20) % 2) continue; // blinks out
      // hug.js: vx = sin(age * 5) * 8 each step, vy = -20 - 4 i
      const hx = Math.round(x + (i - 1.5) * 8 + 1.6 * (1 - Math.cos(a * 5))), hy = Math.round(y + (-20 - i * 4) * a);
      for (const [u, v] of [[0, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [1, 3]]) c.fillRect(hx + u, hy + v, 1, 1);
    }
  };

  /** how far the bobber hangs under the rod tip before the cast (crafts.js rope length) */
  MM.CAST_HANG = 22;
  /**
   * Where the bobber of a cast is at time t: under the rod tip; from the motion's `release` event
   * (release = { at, from: the tip then }) it flies like crafts.js (vx 118 the way the caster faces, vy -86,
   * gravity 260) down to the water line `water`, then floats (ripples for a second after it lands).
   */
  MM.bobberAt = function bobberAt(tip, release, t, water, dir = 1) {
    if (!release || t < release.at) return { x: tip[0], y: tip[1] + MM.CAST_HANG, state: "hang" };
    const x0 = release.from[0], y0 = release.from[1] + MM.CAST_HANG, a = t - release.at;
    // y0 - 86 a + 130 a^2 = water: the later root is the landing
    const land = (86 + Math.sqrt(Math.max(0, 86 * 86 - 4 * 130 * (y0 - water)))) / 260;
    if (a < land) return { x: x0 + dir * 118 * a, y: y0 - 86 * a + 130 * a * a, state: "fly" };
    return { x: x0 + dir * 118 * land, y: water + Math.sin(t * 2.6) * 0.7, state: "float", landed: a - land };
  };
  /** the line from the rod tip to the bobber (a slack curve once it is out) and the bobber */
  MM.drawCastLine = function drawCastLine(c, tip, bob, col = "#f6f6ee") {
    const end = [bob.x, bob.y - 4];
    const sag = bob.state === "hang" ? 0 : bob.state === "fly" ? 4 : 9;
    const mid = [(tip[0] + end[0]) / 2, Math.max(tip[1], end[1]) + sag];
    let prev = tip;
    for (let k = 1; k <= 16; k++) {
      const u = k / 16;
      const p = [(1 - u) * (1 - u) * tip[0] + 2 * u * (1 - u) * mid[0] + u * u * end[0], (1 - u) * (1 - u) * tip[1] + 2 * u * (1 - u) * mid[1] + u * u * end[1]];
      line(c, prev[0], prev[1], p[0], p[1], col);
      prev = p;
    }
    if (bob.state === "float" && bob.landed < 1) MM.drawRipple(c, bob.x, bob.y + 1, 3 + bob.landed * 9, `rgba(255,255,255,${(0.8 * (1 - bob.landed)).toFixed(2)})`);
    MM.drawBobber(c, bob.x, bob.y, 0);
  };

  // ---------------------------------------------------------------------------------- the pond
  MM.WATER_Y = 150;
  MM.drawPond = function drawPond(c, t) {
    const W = 320;
    const sky = ["#7cc6f0", "#95d2f3", "#b0def4", "#c8e8f3"];
    for (let i = 0; i < 4; i++) R(c, 0, i * 30, W, 30, sky[i]);
    disc(c, 262, 26, 12, "#fff7cc"); disc(c, 262, 26, 9, "#fffbe4");
    for (const [x0, y, r] of [[40, 22, 9], [170, 34, 7]]) { const x = ((x0 + t * 3) % 380) - 30; disc(c, x, y, r, "#ffffff"); disc(c, x + r, y + 2, r * 0.7, "#ffffff"); disc(c, x - r, y + 2, r * 0.7, "#ffffff"); R(c, x - r * 1.6, y + 2, r * 3.2, 3, "#ffffff"); }
    for (let x = 0; x < W; x++) { const y = 92 + 8 * Math.sin(x * 0.02 + 1) + 4 * Math.sin(x * 0.07); R(c, x, y, 1, 140 - y, "#8fbf9a"); }
    for (let x = 0; x < W; x++) { const y = 112 + 4 * Math.sin(x * 0.05 + 2) + 2 * Math.sin(x * 0.17); R(c, x, y, 1, 140 - y, "#5f9e5a"); }
    for (let i = 0; i < 16; i++) { const x = i * 22 + MM.hash(i) * 10, y = 116 + MM.hash(i * 3) * 6; disc(c, x, y, 7 + MM.hash(i * 5) * 4, "#4c8a4a"); disc(c, x - 2, y - 2, 4, "#6fb05f"); }
    R(c, 0, 134, W, 6, "#7fb070");
    // water: bands, moving glints
    const water = ["#5fb4de", "#56a8d4", "#4c9cca", "#4290c0", "#3a86b6"];
    for (let i = 0; i < 5; i++) R(c, 0, 140 + i * 12, W, 12, water[i]);
    for (let i = 0; i < 40; i++) {
      const y = 142 + MM.hash(i * 2.2) * 56, sp = 4 + (y - 140) * 0.1;
      const x = ((MM.hash(i) * 400 + t * sp) % 360) - 20;
      if (Math.sin(t * 2 + i) > -0.3) R(c, x, y, 3 + Math.round(MM.hash(i * 7) * 5), 1, i % 3 ? "#9ad4f0" : "#d8f0fb");
    }
    // reeds and lily pads
    for (let i = 0; i < 9; i++) { const x = 286 + i * 4, h = 18 + MM.hash(i) * 14, sw = Math.round(Math.sin(t * 1.5 + i) * 1.5); for (let k = 0; k < h; k++) R(c, x + Math.round((sw * k) / h), 168 - k, 1, 1, k > h - 4 ? "#7a5a3a" : "#4f8a3c"); }
    for (const [x, y] of [[200, 186], [252, 160], [170, 176]]) { disc(c, x, y, 6, "#3e7a3a", 2.2); disc(c, x - 1, y - 0.5, 5, "#5ca04e", 1.8); }
  };
  /** the wooden pier, drawn after the water (posts reach into it) and before the people standing on it */
  MM.drawPier = function drawPier(c, t) {
    for (const x of [14, 58, 102]) { R(c, x, 156, 5, 44, "#6a4a2c"); R(c, x, 156, 1, 44, "#8a6a40"); R(c, x - 2, 170 + Math.round(Math.sin(t * 2 + x) * 1), 9, 1, "#9ad4f0"); }
    R(c, 0, 150, 128, 7, "#a87a48");
    for (let x = 0; x < 128; x += 9) R(c, x, 150, 1, 7, "#7a5630");
    R(c, 0, 150, 128, 1, "#c99a62"); R(c, 0, 156, 128, 1, "#5a3c22");
  };
})();
