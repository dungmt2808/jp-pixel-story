/*
 * Tiny GIF89a encoder for pixel art (the studio's preview export): one global palette for all frames,
 * index 0 = transparent, LZW as in omggif. Pixel-art frames have few colours; above 255 the colours are
 * merged by dropping low bits until they fit.
 *   const bytes = MM.encodeGif([imageData, ...], { fps: 12, scale: 3 });
 */
(function () {
  "use strict";
  const MM = (window.MM = window.MM || {});

  function lzw(index, minSize, out) {
    const clear = 1 << minSize, eoi = clear + 1;
    let size = minSize + 1, next = eoi + 1, table = new Map();
    let cur = 0, shift = 0;
    const bytes = [];
    const emit = (code) => {
      cur |= code << shift; shift += size;
      while (shift >= 8) { bytes.push(cur & 255); cur >>>= 8; shift -= 8; }
    };
    emit(clear);
    let prefix = index[0];
    for (let i = 1; i < index.length; i++) {
      const k = index[i], key = (prefix << 8) | k, code = table.get(key);
      if (code !== undefined) { prefix = code; continue; }
      emit(prefix);
      if (next === 4096) { emit(clear); next = eoi + 1; size = minSize + 1; table = new Map(); }
      else { if (next >= 1 << size) size++; table.set(key, next++); }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (shift > 0) bytes.push(cur & 255);
    out.push(minSize);
    for (let i = 0; i < bytes.length; i += 255) { const n = Math.min(255, bytes.length - i); out.push(n); for (let j = 0; j < n; j++) out.push(bytes[i + j]); }
    out.push(0);
  }

  /** frames: ImageData[] (same size). opts: fps, scale (nearest-neighbour upscaling), loop (default forever) */
  MM.encodeGif = function encodeGif(frames, opts = {}) {
    const k = Math.max(1, Math.floor(opts.scale || 1));
    const w = frames[0].width, h = frames[0].height, W = w * k, H = h * k;
    // palette (index 0 transparent)
    let drop = 0, map;
    for (;;) {
      map = new Map();
      const mask = (0xff << drop) & 0xff;
      for (const f of frames) {
        const d = f.data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 128) continue;
          const key = ((d[i] & mask) << 16) | ((d[i + 1] & mask) << 8) | (d[i + 2] & mask);
          if (!map.has(key)) map.set(key, [d[i], d[i + 1], d[i + 2]]);
        }
        if (map.size > 255) break;
      }
      if (map.size <= 255) break;
      drop++;
    }
    const mask = (0xff << drop) & 0xff;
    const keys = [...map.keys()];
    const indexOf = new Map(keys.map((key, i) => [key, i + 1]));
    const bits = Math.max(2, Math.ceil(Math.log2(keys.length + 1)));
    const out = [];
    const u16 = (v) => out.push(v & 255, (v >> 8) & 255);
    for (const ch of "GIF89a") out.push(ch.charCodeAt(0));
    u16(W); u16(H);
    out.push(0x80 | (7 << 4) | (bits - 1), 0, 0);
    for (let i = 0; i < 1 << bits; i++) { const c = i === 0 ? [0, 0, 0] : map.get(keys[i - 1]) || [0, 0, 0]; out.push(c[0], c[1], c[2]); }
    out.push(0x21, 0xff, 11); for (const ch of "NETSCAPE2.0") out.push(ch.charCodeAt(0)); out.push(3, 1); u16(opts.loop ?? 0); out.push(0);
    const delay = Math.max(2, Math.round(100 / (opts.fps || 12)));
    for (const f of frames) {
      out.push(0x21, 0xf9, 4, (2 << 2) | 1); u16(delay); out.push(0, 0);
      out.push(0x2c); u16(0); u16(0); u16(W); u16(H); out.push(0);
      const idx = new Uint8Array(W * H), d = f.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (((y / k) | 0) * w + ((x / k) | 0)) * 4;
        idx[y * W + x] = d[i + 3] < 128 ? 0 : indexOf.get(((d[i] & mask) << 16) | ((d[i + 1] & mask) << 8) | (d[i + 2] & mask));
      }
      lzw(idx, bits, out);
    }
    out.push(0x3b);
    return new Uint8Array(out);
  };
})();
