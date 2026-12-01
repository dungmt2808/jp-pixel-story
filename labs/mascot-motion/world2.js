/*
 * Sets for タヌ劇場 (the mascot theatre): a snowfield that scrolls (parallax, snowfall, a thatched
 * farmhouse, the trap, footprints), the farmhouse inside at night (irori fire, hanging pot, sliding
 * door, fusuma that open onto the weaving room), and the stage (curtains, valance, spotlight).
 * Pure functions of (camera, time, state): deterministic like world.js.
 */
(function () {
  "use strict";
  const MM = window.MM;
  const W = 320, H = 200;
  const { R, disc, mix, hash } = MM;

  const SNOW = {
    day: { sky: ["#a9bcd6", "#b9c9de", "#c8d5e7", "#d7e1ee", "#e4ebf4"], far: "#c4d0e2", farL: "#e9eff7", ridge: "#b4c2d8", hill: "#eef3f9", hillD: "#d2ddeb",
      trunk: "#5c4b4a", snow: "#f7f9fc", snowD: "#dde5f0", snowB: "#c5d2e4", thatch: "#7e6044", wall: "#9c7d5e", wallD: "#7d6148", shoji: "#e8dcc0", grass: "#b9a77e", flake: "#ffffff" },
    night: { sky: ["#121a36", "#192346", "#212e55", "#2a3a62", "#34466e"], far: "#36466e", farL: "#4c5e88", ridge: "#2e3d64", hill: "#5a6a92", hillD: "#46557c",
      trunk: "#24222e", snow: "#7f8fb8", snowD: "#66769e", snowB: "#55648a", thatch: "#3a3040", wall: "#3e3646", wallD: "#30293a", shoji: "#ffd27a", grass: "#5a587a", flake: "#dfe6ff" },
  };
  function snowPal(night) {
    const out = {};
    for (const k in SNOW.day) out[k] = Array.isArray(SNOW.day[k]) ? SNOW.day[k].map((c, i) => mix(c, SNOW.night[k][i], night)) : mix(SNOW.day[k], SNOW.night[k], night);
    return out;
  }
  MM.snowPal = snowPal;
  const GROUND = 168;
  MM.SNOW_GROUND = GROUND;
  MM.TRAP_X = 330;
  MM.HOUSE_X = 640;

  function flakes(c, t, cam, par, n, size, seed, col, wind = 8) {
    c.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const sp = 10 + hash(i * 3.3 + seed) * 14;
      const x = ((hash(i * 1.7 + seed) * 460 + t * wind - cam * par + Math.sin(t * 1.3 + i) * 6) % 460 + 460) % 460 - 70;
      const y = ((hash(i * 7.1 + seed) * 230 + t * sp) % 230) - 15;
      c.fillRect(Math.round(x), Math.round(y), size, size);
    }
  }

  function bareTree(c, P, x, base, h, seed) {
    R(c, x - 1, base - h, 3, h, P.trunk);
    for (let k = 0; k < 5; k++) {
      const by = base - h * (0.45 + k * 0.12), dir = k % 2 ? 1 : -1, len = 6 + hash(seed + k) * 7;
      for (let j = 0; j < len; j++) R(c, x + dir * j, by - j * 0.6, 1, 1, P.trunk);
      R(c, x + dir * (len - 2), by - len * 0.6 - 1, 3, 1, P.snow);
    }
    R(c, x - 2, base - h - 1, 5, 2, P.snow);
  }

  function farmhouse(c, P, x, night) {
    const g = GROUND;
    // walls, shoji door (glows at night), smoke hole
    R(c, x - 38, g - 34, 76, 34, P.wall);
    for (let k = -34; k < 38; k += 8) R(c, x + k, g - 34, 1, 34, P.wallD);
    R(c, x - 12, g - 28, 22, 28, P.shoji);
    for (let k = 0; k < 3; k++) R(c, x - 12 + k * 7 + 6, g - 28, 1, 28, P.wallD);
    for (let k = 0; k < 3; k++) R(c, x - 12, g - 22 + k * 8, 22, 1, P.wallD);
    if (night > 0.4) {
      const gr = c.createRadialGradient(x - 1, g - 10, 2, x - 1, g - 10, 46);
      gr.addColorStop(0, `rgba(255,200,110,${0.45 * night})`); gr.addColorStop(1, "rgba(255,200,110,0)");
      c.fillStyle = gr; c.fillRect(x - 50, g - 60, 100, 70);
    }
    // thick thatched roof under snow
    for (let y = 0; y < 34; y++) {
      const half = 22 + y * 1.25;
      R(c, x - half, g - 70 + y, half * 2, 1, y < 10 + Math.round(2 * Math.sin(x + y)) ? P.snow : P.thatch);
    }
    R(c, x - 64, g - 37, 128, 3, P.snowD);
    for (let k = -60; k < 62; k += 4) R(c, x + k, g - 34 + (k % 8 === 0 ? 1 : 0), 2, 2, P.snow);
    R(c, x - 24, g - 72, 48, 3, P.snow);
  }

  function trap(c, P, x, state, t) {
    const g = GROUND;
    const open = state.trapOpen || 0;
    const shk = state.trapShake ? Math.round(Math.sin(t * 50) * state.trapShake * 2) : 0;
    c.fillStyle = "#5a3a22";
    // bent branch spring + rope loop
    if (open < 1) {
      for (let k = 0; k < 18; k++) R(c, x - 14 + k + shk, g - 2 - Math.round(Math.sin((k / 17) * Math.PI) * 16 * (1 - open)), 2, 2, "#6a4428");
      for (let k = 0; k < 10; k++) R(c, x + 2 + shk + Math.round(Math.sin(k) * 1), g - 18 + k * 1.6 * (1 - open * 0.5), 1, 1, "#c9b48a");
    } else {
      R(c, x - 16, g - 2, 20, 2, "#6a4428");
      for (let k = 0; k < 10; k++) R(c, x - 2 + k * 1.5, g - 1, 1, 1, "#c9b48a");
    }
    R(c, x - 16, g - 3, 3, 4, "#4a2c18"); R(c, x + 2, g - 3, 3, 4, "#4a2c18");
  }

  /** Snowfield: tod 0 = snowy day, 1 = night. */
  MM.drawSnowfield = function drawSnowfield(c, cam, t, state) {
    const night = state.night || 0;
    const P = snowPal(night);
    const bands = [0, 30, 56, 80, 102, 130];
    for (let i = 0; i < 5; i++) R(c, 0, bands[i], W, bands[i + 1] - bands[i], P.sky[i]);
    if (night > 0.5) {
      for (let i = 0; i < 40; i++) if (Math.sin(t * 2 + i * 3) > -0.2) R(c, hash(i * 1.3) * W, hash(i * 2.9) * 90, 1, 1, "#e8eeff");
      disc(c, 250, 34, 11, "#f8f2d0"); disc(c, 246, 31, 3, "#ece4bc"); disc(c, 254, 38, 2, "#ece4bc");
    }
    flakes(c, t, cam, 0.1, 40, 1, 11, mix(P.flake, P.sky[3], 0.5), 5);
    for (let x = 0; x < W; x++) {
      const wx = x + cam * 0.12;
      const y = 86 + 10 * Math.sin(wx * 0.015) + 5 * Math.sin(wx * 0.041 + 1.1);
      R(c, x, y, 1, 130 - y, P.far);
      R(c, x, y, 1, 2, P.farL);
    }
    for (let x = 0; x < W; x++) {
      const wx = x + cam * 0.3;
      const y = 110 + 6 * Math.sin(wx * 0.022 + 2) + 3 * Math.sin(wx * 0.06);
      R(c, x, y, 1, GROUND - y, P.hill);
      R(c, x, y + 6, 1, 3, P.hillD);
    }
    for (let i = -2; i < 40; i++) {
      const wx = i * 31 + hash(i) * 18, x = wx - cam * 0.3;
      if (x < -20 || x > W + 20) continue;
      bareTree(c, P, x, 116 + 6 * Math.sin(wx * 0.022 + 2), 16 + hash(i * 2) * 10, i);
    }
    // ground (path layer)
    R(c, 0, 140, W, H - 140, P.snow);
    for (let x = 0; x < W; x++) { const wx = x + cam; const y = 140 + Math.round(3 * Math.sin(wx * 0.03) + 2 * Math.sin(wx * 0.11)); R(c, x, y, 1, 3, P.snowD); }
    for (let k = 0; k < 3; k++) for (let x = 0; x < W; x += 1) { const wx = x + cam; if (Math.sin(wx * 0.05 + k * 2) > 0.6) R(c, x, 178 + k * 7, 1, 1, P.snowD); }
    for (let i = 0; i < 30; i++) {
      const wx = i * 47 + hash(i * 5) * 30, x = wx - cam;
      if (x < -10 || x > W + 10) continue;
      for (let k = 0; k < 4; k++) R(c, x + k * 2, 148 - k * 2 - hash(i + k) * 3, 1, 4 + k, P.grass);
    }
    const hx = MM.HOUSE_X - cam;
    if (hx > -80 && hx < W + 80) farmhouse(c, P, hx, night);
    const tx = MM.TRAP_X - cam;
    if (tx > -30 && tx < W + 30) trap(c, P, tx, state, t);
    for (const fp of state.footprints || []) {
      const x = Math.round(fp.x - cam);
      if (x < -4 || x > W + 4) continue;
      R(c, x, fp.y, 3, 1, P.snowB); R(c, x + 1, fp.y + 1, 2, 1, P.snowD);
    }
  };
  MM.drawSnowFront = function drawSnowFront(c, cam, t, state) {
    const P = snowPal(state.night || 0);
    for (let i = 0; i < 10; i++) {
      const wx = i * 140 + 40, x = wx - cam * 1.3;
      if (x < -40 || x > W + 40) continue;
      disc(c, x, H + 6, 26, P.snowD, 12);
      disc(c, x - 3, H + 4, 24, P.snow, 11);
    }
    flakes(c, t, cam, 0.6, 50, 1, 3, P.flake, 10);
    flakes(c, t, cam, 1.2, 18, 2, 7, P.flake, 14);
  };

  // ------------------------------------------------------------------------------------ the house
  MM.FUSUMA = { x0: 226, x1: 306, y0: 62, y1: 158 };
  MM.DOOR = { x0: 14, x1: 70, y0: 72, y1: 158 };
  MM.drawHouse = function drawHouse(c, t, state) {
    // ceiling, beams, plank walls
    R(c, 0, 0, W, 40, "#2c1e16");
    for (let k = 0; k < 4; k++) R(c, 0, 8 + k * 9, W, 3, "#3e2a1c");
    R(c, 0, 38, W, 5, "#4a3222");
    for (let x = 0; x < W; x += 9) { R(c, x, 43, 9, 117, x % 18 ? "#6a4b34" : "#634530"); R(c, x, 43, 1, 117, "#4e3424"); }
    R(c, 0, 156, W, 5, "#4a3222");
    // the outside behind the door: night, snow, falling flakes
    const D = MM.DOOR;
    R(c, D.x0, D.y0, D.x1 - D.x0, D.y1 - D.y0, "#1e2a52");
    R(c, D.x0, D.y1 - 16, D.x1 - D.x0, 16, "#8c9cc4");
    c.save(); c.beginPath(); c.rect(D.x0, D.y0, D.x1 - D.x0, D.y1 - D.y0); c.clip();
    c.fillStyle = "#e8eeff";
    for (let i = 0; i < 26; i++) { const x = D.x0 + ((hash(i * 2.1) * 80 + t * 6) % 60); const y = D.y0 + ((hash(i * 4.4) * 100 + t * 18) % 90); c.fillRect(Math.round(x), Math.round(y), 1, 1); }
    c.restore();
    // the board door slides into the wall
    const open = state.doorOpen || 0;
    const dw = D.x1 - D.x0;
    const dx = D.x0 - Math.round(open * (dw - 4));
    c.save(); c.beginPath(); c.rect(0, D.y0, D.x1, D.y1 - D.y0); c.clip();
    for (let k = 0; k < 6; k++) R(c, dx + k * (dw / 6), D.y0, Math.ceil(dw / 6), D.y1 - D.y0, k % 2 ? "#8a6444" : "#7e5a3c");
    R(c, dx, D.y0 + 20, dw, 3, "#5a3c26"); R(c, dx, D.y1 - 24, dw, 3, "#5a3c26");
    R(c, dx + dw - 8, D.y0 + 40, 3, 10, "#3a2618");
    c.restore();
    R(c, D.x0 - 3, D.y0 - 3, dw + 6, 3, "#3e2a1c"); R(c, D.x0 - 3, D.y0, 3, D.y1 - D.y0, "#3e2a1c"); R(c, D.x1, D.y0, 3, D.y1 - D.y0, "#3e2a1c");
    // high lattice window with the moon
    R(c, 104, 52, 30, 22, "#1e2a52"); disc(c, 126, 60, 5, "#f8f2d0");
    for (let k = 0; k < 5; k++) R(c, 104 + k * 7, 52, 1, 22, "#3e2a1c");
    R(c, 104, 62, 30, 1, "#3e2a1c"); R(c, 102, 50, 34, 2, "#3e2a1c"); R(c, 102, 74, 34, 2, "#3e2a1c");
    // weaving room behind the fusuma (dim lantern light, the loom)
    const F = MM.FUSUMA;
    R(c, F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0, "#3a2a24");
    const gl = c.createRadialGradient(F.x0 + 50, F.y0 + 40, 2, F.x0 + 50, F.y0 + 40, 60);
    gl.addColorStop(0, "rgba(255,214,150,0.35)"); gl.addColorStop(1, "rgba(255,214,150,0)");
    c.fillStyle = gl; c.fillRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0);
    const lx = F.x0 + 14;
    R(c, lx, F.y0 + 22, 3, 74, "#7a5236"); R(c, lx + 44, F.y0 + 22, 3, 74, "#7a5236"); R(c, lx, F.y0 + 22, 47, 3, "#7a5236"); R(c, lx - 2, F.y0 + 66, 51, 3, "#7a5236");
    for (let k = 0; k < 10; k++) R(c, lx + 5 + k * 4, F.y0 + 25, 1, 41, "#e9e2d6");
    const cloth = Math.min(1, (state.cloth || 0));
    R(c, lx + 4, F.y0 + 44, 40, Math.round(22 * cloth), "#fbfaf6");
    for (let k = 0; k < Math.round(22 * cloth); k += 4) R(c, lx + 4, F.y0 + 44 + k, 40, 1, "#e6e2da");
    R(c, lx + 20, F.y0 + 36 + Math.round(Math.sin(t * 8) * 2 * (state.weaving ? 1 : 0)), 12, 3, "#a87a4e");
  };
  /** fusuma panels: drawn after the people in the weaving room, before the people in the main room */
  MM.drawFusuma = function drawFusuma(c, t, state) {
    const F = MM.FUSUMA;
    const pw = (F.x1 - F.x0) / 2;
    const open = state.fusumaOpen || 0;
    const panels = [[F.x0 - open * (pw - 3), 0], [F.x0 + pw - open * pw * 1.9, 1]];
    c.save(); c.beginPath(); c.rect(F.x0 - 2, F.y0, F.x1 - F.x0 + 4, F.y1 - F.y0); c.clip();
    for (const [x, i] of panels) {
      R(c, x, F.y0, pw, F.y1 - F.y0, "#efe2c2");
      R(c, x, F.y0, pw, 3, "#3e2a1c"); R(c, x, F.y1 - 3, pw, 3, "#3e2a1c"); R(c, x, F.y0, 2, F.y1 - F.y0, "#3e2a1c"); R(c, x + pw - 2, F.y0, 2, F.y1 - F.y0, "#3e2a1c");
      // painted pine and mountains
      for (let k = 0; k < 14; k++) R(c, x + 6 + k * 2, F.y1 - 30 - Math.round(Math.sin(k * 0.6 + i) * 6), 2, 8, "#b9c6a6");
      disc(c, x + pw * 0.55, F.y0 + 30, 7, "#9fb38c", 3); disc(c, x + pw * 0.45, F.y0 + 36, 8, "#8aa37a", 3); R(c, x + pw * 0.5 - 1, F.y0 + 36, 2, 12, "#6a5040");
      disc(c, x + (i ? 6 : pw - 6), F.y0 + 52, 2.5, "#3e2a1c");
    }
    c.restore();
    R(c, F.x0 - 3, F.y0 - 3, F.x1 - F.x0 + 6, 3, "#3e2a1c");
  };
  MM.drawHearth = function drawHearth(c, t, state) {
    // floor boards, the irori, the hanging pot, the fire
    R(c, 0, 161, W, 39, "#7a5638");
    for (let y = 166; y < 200; y += 7) R(c, 0, y, W, 1, "#6a4a30");
    for (let x = 8; x < W; x += 37) R(c, x, 161, 1, 39, "#6a4a30");
    R(c, 118, 168, 84, 22, "#4a3020"); R(c, 122, 171, 76, 16, "#6e655c"); R(c, 124, 173, 72, 12, "#7d746a");
    R(c, 159, 0, 2, 150, "#3a2a1c"); R(c, 154, 120, 12, 2, "#3a2a1c");
    disc(c, 160, 152, 12, "#23201f", 8); R(c, 148, 145, 24, 3, "#3a3634"); R(c, 150, 158, 2, 2, "#5a5654");
    const fl = (k) => 0.75 + 0.25 * Math.sin(t * 13 + k * 2.1) * Math.sin(t * 7.3 + k);
    for (let k = 0; k < 5; k++) {
      const fx = 146 + k * 7, h = (8 + (k % 2) * 5) * fl(k);
      disc(c, fx, 178 - h / 2, 3.2, "#ff7a1a", h / 2);
      disc(c, fx, 179 - h / 3, 2, "#ffc040", h / 3);
      disc(c, fx, 180, 1.2, "#fff0a0", 1.6);
    }
    for (let k = 0; k < 4; k++) R(c, 144 + k * 9, 181, 8, 2, "#3a2618");
  };
  MM.houseLight = function houseLight(c, t) {
    c.save();
    c.globalCompositeOperation = "multiply";
    c.fillStyle = "#8a7aa0";
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = "lighter";
    const k = 0.85 + 0.15 * Math.sin(t * 11) * Math.sin(t * 5.3);
    const g = c.createRadialGradient(160, 170, 4, 160, 165, 150);
    g.addColorStop(0, `rgba(255,170,80,${0.5 * k})`); g.addColorStop(0.4, `rgba(255,140,60,${0.22 * k})`); g.addColorStop(1, "rgba(255,120,40,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.restore();
  };

  // ------------------------------------------------------------------------------------ the stage
  MM.drawStageSet = function drawStageSet(c, t) {
    R(c, 0, 0, W, H, "#1c1424");
    const g = c.createRadialGradient(160, 120, 10, 160, 130, 150);
    g.addColorStop(0, "rgba(255,236,190,0.35)"); g.addColorStop(1, "rgba(255,236,190,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    R(c, 0, 160, W, 40, "#8a5a34");
    for (let y = 166; y < 200; y += 8) R(c, 0, y, W, 1, "#6e4626");
    R(c, 0, 160, W, 2, "#b07a48");
  };
  /** red velvet curtains: open 0 = closed, 1 = fully open; drawn over any set */
  MM.drawCurtains = function drawCurtains(c, t, open) {
    const half = W / 2;
    const cover = half * (1 - open) + 22;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? 0 : W - cover;
      for (let x = 0; x < cover; x++) {
        const fold = Math.sin((x / 7) * Math.PI + (side < 0 ? 0 : 1));
        const col = fold > 0.55 ? "#d23a48" : fold > -0.3 ? "#b52a3a" : "#8e1e2e";
        R(c, x0 + x, 0, 1, H, col);
      }
      R(c, side < 0 ? cover - 2 : W - cover, 0, 2, H, "#6e1424");
    }
    // valance with gold trim and tassels
    for (let x = 0; x < W; x++) R(c, x, 0, 1, 20 + Math.round(3 * Math.abs(Math.sin((x / 40) * Math.PI))), Math.sin((x / 6) * Math.PI) > 0 ? "#c22f3e" : "#a52434");
    for (let x = 0; x < W; x += 2) R(c, x, 22 + Math.round(3 * Math.abs(Math.sin((x / 40) * Math.PI))), 2, 2, "#f2c14e");
    for (let x = 20; x < W; x += 40) { R(c, x, 24, 2, 6, "#f2c14e"); disc(c, x + 1, 31, 2, "#e0a830"); }
  };
})();
