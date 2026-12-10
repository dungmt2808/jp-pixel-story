#!/usr/bin/env node
/**
 * Character cards on the command line: hand a guest character to another AI (or a person) and take the edited one
 * back — the same check as タヌ Studio's character tab (motioncard.js MM.CharacterCard, MM.checkCharacter of the mascot core mm_core.js).
 *
 *   node labs/mascot-motion/character_card.mjs export <key> [--out dir] [--request "…"]
 *        -> <dir>/<key>.character.json  the card (spec + guide: every field, the colours, the rules)
 *           <dir>/<key>.sheet.png       the character drawn idle / walking / waving / happy / sitting and in each costume
 *           <dir>/<key>.prompt.md       the card with the instructions, ready to paste into any chatbot
 *   node labs/mascot-motion/character_card.mjs check  <card-or-json> [--as key] [--sheet out.png]
 *   node labs/mascot-motion/character_card.mjs import <card-or-json> [--as key] [--force]
 *        -> writes it into characters.json "guests". Errors always refuse (a guest with errors is skipped by
 *           loadCharacters and never drawn; a main-cast key is refused); warnings (flat shading) refuse unless --force
 *   node labs/mascot-motion/character_card.mjs list
 *
 * Answers one JSON object on stdout; exit code 1 when a check fails. CHARACTERS_JSON: another characters.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PixelCanvas, encodePng, loadCore } from "./motion_card.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHARS = process.env.CHARACTERS_JSON ? path.resolve(process.env.CHARACTERS_JSON) : path.join(HERE, "characters.json");
export const CELLS = ["idle", "walk", "wave", "happy", "sit", "ojiisan", "obaasan", "musume"];

/** the character in each cell (an action, or a costume standing idle), 2× on a light ground: what a vision model sees */
export function characterSheet(MM, key, cells = CELLS) {
  const CW = 96, CH = 110, W = CW * cells.length, H = CH, feet = CH - 12;
  const sheet = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { sheet[i * 4] = 240; sheet[i * 4 + 1] = 236; sheet[i * 4 + 2] = 224; sheet[i * 4 + 3] = 255; }
  cells.forEach((cell, c) => {
    const cv = new PixelCanvas(CW, CH, true);
    const m = MM.makeMascot(key, CW / 2, feet, { s: 2, facing: 1, seed: 0.3 });
    if (MM.COSTUMES[cell]) { m.costume = cell; m.action = "idle"; } else m.action = MM.ACT[cell] ? cell : "idle";
    m.actionStart = 0; m.dist = 0.4 * 30;
    MM.updatePose(m, 0.4);
    MM.drawMascot(cv.getContext(), m);
    for (let x = 0; x < CW; x++) { const p = ((feet + 1) * CW + x) * 4; if (!cv.buf[p + 3]) { cv.buf[p] = 190; cv.buf[p + 1] = 180; cv.buf[p + 2] = 160; cv.buf[p + 3] = 255; } }
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const p = (y * CW + x) * 4;
      if (!cv.buf[p + 3]) continue;
      const q = (y * W + c * CW + x) * 4;
      sheet[q] = cv.buf[p]; sheet[q + 1] = cv.buf[p + 1]; sheet[q + 2] = cv.buf[p + 2]; sheet[q + 3] = 255;
    }
    for (let y = 0; y < CH; y++) { const q = (y * W + c * CW) * 4; sheet[q] = 150; sheet[q + 1] = 140; sheet[q + 2] = 120; }
  });
  return encodePng(W, H, sheet);
}

/** draw a spec that is not in characters.json yet (a card being checked) under a scratch key */
function withGuest(MM, spec, fn) {
  const tmp = "__card_guest";
  MM.DEFS[tmp] = spec.kind === "bird" ? MM.makeBird(spec) : MM.makeBiped(spec);
  try { return fn(tmp); } finally { delete MM.DEFS[tmp]; if (MM.clearRasterCache) MM.clearRasterCache(); }
}

function writeJsonAtomic(file, obj) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1) + "\n"); // the studio's format (studio_server.write_json)
  fs.renameSync(tmp, file);
}

export function main(argv) {
  const [cmd, target] = argv;
  const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
  const { MM } = loadCore();
  const data = fs.existsSync(CHARS) ? JSON.parse(fs.readFileSync(CHARS, "utf8")) : { palette: {}, guests: {} };
  const guests = data.guests || {};
  if (cmd === "list") {
    const all = Object.entries(MM.DEFS).filter(([k]) => !k.startsWith("__")).map(([k, d]) => ({ key: k, name: d.name || k, kind: (d.spec && d.spec.kind) || "cast", guest: k in guests, card: !!d.spec }));
    return { code: 0, out: { characters: all } };
  }
  if (cmd === "export") {
    const def = MM.DEFS[target];
    if (!def || target.startsWith("__")) return { code: 1, out: { error: `no character "${target}" (list)` } };
    if (!def.spec) return { code: 1, out: { error: `${target} is drawn by its own code (タヌ / ピヨ / ダイフク): its colours are palette groups (characters.json "palette"), not a card. Export neko or tsuru as a base for a new guest.` } };
    const out = path.resolve(opt("out", "."));
    fs.mkdirSync(out, { recursive: true });
    const card = MM.CharacterCard.make(target, def.spec, { preview: { frames: `${target}.sheet.png`, cells: CELLS } });
    const files = [`${target}.character.json`, `${target}.sheet.png`, `${target}.prompt.md`].map((f) => path.join(out, f));
    fs.writeFileSync(files[0], JSON.stringify(card, null, 1) + "\n");
    fs.writeFileSync(files[1], characterSheet(MM, target));
    fs.writeFileSync(files[2], MM.CharacterCard.prompt(opt("request", ""), card) + "\n");
    return { code: 0, out: { key: target, guest: target in guests, files } };
  }
  if (cmd === "check" || cmd === "import") {
    if (!target || !fs.existsSync(target)) return { code: 1, out: { error: "give a card or character JSON file" } };
    let parsed;
    try { parsed = MM.CharacterCard.parse(fs.readFileSync(target, "utf8")); } catch (e) { return { code: 1, out: { ok: false, error: String(e.message || e) } }; }
    const key = opt("as", parsed.key);
    const v = MM.CharacterCard.validate(key, parsed.spec);
    const res = { ok: v.ok, key, kind: parsed.spec.kind, name: parsed.spec.name, errors: v.errors, warnings: v.warnings, before: guests[key] || null };
    const sheetOut = opt("sheet", "");
    if (v.ok && sheetOut) { fs.writeFileSync(path.resolve(sheetOut), withGuest(MM, parsed.spec, (k) => characterSheet(MM, k))); res.sheet = path.resolve(sheetOut); }
    if (cmd === "check") return { code: v.ok ? 0 : 1, out: res };
    if (!v.ok) return { code: 1, out: { ...res, written: false, note: "not imported: fix the errors (a guest with errors is never drawn)" } };
    if (v.warnings.length && !argv.includes("--force")) return { code: 1, out: { ...res, written: false, note: "not imported: warnings (--force to import anyway)" } };
    writeJsonAtomic(CHARS, { ...data, guests: { ...guests, [key]: parsed.spec } });
    return { code: 0, out: { ...res, written: true, action: guests[key] ? "updated" : "added", path: CHARS } };
  }
  return { code: 1, out: { error: "usage: character_card.mjs list | export <key> [--out dir] [--request …] | check <file> [--as key] [--sheet png] | import <file> [--as key] [--force]" } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, out } = main(process.argv.slice(2));
  process.stdout.write(JSON.stringify(out, null, 1) + "\n", () => process.exit(code));
}
