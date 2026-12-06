/*
 * A code-drawn pixel world with parallax layers, ambient life and a time of day that can change
 * mid-scene (day -> sunset -> night). Everything snaps to whole pixels of the 320x200 frame and is a
 * pure function of (camera, time, tod), so recordings are deterministic.
 *
 * Layers (parallax factor): sky 0, clouds 0.06, far ridge 0.12 (with a snowy peak), second ridge 0.22,
 * village hills 0.4 (trees, houses with lit windows, a torii), paddies 0.65, path 1.0 (the stage the
 * mascots walk on, the kaki tree), foreground grass 1.3.
 */
(function () {
  "use strict";
  const MM = (window.MM = window.MM || {});
  const W = 320, H = 200;

  // ---------------------------------------------------------------------------------- utilities
  const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgbToHex = (r, g, b) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  function mix(a, b, k) {
    const A = hexToRgb(a), B = hexToRgb(b);
    return rgbToHex(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k);
  }
  MM.mix = mix;
  function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  MM.hash = hash;
  const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  MM.R = R;
  /** Filled pixel disc (scanline spans, no anti-aliasing). */
  function disc(c, cx, cy, r, col, ry) {
    ry = ry ?? r;
    c.fillStyle = col;
    const y0 = Math.ceil(cy - ry - 0.5), y1 = Math.floor(cy + ry - 0.5);
    for (let y = y0; y <= y1; y++) {
      const dy = (y + 0.5 - cy) / ry;
      const w = r * Math.sqrt(Math.max(0, 1 - dy * dy));
      const xa = Math.round(cx - w), xb = Math.round(cx + w);
      if (xb > xa) c.fillRect(xa, y, xb - xa, 1);
    }
  }
  MM.disc = disc;
  /** soft oval contact shadow: a darker core inside a lighter oval, shrinking while the body is in the air */
  MM.groundShadow = function groundShadow(c, x, y, h, z = 0, col = "rgba(58,38,32,0.2)") {
    const k = 1 - Math.min(0.55, z / 110);
    const rx = h * 0.36 * k, ry = Math.max(1.2, h * 0.045) * k;
    disc(c, x, y - ry * 0.4, rx, col, ry);
    disc(c, x, y - ry * 0.4, rx * 0.66, col, ry * 0.7);
  };
  /** landing / running dust: little clouds rolling out to both sides */
  MM.dustPuffs = function dustPuffs(list, x, y, n, s, colors, world) {
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, k = Math.floor(i / 2);
      list.push({ k: "dust", x: x + side * (3 + k * 3) * s, y: y - 1 - k * 0.5 * s, vx: side * (16 + k * 8) * s, vy: -(4 + k * 3) * s, age: -k * 0.03, life: 0.5 + k * 0.06, world, s: s * (1 - k * 0.15), ...colors });
    }
  };

  // ---------------------------------------------------------------------------------- palettes
  const PAL = {
    day: {
      sky: ["#6fc0ee", "#8acdf2", "#a6dbf4", "#c2e7f4", "#dcf1ef"], sun: "#fff4c2", cloud: "#ffffff", cloudD: "#d6e8f4",
      far: "#a3c6de", farL: "#bcd6e6", snow: "#f5f9fc", ridge: "#86b6b4", ridgeD: "#76a7a6",
      hill: "#8cc46a", hillD: "#73ad57", tree: "#5aa64a", treeD: "#3f8540", treeL: "#80c55c", trunk: "#7a5236",
      wall: "#f4ecdb", wallD: "#d9cdb6", roof: "#566180", roofL: "#7480a0", win: "#6b7894", torii: "#e2483d", toriiD: "#a8322c",
      paddy: "#a8d46c", paddyD: "#8fc257", water: "#9ed6e8", waterL: "#e4f6fb",
      grass: "#7dbd52", grassD: "#5c9b3f", grassL: "#a3d873", path: "#e8c58e", pathD: "#cfa56e", pathL: "#f3d9a8", stone: "#b9a58a",
      kakiLeaf: "#4f9a46", kakiLeafD: "#367a3a", kakiLeafL: "#73b85a", kaki: "#ff8a2a", kakiD: "#d9621c", bark: "#6f4a30", barkD: "#523422",
      flower: "#fff3f6", flower2: "#ffd34d", petal: "#ffc1d3",
      shade: "rgba(0,0,0,0)",
    },
    sunset: {
      sky: ["#5d6fb4", "#9a78b8", "#e08aa0", "#f6a878", "#fbcf86"], sun: "#ffdf8a", cloud: "#ffd3b0", cloudD: "#d98a8a",
      far: "#9a86a8", farL: "#b89cb0", snow: "#ffd9c8", ridge: "#86839c", ridgeD: "#76738c",
      hill: "#8a9a5a", hillD: "#728448", tree: "#5e7c44", treeD: "#465f36", treeL: "#7c9654", trunk: "#5e3f2c",
      wall: "#f4d6b8", wallD: "#d4ac90", roof: "#4c4866", roofL: "#686284", win: "#ffcf6a", torii: "#e2483d", toriiD: "#a8322c",
      paddy: "#a6a85c", paddyD: "#8e9050", water: "#f2b48c", waterL: "#ffe0b8",
      grass: "#7f9c4a", grassD: "#61803d", grassL: "#a3b862", path: "#e2ae80", pathD: "#c48c62", pathL: "#f0c898", stone: "#a88a76",
      kakiLeaf: "#567a3c", kakiLeafD: "#3e5c30", kakiLeafL: "#7a9650", kaki: "#ff8028", kakiD: "#cf5a1c", bark: "#5e3c2a", barkD: "#43291c",
      flower: "#ffe0d6", flower2: "#ffc94a", petal: "#ffb39a",
    },
    night: {
      sky: ["#121a3a", "#18244a", "#1f305a", "#283c68", "#324a74"], sun: "#f6f1d2", cloud: "#4a5884", cloudD: "#36426a",
      far: "#2c3a62", farL: "#38486e", snow: "#a8b4d4", ridge: "#26365a", ridgeD: "#203050",
      hill: "#264a52", hillD: "#1f3e48", tree: "#1d3d44", treeD: "#15303a", treeL: "#2a5258", trunk: "#2a2a34",
      wall: "#5a6488", wallD: "#48506e", roof: "#20243e", roofL: "#2c3252", win: "#ffd36a", torii: "#8a3440", toriiD: "#5e2430",
      paddy: "#284a4c", paddyD: "#20403f", water: "#3a5688", waterL: "#8ea6d8",
      grass: "#24484a", grassD: "#1a3a3e", grassL: "#305a58", path: "#5a5a72", pathD: "#48485e", pathL: "#6c6c86", stone: "#4c4c62",
      kakiLeaf: "#1f4040", kakiLeafD: "#173232", kakiLeafL: "#2a5250", kaki: "#c86a34", kakiD: "#9a4a26", bark: "#2e2a34", barkD: "#221e28",
      flower: "#8a96c0", flower2: "#a89a6a", petal: "#7a86b0",
    },
  };
  let palCache = { key: null, pal: null };
  function palette(tod) {
    const key = Math.round(tod * 100);
    if (palCache.key === key) return palCache.pal;
    const a = tod <= 1 ? PAL.day : PAL.sunset, b = tod <= 1 ? PAL.sunset : PAL.night, k = tod <= 1 ? tod : tod - 1;
    const out = {};
    for (const name in a) {
      if (Array.isArray(a[name])) out[name] = a[name].map((c, i) => mix(c, b[name][i], k));
      else if (a[name].startsWith("#")) out[name] = mix(a[name], b[name], k);
    }
    palCache = { key, pal: out };
    return out;
  }
  MM.palette = palette;

  // ---------------------------------------------------------------------------------- world layout
  const HORIZON = 118;
  const PATH_TOP = 156, FEET = 174;
  MM.FEET = FEET;
  const KAKI_X = 700; // the kaki tree (path layer, world px)
  MM.KAKI_X = KAKI_X;
  const HOUSES = [150, 172, 198, 226, 410, 436, 640, 668, 700]; // village layer (x 0.4)
  const TORII = 320;
  const CLOUDS = [[20, 22, 11], [120, 40, 8], [205, 16, 13], [300, 46, 9], [380, 28, 12]];

  function ridgeY(x) { return 92 + 9 * Math.sin(x * 0.012) + 5 * Math.sin(x * 0.033 + 1.3) + 2.5 * Math.sin(x * 0.081); }
  function ridge2Y(x) { return 104 + 6 * Math.sin(x * 0.019 + 2) + 4 * Math.sin(x * 0.047 + 0.4); }
  function hillY(x) { return 116 + 5 * Math.sin(x * 0.021 + 0.7) + 3 * Math.sin(x * 0.055 + 2.1); }

  // ---------------------------------------------------------------------------------- the kaki tree
  // canopy blobs and fruit spots relative to the trunk base (tree-local px)
  const CANOPY = [[-26, -58, 17], [0, -70, 21], [26, -60, 17], [-14, -44, 15], [14, -46, 16], [-36, -42, 11], [37, -44, 11]];
  const FRUITS = [[-22, -52], [6, -62], [22, -50], [-8, -44], [30, -42], [-30, -38], [12, -72], [-2, -54]];
  MM.FRUITS = FRUITS;

  function drawTree(c, P, x, base, shake, t, fruitsOn) {
    const sx = Math.round(Math.sin(shake * 40) * shake * 4);
    // trunk with two branches
    R(c, x - 5, base - 46, 10, 46, P.bark);
    R(c, x + 2, base - 46, 3, 46, P.barkD);
    R(c, x - 7, base - 3, 14, 3, P.bark);
    for (let i = 0; i < 12; i++) { R(c, x - 5 - i * 0.9 + sx * 0.3, base - 40 - i * 1.6, 3, 2, P.bark); R(c, x + 3 + i * 1.0 + sx * 0.3, base - 42 - i * 1.5, 3, 2, P.bark); }
    // canopy: dark base, mid, light top highlights
    for (const [dx, dy, r] of CANOPY) disc(c, x + dx + sx, base + dy + 2, r + 1, P.kakiLeafD);
    for (const [dx, dy, r] of CANOPY) disc(c, x + dx + sx, base + dy, r, P.kakiLeaf);
    for (const [dx, dy, r] of CANOPY) disc(c, x + dx + sx - r * 0.25, base + dy - r * 0.35, r * 0.5, P.kakiLeafL);
    // leaf texture flecks (deterministic)
    for (let i = 0; i < 70; i++) {
      const a = hash(i * 3.1) * Math.PI * 2, rr = Math.sqrt(hash(i * 7.7)) * 34;
      const fx = x + Math.cos(a) * rr * 1.25 + sx, fy = base - 56 + Math.sin(a) * rr * 0.62;
      R(c, fx, fy, 2, 1, hash(i) > 0.5 ? P.kakiLeafD : P.kakiLeafL);
    }
    // fruits
    FRUITS.forEach(([dx, dy], i) => {
      if (!fruitsOn[i]) return;
      const sw = Math.round(Math.sin(t * 2 + i) * 0.6 + Math.sin(shake * 50 + i) * shake * 2);
      drawKaki(c, P, x + dx + sx + sw, base + dy);
    });
  }
  function drawKaki(c, P, x, y, big) {
    const r = big ? 4.5 : 3;
    disc(c, x, y + 1, r + 1, "#3a2620");
    disc(c, x, y + 1, r, P.kaki);
    disc(c, x + r * 0.35, y + 1 + r * 0.35, r * 0.55, P.kakiD);
    R(c, x - r * 0.45, y + 1 - r * 0.5, big ? 2 : 1, big ? 2 : 1, "#ffd9a8");
    R(c, x - 1, y - r + 0.5, 3, 1, "#3e7a32");
    R(c, x, y - r - 0.5, 1, 1, "#3e7a32");
  }
  MM.drawKaki = (c, x, y, tod, big) => drawKaki(c, palette(tod), x, y, big);

  // ---------------------------------------------------------------------------------- draw (behind)
  // ---------------------------------------------------------------------------------- static layers
  // The ridges, hills, trees, houses, torii, paddies and the path depend on cam and tod only, yet they were a few
  // thousand 1-px fillRects a frame — most of a lesson's draw time (youbi-uta went over check_all's 2.5 ms budget).
  // A layer seen with the same key two frames running is painted once into a canvas of its own and blitted 1:1 while
  // it stays (a tod easing over a scene, or two views of the village one after the other, are drawn as before). The
  // same pixels: opaque fills, the windows' night glow lies on the far ridge's opaque pixels, the blit is at 0,0
  // with no transform, alpha or filter (otherwise drawn straight). The world stays a pure function of its arguments.
  MM.WORLD_LAYERS = true; // false: no layer canvases (tests compare the two)
  const layerCache = new Map(); // slot|key → { cv, cx }, the 4 latest
  const layerSeen = {};
  function newLayer() {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(W, H);
    if (typeof document === "undefined" || !document.createElement) return null;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    return cv;
  }
  function layerOf(slot, key, c, paint) {
    const id = slot + "|" + key;
    const plain = !MM.WORLD_LAYERS || !c.getTransform || !c.getTransform().isIdentity || c.globalAlpha !== 1
      || c.globalCompositeOperation !== "source-over" || (c.filter && c.filter !== "none");
    let L = plain ? null : layerCache.get(id);
    if (!L && !plain && layerSeen[slot] === key) {
      const cv = newLayer();
      const cx = cv && cv.getContext("2d", { willReadFrequently: true }); // the CPU raster the stage buffer uses
      if (cx) {
        paint(cx);
        L = { cv, cx };
        layerCache.set(id, L);
        if (layerCache.size > 4) layerCache.delete(layerCache.keys().next().value);
      }
    }
    layerSeen[slot] = key;
    if (!L) { paint(c); return; }
    layerCache.delete(id); layerCache.set(id, L); // the latest last
    c.drawImage(L.cv, 0, 0);
  }

  MM.drawWorld = function drawWorld(c, cam, t, tod, state) {
    const P = palette(tod);
    // sky bands
    const bands = [0, 30, 56, 78, 98, HORIZON + 6];
    for (let i = 0; i < 5; i++) R(c, 0, bands[i], W, bands[i + 1] - bands[i], P.sky[i]);
    // stars
    if (tod > 1.2) {
      const a = Math.min(1, (tod - 1.2) / 0.6);
      for (let i = 0; i < 46; i++) {
        const sx = hash(i * 1.3) * W, sy = hash(i * 2.9) * 92;
        const tw = Math.sin(t * (1.5 + hash(i) * 2) + i) > 0.2;
        if (hash(i * 5.1) < a && tw) R(c, sx, sy, 1, 1, i % 7 === 0 ? "#ffe9a8" : "#e8eeff");
        if (i % 11 === 0 && tw && hash(i * 5.1) < a) { R(c, sx - 1, sy, 3, 1, "#c8d4ff"); R(c, sx, sy - 1, 1, 3, "#c8d4ff"); }
      }
    }
    // sun / moon
    if (tod < 1.4) {
      const k = Math.min(1, tod);
      const sx = 258 + k * 24, sy = 30 + k * 46, r = 9 + k * 5;
      disc(c, sx, sy, r + 3, mix(P.sky[1], P.sun, 0.35));
      disc(c, sx, sy, r, P.sun);
    }
    const fullMoon = tod > 1.3 && state && state.fullMoon; // 十五夜 (お月見): drawn after the clouds, below
    if (tod > 1.3 && !fullMoon) {
      const mx = 62, my = 30;
      disc(c, mx, my, 8, "#f8f2d0");
      disc(c, mx + 4, my - 2, 7, P.sky[0]);
    }
    // clouds (drift)
    CLOUDS.forEach(([x0, y, r], i) => {
      const span = W + 90;
      let x = ((x0 + t * (2 + i * 0.6) - cam * 0.06) % span + span) % span - 45;
      cloud(c, P, x, y, r);
    });
    if (fullMoon) { // in front of the drifting clouds so it always reads as a full moon, with a soft halo
      const mx = 62, my = 34, a = Math.min(1, (tod - 1.3) / 0.4);
      const g = c.createRadialGradient(mx, my, 0, mx, my, 30);
      g.addColorStop(0, `rgba(255,244,200,${0.35 * a})`); g.addColorStop(1, "rgba(255,244,200,0)");
      c.fillStyle = g; c.fillRect(mx - 30, my - 30, 60, 60);
      disc(c, mx, my, 10, mix(P.sky[1], "#fbf3cf", a));
      disc(c, mx + 2, my + 2, 8, mix(P.sky[1], "#f6ebc0", a));
    }
    // a small flock crossing the sky now and then (day / sunset)
    if (tod < 1.5) {
      const span = 26;
      const ph = (t % span) / span;
      const bx = -20 + ph * (W + 60) - cam * 0.05 % 40, by = 46 + Math.sin(t * 0.7) * 6;
      for (let i = 0; i < 5; i++) {
        const x = Math.round(bx - i * 9 - (i % 2) * 3), y = Math.round(by + Math.abs(i - 2) * 4 + (i % 2) * 2);
        const up = Math.sin(t * 9 + i) > 0;
        c.fillStyle = mix(P.sky[1], "#2c3550", 0.75);
        if (up) { c.fillRect(x - 2, y - 1, 1, 1); c.fillRect(x - 1, y, 1, 1); c.fillRect(x, y, 1, 1); c.fillRect(x + 1, y - 1, 1, 1); }
        else { c.fillRect(x - 2, y, 2, 1); c.fillRect(x, y, 2, 1); c.fillRect(x - 1, y + 1, 1, 1); }
      }
    }
    // the static layers (cam and tod only) come from a layer canvas while they stay: see layerOf
    const pcam = cam * 0.65, lkey = cam + "|" + tod;
    layerOf("back", lkey, c, (c) => {
      // far ridge + snowy peak
      for (let x = 0; x < W; x++) {
        const wx = x + cam * 0.12;
        let y = ridgeY(wx);
        const pk = 180 - Math.abs(wx - 230) * 0.62; // the peak
        const peakY = 118 - Math.max(0, pk) * 0.42;
        y = Math.min(y, peakY);
        R(c, x, y, 1, HORIZON + 8 - y, P.far);
        const snowLine = 66 + Math.round(5 * hash(Math.floor(wx / 3)) + 3 * Math.sin(wx * 0.21));
        if (y < snowLine) R(c, x, y, 1, snowLine - y, P.snow);
        else R(c, x, y, 1, 1, P.farL);
      }
      // second ridge
      for (let x = 0; x < W; x++) { const wx = x + cam * 0.22; const y = ridge2Y(wx); R(c, x, y, 1, HORIZON + 10 - y, P.ridge); R(c, x, y + 4 + 2 * Math.sin(wx * 0.3), 1, 2, P.ridgeD); }
      // village hills (0.4): hill body, trees, houses, torii
      const vcam = cam * 0.4;
      for (let x = 0; x < W; x++) { const y = hillY(x + vcam); R(c, x, y, 1, 140 - y, P.hill); R(c, x, y, 1, 1, P.grassL); }
      for (let i = -2; i < 70; i++) {
        const wx = i * 19 + hash(i) * 10;
        const x = wx - vcam;
        if (x < -16 || x > W + 16) continue;
        if (HOUSES.some((h) => Math.abs(h - wx) < 16)) continue;
        const y = hillY(wx);
        const r = 5 + hash(i * 3.3) * 4;
        R(c, x - 1, y - 3, 2, 5, P.trunk);
        disc(c, x, y - r - 1, r + 1, P.treeD);
        disc(c, x, y - r - 2, r, P.tree);
        disc(c, x - r * 0.3, y - r * 1.4, r * 0.45, P.treeL);
      }
      for (const hx of HOUSES) house(c, P, hx - vcam, hillY(hx) + 6, tod, hx);
      torii(c, P, TORII - vcam, hillY(TORII) + 8);
      // paddies (0.65): the water, the dykes
      R(c, 0, 132, W, PATH_TOP - 132, P.paddy);
      for (let row = 0; row < 4; row++) {
        const y = 134 + row * 6;
        for (let x = 0; x < W; x++) {
          const wx = x + pcam;
          if (((wx + row * 7) % 46) < 2) R(c, x, y - 1, 1, 6, P.paddyD); // dykes
        }
        R(c, 0, y + 3, W, 1, P.paddyD);
      }
    });
    // water glints (live; no dyke of the next row reaches a row's glints: y + 1 < its y + 5)
    for (let row = 0; row < 4; row++) {
      const y = 134 + row * 6;
      for (let k = 0; k < 9; k++) {
        const gx = ((hash(row * 13 + k) * 600 - pcam + t * 3) % (W + 40) + W + 40) % (W + 40) - 20;
        if (Math.sin(t * 3 + k + row) > 0.1) R(c, gx, y + 1, 3, 1, P.waterL);
      }
    }
    layerOf("path", lkey, c, (c) => {
      // path layer (1.0): grass verge, dirt path, pebbles, tree
      R(c, 0, PATH_TOP - 6, W, 8, P.grass);
      for (let x = 0; x < W; x++) { const wx = x + cam; const h = 2 + Math.round(2 * Math.sin(wx * 0.7) * Math.sin(wx * 0.13)); R(c, x, PATH_TOP - 6 - h, 1, h, P.grass); }
      R(c, 0, PATH_TOP + 2, W, H - PATH_TOP, P.path);
      R(c, 0, PATH_TOP + 2, W, 2, P.pathD);
      for (let x = 0; x < W; x += 1) { const wx = x + cam; if (Math.sin(wx * 0.37) > 0.8) R(c, x, PATH_TOP + 4, 1, 1, P.pathD); }
      for (let i = 0; i < 60; i++) {
        const wx = i * 23 + hash(i * 9) * 20, x = wx - cam;
        if (x < -4 || x > W + 4) continue;
        const y = PATH_TOP + 8 + hash(i * 4.4) * 26;
        R(c, x, y, 3, 2, P.stone); R(c, x, y, 2, 1, P.pathL);
      }
      R(c, 0, 188, W, 12, P.grass);
      for (let x = 0; x < W; x++) { const wx = x + cam; if (hash(Math.floor(wx)) > 0.6) R(c, x, 186, 1, 2, P.grass); }
      // flowers on the verge
      for (let i = 0; i < 80; i++) {
        const wx = i * 13 + hash(i * 2.2) * 9, x = wx - cam;
        if (x < -3 || x > W + 3) continue;
        const y = PATH_TOP - 4 - hash(i * 7) * 5;
        const col = hash(i * 1.9) > 0.5 ? P.flower : P.flower2;
        R(c, x, y, 1, 1, col); R(c, x - 1, y + 1, 3, 1, col); R(c, x, y + 2, 1, 1, col); R(c, x, y + 1, 1, 1, "#ffcf3a");
      }
    });
    // butterflies fluttering over the flowers (day)
    if (tod < 1.2) {
      for (let i = 0; i < 4; i++) {
        const home = i * 260 + 120;
        const bx = home + Math.sin(t * 0.6 + i * 2) * 40 - cam, by = PATH_TOP - 18 + Math.sin(t * 1.7 + i) * 8;
        if (bx < -4 || bx > W + 4) continue;
        const open = Math.sin(t * 16 + i * 3) > 0;
        const col = i % 2 ? "#ffffff" : "#ffd84a";
        c.fillStyle = col;
        if (open) { c.fillRect(Math.round(bx) - 2, Math.round(by) - 1, 2, 2); c.fillRect(Math.round(bx) + 1, Math.round(by) - 1, 2, 2); }
        else { c.fillRect(Math.round(bx) - 1, Math.round(by) - 2, 1, 2); c.fillRect(Math.round(bx) + 1, Math.round(by) - 2, 1, 2); }
        c.fillStyle = "#3a2620"; c.fillRect(Math.round(bx), Math.round(by) - 1, 1, 2);
      }
    }
    if (state && state.matsuri) drawMatsuri(c, P, cam, t, tod); // behind the kaki tree and the signpost
    // the kaki tree
    const tx = KAKI_X - cam;
    if (tx > -60 && tx < W + 60) {
      disc(c, tx, PATH_TOP + 2, 34, mix(P.path, "#000000", 0.12), 4);
      drawTree(c, P, tx, PATH_TOP + 2, state.shake || 0, t, state.fruitsOn || []);
    }
    // a wooden signpost near the start
    const sp = 70 - cam;
    if (sp > -20 && sp < W + 20) {
      R(c, sp, PATH_TOP - 18, 2, 20, P.bark);
      R(c, sp - 9, PATH_TOP - 20, 20, 8, P.wall); R(c, sp - 9, PATH_TOP - 20, 20, 1, P.wallD); R(c, sp - 9, PATH_TOP - 13, 20, 1, P.wallD);
      R(c, sp - 6, PATH_TOP - 17, 3, 2, P.roof); R(c, sp - 1, PATH_TOP - 17, 3, 2, P.roof); R(c, sp + 4, PATH_TOP - 17, 3, 2, P.roof);
    }
  };

  // ---------------------------------------------------------------------------------- 夏祭り (the matsuri knob)
  // yatai stalls on the back edge of the path (path layer, world px) and strings of chōchin lanterns between poles;
  // low enough (stalls 126…158, lanterns ≤ 104) to leave the torii, the houses and the mountain in sight
  const YATAI = [[250, 2], [345, 3], [440, 0], [535, 1], [615, 2], [800, 3]]; // [world x, goods: 0 りんごあめ, 1 わたあめ, 2 お面, 3 たこ焼き]
  const POLES = [200, 395, 590, 785];
  MM.YATAI = YATAI;
  const AWNING = [["#d8343a", "#f4ece0"], ["#2f6fb8", "#f4ece0"], ["#d8343a", "#f4ece0"], ["#e07a1c", "#f8eed8"]];
  function drawYatai(c, P, x, goods, t, night) {
    if (x < -30 || x > W + 30) return;
    const base = PATH_TOP + 2, top = PATH_TOP - 30, w = 44, l = Math.round(x - w / 2);
    const wood = night ? "#6a4a3a" : "#9a6a44", woodD = night ? "#4a3228" : "#6e4a30";
    // posts, the back wall, the counter
    R(c, l + 2, top + 6, 2, base - top - 6, woodD); R(c, l + w - 4, top + 6, 2, base - top - 6, woodD);
    R(c, l + 4, top + 7, w - 8, 15, night ? "#3a2a30" : "#5a4038");
    // the goods on the shelf
    for (let k = 0; k < 5; k++) {
      const gx = l + 8 + k * 7, gy = top + 15;
      if (goods === 0) { R(c, gx + 1, gy - 1, 1, 6, "#e8d8b0"); disc(c, gx + 1.5, gy - 2, 2.5, "#e0262e"); R(c, gx, gy - 4, 1, 1, "#ff9a9a"); } // りんごあめ
      else if (goods === 1) { R(c, gx + 1, gy, 1, 5, "#e8d8b0"); disc(c, gx + 1.5, gy - 2, 3, k % 2 ? "#ffd0e8" : "#f8f0ff"); } // わたあめ
      else if (goods === 2) { disc(c, gx + 2, gy, 3, k % 2 ? "#f4e8d0" : "#ffd8a0"); R(c, gx + 1, gy - 1, 1, 1, "#2a1a14"); R(c, gx + 3, gy - 1, 1, 1, "#2a1a14"); } // お面
      else { R(c, gx, gy - 2, 5, 3, "#d8a040"); R(c, gx, gy - 3, 5, 1, "#f0c870"); } // たこ焼き boxes
    }
    R(c, l, base - 14, w, 12, wood); R(c, l, base - 14, w, 2, night ? "#8a6650" : "#c08a5a"); R(c, l, base - 3, w, 1, woodD);
    for (let k = l + 5; k < l + w - 2; k += 9) R(c, k, base - 11, 1, 8, woodD);
    if (goods === 0 || goods === 3) { R(c, l + 14, base - 21, 16, 7, "#3a7ac8"); R(c, l + 15, base - 20, 14, 2, "#7ab8f0"); } // a tub / the hotplate
    // the striped awning with a scalloped edge, and its noren
    const [a, b] = AWNING[goods % AWNING.length];
    for (let k = 0; k < w + 4; k++) {
      const col = Math.floor(k / 4) % 2 ? b : a;
      R(c, l - 2 + k, top, 1, 6, col);
      if (k % 4 !== 3) R(c, l - 2 + k, top + 6, 1, (k % 4 === 1 || k % 4 === 2) ? 2 : 1, col);
    }
    R(c, l - 2, top - 1, w + 4, 1, night ? "#2a2030" : "#5a3a30");
    R(c, l + 12, top + 7, 20, 5, a === "#2f6fb8" ? "#f4ece0" : "#2a3a6a");
    R(c, l + 21, top + 8, 2, 3, a === "#2f6fb8" ? "#2f6fb8" : "#f4ece0");
    // a bulb under the awning: a soft warm pool at night (a gradient, never dots)
    const bx = l + w / 2, by = top + 9, flick = 0.85 + 0.15 * Math.sin(t * 7 + x);
    if (night > 0) {
      const g = c.createRadialGradient(bx, by + 6, 0, bx, by + 6, 30);
      g.addColorStop(0, `rgba(255,214,140,${0.42 * night * flick})`); g.addColorStop(1, "rgba(255,214,140,0)");
      c.fillStyle = g; c.fillRect(bx - 30, by - 24, 60, 60);
    }
    R(c, bx - 1, by - 1, 2, 2, night ? "#fff2c0" : "#f0e0b0");
  }
  function chochin(c, x, y, i, t, night) {
    const sw = Math.round(Math.sin(t * 1.8 + i * 0.9) * 0.6);
    const cx = Math.round(x) + sw, cy = Math.round(y);
    const body = i % 3 === 2 ? "#f4ece0" : "#e0303a";
    R(c, cx, cy - 2, 1, 2, "#2a1a14");
    if (night > 0) {
      const g = c.createRadialGradient(cx + 0.5, cy + 3, 0, cx + 0.5, cy + 3, 9);
      g.addColorStop(0, `rgba(255,170,90,${0.5 * night})`); g.addColorStop(1, "rgba(255,170,90,0)");
      c.fillStyle = g; c.fillRect(cx - 9, cy - 6, 19, 19);
    }
    R(c, cx - 1, cy, 3, 1, "#2a1a14");
    R(c, cx - 2, cy + 1, 5, 5, night > 0.5 ? (i % 3 === 2 ? "#fff6d8" : "#ff6a50") : body);
    R(c, cx - 2, cy + 3, 5, 1, night > 0.5 ? "#ffd8a0" : (i % 3 === 2 ? "#d8c8b0" : "#a81e26"));
    R(c, cx - 1, cy + 6, 3, 1, "#2a1a14");
  }
  function drawMatsuri(c, P, cam, t, tod) {
    const night = Math.max(0, Math.min(1, (tod - 0.9) / 0.6));
    for (const [wx, goods] of YATAI) drawYatai(c, P, wx - cam, goods, t, night);
    // lantern strings: a cord sagging between poles, a chōchin every 13 px
    for (let i = 0; i < POLES.length; i++) {
      const px = POLES[i] - cam;
      if (px > -10 && px < W + 10) { R(c, px - 1, 86, 2, PATH_TOP - 86, P.bark); R(c, px - 2, 85, 4, 2, P.bark); }
      if (i === POLES.length - 1) break;
      const qx = POLES[i + 1] - cam;
      if (qx < -10 || px > W + 10) continue;
      let n = 0;
      for (let x = Math.ceil(px + 1); x < qx; x++) {
        const k = (x - px) / (qx - px), y = 87 + 9 * 4 * k * (1 - k);
        if (x >= 0 && x < W) R(c, x, Math.round(y), 1, 1, "#3a2a24");
      }
      for (let x = px + 8; x < qx - 4; x += 13, n++) {
        const k = (x - px) / (qx - px);
        if (x > -8 && x < W + 8) chochin(c, x, 88 + 9 * 4 * k * (1 - k), i * 20 + n, t, night);
      }
    }
  }

  function cloud(c, P, x, y, r) {
    disc(c, x, y + 2, r * 1.6, P.cloudD, r * 0.65);
    disc(c, x - r * 0.9, y + 1, r * 0.75, P.cloud);
    disc(c, x, y - r * 0.25, r, P.cloud);
    disc(c, x + r * 0.95, y + 1, r * 0.7, P.cloud);
    R(c, x - r * 1.5, y + 1, r * 3, Math.max(2, r * 0.45), P.cloud);
  }

  function house(c, P, x, y, tod, seed) {
    if (x < -24 || x > W + 24) return;
    const w = 16 + Math.round(hash(seed) * 4);
    R(c, x - w / 2, y - 9, w, 9, P.wall);
    R(c, x - w / 2, y - 2, w, 2, P.wallD);
    // kawara roof with curved eaves
    R(c, x - w / 2 - 3, y - 12, w + 6, 3, P.roof);
    R(c, x - w / 2 - 4, y - 10, 2, 1, P.roof); R(c, x + w / 2 + 2, y - 10, 2, 1, P.roof);
    R(c, x - w / 2 + 1, y - 16, w - 2, 4, P.roof);
    R(c, x - w / 2 + 3, y - 17, w - 6, 1, P.roofL);
    for (let k = x - w / 2 - 2; k < x + w / 2 + 2; k += 3) R(c, k, y - 12, 1, 1, P.roofL);
    const lit = tod > 1.15;
    const wc = lit ? P.win : P.win;
    R(c, x - w / 2 + 3, y - 7, 3, 3, wc); R(c, x + w / 2 - 6, y - 7, 3, 3, wc);
    if (lit && Math.sin(seed) > -0.6) {
      c.fillStyle = "rgba(255,200,90,0.16)";
      c.fillRect(Math.round(x - w / 2 - 2), Math.round(y - 11), w + 4, 12);
    }
  }
  function torii(c, P, x, y) {
    if (x < -20 || x > W + 20) return;
    R(c, x - 7, y - 14, 2, 14, P.torii); R(c, x + 5, y - 14, 2, 14, P.torii);
    R(c, x - 10, y - 16, 20, 2, P.torii); R(c, x - 11, y - 17, 22, 1, P.toriiD); R(c, x - 8, y - 12, 16, 1, P.torii);
  }

  // ---------------------------------------------------------------------------------- foreground
  MM.drawForeground = function drawForeground(c, cam, t, tod) {
    const P = palette(tod);
    const fcam = cam * 1.3;
    for (let x = -2; x < W + 2; x += 2) {
      const wx = x + fcam;
      const h = 4 + Math.floor(hash(Math.floor(wx / 2)) * 6);
      const sway = Math.round(Math.sin(t * 2.2 + wx * 0.08) * 1.4);
      c.fillStyle = hash(Math.floor(wx / 2) * 3.7) > 0.5 ? P.grassD : P.grass;
      // the blade's pixels k = 0…h-1 at x + round(sway·k/h), H-k-1: a run of the same offset is one rect (same pixels)
      for (let k = 0; k < h;) {
        const dx = Math.round((sway * k) / h);
        let k1 = k + 1;
        while (k1 < h && Math.round((sway * k1) / h) === dx) k1++;
        c.fillRect(x + dx, H - k1, 1, k1 - k);
        k = k1;
      }
    }
    // big leaf clumps passing in front (every ~170 px)
    for (let i = 0; i < 12; i++) {
      const wx = i * 170 + 60;
      const x = wx - fcam;
      if (x < -30 || x > W + 30) continue;
      const sway = Math.sin(t * 1.6 + i) * 1.5;
      disc(c, x + sway, H + 2, 14, P.grassD, 9);
      disc(c, x + 8 + sway, H + 1, 9, P.grass, 7);
    }
  };

  // ---------------------------------------------------------------------------------- close-up set
  MM.drawCloseup = function drawCloseup(c, t, tod) {
    const P = palette(tod);
    const bands = [0, 34, 64, 92, 120, 150];
    for (let i = 0; i < 5; i++) R(c, 0, bands[i], W, bands[i + 1] - bands[i], P.sky[i]);
    cloud(c, P, ((40 + t * 4) % 380) - 30, 30, 18);
    cloud(c, P, ((230 + t * 3) % 380) - 30, 52, 13);
    for (let x = 0; x < W; x++) { const y = 112 + 10 * Math.sin(x * 0.015 + 1) + 4 * Math.sin(x * 0.05); R(c, x, y, 1, 200 - y, P.hill); }
    // soft bushes (big round shapes)
    for (let i = 0; i < 9; i++) {
      const x = i * 42 + hash(i) * 14 - 10, y = 150 + hash(i * 2) * 8, r = 22 + hash(i * 3) * 10;
      disc(c, x, y + 2, r, P.treeD);
      disc(c, x, y, r, P.tree);
      disc(c, x - r * 0.3, y - r * 0.4, r * 0.4, P.treeL);
    }
    R(c, 0, 172, W, 28, P.grass);
    R(c, 0, 172, W, 2, P.grassL);
    // kaki branches framing the top corners (diagonal branch, leaf clusters, one fruit)
    for (const side of [-1, 1]) {
      const sway = Math.sin(t * 1.4 + side) * 1.2;
      for (let k = 0; k < 40; k++) { const bx = side < 0 ? k * 1.6 : W - k * 1.6; R(c, bx, -2 + k * 0.55 + sway * k / 40, 3, 3, P.bark); }
      const clusters = [[10, 4, 13], [32, 12, 12], [52, 20, 10], [20, 22, 9], [64, 30, 8]];
      clusters.forEach(([dx, dy, r], i) => {
        const lx = (side < 0 ? dx : W - dx) + sway, ly = dy + sway * 0.5;
        disc(c, lx, ly + 2, r, P.kakiLeafD, r * 0.75);
        disc(c, lx, ly, r, P.kakiLeaf, r * 0.7);
        disc(c, lx - r * 0.3, ly - r * 0.25, r * 0.4, P.kakiLeafL, r * 0.3);
      });
      drawKaki(c, P, (side < 0 ? 40 : W - 40) + sway, 26, true);
    }
  };
  MM.HORIZON = HORIZON;
  MM.PATH_TOP = PATH_TOP;
})();
