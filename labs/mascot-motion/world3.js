/*
 * Sets for お月見 (tsukimi.html): the engawa on the night of the full moon (glowing shoji, a garden,
 * the village far off, a full moon that clouds can hide), the moon close-up (the rabbit pounding
 * mochi), and the props of the evening: dango, the sanbō stand, the plate, susuki in a vase.
 * Pure functions of (time, state): deterministic like world.js. Light is soft gradients, never dots.
 */
(function () {
  "use strict";
  const MM = window.MM;
  const W = 320, H = 200;
  const { R, disc, mix, hash } = MM;
  const OUT = "#2a1a14";

  // layout (320x200 frame px): floor line, the moon, where the props stand
  const ENGAWA = { floor: 166, moon: [270, 44], moonR: 19, plate: [132, 188], tray: [172, 187], vase: [36, 184] };
  MM.ENGAWA = ENGAWA;
  // clouds over the moon at the start: [x, y, r]; blown away to +x (state.clouds[i] = {off, gone, a})
  MM.TSUKI_CLOUDS = [[270, 38, 14], [286, 57, 11], [254, 57, 11]];

  const SKY = ["#121935", "#18214a", "#1f2a5a", "#283669", "#314274"];
  function line(c, x0, y0, x1, y1, col, w = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    c.fillStyle = col;
    for (let i = 0; i <= n; i++) { const k = i / n; c.fillRect(Math.round(x0 + (x1 - x0) * k - (w - 1) / 2), Math.round(y0 + (y1 - y0) * k - (w - 1) / 2), w, w); }
  }
  function glow(c, x, y, r, rgb, a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.fillRect(Math.floor(x - r), Math.floor(y - r), Math.ceil(2 * r), Math.ceil(2 * r));
  }
  MM.softGlow = glow;

  function nightCloud(c, x, y, r, lit) {
    const body = mix("#3c4778", "#56628f", lit), rim = mix("#56628f", "#d9dcf0", lit);
    disc(c, x, y + 2, r * 1.6, mix("#2c365f", "#46517e", lit), r * 0.62);
    disc(c, x - r * 0.9, y + 1, r * 0.75, body);
    disc(c, x, y - r * 0.25, r, body);
    disc(c, x + r * 0.95, y + 1, r * 0.7, body);
    R(c, x - r * 1.5, y + 1, r * 3, Math.max(2, r * 0.45), body);
    // moonlit top edge
    R(c, x - r * 0.6, y - r * 1.2, r * 1.2, 1, rim);
    R(c, x - r * 1.4, y - r * 0.6, r * 0.8, 1, rim);
    R(c, x + r * 0.55, y - r * 0.55, r * 0.7, 1, rim);
  }

  function fullMoon(c, x, y, r, t, rabbit = 0.35) {
    disc(c, x, y, r + 1, "#e9d79a");
    disc(c, x, y, r, "#fbf3cf");
    disc(c, x + r * 0.28, y + r * 0.3, r * 0.78, "#f4e8b6");
    // the maria: a rabbit pounding mochi (faint from afar, clear in the close-up)
    const col = mix("#f4e8b6", "#d9c68a", rabbit);
    disc(c, x - r * 0.28, y + r * 0.1, r * 0.3, col, r * 0.26);
    disc(c, x - r * 0.12, y - r * 0.22, r * 0.18, col);
    disc(c, x - r * 0.2, y - r * 0.55, r * 0.07, col, r * 0.22);
    disc(c, x - r * 0.04, y - r * 0.56, r * 0.07, col, r * 0.22);
    disc(c, x + r * 0.36, y + r * 0.3, r * 0.22, col, r * 0.17);
    R(c, x + r * 0.05, y - r * 0.12, r * 0.42, Math.max(1, r * 0.08), col);
    R(c, x - r * 0.55, y - r * 0.55, 2, 2, "#ffffff");
  }

  function susukiPlume(c, x0, y0, x1, y1, bend, t, seed, scale = 1) {
    const sway = Math.sin(t * 1.3 + seed * 2.1) * 2.2 * scale;
    let px = x0, py = y0;
    const n = 14;
    for (let i = 1; i <= n; i++) {
      const k = i / n, b = Math.sin(k * Math.PI * 0.5);
      const x = x0 + (x1 - x0) * k + bend * k * k * scale + sway * b * k, y = y0 + (y1 - y0) * k;
      line(c, px, py, x, y, k < 0.62 ? "#8a8a5a" : "#b5a774");
      if (k > 0.62) { // the silver-gold plume
        const side = (i % 2 ? 1 : -1) * scale;
        R(c, x + side * 1, y + 1, 2 * scale, 1, i % 3 ? "#efe3b8" : "#d8c792");
        R(c, x - side * 1, y + 2, scale, 1, "#f8efd0");
      }
      px = x; py = y;
    }
  }

  // ---------------------------------------------------------------------------------- props
  /** one dango (r = radius px) */
  MM.drawDango = function drawDango(c, x, y, r = 4.5) {
    disc(c, x, y, r + 1, OUT);
    disc(c, x, y, r, "#f6f3ea");
    disc(c, x + r * 0.3, y + r * 0.32, r * 0.62, "#e0dacb");
    disc(c, x - r * 0.15, y - r * 0.1, r * 0.55, "#fbfaf4");
    R(c, x - r * 0.5, y - r * 0.55, 2, 1, "#ffffff");
  };
  // pyramid on the sanbō: 3 + 2 + 1 (index = the order they are placed)
  MM.TRAY_SLOTS = [[-9, -4], [0, -4], [9, -4], [-4.5, -11.5], [4.5, -11.5], [0, -19]];
  // pile on the plate: removal takes the highest index first (top row first)
  MM.PLATE_SLOTS = [[-10.5, -4], [-3.5, -4], [3.5, -4], [10.5, -4], [-7, -10.5], [0, -10.5], [7, -10.5]];
  /** the sanbō stand; returns the tray-top y the dango sit on */
  MM.drawSanbo = function drawSanbo(c, x, y, n) {
    const top = y - 15;
    // stand: front face with the eye-shaped cut-out
    R(c, x - 12, top + 3, 24, 13, OUT);
    R(c, x - 11, top + 4, 22, 11, "#d9b57a");
    R(c, x - 11, top + 4, 22, 2, "#ecd09a");
    R(c, x + 6, top + 4, 5, 11, "#c49c63");
    disc(c, x, top + 10, 4, OUT, 2.5);
    disc(c, x, top + 10, 3, "#5a3a24", 1.6);
    // tray with a rim and the white paper
    R(c, x - 16, top - 2, 32, 6, OUT);
    R(c, x - 15, top - 1, 30, 4, "#e8c98f");
    R(c, x - 15, top - 1, 30, 1, "#f6e2b4");
    R(c, x - 13, top - 2, 26, 1, "#fbf8ee");
    for (let i = 0; i < Math.min(n, 6); i++) MM.drawDango(c, x + MM.TRAY_SLOTS[i][0], top + MM.TRAY_SLOTS[i][1]);
    return top;
  };
  /** the blue-rimmed plate with n dango left on it */
  MM.drawPlate = function drawPlate(c, x, y, n) {
    disc(c, x, y - 1, 17, OUT, 4.5);
    disc(c, x, y - 1, 16, "#3e5f93", 3.6);
    disc(c, x, y - 2, 13, "#eef2f6", 2.6);
    for (let i = 0; i < Math.min(n, MM.PLATE_SLOTS.length); i++) MM.drawDango(c, x + MM.PLATE_SLOTS[i][0], y + MM.PLATE_SLOTS[i][1], 3.8);
  };
  /** susuki grass in a round vase */
  MM.drawSusukiVase = function drawSusukiVase(c, x, y, t) {
    const stems = [[-10, -64, -9], [-5, -70, -4], [0, -74, 2], [5, -68, 6], [10, -60, 10], [-14, -52, -12], [13, -50, 12]];
    stems.forEach(([dx, dy, bend], i) => susukiPlume(c, x + dx * 0.3, y - 16, x + dx, y + dy, bend, t, i));
    disc(c, x, y - 8, 10, OUT, 9);
    disc(c, x, y - 8, 9, "#4b5580", 8);
    disc(c, x - 3, y - 11, 4, "#6c78a6", 3);
    R(c, x - 6, y - 18, 12, 3, OUT); R(c, x - 5, y - 17, 10, 1, "#6c78a6");
  };

  // ---------------------------------------------------------------------------------- the engawa set
  MM.drawEngawa = function drawEngawa(c, t, st) {
    const [mx, my] = ENGAWA.moon, mr = ENGAWA.moonR;
    const clear = st.moonClear ?? 0, oc = st.overcast || 0;
    // sky + stars
    const bands = [0, 26, 50, 74, 96, 128];
    for (let i = 0; i < 5; i++) R(c, 0, bands[i], W, bands[i + 1] - bands[i], oc ? mix(SKY[i], "#262c3e", oc * 0.7) : SKY[i]);
    if (oc >= 0.5) { // a rainy night (またね): a low ceiling of dark clouds, no moon, no stars
      for (let i = 0; i < 16; i++) nightCloud(c, ((i * 37 + t * 3) % 380) - 30, 14 + (i % 3) * 22 + hash(i) * 8, 12 + hash(i * 3) * 6, 0.08);
    }
    for (let i = 0; i < 54 && oc < 0.5; i++) {
      const sx = 70 + hash(i * 1.3) * 250, sy = 10 + hash(i * 2.9) * 86;
      if (Math.hypot(sx - mx, sy - my) < mr + 10) continue;
      if (Math.sin(t * (1.4 + hash(i) * 2) + i) > -0.2) R(c, sx, sy, 1, 1, i % 6 ? "#dfe6ff" : "#ffe9a8");
    }
    // the moon, its halo (brighter once the clouds go), then the clouds over it
    if (oc < 0.5) {
      glow(c, mx, my, mr * 3.4, "255,240,190", 0.12 + 0.22 * clear);
      glow(c, mx, my, mr * 1.8, "255,248,215", 0.1 + 0.25 * clear);
      fullMoon(c, mx, my, mr, t, 0.35);
    }
    const clouds = oc < 0.5 ? st.clouds || [] : [];
    if (oc < 0.5) MM.TSUKI_CLOUDS.forEach(([x, y, r], i) => {
      const s = clouds[i] || { off: 0, a: 1 };
      if (s.a <= 0.01) return;
      c.save(); c.globalAlpha = s.a;
      nightCloud(c, x + s.off + Math.sin(t * 0.6 + i) * 1.2, y - s.off * 0.25, r, 0.7);
      c.restore();
    });
    // far hills + village (lit windows)
    for (let x = 0; x < W; x++) {
      const y1 = 104 + 7 * Math.sin(x * 0.021 + 0.4) + 3 * Math.sin(x * 0.057);
      R(c, x, y1, 1, 128 - y1, "#25305a");
      const y2 = 116 + 4 * Math.sin(x * 0.033 + 2) + 2 * Math.sin(x * 0.09);
      R(c, x, y2, 1, 128 - y2, "#1d2649");
    }
    for (let i = 0; i < 7; i++) {
      const hx = 96 + i * 33 + hash(i) * 10, hy = 116 + hash(i * 3) * 4;
      R(c, hx - 9, hy, 18, 8, "#171e3c");
      for (let k = 0; k < 6; k++) R(c, hx - 11 + k, hy - 5 + k, 22 - 2 * k, 1, "#141a33");
      if (hash(i * 7) > 0.25) { R(c, hx - 4, hy + 3, 3, 2, "#ffd27a"); glow(c, hx - 2.5, hy + 4, 5, "255,210,122", 0.25); }
    }
    // the garden: dark lawn, bushes, a stone lantern (tōrō) with a soft light
    R(c, 0, 128, W, ENGAWA.floor - 128, "#1b3036");
    for (let i = 0; i < 90; i++) R(c, hash(i * 4.1) * W, 130 + hash(i * 6.3) * 34, 2, 1, i % 2 ? "#223b3f" : "#16282e");
    for (let i = 0; i < 6; i++) { const bx = 80 + i * 48 + hash(i * 9) * 16, by = 140 + hash(i * 5) * 8; disc(c, bx, by, 13, "#14252b", 8); disc(c, bx - 3, by - 3, 7, "#1f383d", 4); }
    const lx = 300, ly = 162;
    R(c, lx - 5, ly - 4, 10, 4, "#4d5680"); R(c, lx - 2, ly - 18, 4, 14, "#4d5680");
    R(c, lx - 7, ly - 26, 14, 8, "#5d6892"); R(c, lx - 4, ly - 24, 8, 4, "#ffd98a");
    for (let k = 0; k < 4; k++) R(c, lx - 9 + k, ly - 30 + k, 18 - 2 * k, 1, "#5d6892");
    glow(c, lx, ly - 22, 16, "255,214,130", 0.3 + 0.05 * Math.sin(t * 3));
    // the house: eave across the top, shoji wall on the left (lamplight), a pillar
    R(c, 0, 0, W, 6, "#140e0b"); R(c, 0, 6, W, 2, "#3a2618"); R(c, 0, 8, W, 1, "#5a3c26");
    R(c, 0, 9, 60, ENGAWA.floor - 9, "#3a2618");
    R(c, 3, 14, 53, ENGAWA.floor - 18, "#f6d796");
    const lamp = c.createLinearGradient(0, 14, 0, ENGAWA.floor);
    lamp.addColorStop(0, "rgba(255,236,190,0.0)"); lamp.addColorStop(1, "rgba(255,190,110,0.35)");
    c.fillStyle = lamp; c.fillRect(3, 14, 53, ENGAWA.floor - 18);
    for (let x = 3; x < 56; x += 9) R(c, x, 14, 1, ENGAWA.floor - 18, "#8a6040");
    for (let y = 14; y < ENGAWA.floor - 4; y += 12) R(c, 3, y, 53, 1, "#8a6040");
    R(c, 56, 9, 7, ENGAWA.floor - 9, "#4a3222"); R(c, 57, 9, 1, ENGAWA.floor - 9, "#6a4b34");
    // the engawa floor (boards run along the house), moonlight on the far end, lamplight near the shoji
    const f = ENGAWA.floor;
    R(c, 0, f - 2, W, 3, "#2e1f16");
    for (let y = f + 1, k = 0; y < H; y += 6, k++) { R(c, 0, y, W, 6, k % 2 ? "#6a4b34" : "#634530"); R(c, 0, y, W, 1, "#4e3424"); }
    for (let i = 0; i < 16; i++) R(c, hash(i * 2.2) * W, f + 3 + Math.floor(hash(i * 3.3) * 5) * 6, 8, 1, "#76563c");
    glow(c, 30, f + 8, 70, "255,200,120", 0.22);
    const moonFloor = c.createLinearGradient(0, 0, W, 0);
    moonFloor.addColorStop(0, "rgba(190,205,255,0)"); moonFloor.addColorStop(1, `rgba(190,205,255,${0.08 + 0.1 * clear})`);
    c.fillStyle = moonFloor; c.fillRect(0, f + 1, W, H - f);
  };

  // ---------------------------------------------------------------------------------- またね props
  /** a letter on the floor, written vertically (縦書き) from the right: p = 0..1 how much is written,
   *  blot = where a tear fell on it (the ink runs), folded = folded up, ready to give */
  MM.drawLetter = function drawLetter(c, x, y, st) {
    if (st.folded) { MM.drawLetterHeld(c, x, y - 3); return; }
    const x0 = Math.round(x - 14), y0 = Math.round(y - 12);
    R(c, x0 - 1, y0 - 1, 30, 14, OUT);
    R(c, x0, y0, 28, 12, "#f7f2e4");
    R(c, x0, y0 + 11, 28, 1, "#e2d9c2");
    const cols = 7, done = st.p * cols;
    for (let k = 0; k < cols; k++) {
      const len = Math.max(0, Math.min(1, done - k)) * (k === 0 ? 6 : 9 - (k % 3));
      if (len < 0.5) break;
      const cx = x0 + 25 - k * 3.5;
      for (let j = 0; j < len; j++) if (MM.hash(k * 13 + j) > 0.18) R(c, cx, y0 + 2 + j, 1, 1, "#2a2420");
    }
    if (st.blot) {
      const [bx, by] = st.blot;
      disc(c, x0 + bx, y0 + by, 2.6, "#8fa6c8"); disc(c, x0 + bx, y0 + by, 1.6, "#5d6f96");
      R(c, x0 + bx - 1, y0 + by + 2, 1, 2, "#8fa6c8");
    }
  };
  /** the folded letter (in a hand, or on the floor) */
  MM.drawLetterHeld = function drawLetterHeld(c, x, y) {
    const x0 = Math.round(x - 6), y0 = Math.round(y - 4);
    R(c, x0 - 1, y0 - 1, 14, 10, OUT);
    R(c, x0, y0, 12, 8, "#f7f2e4");
    R(c, x0, y0, 12, 1, "#ffffff");
    for (let k = 0; k < 6; k++) R(c, x0 + k, y0 + 1 + Math.floor(k / 2), 1, 1, "#d8cdb0"), R(c, x0 + 11 - k, y0 + 1 + Math.floor(k / 2), 1, 1, "#d8cdb0");
    R(c, x0 + 5, y0 + 4, 2, 2, "#d8473c");
  };
  /** Piyo's travel bundle (furoshiki), green with a white karakusa pattern and the knot on top */
  MM.drawBundle = function drawBundle(c, x, y, s = 1) {
    disc(c, x, y, 7 * s + 1, OUT, 6 * s + 1);
    disc(c, x, y, 7 * s, "#3f8a5a", 6 * s);
    disc(c, x - 2 * s, y - 2 * s, 3.5 * s, "#57a872", 2.6 * s);
    for (let i = 0; i < 7; i++) { const a = i * 0.9; R(c, x + Math.cos(a) * 4 * s, y + Math.sin(a) * 3 * s, s > 1.4 ? 2 : 1, 1, "#e8f2e0"); }
    disc(c, x - 2 * s, y - 6 * s, 2.2 * s, "#3f8a5a"); disc(c, x + 2 * s, y - 6 * s, 2.2 * s, "#3f8a5a");
    R(c, x - 1, y - 6 * s - 1, 2, 2, "#2e6a44");
  };

  // ---------------------------------------------------------------------------------- moon close-up
  /** kine (mallet) phase of the moon rabbit: 0 = raised, 1 = down in the usu */
  // one stroke every 0.8 s: held up, a fast strike (ease in), a short rest in the usu, a slower lift
  const BEAT = 0.8, HIT = 0.62;
  MM.rabbitBeat = (t) => {
    const ph = ((t % BEAT) + BEAT) % BEAT / BEAT;
    if (ph < 0.45) return 0;
    if (ph < HIT) { const k = (ph - 0.45) / (HIT - 0.45); return k * k; }
    if (ph < 0.72) return 1;
    const k = (ph - 0.72) / 0.28; return 1 - k * k * (3 - 2 * k);
  };
  /** true when the kine hits the mochi between t0 and t1 (for the ぺったん sound) */
  MM.rabbitHit = (t0, t1) => Math.floor(t1 / BEAT - HIT) !== Math.floor(t0 / BEAT - HIT);
  MM.drawMoonClose = function drawMoonClose(c, t, st) {
    const bands = [0, 40, 80, 120, 160, 200];
    for (let i = 0; i < 5; i++) R(c, 0, bands[i], W, bands[i + 1] - bands[i], SKY[i]);
    for (let i = 0; i < 40; i++) { const sx = hash(i * 1.7) * W, sy = hash(i * 3.1) * 190; if (Math.hypot(sx - 160, sy - 96) > 84 && Math.sin(t * 2 + i) > -0.3) R(c, sx, sy, 1, 1, "#dfe6ff"); }
    const cx = 160, cy = 96, r = 72;
    glow(c, cx, cy, r * 1.7, "255,240,190", 0.28);
    disc(c, cx, cy, r + 2, "#e9d79a");
    disc(c, cx, cy, r, "#fbf3cf");
    disc(c, cx + 8, cy + 10, r * 0.9, "#f8efc6");
    for (let i = 0; i < 9; i++) { const a = hash(i * 5.5) * Math.PI * 2, d = Math.sqrt(hash(i * 8.1)) * r * 0.8; disc(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 3 + hash(i) * 5, "#f1e3ae"); }
    // the rabbit and the usu, as a moon-shadow silhouette that fades in
    const k = st.rabbit ?? 1;
    const sh = mix("#f6ebbe", "#cdb878", k), shD = mix("#f6ebbe", "#bba364", k);
    const beat = MM.rabbitBeat(t);
    const rx = 126, ry = 110;
    disc(c, rx, ry, 17, sh, 15);                         // body
    disc(c, rx + 12, ry - 20, 10, sh, 9);                 // head
    disc(c, rx + 6, ry - 40, 3.5, sh, 13);                // ears
    disc(c, rx + 13, ry - 42, 3.5, sh, 12);
    disc(c, rx - 15, ry + 6, 5, sh);                      // tail
    disc(c, rx + 6, ry + 15, 8, sh, 3);                   // feet
    R(c, rx + 16, ry - 22, 2, 2, mix("#f6ebbe", "#8f7a45", k)); // eye
    // the usu (mortar) with the mochi
    const ux = 190, uy = 126;
    R(c, ux - 15, uy - 6, 30, 5, shD); R(c, ux - 12, uy - 1, 24, 14, sh); R(c, ux - 15, uy + 13, 30, 4, shD);
    disc(c, ux, uy - 7, 12, mix("#f6ebbe", "#fffaf0", k), 4 - beat * 1.2);
    // the kine: a long handle from the paws to the head, swinging down on the beat
    const a = -1.25 + beat * 1.45;                        // radians from horizontal, raised -> down
    const hx = rx + 18, hy = ry - 6;
    const ex = hx + Math.cos(a) * 34, ey = hy + Math.sin(a) * 34;
    line(c, hx, hy, ex, ey, shD, 2);
    const nx = -Math.sin(a), ny = Math.cos(a);
    for (let s = -6; s <= 6; s++) line(c, ex + nx * s - Math.cos(a) * 4, ey + ny * s - Math.sin(a) * 4, ex + nx * s + Math.cos(a) * 4, ey + ny * s + Math.sin(a) * 4, sh, 1);
    disc(c, rx + 16, ry - 4, 4, sh);                       // paws on the handle
    // thin clouds drifting past, susuki in front
    for (let i = 0; i < 2; i++) { c.save(); c.globalAlpha = 0.85; nightCloud(c, ((i * 190 + t * 9) % 420) - 50, 40 + i * 104, 12 + i * 3, 0.85); c.restore(); }
    for (let i = 0; i < 9; i++) {
      const x0 = i < 5 ? 6 + i * 13 : 230 + (i - 5) * 22;
      susukiPlume(c, x0, H + 4, x0 + (i % 2 ? 8 : -6), 118 + hash(i) * 30, i % 2 ? 9 : -7, t, i + 3, 1.6);
    }
  };
  // label anchors: the tips of the ears (label above), the foot of the usu (label below)
  MM.MOON_CLOSE = { ears: [148, 56], usuFoot: [190, 143], moon: [160, 96, 72] };
})();
