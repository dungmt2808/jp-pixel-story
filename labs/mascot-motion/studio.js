/*
 * タヌ Studio — the editor for the mascot data (the mascot core mm_core.js — the lessons' TypeScript core, web/src/engine/mascot — stays the player), in the spirit of
 * Theatre.js (studio edits data, core plays it) and Apple's Keyframer (an LLM writes the animation data,
 * several variants side by side, then you refine by hand):
 *   Chuyển động  motions.json: timeline of keys, eases, events, main arm, duets with contact points,
 *                drag a hand on the stage to pose it, onion skin, skeleton, code actions -> keyframes,
 *                AI motions from a sentence (checked by MM.checkMotion, repaired once), sprite sheet + meta.json + GIF
 *   Nhân vật     characters.json: cast palette, guests from a spec (MM.makeBiped / makeBird), AI guests
 *   Cảnh         scenes.json: a set + its knobs, actors placed by dragging on a 320x200 grid
 * Data is saved through studio_server.py (or downloaded when the page is served statically).
 */
import * as MM from "./mm.js";
(function () {
  "use strict";
  const LW = 320, LH = 200, SC = 3;
  const $ = (s) => document.querySelector(s);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k === "class") e.className = v;
      else if (k === "style") e.style.cssText = v;
      else if (k in e && k !== "list") e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : String(kid));
    return e;
  }
  const opt = (value, label, sel) => h("option", { value, selected: sel }, label ?? value);

  // ---------------------------------------------------------------------------------- canvases
  const stage = $("#stage"), D = stage.getContext("2d");
  const lo = document.createElement("canvas"); lo.width = LW; lo.height = LH;
  const L = lo.getContext("2d", { willReadFrequently: true });
  const ghost = document.createElement("canvas"); ghost.width = LW; ghost.height = LH;
  const G = ghost.getContext("2d");
  const tl = $("#timeline"), T = tl.getContext("2d");

  // ---------------------------------------------------------------------------------- state
  const CAST = ["tanu", "piyo", "daifuku"];
  const ST = {
    tab: "motion", data: null, chars: null, scenes: null, server: false, ai: false, app: null,
    sel: null, role: "A", key: 0, t: 0, playing: true, speed: 1, version: 0,
    charA: "tanu", charB: "piyo", costume: "", facing: 1, scale: 3, backdrop: "plain", onion: false, skel: true, grid: false, springs: false, sfxOn: true,
    errors: {}, undo: [], redo: [], dirty: new Set(), flashes: [], anchors: [], aiCards: [], charCards: [],
    charSel: "tanu", charCostume: "", charFacing: 1, charT: 0,
    sceneSel: null, actorSel: 0, sceneT: 0, scenePlaying: true, sceneGrid: true, drag: null,
    palettes: {}, lip: null, lipPeaks: null, lipAudioUrl: null, lipAudio: null,
    _dt: 0, _lastGifUrl: null, _loopErr: null, _springsMap: new Map(),
  };
  window.__studio = ST;

  const BACKDROPS = {
    plain: { label: "Trơn", feet: MM.Lesson.SET_FEET.plain, draw: (c) => { MM.R(c, 0, 0, LW, LH, "#d7ebd9"); MM.R(c, 0, 150, LW, 50, "#bcd9a6"); MM.R(c, 0, 150, LW, 2, "#a3c98b"); } },
    village: { label: "Làng", feet: MM.Lesson.SET_FEET.village, draw: (c, t, p) => MM.drawWorld(c, p.cam ?? 40, t, p.tod ?? 0, { shake: 0, fruitsOn: [1, 1, 1, 1, 1, 1, 1, 1], matsuri: (p.matsuri ?? 0) >= 0.5 }), front: (c, t, p) => MM.drawForeground(c, p.cam ?? 40, t, p.tod ?? 0),
      knobs: MM.Lesson.SET_KNOBS.village },
    snow: { label: "Đồng tuyết", feet: MM.Lesson.SET_FEET.snow, draw: (c, t, p) => MM.drawSnowfield(c, p.cam ?? 200, t, { night: p.night || 0, footprints: [], trapOpen: 0, trapShake: 0 }), front: (c, t, p) => MM.drawSnowFront(c, p.cam ?? 200, t, { night: p.night || 0 }),
      knobs: MM.Lesson.SET_KNOBS.snow },
    house: { label: "Trong nhà", feet: MM.Lesson.SET_FEET.house, draw: (c, t, p) => { const s = { doorOpen: p.door || 0, fusumaOpen: p.fusuma || 0, cloth: 0, weaving: 0 }; MM.drawHouse(c, t, s); MM.drawFusuma(c, t, s); MM.drawHearth(c, t, s); }, front: (c, t) => MM.houseLight(c, t),
      knobs: MM.Lesson.SET_KNOBS.house },
    stage: { label: "Sân khấu", feet: MM.Lesson.SET_FEET.stage, draw: (c) => MM.drawStageSet(c), front: (c, t, p) => MM.drawCurtains(c, t, p.curtain ?? 0), knobs: MM.Lesson.SET_KNOBS.stage },
    pond: { label: "Ao câu", feet: MM.Lesson.SET_FEET.pond, draw: (c, t) => { MM.drawPond(c, t); MM.drawPier(c, t); } },
    closeup: { label: "Cận cảnh", feet: MM.Lesson.SET_FEET.closeup, draw: (c, t, p) => MM.drawCloseup(c, t, p.tod ?? 0), knobs: MM.Lesson.SET_KNOBS.closeup },
    engawa: { label: "Hiên nhà đêm trăng", feet: MM.Lesson.SET_FEET.engawa, draw: (c, t, p) => { // お月見 (world3.js): clouds over the moon, susuki, plate, sanbō
        const clear = p.clear ?? 1, E = MM.ENGAWA;
        MM.drawEngawa(c, t, { moonClear: clear, clouds: MM.TSUKI_CLOUDS.map((_, i) => ({ off: clear * 120, a: 1 - clear })) });
        MM.drawSusukiVase(c, E.vase[0], E.vase[1], t); MM.drawPlate(c, E.plate[0], E.plate[1], Math.round(p.plate ?? 1)); MM.drawSanbo(c, E.tray[0], E.tray[1], Math.round(p.dango ?? 6));
      },
      knobs: MM.Lesson.SET_KNOBS.engawa },
    moon: { label: "Trăng (cận cảnh)", feet: MM.Lesson.SET_FEET.moon, draw: (c, t, p) => MM.drawMoonClose(c, t, { rabbit: p.rabbit ?? 1 }), knobs: MM.Lesson.SET_KNOBS.moon },
  };

  // ---------------------------------------------------------------------------------- server + data
  function setStatus(text, cls) { const s = $("#status"); s.textContent = text; s.className = "status " + (cls || ""); }
  function markDirty() {
    if (!ST.server) { setStatus(ST.dirty.size ? "nháp tự lưu trong trình duyệt · Lưu = tải file JSON" : "trên web: nháp tự lưu trong trình duyệt", ST.dirty.size ? "dirty" : ""); return; }
    setStatus(ST.dirty.size ? `chưa lưu: ${[...ST.dirty].join(", ")}` : "đã lưu · server", ST.dirty.size ? "dirty" : "");
  }
  async function getJSON(url, fallback) { try { const r = await fetch(url, { cache: "no-store" }); if (r.ok) return await r.json(); } catch (e) { /* missing */ } return fallback; }

  // a guest's voice on the website (no studio_server.py): some talk styles of the credited table (voicevox_characters.json)
  const FALLBACK_TALK_STYLES = { 2: ["四国めたん", "ノーマル"], 3: ["ずんだもん", "ノーマル"], 8: ["春日部つむぎ", "ノーマル"], 9: ["波音リツ", "ノーマル"], 10: ["雨晴はう", "ノーマル"], 11: ["玄野武宏", "ノーマル"], 13: ["青山龍星", "ノーマル"], 14: ["冥鳴ひまり", "ノーマル"], 16: ["九州そら", "ノーマル"], 20: ["もち子さん", "ノーマル"], 23: ["WhiteCUL", "ノーマル"], 29: ["No.7", "ノーマル"], 42: ["ちび式じい", "ノーマル"], 46: ["小夜/SAYO", "ノーマル"], 47: ["ナースロボ＿タイプＴ", "ノーマル"], 52: ["雀松朱司", "ノーマル"], 55: ["猫使アル", "ノーマル"], 61: ["中国うさぎ", "ノーマル"], 68: ["あいえるたん", "ノーマル"], 74: ["琴詠ニア", "ノーマル"] };
  const FALLBACK_PALETTES = {
    jp_story_master: {
      description: "Master 40-color palette",
      colors: ["#101322","#1b223b","#2a3559","#41527d","#6c80ad","#a7bad9","#241712","#45281c","#6e3f27","#995f39","#c78b56","#e8bc7d","#f6eed8","#ffe38c","#f4a442","#d96934","#b8382c","#7a2024","#f2c6a0","#d4956a","#a66848","#5a8c4e","#2f5c3a","#8f56b8","#100807","#595d69","#593829","#3a485e","#3a1a12","#a09ca6","#845131","#af7e57","#62708a","#cda876","#39373c","#76cdd6","#fbe3e6","#f4b6c2","#e48aa0","#93b85a"],
    },
  };
  // ---------------------------------------------------------------------------------- on the website (no server)
  // A draft of the three files lives in this browser (localStorage), and AI calls go straight to Gemini with
  // the viewer's own key, kept only in this browser. With studio_server.py none of this is used.
  const DRAFT_STORE = "tanuStudio.draft.v1", KEY_STORE = "tanuStudio.geminiKey";
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* blocked */ } },
  };
  let draftTimer = null;
  function saveDraft() {
    if (ST.server) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { if (store.set(DRAFT_STORE, JSON.stringify({ at: Date.now(), d: ST.data, c: ST.chars, s: ST.scenes }))) ST.hasDraft = true; renderDraftBar(); }, 400);
  }
  function loadDraft() {
    if (ST.server) return false;
    const raw = store.get(DRAFT_STORE);
    if (!raw) return false;
    try {
      const o = JSON.parse(raw);
      if (!o || typeof o.d !== "object" || typeof o.c !== "object" || typeof o.s !== "object") return false;
      ST.data = o.d; ST.chars = o.c; ST.scenes = o.s; ST.hasDraft = true; ST.draftAt = o.at;
      ST.dirty.add("motions.json"); ST.dirty.add("characters.json"); ST.dirty.add("scenes.json");
      return true;
    } catch (e) { return false; }
  }
  function renderDraftBar() {
    let b = $("#draftBar");
    if (!b) {
      b = h("button", { id: "draftBar", class: "mini", title: "Xoá bản nháp trong trình duyệt và mở lại dữ liệu gốc của trang", onclick: () => {
        if (!confirm("Bỏ bản nháp trong trình duyệt này và mở lại dữ liệu gốc? (Nhớ bấm Lưu để tải file về trước nếu cần giữ.)")) return;
        clearTimeout(draftTimer); store.del(DRAFT_STORE); ST.dirty.clear(); location.reload();
      } }, "Bỏ nháp");
      $("#status").after(b);
    }
    b.hidden = !(ST.hasDraft && !ST.server);
  }
  // The Gemini key stays in this tab (sessionStorage) unless the viewer ticks "remember": every GitHub Pages site of
  // one account shares a single origin, so a key left in localStorage is readable by the owner's other Pages sites.
  const keyStore = {
    get() { try { return sessionStorage.getItem(KEY_STORE) || localStorage.getItem(KEY_STORE); } catch (e) { return null; } },
    remembered() { try { return !!localStorage.getItem(KEY_STORE); } catch (e) { return false; } },
    set(v, remember) {
      try { sessionStorage.setItem(KEY_STORE, v); if (remember) localStorage.setItem(KEY_STORE, v); else localStorage.removeItem(KEY_STORE); return true; } catch (e) { return false; }
    },
    del() { try { sessionStorage.removeItem(KEY_STORE); localStorage.removeItem(KEY_STORE); } catch (e) { /* blocked */ } },
  };
  const browserKey = () => (ST.server && ST.ai ? null : keyStore.get());
  const aiReady = () => (ST.server && ST.ai) || !!browserKey();
  const AI_MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.1-flash-lite"];
  async function geminiOnce(prompt, temperature, key) {
    let last = "no model";
    for (let attempt = 0; attempt < 2; attempt++) {
      for (const model of AI_MODELS) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature } }),
          });
          const js = await r.json().catch(() => ({}));
          if (!r.ok) {
            last = `${model}: HTTP ${r.status} ${(js.error && js.error.message) || ""}`.slice(0, 220);
            if (r.status === 400 || r.status === 401 || r.status === 403) throw new Error(`Khoá Gemini bị từ chối (${last})`);
            continue; // busy / quota / model gone: next model
          }
          const parts = (((js.candidates || [])[0] || {}).content || {}).parts || [];
          return { text: parts.filter((q) => !q.thought).map((q) => q.text || "").join(""), model };
        } catch (e) { if (String(e.message).startsWith("Khoá Gemini")) throw e; last = `${model}: ${e.message}`; }
      }
      if (attempt === 0) await new Promise((res) => setTimeout(res, 4000));
    }
    throw new Error(last);
  }
  function keyRow(outSel) {
    const box = h("div", { class: "ai-key" });
    const draw = () => {
      box.innerHTML = "";
      if (ST.server && ST.ai) { box.hidden = true; return; }
      box.hidden = false;
      if (keyStore.get()) {
        box.append(h("span", { class: "hint" }, keyStore.remembered() ? "✓ Đang dùng khoá Gemini của bạn (nhớ trên trình duyệt này)." : "✓ Đang dùng khoá Gemini của bạn (chỉ trong tab này, đóng tab là quên)."),
          h("button", { class: "mini", onclick: () => { keyStore.del(); drawAll(); } }, "Xoá khoá"));
        return;
      }
      const inp = h("input", { type: "password", placeholder: "Dán khoá Gemini API (AIza…)", autocomplete: "off", style: "flex:1;min-width:0" });
      const remember = h("input", { type: "checkbox" });
      box.append(h("div", { class: "row", style: "margin:0" }, inp, h("button", { class: "mini", onclick: () => { const v = inp.value.trim(); if (v.length < 20) { inp.focus(); return; } keyStore.set(v, remember.checked); drawAll(); } }, "Dùng khoá")),
        h("label", { class: "chk hint", title: "Mọi trang GitHub Pages của cùng một tài khoản dùng chung bộ nhớ này" }, remember, "Nhớ trên trình duyệt này (không nên trên máy dùng chung)"),
        h("p", { class: "hint", style: "margin:4px 0 0" }, "Lấy khoá miễn phí ở ", h("a", { href: "https://aistudio.google.com/apikey", target: "_blank", rel: "noopener" }, "aistudio.google.com/apikey"),
          ". Khoá gửi thẳng tới Google, mặc định chỉ giữ trong tab này. Nên giới hạn khoá theo trang web (HTTP referrer) trong Google Cloud Console."));
    };
    box.draw = draw;
    $(outSel).before(box);
    return box;
  }
  const keyRows = [];
  function drawAll() { for (const r of keyRows) r.draw(); }
  const needAiMsg = () => h("div", { class: "ai-msg bad" }, "Dán khoá Gemini API ở trên để AI chạy ngay trên trang này (hoặc chạy studio_server.py với GEMINI_API_KEY). Không có khoá: bấm “Sao chép prompt”, dán vào chatbot bất kỳ rồi dán JSON trả về ở dưới.");

  async function boot() {
    try { const r = await fetch("api/status", { cache: "no-store" }); if (r.ok) { const st = await r.json(); ST.server = !!st.ok; ST.ai = !!st.ai; ST.app = typeof st.app === "string" ? st.app : null; } } catch (e) { ST.server = false; ST.ai = false; ST.app = null; }
    // palettes: the server reads mcp-server/palettes.py; on the website palettes.json is its generated copy
    const palRes = (await getJSON("api/palettes", null)) || (await getJSON("palettes.json", null));
    ST.palettes = (palRes && palRes.palettes) || FALLBACK_PALETTES;
    // VOICEVOX talk styles a guest's voice can take (the credited table, web/src/data/voicevox_characters.json)
    const vRes = await getJSON("api/voices", null);
    ST.talkStyles = vRes && vRes.styles && Object.keys(vRes.styles).length ? vRes.styles : FALLBACK_TALK_STYLES;
    ST.data = await getJSON("motions.json", { _doc: "" });
    ST.chars = await getJSON("characters.json", { palette: {}, guests: {} });
    ST.scenes = await getJSON("scenes.json", { scenes: {} });
    const restored = loadDraft();
    ST.chars.palette = ST.chars.palette || {}; ST.chars.guests = ST.chars.guests || {}; ST.scenes.scenes = ST.scenes.scenes || {};
    MM.loadCharacters(ST.chars);
    compileAll();
    fillStaticUI();
    select("kf", motionNames()[0] || null);
    ST.sceneSel = Object.keys(ST.scenes.scenes)[0] || null;
    markDirty();
    keyRows.push(keyRow("#aiOut"), keyRow("#aiCharOut")); drawAll();
    renderDraftBar();
    if (restored) setStatus(`đã mở bản nháp trong trình duyệt (${new Date(ST.draftAt || Date.now()).toLocaleString()})`, "dirty");
    requestAnimationFrame(loop);
    window.__studioReady = true;
  }
  const motionNames = () => Object.keys(ST.data).filter((k) => !k.startsWith("_"));
  const isDuet = (name) => !!(ST.data[name] && ST.data[name].tracks);

  /** check + register one motion of the data (a copy: the data itself stays clean JSON) */
  /** every motion, bases before the motions built on them (the key order of motions.json does not matter) */
  function compileAll() {
    const { order, errors } = MM.packOrder(ST.data, (n) => !!MM.ACT[n] && !(n in ST.data));
    for (const k of order) compile(k);
    for (const k of motionNames()) if (!order.includes(k)) ST.errors[k] = errors.filter((e) => e.startsWith(`${k}:`));
  }
  function compile(name) {
    const m = ST.data[name];
    if (!m) return [];
    const c = clone(m);
    const errs = m.tracks ? MM.checkDuet(name, c) : MM.checkMotion(name, c);
    if (!errs.length) {
      try { if (m.tracks) MM.defineDuet(name, c); else MM.defineMotion(name, c); } catch (e) { errs.push(String(e.message || e)); }
    }
    ST.errors[name] = errs;
    ST.version++;
    return errs;
  }

  // undo: snapshots of the three files; slider drags with the same tag merge into one step
  let lastEdit = { tag: null, at: 0 };
  const snapshot = () => JSON.stringify({ d: ST.data, c: ST.chars, s: ST.scenes });
  function edit(file, tag, fn, ui = "full") {
    const now = performance.now();
    if (!(tag && lastEdit.tag === tag && now - lastEdit.at < 900)) { ST.undo.push(snapshot()); if (ST.undo.length > 300) ST.undo.shift(); ST.redo = []; }
    lastEdit = { tag, at: now };
    fn();
    ST.dirty.add(file);
    afterChange(file, ui);
    saveDraft();
  }
  function afterChange(file, ui) {
    if (file === "motions.json") { if (ST.sel && ST.sel.kind === "kf") compile(ST.sel.name); renderMotionList(); renderCheck(); if (ui === "full") renderInspector(); }
    if (file === "characters.json") { MM.loadCharacters(ST.chars); fillCharSelects(); renderCharLists(); if (ui === "full") renderCharCard(); }
    if (file === "scenes.json") { renderSceneList(); if (ui === "full") renderSceneCards(); }
    markDirty();
  }
  function restore(json) {
    const o = JSON.parse(json);
    ST.data = o.d; ST.chars = o.c; ST.scenes = o.s;
    MM.loadCharacters(ST.chars);
    if (MM.clearMotions) MM.clearMotions();
    ST.errors = {};
    compileAll();
    if (ST.sel && ST.sel.kind === "kf" && !ST.data[ST.sel.name]) ST.sel = null;
    if (!MM.DEFS[ST.charSel]) ST.charSel = "tanu";
    if (!MM.DEFS[ST.charA]) ST.charA = "tanu";
    if (!MM.DEFS[ST.charB]) ST.charB = "piyo";
    if (ST.sceneSel && !ST.scenes.scenes[ST.sceneSel]) ST.sceneSel = Object.keys(ST.scenes.scenes)[0] || null;
    ST.dirty.add("motions.json"); ST.dirty.add("characters.json"); ST.dirty.add("scenes.json");
    saveDraft();
    fillCharSelects(); renderAll(); markDirty();
  }
  function undo() { if (!ST.undo.length) return; ST.redo.push(snapshot()); restore(ST.undo.pop()); lastEdit = { tag: null, at: 0 }; }
  function redo() { if (!ST.redo.length) return; ST.undo.push(snapshot()); restore(ST.redo.pop()); lastEdit = { tag: null, at: 0 }; }

  function download(name, blobOrText, type = "application/json") {
    const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  /** a .zip (stored, no compression: PNG / GIF are compressed already) — one download instead of five */
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zipStore(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = f.data instanceof Uint8Array ? f.data : enc.encode(String(f.data)), crc = crc32(data);
      const head = new DataView(new ArrayBuffer(30));
      head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(8, 0, true); head.setUint16(12, 0x21, true); // 1980-01-01
      head.setUint32(14, crc, true); head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, name.length, true);
      parts.push(new Uint8Array(head.buffer), name, data);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(14, 0x21, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true); cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((n, a) => n + a.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
  }
  const dataUrlBytes = (url) => { const b = atob(url.split(",")[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  async function save() {
    const files = { "motions.json": ST.data, "characters.json": ST.chars, "scenes.json": ST.scenes };
    const bad = motionNames().filter((n) => (ST.errors[n] || []).length);
    if (bad.length) setStatus(`lưu kèm lỗi ở: ${bad.join(", ")}`, "dirty");
    for (const f of [...ST.dirty]) {
      const text = JSON.stringify(files[f], null, 1) + "\n";
      if (ST.server) {
        const r = await fetch(`api/save/${f}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: text });
        if (!r.ok) { setStatus(`lỗi lưu ${f}: ${(await r.json()).error}`, "dirty"); return; }
      } else download(f, text);
      ST.dirty.delete(f);
    }
    markDirty();
    if (!bad.length) setStatus(ST.server ? "đã lưu ✓" : "đã tải file ✓");
  }
  window.addEventListener("beforeunload", (e) => { if (ST.dirty.size && ST.server) { e.preventDefault(); e.returnValue = ""; } });

  // ---------------------------------------------------------------------------------- selection helpers
  const curMotion = () => (ST.sel && ST.sel.kind === "kf" ? ST.data[ST.sel.name] : null);
  function curKeys() { const m = curMotion(); if (!m) return null; return m.tracks ? m.tracks[ST.role] : m.keys; }
  function curDur() {
    if (!ST.sel) return 1;
    if (ST.sel.kind === "act") return Number($("#convDur").value) || 1.2;
    const m = curMotion(); return m ? Math.max(0.05, Number(m.dur) || 1) : 1;
  }
  const actionOf = (role) => (ST.sel.kind === "act" ? ST.sel.name : isDuet(ST.sel.name) ? `${ST.sel.name}.${role}` : ST.sel.name);
  function select(kind, name) {
    ST.sel = name ? { kind, name } : null;
    ST.key = 0; ST.t = 0; ST.role = "A"; ST.flashes = [];
    if (name && kind === "kf" && isDuet(name)) { ST.scale = 2.1; if (ST.charB === ST.charA) ST.charB = ST.charA === "piyo" ? "tanu" : "piyo"; }
    else if (ST.scale === 2.1) ST.scale = 3;
    $("#scale").value = String(ST.scale);
    renderAll();
  }
  function renderAll() { renderMotionList(); renderInspector(); renderCheck(); renderCharLists(); renderCharCard(); renderSceneList(); renderSceneCards(); renderExportList(); }

  // ---------------------------------------------------------------------------------- static UI
  function fillStaticUI() {
    for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => setTab(b.dataset.tab);
    $("#undo").onclick = undo; $("#redo").onclick = redo; $("#save").onclick = () => (ST.tab === "lesson" ? saveLesson() : save());
    initLessonUI();
    $("#search").oninput = renderMotionList;
    $("#newMotion").onclick = () => newMotion(false);
    $("#newDuet").onclick = () => newMotion(true);
    $("#play").onclick = togglePlay;
    $("#speed").onchange = (e) => { ST.speed = Number(e.target.value); };
    $("#facing").onclick = () => { ST.facing *= -1; $("#facing").textContent = ST.facing > 0 ? "→" : "←"; };
    $("#scale").onchange = (e) => { ST.scale = Number(e.target.value); };
    $("#onion").onchange = (e) => { ST.onion = e.target.checked; };
    $("#skel").onchange = (e) => { ST.skel = e.target.checked; };
    $("#grid").onchange = (e) => { ST.grid = e.target.checked; };
    $("#springs").onchange = (e) => { ST.springs = e.target.checked; if (!ST.springs) ST._springsMap.clear(); };
    $("#sfxOn").onchange = (e) => { ST.sfxOn = e.target.checked; };
    const exPal = $("#exPalette");
    const defPal = ST.palettes.mascot_cast ? "mascot_cast" : "jp_story_master"; // mascot_cast: a lossless lock
    for (const [k] of Object.entries(ST.palettes)) exPal.append(opt(k, k, k === defPal));
    $("#lipText").oninput = () => updateKanaLip();
    $("#lipGen").onclick = generateVoicevoxLip;
    $("#lipPlay").onclick = playLipAudio;
    const bd = $("#backdrop");
    for (const [k, v] of Object.entries(BACKDROPS)) bd.append(opt(k, v.label));
    bd.onchange = (e) => { ST.backdrop = e.target.value; };
    for (const sel of ["#costume", "#charCostume"]) {
      const s = $(sel);
      s.append(opt("", "—"));
      for (const k of Object.keys(MM.COSTUMES)) s.append(opt(k, k));
      s.append(opt("ojiisan+kasa", "ojiisan + nón"));
    }
    $("#costume").onchange = (e) => { ST.costume = e.target.value; };
    $("#charCostume").onchange = (e) => { ST.charCostume = e.target.value; };
    $("#charFacing").onclick = () => { ST.charFacing *= -1; $("#charFacing").textContent = ST.charFacing > 0 ? "→" : "←"; };
    fillCharSelects();
    $("#addKey").onclick = addKeyAtPlayhead; $("#dupKey").onclick = dupKey; $("#delKey").onclick = delKey;
    $("#convert").onclick = convertAct;
    $("#aiGo").onclick = () => aiMotion(); $("#aiCopy").onclick = copyPrompt; $("#aiImport").onclick = importPasted;
    $("#cardExport").onclick = exportCard;
    $("#cardCheck").onclick = () => checkCard($("#cardPaste").value);
    $("#cardFile").onchange = async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const text = await f.text(); $("#cardPaste").value = text; checkCard(text); e.target.value = ""; };
    $("#export").onclick = exportSheet;
    $("#newBiped").onclick = () => newGuest("biped"); $("#newBird").onclick = () => newGuest("bird");
    $("#aiCharGo").onclick = aiCharacter;
    $("#aiCharCopy").onclick = copyCharacterPrompt;
    $("#aiCharImport").onclick = importPastedChar;
    $("#newScene").onclick = newScene;
    $("#scenePlay").onclick = () => { ST.scenePlaying = !ST.scenePlaying; $("#scenePlay").textContent = ST.scenePlaying ? "❚❚" : "▶"; };
    $("#sceneGrid").onchange = (e) => { ST.sceneGrid = e.target.checked; };
    $("#scenePng").onclick = () => stage.toBlob((b) => download(`${ST.sceneSel || "scene"}.png`, b));
    stage.addEventListener("pointerdown", stageDown);
    stage.addEventListener("pointermove", stageMove);
    stage.addEventListener("pointerup", stageUp);
    stage.addEventListener("pointercancel", stageUp);
    tl.addEventListener("pointerdown", tlDown);
    tl.addEventListener("pointermove", tlMove);
    tl.addEventListener("pointerup", tlUp);
    tl.addEventListener("dblclick", tlDbl);
    window.addEventListener("keydown", onKey);
  }
  function fillCharSelects() {
    const keys = Object.keys(MM.DEFS).filter((k) => !k.startsWith("__"));
    for (const [sel, cur] of [["#charA", ST.charA], ["#charB", ST.charB]]) {
      const s = $(sel); s.innerHTML = "";
      for (const k of keys) s.append(opt(k, `${MM.DEFS[k].name} (${k})`, k === cur));
    }
    $("#charA").onchange = (e) => { ST.charA = e.target.value; };
    $("#charB").onchange = (e) => { ST.charB = e.target.value; };
  }
  function setTab(tab) {
    ST.tab = tab;
    for (const b of document.querySelectorAll(".tabs button")) b.classList.toggle("on", b.dataset.tab === tab);
    for (const p of document.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== tab;
    $(".stage-wrap").hidden = tab === "lesson" && LS.view !== "stage";
    if (tab === "lesson") { loadLessons(); if (LS.story) { LS.quick = lessonQuick(); renderLesson(false); } else updateLessonView(); }
    if (tab === "char") { renderCharLists(); renderCharCard(); }
    if (tab === "scene") { renderSceneList(); renderSceneCards(); }
  }
  function togglePlay() {
    ST.playing = !ST.playing;
    if (ST.playing && ST.t >= curDur() && !(curMotion() || {}).loop) ST.t = 0;
    $("#play").textContent = ST.playing ? "❚❚" : "▶";
  }
  function onKey(e) {
    const el = document.activeElement, typing = /INPUT|TEXTAREA|SELECT/.test(el.tagName);
    // a box being typed in (a name, a number, a prompt) keeps the browser's own undo of what was typed
    const textEntry = el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|number|search|)$/.test(el.type || ""));
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (ST.tab === "lesson") saveLesson(); else save(); return; }
    if (ST.tab === "lesson") return; // the JSON editor keeps its own undo
    if (textEntry && mod && /^[zy]$/i.test(e.key)) return;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (typing || ST.tab !== "motion") return;
    if (e.key === " ") { e.preventDefault(); togglePlay(); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { ST.playing = false; $("#play").textContent = "▶"; ST.t = clamp(ST.t + (e.key === "ArrowLeft" ? -1 : 1) / 30, 0, curDur()); }
    else if (e.key === "Delete" || e.key === "Backspace") delKey();
    else if (e.key.toLowerCase() === "k") addKeyAtPlayhead();
  }

  // ---------------------------------------------------------------------------------- library lists
  function renderMotionList() {
    const q = ($("#search").value || "").toLowerCase();
    const ul = $("#motionList"); ul.innerHTML = "";
    for (const n of motionNames()) {
      if (q && !n.toLowerCase().includes(q)) continue;
      const m = ST.data[n], bad = (ST.errors[n] || []).length;
      ul.append(h("li", { class: ST.sel && ST.sel.kind === "kf" && ST.sel.name === n ? "on" : "", onclick: () => select("kf", n), title: `${m.dur} s` },
        h("span", { class: "grow" }, n), m.tracks ? h("span", { class: "tag duet" }, "đôi") : null, m.loop ? h("span", { class: "tag loop" }, "lặp") : null, bad ? h("span", { class: "tag bad" }, "lỗi") : null));
    }
    const al = $("#actList"); al.innerHTML = "";
    for (const n of Object.keys(MM.ACT)) {
      if (n.includes(".") || ST.data[n] || n.startsWith("__")) continue;
      if (q && !n.includes(q)) continue;
      al.append(h("li", { class: ST.sel && ST.sel.kind === "act" && ST.sel.name === n ? "on" : "", onclick: () => select("act", n) }, h("span", { class: "grow" }, n), h("span", { class: "tag" }, "code")));
    }
  }
  function uniqueName(want) {
    const base = motionKey(want);
    let n = base, i = 2;
    while (ST.data[n] || MM.ACT[n]) n = `${base}_${i++}`;
    return n;
  }
  function newMotion(duet) {
    const name = uniqueName(duet ? "new_duet" : "new_motion");
    const keys = (arm) => [{ t: 0, armR: 0.2, armL: 0.1, eyes: "dot", mouth: "smile" }, { t: 0.5, armR: arm, ease: "back" }, { t: 1, armR: 0.2, ease: "inOut" }];
    edit("motions.json", null, () => {
      ST.data[name] = duet
        ? { dur: 1, sep: 37.4, tracks: { A: keys(1.6), B: keys(1.2) }, main: { A: "R", B: "L" } }
        : { dur: 1, interp: "channel", loop: true, keys: keys(2.4) };
    });
    select("kf", name);
  }

  // ---------------------------------------------------------------------------------- inspector
  function field(label, input) { return [h("span", {}, label), input]; }
  function renderInspector() {
    renderMotionCard(); renderKeyCard();
    $("#timeline").hidden = !(ST.sel && ST.sel.kind === "kf");
    $("#actNote").hidden = !(ST.sel && ST.sel.kind === "act");
    for (const id of ["#addKey", "#dupKey", "#delKey"]) $(id).disabled = !(ST.sel && ST.sel.kind === "kf");
    $("#charBWrap").hidden = !(ST.sel && ST.sel.kind === "kf" && isDuet(ST.sel.name));
    const rt = $("#roleTabs"); rt.innerHTML = "";
    if (ST.sel && ST.sel.kind === "kf" && isDuet(ST.sel.name)) {
      for (const role of ["A", "B"]) {
        const who = role === "A" ? ST.charA : ST.charB;
        rt.append(h("button", { class: ST.role === role ? "on" : "", onclick: () => { ST.role = role; ST.key = 0; renderInspector(); } }, `${role}: ${MM.DEFS[who] ? MM.DEFS[who].name : who}`));
      }
    }
    renderExportList();
  }
  function renderMotionCard() {
    const card = $("#motionCard"); card.innerHTML = "";
    if (!ST.sel) { card.append(h("h3", {}, "Chưa chọn động tác")); return; }
    if (ST.sel.kind === "act") {
      card.append(h("h3", {}, ST.sel.name, h("small", {}, "động tác viết bằng code")),
        h("p", { class: "hint" }, "Xem trên bất kỳ nhân vật nào. Muốn chỉnh bằng chuột thì chuyển thành keyframe ở dưới dòng thời gian; bản keyframe sẽ nằm trong motions.json."));
      return;
    }
    const name = ST.sel.name, m = ST.data[name];
    if (!m) { card.append(h("h3", {}, "Chưa chọn động tác")); return; }
    const duet = !!m.tracks;
    const nameIn = h("input", { type: "text", value: name, onchange: (e) => renameMotion(name, e.target.value) });
    const durIn = h("input", { type: "number", value: m.dur, step: 0.05, min: 0.1, max: 20, onchange: (e) => setDur(Number(e.target.value)) });
    const stretch = h("input", { type: "checkbox", checked: true, id: "stretchKeys" });
    const loopIn = h("input", { type: "checkbox", checked: !!m.loop, onchange: (e) => edit("motions.json", null, () => { if (e.target.checked) m.loop = true; else delete m.loop; }) });
    const baseSel = h("select", { onchange: (e) => edit("motions.json", null, () => { if (e.target.value) m.base = e.target.value; else delete m.base; }) }, opt("", "—"));
    for (const n of Object.keys(MM.ACT)) if (!n.includes(".") && n !== name) baseSel.append(opt(n, n, m.base === n));
    const mainSel = (role) => {
      const cur = duet ? (m.main || {})[role] : m.main;
      return h("select", { onchange: (e) => edit("motions.json", null, () => {
        const v = e.target.value;
        if (duet) { m.main = m.main || {}; if (v) m.main[role] = v; else delete m.main[role]; if (!Object.keys(m.main).length) delete m.main; }
        else if (v) m.main = v; else delete m.main;
      }) }, opt("", "— (tay gần trước)"), opt("R", "R: tay phải màn hình", cur === "R"), opt("L", "L: tay trái màn hình", cur === "L"));
    };
    const interpSel = h("select", { onchange: (e) => edit("motions.json", null, () => { if (e.target.value === "hold") delete m.interp; else m.interp = e.target.value; }) },
      opt("hold", "hold (kiểu cũ)", (m.interp || "hold") === "hold"),
      opt("channel", "channel (mượt từng kênh)", m.interp === "channel"));
    const layerSel = duet ? h("select", { onchange: (e) => edit("motions.json", null, () => { if (e.target.value === "auto") delete m.layerOrder; else m.layerOrder = e.target.value; }) },
      ...(MM.DUET_LAYERS || ["auto", "AB", "BA", "splitA", "splitB", "wrapA", "wrapB"]).map((v) => opt(v, v, (m.layerOrder || "auto") === v))) : null;
    const form = h("div", { class: "form" },
      field("tên", nameIn),
      field("dài (s)", h("div", { class: "row", style: "margin:0" }, durIn, h("label", { class: "chk", title: "Giãn thời điểm các key theo độ dài mới" }, stretch, "giãn key"))),
      field("nội suy", interpSel),
      field("lặp", loopIn),
      field("nền", baseSel),
      ...(duet ? [...field("tay chính A", mainSel("A")), ...field("tay chính B", mainSel("B")), ...field("lớp vẽ", layerSel)] : field("tay chính", mainSel())),
    );
    card.append(h("h3", {}, duet ? "Động tác đôi" : "Động tác", h("span", { class: "grow" }),
      h("button", { class: "mini", onclick: () => duplicateMotion(name) }, "Nhân bản"),
      h("button", { class: "mini danger", onclick: () => deleteMotion(name) }, "Xoá")), form);
    if (duet) {
      card.append(h("div", { class: "form", style: "margin-top:6px" }, field("cách nhau", h("input", { type: "number", step: 0.5, value: m.sep ?? 37.4, title: "khoảng cách lúc đầu (đơn vị thân)", onchange: (e) => edit("motions.json", null, () => { m.sep = Number(e.target.value); }) }))));
      card.append(h("p", { class: "hint", style: "margin:8px 0 4px" }, "Điểm chạm: bàn tay đặt lên bạn diễn (x theo hướng bạn diễn nhìn, y từ chân lên, đơn vị thân), mạnh theo reachR / reachL."));
      const grid = h("div", { class: "kv contact", style: "grid-template-columns: 40px 1fr 1fr 1fr 18px" });
      for (const role of ["A", "B"]) for (const hand of ["R", "L"]) {
        const v = ((m.contact || {})[role] || {})[hand];
        const setC = (i, val) => edit("motions.json", `c${role}${hand}${i}`, () => {
          m.contact = m.contact || {}; m.contact[role] = m.contact[role] || {};
          const a = m.contact[role][hand] || [0, -8, 2]; a[i] = Number(val); m.contact[role][hand] = a;
        }, "light");
        grid.append(h("span", { class: "name" }, `${role}·${hand}`));
        if (v) {
          for (let i = 0; i < 3; i++) grid.append(h("input", { type: "number", step: 0.1, value: v[i] ?? "", placeholder: i === 2 ? "dài" : "", oninput: (e) => setC(i, e.target.value) }));
          grid.append(h("button", { class: "x", title: "bỏ", onclick: () => edit("motions.json", null, () => { delete m.contact[role][hand]; if (!Object.keys(m.contact[role]).length) delete m.contact[role]; if (!Object.keys(m.contact).length) delete m.contact; }) }, "✕"));
        } else {
          grid.append(h("button", { class: "mini", style: "grid-column: span 3", onclick: () => edit("motions.json", null, () => { m.contact = m.contact || {}; m.contact[role] = m.contact[role] || {}; m.contact[role][hand] = [0, -8, 2]; }) }, "+ điểm chạm"), h("span"));
        }
      }
      card.append(grid);
    }
  }
  // ---- who uses a motion: other motions (base), scenes.json actors, the episode scripts, the lessons' story.json
  const EPISODE_SOURCES = ["demo.js", "theater_src.js", "crafts_src.js", "hug_src.js", "tsukimi_src.js", "matane_src.js"];
  let _srcTexts = null;
  async function sourceTexts() {
    if (_srcTexts) return _srcTexts;
    const out = {};
    const text = async (u) => { try { const r = await fetch(u, { cache: "no-store" }); return r.ok ? await r.text() : null; } catch (e) { return null; } };
    for (const f of EPISODE_SOURCES) { const t = await text(f); if (t) out[f] = t; }
    // on the website the lessons sit two folders up (…/labs/mascot-motion/ → …/stories/)
    try {
      const idx = JSON.parse((await text("../../stories/index.json")) || "null");
      for (const st of (idx && idx.stories) || []) {
        if (!/^engine$|cinema/.test(String(st.kind || ""))) continue;
        const t = await text(`../../stories/${st.id}/story.json`); if (t) out[`stories/${st.id}`] = t;
      }
    } catch (e) { /* not on the website */ }
    return (_srcTexts = out);
  }
  async function usagesOf(name) {
    const hits = [];
    for (const [k, v] of Object.entries(ST.data)) if (!k.startsWith("_") && v && v.base === name) hits.push(`motions.json: ${k}.base`);
    for (const [sn, sc] of Object.entries(ST.scenes.scenes || {})) for (const a of sc.actors || []) if (a.action === name || String(a.action || "").startsWith(name + ".")) hits.push(`scenes.json: ${sn}`);
    const pat = new RegExp(`["']${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\.[AB])?["']`);
    if (ST.server) {
      try { const r = await fetch(`api/usage?name=${encodeURIComponent(name)}`, { cache: "no-store" }); if (r.ok) hits.push(...(await r.json()).usedBy); } catch (e) { /* offline */ }
    } else {
      for (const [f, t] of Object.entries(await sourceTexts())) if (pat.test(t)) hits.push(f);
    }
    return [...new Set(hits)];
  }
  window.__studioUsages = usagesOf;

  /** the name a typed one becomes (lower case, a-z 0-9 _) */
  const motionKey = (want) => {
    const base = (want || "motion").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "motion";
    return /^[a-z]/.test(base) ? base : "m_" + base;
  };
  async function renameMotion(old, want) {
    // "Hug_One" or "hug_one " is still hug_one: nothing to rename (it used to become a copy named hug_one_2)
    if (want === old || motionKey(want) === old) { renderMotionCard(); return; }
    const name = uniqueName(want);
    const used = (await usagesOf(old)).filter((u) => !u.startsWith("motions.json") && !u.startsWith("scenes.json"));
    if (used.length && !confirm(`"${old}" đang được dùng ở:\n  ${used.join("\n  ")}\n\nCác kịch bản / bài học này KHÔNG tự đổi theo tên mới "${name}" — chỗ đó sẽ thành đứng yên. Vẫn đổi tên?`)) { renderMotionCard(); return; }
    edit("motions.json", null, () => {
      if (MM.unregisterMotion) MM.unregisterMotion(old);
      const out = {};
      for (const [k, v] of Object.entries(ST.data)) out[k === old ? name : k] = v;
      for (const v of Object.values(out)) if (v && v.base === old) v.base = name;
      ST.data = out;
      delete ST.errors[old];
      // selected before the card is drawn again: the old name has no data now (the card threw, the scenes below were
      // never renamed and the draft never written)
      ST.sel = { kind: "kf", name };
    });
    // scenes that cast this motion follow the new name too
    let sceneHit = false;
    for (const sc of Object.values(ST.scenes.scenes || {})) for (const a of sc.actors || []) {
      if (a.action === old) { a.action = name; sceneHit = true; }
      else if (String(a.action || "").startsWith(old + ".")) { a.action = name + a.action.slice(old.length); sceneHit = true; }
    }
    if (sceneHit) { ST.dirty.add("scenes.json"); saveDraft(); markDirty(); }
    ST.sel = { kind: "kf", name }; compile(name); renderAll();
  }
  function setDur(dur) {
    const m = curMotion(); if (!m || !(dur > 0)) return;
    const stretch = ($("#stretchKeys") || {}).checked !== false, k = dur / m.dur, name = ST.sel.name;
    // a cut (giãn key off, shorter) plays as before up to the new end, where a key holds the pose of that moment;
    // the keys after it go (they used to pile up at the end, one on another)
    const cutKey = (keys, action) => {
      if (keys.some((q) => Math.abs(q.t - dur) < 0.005)) return null;
      const mo = MM.MOTIONS[action]; if (!mo || !mo._filled) return null;
      const pose = MM.playKeys(mo, dur), key = { t: r3(dur) };
      for (const f of new Set(keys.flatMap((q) => Object.keys(q)))) {
        if (MM.RANGE[f] && typeof pose[f] === "number") key[f] = r3(clamp(pose[f], ...MM.RANGE[f]));
        else if ((f === "eyes" || f === "mouth") && pose[f]) key[f] = pose[f];
      }
      return key;
    };
    const cuts = !stretch && dur < m.dur
      ? (m.tracks ? Object.entries(m.tracks) : [[null, m.keys]]).map(([role, keys]) => [keys, cutKey(keys, role ? `${name}.${role}` : name)])
      : [];
    edit("motions.json", null, () => {
      const tracks = m.tracks ? Object.values(m.tracks) : [m.keys];
      if (stretch) for (const keys of tracks) for (const key of keys) key.t = r3(key.t * k);
      for (const [keys, ck] of cuts) {
        const keep = keys.filter((q) => q.t <= dur + 1e-6);
        if (ck) keep.push(ck);
        keys.splice(0, keys.length, ...keep.sort((p, q) => p.t - q.t));
      }
      m.dur = r3(dur);
    });
    ST.key = Math.min(ST.key, Math.max(0, (curKeys() || []).length - 1));
    renderKeyCard();
  }
  function duplicateMotion(name) {
    const n = uniqueName(name + "_copy");
    edit("motions.json", null, () => { ST.data[n] = clone(ST.data[name]); });
    compile(n); select("kf", n);
  }
  async function deleteMotion(name) {
    const used = await usagesOf(name);
    const msg = used.length
      ? `"${name}" đang được dùng ở:\n  ${used.join("\n  ")}\n\nXoá thì những chỗ đó sẽ đứng yên (idle). Vẫn xoá?`
      : `Xoá động tác "${name}"?`;
    if (!confirm(msg)) return;
    edit("motions.json", null, () => {
      if (MM.unregisterMotion) MM.unregisterMotion(name);
      delete ST.data[name]; delete ST.errors[name];
      for (const v of Object.values(ST.data)) if (v && v.base === name) delete v.base;
      // off the deleted motion before the card is drawn again (it threw on the missing data)
      if (ST.sel && ST.sel.name === name) ST.sel = null;
    });
    select("kf", motionNames()[0] || null);
  }

  // key card ------------------------------------------------------------------------------------------
  const NUMERIC = () => Object.keys(MM.RANGE);
  function valueAt(field, t) {
    if (!ST.sel || ST.sel.kind !== "kf") return null;
    const mo = MM.MOTIONS[actionOf(ST.role)];
    if (!mo || !mo._filled) return null;
    const v = MM.playKeys(mo, t)[field];
    return v != null ? v : null;
  }
  function easeCurve(spec, onChangeBezier) {
    const isBez = Array.isArray(spec);
    const W = isBez ? 136 : 64, H = isBez ? 68 : 30, padX = 10, padY = isBez ? 16 : 4;
    const cw = W - padX * 2, ch = H - padY * 2;
    const c = h("canvas", { width: W, height: H, title: isBez ? "Kéo 2 chấm cam/xanh để chỉnh Cubic Bézier" : "" });
    const draw = () => {
      const x = c.getContext("2d");
      x.clearRect(0, 0, W, H);
      x.strokeStyle = "#2e3346"; x.lineWidth = 1;
      x.strokeRect(padX, padY, cw, ch);
      const f = MM.resolveEase ? MM.resolveEase(spec) : (MM.EASE[spec] || MM.EASE.inOut);
      x.strokeStyle = "#f2a24a"; x.lineWidth = 1.6; x.beginPath();
      for (let i = 0; i <= 32; i++) {
        const k = i / 32, px = padX + k * cw, py = padY + ch - f(k) * ch;
        if (i) x.lineTo(px, py); else x.moveTo(px, py);
      }
      x.stroke();
      if (isBez) {
        const p0 = [padX, padY + ch], p3 = [padX + cw, padY];
        const p1 = [padX + spec[0] * cw, padY + ch - spec[1] * ch];
        const p2 = [padX + spec[2] * cw, padY + ch - spec[3] * ch];
        x.strokeStyle = "#6fc3ff"; x.lineWidth = 1;
        x.beginPath(); x.moveTo(...p0); x.lineTo(...p1); x.moveTo(...p3); x.lineTo(...p2); x.stroke();
        for (const [pt, col] of [[p1, "#6fc3ff"], [p2, "#7ed492"]]) {
          x.fillStyle = col; x.beginPath(); x.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2); x.fill();
        }
      }
    };
    draw();
    if (isBez && onChangeBezier) {
      let dragIdx = -1;
      const toCoord = (e) => {
        const r = c.getBoundingClientRect();
        return [clamp(((e.clientX - r.left) - padX) / cw, 0, 1), clamp((padY + ch - (e.clientY - r.top)) / ch, -0.5, 1.5)];
      };
      c.addEventListener("pointerdown", (e) => {
        const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const p1 = [padX + spec[0] * cw, padY + ch - spec[1] * ch];
        const p2 = [padX + spec[2] * cw, padY + ch - spec[3] * ch];
        dragIdx = Math.hypot(mx - p1[0], my - p1[1]) <= Math.hypot(mx - p2[0], my - p2[1]) ? 0 : 2;
        c.setPointerCapture(e.pointerId);
      });
      c.addEventListener("pointermove", (e) => {
        if (dragIdx < 0) return;
        const [bx, by] = toCoord(e);
        onChangeBezier(dragIdx, r3(bx), r3(by));
        draw();
      });
      c.addEventListener("pointerup", () => { if (dragIdx >= 0) { dragIdx = -1; renderKeyCard(); } });
    }
    return c;
  }
  function renderKeyCard() {
    const card = $("#keyCard"); card.innerHTML = "";
    const keys = curKeys();
    if (!keys) { card.hidden = true; return; }
    card.hidden = false;
    ST.key = clamp(ST.key, 0, keys.length - 1);
    const k = keys[ST.key], m = curMotion();
    const go = (d) => { ST.key = clamp(ST.key + d, 0, keys.length - 1); ST.t = keys[ST.key].t; ST.playing = false; $("#play").textContent = "▶"; renderKeyCard(); };
    card.append(h("h3", {}, `Key ${ST.key + 1}/${keys.length}`, h("small", {}, `t = ${k.t} s`), h("span", { class: "grow" }),
      h("button", { class: "mini", onclick: () => go(-1), disabled: ST.key === 0 }, "◀"), h("button", { class: "mini", onclick: () => go(1), disabled: ST.key === keys.length - 1 }, "▶")));
    const tIn = h("input", { type: "number", step: 0.01, min: 0, max: m.dur, value: k.t, onchange: (e) => edit("motions.json", null, () => { k.t = r3(clamp(Number(e.target.value), 0, m.dur)); sortKeys(k); }) });
    const isBez = Array.isArray(k.ease);
    const easeSel = h("select", { disabled: ST.key === 0, onchange: (e) => edit("motions.json", null, () => {
      const v = e.target.value;
      if (v === "inOut") delete k.ease;
      else if (v === "cubic") k.ease = [0.25, 0.1, 0.25, 1];
      else k.ease = v;
    }) });
    for (const n of Object.keys(MM.EASE)) easeSel.append(opt(n, n, !isBez && (k.ease || "inOut") === n));
    easeSel.append(opt("cubic", "cubic [bezier]", isBez));
    const curveEl = easeCurve(k.ease || "inOut", (idx, bx, by) => edit("motions.json", `bez${ST.key}`, () => {
      if (!Array.isArray(k.ease)) k.ease = [0.25, 0.1, 0.25, 1];
      k.ease[idx] = bx; k.ease[idx + 1] = by;
    }, "light"));
    const emits = [...new Set(motionNames().flatMap((n) => { const mm = ST.data[n]; return (mm.tracks ? Object.values(mm.tracks).flat() : mm.keys || []).map((q) => q.emit).filter(Boolean); }))];
    const emitIn = h("input", { type: "text", value: k.emit || "", placeholder: "vd: strand, release, hug", list: "emitList", onchange: (e) => edit("motions.json", null, () => { if (e.target.value.trim()) k.emit = e.target.value.trim(); else delete k.emit; }) });
    const dl = h("datalist", { id: "emitList" }, ...emits.map((v) => opt(v)));
    const stateSel = (f, list) => {
      const s = h("select", { onchange: (e) => edit("motions.json", null, () => { if (e.target.value) k[f] = e.target.value; else delete k[f]; }) }, opt("", "— giữ như trước"));
      for (const v of list) s.append(opt(v, v, k[f] === v));
      return s;
    };
    card.append(h("div", { class: "form" },
      field("thời điểm", tIn),
      field("kiểu chuyển", h("div", { class: "ease-row" }, easeSel, curveEl, isBez ? h("span", { class: "mono", style: "font-size:11px;color:#9097ad" }, `[${k.ease.join(", ")}]`) : null)),
      field("sự kiện", h("div", {}, emitIn, dl)),
      field("mắt", stateSel("eyes", MM.EYES)),
      field("miệng", stateSel("mouth", MM.MOUTHS))));
    if (ST.key === 0) card.append(h("p", { class: "hint", style: "margin:4px 0" }, "Kiểu chuyển là cách đi TỚI key này, nên key đầu không có."));
    const kv = h("div", { class: "kv", style: "margin-top:8px" });
    for (const f of NUMERIC()) {
      if (!(f in k)) continue;
      const [a, b] = MM.RANGE[f], step = r3((b - a) / 240) || 0.01;
      const num = h("input", { type: "number", step, min: a, max: b, value: k[f] });
      const rng = h("input", { type: "range", step, min: a, max: b, value: k[f] });
      const set = (v) => edit("motions.json", `k${ST.key}${f}`, () => { k[f] = r3(clamp(Number(v), a, b)); }, "light");
      rng.oninput = (e) => { num.value = e.target.value; set(e.target.value); };
      num.onchange = (e) => { rng.value = e.target.value; set(e.target.value); };
      const curFEase = (k.eases || {})[f] || "";
      const fEase = h("select", { class: "kv-ease", disabled: ST.key === 0, title: `Kiểu chuyển riêng cho ${f}`, onchange: (e) => edit("motions.json", null, () => {
        const val = e.target.value;
        if (!val) { if (k.eases) { delete k.eases[f]; if (!Object.keys(k.eases).length) delete k.eases; } }
        else { k.eases = k.eases || {}; k.eases[f] = val; }
      }) }, opt("", "—"), ...Object.keys(MM.EASE).map((n) => opt(n, n, curFEase === n)));
      kv.append(h("span", { class: "name", title: MM.FIELD_DOC[f] || f }, f), rng, num, fEase, h("button", { class: "x", title: "bỏ khỏi key này", onclick: () => edit("motions.json", null, () => { delete k[f]; if (k.eases) { delete k.eases[f]; if (!Object.keys(k.eases).length) delete k.eases; } }) }, "✕"));
    }
    card.append(kv);
    const add = h("select", { onchange: (e) => { const f = e.target.value; if (!f) return; const v = valueAt(f, k.t); const [a, b] = MM.RANGE[f]; edit("motions.json", null, () => { k[f] = r3(clamp(v != null ? v : (MM.BASE[f] ?? 0), a, b)); }); } }, opt("", "+ thêm thông số…"));
    for (const f of NUMERIC()) if (!(f in k)) add.append(opt(f, `${f} — ${MM.FIELD_DOC[f] || ""}`));
    card.append(h("div", { class: "row" }, add));
    card.append(h("p", { class: "hint", style: "margin:4px 0 0" }, "Mẹo: kéo bàn tay trên sân khấu (chấm cam / xám) để đặt góc tay cho key ở đầu phát; giữ Shift để đổi cả độ dài tay."));
  }
  function sortKeys(keep) {
    const keys = curKeys();
    keys.sort((p, q) => p.t - q.t);
    ST.key = keys.indexOf(keep);
  }
  function keyAt(t) { const keys = curKeys(); return keys ? keys.findIndex((q) => Math.abs(q.t - t) < 0.005) : -1; }
  function addKeyAtPlayhead() {
    const keys = curKeys(); if (!keys) return;
    const t = r3(clamp(ST.t, 0, curDur()));
    const i = keyAt(t);
    if (i >= 0) { ST.key = i; renderKeyCard(); return; }
    const k = { t };
    const fields = new Set(keys.flatMap((q) => Object.keys(q)).filter((f) => MM.RANGE[f]));
    for (const f of fields) { const v = valueAt(f, t); if (typeof v === "number") k[f] = r3(v); }
    edit("motions.json", null, () => { keys.push(k); sortKeys(k); });
  }
  function dupKey() {
    const keys = curKeys(); if (!keys) return;
    const src = keys[ST.key], t = r3(Math.min(curDur(), ST.t > src.t + 0.02 ? ST.t : src.t + 0.1));
    const k = { ...clone(src), t };
    if (keyAt(t) >= 0) return;
    edit("motions.json", null, () => { keys.push(k); sortKeys(k); });
  }
  function delKey() {
    const keys = curKeys(); if (!keys || keys.length <= 2) return;
    edit("motions.json", null, () => { keys.splice(ST.key, 1); ST.key = Math.max(0, ST.key - 1); });
  }

  // check card --------------------------------------------------------------------------------------
  function lint(name) {
    const m = ST.data[name], warn = [];
    if (!m) return warn;
    const tracks = m.tracks ? Object.entries(m.tracks) : [["", m.keys || []]];
    for (const [role, keys] of tracks) {
      if (!keys.length) continue;
      const tag = role ? `[${role}] ` : "";
      if (keys[0].t !== 0) warn.push(`${tag}key đầu nên ở t = 0`);
      if (Math.abs(keys[keys.length - 1].t - m.dur) > 0.011) warn.push(`${tag}key cuối (${keys[keys.length - 1].t}) nên ở t = dur (${m.dur})`);
      if (m.loop && keys.length > 1) {
        const mo = MM.MOTIONS[role ? `${name}.${role}` : name];
        if (mo && mo._filled) {
          const a = mo._filled[0], b = mo._filled[mo._filled.length - 1];
          const diff = Object.keys(a).filter((f) => MM.RANGE[f] && typeof a[f] === "number" && Math.abs(a[f] - b[f]) > 0.02);
          if (diff.length) warn.push(`${tag}lặp: key cuối khác key đầu ở ${diff.join(", ")} (sẽ giật khi quay vòng)`);
        }
      }
    }
    return warn;
  }
  function renderCheck() {
    const card = $("#checkCard"); card.innerHTML = "";
    if (!ST.sel || ST.sel.kind !== "kf") { card.hidden = true; return; }
    card.hidden = false;
    const errs = ST.errors[ST.sel.name] || [], warn = lint(ST.sel.name);
    card.append(h("h3", {}, "Kiểm tra", h("small", {}, "MM.checkMotion")));
    if (!errs.length) card.append(h("div", { class: "check-ok" }, "✓ Hợp lệ: chạy được trong mọi cảnh"));
    else card.append(h("ul", { class: "check-bad" }, ...errs.map((e) => h("li", {}, e))));
    if (warn.length) card.append(h("ul", { class: "check-bad", style: "color:#f2c14e" }, ...warn.map((e) => h("li", {}, e))));
    // the motion's own checks (motion.checks: what it must DO, verified on the drawn character)
    const m = ST.data[ST.sel.name];
    if (!errs.length && m && Array.isArray(m.checks) && m.checks.length) {
      const key = `${ST.sel.name}|${ST.version}|${ST.charA}|${ST.charB}`;
      if (!ST._checkMemo || ST._checkMemo.key !== key) {
        let v;
        try { v = MM.MotionCard.validate(ST.sel.name, m, { charA: ST.charA, charB: ST.charB }); } catch (e) { v = { errors: [String(e.message)], checks: [] }; }
        ST._checkMemo = { key, v };
      }
      const v = ST._checkMemo.v;
      card.append(h("div", { class: "hint", style: "margin-top:6px" }, `checks (${MM.DEFS[ST.charA] ? MM.DEFS[ST.charA].name : ST.charA}):`),
        h("ul", { class: "check-list" }, ...v.errors.map((e) => h("li", { class: "bad" }, e)),
          ...v.checks.map((c) => h("li", { class: c.ok ? "ok" : "bad", title: c.detail }, `${c.ok ? "✓" : "✗"} ${c.expect}${c.why ? ` — ${c.why}` : ""} · ${c.detail}`))));
    }
  }

  // ---------------------------------------------------------------------------------- posing + drawing
  function makeActor(key, x, y, s, facing, costume) {
    const def = MM.DEFS[key] ? key : "tanu";
    const m = MM.makeMascot(def, x, y, { s, facing, seed: 0.3 });
    if (costume) { const [c, extra] = costume.split("+"); m.costume = c; m.costumeOpts = extra === "kasa" ? { kasa: true } : {}; }
    return m;
  }
  function poseAt(m, action, t) {
    m.action = MM.ACT[action] ? action : "idle"; m.actionStart = 0; m.prevAction = null; m.lip = null;
    if (m.dist == null || action === "walk" || action === "run") m.dist = t * 30;
    MM.updatePose(m, t);
  }
  /** distance walked by a duet role up to t (x is in body units) */
  function duetDist(name, t) {
    const mo = MM.MOTIONS[name]; if (!mo) return 0;
    let d = 0, prev = MM.playKeys(mo, 0).x || 0;
    for (let u = 1 / 30; u <= t; u += 1 / 30) { const x = MM.playKeys(mo, u).x || 0; d += Math.abs(x - prev); prev = x; }
    return d;
  }
  function drawProps(c, m, A) {
    if (m.pose.rodA != null && A && A.hand) MM.drawRod(c, A.hand, m.facing, m.pose.rodA, m.pose.rodBend || 0, m.s);
  }

  // ---------------------------------------------------------------------------------- a cast on a stage, as a lesson plays it
  // The Scene tab and the lesson stage draw their mascots the way the app does (web/src/engine/people.ts +
  // proc/mascotProps.ts): the two roles of a duet as a pair (placed `sep` apart around their middle, hands on each
  // other, the duet's layer order), a rod with its line and bobber (thrown at the action's `release` key), the
  // hearts of a `hug` key. Everything from the time since the action started: what you stage is what plays.
  const isOneShot = (action) => { const mo = MM.MOTIONS[action]; return !!(mo && !mo.loop); };
  /** the actions' `emit` keys that happened by t (action started at 0) */
  function emitsUntil(action, t) {
    const mo = MM.MOTIONS[action], out = [];
    if (!mo || !(mo.dur > 0)) return out;
    for (const k of mo.keys) if (k.emit) for (let n = 0; n < 200; n++) { const at = n * mo.dur + k.t; if (at > t) break; out.push({ name: k.emit, at }); if (!mo.loop) break; }
    return out;
  }
  let castScratch = null;
  const tipMemo = new Map();
  /** where the rod tip was at time `at` (the bobber leaves from there) */
  function rodTipAt(it, at) {
    const key = `${it.who}|${it.x}|${it.y}|${it.s}|${it.facing}|${it.action}|${at}`;
    if (tipMemo.has(key)) return tipMemo.get(key);
    castScratch = castScratch || Object.assign(document.createElement("canvas"), { width: LW, height: LH });
    const sc = castScratch.getContext("2d"), m = makeActor(it.who, it.x, it.y, it.s, it.facing, it.costume);
    poseAt(m, it.action, at);
    const A = MM.drawMascot(sc, m);
    const tip = A && A.hand && m.pose.rodA != null ? MM.drawRod(sc, A.hand, m.facing, m.pose.rodA, m.pose.rodBend || 0, m.s) : null;
    sc.clearRect(0, 0, LW, LH);
    if (tipMemo.size > 64) tipMemo.clear();
    tipMemo.set(key, tip);
    return tip;
  }
  function castProps(c, it, m, A, t) {
    const evs = emitsUntil(it.action, t);
    if (m.pose.rodA != null && A && A.hand) {
      const tip = MM.drawRod(c, A.hand, m.facing, m.pose.rodA, m.pose.rodBend || 0, m.s);
      const rel = evs.filter((e) => e.name === "release").pop(), from = rel ? rodTipAt(it, rel.at) : null;
      MM.drawCastLine(c, tip, MM.bobberAt(tip, rel && from ? { at: rel.at, from } : null, t, it.y + 19, m.facing || 1));
    }
    return evs;
  }
  const heartsOf = (c, evs, t, x, y) => { for (const e of evs) if (e.name === "hug" && t - e.at >= 0 && t - e.at < MM.HEARTS_SEC) MM.drawHeartsAt(c, x, y, t - e.at); };
  /** the longest one-shot action among them, + a pause: the stage replays it on this loop */
  function stageLoop(actions) { let d = 0; for (const a of actions) if (isOneShot(a)) d = Math.max(d, MM.MOTIONS[a].dur); return d > 0 ? d + 1.5 : 0; }
  /**
   * Draw a cast: list = [{ who, x, y, s, facing, costume, action, off }] (off: a time offset so idle loops do not
   * move in step; one-shot actions start at 0 as in the lesson). Returns [{ it, m, A }] for every one drawn.
   */
  function drawStageCast(c, list, t) {
    const pairs = {};
    for (const it of list) {
      const d = /^(.+)\.(A|B)$/.exec(it.action || "");
      if (d && MM.DUETS[d[1]] && !(pairs[d[1]] && pairs[d[1]][d[2]])) { (pairs[d[1]] = pairs[d[1]] || {})[d[2]] = it; it.duet = d[1]; } else it.duet = null;
    }
    const groups = [];
    for (const it of list) {
      const p = it.duet && pairs[it.duet];
      if (p && p.A && p.B) { if (p.A === it) groups.push({ y: Math.max(p.A.y, p.B.y), duet: it.duet, A: p.A, B: p.B }); }
      else groups.push({ y: it.y, it });
    }
    groups.sort((a, b) => a.y - b.y);
    const out = [];
    for (const g of groups) {
      if (!g.duet) {
        const it = g.it, tt = isOneShot(it.action) ? t : t + (it.off || 0);
        const m = makeActor(it.who, it.x, it.y, it.s, it.facing, it.costume);
        poseAt(m, it.action, tt);
        MM.groundShadow(c, m.x, m.y, m.def.height * m.s, 0);
        const A = MM.drawMascot(c, m);
        heartsOf(c, castProps(c, it, m, A, tt), tt, m.x, ((A && A.top && A.top[1]) ?? it.y - 40) - 10);
        out.push({ it, m, A });
        continue;
      }
      const D = MM.DUETS[g.duet], sep = (D.sep || 37.4) * ((g.A.s + g.B.s) / 2), dir = g.B.x >= g.A.x ? 1 : -1, mid = (g.A.x + g.B.x) / 2;
      const mk = (it, role, base, d) => {
        const m = makeActor(it.who, base, it.y, it.s, d, it.costume);
        m.baseX = base; m.dir = d; m.dist = duetDist(`${g.duet}.${role}`, t);
        poseAt(m, `${g.duet}.${role}`, t);
        m.x = Math.round(base + d * (m.pose.x || 0) * m.s);
        return m;
      };
      const mA = mk(g.A, "A", mid - (dir * sep) / 2, dir), mB = mk(g.B, "B", mid + (dir * sep) / 2, -dir);
      MM.duetContact(g.duet, mA, mB);
      for (const m of [mA, mB]) MM.groundShadow(c, m.x, m.y, m.def.height * m.s, 0);
      const anchors = new Map();
      MM.drawDuet(mA, mB, (m, extra = {}) => { const r = MM.drawMascot(c, { ...m, ...extra }); if (!extra.only) anchors.set(m, r); return r; }, g.duet);
      const tops = [...anchors.values()].map((A) => A && A.top && A.top[1]).filter(Number.isFinite);
      heartsOf(c, [...emitsUntil(`${g.duet}.A`, t), ...emitsUntil(`${g.duet}.B`, t)], t, (mA.x + mB.x) / 2, Math.min(Math.min(g.A.y, g.B.y) - 40, ...tops) - 6);
      out.push({ it: g.A, m: mA, A: anchors.get(mA) }, { it: g.B, m: mB, A: anchors.get(mB) });
    }
    return out;
  }
  const _sfxAudio = new Map();
  let _audioCtx = null;
  function playEventSfx(ev) {
    if (!ST.sfxOn || !ev) return;
    // the episodes' sound of the event (MM.Lesson.eventSfx: strand → step, reel → loom…); an event with no sound
    // file blips instead of asking for audio/sfx_<event> that does not exist
    const name = MM.Lesson.eventSfx(ev);
    const blip = () => {
      try {
        _audioCtx = _audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        const osc = _audioCtx.createOscillator(), g = _audioCtx.createGain();
        osc.type = "triangle"; osc.frequency.value = 520;
        g.gain.setValueAtTime(0.08, _audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, _audioCtx.currentTime + 0.08);
        osc.connect(g); g.connect(_audioCtx.destination);
        osc.start(); osc.stop(_audioCtx.currentTime + 0.08);
      } catch (e) { /* audio blocked */ }
    };
    if (!name) { blip(); return; }
    const fname = `audio/sfx_${name}.wav`;
    let el = _sfxAudio.get(fname);
    if (!el) { el = new Audio(fname); el.volume = 0.45; _sfxAudio.set(fname, el); }
    el.currentTime = 0;
    el.play().catch(blip);
  }
  const parseVvMouth = (s) => (s || "").split(/\s+/).filter(Boolean).map((tok) => { const [a, b] = tok.split(":"); return [Number(a), b]; });
  function updateKanaLip() {
    const txt = ($("#lipText") || {}).value || "";
    if (!txt.trim()) { ST.lip = null; ST.lipPeaks = null; ST.lipAudioUrl = null; if ($("#lipPlay")) $("#lipPlay").disabled = true; $("#lipStatus").textContent = "Gõ tiếng Nhật (kana) để nhép ngay hoặc bấm VOICEVOX."; return; }
    const tl = MM.lipTimeline(txt.replace(/\{([^|{}]+)\|([^|{}]+)\}/g, "$2").replace(/[^ぁ-んァ-ンー、。！？!?…　 ]/g, "あ"));
    ST.lip = { ...tl, audioDur: tl.duration };
    ST.lipPeaks = null;
    $("#lipStatus").textContent = `Khẩu hình kana: ${tl.marks.length} mốc (${tl.duration.toFixed(2)} s)`;
  }
  function playLipAudio() {
    if (!ST.lipAudioUrl) return;
    if (ST.lipAudio) { ST.lipAudio.pause(); ST.lipAudio.currentTime = 0; }
    ST.lipAudio = new Audio(ST.lipAudioUrl);
    ST.lipAudio.play().catch(() => {});
  }
  async function generateVoicevoxLip() {
    const txt = ($("#lipText") || {}).value.trim();
    if (!txt) { $("#lipText").focus(); return; }
    if (!ST.server) { $("#lipStatus").textContent = "Cần chạy studio_server.py + VOICEVOX để tạo tiếng thật (đang nhép theo kana)."; updateKanaLip(); return; }
    $("#lipGen").disabled = true;
    $("#lipStatus").textContent = "Đang gọi VOICEVOX…";
    try {
      const r = await fetch("api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: txt, speakerId: Number($("#lipSpeaker").value) || 3 }) });
      const js = await r.json();
      if (!r.ok) throw new Error(js.error || r.statusText);
      ST.lip = { vv: parseVvMouth(js.mouth), audioDur: js.durationSec, marks: [], duration: js.durationSec };
      ST.lipPeaks = js.peaks || null;
      ST.lipAudioUrl = js.audioDataUrl;
      $("#lipPlay").disabled = false;
      $("#lipStatus").textContent = `VOICEVOX ✓ ${js.durationSec.toFixed(2)} s`;
      playLipAudio();
    } catch (e) {
      $("#lipStatus").textContent = `VOICEVOX lỗi: ${e.message}`;
    } finally { $("#lipGen").disabled = false; }
  }
  function applyOptionalLipAndSprings(m, t, role, useSprings, skipLip) {
    if (!skipLip && role === "A" && ST.lip) {
      const mo = MM.mouthAt(ST.lip, t % Math.max(0.1, ST.lip.audioDur || ST.lip.duration || 1));
      if (mo) m.pose.mouth = mo;
    }
    if (useSprings && MM.stepSprings) {
      let sm = ST._springsMap.get(role);
      if (!sm || sm.key !== m.key) { sm = { key: m.key, springs: null, x: m.x, pose: m.pose }; ST._springsMap.set(role, sm); }
      m.springs = sm.springs;
      MM.stepSprings(m, ST._dt || 0);
      sm.springs = m.springs;
    }
  }
  /** the motion preview at time t into context c (320x200 by default, or larger for export); returns [{m, A, role}] */
  function drawMotionFrame(c, t, opts = {}) {
    const W = opts.width ?? LW, H = opts.height ?? LH, cx = opts.centerX ?? Math.floor(W / 2);
    const bd = BACKDROPS[opts.backdrop ?? ST.backdrop], out = [];
    if (opts.clear) c.clearRect(0, 0, W, H); else bd.draw(c, t, {});
    const feet = opts.feet ?? bd.feet;
    const name = opts.action ?? (ST.sel ? actionOf("A") : "idle");
    const duet = opts.duet !== undefined ? opts.duet : (ST.sel && ST.sel.kind === "kf" && isDuet(ST.sel.name) ? ST.sel.name : null);
    const s = opts.scale ?? ST.scale, fc = opts.facing ?? ST.facing;
    const useSprings = opts.springs ?? ST.springs;
    if (duet && MM.DUETS[duet]) {
      const d = MM.DUETS[duet], sep = (d.sep || 37.4) * s;
      const A = makeActor(opts.charA ?? ST.charA, 0, feet, s, fc, opts.costume ?? ST.costume), B = makeActor(opts.charB ?? ST.charB, 0, feet, s, -fc, "");
      A.baseX = cx - (fc * sep) / 2; A.dir = fc; B.baseX = cx + (fc * sep) / 2; B.dir = -fc;
      for (const [m, role] of [[A, "A"], [B, "B"]]) {
        m.x = m.baseX; m.dist = duetDist(`${duet}.${role}`, t);
        poseAt(m, `${duet}.${role}`, t);
        if (opts.poseOverride && role === "A") Object.assign(m.pose, opts.poseOverride);
        m.dist = duetDist(`${duet}.${role}`, t); m.x = m.baseX + m.dir * (m.pose.x || 0) * m.s;
        applyOptionalLipAndSprings(m, t, role, !opts.clear && useSprings, !!(opts.clear || opts.poseOverride));
      }
      MM.duetContact(duet, A, B);
      if (!opts.clear) for (const m of [A, B]) MM.groundShadow(c, m.x, m.y, m.def.height * m.s, 0);
      const anchors = new Map();
      MM.drawDuet(A, B, (m, extra = {}) => { const r = MM.drawMascot(c, { ...m, ...extra }); if (!extra.only) anchors.set(m, r); }, duet);
      for (const [m, role] of [[A, "A"], [B, "B"]]) { drawProps(c, m, anchors.get(m)); out.push({ m, A: anchors.get(m), role }); }
    } else {
      const m = makeActor(opts.charA ?? ST.charA, cx, feet, s, fc, opts.costume ?? ST.costume);
      if (opts.onion) for (const [gt, col] of opts.onion) {
        G.clearRect(0, 0, LW, LH);
        const g = makeActor(m.key, cx, feet, s, fc, opts.costume ?? ST.costume);
        poseAt(g, name, gt); MM.drawMascot(G, g);
        G.globalCompositeOperation = "source-atop"; G.fillStyle = col; G.fillRect(0, 0, LW, LH); G.globalCompositeOperation = "source-over";
        c.globalAlpha = 0.4; c.drawImage(ghost, 0, 0); c.globalAlpha = 1;
      }
      poseAt(m, name, t);
      if (opts.poseOverride) Object.assign(m.pose, opts.poseOverride);
      applyOptionalLipAndSprings(m, t, "A", !opts.clear && useSprings, !!(opts.clear || opts.poseOverride));
      if (!opts.clear) MM.groundShadow(c, m.x, m.y, m.def.height * m.s, 0);
      const A = MM.drawMascot(c, m);
      drawProps(c, m, A);
      out.push({ m, A, role: "A" });
    }
    if (!opts.clear && bd.front) bd.front(c, t, {});
    return out;
  }
  const toHi = (p) => [p[0] * SC + SC / 2, p[1] * SC + SC / 2];
  function drawGrid(c, step = 20) {
    c.save(); c.lineWidth = 1;
    for (let x = 0; x <= LW; x += step) { c.strokeStyle = x % 100 === 0 ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.18)"; c.beginPath(); c.moveTo(x * SC + 0.5, 0); c.lineTo(x * SC + 0.5, LH * SC); c.stroke(); }
    for (let y = 0; y <= LH; y += step) { c.strokeStyle = y % 100 === 0 ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.18)"; c.beginPath(); c.moveTo(0, y * SC + 0.5); c.lineTo(LW * SC, y * SC + 0.5); c.stroke(); }
    c.font = "11px ui-monospace, monospace"; c.fillStyle = "rgba(255,255,255,0.85)";
    for (let x = 0; x < LW; x += 40) c.fillText(String(x), x * SC + 3, 12);
    for (let y = 40; y < LH; y += 40) c.fillText(String(y), 3, y * SC - 3);
    c.restore();
  }
  function drawSkeleton(c, items) {
    c.save();
    for (const { m, A } of items) {
      if (!A) continue;
      const farMain = (m.pose.armMain || 0) > 0.5;
      const near = { sh: A.sh, hand: A.hand, main: !farMain }, far = { sh: A.shF, hand: A.handF, main: farMain };
      for (const arm of [far, near]) {
        if (!arm.hand) continue;
        const col = arm.main ? "#ff9d3c" : "#9fb0d0";
        if (arm.sh) {
          const [sx, sy] = toHi(arm.sh), [hx, hy] = toHi(arm.hand);
          c.strokeStyle = col; c.lineWidth = 2; c.setLineDash(arm.main ? [] : [5, 4]);
          c.beginPath(); c.moveTo(sx, sy); c.lineTo(hx, hy); c.stroke(); c.setLineDash([]);
          c.fillStyle = col; c.beginPath(); c.arc(sx, sy, 3.5, 0, Math.PI * 2); c.fill();
        }
        const [hx, hy] = toHi(arm.hand);
        c.lineWidth = 2; c.strokeStyle = "#fff"; c.fillStyle = col;
        c.beginPath(); c.arc(hx, hy, 6, 0, Math.PI * 2); c.fill(); c.stroke();
        const right = arm.sh ? arm.hand[0] >= (A.feet ? A.feet[0] : m.x) : true;
        c.font = "bold 11px BeVN, sans-serif"; c.fillStyle = "#fff"; c.strokeStyle = "rgba(0,0,0,0.6)"; c.lineWidth = 3;
        const lab = (arm === near ? (m.facing === 1 ? "P" : "T") : (m.facing === 1 ? "T" : "P")) + (arm.main ? "★" : "");
        void right;
        c.strokeText(lab, hx + 8, hy - 6); c.fillText(lab, hx + 8, hy - 6);
      }
      if (A.feet) { const [fx, fy] = toHi(A.feet); c.fillStyle = "#6fc3ff"; c.fillRect(fx - 4, fy - 1, 8, 3); }
    }
    c.restore();
  }
  function drawFlashes(c, items) {
    ST.flashes = ST.flashes.filter((f) => performance.now() - f.at < 900);
    for (const f of ST.flashes) {
      const it = items[f.role === "B" ? 1 : 0] || items[0];
      if (!it || !it.A) continue;
      const k = (performance.now() - f.at) / 900, [x, y] = toHi(it.A.top || it.A.feet);
      c.save(); c.globalAlpha = 1 - k; c.font = "bold 16px BeVN, sans-serif"; c.textAlign = "center";
      c.lineWidth = 4; c.strokeStyle = "#241505"; c.fillStyle = "#ffd166";
      c.strokeText(`♪ ${f.text}`, x, y - 16 - k * 24); c.fillText(`♪ ${f.text}`, x, y - 16 - k * 24); c.restore();
    }
  }
  function renderMotion(prevT) {
    if (!ST.sel) { D.fillStyle = "#151823"; D.fillRect(0, 0, stage.width, stage.height); return; }
    const dur = curDur(), t = ST.t;
    let onion = null;
    if (ST.onion && ST.sel.kind === "kf" && !isDuet(ST.sel.name)) {
      const keys = curKeys(), prev = [...keys].reverse().find((k) => k.t < t - 0.005), next = keys.find((k) => k.t > t + 0.005);
      onion = []; if (prev) onion.push([prev.t, "#3c8fe0"]); if (next) onion.push([next.t, "#e0483c"]);
    }
    ST.anchors = drawMotionFrame(L, t, { onion });
    D.imageSmoothingEnabled = false;
    D.drawImage(lo, 0, 0, LW, LH, 0, 0, LW * SC, LH * SC);
    if (ST.grid) drawGrid(D);
    if (ST.skel) drawSkeleton(D, ST.anchors);
    if (ST.playing && prevT != null) {
      const roles = ST.sel.kind === "kf" && isDuet(ST.sel.name) ? ["A", "B"] : ["A"];
      for (const role of roles) for (const ev of MM.motionEvents(actionOf(role), prevT, t)) {
        ST.flashes.push({ text: ev, at: performance.now(), role });
        playEventSfx(ev);
      }
    }
    drawFlashes(D, ST.anchors);
    $("#time").textContent = `${t.toFixed(2)} / ${dur.toFixed(2)} s`;
  }

  // ---------------------------------------------------------------------------------- timeline
  const TL = { gut: 104, ruler: 20, keyRow: 24, row: 17, pad: 10 };
  let tlRows = [], tlCache = { v: -1, role: null, sel: null, curves: {} };
  function tlX(t) { const w = tl.width / devicePixelRatio; return TL.gut + (t / curDur()) * (w - TL.gut - TL.pad); }
  function tlT(x) { const w = tl.width / devicePixelRatio; return clamp(((x - TL.gut) / (w - TL.gut - TL.pad)) * curDur(), 0, curDur()); }
  function drawTimeline() {
    const keys = curKeys();
    if (!keys) return;
    const fields = [...new Set(keys.flatMap((k) => Object.keys(k)))];
    tlRows = [...NUMERIC().filter((f) => fields.includes(f)), ...["eyes", "mouth", "emit"].filter((f) => fields.includes(f))];
    const lipH = ST.lip ? 22 : 0;
    const cssW = tl.clientWidth || 600, cssH = TL.ruler + TL.keyRow + tlRows.length * TL.row + lipH + 6, dpr = devicePixelRatio || 1;
    if (tl.width !== Math.round(cssW * dpr) || tl.height !== Math.round(cssH * dpr)) { tl.width = Math.round(cssW * dpr); tl.height = Math.round(cssH * dpr); tl.style.height = cssH + "px"; }
    T.setTransform(dpr, 0, 0, dpr, 0, 0);
    T.fillStyle = "#1b1f2c"; T.fillRect(0, 0, cssW, cssH);
    const dur = curDur();
    // ruler
    T.fillStyle = "#151823"; T.fillRect(TL.gut, 0, cssW - TL.gut, TL.ruler);
    const step = dur > 6 ? 0.5 : dur > 2.5 ? 0.25 : 0.1;
    T.font = "10px ui-monospace, monospace"; T.textAlign = "center";
    for (let u = 0; u <= dur + 1e-6; u += step) {
      const x = tlX(u), major = Math.abs(u / (step * 2) - Math.round(u / (step * 2))) < 1e-6 || step === 0.5;
      T.fillStyle = major ? "#8a91a8" : "#4a5068"; T.fillRect(Math.round(x), major ? 10 : 14, 1, major ? 10 : 6);
      if (major) T.fillText(String(Number(u.toFixed(2))), x, 9);
    }
    // keys row
    const y0 = TL.ruler;
    T.fillStyle = "#232838"; T.fillRect(0, y0, cssW, TL.keyRow);
    T.textAlign = "left"; T.fillStyle = "#e7e9f2"; T.font = "11px BeVN, sans-serif"; T.fillText("◆ key", 8, y0 + 16);
    // field rows with value curves
    if (tlCache.v !== ST.version || tlCache.role !== ST.role || tlCache.sel !== ST.sel.name) {
      tlCache = { v: ST.version, role: ST.role, sel: ST.sel.name, curves: {} };
      const mo = MM.MOTIONS[actionOf(ST.role)];
      if (mo && mo._filled) for (const f of tlRows) if (MM.RANGE[f]) {
        const pts = []; for (let i = 0; i <= 120; i++) { const u = (i / 120) * dur, v = MM.playKeys(mo, u)[f]; pts.push(typeof v === "number" ? v : null); }
        tlCache.curves[f] = pts;
      }
    }
    tlRows.forEach((f, i) => {
      const y = y0 + TL.keyRow + i * TL.row;
      T.fillStyle = i % 2 ? "#1d2130" : "#1a1e2b"; T.fillRect(0, y, cssW, TL.row);
      T.fillStyle = "#9097ad"; T.font = "11px BeVN, sans-serif"; T.fillText(f, 12, y + 12);
      const pts = tlCache.curves[f];
      if (pts) {
        const [a, b] = MM.RANGE[f];
        T.strokeStyle = "rgba(111,195,255,0.55)"; T.lineWidth = 1.2; T.beginPath();
        pts.forEach((v, j) => { if (v == null) return; const x = tlX((j / 120) * dur), yy = y + TL.row - 3 - ((v - a) / (b - a)) * (TL.row - 6); if (j) T.lineTo(x, yy); else T.moveTo(x, yy); });
        T.stroke();
      }
      keys.forEach((k, j) => {
        if (!(f in k)) return;
        const x = tlX(k.t);
        if (f === "eyes" || f === "mouth" || f === "emit") { T.fillStyle = j === ST.key ? "#ffd166" : "#c9cee0"; T.font = "10px BeVN, sans-serif"; T.fillText(String(k[f]).slice(0, 8), x + 3, y + 12); T.fillRect(x - 1, y + 4, 2, 9); }
        else { T.fillStyle = j === ST.key ? "#ffd166" : "#e7e9f2"; T.beginPath(); T.arc(x, y + TL.row / 2, 3, 0, Math.PI * 2); T.fill(); }
      });
    });
    // key diamonds
    keys.forEach((k, j) => {
      const x = tlX(k.t), y = y0 + TL.keyRow / 2, r = 6;
      T.fillStyle = j === ST.key ? "#ffd166" : "#c9cee0"; T.strokeStyle = "#12141c"; T.lineWidth = 1.5;
      T.beginPath(); T.moveTo(x, y - r); T.lineTo(x + r, y); T.lineTo(x, y + r); T.lineTo(x - r, y); T.closePath(); T.fill(); T.stroke();
      if (k.emit) { T.fillStyle = "#f2a24a"; T.font = "10px BeVN, sans-serif"; T.fillText("♪", x + 7, y - 2); }
    });
    // optional audio / lip-sync waveform track
    if (ST.lip) {
      const ly = y0 + TL.keyRow + tlRows.length * TL.row;
      T.fillStyle = "#161a26"; T.fillRect(0, ly, cssW, 20);
      T.fillStyle = "#7ed492"; T.font = "11px BeVN, sans-serif"; T.fillText("♪ thoại", 12, ly + 14);
      const lipDur = Math.max(0.1, ST.lip.audioDur || ST.lip.duration || dur);
      if (ST.lipPeaks && ST.lipPeaks.length) {
        const w = cssW - TL.gut - TL.pad, bw = Math.max(1.5, w / ST.lipPeaks.length);
        T.fillStyle = "rgba(126, 212, 146, 0.55)";
        ST.lipPeaks.forEach((pk, idx) => {
          const x = TL.gut + ((idx / ST.lipPeaks.length) * Math.min(lipDur, dur) / dur) * w;
          const bh = Math.max(2, pk * 16);
          T.fillRect(x, ly + 10 - bh / 2, bw * 0.75, bh);
        });
      }
      const marks = ST.lip.vv ? ST.lip.vv.map(([t, s]) => ({ t, v: s })) : (ST.lip.marks || []);
      T.fillStyle = "#ffd166"; T.font = "9px ui-monospace, monospace";
      let lastMx = -99;
      for (const mk of marks) {
        if (mk.t > dur || mk.v === "n") continue;
        const mx = tlX(mk.t);
        if (mx - lastMx >= 11) { T.fillText(mk.v, mx, ly + 16); lastMx = mx; }
      }
    }
    // playhead
    const px = tlX(ST.t);
    T.fillStyle = "#6fc3ff"; T.fillRect(Math.round(px) - 1, 0, 2, cssH);
    T.beginPath(); T.moveTo(px - 5, 0); T.lineTo(px + 5, 0); T.lineTo(px, 7); T.fill();
  }
  function tlPos(e) { const r = tl.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function tlHit(x, y) {
    const keys = curKeys(); if (!keys) return null;
    if (y < TL.ruler) return { kind: "scrub" };
    let best = null, bd = 9;
    const row = y < TL.ruler + TL.keyRow ? null : tlRows[Math.floor((y - TL.ruler - TL.keyRow) / TL.row)];
    keys.forEach((k, j) => { if (row && !(row in k)) return; const d = Math.abs(tlX(k.t) - x); if (d < bd) { bd = d; best = j; } });
    if (best != null) return { kind: "key", index: best };
    return x > TL.gut ? { kind: "scrub" } : null;
  }
  function tlDown(e) {
    if (!curKeys()) return;
    const [x, y] = tlPos(e), hit = tlHit(x, y);
    if (!hit) return;
    tl.setPointerCapture(e.pointerId);
    ST.playing = false; $("#play").textContent = "▶";
    if (hit.kind === "scrub") { ST.drag = { kind: "scrub" }; ST.t = tlT(x); return; }
    ST.key = hit.index; ST.t = curKeys()[hit.index].t; renderKeyCard();
    ST.drag = { kind: "key", key: curKeys()[hit.index], x0: x, moved: false };
  }
  function tlMove(e) {
    const [x, y] = tlPos(e);
    if (!ST.drag) { const hit = tlHit(x, y); tl.style.cursor = hit && hit.kind === "key" ? "ew-resize" : hit ? "text" : "default"; return; }
    if (ST.drag.kind === "scrub") { ST.t = tlT(x); return; }
    if (ST.drag.kind === "key" && (ST.drag.moved || Math.abs(x - ST.drag.x0) > 3)) {
      ST.drag.moved = true;
      const k = ST.drag.key, snap = e.shiftKey ? 0.001 : 0.01;
      const t = r3(Math.round(tlT(x) / snap) * snap);
      edit("motions.json", "tldrag", () => { k.t = t; sortKeys(k); }, "light");
      ST.t = t;
    }
  }
  function tlUp() { if (ST.drag && ST.drag.kind === "key" && ST.drag.moved) renderKeyCard(); ST.drag = null; }
  function tlDbl(e) {
    const [x, y] = tlPos(e);
    if (y < TL.ruler || y > TL.ruler + TL.keyRow || x < TL.gut) return;
    ST.t = r3(Math.round(tlT(x) / 0.01) * 0.01);
    addKeyAtPlayhead();
  }

  // ---------------------------------------------------------------------------------- stage pointer
  function stagePos(e) { const r = stage.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * LW, ((e.clientY - r.top) / r.height) * LH]; }
  function stageDown(e) {
    const [X, Y] = stagePos(e);
    if (ST.tab === "lesson") return lessonStageDown(e, X, Y);
    if (ST.tab === "motion") {
      if (!ST.sel || ST.sel.kind !== "kf" || !ST.skel) return;
      let best = null, bd = 7;
      for (const it of ST.anchors) {
        if (!it.A) continue;
        for (const [hand, p] of [["R", it.A.hand], ["L", it.A.handF]]) { if (!p) continue; const d = Math.hypot(p[0] - X, p[1] - Y); if (d < bd) { bd = d; best = { it, hand }; } }
      }
      if (!best) return;
      if (isDuet(ST.sel.name) && best.it.role !== ST.role) { ST.role = best.it.role; renderInspector(); }
      stage.setPointerCapture(e.pointerId);
      ST.playing = false; $("#play").textContent = "▶";
      ST.drag = { kind: "hand", hand: best.hand, role: best.it.role };
      let i = keyAt(ST.t);
      if (i < 0) { addKeyAtPlayhead(); i = keyAt(r3(ST.t)); }
      ST.key = Math.max(0, i); renderKeyCard();
      return;
    }
    if (ST.tab === "scene") sceneDown(e, X, Y);
  }
  function stageMove(e) {
    const [X, Y] = stagePos(e);
    if (ST.tab === "lesson") { if (ST.drag && ST.drag.kind === "lesson") lessonStageMove(X, Y); return; }
    if (ST.tab === "scene") { $("#coords").textContent = `x ${Math.round(X)}, y ${Math.round(Y)}`; if (ST.drag && ST.drag.kind === "actor") sceneMove(X, Y); return; }
    if (!ST.drag || ST.drag.kind !== "hand") return;
    const it = ST.anchors.find((q) => q.role === ST.drag.role); if (!it) return;
    const m = it.m, keys = curKeys(), k = keys[ST.key];
    const probe = { ...m, pose: { ...m.pose, reachR: 1, reachL: 1 } };
    MM.applyReach(probe, [X, Y], ST.drag.hand, ST.drag.hand === "R" ? MM.RANGE.armRLen[1] : MM.RANGE.armLLen[1]);
    const fA = ST.drag.hand === "R" ? "armR" : "armL", fL = ST.drag.hand === "R" ? "armRLen" : "armLLen";
    const isBiped = (m.def.skeleton || "biped") === "biped";
    edit("motions.json", "handdrag", () => {
      if (Number.isFinite(probe.pose[fA])) k[fA] = r3(clamp(probe.pose[fA], ...MM.RANGE[fA]));
      if (e.shiftKey && isBiped && Number.isFinite(probe.pose[fL])) k[fL] = r3(clamp(probe.pose[fL], ...MM.RANGE[fL]));
    }, "light");
  }
  function stageUp() {
    if (ST.drag && ST.drag.kind === "lesson") return lessonStageUp();
    if (ST.drag && (ST.drag.kind === "hand" || ST.drag.kind === "actor")) { ST.drag = null; renderInspector(); renderSceneCards(); }
  }

  // ---------------------------------------------------------------------------------- code action -> keyframes
  function convertAct() {
    if (!ST.sel || ST.sel.kind !== "act") return;
    const act = ST.sel.name, dur = clamp(Number($("#convDur").value) || 1.2, 0.2, 8), n = clamp(Math.round(Number($("#convKeys").value) || 7), 3, 16), loop = $("#convLoop").checked;
    const m = makeActor(ST.charA, 160, 180, 1, 1, "");
    const samples = [];
    for (let i = 0; i < n; i++) { const t = (i / (n - 1)) * dur; m.dist = t * 30; samples.push({ t, p: { ...MM.BASE, ...MM.ACT[act](t, m) } }); }
    const fields = NUMERIC().filter((f) => f !== "x" && f !== "gait" && samples.some((s) => typeof s.p[f] === "number" && (Math.abs(s.p[f] - samples[0].p[f]) > 1e-3 || Math.abs(s.p[f] - (MM.BASE[f] ?? 0)) > 1e-3)));
    const keys = samples.map((s, i) => {
      const k = { t: r3(s.t) };
      for (const f of fields) if (typeof s.p[f] === "number") k[f] = r3(clamp(s.p[f], ...MM.RANGE[f]));
      for (const f of ["eyes", "mouth"]) if (i === 0 || s.p[f] !== samples[i - 1].p[f]) k[f] = f === "eyes" && String(s.p[f]).startsWith("squeeze") ? "squeeze" : s.p[f];
      if (i) k.ease = "inOut";
      return k;
    });
    if (loop) { const first = keys[0], last = keys[keys.length - 1]; for (const f of fields) last[f] = first[f]; last.eyes = first.eyes; last.mouth = first.mouth; }
    for (const k of keys) for (const f of ["eyes", "mouth"]) if (k[f] != null && !(f === "eyes" ? MM.EYES : MM.MOUTHS).includes(k[f])) delete k[f];
    const name = uniqueName(`${act}_kf`);
    edit("motions.json", null, () => { ST.data[name] = { dur: r3(dur), ...(loop ? { loop: true } : {}), keys }; });
    compile(name); select("kf", name);
    setStatus(`đã chuyển ${act} → ${name} (${n} key)`);
  }

  // ---------------------------------------------------------------------------------- AI: motions
  function examplesFor() {
    const want = ["weave_hat", "cast", "hat_up", "hug_duet"];
    return want.filter((n) => ST.data[n]).map((n) => `"${n}": ${JSON.stringify(ST.data[n])}`).join("\n");
  }
  function motionPrompt(text, mode) {
    const ranges = Object.entries(MM.RANGE).map(([f, [a, b]]) => `- ${f} [${a}, ${b}]: ${MM.FIELD_DOC[f] || ""}`).join("\n");
    const acts = Object.keys(MM.ACT).filter((n) => !n.includes(".") && !n.startsWith("__")).join(", ");
    const cur = mode === "edit" && ST.sel && ST.sel.kind === "kf" ? ST.sel.name : null;
    return [
      "You animate a procedural pixel-art mascot rig: round chibi characters about 34 px tall (タヌ a tanuki, ピヨ a chick whose arms are wings, ダイフク a mochi, guests).",
      "Every pose is a set of numbers, keyframed and eased. One motion plays on every character.",
      "",
      'Answer with ONLY one JSON object: {"name": "snake_case_english_name", "motion": MOTION}. MOTION is either',
      '  a single motion: {"dur": seconds, "loop": true|false, "base": optional library action, "main": optional "R"|"L", "keys": [KEY, ...]}',
      '  or a duet (two characters): {"dur": seconds, "sep": start distance in body units (about 37), "tracks": {"A": [KEY...], "B": [KEY...]}, "main": {"A": "R", "B": "L"}, "contact": {"A": {"R": [x, y, maxLen]}}}',
      `KEY = {"t": seconds, "ease": one of ${JSON.stringify(Object.keys(MM.EASE))} (how the motion ARRIVES at this key, default inOut), "emit": optional event name, "eyes": one of ${JSON.stringify(MM.EYES)}, "mouth": one of ${JSON.stringify(MM.MOUTHS)}, plus pose numbers}.`,
      "A field a key leaves out carries over from the keys before it.",
      "",
      "Pose numbers (stay inside the ranges):",
      ranges,
      "",
      "Rules:",
      "- first key t = 0, last key t = dur, keys in time order, 3-10 keys per track; numbers with at most 3 decimals.",
      "- a loop's last key repeats the first key's values so the loop does not pop.",
      "- arm angles are radians: 0 hangs down, 1.57 points forward, 2.4-3 raised above the head, negative swings back.",
      "- animate like a 2D animator: a small anticipation the other way before a big move, then the action, then overshoot and settle;",
      '  ease "back" for overshoot, "out" for a hit or throw, "in" for a fall, "bounce" for a landing, "step" for a snap.',
      "- squash (sq > 0) on landings and before jumps, stretch (sq < 0) in the air; lean into the movement.",
      "- change eyes / mouth only where the feeling changes.",
      '- main: the arm that does the work ("R" or "L" = screen side), drawn in front of the body; the other arm supports from behind.',
      '- base: a library action the keys are layered on (e.g. "sit" for work on the floor); keys override only what they name.',
      "- duets: x = body units walked toward the partner with gait 1 while walking; reachR / reachL = 1 when that hand is on the partner at its contact point.",
      "",
      'Also write "checks" inside MOTION: 2-5 statements of what the motion must DO, verified on the drawn character (your answer comes back to you if one fails).',
      'CHECK = {"at": seconds | "start" | "end" | "all" | [from, to], "any": optional true, "who": "A"|"B" (duets), "expect": "a op b", "why": "..."}',
      `Operands: ${MM.MotionCard.CHECK_GUIDE.anchors}. Units: ${MM.MotionCard.CHECK_GUIDE.units}.`,
      `Expressions: ${MM.MotionCard.CHECK_GUIDE.expect}. Example: ${JSON.stringify(MM.MotionCard.CHECK_GUIDE.examples[0])}`,
      `Body (standing still, and with armR 2.9): ${JSON.stringify(ST._bodyRef || (ST._bodyRef = MM.MotionCard.make("x", { dur: 1, keys: [{ t: 0 }, { t: 1 }] }).guide.body))}`,
      `Library actions: ${acts}`,
      "",
      "Examples from the library:",
      examplesFor(),
      "",
      cur ? `Current motion "${cur}": ${JSON.stringify(ST.data[cur])}\nChange it as the request says, keep everything the request does not mention, and keep the name "${cur}".` : "",
      `Request (it may be Vietnamese or Japanese): ${text}`,
    ].join("\n");
  }
  // answers and cards: the same reader as the CLI (motioncard.js) — a card, {name, motion}, {"name": motion} or a motion
  const parseAnswer = (text) => MM.MotionCard.parse(text, "ai_motion");
  /** structure, the loop check and the motion's own checks on the drawn character: one list of problems */
  function checkAny(name, m) {
    try { return MM.MotionCard.problems(MM.MotionCard.validate(name, m || {}, { charA: ST.charA, charB: ST.charB })); } catch (e) { return [String(e.message)]; }
  }
  async function callAI(prompt, n) {
    const key = browserKey();
    if (key) {
      const res = await Promise.all([0.7, 1.0, 1.2].slice(0, Math.max(1, Math.min(3, n))).map((t) => geminiOnce(prompt, t, key)));
      return { texts: res.map((r) => r.text), model: res[0].model };
    }
    const r = await fetch("api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, n }) });
    const js = await r.json();
    if (!r.ok) throw new Error(js.error || r.statusText);
    return js;
  }
  async function aiMotion() {
    const text = $("#aiText").value.trim(), out = $("#aiOut");
    if (!text) { $("#aiText").focus(); return; }
    if (!aiReady()) { out.innerHTML = ""; out.append(needAiMsg()); return; }
    const mode = document.querySelector('input[name="aiMode"]:checked').value, n = Number($("#aiN").value);
    const prompt = motionPrompt(text, mode);
    out.innerHTML = ""; out.append(h("div", { class: "ai-msg" }, `AI đang viết ${n} bản…`));
    $("#aiGo").disabled = true;
    try {
      const res = await callAI(prompt, n);
      const cards = [];
      for (const txt of res.texts) {
        let item;
        try { item = parseAnswer(txt); } catch (e) { cards.push({ errs: [String(e.message)] }); continue; }
        let errs = checkAny(item.name, item.motion);
        // up to 3 repair rounds (MoVer): what failed — structure, the loop, its own checks — goes back to the model
        for (let round = 1; errs.length && round <= 3; round++) {
          try {
            if (out.firstChild) out.firstChild.textContent = `AI đang sửa (vòng ${round}/3): ${errs.length} lỗi…`;
            const fix = await callAI(`${prompt}\n\nYour previous answer:\n${JSON.stringify(item)}\nIt failed these checks:\n- ${errs.join("\n- ")}\nFix the motion (or a check that asks for something the body cannot do, e.g. short arms) and return the corrected JSON only.`, 1);
            const again = parseAnswer(fix.texts[0]); const e2 = checkAny(again.name, again.motion);
            if (e2.length <= errs.length) { item = again; errs = e2; item.repaired = round; }
          } catch (e) { break; /* keep the best answer so far */ }
        }
        cards.push({ ...item, errs });
      }
      showAiCards(cards, `${res.model}`, mode);
    } catch (e) {
      out.innerHTML = ""; out.append(h("div", { class: "ai-msg bad" }, `Lỗi AI: ${e.message}`));
    } finally { $("#aiGo").disabled = false; }
  }
  function showAiCards(cards, model, mode) {
    const out = $("#aiOut"); out.innerHTML = "";
    ST.aiCards = [];
    out.append(h("div", { class: "ai-msg" }, `${cards.length} bản · ${model} · bấm “Dùng” để đưa vào thư viện`));
    cards.forEach((c, i) => {
      const cv = h("canvas", { width: 160, height: 100 });
      const tmp = `__ai_${i}`;
      // a preview plays when the structure is sound (a failed `check` still shows what the motion does)
      const structural = c.motion ? (c.motion.tracks ? MM.checkDuet(tmp, clone(c.motion)) : MM.checkMotion(tmp, clone(c.motion))) : ["no motion"];
      if (c.motion && !structural.length) {
        try { if (c.motion.tracks) MM.defineDuet(tmp, clone(c.motion)); else MM.defineMotion(tmp, clone(c.motion)); } catch (e) { c.errs = [String(e.message)]; }
      }
      const use = h("button", { class: "primary", disabled: !c.motion, onclick: () => acceptAi(c, mode) }, c.errs.length ? "Dùng (còn lỗi)" : "Dùng");
      out.append(h("div", { class: "ai-card" }, cv, h("div", { class: "t", title: c.name }, `${c.name || "?"}${c.repaired ? ` · sửa ${c.repaired} vòng` : ""}`),
        c.motion ? h("div", { class: "hint", style: "margin:0 2px" }, `${c.motion.dur}s · ${(c.motion.keys || Object.values(c.motion.tracks || {})[0] || []).length} key${c.motion.loop ? " · lặp" : ""}`) : null,
        ...c.errs.slice(0, 3).map((e) => h("div", { class: "e" }, e)), use));
      ST.aiCards.push({ canvas: cv, name: tmp, duet: !!(c.motion && c.motion.tracks), ok: !!c.motion && !structural.length, dur: c.motion ? c.motion.dur : 1 });
    });
  }
  function acceptAi(c, mode) {
    const editing = mode === "edit" && ST.sel && ST.sel.kind === "kf" ? ST.sel.name : null;
    const name = editing || uniqueName(c.name);
    edit("motions.json", null, () => { ST.data[name] = clone(c.motion); });
    compile(name); select("kf", name);
  }
  function renderAiCards() {
    const now = performance.now() / 1000;
    for (const c of ST.aiCards) {
      if (!c.ok) continue;
      const x = c.canvas.getContext("2d"), t = now % (c.dur + 0.4);
      drawMotionFrame(L, Math.min(t, c.dur), { action: c.duet ? `${c.name}.A` : c.name, duet: c.duet ? c.name : null, scale: c.duet ? 1.1 : 1.4, backdrop: "plain" });
      x.imageSmoothingEnabled = false; x.drawImage(lo, 80, 94, 160, 100, 0, 0, 160, 100);
    }
  }
  async function copyPrompt() {
    const text = motionPrompt($("#aiText").value.trim() || "(mô tả động tác)", document.querySelector('input[name="aiMode"]:checked').value);
    try { await navigator.clipboard.writeText(text); setStatus("đã sao chép prompt ✓"); } catch (e) { $("#aiPaste").value = text; setStatus("không sao chép được: prompt nằm trong ô dán"); }
  }
  function importPasted() {
    try {
      const item = parseAnswer($("#aiPaste").value);
      showAiCards([{ ...item, errs: checkAny(item.name, item.motion) }], "dán tay", "new");
    } catch (e) { $("#aiOut").innerHTML = ""; $("#aiOut").append(h("div", { class: "ai-msg bad" }, String(e.message))); }
  }

  // ---------------------------------------------------------------------------------- motion cards (another AI edits)
  /** the frames a model that reads images will look at: the motion at each key time, side by side, labelled */
  function cardFrames(name, motion, times) {
    const duet = !!motion.tracks, CW = duet ? 200 : 120, CH = 130, sheet = document.createElement("canvas");
    sheet.width = CW * times.length; sheet.height = CH;
    const c = sheet.getContext("2d");
    c.fillStyle = "#f0ece0"; c.fillRect(0, 0, sheet.width, sheet.height);
    const tmp = "__card_sheet", cell = document.createElement("canvas");
    cell.width = CW; cell.height = CH;
    const cc = cell.getContext("2d");
    if (duet) MM.defineDuet(tmp, clone(motion)); else MM.defineMotion(tmp, clone(motion));
    try {
      times.forEach((t, i) => {
        cc.clearRect(0, 0, CW, CH);
        drawMotionFrame(cc, t, { clear: true, width: CW, height: CH, centerX: CW / 2, feet: CH - 14, action: duet ? `${tmp}.A` : tmp, duet: duet ? tmp : null, scale: 2, facing: 1, springs: false });
        c.fillStyle = "#beb4a0"; c.fillRect(i * CW, CH - 13, CW, 1);
        c.drawImage(cell, i * CW, 0);
        c.fillStyle = "#968c78"; c.fillRect(i * CW, 0, 1, CH);
        c.fillStyle = "#3c281e"; c.font = "12px ui-monospace, monospace"; c.fillText(`t=${t.toFixed(2)}s`, i * CW + 6, 14);
      });
    } finally { MM.unregisterMotion(tmp); }
    return sheet;
  }
  function cardTimes(motion, n = 8) {
    const keys = motion.tracks ? Object.values(motion.tracks).flat() : motion.keys || [];
    const set = new Set(keys.map((k) => Math.round(k.t * 100) / 100));
    for (let i = 0; set.size < n && i <= n; i++) set.add(Math.round(((i / n) * motion.dur) * 100) / 100);
    return [...set].filter((t) => t >= 0 && t <= motion.dur).sort((a, b) => a - b).slice(0, 12);
  }
  async function exportCard() {
    const out = $("#cardOut"); out.innerHTML = "";
    if (!ST.sel || ST.sel.kind !== "kf") { out.append(h("div", { class: "ai-msg bad" }, "Chọn một động tác keyframe (danh sách motions.json) trước.")); return; }
    const name = ST.sel.name, m = ST.data[name], times = cardTimes(m);
    const card = MM.MotionCard.make(name, m, { preview: { frames: `${name}.frames.png`, times, character: ST.charA } });
    const promptText = MM.MotionCard.prompt(card, ($("#cardRequest").value || "").trim());
    download(`${name}.motion.json`, JSON.stringify(card, null, 1) + "\n");
    cardFrames(name, m, times).toBlob((b) => download(`${name}.frames.png`, b, "image/png"));
    download(`${name}.prompt.md`, promptText + "\n", "text/markdown");
    let copied = false;
    try { await navigator.clipboard.writeText(promptText); copied = true; } catch (e) { /* no clipboard: the file is there */ }
    out.append(h("div", { class: "ai-msg" }, `Đã tải ${name}.motion.json, .frames.png, .prompt.md${copied ? " và chép prompt" : ""}. Gửi prompt (kèm ảnh khung nếu AI đọc được ảnh) rồi dán thẻ AI trả về vào ô dưới.`));
    window.__lastCard = card;
  }
  function checkCard(text) {
    const out = $("#cardOut"); out.innerHTML = "";
    let item;
    try { item = parseAnswer(text); } catch (e) { out.append(h("div", { class: "ai-msg bad" }, String(e.message))); return; }
    // a card names its motion; a bare motion pasted while one is selected edits the selected one
    const editing = ST.sel && ST.sel.kind === "kf" && ST.data[ST.sel.name] && !ST.data[item.name] && item.name === "ai_motion" ? ST.sel.name : null;
    const name = editing || item.name;
    let v;
    try { v = MM.MotionCard.validate(name, item.motion, { charA: ST.charA, charB: ST.charB }); } catch (e) { v = { ok: false, errors: [String(e.message)], checks: [] }; }
    const changes = MM.MotionCard.diff(ST.data[name], item.motion);
    out.append(
      h("div", { class: v.ok ? "ai-msg" : "ai-msg bad" }, v.ok ? `✓ "${name}" đạt mọi kiểm tra` : `✗ "${name}" còn ${MM.MotionCard.problems(v).length} lỗi`),
      h("ul", {}, ...v.errors.map((e) => h("li", { class: "bad" }, e)), ...v.checks.map((c) => h("li", { class: c.ok ? "ok" : "bad" }, `${c.ok ? "✓" : "✗"} ${c.expect}${c.why ? ` — ${c.why}` : ""} · ${c.detail}`))),
      h("div", { class: "hint" }, ST.data[name] ? `Khác với "${name}" hiện tại:` : "Động tác mới:"),
      h("ul", { class: "diff" }, ...changes.map((d) => h("li", {}, d))),
      h("div", { class: "row" }, h("span", { class: "grow" }),
        h("button", { id: "cardApply", class: v.ok ? "mini primary" : "mini danger", onclick: () => {
          if (!v.ok && !confirm("Thẻ còn lỗi. Vẫn áp dụng?")) return;
          edit("motions.json", null, () => { ST.data[name] = clone(item.motion); });
          compile(name); select("kf", name);
          out.prepend(h("div", { class: "ai-msg" }, `đã áp dụng vào "${name}" — Lưu để ghi motions.json`));
        } }, v.ok ? "Áp dụng" : "Áp dụng dù còn lỗi")));
    window.__lastCardCheck = { name, ok: v.ok, problems: MM.MotionCard.problems(v), diff: changes };
  }

  // ---------------------------------------------------------------------------------- export: sprite sheet + meta.json + GIF
  function renderExportList() {
    const box = $("#exList"); if (!box) return;
    ST.exPick = ST.exPick || new Set();
    box.innerHTML = "";
    const cur = ST.sel ? ST.sel.name : null;
    const names = [...motionNames().filter((n) => !isDuet(n) || n === cur), ...Object.keys(MM.ACT).filter((n) => !n.includes(".") && !ST.data[n] && !n.startsWith("__"))];
    for (const n of names) box.append(h("label", { class: "chk" }, h("input", { type: "checkbox", value: n, checked: n === cur || ST.exPick.has(n), onchange: (e) => { if (n !== cur) { if (e.target.checked) ST.exPick.add(n); else ST.exPick.delete(n); } } }), n));
  }
  // the same lock as mcp-server (pixel_processor.nearest_palette_indices): nearest colour in OKLab, so what the
  // studio shows is what mascot_export_to_story ships (weighted RGB used to differ on 4 of the cast's 26 colours)
  function srgbToOklab(r, g, b) {
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  const hex2 = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  /** lock imgData to the palette in place; `seen` (Map src hex -> palette hex) collects what went where */
  function quantizeImageData(imgData, hexColors, seen = new Map()) {
    if (!hexColors || !hexColors.length) return imgData;
    const pal = hexColors.map((hx) => {
      const s = String(hx || "").replace(/^#/, "");
      const rgb = [parseInt(s.slice(0, 2), 16) || 0, parseInt(s.slice(2, 4), 16) || 0, parseInt(s.slice(4, 6), 16) || 0];
      return { rgb, lab: srgbToOklab(...rgb), hex: hex2(...rgb) };
    });
    const memo = new Map();
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue; // like the server: only fully transparent pixels are left alone
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      let best = memo.get(key);
      if (!best) {
        const [L, A, B] = srgbToOklab(d[i], d[i + 1], d[i + 2]);
        let bestD = Infinity;
        for (const p of pal) {
          const dl = L - p.lab[0], da = A - p.lab[1], db = B - p.lab[2], dist = dl * dl + da * da + db * db;
          if (dist < bestD) { bestD = dist; best = p; }
        }
        memo.set(key, best);
        seen.set(hex2(d[i], d[i + 1], d[i + 2]), best.hex);
      }
      d[i] = best.rgb[0]; d[i + 1] = best.rgb[1]; d[i + 2] = best.rgb[2];
    }
    return imgData;
  }
  /** groups of 2+ source colours the lock painted the same, with the cast's colour names when known */
  function lockMerges(seen) {
    const names = new Map(Object.entries(MM.COLORS || {}).map(([k, v]) => [String(v).toLowerCase(), k]));
    const by = new Map();
    for (const [src, dst] of seen) { if (!by.has(dst)) by.set(dst, []); by.get(dst).push(src); }
    return [...by.entries()].filter(([, v]) => v.length > 1).map(([to, from]) => ({ to, from: from.sort().map((c) => (names.has(c) ? `${names.get(c)} ${c}` : c)) }));
  }
  async function exportSheet() {
    const outBox = $("#exOut");
    const mode = ($("#exMode") && $("#exMode").value) || "clips";
    const palName = ($("#exPalette") && $("#exPalette").value) || "";
    const palColors = palName && ST.palettes && ST.palettes[palName] ? ST.palettes[palName].colors : null;
    const fps = Number($("#exFps").value), s = Number($("#exScale").value);
    const def = MM.DEFS[ST.charA] || MM.DEFS.tanu;
    const BW = Math.max(LW, Math.ceil((def.bounds[2] - def.bounds[0] + 100) * s));
    const BH = Math.max(LH, Math.ceil((-def.bounds[1] + 56) * s));
    const FX = Math.floor(BW / 2), FY = BH - 16;
    const frames = [], clips = {};
    const cv = document.createElement("canvas"); cv.width = BW; cv.height = BH;
    const c = cv.getContext("2d", { willReadFrequently: true });
    let chosen = [];

    if (mode === "bust") {
      const specs = [
        { eyes: "dot", mouth: "smile" },
        { eyes: "dot", mouth: "a" },
        { eyes: "blink", mouth: "smile" },
        { eyes: "dot", mouth: "u" },
      ];
      clips.idle = { frames: [0, 0, 0, 0, 0, 2], fps: 3, loop: true };
      clips.talk = { frames: [1, 0, 3, 0], fps: 6, loop: true };
      for (const poseOverride of specs) {
        c.clearRect(0, 0, BW, BH);
        drawMotionFrame(c, 0, { clear: true, width: BW, height: BH, centerX: FX, feet: FY, action: "idle", duet: null, scale: s, facing: 1, springs: false, poseOverride });
        frames.push(c.getImageData(0, 0, BW, BH));
      }
    } else {
      const cur = ST.sel ? ST.sel.name : null;
      chosen = [...$("#exList").querySelectorAll("input:checked")].map((i) => i.value).sort((a, b) => (b === cur) - (a === cur));
      if (!chosen.length) { outBox.textContent = "Chọn ít nhất một động tác."; return; }
      for (const name of chosen) {
        const kf = ST.data[name], duet = kf && kf.tracks;
        if (kf && (ST.errors[name] || []).length) { outBox.textContent = `${name} còn lỗi, sửa trước khi xuất.`; return; }
        // a walk / run loops on two strides (the preview walks 30 units/s), other code actions on 1.2 s
        const stride = def.stride, dur = kf ? kf.dur : name === "walk" ? (2 * stride) / 30 : name === "run" ? (2 * 1.6 * stride) / 30 : 1.2, loop = kf ? !!kf.loop : true;
        const n = Math.max(1, Math.round(dur * fps) + (loop ? 0 : 1));
        clips[name] = { frames: [], fps, loop };
        if (!kf && name === "walk") clips[name].stridePx = Math.max(1, Math.round(stride * s));
        else if (!kf && name === "run") clips[name].stridePx = Math.max(1, Math.round(stride * 1.6 * s));
        for (let i = 0; i < n; i++) {
          const t = i / fps;
          c.clearRect(0, 0, BW, BH);
          drawMotionFrame(c, t, { clear: true, width: BW, height: BH, centerX: FX, feet: FY, action: duet ? `${name}.A` : name, duet: duet ? name : null, scale: s, facing: 1, springs: false });
          clips[name].frames.push(frames.length);
          frames.push(c.getImageData(0, 0, BW, BH));
        }
      }
    }

    // union box of every frame, 1 px margin
    let x0 = BW, y0 = BH, x1 = -1, y1 = -1;
    for (const f of frames) for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) if (f.data[(y * BW + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { outBox.textContent = "Khung trống."; return; }
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(BW - 1, x1 + 1); y1 = Math.min(BH - 1, y1 + 1);
    const fw = x1 - x0 + 1, fh = y1 - y0 + 1;
    const sheet = document.createElement("canvas"); sheet.width = fw * frames.length; sheet.height = fh;
    const sc = sheet.getContext("2d");
    const lockSeen = new Map();
    const crops = frames.map((f, i) => {
      const tmp = new ImageData(fw, fh);
      for (let y = 0; y < fh; y++) tmp.data.set(f.data.subarray(((y + y0) * BW + x0) * 4, ((y + y0) * BW + x0 + fw) * 4), y * fw * 4);
      if (palColors) quantizeImageData(tmp, palColors, lockSeen);
      sc.putImageData(tmp, i * fw, 0);
      return tmp;
    });
    const who = ST.charA + (ST.costume ? `_${ST.costume.replace("+", "_")}` : "");
    const meta = {
      spritesheet: "spritesheet.png", frameWidth: fw, frameHeight: fh, frameCount: frames.length, pivot: { x: FX - x0, y: FY - y0 },
      fps: mode === "bust" ? 6 : fps, facing: "right", clips,
      ...(mode === "bust" ? { mouths: { open: 1, small: 3, closed: 0 } } : {}),
      ...(palName ? { palette: palName } : {}),
      source: { tool: "mascot-studio", mode, character: ST.charA, partner: mode === "clips" && chosen.some((n) => isDuet(n)) ? ST.charB : undefined, costume: ST.costume || undefined, scale: s },
    };
    const gifFrames = mode === "bust" ? [0, 1, 0, 3, 0, 2].map((i) => crops[i]) : clips[chosen[0]].frames.map((i) => crops[i]);
    const gifFps = mode === "bust" ? 4 : fps;
    const gif = MM.encodeGif(gifFrames, { fps: gifFps, scale: Math.max(1, Math.floor(240 / Math.max(fw, fh))) });
    if (ST._lastGifUrl) URL.revokeObjectURL(ST._lastGifUrl);
    const gifUrl = URL.createObjectURL(new Blob([gif], { type: "image/gif" }));
    ST._lastGifUrl = gifUrl;
    const pngUrl = sheet.toDataURL("image/png");
    const bundle = `${who}_${mode === "bust" ? "bust" : chosen[0]}`.toLowerCase().replace(/[^a-z0-9_.-]+/g, "_").slice(0, 60);

    // the same sheet for other tools: Aseprite's JSON (frames array + meta.frameTags), read by Phaser, Godot importers…
    const tagFrames = mode === "bust" ? { expressions: [0, crops.length - 1] } : Object.fromEntries(Object.entries(clips).map(([n, c]) => [n, [Math.min(...c.frames), Math.max(...c.frames)]]));
    const frameMs = (i) => { for (const [n, c] of Object.entries(clips)) if (c.frames.includes(i)) return Math.round(1000 / (c.fps || fps)); return Math.round(1000 / fps); };
    const aseprite = {
      frames: crops.map((_, i) => ({
        filename: `${bundle} ${i}.png`, frame: { x: i * fw, y: 0, w: fw, h: fh }, rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: fw, h: fh }, sourceSize: { w: fw, h: fh }, duration: frameMs(i),
      })),
      meta: {
        app: "tanu-studio (labs/mascot-motion)", version: "1", image: "spritesheet.png", format: "RGBA8888",
        size: { w: fw * crops.length, h: fh }, scale: "1",
        frameTags: Object.entries(tagFrames).map(([name, [from, to]]) => ({ name, from, to, direction: "forward" })),
        pivot: meta.pivot,
      },
    };
    const payload = { "spritesheet.png": pngUrl, "meta.json": meta, "aseprite.json": aseprite };
    let gifData = null;
    if (ST.server) {
      gifData = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(new Blob([gif], { type: "image/gif" })); });
      payload["preview.gif"] = gifData;
    }

    let extraInfo = "";
    if (mode === "bust") {
      // Find opaque vertical extent of frame 0 to pick clean neckRow
      const base = crops[0];
      let topRow = fh, botRow = -1;
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          if (base.data[(y * fw + x) * 4 + 3] > 0) { if (y < topRow) topRow = y; if (y > botRow) botRow = y; }
        }
      }
      const neckRow = Math.max(2, Math.min(fh - 2, Math.round(topRow + (botRow - topRow) * 0.58)));
      const neckExtension = Math.min(3, neckRow - 1);

      const headCv = document.createElement("canvas"); headCv.width = fw * crops.length; headCv.height = neckRow;
      const hc = headCv.getContext("2d");
      for (let i = 0; i < crops.length; i++) {
        const hi = new ImageData(fw, neckRow);
        hi.data.set(crops[i].data.subarray(0, fw * neckRow * 4));
        hc.putImageData(hi, i * fw, 0);
      }

      const bodyCv = document.createElement("canvas"); bodyCv.width = fw; bodyCv.height = fh;
      const bc = bodyCv.getContext("2d");
      const bodyImg = new ImageData(new Uint8ClampedArray(base.data), fw, fh);
      for (let y = 0; y < neckRow; y++) for (let x = 0; x < fw; x++) {
        const p = (y * fw + x) * 4;
        bodyImg.data[p] = 0; bodyImg.data[p + 1] = 0; bodyImg.data[p + 2] = 0; bodyImg.data[p + 3] = 0;
      }
      // Hidden neck extension above neckRow where neckRow is opaque and all head frames cover it
      for (let r = Math.max(0, neckRow - neckExtension); r < neckRow; r++) {
        for (let x = 0; x < fw; x++) {
          const np = (neckRow * fw + x) * 4;
          if (base.data[np + 3] === 0) continue;
          let covered = true;
          for (let i = 0; i < crops.length; i++) if (crops[i].data[(r * fw + x) * 4 + 3] === 0) { covered = false; break; }
          if (covered) {
            const bp = (r * fw + x) * 4;
            bodyImg.data[bp] = base.data[np]; bodyImg.data[bp + 1] = base.data[np + 1]; bodyImg.data[bp + 2] = base.data[np + 2]; bodyImg.data[bp + 3] = base.data[np + 3];
          }
        }
      }
      bc.putImageData(bodyImg, 0, 0);

      const rigJson = {
        version: 1,
        frameWidth: fw,
        frameHeight: fh,
        neckRow,
        neckExtension,
        pivot: meta.pivot,
        ...(palName ? { palette: palName } : {}),
        body: { image: "body.png" },
        head: { sheet: "head.png", frameHeight: neckRow, frameCount: crops.length },
        fps: 6,
        clips: meta.clips,
        mouths: meta.mouths,
      };
      payload["rig.json"] = rigJson;
      payload["body.png"] = bodyCv.toDataURL("image/png");
      payload["head.png"] = headCv.toDataURL("image/png");
      extraInfo = ` · rig neck=${neckRow}`;
      // (on the website these go into the zip below)
    }

    outBox.innerHTML = "";
    outBox.append(h("img", { src: gifUrl, alt: "GIF xem thử" }), h("div", {}, `${frames.length} khung ${fw}×${fh} · pivot (${meta.pivot.x}, ${meta.pivot.y}) · ${Object.keys(clips).length} clip${palName ? ` · ${palName}` : ""}${extraInfo}`));
    const merges = palColors ? lockMerges(lockSeen) : [];
    if (merges.length) {
      outBox.append(h("div", { class: "ai-msg bad" }, `Khoá bảng màu ${palName} gộp ${merges.length} nhóm màu (mất phân biệt, ví dụ má hồng / dâu / lưỡi):`,
        h("ul", {}, merges.map((g) => h("li", {}, `${g.from.join(" + ")} → ${g.to}`))),
        palName !== "mascot_cast" && ST.palettes.mascot_cast ? "Bảng mascot_cast giữ đủ mọi màu của dàn nhân vật." : ""));
    }
    meta.lockMerged = merges.length || undefined;
    if (ST.server) {
      const r = await fetch("api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: bundle, files: payload }) });
      const js = await r.json();
      outBox.append(h("div", {}, r.ok ? `Đã ghi: ${js.written.join(", ")}` : `Lỗi: ${js.error}`));
    } else {
      // the website: one zip with everything (several downloads at once get blocked by browsers)
      const files = [
        { name: "spritesheet.png", data: dataUrlBytes(pngUrl) },
        { name: "meta.json", data: JSON.stringify(meta, null, 1) + "\n" },
        { name: "aseprite.json", data: JSON.stringify(aseprite, null, 1) + "\n" },
        { name: "preview.gif", data: gif instanceof Uint8Array ? gif : new Uint8Array(gif) },
      ];
      if (payload["rig.json"]) {
        files.push({ name: "rig.json", data: JSON.stringify(payload["rig.json"], null, 2) + "\n" },
          { name: "body.png", data: dataUrlBytes(payload["body.png"]) }, { name: "head.png", data: dataUrlBytes(payload["head.png"]) });
      }
      download(`${bundle}.zip`, zipStore(files));
      outBox.append(h("div", {}, `Đã tải ${bundle}.zip (${files.map((f) => f.name).join(", ")})`));
    }
    window.__lastExport = { meta, bundle, aseprite };
  }

  // ---------------------------------------------------------------------------------- characters tab
  const DEMO_ACTS = ["idle", "walk", "wave", "bow", "happy", "surprise", "think", "sit"];
  function renderCharLists() {
    const cl = $("#castList"), gl = $("#guestList"); if (!cl) return;
    cl.innerHTML = ""; gl.innerHTML = "";
    for (const k of Object.keys(MM.DEFS)) {
      if (k.startsWith("__")) continue;
      const li = h("li", { class: ST.charSel === k ? "on" : "", onclick: () => { ST.charSel = k; renderCharLists(); renderCharCard(); } },
        h("span", { class: "grow" }, `${MM.DEFS[k].name}`), h("span", { class: "tag" }, k), ST.chars.guests[k] ? h("span", { class: "tag loop" }, "json") : null);
      (CAST.includes(k) ? cl : gl).append(li);
    }
  }
  function renderCharCard() {
    const card = $("#charCard"); if (!card) return;
    card.innerHTML = "";
    const k = ST.charSel, def = MM.DEFS[k];
    if (!def) return;
    if (CAST.includes(k)) {
      card.append(h("h3", {}, def.name, h("small", {}, "dàn chính · bảng màu")));
      for (const grp of [k, "face"]) {
        const box = h("div", { class: "swatches" });
        for (const c of MM.PALETTE_GROUPS[grp]) {
          box.append(h("label", { title: c }, h("input", { type: "color", value: MM.COLORS[c], oninput: (e) => edit("characters.json", `pal${c}`, () => {
            if (e.target.value.toLowerCase() === MM.DEFAULT_COLORS[c].toLowerCase()) delete ST.chars.palette[c]; else ST.chars.palette[c] = e.target.value;
          }, "light") }), c));
        }
        card.append(h("div", { class: "row", style: "margin-top:8px" }, h("strong", {}, grp === "face" ? "Mặt (chung)" : "Thân"), h("span", { class: "grow" }),
          h("button", { class: "mini", onclick: () => edit("characters.json", null, () => { for (const c of MM.PALETTE_GROUPS[grp]) delete ST.chars.palette[c]; }) }, "Mặc định")), box);
      }
      card.append(h("p", { class: "hint" }, "Màu lá dùng chung giữa タヌ và ダイフク. Lưu vào characters.json; mọi trang demo đọc file này qua MM.loadData()."));
      return;
    }
    const own = ST.chars.guests[k];
    if (!own) {
      card.append(h("h3", {}, def.name, h("small", {}, `khách viết sẵn trong lõi mascot (${def.spec ? def.spec.kind : "?"})`)),
        h("pre", { class: "mono", style: "white-space:pre-wrap;font-size:11px;color:#9097ad;max-height:200px;overflow:auto" }, JSON.stringify(def.spec || {}, null, 1)),
        h("button", { class: "primary", onclick: () => cloneGuest(k) }, "Nhân bản thành khách mới để sửa"));
      return;
    }
    const spec = own, sc = MM.GUEST_SCHEMA[spec.kind];
    const set = (f, v, tag) => edit("characters.json", tag, () => { if (v === "" || v == null || v === false) delete spec[f]; else spec[f] = v; }, tag ? "light" : "full");
    const keyIn = h("input", { type: "text", value: k, onchange: (e) => renameGuest(k, e.target.value) });
    const rows = [field("mã", keyIn), field("tên", h("input", { type: "text", value: spec.name, onchange: (e) => set("name", e.target.value) }))];
    if (spec.kind === "biped") {
      const sel = (f, list) => h("select", { onchange: (e) => set(f, e.target.value) }, ...list.map((v) => opt(v, v, (spec[f] || list[0]) === v)));
      rows.push(...field("tai", sel("ears", sc.ears)), ...field("đuôi", sel("tail", sc.tail)));
      rows.push(...field("chi tiết", h("div", { class: "row", style: "margin:0" }, ...sc.flags.map((f) => h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!spec[f], onchange: (e) => set(f, e.target.checked) }), f)))));
      rows.push(...field("nơ", h("div", { class: "row", style: "margin:0" }, h("input", { type: "checkbox", checked: !!spec.bowtie, onchange: (e) => set("bowtie", e.target.checked ? "#e2483d" : "") }),
        spec.bowtie ? h("input", { type: "color", value: spec.bowtie, oninput: (e) => set("bowtie", e.target.value, "bow") }) : null)));
      rows.push(...field("cao", h("input", { type: "range", min: 24, max: 44, step: 1, value: spec.height || 32, oninput: (e) => set("height", Number(e.target.value), "height") })));
    }
    card.append(h("h3", {}, spec.name, h("small", {}, `khách · ${spec.kind}`), h("span", { class: "grow" }), h("button", { class: "mini danger", onclick: () => deleteGuest(k) }, "Xoá")), h("div", { class: "form" }, ...rows));
    const box = h("div", { class: "swatches", style: "margin-top:8px" });
    for (const c of sc.colors) {
      const v = (spec.colors || {})[c];
      box.append(h("label", { title: c }, h("input", { type: "color", value: v || "#888888", oninput: (e) => edit("characters.json", `gc${c}`, () => { spec.colors[c] = e.target.value; }, "light") }),
        sc.optional.includes(c) && v ? h("button", { class: "x", title: "bỏ", onclick: () => edit("characters.json", null, () => { delete spec.colors[c]; }) }, "✕") : null, c + (sc.optional.includes(c) && !v ? " (–)" : "")));
    }
    card.append(box);
    const errs = MM.checkCharacter(k, spec);
    card.append(errs.length ? h("ul", { class: "check-bad" }, ...errs.map((e) => h("li", {}, e))) : h("div", { class: "check-ok", style: "margin-top:6px" }, "✓ Hợp lệ: làm được mọi động tác của thư viện"));
  }
  /** where a guest character is cast: scenes.json actors (unsaved data) and the lessons ("kind": "mascot:<key>") */
  async function guestUsagesOf(k) {
    const scenes = Object.entries(ST.scenes.scenes || {}).filter(([, sc]) => (sc.actors || []).some((a) => a.who === k)).map(([n]) => `scenes.json: ${n}`);
    const lessons = [];
    if (ST.server) {
      try { const r = await fetch(`api/usage?kind=guest&name=${encodeURIComponent(k)}`, { cache: "no-store" }); if (r.ok) lessons.push(...(await r.json()).usedBy); } catch (e) { /* offline */ }
    } else {
      const pat = new RegExp(`["']mascot:${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`);
      for (const [f, t] of Object.entries(await sourceTexts())) if (f.startsWith("stories/") && pat.test(t)) lessons.push(f);
    }
    return { scenes, lessons };
  }
  window.__studioGuestUsages = guestUsagesOf;
  function uniqueGuest(base) {
    base = (base || "guest").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "guest";
    if (!/^[a-z]/.test(base)) base = "g_" + base;
    let n = base.slice(0, 20), i = 2;
    while (MM.DEFS[n]) n = `${base.slice(0, 18)}${i++}`;
    return n;
  }
  function cloneGuest(k) {
    const spec = clone(MM.DEFS[k].spec), key = uniqueGuest(k + "2");
    spec.name = spec.name + "２";
    edit("characters.json", null, () => { ST.chars.guests[key] = spec; });
    ST.charSel = key; renderCharLists(); renderCharCard();
  }
  function newGuest(kind) { cloneGuest(kind === "bird" ? "tsuru" : "neko"); }
  async function renameGuest(old, want) {
    const norm = (want || "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    if (want === old || norm === old) { renderCharCard(); return; }
    const key = uniqueGuest(want);
    const { lessons } = await guestUsagesOf(old);
    if (lessons.length && !confirm(`Khách "${old}" đang có trong bài:\n  ${lessons.join("\n  ")}\n\nCác bài này KHÔNG tự đổi theo mã mới "${key}" — nhân vật đó sẽ không hiện. Vẫn đổi mã?`)) { renderCharCard(); return; }
    edit("characters.json", null, () => { const out = {}; for (const [k, v] of Object.entries(ST.chars.guests)) out[k === old ? key : k] = v; ST.chars.guests = out; delete MM.DEFS[old]; });
    // the scenes that cast it follow the new key (they drew タヌ in its place, and saved the dead key)
    let sceneHit = false;
    for (const sc of Object.values(ST.scenes.scenes || {})) for (const a of sc.actors || []) if (a.who === old) { a.who = key; sceneHit = true; }
    if (sceneHit) { ST.dirty.add("scenes.json"); saveDraft(); markDirty(); renderSceneCards(); }
    if (ST.charA === old) ST.charA = key;
    if (ST.charB === old) ST.charB = key;
    ST.charSel = key; fillCharSelects(); renderCharLists(); renderCharCard();
  }
  async function deleteGuest(k) {
    const { scenes, lessons } = await guestUsagesOf(k), used = [...scenes, ...lessons];
    const msg = used.length
      ? `Khách "${k}" đang được dùng ở:\n  ${used.join("\n  ")}\n\nXoá thì những chỗ đó không còn nhân vật này (cảnh vẽ タヌ thay vào). Vẫn xoá?`
      : `Xoá khách "${k}"?`;
    if (!confirm(msg)) return;
    edit("characters.json", null, () => { delete ST.chars.guests[k]; delete MM.DEFS[k]; });
    if (ST.charA === k) ST.charA = "tanu";
    if (ST.charB === k) ST.charB = "piyo";
    ST.charSel = "tanu"; fillCharSelects(); renderCharLists(); renderCharCard();
  }
  function renderChar() {
    MM.R(L, 0, 0, LW, LH, "#d7ebd9");
    const k = ST.charSel, t = ST.charT;
    for (let i = 0; i < DEMO_ACTS.length; i++) {
      const cx = 40 + (i % 4) * 80, fy = 88 + Math.floor(i / 4) * 100;
      MM.R(L, cx - 38, fy - 2, 76, 1, "#b9d6a8");
      const m = makeActor(k, cx - 4 * ST.charFacing, fy, 1.35, ST.charFacing, ST.charCostume);
      poseAt(m, DEMO_ACTS[i], t);
      MM.groundShadow(L, m.x, m.y, m.def.height * m.s, 0);
      MM.drawMascot(L, m);
    }
    D.imageSmoothingEnabled = false;
    D.drawImage(lo, 0, 0, LW, LH, 0, 0, LW * SC, LH * SC);
    D.save(); D.font = "14px BeVN, sans-serif"; D.textAlign = "center"; D.fillStyle = "#3d5a40";
    for (let i = 0; i < DEMO_ACTS.length; i++) D.fillText(DEMO_ACTS[i], (40 + (i % 4) * 80) * SC, (88 + Math.floor(i / 4) * 100) * SC + 22);
    D.restore();
  }
  /** the ✨ prompt for a new guest character (motioncard.js MM.CharacterCard: the same text as character_card.mjs) */
  const characterPrompt = (text) => MM.CharacterCard.prompt(text);
  const parseCharacterAnswer = (text) => MM.CharacterCard.parse(text);
  function showCharCards(cards, model) {
    const out = $("#aiCharOut"); out.innerHTML = "";
    ST.charCards = [];
    out.append(h("div", { class: "ai-msg" }, `${cards.length} bản · ${model} · bấm “Dùng” để thêm vào khách mời`));
    cards.forEach((c, i) => {
      const cv = h("canvas", { width: 160, height: 100 }), tmpKey = `__ai_c${i}`;
      if (c.spec && !c.errs.length) MM.DEFS[tmpKey] = c.spec.kind === "bird" ? MM.makeBird(c.spec) : MM.makeBiped(c.spec);
      out.append(h("div", { class: "ai-card" }, cv,
        h("div", { class: "t" }, c.spec ? `${c.spec.name || c.key} (${c.key})${c.repaired ? " · đã sửa" : ""}` : "?"),
        ...c.errs.slice(0, 3).map((e) => h("div", { class: "e" }, e)),
        h("button", { class: "primary", disabled: !c.spec || c.errs.length > 0, onclick: () => {
          const key = uniqueGuest(c.key);
          edit("characters.json", null, () => { ST.chars.guests[key] = clone(c.spec); });
          ST.charSel = key; fillCharSelects(); renderCharLists(); renderCharCard();
        } }, "Dùng")));
      if (c.spec && !c.errs.length) ST.charCards.push({ canvas: cv, key: tmpKey });
    });
  }
  async function aiCharacter() {
    const text = $("#aiCharText").value.trim(), out = $("#aiCharOut");
    if (!text) { $("#aiCharText").focus(); return; }
    if (!aiReady()) { out.innerHTML = ""; out.append(needAiMsg()); return; }
    const prompt = characterPrompt(text);
    out.innerHTML = ""; out.append(h("div", { class: "ai-msg" }, "AI đang thiết kế…"));
    $("#aiCharGo").disabled = true;
    try {
      const res = await callAI(prompt, 2);
      const cards = [];
      for (const txt of res.texts) {
        let item;
        try { item = parseCharacterAnswer(txt); } catch (e) { cards.push({ errs: [String(e.message)] }); continue; }
        let errs = MM.checkCharacter(item.key, item.spec);
        if (errs.length) {
          try {
            const fix = await callAI(`${prompt}\n\nYour previous answer:\n${JSON.stringify(item)}\nIt failed these checks:\n- ${errs.join("\n- ")}\nReturn the corrected JSON only.`, 1);
            const again = parseCharacterAnswer(fix.texts[0]); const e2 = MM.checkCharacter(again.key, again.spec);
            if (e2.length < errs.length) { item = again; errs = e2; item.repaired = true; }
          } catch (e) { /* keep first answer */ }
        }
        cards.push({ ...item, errs });
      }
      showCharCards(cards, `${res.model}`);
    } catch (e) { out.innerHTML = ""; out.append(h("div", { class: "ai-msg bad" }, `Lỗi AI: ${e.message}`)); }
    finally { $("#aiCharGo").disabled = false; }
  }
  async function copyCharacterPrompt() {
    const text = characterPrompt($("#aiCharText").value.trim() || "(mô tả nhân vật)");
    try { await navigator.clipboard.writeText(text); setStatus("đã sao chép prompt nhân vật ✓"); } catch (e) { $("#aiCharPaste").value = text; setStatus("không sao chép được: prompt nằm trong ô dán"); }
  }
  function importPastedChar() {
    try {
      const item = parseCharacterAnswer($("#aiCharPaste").value);
      showCharCards([{ ...item, errs: MM.checkCharacter(item.key, item.spec) }], "dán tay");
    } catch (e) { $("#aiCharOut").innerHTML = ""; $("#aiCharOut").append(h("div", { class: "ai-msg bad" }, String(e.message))); }
  }
  function renderCharCards() {
    const t = performance.now() / 1000;
    for (const c of ST.charCards) {
      MM.R(L, 0, 0, 160, 100, "#d7ebd9");
      for (const [i, act] of [[0, "wave"], [1, "walk"]]) { const m = makeActor(c.key, 45 + i * 70, 88, 1.6, 1, ""); poseAt(m, act, t); MM.drawMascot(L, m); }
      const x = c.canvas.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(lo, 0, 0, 160, 100, 0, 0, 160, 100);
    }
  }

  // ---------------------------------------------------------------------------------- scenes tab
  const curScene = () => (ST.sceneSel ? ST.scenes.scenes[ST.sceneSel] : null);
  function renderSceneList() {
    const ul = $("#sceneList"); if (!ul) return;
    ul.innerHTML = "";
    for (const n of Object.keys(ST.scenes.scenes)) ul.append(h("li", { class: n === ST.sceneSel ? "on" : "", onclick: () => { ST.sceneSel = n; ST.actorSel = 0; renderSceneList(); renderSceneCards(); } }, h("span", { class: "grow" }, n), h("span", { class: "tag" }, BACKDROPS[ST.scenes.scenes[n].set] ? BACKDROPS[ST.scenes.scenes[n].set].label : "?")));
  }
  function newScene() {
    let n = "scene", i = 2; while (ST.scenes.scenes[n]) n = `scene_${i++}`;
    edit("scenes.json", null, () => { ST.scenes.scenes[n] = { set: "village", params: { tod: 0, cam: 40 }, actors: [{ who: "tanu", action: "idle", x: 120, y: MM.FEET, s: 1.4, facing: 1 }, { who: "piyo", action: "wave", x: 190, y: MM.FEET, s: 1.4, facing: -1 }] }; });
    ST.sceneSel = n; ST.actorSel = 0; renderSceneList(); renderSceneCards();
  }
  function renderSceneCards() {
    const sc = curScene(), card = $("#sceneCard"), ac = $("#actorCard"); if (!card) return;
    card.innerHTML = ""; ac.innerHTML = "";
    if (!sc) { card.append(h("h3", {}, "Chưa có cảnh"), h("button", { class: "primary", onclick: newScene }, "+ Cảnh mới")); return; }
    const name = ST.sceneSel, bd = BACKDROPS[sc.set] || BACKDROPS.plain;
    const setSel = h("select", { onchange: (e) => edit("scenes.json", null, () => { sc.set = e.target.value; sc.params = {}; for (const a of sc.actors) a.y = BACKDROPS[sc.set].feet; }) });
    for (const [k, v] of Object.entries(BACKDROPS)) setSel.append(opt(k, v.label, k === sc.set));
    const rows = [field("tên", h("input", { type: "text", value: name, onchange: (e) => renameScene(name, e.target.value) })), field("bối cảnh", setSel)];
    for (const [kn, [a, b, step, label]] of Object.entries(bd.knobs || {})) {
      rows.push(...field(label, h("input", { type: "range", min: a, max: b, step, value: (sc.params || {})[kn] ?? a, oninput: (e) => edit("scenes.json", `kn${kn}`, () => { sc.params = sc.params || {}; sc.params[kn] = Number(e.target.value); }, "light") })));
    }
    card.append(h("h3", {}, "Cảnh", h("span", { class: "grow" }),
      h("button", { class: "mini primary", title: "Chèn cảnh này (bối cảnh, vị trí, hướng, động tác, trang phục) vào bài đang mở ở tab Bài học", onclick: () => insertStagedScene(name, sc) }, "→ Chèn vào bài"),
      h("button", { class: "mini danger", onclick: () => { if (confirm(`Xoá cảnh "${name}"?`)) { edit("scenes.json", null, () => { delete ST.scenes.scenes[name]; }); ST.sceneSel = Object.keys(ST.scenes.scenes)[0] || null; renderSceneList(); renderSceneCards(); } } }, "Xoá")),
      h("div", { class: "form" }, ...rows), h("p", { class: "hint" }, "Kéo nhân vật trên sân khấu để đặt chỗ; lưới 320×200 để đặt đúng vùng chạm / kéo cho truyện."));
    ac.append(h("h3", {}, `Diễn viên (${sc.actors.length})`, h("span", { class: "grow" }), h("button", { class: "mini", onclick: () => edit("scenes.json", null, () => { sc.actors.push({ who: "daifuku", action: "idle", x: 160, y: bd.feet, s: 1.4, facing: 1 }); ST.actorSel = sc.actors.length - 1; }) }, "+ thêm")));
    const acts = [...Object.keys(MM.ACT).filter((n) => !n.startsWith("__"))];
    const box = h("div", { class: "actors" });
    sc.actors.forEach((a, i) => {
      const upd = (f, v, tag) => edit("scenes.json", tag, () => { a[f] = v; }, tag ? "light" : "full");
      const whoSel = h("select", { onchange: (e) => upd("who", e.target.value) }, ...Object.keys(MM.DEFS).filter((k) => !k.startsWith("__")).map((k) => opt(k, MM.DEFS[k].name, a.who === k)));
      const actSel = h("select", { onchange: (e) => upd("action", e.target.value) }, ...acts.map((n) => opt(n, n, a.action === n)));
      const cosSel = h("select", { onchange: (e) => upd("costume", e.target.value || undefined) }, opt("", "—"), ...Object.keys(MM.COSTUMES).map((k) => opt(k, k, a.costume === k)), opt("ojiisan+kasa", "ojiisan + nón", a.costume === "ojiisan+kasa"));
      box.append(h("div", { class: "actor" + (i === ST.actorSel ? " on" : ""), onclick: () => { if (ST.actorSel !== i) { ST.actorSel = i; renderSceneCards(); } } },
        h("div", { class: "row", style: "margin:0 0 4px" }, whoSel, actSel, h("span", { class: "grow" }), h("button", { class: "x", title: "bỏ", onclick: (e) => { e.stopPropagation(); edit("scenes.json", null, () => { sc.actors.splice(i, 1); ST.actorSel = 0; }); } }, "✕")),
        h("div", { class: "row", style: "margin:0" },
          h("label", {}, "x", h("input", { type: "number", value: a.x, style: "width:56px", onchange: (e) => upd("x", Number(e.target.value)) })),
          h("label", {}, "y", h("input", { type: "number", value: a.y, style: "width:56px", onchange: (e) => upd("y", Number(e.target.value)) })),
          h("label", {}, "cỡ", h("input", { type: "number", value: a.s, step: 0.1, min: 0.5, max: 4, style: "width:52px", onchange: (e) => upd("s", Number(e.target.value)) })),
          h("button", { class: "mini", onclick: () => upd("facing", -(a.facing || 1)) }, (a.facing || 1) > 0 ? "→" : "←"), cosSel)));
    });
    ac.append(box);
  }
  function renameScene(old, want) {
    const n = (want || "").trim().replace(/[^\w.-]+/g, "_");
    if (!n || n === old || ST.scenes.scenes[n]) return;
    edit("scenes.json", null, () => { const out = {}; for (const [k, v] of Object.entries(ST.scenes.scenes)) out[k === old ? n : k] = v; ST.scenes.scenes = out; });
    ST.sceneSel = n; renderSceneList(); renderSceneCards();
  }
  let sceneItems = [];
  function renderScene() {
    const sc = curScene();
    if (!sc) { D.fillStyle = "#151823"; D.fillRect(0, 0, stage.width, stage.height); return; }
    const bd = BACKDROPS[sc.set] || BACKDROPS.plain, p = sc.params || {};
    const list = sc.actors.map((a, i) => ({ a, i, who: a.who, x: a.x, y: a.y, s: a.s || 1, facing: a.facing || 1, costume: a.costume, action: a.action || "idle", off: i * 0.37 }));
    const loop = stageLoop(list.map((it) => it.action)), t = loop ? ST.sceneT % loop : ST.sceneT;
    bd.draw(L, t, p);
    sceneItems = drawStageCast(L, list, t).map(({ it, m, A }) => ({ a: it.a, i: it.i, m, A }));
    if (bd.front) bd.front(L, t, p);
    D.imageSmoothingEnabled = false;
    D.drawImage(lo, 0, 0, LW, LH, 0, 0, LW * SC, LH * SC);
    if (ST.sceneGrid) drawGrid(D);
    const sel = sceneItems.find((q) => q.i === ST.actorSel);
    if (sel) {
      const [x0, y0, x1, y1] = actorBox(sel);
      D.save(); D.strokeStyle = "#f2a24a"; D.setLineDash([6, 4]); D.lineWidth = 2; D.strokeRect(x0 * SC, y0 * SC, (x1 - x0) * SC, (y1 - y0) * SC);
      D.setLineDash([]); D.fillStyle = "#f2a24a"; D.font = "12px ui-monospace, monospace"; D.fillText(`${sel.a.who} (${Math.round(sel.a.x)}, ${Math.round(sel.a.y)})`, x0 * SC, y0 * SC - 6); D.restore();
    }
  }
  function actorBox(it) { const s = it.m.s, b = it.m.def.bounds; return [it.m.x + b[0] * s * 0.8, it.m.y + b[1] * s, it.m.x + b[2] * s * 0.8, it.m.y + 2 * s]; }
  function sceneDown(e, X, Y) {
    const hit = [...sceneItems].reverse().find((it) => { const [x0, y0, x1, y1] = actorBox(it); return X >= x0 && X <= x1 && Y >= y0 && Y <= y1; });
    if (!hit) return;
    stage.setPointerCapture(e.pointerId);
    ST.actorSel = hit.i;
    ST.drag = { kind: "actor", i: hit.i, dx: hit.a.x - X, dy: hit.a.y - Y };
    renderSceneCards();
  }
  function sceneMove(X, Y) {
    const sc = curScene(), a = sc && sc.actors[ST.drag.i]; if (!a) return;
    edit("scenes.json", "actordrag", () => { a.x = Math.round(X + ST.drag.dx); a.y = Math.round(Y + ST.drag.dy); }, "light");
  }


  // ---------------------------------------------------------------------------------- lesson tab (story.json)
  // Open a lesson of the main app, edit it scene by scene as JSON, check it (MM.Lesson.quickCheck here, the
  // real content_validator through studio_server.py) and play the UNSAVED edit in the app (iframe ?preview=studio,
  // web/src/utils/studioPreview.ts). Mascot actions are checked against the motions as they are in the Studio now.
  // saved: story.json as last read from / written to disk (JSON string); savedVersion: its version on the server;
  // base / version: the hash and server version of the story.json the edits on screen were made on — saved's, or an
  // older one's for a restored draft begun before story.json changed (a save from another version is refused with
  // 409, so a draft restored twice still asks before writing over what was saved since); downloaded: what the
  // website last handed out as story.json
  // audioBase: audioUrl → the words / voice its clip was made for (from story.json on disk when opened; see
  // MM.Lesson.audioBaseline): a line whose words changed is flagged and previewed without its old clip
  // session: which opening of a lesson the editor holds (a save / check / package answered after another lesson —
  // or this one again — was opened must not touch it)
  let lessonSessions = 0;
  const LS = { list: null, id: null, story: null, saved: null, savedVersion: null, base: null, version: null, downloaded: null, saving: false, audioBase: {}, session: 0, indent: 1, generator: null, scene: 0, quick: null, full: null, fullFor: null, parseErr: null, previewOrigin: null,
    view: "preview", pick: null, voicing: false };
  const APP_KEY = "studio.appUrl";
  let lessonTimer = 0;
  function defaultAppUrl() {
    // on the website the studio is <site>/labs/mascot-motion/studio.html; on this machine studio_server.py serves the
    // built app at /app/ (`app` in /api/status, when web/dist is built); else the app is `npm run dev`
    if (/\/labs\/mascot-motion\//.test(location.pathname)) return new URL("../../", location.href).toString();
    if (ST.app) return new URL(ST.app, location.href).toString();
    return "http://127.0.0.1:5173/";
  }
  const appUrl = () => ($("#lessonApp").value || "").trim() || defaultAppUrl();
  // text in the editor that is not valid JSON yet is an unsaved change too
  const lessonDirty = () => !!LS.story && (JSON.stringify(LS.story) !== LS.saved || !!LS.parseErr);

  // Drafts: every unsaved lesson edit (raw editor text included) is kept in this browser per lesson, until it is saved
  // or explicitly thrown away, so a reload, a closed tab or opening another lesson never loses it.
  // Each tab writes its OWN draft (studio.lessonDraft.<lesson>.<tab>): two tabs editing one lesson used to share one
  // key, and the second tab to leave wrote over the first one's edits. A page deletes only its own draft (or one the
  // user restored into it or chose to throw away); opening a lesson with several drafts lets the user pick one.
  // A draft also keeps audioBase: which words each clip made in this session was made for (a restored draft would
  // otherwise play a clip of old words again).
  const TAB = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  /**
   * The key this page writes lesson id's draft to: studio.lessonDraft.<id>.<tab>, or a fresh one (<tab>~<n>) once this
   * page opened the lesson WITHOUT taking the draft its key held — "Mở bản trên đĩa (giữ các nháp)", or another tab's
   * draft restored. That draft then stays where it is ("bản trước của tab này"): leaving the clean lesson used to
   * delete it, and moving it away needed a copy, which a full storage refused after the screen had switched.
   * A Map: lesson ids are the author's words, and a plain object answered "constructor" with Object itself.
   */
  const ownDraftKeys = new Map();
  const LESSON_DRAFT = (id) => ownDraftKeys.get(id) || `studio.lessonDraft.${id}.${TAB}`;
  let draftKeySeq = 0;
  function freshDraftKey(id) {
    ownDraftKeys.set(id, `studio.lessonDraft.${id}.${TAB}~${Date.now().toString(36)}${(draftKeySeq++).toString(36)}`);
  }
  const OLD_LESSON_DRAFT = (id) => `studio.lessonDraft.${id}`; // one draft per lesson (the Studio before per-tab drafts)
  let lessonDraftTimer = 0;
  function saveLessonDraft() { clearTimeout(lessonDraftTimer); lessonDraftTimer = setTimeout(writeLessonDraft, 300); }
  /**
   * write (or, with nothing unsaved, delete) this page's draft of the open lesson. Returns false when an unsaved edit
   * could NOT be kept (storage full or blocked): leaving the lesson then loses it, so the caller asks first.
   * The draft records the story.json its edits were made on (LS.base / LS.version), which for a restored draft is the
   * one IT began on: written as the disk's now, a draft restored a second time looked current and its save went
   * through over what another tab had saved in between.
   */
  function writeLessonDraft() {
    clearTimeout(lessonDraftTimer); lessonDraftTimer = 0;
    if (!LS.id || !LS.story) return true;
    if (!lessonDirty()) {
      // back to exactly story.json: the next edit is made on it
      LS.base = MM.Lesson.hashText(LS.saved); LS.version = LS.savedVersion;
      dropOwnDraft(LS.id);
      return true;
    }
    const draft = { at: Date.now(), tab: TAB, base: LS.base, version: LS.version, story: LS.story, scene: LS.scene, editor: LS.parseErr ? $("#lessonJson").value : null, audioBase: LS.audioBase };
    if (store.set(LESSON_DRAFT(LS.id), JSON.stringify(draft))) return true;
    setStatus("không giữ được nháp bài học trong trình duyệt (bộ nhớ đầy hoặc bị chặn) — nhớ Lưu", "dirty");
    // the very same edits are in a draft that is still stored (the one just restored, under its tab's key): kept
    const body = JSON.stringify([LS.story, draft.editor]);
    return lessonDrafts(LS.id).some((d) => JSON.stringify([d.story, typeof d.editor === "string" ? d.editor : null]) === body);
  }
  /**
   * the draft of the lesson on screen could not be written: going on to lesson `to` throws its unsaved edits away —
   * only when the author says so (a full storage used to switch anyway, the words just typed in no draft at all)
   */
  function leaveUnkept(to) {
    const from = LS.id;
    if (confirm(`Không giữ được nháp của bài ${from} trong trình duyệt (bộ nhớ đầy hoặc bị chặn): mở ${to === from ? "lại" : `bài ${to}`} thì các sửa đổi chưa lưu của ${from} sẽ MẤT.\n\nOK = vẫn mở (bỏ sửa đổi) · Huỷ = ở lại ${from} để Lưu hoặc Tải story.json`)) return true;
    setStatus(`vẫn ở bài ${from}: nháp không ghi được (bộ nhớ trình duyệt đầy) — Lưu hoặc Tải story.json trước khi mở bài khác`, "dirty");
    return false;
  }
  /** delete this page's own draft of lesson id (another tab's is never touched) */
  function dropOwnDraft(id) { store.del(LESSON_DRAFT(id)); }
  /** the storage keys of every draft of lesson id: each tab's, and the one of an older Studio */
  function lessonDraftKeys(id) {
    const out = [], prefix = `${OLD_LESSON_DRAFT(id)}.`;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === OLD_LESSON_DRAFT(id) || (k && k.startsWith(prefix) && !k.slice(prefix.length).includes("."))) out.push(k);
      }
    } catch (e) { /* storage blocked */ }
    return out;
  }
  /** every readable draft of lesson id, newest first ({…draft, key}) */
  function lessonDrafts(id) {
    const out = [];
    for (const key of lessonDraftKeys(id)) {
      const raw = store.get(key);
      try { const o = JSON.parse(raw || "null"); if (o && o.story && Array.isArray(o.story.scenes)) out.push({ ...o, key, raw }); } catch (e) { /* not a draft */ }
    }
    return out.sort((a, b) => (b.at || 0) - (a.at || 0));
  }
  /**
   * delete a draft only if it is still what was read (`raw`): its tab may have written to it since — typed while
   * the chooser was open — and that is a newer draft, kept. Returns whether it was deleted.
   */
  function dropDraftIfSame(key, raw) {
    if (store.get(key) !== raw) return false;
    store.del(key);
    return true;
  }
  function dropAllDrafts(id) { for (const k of lessonDraftKeys(id)) store.del(k); }
  /** what a draft changed against story.json on disk, in a few words: the lines (id 「new words」), else JSON paths */
  function draftSummary(disk, story) {
    const was = ML.linesById(disk), lines = [];
    for (const [lid, ln] of Object.entries(ML.linesById(story))) {
      if (JSON.stringify(was[lid]) === JSON.stringify(ln)) continue;
      lines.push(`${lid}「${ML.shownWords(ln).slice(0, 18) || "…"}」${was[lid] ? "" : " (mới)"}`);
    }
    const paths = MM.Lesson.diffPaths(disk, story, 8);
    return lines.length ? lines.slice(0, 5).join(" · ") + (lines.length > 5 ? ` · +${lines.length - 5} câu` : "") : paths.slice(0, 4).join(", ") || "(chỉ có JSON đang gõ dở)";
  }
  /**
   * Several drafts of one lesson (two tabs edited it, or a draft of an older Studio): the user picks the one to restore.
   * Resolves {pick: draft} | {disk: true} (open story.json, keep every draft) | {drop: true} (throw them all away).
   */
  function chooseLessonDraft(id, drafts, savedText) {
    return new Promise((resolve) => {
      let disk = null;
      try { disk = JSON.parse(savedText); } catch (e) { disk = { scenes: [] }; }
      const base = MM.Lesson.hashText(savedText);
      const dlg = h("dialog", { id: "draftPick", class: "draft-pick" });
      const done = (v) => { if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); done({ disk: true }); });
      dlg.append(
        h("h3", {}, `Có ${drafts.length} bản nháp chưa lưu của bài ${id}`),
        h("p", { class: "hint" }, "Mỗi tab giữ nháp riêng của nó. Chọn bản cần khôi phục — các bản còn lại vẫn được giữ, mở lại bài là thấy."),
        h("ul", { class: "list" }, drafts.map((d, i) => h("li", { "data-draft": String(i), "data-tab": d.tab || "" },
          h("div", { class: "grow" },
            h("div", {}, `${new Date(d.at || 0).toLocaleString()}${d.key === LESSON_DRAFT(id) ? " · tab này" : d.tab === TAB ? " · bản trước của tab này" : d.tab ? "" : " · Studio cũ"}${d.base !== base ? " · story.json đã đổi từ lúc đó" : ""}`),
            h("div", { class: "hint" }, draftSummary(disk, d.story))),
          h("button", { class: "primary", onclick: () => done({ pick: d }) }, "Khôi phục")))),
        h("div", { class: "row" },
          h("button", { class: "mini", "data-act": "disk", onclick: () => done({ disk: true }) }, "Mở bản trên đĩa (giữ các nháp)"),
          h("span", { class: "grow" }),
          h("button", { class: "mini", "data-act": "drop", onclick: () => { if (confirm(`Bỏ cả ${drafts.length} bản nháp của bài ${id}? (không lấy lại được)`)) done({ drop: true }); } }, "Bỏ tất cả nháp")));
      document.body.append(dlg);
      dlg.showModal();
    });
  }
  function lessonQuick() {
    if (!LS.story) return null;
    return MM.Lesson.quickCheck(LS.story, { codeActions: Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), motions: ST.data, audioBaseline: LS.audioBase,
      mascots: Object.keys(MM.DEFS).filter((k) => !k.startsWith("__")) });
  }
  const indentOf = (text) => { const l = String(text).split("\n", 2)[1] || ""; return (l.length - l.trimStart().length) || 2; };
  async function loadLessons(force) {
    if (LS.list && !force) return renderLessonList();
    LS.list = [];
    if (ST.server) LS.list = (await getJSON("api/stories", { stories: [] })).stories || [];
    else {
      let cat = null;
      try { cat = await getJSON(new URL("stories/index.json", appUrl()).toString(), null); } catch (e) { cat = null; }
      const own = localLessons().map((x) => ({ id: x.id, titleJa: x.titleJa, titleVi: x.titleVi, scenes: localLessonScenes(x.id), local: true }));
      LS.list = [...own, ...((cat && cat.stories) || []).filter((x) => x.kind === "engine" && !own.some((o) => o.id === x.id)).map((x) => ({ id: x.id, titleJa: x.titleJa, titleVi: x.titleVi, scenes: x.sceneCount }))];
    }
    renderLessonList();
  }
  /** open lesson id in the editor; resolves whether it was opened (false: the author stayed, or it could not load) */
  async function openLesson(id) {
    if (LS.story) applyLessonEditor();
    const reload = LS.id === id;
    // clicking the open lesson reloads it from disk: only after asking when that would throw edits away
    if (reload && lessonDirty() && !confirm(`Bài ${id} có sửa đổi chưa lưu. Tải lại bản trên đĩa và BỎ các sửa đổi đó?`)) return false;
    // the lesson we leave keeps its draft in this browser — or, when that cannot be written, the author is asked
    let leaving = false; // the author already said to go on without a draft
    if (LS.id && !reload && !writeLessonDraft()) {
      if (!leaveUnkept(id)) return false;
      leaving = true;
    }
    const asked = LS.story ? JSON.stringify(LS.story) : null; // the lesson on screen as it was when this one was asked for
    const session = ++lessonSessions; // a slower open of another lesson (or of this one again) wins over this one
    let res = null;
    if (ST.server) res = await getJSON(`api/story?id=${encodeURIComponent(id)}`, null);
    else if (isLocalLesson(id)) {
      try { res = { story: JSON.parse(store.get(LOCAL_LESSON(id)) || "null"), indent: 1, generator: null }; } catch (e) { res = null; }
    } else {
      try {
        const r = await fetch(new URL(`stories/${id}/story.json`, appUrl()).toString(), { cache: "no-store" });
        if (r.ok) { const text = await r.text(); res = { story: JSON.parse(text), indent: indentOf(text), generator: null }; }
      } catch (e) { res = null; }
    }
    if (!res || !res.story || !Array.isArray(res.story.scenes)) { setStatus(`không mở được bài ${id}`, "dirty"); return false; }
    if (session !== lessonSessions) return false;
    // The lesson on screen kept taking edits while this one loaded (form, stage, JSON): they go into ITS draft now,
    // right before the editor shows the new lesson — a word typed in that pause used to vanish with no draft.
    // Not written (a full storage): the author is asked, unless they already said to leave without a draft.
    let typedMeanwhile = false;
    if (LS.id && LS.story) {
      applyLessonEditor(); // JSON typed and not applied yet
      typedMeanwhile = JSON.stringify(LS.story) !== asked || !!LS.parseErr;
      if ((!reload || typedMeanwhile) && !writeLessonDraft() && !leaving && !leaveUnkept(id)) return false;
    }
    const savedText = JSON.stringify(res.story);
    let story = res.story, scene = 0, editor = null, version = res.version || null;
    let audioBase = MM.Lesson.audioBaseline(res.story);
    // asked above: this page's edits are thrown away (another tab's draft — and anything typed since — is offered below)
    if (reload && !typedMeanwhile) dropOwnDraft(id);
    const same = new Set();
    const drafts = lessonDrafts(id).filter((d) => {
      const body = JSON.stringify([d.story, typeof d.editor === "string" ? d.editor : null]);
      // nothing in it, or the same edits as a newer draft (a tab that restored another tab's draft): one is enough
      const keep = (JSON.stringify(d.story) !== savedText || typeof d.editor === "string") && !same.has(body);
      same.add(body);
      if (!keep) dropDraftIfSame(d.key, d.raw);
      return keep;
    });
    let take = null;
    if (drafts.length === 1) {
      const draft = drafts[0];
      const moved = draft.base !== MM.Lesson.hashText(savedText);
      const when = new Date(draft.at).toLocaleString();
      if (confirm(`Có bản nháp chưa lưu của bài ${id} (${when}). Khôi phục?${moved ? "\n\nstory.json trên đĩa đã đổi từ lúc đó: khi Lưu, Studio sẽ cho xem chỗ khác và hỏi trước khi ghi đè." : ""}\n\n(Huỷ = bỏ nháp, mở bản trên đĩa)`)) take = draft;
      else dropDraftIfSame(draft.key, draft.raw); // the user chose to throw it away (not what its tab wrote since)
    } else if (drafts.length > 1) {
      const choice = await chooseLessonDraft(id, drafts, savedText);
      if (choice.pick) take = choice.pick;
      else if (choice.drop) {
        const kept = drafts.filter((d) => !dropDraftIfSame(d.key, d.raw)).length; // those listed; a newer one stays
        if (kept) setStatus(`${kept} bản nháp được sửa tiếp trong lúc chọn — vẫn giữ`, "dirty");
      }
      // choice.disk: story.json, every draft kept for later
    }
    // story.json is shown and this page's key still holds a draft (kept by "Mở bản trên đĩa"): this page's edits from now
    // on go to a key of their own — leaving the clean lesson deletes this page's draft, and that is not this one
    if (!take && store.get(LESSON_DRAFT(id))) freshDraftKey(id);
    const savedVersion = version;
    let base = MM.Lesson.hashText(savedText);
    if (take) {
      story = take.story; scene = take.scene | 0; editor = typeof take.editor === "string" ? take.editor : null;
      if (take.base !== base) {
        // begun on an older story.json: it stays the draft's base, and saving checks against the version the draft
        // started from (a draft without one — an older Studio's — against none that can match: asked before writing)
        base = take.base || null; version = take.version || "?";
      }
      audioBase = restoredAudioBase(story, audioBase, take.audioBase);
    }
    if (session !== lessonSessions) return false;
    Object.assign(LS, { id, story, saved: savedText, savedVersion, base, version, downloaded: null, audioBase, session, indent: res.indent || 1, generator: res.generator || null, scene: scene < story.scenes.length ? scene : 0, full: null, fullFor: null, parseErr: null });
    LS.quick = lessonQuick();
    renderLesson(true);
    if (editor != null) { $("#lessonJson").value = editor; lessonTimer = -1; applyLessonEditor(); renderLesson(false); }
    // restored: the draft is this page's own now (its key moves to this tab; the other tab, if still open, writes a
    // new draft of its own the next time it changes something — never over this one)
    if (take) adoptDraft(id, take);
    return true;
  }
  /**
   * The draft restored from another key becomes this page's own: a copy under this page's key, then the restored key is
   * deleted — only if the copy was written, and only if that key is still what was restored (its tab may have typed
   * since). What this page's key held, when it is NOT the chosen draft, is never written over: this page takes a fresh
   * key (restoring tab B's draft in tab A used to throw A's edits away). Nothing is moved, so a full storage loses
   * nothing: the copy fails (the status says so), the chosen draft stays under its key, A's under its own.
   */
  function adoptDraft(id, take) {
    if (take.key !== LESSON_DRAFT(id)) {
      const mine = store.get(LESSON_DRAFT(id));
      let o = null;
      try { o = JSON.parse(mine || "null"); } catch (e) { o = null; }
      const same = o && JSON.stringify([o.story, o.editor ?? null]) === JSON.stringify([take.story, take.editor ?? null]);
      if (mine && !same) freshDraftKey(id);
    }
    writeLessonDraft();
    if (take.key !== LESSON_DRAFT(id) && store.get(LESSON_DRAFT(id))) dropDraftIfSame(take.key, take.raw);
  }
  /**
   * the clips' words for a restored draft: the disk's (a clip on disk is what story.json on disk says, even when it was
   * made again since the draft), those the draft recorded (clips made before the reload, not saved yet), and any other
   * clip of the draft as unknown — stale until voiced again (a draft of an older Studio has no record)
   */
  function restoredAudioBase(story, disk, recorded) {
    const base = { ...(recorded && typeof recorded === "object" && !Array.isArray(recorded) ? recorded : {}), ...disk };
    for (const sc of story.scenes) if (sc && typeof sc === "object") {
      try { for (const { line } of ML.spokenLines(sc)) if (line && typeof line.audioUrl === "string" && line.audioUrl && base[line.audioUrl] === undefined) base[line.audioUrl] = "?"; } catch (e) { /* broken shape */ }
    }
    return base;
  }
  function renderLessonList() {
    const ul = $("#lessonList"); ul.innerHTML = "";
    if (!LS.list || !LS.list.length) ul.append(h("li", { class: "hint" }, ST.server ? "không thấy bài cinema nào" : "không tải được stories/index.json — kiểm tra ô App"));
    for (const x of LS.list || []) ul.append(h("li", { class: x.id === LS.id ? "on" : "", title: `${x.id}${x.titleVi ? " · " + x.titleVi : ""}`, "data-id": x.id, onclick: () => openLesson(x.id) },
      h("span", { class: "grow" }, x.titleJa || x.id), x.generator ? h("span", { class: "tag", title: x.generator }, "script") : null,
      x.local ? h("span", { class: "tag", title: "bài tạo trên trang này: chỉ có trong trình duyệt này (Tải story.json / 🔗 Chia sẻ để đưa đi)" }, "máy này") : null,
      h("span", { class: "tag" }, `${x.scenes ?? "?"}`),
      x.local ? h("button", { class: "x", title: "xoá bài này khỏi trình duyệt", onclick: (e) => { e.stopPropagation(); deleteLocalLesson(x.id); } }, "✕") : null));
  }
  function renderLessonScenes() {
    const ul = $("#lessonScenes"); ul.innerHTML = "";
    if (!LS.story) return;
    const msgs = [...((LS.quick && LS.quick.issues) || []), ...((LS.full && LS.full.issues) || [])];
    LS.story.scenes.forEach((sc, i) => {
      const bad = msgs.some((m) => MM.Lesson.sceneOf(m, LS.story) === i);
      const op = (label, title, fn) => h("button", { class: "x", title, onclick: (e) => { e.stopPropagation(); fn(); } }, label);
      ul.append(h("li", { class: i === LS.scene ? "on" : "", title: MM.Lesson.sceneInfo(sc), onclick: () => selectLessonScene(i) },
        h("span", { class: "mono" }, String(i)), h("span", { class: "grow" }, (sc && sc.id) || "?"), bad ? h("span", { class: "tag bad" }, "lỗi") : null,
        i > 0 ? op("↑", "đưa cảnh lên trước", () => moveLessonScene(i, -1)) : null,
        LS.story.scenes.length > 1 ? op("✕", "xoá cảnh", () => deleteLessonScene(i)) : null));
    });
  }
  function selectLessonScene(i) {
    applyLessonEditor();
    if (LS.parseErr && !confirm("JSON của cảnh này đang lỗi; chuyển cảnh sẽ bỏ phần đang gõ. Tiếp tục?")) return;
    LS.scene = i; LS.parseErr = null; renderLesson(true);
  }
  /** Ghi công: story.author / license / source (the package's and the MP4's credits); a field being typed in is left alone */
  const CREDIT_FIELDS = [["#lessonAuthor", "author"], ["#lessonLicense", "license"], ["#lessonSource", "source"]];
  function renderLessonCredits() {
    $("#lessonCreditsBox").hidden = !LS.story;
    if (!LS.story) return;
    for (const [sel, key] of CREDIT_FIELDS) {
      const el = $(sel);
      if (document.activeElement !== el) el.value = typeof LS.story[key] === "string" ? LS.story[key] : "";
    }
  }
  /** Thông tin bài: the name (with furigana, as the intro's title card shows it) and the level (ML.setStoryInfo) */
  function renderLessonInfo() {
    $("#lessonInfoBox").hidden = !LS.story;
    if (!LS.story) return;
    const card = LS.story.scenes[0] && LS.story.scenes[0].titleCard;
    const ja = card && typeof card.title === "string" && ML.plainOf(card.title) === LS.story.titleJa ? card.title : LS.story.titleJa || "";
    const fill = (sel, v) => { const el = $(sel); if (document.activeElement !== el) el.value = v; };
    fill("#lessonInfoJa", ja); fill("#lessonInfoVi", LS.story.titleVi || "");
    const lv = $("#lessonInfoLevel");
    if (![...lv.options].some((o) => o.value === LS.story.level)) lv.append(h("option", { value: LS.story.level || "" }, LS.story.level || "—"));
    lv.value = LS.story.level || "";
    const rd = LS.story.reading && typeof LS.story.reading === "object" ? LS.story.reading : {};
    const n = (k) => (Array.isArray(rd[k]) ? rd[k].length : 0);
    const note = $("#lessonReadingNote");
    note.className = "hint";
    note.textContent = n("sentences")
      ? `${n("sentences")} câu · ${n("chapters")} chương · ${n("vocab")} từ · ${n("grammar")} ngữ pháp · ${n("quiz")} quiz`
      : "trống — người học không có phần Bài đọc";
  }
  /** 📖 Bài đọc from the lesson's voiced lines (ML.readingFromLines, the MCP op build_reading): a Studio lesson had an
   * empty reader and no way to fill it but hand-written JSON */
  function buildLessonReading() {
    if (!LS.story) return;
    let res = null;
    lessonEdit((story) => { res = ML.readingFromLines(story, {}); });
    if (!res) return;
    const later = res.unvoiced.length ? ` — ${res.unvoiced.length} câu chưa có giọng (${res.unvoiced.slice(0, 4).join(", ")}${res.unvoiced.length > 4 ? "…" : ""}): 🔊 rồi tạo lại` : "";
    if (later) { const note = $("#lessonReadingNote"); note.textContent += later; note.className = "hint bad-text"; }
    setStatus(`bài đọc: ${res.sentences} câu · ${res.chapters} chương${later} — Lưu bài để giữ`, "dirty");
  }
  /** Đạo diễn: story.direction (its preset) and the chosen scene's transition (the direction kit) */
  function renderLessonDirection() {
    $("#lessonDirectionBox").hidden = !LS.story;
    if (!LS.story) return;
    const d = LS.story.direction;
    $("#lessonDirection").value = typeof d === "string" ? d : d && typeof d === "object" ? d.preset || "storybook" : "";
    const sc = LS.story.scenes[LS.scene];
    const tr = sc && sc.transition;
    $("#lessonTransition").value = typeof tr === "string" ? tr : tr && typeof tr === "object" ? tr.type || "" : "";
  }
  function renderLesson(fillEditor, opts = {}) {
    renderLessonList(); renderLessonScenes(); renderLessonInfo(); renderLessonCredits(); renderLessonDirection();
    if (opts.form !== false) renderLessonForm();
    updateLessonView();
    const sc = LS.story && LS.story.scenes[LS.scene];
    $("#lessonSceneName").textContent = sc ? `${LS.scene} · ${sc.id || "?"}` : "—";
    $("#lessonDirty").textContent = !lessonDirty() ? "" : LS.downloaded && LS.downloaded === JSON.stringify(LS.story) && !LS.parseErr ? "↓ đã tải story.json (chưa ghi vào repo)" : "● chưa lưu";
    const gen = $("#lessonGen");
    gen.hidden = !LS.generator;
    if (LS.generator) gen.textContent = `story.json này sinh từ ${LS.generator} (script là bản gốc): sửa và lưu ở đây được, nhưng muốn giữ lâu dài thì chép thay đổi vào script. Lần chạy script sau sẽ dừng lại, liệt kê chỗ khác và không ghi đè; chép xong mới chạy với --force.`;
    if (fillEditor) $("#lessonJson").value = sc ? JSON.stringify(sc, null, 1) : "";
    $("#lessonJson").disabled = !sc;
    $("#lessonParse").textContent = LS.parseErr || (sc ? MM.Lesson.sceneInfo(sc) : "Chọn một bài ở cột trái.");
    $("#lessonParse").className = LS.parseErr ? "hint bad-text" : "hint";
    renderLessonCheck();
  }
  function renderLessonCheck() {
    const out = $("#lessonOut"); out.innerHTML = "";
    $("#lessonCheckWho").textContent = ST.server ? "trình duyệt + content_validator" : "trình duyệt";
    if (!LS.story) return;
    const goto = (m) => { const i = MM.Lesson.sceneOf(m, LS.story); if (i >= 0 && i !== LS.scene) selectLessonScene(i); };
    const list = (items, cls) => h("ul", {}, items.slice(0, 60).map((m) => h("li", { class: cls, title: "bấm để tới cảnh", onclick: () => goto(m) }, m)), items.length > 60 ? h("li", {}, `… và ${items.length - 60} nữa`) : null);
    const q = LS.quick || { issues: [], warnings: [] };
    // never green for text that was not checked: JSON being typed is not in the story yet
    if (LS.parseErr) out.append(h("div", { class: "bad" }, "✗ JSON của cảnh đang lỗi: chưa kiểm tra được bản đang gõ (kết quả dưới là của bản trước)"));
    out.append(h("div", { class: q.issues.length ? "bad" : LS.parseErr ? "hint" : "ok" }, q.issues.length ? `✗ Kiểm tra nhanh: ${q.issues.length} lỗi` : "✓ Kiểm tra nhanh (trong trình duyệt): không lỗi"));
    if (q.issues.length) out.append(list(q.issues, "bad"));
    if (LS.full) {
      const stale = LS.fullFor !== JSON.stringify(LS.story) || !!LS.parseErr;
      out.append(h("div", { class: LS.full.issues.length ? "bad" : stale ? "hint" : "ok" }, `${LS.full.issues.length ? `✗ content_validator: ${LS.full.issues.length} lỗi` : `${stale ? "" : "✓ "}content_validator: không lỗi`}${stale ? " (kết quả cũ, trước lần sửa cuối — bấm Kiểm tra)" : ""}`));
      if (LS.full.issues.length) out.append(list(LS.full.issues, "bad"));
      if (LS.full.warnings.length) out.append(h("div", { class: "hint" }, `${LS.full.warnings.length} cảnh báo`), list(LS.full.warnings, ""));
    } else if (!ST.server) out.append(h("p", { class: "hint" }, "Kiểm tra đầy đủ (content_validator: audio, ttsHash, asset, bảng màu…) chạy khi mở Studio bằng studio_server.py."));
    if (q.warnings.length) out.append(h("div", { class: "hint" }, `${q.warnings.length} lưu ý`), list(q.warnings, ""));
  }
  /** the editor's JSON into the story (now, not after the typing pause) */
  function applyLessonEditor() {
    if (!lessonTimer || !LS.story) return;
    clearTimeout(lessonTimer); lessonTimer = 0;
    const r = MM.Lesson.parseScene($("#lessonJson").value);
    if (r.error) { LS.parseErr = r.error; return; }
    LS.parseErr = null;
    // a reading (ttsText) typed in the JSON is the reading of the words the line has now (its ttsFor follows)
    LS.story.scenes[LS.scene] = MM.Lesson.confirmEditedReadings(LS.story.scenes[LS.scene], r.scene);
    LS.quick = lessonQuick();
  }
  function onLessonInput() {
    clearTimeout(lessonTimer);
    lessonTimer = setTimeout(() => { lessonTimer = -1; applyLessonEditor(); renderLesson(false); saveLessonDraft(); }, 300);
  }
  async function checkLesson() {
    if (!LS.story) return;
    applyLessonEditor();
    LS.quick = lessonQuick();
    if (ST.server && !LS.parseErr) {
      // the result is for the text SENT: an edit made while the validator ran shows it as an old result, never as a
      // green for the new text (fullFor), and an answer for another opening of a lesson is dropped
      const sent = JSON.stringify(LS.story), session = LS.session;
      try {
        const r = await fetch("api/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: `{"id":${JSON.stringify(LS.id)},"story":${sent}}` });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || r.status);
        if (LS.session !== session) return;
        LS.full = { issues: j.issues || [], warnings: j.warnings || [] }; LS.fullFor = sent;
      } catch (e) {
        if (LS.session !== session) return;
        // a failed check is a red result, not the previous (green) one left on screen
        LS.full = { issues: [`[Server] không chạy được content_validator: ${e.message || e}`], warnings: [] }; LS.fullFor = sent;
        setStatus(`không kiểm tra được: ${e.message || e}`, "dirty");
      }
    }
    renderLesson(false);
    window.__lastLessonCheck = { quick: LS.quick, full: LS.full, parseErr: LS.parseErr };
  }
  /**
   * story.json never pairs new words with an old clip: before a save (or a download), the clips of lines whose words or
   * voice changed come off those lines (a reading kept from the old words stays marked by its ttsFor). Reopened, the
   * lesson plays them silent and asks for the reading / a new voice, as it did before the save.
   */
  function dropStaleClipsForSave() {
    const gone = ML.dropStaleClips(LS.story, LS.audioBase);
    if (gone.length) { LS.quick = lessonQuick(); renderLesson(true); }
    window.__lastDroppedClips = gone;
    return gone;
  }
  async function saveLesson() {
    if (!LS.story || LS.saving) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước khi lưu", "dirty"); renderLesson(false); return; }
    const gone = dropStaleClipsForSave();
    const goneNote = gone.length ? ` · gỡ giọng cũ của ${gone.length} câu đã đổi chữ (${gone.slice(0, 3).join(", ")}) — bấm 🔊 để tạo lại` : "";
    // what is saved is the story as it is NOW; edits typed while the request runs stay unsaved (and in the draft)
    const sent = JSON.stringify(LS.story);
    const id = LS.id, session = LS.session;
    // the answer came after another lesson (or this one again) was opened: never a dialog about it, never its text in
    // the editor — its edits are in its draft (written when it was left); reopen it and save again
    const elsewhere = (res) => {
      if (LS.session === session) return false;
      window.__lastLessonSave = { ...res, late: true };
      if (res && res.saved) setStatus(`đã lưu ${id} (xong sau khi đã mở bài khác)`);
      else setStatus(`chưa lưu ${id}: phản hồi đến sau khi đã mở bài khác — mở lại ${id} và bấm Lưu (sửa đổi nằm trong nháp của bài)`, "dirty");
      return true;
    };
    if (!ST.server && isLocalLesson(id)) {
      // a lesson made on this page lives in this browser: saving keeps it here (Tải story.json / 🔗 Chia sẻ take it away)
      if (!store.set(LOCAL_LESSON(id), sent)) { setStatus("trình duyệt không cho lưu (bộ nhớ đầy hoặc bị chặn) — bấm Tải story.json", "dirty"); return; }
      const list = localLessons().map((x) => (x.id === id ? { ...x, titleJa: LS.story.titleJa, titleVi: LS.story.titleVi, at: Date.now() } : x));
      store.set(LOCAL_LESSONS, JSON.stringify(list));
      LS.saved = sent; LS.base = MM.Lesson.hashText(sent); LS.downloaded = null; writeLessonDraft();
      const issues = (LS.quick && LS.quick.issues) || [];
      setStatus(`đã lưu ${id} trong trình duyệt này${issues.length ? ` (còn ${issues.length} lỗi)` : " ✓"}${goneNote} · Tải story.json hoặc 🔗 Chia sẻ để đưa cho người khác`, issues.length || gone.length ? "dirty" : "");
      await loadLessons(true); renderLesson(false);
      return;
    }
    if (!ST.server) {
      const issues = (LS.quick && LS.quick.issues) || [];
      if (issues.length && !confirm(`Kiểm tra nhanh còn ${issues.length} lỗi:\n\n${issues.slice(0, 8).join("\n")}\n\nVẫn tải story.json?`)) return;
      download("story.json", JSON.stringify(JSON.parse(sent), null, LS.indent) + "\n");
      LS.downloaded = sent; renderLesson(false); writeLessonDraft();
      setStatus(`đã tải story.json — chép vào web/public/stories/${id}/ (nháp vẫn giữ trong trình duyệt tới khi bài trên site đổi theo)${goneNote}`, gone.length ? "dirty" : "");
      return;
    }
    const put = async (opts) => {
      const body = `{"story":${sent},"force":${!!opts.force},"overwrite":${!!opts.overwrite},"baseVersion":${JSON.stringify(LS.version)}}`;
      const r = await fetch(`api/story?id=${encodeURIComponent(id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.conflict) return j;
      if (!r.ok) throw new Error(j.error || r.status);
      return j;
    };
    LS.saving = true;
    try {
      let overwrite = false;
      let res = await put({});
      if (elsewhere(res)) return;
      if (res.conflict) {
        // story.json changed on disk since it was opened (build_story.py, git, another window)
        const disk = res.story;
        const onDisk = MM.Lesson.diffPaths(JSON.parse(LS.saved), disk);
        const differs = MM.Lesson.diffPaths(disk, JSON.parse(sent));
        // a restored draft begun on an older story.json (whose text is not kept): what writing over would change
        const fromDraft = LS.base !== MM.Lesson.hashText(LS.saved);
        window.__lastLessonConflict = { onDisk, differs, fromDraft };
        const changes = fromDraft
          ? `story.json trên đĩa đã đổi từ lúc bắt đầu bản nháp này (script, git hay cửa sổ khác). Ghi đè sẽ đổi trên đĩa:\n  ${differs.slice(0, 12).join("\n  ")}`
          : `story.json trên đĩa đã đổi từ lúc mở bài (script, git hay cửa sổ khác). Chỗ đổi trên đĩa:\n  ${onDisk.join("\n  ") || "(định dạng)"}`;
        if (!differs.length) res = { ...res, saved: true, issues: [], warnings: [], path: `stories/${id}/story.json` }; // disk already has this edit
        else if (confirm(`${changes}\n\nOK = ghi đè bằng bản trong Studio · Huỷ = chưa lưu`)) { overwrite = true; res = await put({ overwrite }); if (elsewhere(res)) return; }
        else {
          if (confirm(`Mở bản trên đĩa thay cho bản trong Studio? (bỏ sửa đổi của bạn ở: ${differs.slice(0, 6).join(", ")})`)) {
            dropOwnDraft(id); // the user threw this page's edits away
            Object.assign(LS, { story: disk, saved: JSON.stringify(disk), savedVersion: res.version, base: MM.Lesson.hashText(JSON.stringify(disk)), version: res.version, downloaded: null, parseErr: null, full: null, audioBase: MM.Lesson.audioBaseline(disk), session: ++lessonSessions });
            if (LS.scene >= disk.scenes.length) LS.scene = 0;
            LS.quick = lessonQuick(); renderLesson(true);
            setStatus(`đã mở bản trên đĩa của ${id}`);
          } else setStatus(`chưa lưu: story.json trên đĩa đã đổi (${(fromDraft ? differs : onDisk).slice(0, 3).join(", ")}) — bấm Lưu lại để chọn ghi đè`, "dirty");
          window.__lastLessonSave = res;
          return;
        }
      }
      if (!res.saved && !res.conflict && confirm(`content_validator báo ${res.issues.length} lỗi:\n\n${res.issues.slice(0, 8).join("\n")}\n\nVẫn lưu?`)) res = await put({ force: true, overwrite });
      if (elsewhere(res)) return;
      LS.full = { issues: res.issues || [], warnings: res.warnings || [] }; LS.fullFor = sent;
      if (res.saved) {
        LS.saved = sent; LS.version = LS.savedVersion = res.version || LS.version; LS.base = MM.Lesson.hashText(sent); LS.downloaded = null;
        writeLessonDraft(); // drops the draft unless something was typed during the save
        const newer = lessonDirty() ? " · còn sửa đổi gõ sau khi bấm Lưu, chưa lưu" : "";
        setStatus(`đã lưu ${res.path} ✓${(res.issues || []).length ? " (còn lỗi)" : ""}${goneNote}${newer}`, newer || gone.length ? "dirty" : "");
      } else setStatus("chưa lưu bài: content_validator còn báo lỗi", "dirty");
      window.__lastLessonSave = res;
    } catch (e) { setStatus(`lỗi lưu bài: ${e.message || e}`, "dirty"); }
    finally { LS.saving = false; if (LS.session === session) renderLesson(false); }
  }
  const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  /** a message in the preview pane (srcdoc: same origin as the Studio, so every outside word goes through escHtml) */
  function previewMessage(html) {
    $("#lessonFrame").removeAttribute("src");
    $("#lessonFrame").srcdoc = `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#12141c;color:#9097ad;font:14px/1.6 system-ui,sans-serif;text-align:center;padding:0 24px"><div>${html}</div></body>`;
  }
  /** how to get an app to preview in, for the address the Studio could not open */
  function appHelp() {
    const build = ST.server && !ST.app
      ? "chạy <code>cd web &amp;&amp; npm run build</code> rồi tải lại Studio: studio_server.py phát app ở <code>/app/</code>"
      : "chạy <code>cd web &amp;&amp; npm run dev</code> và để ô App là http://127.0.0.1:5173/";
    return `${ST.app ? `Ô App để trống (hoặc <code>${escHtml(new URL(ST.app, location.href))}</code>): studio_server.py phát bản build web/dist. ` : ""}Hoặc ${build}.`;
  }
  /** is anything answering at the app's address? (no-cors: another port is another origin; only a refused or
   * timed-out connection, or a 404 of this server's /app/, counts as "no app") */
  async function appReachable(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    try {
      const r = await fetch(url, { mode: "no-cors", cache: "no-store", signal: ctl.signal });
      return r.type === "opaque" || r.ok ? "" : `HTTP ${r.status}`;
    } catch (e) {
      return ctl.signal.aborted ? "không trả lời sau 5 giây" : "không kết nối được";
    } finally { clearTimeout(timer); }
  }
  /** play the edit in the app from the selected scene (and its line `line`, "listen from this line") */
  async function previewLesson(line) {
    if (!LS.story) return;
    applyLessonEditor();
    const from = Number.isInteger(line) && line > 0 ? line : 0;
    let url;
    try { url = MM.Lesson.previewUrl(appUrl(), LS.id, LS.scene, from); } catch (e) { setStatus("địa chỉ App không hợp lệ", "dirty"); return; }
    const seq = (LS.previewSeq = (LS.previewSeq || 0) + 1); // a later ▶ wins over this one's probe and watchdog
    LS.previewOrigin = new URL(url).origin;
    LS.previewReady = 0;
    LS.view = "preview"; updateLessonView();
    const note = $("#lessonPreviewNote");
    note.textContent = `đang mở ${LS.id} ở cảnh ${LS.scene}${from ? `, từ câu ${from}` : ""}…`;
    const app = appUrl();
    const down = await appReachable(url);
    if (seq !== LS.previewSeq) return;
    if (down) {
      // the browser's own error page in the frame said nothing about why; say it, and how to start an app
      previewMessage(`Không mở được app ở <code>${escHtml(app)}</code> (${escHtml(down)}).<br>${appHelp()}`);
      note.textContent = `không mở được app ở ${app} (${down})`;
      window.__lessonPreviewDown = { url: app, why: down };
      return;
    }
    $("#lessonFrame").removeAttribute("srcdoc"); // srcdoc wins over src
    $("#lessonFrame").src = url;
    setTimeout(() => { // the page opened but never asked for the story: not this app, or a build before ?preview=studio
      if (seq !== LS.previewSeq || LS.previewReady === seq) return;
      note.textContent = `app ở ${app} chưa nhận bài sau 15 giây: địa chỉ có đúng là app jp-pixel-story không, bản build có cũ quá không (cd web && npm run build)?`;
    }, 15000);
  }
  // the app in the frame asks for the story it should play (studioPreview.ts): answer with the edited one
  window.addEventListener("message", (e) => {
    const frame = $("#lessonFrame");
    if (!frame || e.source !== frame.contentWindow || !LS.story || e.origin !== LS.previewOrigin) return;
    const d = e.data || {};
    if (d.type !== MM.Lesson.PREVIEW_READY || d.id !== LS.id) return;
    LS.previewReady = LS.previewSeq;
    // + the studio's motions / characters as they are now (unsaved edits included): the preview plays THESE, not the
    // motions.json the app was built with
    // lines whose words changed play without their old clip and mouth shapes (MM.Lesson.previewStory)
    const play = MM.Lesson.previewStory(LS.story, LS.audioBase);
    window.__lessonPreviewStale = play.stale;
    frame.contentWindow.postMessage({ type: MM.Lesson.PREVIEW_STORY, id: LS.id, story: play.story, motions: ST.data, characters: ST.chars }, LS.previewOrigin);
    const pending = ST.dirty && ST.dirty.size ? ` · động tác/nhân vật chưa lưu: ${[...ST.dirty].join(", ")}` : "";
    const mute = play.stale.length ? ` · ${play.stale.length} câu đổi chữ phát không tiếng (chưa tạo audio mới)` : "";
    $("#lessonPreviewNote").textContent = `đang phát bản đang sửa${lessonDirty() ? " (chưa lưu)" : ""} · cảnh ${LS.scene}${pending}${mute}`;
    window.__lessonPreviewSent = (window.__lessonPreviewSent || 0) + 1;
  });
  // ---------------------------------------------------------------------------------- authoring
  // A new lesson from the template, the scene's lines (speaker, {漢字|かんじ}, meaning) and mini-game in a form, people
  // and the game's zones on the 320×200 stage, a staged scene of the Scene tab inserted, voices for changed lines
  // (studio_server.py + VOICEVOX) and a link carrying the lesson. Every change goes into LS.story like a JSON edit:
  // the same draft, checks and preview.
  const ML = MM.Lesson;
  const LOCAL_LESSONS = "studio.localLessons", LOCAL_LESSON = (id) => `studio.localLesson.${id}`;
  function localLessons() {
    try { const a = JSON.parse(store.get(LOCAL_LESSONS) || "[]"); return Array.isArray(a) ? a.filter((x) => x && ML.LESSON_ID.test(x.id || "")) : []; } catch (e) { return []; }
  }
  const isLocalLesson = (id) => !ST.server && localLessons().some((x) => x.id === id);
  function localLessonScenes(id) { try { return (JSON.parse(store.get(LOCAL_LESSON(id)) || "{}").scenes || []).length; } catch (e) { return null; } }
  function deleteLocalLesson(id) {
    if (!confirm(`Xoá bài ${id} khỏi trình duyệt này? (không lấy lại được — tải story.json trước nếu cần)`)) return;
    store.set(LOCAL_LESSONS, JSON.stringify(localLessons().filter((x) => x.id !== id)));
    store.del(LOCAL_LESSON(id)); dropAllDrafts(id);
    if (LS.id === id) Object.assign(LS, { id: null, story: null, saved: null, savedVersion: null, base: null, version: null, quick: null, full: null, parseErr: null });
    loadLessons(true).then(() => renderLesson(true));
  }

  /** a change made by the form or the stage: into the story, then checks, editor, draft */
  function lessonEdit(fn, opts = {}) {
    if (!LS.story) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa ô JSON trước", "dirty"); return; }
    fn(LS.story, LS.story.scenes[LS.scene]);
    LS.quick = lessonQuick();
    renderLesson(true, opts);
    saveLessonDraft();
  }
  function selectAfter(i) { LS.scene = Math.max(0, Math.min(i, LS.story.scenes.length - 1)); LS.pick = null; }
  function moveLessonScene(i, d) { lessonEdit((story) => { const [x] = story.scenes.splice(i, 1); story.scenes.splice(i + d, 0, x); selectAfter(i + d); }); }
  function deleteLessonScene(i) {
    const sc = LS.story.scenes[i];
    if (!confirm(`Xoá cảnh ${i} · ${(sc && sc.id) || "?"}?`)) return;
    lessonEdit((story) => { story.scenes.splice(i, 1); selectAfter(Math.min(i, story.scenes.length - 1)); });
  }
  function addLessonScene() { lessonEdit((story, sc) => { story.scenes.splice(LS.scene + 1, 0, ML.sceneLike(story, sc)); selectAfter(LS.scene + 1); }); LS.view = "stage"; updateLessonView(); }
  /** the Scene tab's staged scene (set, mascots where they stand, their action) into the open lesson */
  function insertStagedScene(name, staged) {
    if (!LS.story) { setTab("lesson"); setStatus("mở hoặc tạo một bài ở tab Bài học trước, rồi quay lại tab Cảnh để chèn", "dirty"); return; }
    setTab("lesson");
    lessonEdit((story) => { story.scenes.splice(LS.scene + 1, 0, ML.stagedToScene(story, name, staged, MM.MOTIONS)); selectAfter(LS.scene + 1); });
    LS.view = "stage"; updateLessonView();
    setStatus(`đã chèn cảnh "${name}" vào ${LS.id} (cảnh ${LS.scene}) — thêm thoại rồi Lưu bài`, "dirty");
  }

  function updateLessonView() {
    const inLesson = ST.tab === "lesson", onStage = LS.view === "stage";
    $(".stage-wrap").hidden = inLesson && !onStage;
    $("#lessonFrame").hidden = onStage;
    $(".lesson-view").classList.toggle("stage-mode", onStage);
    $("#lessonViewStage").classList.toggle("primary", onStage);
    $("#lessonPlay").classList.toggle("primary", !onStage);
    $("#lessonVoiceAll").disabled = !ST.server || !LS.story;
    $("#lessonVoiceAll").title = ST.server ? "Tạo giọng VOICEVOX cho mọi câu chưa có hoặc đã đổi chữ" : "Cần chạy studio_server.py (+ VOICEVOX) trên máy để tạo giọng";
    $("#lessonShare").disabled = !LS.story;
    $("#lessonPackage").disabled = !ST.server || !LS.story;
    if (!ST.server) $("#lessonPackage").title = "Cần chạy studio_server.py trên máy: gói lấy file giọng / hình của bài từ đĩa";
    $("#lessonVideo").disabled = !ST.server || !LS.story;
    $("#lessonVideoAspect").disabled = !ST.server || !LS.story;
    $("#lessonSong").disabled = !ST.server || !LS.story;
    $("#lessonTimeline").disabled = !ST.server || !LS.story;
    $("#lessonBlocks").disabled = !ST.server || !LS.story;
    if (!ST.server) {
      $("#lessonVideo").title = "Cần chạy studio_server.py trên máy (+ web/dist: cd web && npm run build:site): video được quay từ gói bài";
      $("#lessonSong").title = "Cần chạy studio_server.py + VOICEVOX trên máy để hát";
    }
  }

  // ---- the form: scene, people, lines, mini-game
  const sceneActions = () => [...new Set([...Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), ...ML.packActions(ST.data)])].sort();
  const plainLabel = (v) => (typeof v === "string" ? v.replace(/\{([^|{}]+)\|[^{}]+\}/g, "$1") : "");
  function rubyView(text) {
    return h("div", { class: "ruby-view" }, ...ML.rubySegments(text).map((seg) => (seg.r ? h("ruby", {}, seg.t, h("rt", {}, seg.r)) : seg.t)));
  }
  function furiganaButton(input, apply) {
    return h("button", { class: "mini", type: "button", title: "Bôi đen chữ Hán trong ô rồi bấm: gõ cách đọc, Studio viết {漢字|かんじ}", onclick: () => {
      const a = input.selectionStart, b = input.selectionEnd, base = input.value.slice(a, b);
      if (!base.trim()) { setStatus("bôi đen chữ Hán cần furigana trong ô trước", "dirty"); return; }
      const r = prompt(`Cách đọc (hiragana) của「${base}」:`);
      if (r == null) return;
      const next = ML.addRuby(input.value, a, b, r);
      if (!next) { setStatus("không thêm được: chọn đúng chữ, không cắt ngang {…|…} có sẵn, không gõ { | }", "dirty"); return; }
      apply(next);
    } }, "ふ");
  }
  /** a line's "who does what" (cues { line: i, people: [{ who, do }] }): chips with ✕, then who + after how long + which action */
  function lineActionRow(sc, i, mascots, acts) {
    const done = ML.lineActions(sc, i);
    if (!done.length && !mascots.length) return null;
    const row = h("div", { class: "row acts" }, h("small", { class: "hint" }, "động tác:"));
    for (const a of done) {
      row.append(h("span", { class: "chip" + (a.editable ? "" : " json"), "data-who": a.who, title: a.editable ? `${a.who} làm ${a.action} khi câu này bắt đầu${a.delay ? ` + ${a.delay} s` : ""}` : "đặt trong JSON: bỏ được ở đây, sửa trong JSON" },
        `${a.who} · ${a.label}${a.delay ? ` +${a.delay}s` : ""}`,
        h("button", { class: "x", title: "bỏ động tác này", onclick: () => lessonEdit((st2, s2) => ML.removeLineAction(s2, a.ci, a.mi)) }, "✕")));
    }
    if (!mascots.length) return row;
    const who = h("select", { class: "act-who", title: "ai làm", hidden: mascots.length < 2 }, ...mascots.map((m) => opt(m, m, m === LS.lastWho)));
    const delay = h("input", { type: "number", class: "act-delay", min: 0, max: 30, step: 0.1, value: 0, title: "bắt đầu sau … giây, tính từ lúc câu bắt đầu" });
    const act = h("select", { class: "act-add", title: "động tác bắt đầu khi câu này bắt đầu", onchange: (e) => {
      const action = e.target.value; if (!action) return;
      LS.lastWho = who.value || mascots[0];
      lessonEdit((st2, s2) => ML.addLineAction(s2, i, LS.lastWho, action, Number(delay.value) || 0));
    } }, opt("", "+ động tác…", true), ...acts.map((x) => opt(x, x)));
    row.append(who, h("small", { class: "hint", title: delay.title }, "sau"), delay, h("small", { class: "hint" }, "s"), act);
    return row;
  }
  function renderLessonForm() {
    const box = $("#lessonForm"); if (!box) return;
    box.innerHTML = "";
    const story = LS.story, sc = story && story.scenes[LS.scene];
    if (!sc || typeof sc !== "object") { box.append(h("h3", {}, "Soạn cảnh"), h("p", { class: "hint" }, "Mở một bài hoặc bấm + Bài mới ở cột trái.")); return; }
    const speakers = ML.speakersOf(story, sc);
    box.append(h("h3", {}, "Soạn cảnh", h("span", { class: "grow" }),
      h("input", { type: "text", value: sc.id || "", style: "width:9em", title: "id của cảnh (a-z 0-9 _ -)", onchange: (e) => {
        const v = e.target.value.trim().replace(/[^\w-]+/g, "_");
        if (!v || story.scenes.some((x, i) => i !== LS.scene && x && x.id === v)) { setStatus(`id cảnh "${v}" trống hoặc đã có`, "dirty"); e.target.value = sc.id || ""; return; }
        lessonEdit((st2, s2) => { s2.id = v; });
      } })));

    // backdrop (a set the Studio draws: changing it keeps people on the ground)
    const cur = ML.backdropOfScene(sc);
    const bdSel = h("select", { onchange: (e) => lessonEdit((st2, s2) => {
      ML.setBackdrop(s2, e.target.value, {});
    }) }, cur ? null : opt("", `(${sc.backdrop || "—"})`, true), ...Object.entries(BACKDROPS).map(([k, v]) => opt(k, v.label, cur && cur.set === k)));
    box.append(h("div", { class: "form" }, ...field("bối cảnh", bdSel)));

    // people
    const acts = sceneActions();
    const people = h("div", { class: "actors" });
    // a guest mascot cannot speak until it has a lesson voice (story.voices[<person id>]): before, its lines could not
    // be written in the Studio at all (the speaker list only had the cast) — MCP's add_voice was the only way
    const voiceless = ML.voicelessPeople(story, sc);
    const voicePick = (pid, p) => {
      const key = String(p.kind || "").slice(7);
      const name = (MM.DEFS[key] && MM.DEFS[key].name) || pid;
      return h("select", { class: "voice-pick", title: `${name} chưa có giọng: chọn một giọng VOICEVOX để viết câu của ${name} (ghi công VOICEVOX:<nhân vật>)`, onchange: (e) => {
        const id = Number(e.target.value); if (!e.target.value || !Number.isInteger(id)) return;
        lessonEdit((st2) => ML.addVoice(st2, pid, id, { name }));
        setStatus(`${name} nói bằng giọng ${(ST.talkStyles[id] || []).join(" · ") || id} — chọn ${name} ở ô người nói của câu`, "dirty");
      } }, opt("", "🔊 giọng…", true), ...Object.entries(ST.talkStyles || {}).map(([id, cs]) => opt(id, `${(cs || []).join(" · ")} (${id})`)));
    };
    for (const [pid, p] of Object.entries(sc.people || {})) {
      if (!p || typeof p !== "object") continue;
      const isM = String(p.kind || "").startsWith("mascot:");
      const pose = isM ? h("select", { title: "động tác khi cảnh mở", onchange: (e) => lessonEdit((st2, s2) => { s2.people[pid].pose = e.target.value; }) },
        ...(acts.includes(p.pose) || !p.pose ? [] : [opt(p.pose, p.pose, true)]), ...acts.map((a) => opt(a, a, (p.pose || "idle") === a))) : h("small", { class: "hint" }, p.kind);
      people.append(h("div", { class: "actor" + (LS.pick && LS.pick.what === "person" && LS.pick.key === pid ? " on" : "") },
        h("div", { class: "row", style: "margin:0" }, h("b", {}, pid), pose,
          h("button", { class: "mini", title: "quay mặt", onclick: () => lessonEdit((st2, s2) => { s2.people[pid].face = p.face === "left" ? "right" : "left"; }) }, p.face === "left" ? "←" : "→"),
          voiceless.includes(pid) ? voicePick(pid, p) : null,
          h("small", { class: "hint mono" }, `(${Math.round(p.x)}, ${Math.round(p.y ?? 150)})`), h("span", { class: "grow" }),
          h("button", { class: "x", title: "bỏ nhân vật (cùng các động tác của họ trong các câu)", onclick: () => lessonEdit((st2, s2) => { ML.removePerson(s2, pid); if (LS.pick && LS.pick.key === pid) LS.pick = null; }) }, "✕"))));
    }
    const addWho = h("select", { onchange: (e) => {
      const who = e.target.value; if (!who) return;
      lessonEdit((st2, s2) => {
        LS.pick = { what: "person", key: ML.addPerson(s2, who) };
      });
      LS.view = "stage"; updateLessonView();
    } }, opt("", "+ nhân vật…", true), ...Object.keys(MM.DEFS).filter((k) => !k.startsWith("__")).map((k) => opt(k, MM.DEFS[k].name || k)));
    box.append(h("div", { class: "group-h" }, "Nhân vật", h("span", { class: "grow" }), addWho), people);

    // lines, and who does what on each
    const mascots = Object.keys(sc.people || {}).filter((pid) => sc.people[pid] && String(sc.people[pid].kind || "").startsWith("mascot:"));
    const lines = h("div", { class: "lines" });
    (Array.isArray(sc.lines) ? sc.lines : []).forEach((ln, i) => {
      if (!ln || typeof ln !== "object") return;
      const stateTag = h("span", {});
      // the clip's state and the reading's warning follow the words as they are typed (the form is not redrawn then)
      const showState = () => {
        const state = ML.lineAudioState(ln, LS.story, LS.audioBase);
        stateTag.className = `audio-state ${state}`;
        stateTag.title = state === "ok" ? ln.audioUrl : state === "stale" ? "clip này đọc chữ / giọng cũ" : "chưa có giọng";
        stateTag.textContent = state === "ok" ? "♪ có giọng" : state === "stale" ? "♪ cũ" : "♪ chưa";
        if (!reading) return;
        const old = ML.oldReading(ln, LS.story, LS.audioBase);
        reading.firstChild.classList.toggle("bad-text", old);
        reading.firstChild.textContent = old ? "⚠ cách đọc của câu cũ:" : "cách đọc:";
      };
      const spk = h("select", { title: "người nói", onchange: (e) => lessonEdit((st2) => ML.setLineVoice(st2, ln, e.target.value)) },
        ...(speakers.includes(ln.voice) ? [] : [opt(ln.voice || "", ln.voice || "?", true)]), ...speakers.map((v) => opt(v, ML.speakerName(LS.story, v), ln.voice === v)));
      const isText = typeof ln.jaRuby === "string" || ln.jaRuby == null;
      const view = rubyView(isText ? ln.jaRuby || "" : "");
      const probs = h("div", { class: "hint bad-text" }, ML.rubyProblems(ln.jaRuby).join(" · "));
      const ja = h("input", { type: "text", class: "ja", value: isText ? ln.jaRuby || "" : "", disabled: !isText, placeholder: isText ? "{今日|きょう}は いい {天気|てんき}です。" : "(dạng mảng {t, r} — sửa trong JSON)", "data-line": ln.id,
        oninput: (e) => {
          const v = e.target.value;
          lessonEdit(() => ML.setLineText(ln, v), { form: false });
          view.replaceWith(rubyView(v)); probs.textContent = ML.rubyProblems(v).join(" · "); showState();
        } });
      // the form is not redrawn while typing: keep the live preview node in sync
      const vi = h("input", { type: "text", value: ln.vi || "", placeholder: "nghĩa tiếng Việt", oninput: (e) => lessonEdit(() => { ln.vi = e.target.value; }, { form: false }) });
      // ttsText: how VOICEVOX reads the line (a name in kana…); shown when the line has one
      // a line the last 🔊 heard said otherwise than its furigana (LS.misread) shows the box at once, and any line can
      // open it with "+ cách đọc": before, the box existed only on a line that already had a ttsText, so the status
      // "viết cách đọc (ô Cách đọc …)" pointed at a box that was not there (l05 来ません heard きません)
      const misread = LS.misread && LS.misread[ln.id];
      const addReading = typeof ln.ttsText === "string" || !isText ? null : h("button", { class: "mini" + (misread ? " warn" : ""), type: "button",
        title: misread ? `VOICEVOX: ${misread}\nViết cách đọc (ttsText): chép câu, chỉ đổi chữ bị đọc sai sang kana, rồi 🔊 lại` : "Cách đọc riêng cho VOICEVOX (ttsText): khi giọng đọc sai một chữ / tên riêng",
        onclick: () => { lessonEdit(() => ML.setLineReading(ln, ln.jaPlain || ML.plainOf(ln.jaRuby || ""))); setTimeout(() => { const el = document.querySelector(`#lessonForm input.tts[data-line="${ln.id}"]`); if (el) el.focus(); }, 0); } },
        misread ? "⚠ + cách đọc" : "+ cách đọc");
      const reading = typeof ln.ttsText === "string" ? h("label", { class: "row reading", style: "margin:2px 0 0", title: "ttsText: VOICEVOX đọc câu theo chữ này (vd. tên riêng viết bằng kana). Để trống = đọc theo chữ của câu." },
        h("span", { class: "hint" }, "cách đọc:"),
        h("input", { type: "text", class: "tts", "data-line": ln.id, value: ln.ttsText, placeholder: "để trống = đọc theo chữ", oninput: (e) => { lessonEdit(() => ML.setLineReading(ln, e.target.value), { form: false }); showState(); }, onchange: () => renderLesson(false) })) : null;
      showState();
      const mv = (d) => lessonEdit((st2, s2) => ML.moveLine(s2, i, d)); // what happens on the line moves with it
      lines.append(h("div", { class: "line", "data-line": ln.id },
        h("div", { class: "row", style: "margin:0 0 4px" }, h("span", { class: "mono hint" }, `${i}`, h("span", { class: "lid" }, ` · ${ln.id || "?"}`)), spk, stateTag, h("span", { class: "grow" }),
          h("button", { class: "mini", title: "Nghe thử trong app từ câu này", onclick: () => previewLesson(i) }, "▶"),
          h("button", { class: "mini", disabled: !ST.server, title: ST.server ? "Tạo giọng VOICEVOX cho câu này" : "Cần studio_server.py + VOICEVOX trên máy", onclick: () => voiceLines([ln.id]) }, "🔊"),
          addReading,
          i > 0 ? h("button", { class: "x", title: "lên", onclick: () => mv(-1) }, "↑") : null,
          i < sc.lines.length - 1 ? h("button", { class: "x", title: "xuống", onclick: () => mv(1) }, "↓") : null,
          h("button", { class: "x", title: "xoá câu (cùng các động tác của câu)", onclick: () => lessonEdit((st2, s2) => ML.removeLine(s2, i)) }, "✕")),
        h("div", { class: "row", style: "margin:0" }, ja, isText ? furiganaButton(ja, (v) => lessonEdit(() => ML.setLineText(ln, v))) : null),
        view, probs, reading, vi, lineActionRow(sc, i, mascots, acts)));
    });
    box.append(h("div", { class: "group-h" }, "Thoại", h("span", { class: "grow" }),
      h("button", { class: "mini", onclick: () => lessonEdit((st2, s2) => { const ln = ML.addLine(st2, s2, null, "", ""); setTimeout(() => { const el = document.querySelector(`#lessonForm input.ja[data-line="${ln.id}"]`); if (el) el.focus(); }, 0); }) }, "+ câu")), lines);
    if (!(sc.lines || []).length) lines.append(h("p", { class: "hint" }, "Chưa có câu: bấm + câu."));

    // mini-game
    const game = h("div", { class: "game" });
    const inter = sc.interaction;
    if (!inter || typeof inter !== "object") {
      game.append(h("div", { class: "row" },
        h("button", { onclick: () => { lessonEdit((st2, s2) => { ML.addDragGame(s2); LS.pick = { what: "from", idx: 0 }; }); LS.view = "stage"; updateLessonView(); } }, "+ Trò kéo thả"),
        h("button", { onclick: () => { lessonEdit((st2, s2) => { ML.addTapGame(s2); LS.pick = { what: "spot", idx: 0 }; }); LS.view = "stage"; updateLessonView(); } }, "+ Trò chạm")),
        h("p", { class: "hint" }, "Trò chơi chạy sau các câu của cảnh. Đặt vị trí trên ✎ Sân khấu: kéo vòng cam (món) và vòng xanh (đích)."));
    } else {
      game.append(h("div", { class: "form" }, ...field("hướng dẫn", h("input", { type: "text", value: inter.hint || "", oninput: (e) => lessonEdit((st2, s2) => { s2.interaction.hint = e.target.value; }, { form: false }) }))));
      const rowOf = (it, kind, i, extra) => {
        const lab = h("input", { type: "text", value: typeof it.label === "string" ? it.label : "", placeholder: "chữ (vd. {月|つき})", oninput: (e) => lessonEdit(() => { it.label = e.target.value; }, { form: false }) });
        return h("div", { class: "item" + (LS.pick && LS.pick.idx === i && LS.pick.what !== "person" ? " on" : "") },
          h("div", { class: "row", style: "margin:0" }, lab, furiganaButton(lab, (v) => lessonEdit(() => { it.label = v; }))),
          h("input", { type: "text", value: it.labelVi || "", placeholder: "nghĩa", oninput: (e) => lessonEdit(() => { it.labelVi = e.target.value; }, { form: false }) }),
          h("div", { class: "row", style: "margin:0" }, extra || null, h("button", { class: "x", title: "bỏ", onclick: () => lessonEdit((st2, s2) => { s2.interaction[kind].splice(i, 1); LS.pick = null; }) }, "✕")));
      };
      // a hand-typed shape that is not a list ({}…) is a [Cấu trúc] problem shown by the checks, not a crash here
      const listOf = (v) => (Array.isArray(v) ? v : []);
      const badList = (k) => inter[k] !== undefined && !Array.isArray(inter[k]) ? h("p", { class: "hint bad-text" }, `interaction.${k} phải là một danh sách [ … ] — sửa trong JSON bên dưới`) : null;
      if (inter.type === "drag") {
        game.append(...[badList("items")].filter(Boolean));
        listOf(inter.items).forEach((it, i) => it && typeof it === "object" && game.append(rowOf(it, "items", i)));
        game.append(h("div", { class: "row" }, h("button", { class: "mini", onclick: () => lessonEdit((st2, s2) => { ML.addDragItem(s2); LS.pick = { what: "from", idx: s2.interaction.items.length - 1 }; }) }, "+ món")));
      } else if (inter.type === "tap") {
        game.append(...[badList("spots")].filter(Boolean));
        listOf(inter.spots).forEach((sp, i) => sp && typeof sp === "object" && game.append(rowOf(sp, "spots", i, h("input", { type: "number", value: sp.r || 14, min: 6, max: 60, title: "bán kính", style: "width:52px", onchange: (e) => lessonEdit(() => { sp.r = Math.round(Number(e.target.value) || 14); }) }))));
        game.append(h("div", { class: "row" }, h("button", { class: "mini", onclick: () => lessonEdit((st2, s2) => { ML.addTapSpot(s2); LS.pick = { what: "spot", idx: s2.interaction.spots.length - 1 }; }) }, "+ chỗ")));
      } else game.append(h("p", { class: "hint" }, `Trò "${inter.type}": sửa trong JSON bên dưới; vị trí kéo trên ✎ Sân khấu.`));
      game.append(h("div", { class: "row" }, h("span", { class: "grow" }), h("button", { class: "mini danger", onclick: () => { if (confirm("Bỏ trò chơi của cảnh này?")) lessonEdit((st2, s2) => { delete s2.interaction; LS.pick = null; }); } }, "Bỏ trò chơi")));
    }
    box.append(h("div", { class: "group-h" }, `Trò chơi${inter && inter.type ? ` · ${inter.type}` : ""}`), game);
  }

  // ---- the 320×200 stage of the scene: the set as the app draws it, the people, the game's zones; drag to place
  const bgImages = new Map();
  function lessonBg(sc) {
    const key = typeof sc.backdrop === "string" && sc.backdrop.startsWith("bg:") ? sc.backdrop.slice(3) : null;
    const ref = key && ((LS.story.assets || {}).backgrounds || {})[key];
    const path = typeof ref === "string" ? ref : ref && (ref.path || ref.src);
    if (!path) return null;
    let url;
    try { url = new URL(String(path).replace(/^\//, ""), appUrl()).toString(); } catch (e) { return null; }
    if (!bgImages.has(url)) { const im = new Image(); im.crossOrigin = "anonymous"; im.src = url; bgImages.set(url, im); } // CORS or nothing: never a tainted canvas
    const im = bgImages.get(url);
    return im.complete && im.naturalWidth ? im : null;
  }
  let lessonHits = [];
  function lessonZones(sc) {
    const out = [], inter = sc.interaction;
    if (!inter || typeof inter !== "object") return out;
    const listOf = (v) => (Array.isArray(v) ? v : []); // {} typed in the JSON: a [Cấu trúc] problem, not a crash
    listOf(inter.items).forEach((it, i) => {
      if (!it || typeof it !== "object") return;
      if (Array.isArray(it.from)) out.push({ what: "from", idx: i, x: it.from[0], y: it.from[1], r: 9, label: plainLabel(it.label) || it.id });
      if (Array.isArray(it.to)) out.push({ what: "to", idx: i, x: it.to[0], y: it.to[1], r: 10 });
    });
    listOf(inter.spots).forEach((sp, i) => sp && typeof sp === "object" && out.push({ what: "spot", idx: i, x: sp.x, y: sp.y, r: sp.r || 14, label: plainLabel(sp.label) || sp.id }));
    if (inter.hold && typeof inter.hold === "object") out.push({ what: "hold", idx: 0, x: inter.hold.x, y: inter.hold.y, r: 10, label: plainLabel(inter.hold.label) });
    return out;
  }
  function renderLessonStage() {
    const sc = LS.story && LS.story.scenes[LS.scene];
    if (!sc || typeof sc !== "object") { D.fillStyle = "#151823"; D.fillRect(0, 0, stage.width, stage.height); lessonHits = []; return; }
    const bd = ML.backdropOfScene(sc), back = bd && BACKDROPS[bd.set];
    const people = Object.entries(sc.people || {}).filter(([, p]) => p && typeof p === "object" && Number.isFinite(p.x)).sort((a, b) => (a[1].y ?? 150) - (b[1].y ?? 150));
    const whoOf = (p) => { const w = String(p.kind || "").startsWith("mascot:") ? p.kind.slice(7) : null; return w && MM.DEFS[w] ? w : null; };
    const list = people.filter(([, p]) => whoOf(p)).map(([pid, p]) => ({ pid, p, who: whoOf(p), x: p.x, y: p.y ?? 150, s: p.scale || 1.4, facing: p.face === "left" ? -1 : 1, costume: p.costume, action: !p.pose || p.pose === "stand" ? "idle" : p.pose, off: (p.seed || 0) * 3 }));
    const loop = stageLoop(list.map((it) => it.action)), t = loop ? ST.sceneT % loop : ST.sceneT;
    if (back) back.draw(L, t, bd.params);
    else { L.fillStyle = "#1d2030"; L.fillRect(0, 0, LW, LH); const im = lessonBg(sc); if (im) L.drawImage(im, 0, 0, LW, LH); }
    const drawn = people.filter(([, p]) => !whoOf(p)).map(([pid, p]) => {
      const y = p.y ?? 150;
      L.fillStyle = "rgba(255,255,255,0.35)"; L.fillRect(p.x - 8, y - 24, 16, 24);
      return { pid, p, box: [p.x - 8, y - 24, p.x + 8, y], head: [p.x - 8, y - 24, p.x + 8, y - 14] };
    });
    for (const { it, m } of drawStageCast(L, list, t)) {
      const box = actorBox({ m });
      drawn.push({ pid: it.pid, p: it.p, box, head: [box[0], box[1], box[2], box[1] + (box[3] - box[1]) * 0.45] });
    }
    if (back && back.front) back.front(L, t, bd.params);
    D.imageSmoothingEnabled = false;
    D.drawImage(lo, 0, 0, LW, LH, 0, 0, LW * SC, LH * SC);
    drawGrid(D);
    // zones: orange = what the player picks up, green = where it goes, blue = a spot to tap; red = a problem
    const zones = lessonZones(sc), clash = new Set(ML.dragClashes(sc).flat());
    const items = sc.interaction && Array.isArray(sc.interaction.items) ? sc.interaction.items : [];
    D.save(); D.font = "bold 12px system-ui, sans-serif"; D.lineWidth = 2;
    for (const z of zones.filter((q) => q.what === "from")) {
      const it = items[z.idx]; if (!it || !Array.isArray(it.to)) continue;
      D.setLineDash([6, 5]); D.strokeStyle = "rgba(255,226,140,0.9)"; D.beginPath(); D.moveTo(z.x * SC, z.y * SC); D.lineTo(it.to[0] * SC, it.to[1] * SC); D.stroke(); D.setLineDash([]);
    }
    const warn = [];
    for (const z of zones) {
      const picked = LS.pick && LS.pick.what === z.what && LS.pick.idx === z.idx;
      const onFace = drawn.find((d) => z.x + z.r > d.head[0] && z.x - z.r < d.head[2] && z.y + z.r > d.head[1] && z.y - z.r < d.head[3]);
      const bad = (z.what === "from" && clash.has(items[z.idx] && items[z.idx].id)) || !!onFace;
      if (onFace) warn.push(`${z.label || z.what} đè mặt ${onFace.pid}`);
      const col = bad ? "#ff6b6b" : z.what === "from" ? "#f2a24a" : z.what === "to" ? "#7ed38a" : "#76cdd6";
      D.fillStyle = col + "55"; D.strokeStyle = col; D.lineWidth = picked ? 3 : 2;
      D.beginPath(); D.arc(z.x * SC, z.y * SC, z.r * SC, 0, Math.PI * 2); if (z.what !== "to") D.fill(); D.stroke();
      if (z.label) { D.fillStyle = "#fff"; D.strokeStyle = "rgba(0,0,0,0.7)"; D.lineWidth = 3; const tx = z.x * SC - D.measureText(z.label).width / 2, ty = (z.y - z.r) * SC - 6; D.strokeText(z.label, tx, ty); D.fillText(z.label, tx, ty); }
    }
    for (const d of drawn) {
      const picked = LS.pick && LS.pick.what === "person" && LS.pick.key === d.pid;
      D.fillStyle = picked ? "#f2a24a" : "rgba(255,255,255,0.8)"; D.font = "12px ui-monospace, monospace";
      D.fillText(`${d.pid}${picked ? ` (${Math.round(d.p.x)}, ${Math.round(d.p.y ?? 150)})` : ""}`, d.box[0] * SC, d.box[1] * SC - 4);
      if (picked) { D.strokeStyle = "#f2a24a"; D.setLineDash([6, 4]); D.lineWidth = 2; D.strokeRect(d.box[0] * SC, d.box[1] * SC, (d.box[2] - d.box[0]) * SC, (d.box[3] - d.box[1]) * SC); D.setLineDash([]); }
    }
    const msgs = [...warn, ...(clash.size ? ["hai món kéo gần nhau ≤ 18 px"] : [])];
    if (msgs.length) { D.fillStyle = "rgba(60,10,14,0.85)"; D.fillRect(0, LH * SC - 24, LW * SC, 24); D.fillStyle = "#ffb3b3"; D.font = "13px system-ui, sans-serif"; D.fillText(`⚠ ${msgs.join(" · ")}`, 8, LH * SC - 8); }
    D.restore();
    lessonHits = [...zones.map((z) => ({ ...z, zone: true })), ...drawn.map((d) => ({ what: "person", key: d.pid, box: d.box }))];
    window.__lessonStage = { zones, people: drawn.map((d) => ({ pid: d.pid, x: d.p.x, y: d.p.y, box: d.box })), warnings: msgs };
  }
  function lessonStageDown(e, X, Y) {
    const sc = LS.story && LS.story.scenes[LS.scene]; if (!sc) return;
    const z = lessonHits.filter((q) => q.zone).map((q) => ({ q, d: Math.hypot(q.x - X, q.y - Y) })).filter((o) => o.d <= Math.max(7, Math.min(o.q.r, 14))).sort((a, b) => a.d - b.d)[0];
    const person = !z && [...lessonHits].reverse().find((q) => q.what === "person" && X >= q.box[0] && X <= q.box[2] && Y >= q.box[1] && Y <= q.box[3]);
    const hit = z ? z.q : person;
    if (!hit) { LS.pick = null; renderLessonForm(); return; }
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa ô JSON trước", "dirty"); return; }
    stage.setPointerCapture(e.pointerId);
    const p = hit.what === "person" ? sc.people[hit.key] : null;
    const at = p ? [p.x, p.y ?? 150] : [hit.x, hit.y];
    LS.pick = hit.what === "person" ? { what: "person", key: hit.key } : { what: hit.what, idx: hit.idx };
    ST.drag = { kind: "lesson", pick: LS.pick, dx: at[0] - X, dy: at[1] - Y, moved: false };
  }
  function lessonStageMove(X, Y) {
    const sc = LS.story && LS.story.scenes[LS.scene], d = ST.drag; if (!sc || !d) return;
    const x = Math.round(clamp(X + d.dx, 0, LW)), y = Math.round(clamp(Y + d.dy, 0, LH)), pk = d.pick, inter = sc.interaction || {};
    if (pk.what === "person" && sc.people[pk.key]) Object.assign(sc.people[pk.key], { x, y });
    else if ((pk.what === "from" || pk.what === "to") && Array.isArray(inter.items) && inter.items[pk.idx]) inter.items[pk.idx][pk.what] = [x, y];
    else if (pk.what === "spot" && Array.isArray(inter.spots) && inter.spots[pk.idx]) Object.assign(inter.spots[pk.idx], { x, y });
    else if (pk.what === "hold" && inter.hold) Object.assign(inter.hold, { x, y });
    d.moved = true;
  }
  function lessonStageUp() {
    const d = ST.drag; ST.drag = null;
    lessonEdit(() => {}, { form: true }); // the move into the editor, the checks, the draft
    if (d && d.moved) setStatus("đã đặt lại vị trí — chưa lưu", "dirty");
  }

  // ---- voices (studio_server.py + VOICEVOX) and the share link
  function linesNeedingVoice() {
    const out = [];
    for (const sc of LS.story.scenes) if (sc && typeof sc === "object") for (const { line } of ML.spokenLines(sc)) {
      // a sung line (lyrics) is made again by ♪ Bài hát, never read aloud
      if (line && line.id && !(Array.isArray(line.lyrics) && line.lyrics.length) && ML.spokenText(line).trim() && ML.lineAudioState(line, LS.story, LS.audioBase) !== "ok") out.push(line.id);
    }
    return [...new Set(out)];
  }
  async function voiceLines(ids) {
    if (!ST.server) { setStatus("tạo giọng cần chạy studio_server.py (+ VOICEVOX) trên máy", "dirty"); return; }
    if (!LS.story || LS.voicing) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước", "dirty"); return; }
    if (!ids.length) { setStatus("mọi câu đã có giọng đúng chữ ✓"); return; }
    // a ttsText kept from the old words would read the old sentence again: confirmed (dropped) or edited first
    const old = ids.map((k) => ML.linesById(LS.story)[k]).filter((ln) => ln && ML.oldReading(ln, LS.story, LS.audioBase));
    if (old.length) {
      const list = old.slice(0, 4).map((ln) => `${ln.id}: 「${ln.ttsText}」`).join("\n");
      if (!confirm(`${old.length} câu đã đổi chữ nhưng cách đọc (ttsText) vẫn là của câu cũ:\n${list}\n\nOK = bỏ cách đọc cũ, đọc theo chữ mới · Huỷ = sửa ô "cách đọc" của câu trước`)) {
        setStatus(`chưa tạo giọng: sửa ô "cách đọc" của ${old.map((ln) => ln.id).join(", ")} (hoặc xoá trống để đọc theo chữ)`, "dirty");
        return;
      }
      lessonEdit(() => { for (const ln of old) ML.setLineReading(ln, ""); });
    }
    const id = LS.id, session = LS.session, byId = ML.linesById(LS.story);
    const asked = Object.fromEntries(ids.filter((k) => byId[k]).map((k) => [k, ML.voiceSig(byId[k], LS.story.voices)]));
    LS.voicing = true; setStatus(`đang tạo giọng ${ids.length} câu (VOICEVOX)…`);
    try {
      const r = await fetch("api/story/voice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, story: LS.story, lines: ids }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.status);
      if (LS.session !== session) { setStatus(`giọng của ${id} xong sau khi đã mở bài khác — mở lại ${id} và bấm 🔊 lại`, "dirty"); return; }
      const now = ML.linesById(LS.story);
      let n = 0, moved = 0;
      for (const [lid, v] of Object.entries(j.voiced || {})) {
        const ln = now[lid]; if (!ln) continue;
        // typed again while VOICEVOX worked: that clip is for the old words
        if (ML.voiceSig(ln, LS.story.voices) !== asked[lid]) { moved++; continue; }
        Object.assign(ln, v); if (!v.mouth) delete ln.mouth; if (!v.moras) delete ln.moras; if (!v.ttsFor) delete ln.ttsFor;
        LS.audioBase[v.audioUrl] = ML.voiceSig(ln, LS.story.voices);
        n++;
      }
      const errs = Object.entries(j.errors || {});
      // furigana the clip does not say ({日本|にほん} heard ニッポン): the reading box fixes it
      const reads = Object.entries(j.readings || {});
      LS.misread = { ...(LS.misread || {}) };
      for (const id of Object.keys(j.voiced || {})) delete LS.misread[id];
      for (const [k, m] of reads) LS.misread[k] = m;
      LS.quick = lessonQuick(); renderLesson(true); saveLessonDraft();
      window.__lastLessonVoice = { voiced: Object.keys(j.voiced || {}), errors: j.errors || {}, readings: j.readings || {} };
      setStatus(`đã tạo giọng ${n} câu${moved ? ` · ${moved} câu đổi chữ trong lúc tạo: bấm 🔊 lại` : ""}${errs.length ? ` · lỗi: ${errs.map(([k, m]) => `${k}: ${m}`).join("; ")}` : ""}${reads.length ? ` · cách đọc: ${reads.map(([k, m]) => `${k}: ${m}`).join("; ")}` : ""} — nhớ Lưu bài`, errs.length || moved || reads.length ? "dirty" : "");
    } catch (e) { setStatus(`không tạo được giọng: ${e.message || e}`, "dirty"); }
    finally { LS.voicing = false; }
  }
  async function shareLesson() {
    if (!LS.story) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước khi chia sẻ", "dirty"); return; }
    const play = ML.previewStory(LS.story, LS.audioBase); // never a clip of old words
    let url;
    try { url = await ML.shareUrl(appUrl(), play.story); } catch (e) { setStatus(`không tạo được link: ${e.message || e}`, "dirty"); return; }
    window.__lessonShareUrl = url;
    let copied = false;
    try { await navigator.clipboard.writeText(url); copied = true; } catch (e) { copied = false; }
    const issues = (LS.quick && LS.quick.issues) || [];
    const local = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(appUrl());
    const notes = [local ? "ô App đang là máy này — người khác không mở được: đổi ô App thành địa chỉ trang web" : null,
      issues.length ? `bài còn ${issues.length} lỗi` : null, ST.server ? "giọng chỉ phát khi file audio đã lên trang (Lưu bài + đẩy lên git)" : "bài làm trên web chưa có giọng (cần VOICEVOX ở máy)"].filter(Boolean);
    const note = $("#lessonPreviewNote"); note.innerHTML = "";
    note.append(h("a", { href: url, target: "_blank", rel: "noopener" }, "🔗 link bài"), ` (${Math.round(url.length / 100) / 10}k ký tự${copied ? ", đã chép" : ""})${notes.length ? " · " + notes.join(" · ") : ""}`);
    setStatus(copied ? "đã chép link chia sẻ bài học" : "link chia sẻ ở dòng ghi chú trên khung (chuột phải → chép)", notes.length ? "dirty" : "");
  }

  /** 📦 the draft as a lesson package: story.json (as edited, unsaved too) + every clip / picture it plays + credits */
  async function packageLesson() {
    if (!LS.story || !ST.server || LS.packing) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước khi xuất gói", "dirty"); return; }
    const play = ML.previewStory(LS.story, LS.audioBase); // a clip of old words is never packaged
    if (play.stale.length && !confirm(`${play.stale.length} câu đã đổi chữ nhưng chưa tạo giọng lại (${play.stale.slice(0, 4).join(", ")}) — trong gói các câu này không có giọng.\n\nOK = vẫn xuất · Huỷ = bấm 🔊 trước`)) return;
    const id = LS.id, session = LS.session, sent = JSON.stringify(LS.story); // the check result is about THIS content
    // + the Studio's motions / characters as they are now (unsaved edits too): the ones the lesson plays go into the
    // package, so it moves as the author saw it in the preview (the site's bundled copy may be older)
    const post = (force) => fetch("api/story/package", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, story: play.story, force, motions: ST.data, characters: ST.chars }) });
    LS.packing = true;
    try {
      let r = await post(false);
      if (r.status === 422) {
        const j = await r.json().catch(() => ({ issues: [] }));
        if (session !== LS.session) { setStatus(`gói ${id}: kết quả kiểm tra đến sau khi đã mở bài khác — mở lại ${id} rồi xuất lại`, "dirty"); return; }
        LS.full = { issues: j.issues || [], warnings: j.warnings || [] }; LS.fullFor = sent; renderLesson(false);
        if (!confirm(`content_validator báo ${j.issues.length} lỗi:\n\n${j.issues.slice(0, 8).join("\n")}\n\nVẫn xuất gói?`)) { setStatus("chưa xuất gói: bài còn lỗi", "dirty"); return; }
        r = await post(true);
      }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `HTTP ${r.status}`); }
      const blob = await r.blob();
      let summary = {};
      try { summary = JSON.parse(r.headers.get("X-Lesson-Package") || "{}"); } catch (e) { summary = {}; }
      const name = `${id}.lesson.zip`;
      download(name, blob);
      window.__lastLessonPackage = { name, size: blob.size, stale: play.stale, ...summary };
      const kb = blob.size < 1048576 ? `${Math.round(blob.size / 1024)} KB` : `${(blob.size / 1048576).toFixed(1)} MB`;
      const notes = [lessonDirty() ? "bản đang sửa, chưa lưu" : null, summary.issues ? `còn ${summary.issues} lỗi` : null, play.stale.length ? `${play.stale.length} câu chưa có giọng` : null].filter(Boolean);
      setStatus(`đã xuất ${name}: ${summary.files || "?"} file, ${kb}${summary.credits && summary.credits.length ? ` · ghi công ${summary.credits.join(", ")}` : ""}${notes.length ? ` · ${notes.join(" · ")}` : ""} — mở trên trang bằng 📦 Mở gói bài`, notes.length ? "dirty" : "");
    } catch (e) { setStatus(`không xuất được gói: ${e.message || e}`, "dirty"); }
    finally { LS.packing = false; }
  }

  const postJSON = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  /** a modal of the lesson tab; `keep`: closing only hides it (a video still being made, its result to see again) */
  const studioDialog = (id, title, keep = false) => {
    $(`#${id}`)?.remove();
    const dlg = h("dialog", { id, class: "studio-dialog" });
    if (!keep) dlg.addEventListener("close", () => dlg.remove());
    dlg.append(h("h3", {}, title));
    document.body.append(dlg);
    return dlg;
  };
  const clockOf = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

  /** 🎬 an MP4 of the draft (unsaved too), made from its package by exporter/export_video.mjs as a job of the server */
  async function videoLesson() {
    if (!LS.story || !ST.server) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước khi xuất video", "dirty"); return; }
    const aspect = $("#lessonVideoAspect").value === "9:16" ? "9:16" : "16:10";
    // one video at a time: the one being made (or just made of this very draft) is shown again, not made twice
    const last = LS.video;
    if (last && last.dlg.isConnected && (LS.filming || (last.id === LS.id && last.aspect === aspect && last.sent === JSON.stringify(LS.story)))) {
      if (!last.dlg.open) last.dlg.showModal();
      return;
    }
    if (LS.filming) return;
    if (last) last.dlg.remove();
    const play = ML.previewStory(LS.story, LS.audioBase);
    if (play.stale.length && !confirm(`${play.stale.length} câu đã đổi chữ nhưng chưa tạo giọng lại (${play.stale.slice(0, 4).join(", ")}) — trong video các câu này không có giọng.\n\nOK = vẫn xuất · Huỷ = bấm 🔊 trước`)) return;
    const id = LS.id, session = LS.session, sent = JSON.stringify(LS.story);
    const post = (force) => postJSON("api/story/video", { id, story: play.story, force, aspect, motions: ST.data, characters: ST.chars });
    const dlg = studioDialog("lessonVideoDlg", `🎬 Video ${aspect === "9:16" ? "dọc 9:16 (1080×1920)" : "ngang 16:10"} · ${id}`, true);
    LS.video = { dlg, id, aspect, sent };
    const state = h("p", { class: "progress" }, "đang đóng gói bài…");
    const body = h("div", {});
    const close = h("button", { class: "mini", onclick: () => dlg.close() }, "Đóng (video vẫn được làm tiếp — bấm 🎬 để xem lại)");
    dlg.append(state, body, h("div", { class: "row" }, h("span", { class: "grow" }), close));
    dlg.showModal();
    LS.filming = true;
    try {
      let r = await post(false);
      if (r.status === 422) {
        const j = await r.json().catch(() => ({ issues: [] }));
        if (session === LS.session) { LS.full = { issues: j.issues || [], warnings: j.warnings || [] }; LS.fullFor = sent; renderLesson(false); }
        if (!confirm(`content_validator báo ${(j.issues || []).length} lỗi:\n\n${(j.issues || []).slice(0, 8).join("\n")}\n\nVẫn xuất video?`)) {
          dlg.remove(); LS.video = null; setStatus("chưa xuất video: bài còn lỗi", "dirty"); return;
        }
        r = await post(true);
      }
      let j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      const t0 = Date.now();
      setStatus(`đang làm video ${id} (${aspect})… — có thể mất vài phút; đóng hộp này vẫn được`);
      while (!j.done) {
        state.textContent = `đang quay từng khung hình (${clockOf((Date.now() - t0) / 1000)})${j.progress ? ` · ${j.progress}` : ""}${j.already ? " · video này đang được làm từ trước" : ""}`;
        await new Promise((res) => setTimeout(res, 2000));
        const q = await fetch(`api/story/video?job=${encodeURIComponent(j.job)}`, { cache: "no-store" });
        const next = await q.json().catch(() => ({}));
        if (!q.ok) throw new Error(next.error || `HTTP ${q.status}`);
        j = { ...next, already: j.already };
      }
      window.__lastLessonVideo = j;
      if (!j.exported) throw new Error(j.error || j.log || "export_video.mjs không ra file MP4");
      const problems = j.problems || [], shrunk = j.captions_shrunk || [];
      state.textContent = `xong: ${clockOf(j.durationSec || 0)} (bài ${clockOf(j.lessonSec || 0)} + thẻ ghi công ${Math.round(j.endCreditsSec || 0)} s)${problems.length ? ` · ${problems.length} vấn đề` : " · không có vấn đề"}`;
      state.className = problems.length ? "progress" : "";
      const desc = h("textarea", { rows: 7, readonly: true }, j.description_text || "");
      body.append(
        h("video", { src: `${j.files.mp4}&t=${Date.now()}`, controls: true, preload: "metadata", playsinline: true }),
        h("div", { class: "row" },
          h("a", { class: "button", href: j.files.mp4, download: (j.mp4 || "").split(/[\\/]/).pop() || `${id}.mp4` }, "⬇ Tải MP4"),
          j.files.description ? h("a", { class: "button alt", href: j.files.description, download: `${id}.description.txt` }, "⬇ mô tả .txt") : "",
          h("span", { class: "hint" }, j.mp4 || "")),
        ...(problems.length ? [h("div", { class: "out bad" }, problems.join("\n"))] : []),
        // {fit, text} of the exporter: how small, and the start of the line (its speaker and Japanese)
        ...(shrunk.length ? [h("p", { class: "hint" }, `phụ đề thu nhỏ cho vừa khung: ${shrunk.map((s) => (s && typeof s === "object"
          ? `${Math.round((Number(s.fit) || 1) * 100)}% «${String(s.text || "").slice(0, 28)}…»` : String(s))).join(" · ")}`)] : []),
        ...(j.description_text ? [h("p", { class: "hint" }, "Đoạn mô tả để đăng kèm (tên bài, ghi công giọng đọc VOICEVOX, tác giả, giấy phép):"), desc,
          h("div", { class: "row" }, h("button", { class: "mini", onclick: async () => {
            try { await navigator.clipboard.writeText(desc.value); setStatus("đã chép đoạn mô tả"); } catch (e) { desc.select(); setStatus("chọn sẵn đoạn mô tả — Ctrl+C để chép", "dirty"); }
          } }, "Chép mô tả"))] : []));
      close.textContent = "Đóng";
      setStatus(`đã xuất video ${id} (${aspect}, ${clockOf(j.durationSec || 0)})${problems.length ? ` · ${problems.length} vấn đề` : ""}${dlg.open ? "" : " — bấm 🎬 để xem"}`, problems.length ? "dirty" : "");
    } catch (e) {
      state.textContent = `không xuất được video: ${e.message || e}`; state.className = "";
      body.append(h("div", { class: "out bad" }, String(e.message || e)));
      close.textContent = "Đóng";
      LS.video = null; // a failed one is not shown again: 🎬 tries anew
      if (!dlg.open) dlg.remove();
      else dlg.addEventListener("close", () => dlg.remove(), { once: true });
      setStatus(`không xuất được video: ${e.message || e}`, "dirty");
    } finally { LS.filming = false; }
  }

  // ---- ⏱ the draft's timeline: measured by the player (export_video.mjs --check on its package, the MP4's clock)
  /** the rows of a timeline: one per scene on the same scale (the longest scene fills the row), its lines as blocks
   * (a game's lines dashed), the game hatched; a block plays the draft from that line (▶) */
  function timelineView(tl, onLine) {
    const scenes = tl.scenes || [];
    const longest = Math.max(1, ...scenes.map((s) => s.sec || 0));
    const pct = (t) => `${Math.max(0, Math.min(100, (t / longest) * 100)).toFixed(2)}%`;
    const speakers = [...new Set(scenes.flatMap((s) => (s.lines || []).map((l) => l.speaker || "")))];
    const hue = (who) => (speakers.indexOf(who) * 67 + 190) % 360;
    const overview = h("div", { class: "tl-overview", title: "cả bài: mỗi cảnh dài bao lâu" },
      ...scenes.map((s) => h("span", { style: `flex:${Math.max(0.01, s.sec || 0)}`, title: `cảnh ${s.idx} ${s.id} · ${(s.sec || 0).toFixed(1)} s` }, String(s.idx))));
    const rows = scenes.map((s) => h("div", { class: "tl-row", "data-scene": String(s.idx) },
      h("button", { class: "tl-scene mini", title: `xem thử cảnh ${s.idx} từ đầu`, onclick: () => onLine(s.idx, null) },
        `${s.idx} ${s.id}`, h("small", {}, ` ${(s.sec || 0).toFixed(1)} s`)),
      h("div", { class: "tl-track" },
        ...(s.game ? [h("span", { class: "tl-game", style: `left:${pct(s.game.start - s.start)};width:${pct(s.game.sec || 0)}`,
          title: `🎮 ${s.game.type}${s.game.hint ? ` «${s.game.hint}»` : ""} · ${(s.game.sec || 0).toFixed(1)} s` }, "🎮")] : []),
        ...(s.lines || []).map((l) => h("button", {
          class: `tl-line${l.kind === "game" ? " game" : ""}`, "data-line": l.id || "",
          style: `left:${pct(l.start - s.start)};width:${pct(Math.max(l.sec || 0, longest / 400))};--h:${hue(l.speaker || "")}`,
          title: `${l.id} · ${(l.start - s.start).toFixed(1)} s · ${(l.sec || 0).toFixed(1)} s${l.speaker ? ` · ${l.speaker}` : ""}\n${l.ja}${l.vi ? `\n${l.vi}` : ""}`,
          onclick: () => onLine(s.idx, l.id),
        }, l.id || "")))));
    return h("div", { class: "tl" }, overview, ...rows);
  }
  async function timelineLesson() {
    if (!LS.story || !ST.server) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước khi đo timeline", "dirty"); return; }
    const id = LS.id, session = LS.session;
    const play = ML.previewStory(LS.story, LS.audioBase);
    const dlg = studioDialog("lessonTimelineDlg", `⏱ Timeline · ${id}`);
    dlg.classList.add("wide");
    const state = h("p", { class: "progress" }, "đang đóng gói bài…");
    const body = h("div", {});
    dlg.append(state, body, h("div", { class: "row" }, h("span", { class: "grow" }), h("button", { class: "mini", onclick: () => dlg.close() }, "Đóng")));
    dlg.showModal();
    try {
      const r = await postJSON("api/story/timeline", { id, story: play.story, motions: ST.data, characters: ST.chars });
      let j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      const t0 = Date.now();
      while (!j.done) {
        state.textContent = `player đang phát bài trên đồng hồ ảo để đo (${clockOf((Date.now() - t0) / 1000)})…`;
        await new Promise((res) => setTimeout(res, 1500));
        if (!dlg.isConnected) return;
        const q = await fetch(`api/story/timeline?job=${encodeURIComponent(j.job)}`, { cache: "no-store" });
        j = await q.json().catch(() => ({}));
        if (!q.ok) throw new Error(j.error || `HTTP ${q.status}`);
      }
      window.__lastLessonTimeline = j;
      const tl = j.timeline || { scenes: [] };
      const problems = [...(j.problems || []), ...((tl.unplayed || []).length ? [`chưa bao giờ phát: ${tl.unplayed.join(", ")}`] : [])];
      state.textContent = `${clockOf(tl.durationSec || 0)} · ${(tl.scenes || []).length} cảnh · ${(tl.scenes || []).reduce((n, s) => n + (s.lines || []).length, 0)} câu${play.stale.length ? ` · ${play.stale.length} câu đổi chữ chưa có giọng (tính theo ước lượng)` : ""}`;
      state.className = "";
      body.append(timelineView(tl, (sceneIdx, lineId) => {
        if (session !== LS.session) return;
        dlg.close();
        const sc = LS.story.scenes[sceneIdx];
        const k = sc && lineId ? (sc.lines || []).findIndex((l) => l && l.id === lineId) : -1;
        if (LS.scene !== sceneIdx) selectLessonScene(sceneIdx);
        previewLesson(k > 0 ? k : 0);
      }),
      h("p", { class: "hint" }, "Bấm một câu: xem thử bản đang sửa từ câu đó · bấm tên cảnh: từ đầu cảnh. Cùng số liệu với MP4 và tool MCP lesson_timeline."),
      ...(problems.length ? [h("div", { class: "out bad" }, problems.join("\n"))] : []),
      h("details", {}, h("summary", { class: "hint" }, "dạng chữ"), h("pre", { class: "out" }, j.text || "")));
      setStatus(`timeline ${id}: ${clockOf(tl.durationSec || 0)}`);
    } catch (e) {
      state.textContent = `không đo được timeline: ${e.message || e}`; state.className = "";
      body.append(h("div", { class: "out bad" }, String(e.message || e)));
      setStatus(`không đo được timeline: ${e.message || e}`, "dirty");
    }
  }

  // ---- 📚 ready-made scenes (blocks.json): what each teaches, its picture, who plays it; put in by lesson_cli's
  // insert_block (the op lesson_edit takes), so a click and an MCP call make the same scene
  async function blockLibrary() {
    if (!LS.story || !ST.server) return;
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước khi chèn cảnh", "dirty"); return; }
    const lib = await getJSON("blocks.json", null);
    const blocks = (lib && lib.blocks) || {};
    window.__lessonBlocks = blocks;
    const cast = Object.keys(MM.DEFS).filter((n) => !n.startsWith("__"));
    const dlg = studioDialog("lessonBlocksDlg", `📚 Thư viện cảnh · chèn sau cảnh ${LS.scene} · ${(LS.story.scenes[LS.scene] || {}).id || ""}`);
    dlg.classList.add("wide");
    const note = h("p", { class: "hint" }, "Mỗi cảnh có sẵn bối cảnh, người, thoại (furigana + tiếng Việt), động tác và có khi một trò chơi. Đổi vai: tên trong thoại đổi theo. Chèn xong: 🔊 tạo giọng rồi Lưu bài.");
    const grid = h("div", { class: "block-grid" });
    for (const [name, b] of Object.entries(blocks)) {
      const roles = Object.entries(b.roles || {});
      const selects = roles.map(([r, who]) => h("select", { "data-role": r, title: `vai ${r}` },
        ...cast.map((c) => h("option", { value: c, selected: c === who }, (MM.DEFS[c] && MM.DEFS[c].name) || c))));
      const out = h("small", { class: "hint" });
      const go = h("button", { class: "primary mini", type: "button", onclick: async () => {
        const chosen = Object.fromEntries(selects.map((s) => [s.dataset.role, s.value]));
        if (new Set(Object.values(chosen)).size !== selects.length) { out.textContent = "mỗi vai một nhân vật"; return; }
        go.disabled = true; out.textContent = "đang chèn…";
        try { await insertBlockScene(name, chosen, dlg); } catch (e) { out.textContent = String(e.message || e); } finally { go.disabled = false; }
      } }, "Chèn");
      grid.append(h("figure", { class: "block-card", "data-block": name },
        b.thumb ? h("img", { src: b.thumb, alt: b.title || name, loading: "lazy", width: 240, height: 150 }) : null,
        h("figcaption", {},
          h("div", { class: "row" }, h("b", {}, b.title || name), h("span", { class: "grow" }), h("small", { class: "hint" }, [b.level, b.game && `trò chơi: ${b.game}`].filter(Boolean).join(" · "))),
          rubyView(b.titleJa || ""),
          h("p", { class: "hint" }, b.about || ""),
          h("div", { class: "row roles" }, ...selects.flatMap((s, i) => [h("small", { class: "hint" }, i ? "và" : "vai:"), s]), h("span", { class: "grow" }), go),
          out)));
    }
    if (!Object.keys(blocks).length) grid.append(h("p", { class: "hint" }, "không đọc được blocks.json"));
    dlg.append(note, grid, h("div", { class: "row" }, h("span", { class: "grow" }), h("button", { class: "mini", onclick: () => dlg.close() }, "Đóng")));
    dlg.showModal();
  }
  /** the block's scenes into the draft: the server runs the op on the story as it is now, the answer is taken only if
   * nothing changed meanwhile */
  async function insertBlockScene(name, cast, dlg) {
    const session = LS.session, sent = JSON.stringify(LS.story), at = LS.scene;
    const r = await postJSON("api/story/ops", { story: LS.story, ops: [{ op: "insert_block", block: name, after: at, cast }] });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    if (session !== LS.session || JSON.stringify(LS.story) !== sent) throw new Error("bài vừa đổi trong lúc chèn — bấm Chèn lại");
    const made = (j.results && j.results[0] && j.results[0].scenes) || [];
    lessonEdit((story) => {
      for (const k of Object.keys(story)) delete story[k];
      Object.assign(story, j.story);
      selectAfter(Math.max(0, story.scenes.findIndex((s) => s && s.id === made[0])));
    });
    window.__lastBlockInsert = { block: name, cast, scenes: made, needsVoice: j.needsVoice || [], quick: j.quick };
    dlg.close();
    LS.view = "stage"; updateLessonView();
    setStatus(`đã chèn ${name} (${made.join(", ")}) — ${(j.needsVoice || []).length} câu cần giọng: 🔊 rồi Lưu bài`, "dirty");
  }

  // ---- ♪ songs: a score (melody, chords, lyrics) checked, sung to listen to, then sung as a line of the scene
  /** a first score for the scene: its mascots, two phrases to change (mcp-server/song_maker.py, the skill's "Songs") */
  function songTemplate(story, sc) {
    const mascots = Object.entries((sc && sc.people) || {}).filter(([, p]) => p && String(p.kind || "").startsWith("mascot:")).map(([pid]) => pid);
    const solo = mascots[0] || "tanu";
    return {
      id: `${story.id || "lesson"}-song`, bpm: 116, key: "C", band: "ukulele",
      title: { jaRuby: "♪ あいさつの うた ♪", vi: "♪ Bài hát chào hỏi ♪" },
      phrases: [
        { who: solo, jaRuby: "おはよう おはよう", vi: "Chào buổi sáng!", notes: "お:C4:.5 は:D4:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _", chords: "C | C" },
        { who: mascots.length > 1 ? "all" : solo, jaRuby: "こんにちは みんな", vi: "Xin chào mọi người!", notes: "こ:G4:.5 ん:G4:.5 に:A4:.5 ち:G4:.5 わ:E4 _ み:F4:.5 ん:E4:.5 な:D4 _:2", chords: "F | G C" },
        { who: mascots.length > 1 ? "all" : solo, jaRuby: "さようなら またね", vi: "Tạm biệt, hẹn gặp lại!", notes: "さ:E4:.5 よ:D4:.5 お:E4 な:G4:.5 ら:E4:.5 _ ま:D4:.5 た:D4:.5 ね:C4:2 _", chords: "C | G7 C" },
      ],
    };
  }
  const songLinesOf = (sc) => ((sc && sc.lines) || []).filter((ln) => ln && Array.isArray(ln.lyrics) && ln.lyrics.length);
  function songReport(j) {
    const out = [];
    if (j.error) out.push(`✗ ${j.error}`);
    for (const e of j.errors || []) out.push(`✗ ${e}`);
    for (const w of j.warnings || []) out.push(`! ${w}`);
    const sum = j.summary || {};
    const singers = j.singers || sum.singers || [];
    const who = Array.isArray(singers) ? singers.join(", ") : Object.entries(singers).map(([k, v]) => `${k} (giọng hát ${v})`).join(", ");
    if (j.ok) out.unshift(`✓ ${sum.seconds ? `${sum.seconds} s, ` : j.durationSec ? `${j.durationSec} s, ` : ""}${sum.phrases ? `${sum.phrases} câu, ` : ""}người hát: ${who || "?"}`);
    // what VOICEVOX sang, measured against the notes (the notes off are in the warnings)
    if (j.pitch && j.pitch.checked) out.push(j.pitch.ok ? `✓ cao độ: ${j.pitch.checked} nốt hát đúng (lệch dưới ${j.pitch.offCents} cent)` : `! cao độ: ${j.pitch.off.length}/${j.pitch.checked} nốt lệch hơn ${j.pitch.offCents} cent`);
    for (const l of sum.lyrics || j.lyrics || []) if (l && l.jaRuby) out.push(`  ${Number(l.at ?? l.atSec ?? 0).toFixed(1).padStart(5)} s  ${plainLabel(l.jaRuby)}${l.vi ? ` — ${l.vi}` : ""}`);
    return out.join("\n");
  }
  function songDialog() {
    if (!LS.story) return;
    if (!ST.server) { setStatus("hát cần chạy studio_server.py (+ VOICEVOX) trên máy", "dirty"); return; }
    applyLessonEditor();
    if (LS.parseErr) { setStatus("JSON của cảnh đang lỗi — sửa trước", "dirty"); return; }
    const id = LS.id, session = LS.session, sceneIdx = LS.scene, sc0 = LS.story.scenes[sceneIdx];
    if (!sc0 || typeof sc0 !== "object") return;
    const sceneId = sc0.id;
    const dlg = studioDialog("lessonSongDlg", `♪ Bài hát · cảnh ${sceneIdx} · ${sceneId || "?"}`);
    const pick = h("select", { title: "Câu hát của cảnh: sửa bản nhạc của câu có sẵn, hoặc viết bài mới (một câu mới cuối cảnh)" },
      h("option", { value: "" }, "+ câu hát mới (cuối cảnh)"),
      ...songLinesOf(sc0).map((ln) => h("option", { value: ln.id }, `${ln.id} · ${plainLabel(ln.jaRuby).slice(0, 24)}${ln.songScore ? "" : " (chưa có bản nhạc)"}`)));
    const score = h("textarea", { rows: 16, spellcheck: false });
    const note = h("p", { class: "hint" });
    const out = h("div", { class: "out" }, "Bấm Kiểm tra: số phách, lời so với furigana, quãng, hợp âm — chưa cần VOICEVOX.");
    const audio = h("audio", { controls: true, hidden: true });
    const sway = h("input", { type: "checkbox", checked: true });
    const busy = (b) => { for (const x of dlg.querySelectorAll("button[data-song]")) x.disabled = b; };
    const load = () => {
      const ln = pick.value ? songLinesOf(LS.story.scenes[sceneIdx]).find((l) => l.id === pick.value) : null;
      score.value = JSON.stringify(ln && ln.songScore ? ln.songScore : songTemplate(LS.story, LS.story.scenes[sceneIdx]), null, 1);
      note.textContent = ln && !ln.songScore ? `câu ${ln.id} được hát từ một script (không lưu bản nhạc trong bài) — đây là bản mẫu: hát lại sẽ thay cả bài hát của câu này` :
        "Một câu (phrase) = một dòng phụ đề: notes là âm tiết:nốt:số phách (_ = nghỉ), chords theo ô nhịp chia bởi |, who = người hát (id trong cảnh) hoặc \"all\". Cách viết: skill jp-pixel-story, mục Songs.";
    };
    pick.onchange = load; load();
    const read = () => { try { return JSON.parse(score.value); } catch (e) { out.className = "out bad"; out.textContent = `bản nhạc không phải JSON: ${e.message}`; return null; } };
    const stillHere = () => LS.session === session && LS.story && LS.story.scenes[sceneIdx] && LS.story.scenes[sceneIdx].id === sceneId;
    // the singers speak as lesson voices (tanu, piyo, daifuku): added to story.voices before the server looks
    const withVoices = () => {
      const sc = LS.story.scenes[sceneIdx], need = Object.keys((sc && sc.people) || {}).filter((pid) => ML.VOICES[pid] && !(LS.story.voices || {})[pid]);
      if (need.length) lessonEdit((story) => { for (const pid of need) ML.ensureVoice(story, pid); }, { form: false });
      return LS.story;
    };
    const call = async (url, extra, label) => {
      const s = read(); if (!s) return null;
      busy(true); out.className = "out"; out.textContent = label;
      try {
        applyLessonEditor();
        const r = await postJSON(url, { id, story: withVoices(), score: s, scene: sceneIdx, ...extra });
        const j = await r.json().catch(() => ({}));
        out.className = `out ${r.ok && j.ok ? "ok" : "bad"}`;
        out.textContent = r.ok ? songReport(j) : `✗ ${j.error || `HTTP ${r.status}`}`;
        return r.ok ? { score: s, ...j } : null;
      } catch (e) { out.className = "out bad"; out.textContent = `✗ ${e.message || e}`; return null; }
      finally { busy(false); }
    };
    const check = () => call("api/song/check", {}, "đang kiểm tra…");
    const listen = async () => {
      const j = await call("api/song/preview", {}, "VOICEVOX đang hát thử (lần đầu ~10-40 s)…");
      if (j && j.ok && j.url) { audio.hidden = false; audio.src = `${j.url}&t=${Date.now()}`; audio.play().catch(() => {}); }
    };
    const sing = async () => {
      if (!stillHere()) { out.className = "out bad"; out.textContent = "bài hoặc cảnh đã đổi — mở lại ♪ Bài hát"; return; }
      const existing = pick.value || "", lineId = existing || ML.nextLineId(LS.story);
      const j = await call("api/song/sing", { line: lineId }, `VOICEVOX đang hát câu ${lineId}…`);
      if (!j || !j.ok) return;
      if (!stillHere()) { out.className = "out bad"; out.textContent = `hát xong sau khi bài / cảnh đã đổi — clip ${j.fields.audioUrl} chưa được gắn vào câu nào`; return; }
      const fields = j.fields;
      let lineIdx = -1;
      lessonEdit((story) => {
        const sc = story.scenes[sceneIdx];
        let ln = existing ? (sc.lines || []).find((l) => l && l.id === existing) : null;
        if (!ln) {
          ln = ML.addLine(story, sc, j.voice, fields.jaRuby, fields.vi);
          if (ln.id !== lineId && !ML.linesById(story)[lineId]) ln.id = lineId;
        }
        // the clip is the song: what a spoken clip kept (its reading, an old song's mouths) goes
        for (const k of ["ttsText", "ttsFor", "ttsHash", "chorus", "singers", "mouth", "moras", "lyrics", "songScore", "songFingerprint", "speakerId"]) delete ln[k];
        Object.assign(ln, fields);
        lineIdx = sc.lines.indexOf(ln);
        // the sway in the song's time (sing_sway 4/4, sing_sway_waltz 3/4, re-timed to its BPM: a motion the lesson carries)
        const dance = (j.dance && j.dance.name) || "sing_sway";
        if (j.dance && j.dance.motion) story.mascotMotions = { ...(story.mascotMotions && typeof story.mascotMotions === "object" ? story.mascotMotions : {}), [dance]: j.dance.motion };
        if (sway.checked) {
          ML.clearSongSway(sc, lineIdx); // sung again: who no longer sings stops swaying
          for (const who of Object.keys(j.singers || {})) if (sc.people && sc.people[who]) ML.addLineAction(sc, lineIdx, who, dance);
        }
        ML.pruneSongDances(story, dance);
        LS.audioBase[fields.audioUrl] = ML.voiceSig(ln, story.voices);
      });
      window.__lastLessonSong = { line: existing || lineId, lineIdx, voice: j.voice, singers: j.singers, durationSec: j.durationSec, audioUrl: fields.audioUrl, dance: j.dance && j.dance.name };
      if (!existing) { pick.append(h("option", { value: lineId }, `${lineId} · ${plainLabel(fields.jaRuby).slice(0, 24)}`)); pick.value = lineId; }
      out.textContent += `\n\n✓ đã gắn vào câu ${existing || lineId} (${j.durationSec} s)${sway.checked ? ` · người hát nhún theo nhạc (${(j.dance && j.dance.name) || "sing_sway"})` : ""} — ▶ Xem thử cảnh, rồi Lưu bài`;
      setStatus(`♪ đã hát câu ${existing || lineId} (${j.durationSec} s) — nhớ Lưu bài`, "dirty");
    };
    dlg.append(
      h("div", { class: "row" }, h("label", {}, "Câu ", pick), h("span", { class: "grow" }),
        h("label", { title: "mỗi người hát nhún đúng nhịp bài hát (BPM, 4/4 hay 3/4) khi câu bắt đầu (thêm vào mục ai làm gì của câu; hát lại thì người không còn hát thôi nhún)" }, sway, " nhún theo nhạc")),
      note, score,
      h("div", { class: "row" },
        h("button", { "data-song": "check", onclick: check }, "Kiểm tra"),
        h("button", { "data-song": "listen", onclick: listen, title: "VOICEVOX hát thử vào một file nháp — bài học không đổi" }, "▶ Hát thử"),
        h("button", { class: "primary", "data-song": "sing", onclick: sing, title: "hát thành clip của câu (câu mới cuối cảnh, hoặc câu đang chọn), rồi Lưu bài" }, "♪ Hát vào bài"),
        h("span", { class: "grow" }),
        h("button", { class: "mini", onclick: () => dlg.close() }, "Đóng")),
      audio, out);
    dlg.showModal();
  }

  // ---- + Bài mới
  async function createLesson(e) {
    e.preventDefault();
    const id = $("#lessonNewId").value.trim(), note = $("#lessonNewNote");
    if (!ML.LESSON_ID.test(id)) { note.textContent = "id: 2–41 ký tự a-z, 0-9, dấu -; bắt đầu bằng chữ hoặc số"; return; }
    if ((LS.list || []).some((x) => x.id === id) || (ST.server ? false : localLessons().some((x) => x.id === id))) { note.textContent = `đã có bài "${id}" — chọn id khác`; return; }
    let story;
    try { story = ML.newStory({ id, titleJa: $("#lessonNewJa").value, titleVi: $("#lessonNewVi").value, level: $("#lessonNewLevel").value }); } catch (err) { note.textContent = err.message; return; }
    if (ST.server) {
      try {
        const r = await fetch("api/story/new", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ story, entry: ML.catalogEntry(story) }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { note.textContent = j.error || `lỗi ${r.status}`; return; }
      } catch (err) { note.textContent = `không tạo được: ${err.message || err}`; return; }
    } else {
      // on the website the lesson lives in this browser (Lưu keeps it here; Tải story.json / 🔗 Chia sẻ take it away)
      const list = [...localLessons().filter((x) => x.id !== id), { id, titleJa: story.titleJa, titleVi: story.titleVi, at: Date.now() }];
      if (!store.set(LOCAL_LESSON(id), JSON.stringify(story)) || !store.set(LOCAL_LESSONS, JSON.stringify(list))) { note.textContent = "trình duyệt không cho lưu (bộ nhớ đầy hoặc bị chặn)"; return; }
    }
    $("#lessonNewForm").reset(); $("#lessonNewForm").hidden = true; note.textContent = "";
    await loadLessons(true);
    // not opened (the lesson on screen could not keep its draft and the author stayed, or it did not load): why is on
    // the status bar already — say the new lesson is there all the same
    if (!(await openLesson(id))) { setStatus(`đã tạo bài ${id} (chưa mở) · ${$("#status").textContent}`, "dirty"); return; }
    LS.view = "stage"; LS.scene = Math.min(1, LS.story.scenes.length - 1); renderLesson(true);
    setStatus(`đã tạo bài ${id}${ST.server ? ` (web/public/stories/${id}/ + stories/index.json)` : " (trong trình duyệt này)"} — sửa thoại, xem thử, rồi Lưu bài`);
  }

  function initLessonUI() {
    let saved = "";
    try { saved = localStorage.getItem(APP_KEY) || ""; } catch (e) { saved = ""; }
    $("#lessonApp").value = saved || defaultAppUrl();
    $("#lessonApp").onchange = () => {
      try { localStorage.setItem(APP_KEY, $("#lessonApp").value.trim()); } catch (e) { /* private mode */ }
      if (!ST.server) loadLessons(true);
    };
    previewMessage(`Chọn bài và cảnh, bấm <b style="color:#f2a24a">▶ Xem thử cảnh này</b>: app chính phát cảnh đó với bản đang sửa (chưa cần lưu).<br>
      ${ST.app ? "Ở máy: studio_server.py phát app (bản build web/dist) ở <code>/app/</code>. Đang sửa engine? Chạy <code>cd web &amp;&amp; npm run dev</code> và để ô App là http://127.0.0.1:5173/"
    : ST.server ? "Ở máy: chạy <code>cd web &amp;&amp; npm run build</code> rồi tải lại (studio_server.py phát app ở <code>/app/</code>), hoặc <code>cd web &amp;&amp; npm run dev</code> và để ô App là http://127.0.0.1:5173/"
      : "Ở máy: chạy <code>cd web &amp;&amp; npm run dev</code> rồi để ô App là http://127.0.0.1:5173/"}`);
    $("#lessonJson").addEventListener("input", onLessonInput);
    $("#lessonNew").onclick = () => { const f = $("#lessonNewForm"); f.hidden = !f.hidden; if (!f.hidden) $("#lessonNewId").focus(); };
    $("#lessonNewForm").addEventListener("submit", createLesson);
    $("#lessonNewCancel").onclick = () => { $("#lessonNewForm").reset(); $("#lessonNewForm").hidden = true; $("#lessonNewNote").textContent = ""; };
    $("#lessonSceneAdd").onclick = () => { if (LS.story) addLessonScene(); };
    $("#lessonBlocks").onclick = () => blockLibrary();
    $("#lessonViewStage").onclick = () => { LS.view = "stage"; updateLessonView(); };
    $("#lessonVoiceAll").onclick = () => { if (LS.story) voiceLines(linesNeedingVoice()); };
    $("#lessonShare").onclick = shareLesson;
    $("#lessonPackage").onclick = packageLesson;
    $("#lessonVideo").onclick = videoLesson;
    $("#lessonTimeline").onclick = timelineLesson;
    $("#lessonSong").onclick = songDialog;
    $("#lessonReadingBuild").onclick = buildLessonReading;
    // a name is taken when it is whole (change, not input: half-typed furigana is not an error); a refused one stays
    // in its field with the reason under it
    for (const [sel, key] of [["#lessonInfoJa", "titleJa"], ["#lessonInfoVi", "titleVi"], ["#lessonInfoLevel", "level"]]) {
      $(sel).addEventListener("change", (e) => {
        const note = $("#lessonInfoNote");
        note.textContent = ""; note.className = "hint";
        try { ML.setStoryInfo(JSON.parse(JSON.stringify(LS.story)), { [key]: e.target.value }); } catch (err) { note.textContent = err.message; note.className = "hint bad-text"; return; }
        lessonEdit((story) => { ML.setStoryInfo(story, { [key]: e.target.value }); });
      });
    }
    for (const [sel, key] of CREDIT_FIELDS) {
      $(sel).addEventListener("input", (e) => lessonEdit((story) => {
        const v = e.target.value.trim();
        if (v) story[key] = v; else delete story[key];
      }, { form: false }));
    }
    $("#lessonDirection").addEventListener("change", (e) => lessonEdit((story) => {
      const v = e.target.value;
      const d = story.direction;
      if (!v) delete story.direction;
      else if (d && typeof d === "object") d.preset = v; // the lesson's own changes to the preset stay
      else story.direction = v;
    }, { form: false }));
    $("#lessonTransition").addEventListener("change", (e) => lessonEdit((story) => {
      const sc = story.scenes[LS.scene];
      if (!sc) return;
      const v = e.target.value;
      if (!v) delete sc.transition;
      else if (sc.transition && typeof sc.transition === "object") sc.transition.type = v;
      else sc.transition = v;
    }, { form: false }));
    $("#lessonCheck").onclick = checkLesson;
    $("#lessonSave").onclick = saveLesson;
    $("#lessonPlay").onclick = () => previewLesson(0);
    $("#lessonDownload").onclick = () => {
      applyLessonEditor();
      if (!LS.story || LS.parseErr) return;
      const gone = dropStaleClipsForSave();
      download("story.json", JSON.stringify(LS.story, null, LS.indent) + "\n");
      if (gone.length) { saveLessonDraft(); setStatus(`đã tải story.json · gỡ giọng cũ của ${gone.length} câu đã đổi chữ (${gone.slice(0, 3).join(", ")})`, "dirty"); }
    };
    $("#lessonRevert").onclick = () => {
      if (!LS.story || !lessonDirty() || !confirm(`Bỏ mọi sửa đổi chưa lưu của ${LS.id}?`)) return;
      clearTimeout(lessonTimer); lessonTimer = 0;
      LS.story = JSON.parse(LS.saved); LS.parseErr = null; LS.full = null; LS.quick = lessonQuick();
      LS.base = MM.Lesson.hashText(LS.saved); LS.version = LS.savedVersion; // story.json as it is: edits are made on it now
      if (LS.scene >= LS.story.scenes.length) LS.scene = 0;
      dropOwnDraft(LS.id);
      renderLesson(true);
    };
    // the draft is written now (not after the typing pause) when the page goes away
    // (true: nothing unsaved is lost; on the website a draft is what keeps an edit, so one not written is asked about)
    const flushLessonDraft = () => { if (!LS.story) return true; if (lessonTimer) applyLessonEditor(); return writeLessonDraft(); };
    window.addEventListener("pagehide", flushLessonDraft);
    window.addEventListener("beforeunload", (e) => { const kept = flushLessonDraft(); if (lessonDirty() && (ST.server || !kept)) { e.preventDefault(); e.returnValue = ""; } });
    window.__lesson = LS;
    window.__studioTab = TAB; // which drafts are this page's own (tests)
    window.__studioDraftKey = (id) => LESSON_DRAFT(id);
  }

  // ---------------------------------------------------------------------------------- loop
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    ST._dt = dt;
    try {
      if (ST.tab === "motion") {
        const prevT = ST.t, dur = curDur(), m = curMotion();
        if (ST.playing) {
          ST.t += dt * ST.speed;
          const loops = !m || m.loop || (ST.sel && ST.sel.kind === "act");
          if (loops && ST.t > dur) ST.t = ST.t % dur;
          else if (!loops && ST.t > dur + 0.6) ST.t = 0;
        }
        const shown = ST.t;
        ST.t = Math.min(ST.t, dur);
        renderMotion(ST.t >= prevT ? prevT : null);
        ST.t = shown;
        if (curKeys()) drawTimeline();
        renderAiCards();
      } else if (ST.tab === "char") { ST.charT += dt; renderChar(); renderCharCards(); }
      else if (ST.tab === "scene") { if (ST.scenePlaying) ST.sceneT += dt; renderScene(); }
      else if (ST.tab === "lesson" && LS.view === "stage") { ST.sceneT += dt; renderLessonStage(); }
      ST._loopErr = null;
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (ST._loopErr !== msg) {
        ST._loopErr = msg;
        console.error("studio render error:", err);
        setStatus(`lỗi vẽ: ${msg}`, "dirty");
      }
    }
    requestAnimationFrame(loop);
  }
  window.__studioApi = { openLesson, checkLesson, saveLesson, previewLesson, voiceLines, shareLesson, insertStagedScene, lessonEdit, select, setTab, save, undo, redo, motionPrompt, characterPrompt, parseAnswer, parseCharacterAnswer, exportSheet, quantizeImageData, convertAct, curKeys, edit, compile };
  boot();
})();
