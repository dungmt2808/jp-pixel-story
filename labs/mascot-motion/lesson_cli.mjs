#!/usr/bin/env node
/**
 * タヌ Studio's lesson tab on the command line: the same lesson.js the Studio's buttons call (Lesson), run on a
 * story.json given on stdin. The MCP tools (mcp-server/lesson_tools.py: lesson_create, lesson_edit, lesson_check)
 * call this, so a command and a click make the same lesson.
 *
 *   echo '{"cmd": "info"}' | node labs/mascot-motion/lesson_cli.mjs
 *        -> what a lesson can use: voices, sets (+ their ground y), characters, costumes, actions, staged scenes, ops
 *   echo '{"cmd": "new", "id": "aisatsu", "titleJa": "あいさつ", "titleVi": "Chào hỏi"}' | node …/lesson_cli.mjs
 *        -> {story, entry}: a new lesson from the Studio's template (+ Bài mới) and its stories/index.json entry
 *   echo '{"cmd": "edit", "story": {…}, "ops": [{"op": "add_line", …}, …]}' | node …/lesson_cli.mjs
 *        -> {story, results, dropped, changes, quick, needsVoice}: every op applied in order (none if one fails), the
 *           clips of lines whose words or voice changed taken off (as a Studio save does), what changed, the quick
 *           check, the lines that have no voice of their words yet
 *   echo '{"cmd": "check", "story": {…}}' | node …/lesson_cli.mjs   -> {quick, needsVoice}
 *
 * The answer is one JSON object on stdout; {error} (exit code 2) when the request cannot be done.
 * MOTIONS_JSON / CHARACTERS_JSON / SCENES_JSON: other copies of the Studio's data (tests, a scratch copy).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as MM from "./mm.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dataFile = (env, name) => (process.env[env] ? path.resolve(process.env[env]) : path.join(HERE, name));
const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback);

// ------------------------------------------------------------------ the Studio's code (no drawing)
/**
 * The Studio's API (mm.js: the mascot core, the sets — SET_FEET reads the ground of the village and the snowfield —
 * and lesson.js) with the Studio's data loaded. One module instance per process: each call loads the data files again
 * into its registries (the motions cleared first, the guests and palette replaced), so a call sees exactly the files'
 * motions and characters, as a fresh Studio page would.
 */
export function loadStudio() {
  const characters = readJson(dataFile("CHARACTERS_JSON", "characters.json"), { palette: {}, guests: {} });
  const motions = readJson(dataFile("MOTIONS_JSON", "motions.json"), {});
  MM.clearMotions("");
  MM.loadCharacters(characters);
  MM.loadMotions(JSON.parse(JSON.stringify(motions)));
  const staged = readJson(dataFile("SCENES_JSON", "scenes.json"), { scenes: {} }).scenes || {};
  const blocks = readJson(dataFile("BLOCKS_JSON", "blocks.json"), { blocks: {} }).blocks || {};
  return { MM, motions, characters, staged, blocks };
}

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** the direction kit's names (web/src/engine/direction/directions.json, the player's own data) */
const DIRECTIONS = readJson(path.resolve(HERE, "../../web/src/engine/direction/directions.json"), null);
const clone = (v) => JSON.parse(JSON.stringify(v));
class OpError extends Error {}
const fail = (msg) => { throw new OpError(msg); };

// ------------------------------------------------------------------ what the ops are (also the `info` answer)
export const OPS = {
  build_reading: "{skip?: [line ids], titles?: {<scene id>: '{漢字|かんじ}…' | {title, titleVi}}, vocab?: [{id, word, reading, meaningVi, level?, partOfSpeech?, hanViet?, note?, forms?}], grammar?: [{id, pattern, meaningVi, explanation?, exampleRuby?, exampleVi?, level?}], quiz?: [{id, questionJa, questionVi?, options: [{ja}], correctIndex, explanationVi?}]} — the reader (Bài đọc) from the lesson's spoken lines with their clips: a sentence per line (songs and skip left out), a chapter per scene; each sentence lights the vocab it says. Voice the lines first; vocab / grammar / quiz not given are kept",
  set_story: "{fields: {titleJa, titleVi, level, author, license, series, characterCard, reading}} — the lesson's own fields (null deletes); author + license are the Studio's Ghi công",
  add_scene: "{after?, like?, id?} — a new dialogue scene after `after` (default: the last) with the set and people of `like` (default: `after`), no lines yet (+ Cảnh)",
  insert_staged_scene: "{name | staged: {set, params, actors}, after?, id?} — a scene staged in the Scene tab (scenes.json) with its set and mascots where they stand",
  put_scene: "{scene?, after?, json} — a whole scene as JSON: replaces `scene`, or is inserted after `after` (default: at the end)",
  set_scene: "{scene, fields: {id, holdSec, titleCard, actionLabel, stamp, light, overlays, …}} — scene fields (null deletes); lines / people / cues / interaction have their own ops",
  remove_scene: "{scene}",
  move_scene: "{scene, to} — to index `to`",
  set_backdrop: "{scene, set, params?} — a Studio set (see sets: each knob's range and meaning); people on the old ground stand on the new one. lesson_get gives each set scene's own args (set_backdrop); the stored names (set:moon_close, tray, clear: true) are taken too",
  add_person: "{scene, who, id?, x?, y?, face?: left|right, pose?, scale?, costume?} — a character (cast or guest) on the 320×200 stage; y is the feet (default: the set's ground). One already there (add_scene copies the people) is moved with set_person; a second one needs its own id",
  set_person: "{scene, person, x?, y?, face?, pose?, scale?, costume?} — move / turn / re-pose (alias move_person)",
  remove_person: "{scene, person} — with their moves in the cues",
  add_voice: "{voice, speakerId, name?, label?, speedScale?, pitchScale?, intonationScale?, pauseLengthScale?} — a lesson voice (story.voices): a guest character's (voice = its person id) or another narrator, any VOICEVOX talk style (voicevox_list_speakers; credited VOICEVOX:<character>); name: the caption's speaker. On a cast voice (tanu, neko …) it changes how that voice speaks in this lesson",
  add_line: "{scene, ja, vi?, voice?, at?} — a spoken line ({漢字|かんじ} furigana in ja); voice: narr, a character of the scene (tanu, piyo, daifuku, neko, tsuru) or an add_voice voice (default: the first mascot); at: its index",
  set_line: "{line, ja?, vi?, voice?, reading?} — a line's words (jaPlain follows), translation, voice, reading for VOICEVOX ('' = read the words) (aliases set_text, set_reading, set_voice)",
  add_ruby: "{line, word, reading, nth?} — furigana for the nth (0) `word` of the line not already in {…|…}",
  remove_line: "{line} — with its cues; tips and labels anchored after it move up",
  move_line: "{line, by} — up (-1) or down (1), what is anchored on it moves along",
  add_cue: "{line, who, action?, walkTo?, speed?, then?, delay?} — `who` (a person of the line's scene) plays `action` when the line starts (+ delay s); walkTo: walks to that x (-60…380: off the stage to come in or leave) at `speed` px/s (default 24), then `then` (a pose / action, or exit). In place of line, {scene, done: true | spot: '<tap spot id>' | step: n}: when the player finishes the game (before its doneLine), finds that spot, makes the n-th step",
  remove_cue: "{line, who} — the plain moves of `who` on that line (actions and walks)",
  add_drag_game: "{scene, hint?, items: [{label, labelVi?, from: [x, y], to: [x, y], id?}], doneLine?: {ja, vi?, voice?}, replace?} — word cards dragged to their places (> 18 px apart; a placed card keeps its word)",
  add_tap_game: "{scene, hint?, spots: [{label, labelVi?, x, y, r?, id?, line?: {ja, vi?, voice?}}], mode?: one, doneLine?, replace?} — tap the right places",
  set_game: "{scene, hint?, mode?: one | null, doneLine?: {ja, vi?, voice?} | null} — the game's hint, pick-one mode, closing line (its words: set_line)",
  set_game_item: "{scene, item, from?, to?, x?, y?, r?, label?, labelVi?, remove?: true} — move / relabel / remove one drag card (from, to) or tap spot (x, y, r) by its id; a spot's line: set_line",
  add_game_item: "{scene, label, labelVi?, from + to (drag) | x, y, r?, line? (tap), id?} — one more card / spot",
  remove_game: "{scene} — the scene's interaction",
  set_direction: "{direction: preset | {preset, autoShots?, visual?, motion?, camera?, edit?} | null} — the lesson's direction kit (info.direction): a shot for every line, a transition for every scene change, motion timing, listener dimming (null: the classic player)",
  set_shot: "{line, shot: 'cu' | 'cu push_in' | {size, move, on?, to?, dur?} | null} — the camera on one line (wins over the planned shot; on: left, right, both or a person of the scene)",
  set_transition: "{scene, transition: 'wipe' | {type, dur?, dir?, color?} | null} — the way INTO a scene (wins over the edit grammar)",
  insert_block: "{block, after?, cast?: {a: 'neko', b: …}} — a ready-made scene (blocks.json, info.blocks: greeting, introductions, shopping, counting game, directions, goodbye) after `after` (default: the last), its roles played by `cast` (default the block's): its set, people, lines, cues and game made by these same ops",
};
const ALIASES = { move_person: "set_person", set_text: "set_line", set_reading: "set_line", set_voice: "set_line" };
const STORY_FIELDS = new Set(["titleJa", "titleVi", "level", "author", "license", "series", "characterCard", "reading"]);
const OWN_OPS = new Set(["lines", "people", "cues", "interaction"]);

// ------------------------------------------------------------------ the ops
function makeOps(MM, motions, staged, blocks = {}) {
  const ML = MM.Lesson;
  const mascots = (story) => new Set([...Object.keys(MM.DEFS).filter((k) => !k.startsWith("__")), ...Object.keys((isObj(story.mascotCast) && story.mascotCast.guests) || {})]);
  const actions = (story) => new Set([...Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), ...ML.packActions(motions), ...ML.packActions(story.mascotMotions), ...ML.PERSON_POSES]);
  const near = (set, a) => [...set].filter((n) => n.split(".")[0].slice(0, 3) === String(a).slice(0, 3)).sort().slice(0, 6);

  const sceneIndex = (story, ref, what = "scene") => {
    if (ref === undefined || ref === null) fail(`${what}: missing (a scene id or index)`);
    const i = typeof ref === "number" ? ref : story.scenes.findIndex((sc) => isObj(sc) && sc.id === ref);
    if (!Number.isInteger(i) || i < 0 || i >= story.scenes.length) fail(`${what} '${ref}': no such scene (${story.scenes.map((sc, k) => `${k}:${(sc && sc.id) || "?"}`).join(", ")})`);
    if (!isObj(story.scenes[i])) fail(`${what} '${ref}': not an object`);
    return i;
  };
  const sceneOf = (story, ref) => story.scenes[sceneIndex(story, ref)];
  /** a line by id: its scene, and its index in scene.lines (-1: a done / step / tap line) */
  const findLine = (story, id) => {
    if (typeof id !== "string" || !id) fail("line: missing (a line id such as l03)");
    for (const sc of story.scenes) {
      if (!isObj(sc)) continue;
      for (const { line } of ML.spokenLines(sc)) if (isObj(line) && line.id === id) return { sc, line, index: Array.isArray(sc.lines) ? sc.lines.indexOf(line) : -1 };
    }
    fail(`line '${id}': no such line`);
  };
  const person = (sc, pid) => {
    const p = isObj(sc.people) ? sc.people[pid] : null;
    if (!isObj(p)) fail(`person '${pid}' is not in scene ${sc.id} (${Object.keys(sc.people || {}).join(", ") || "nobody"})`);
    return p;
  };
  const checkVoice = (story, sc, voice) => {
    if (!voice) return ML.speakersOf(story, sc)[1] || "narr";
    if (!ML.VOICES[voice] && !(isObj(story.voices) && story.voices[voice])) fail(`voice '${voice}': not a Studio voice (${Object.keys(ML.VOICES).join(", ")}) nor in story.voices`);
    return voice;
  };
  const checkJa = (ja, what) => {
    if (typeof ja !== "string" || !ja.trim()) fail(`${what}: the Japanese words are missing`);
    const bad = ML.rubyProblems(ja);
    if (bad.length) fail(`${what}: ${bad.join("; ")} — write {漢字|かんじ}`);
    return ja.trim();
  };
  const newLine = (story, sc, spec, what) => {
    if (!isObj(spec)) fail(`${what}: {ja, vi?, voice?}`);
    const voice = checkVoice(story, sc, spec.voice);
    ML.ensureVoice(story, voice);
    const line = ML.makeLine(ML.nextLineId(story), voice, checkJa(spec.ja, what), String(spec.vi || ""));
    // a guest's voice (add_voice name: ケロ) captions with its name, as add_line's lines do — not the voice id
    line.speakerLabel = ML.speakerName(story, voice);
    return line;
  };
  const insertAt = (story, sc, after) => {
    const at = after === undefined ? story.scenes.length : sceneIndex(story, after, "after") + 1;
    story.scenes.splice(at, 0, sc);
    return at;
  };
  const sceneId = (story, want, sc) => {
    if (want === undefined) return;
    const v = String(want).trim().replace(/[^\w-]+/g, "_");
    if (!v) fail("id: empty");
    if (story.scenes.some((x) => x !== sc && isObj(x) && x.id === v)) fail(`scene id '${v}' is taken`);
    sc.id = v;
  };
  const point = (v, what) => {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) fail(`${what}: [x, y] on the 320×200 stage`);
    if (v[0] < 0 || v[0] > 320 || v[1] < 0 || v[1] > 200) fail(`${what}: [${v}] is off the 320×200 stage`);
    return v.map(Math.round);
  };
  const placePerson = (story, sc, pid, a) => {
    const p = person(sc, pid);
    for (const k of ["x", "y", "scale"]) {
      if (a[k] === undefined) continue;
      if (typeof a[k] !== "number" || !Number.isFinite(a[k])) fail(`${k}: a number`);
      if (k === "x" && (a.x < -60 || a.x > 380)) fail(`x ${a.x}: -60…380 (the stage is 0…320; beyond it a person waits off stage to walk in: add_cue walkTo)`);
      if (k === "y" && (a.y < 0 || a.y > 200)) fail(`y ${a.y}: off stage (0…200, the feet)`);
      if (k === "scale" && (a.scale < 0.4 || a.scale > 4)) fail(`scale ${a.scale}: 0.4…4`);
      p[k] = k === "scale" ? Math.round(a.scale * 100) / 100 : Math.round(a[k]);
    }
    if (a.face !== undefined) {
      if (a.face !== "left" && a.face !== "right") fail("face: left or right");
      p.face = a.face;
    }
    if (a.pose !== undefined) {
      const acts = actions(story);
      if (!acts.has(a.pose)) fail(`pose '${a.pose}': no such action${near(acts, a.pose).length ? ` (near: ${near(acts, a.pose).join(", ")})` : ""}`);
      p.pose = a.pose;
    }
    if (a.costume !== undefined) {
      if (a.costume === null || a.costume === "") delete p.costume;
      else if (!MM.COSTUMES[a.costume]) fail(`costume '${a.costume}': ${Object.keys(MM.COSTUMES).join(", ")}`);
      else p.costume = a.costume;
    }
    return p;
  };
  const setFields = (obj, fields, allowed, what) => {
    if (!isObj(fields)) fail(`${what}: fields {…}`);
    for (const [k, v] of Object.entries(fields)) {
      if (!allowed(k)) fail(`${what}: '${k}' cannot be set here`);
      if (v === null) delete obj[k];
      else obj[k] = clone(v);
    }
  };
  const gameOf = (sc) => {
    if (!isObj(sc.interaction)) fail(`scene ${sc.id} has no game (add_drag_game / add_tap_game)`);
    return sc.interaction;
  };
  const itemsOf = (sc, inter) => {
    const key = inter.type === "drag" ? "items" : inter.type === "tap" ? "spots" : null;
    if (!key || !Array.isArray(inter[key])) fail(`scene ${sc.id}: its ${inter.type || "?"} game has no cards or spots (put_scene edits it)`);
    return inter[key];
  };
  /** a card's / spot's word: shown with furigana like a line ({鳥居|とりい}) */
  const checkLabel = (label, what) => {
    const bad = ML.rubyProblems(String(label));
    if (bad.length) fail(`${what}: ${bad.join("; ")} — write {漢字|かんじ}`);
    return String(label);
  };
  /** a card's from / to or a spot's x, y, r and their words, from an op's fields */
  const placeItem = (sc, inter, it, a, what) => {
    if (inter.type === "drag") {
      for (const k of ["x", "y", "r"]) if (a[k] !== undefined) fail(`${what}${k}: a drag card moves by from / to`);
      if (a.from !== undefined) it.from = point(a.from, `${what}from`);
      if (a.to !== undefined) it.to = point(a.to, `${what}to`);
    } else {
      for (const k of ["from", "to"]) if (a[k] !== undefined) fail(`${what}${k}: a tap spot moves by x, y`);
      if (a.x !== undefined || a.y !== undefined) [it.x, it.y] = point([a.x ?? it.x, a.y ?? it.y], `${what}x, y`);
      if (a.r !== undefined) {
        if (typeof a.r !== "number" || !(a.r >= 6 && a.r <= 60)) fail(`${what}r: 6…60 px`);
        it.r = Math.round(a.r);
      }
    }
    if (a.label !== undefined) it.label = checkLabel(a.label, `${what}label`);
    if (a.labelVi !== undefined) it.labelVi = String(a.labelVi);
  };
  const game = (story, sc, kind, a) => {
    if (a.hint !== undefined) sc.interaction.hint = String(a.hint);
    if (a.mode !== undefined) sc.interaction.mode = a.mode;
    if (a.doneLine !== undefined) sc.interaction.doneLine = newLine(story, sc, a.doneLine, "doneLine");
    return { scene: sc.id, type: kind, ...(kind === "drag" ? { items: sc.interaction.items.map((it) => it.id), clashes: ML.dragClashes(sc) } : { spots: sc.interaction.spots.map((s) => s.id) }) };
  };

  /** insert_block: a block's ops with its roles cast (@a → the mascot, {{a}} → its name in the words) and what an op made
   * named by `as` ($name → that scene / line id); each put_scene of the block goes after the one before, under a free id */
  const insertBlock = (ops, story, a) => {
    const block = isObj(blocks[a.block]) ? blocks[a.block] : fail(`block '${a.block}': ${Object.keys(blocks).join(", ") || "none (blocks.json)"}`);
    const roles = { ...(block.roles || {}), ...(isObj(a.cast) ? a.cast : {}) };
    const cast = mascots(story);
    for (const [r, who] of Object.entries(roles)) {
      if (!(r in (block.roles || {}))) fail(`cast.${r}: the block's roles are ${Object.keys(block.roles || {}).join(", ")}`);
      if (!cast.has(who)) fail(`cast.${r} '${who}': ${[...cast].join(", ")}`);
    }
    if (new Set(Object.values(roles)).size !== Object.keys(roles).length) fail(`cast: one character per role (${JSON.stringify(roles)})`);
    // the name said in the words: its kana (ネコ座長 → ネコ: a kanji title would need its furigana)
    const names = Object.fromEntries(Object.entries(roles).map(([r, who]) => {
      const full = (MM.DEFS[who] && MM.DEFS[who].name) || who;
      return [r, (full.match(/^[\u3040-\u30ffー]+/) || [full])[0]];
    }));
    const refs = {};
    const fill = (v) => {
      if (typeof v === "string") {
        if (/^@\w+$/.test(v) && roles[v.slice(1)]) return roles[v.slice(1)];
        if (/^\$\w+$/.test(v)) return v.slice(1) in refs ? refs[v.slice(1)] : fail(`block ${a.block}: ${v} before the op that makes it`);
        // {{a}}: the name in the Japanese (タヌ), {{a:vi}}: in the Vietnamese (Tanu)
        return v.replace(/\{\{(\w+)(:vi)?\}\}/g, (m, r, vi) => (!roles[r] ? m : vi ? roles[r][0].toUpperCase() + roles[r].slice(1) : names[r]));
      }
      if (Array.isArray(v)) return v.map(fill);
      return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
    };
    let after = a.after !== undefined ? sceneIndex(story, a.after) : story.scenes.length - 1;
    const made = [];
    (block.ops || []).forEach((raw, k) => {
      const { as, ...o } = fill(raw);
      const name = ALIASES[o.op] || o.op;
      if (name === "insert_block" || !ops[name]) fail(`block ${a.block} ops[${k}]: unknown op '${o.op}'`);
      if (name === "put_scene") {
        let id = (isObj(o.json) && o.json.id) || a.block, n = 2;
        while (story.scenes.some((x) => isObj(x) && x.id === id)) id = `${(o.json && o.json.id) || a.block}_${n++}`;
        o.json = { ...o.json, id };
        o.after = after;
        delete o.scene;
      }
      let res;
      try { res = ops[name](story, o); } catch (e) { fail(`block ${a.block} ops[${k}] ${o.op}: ${e.message}`); }
      if (name === "put_scene") { after = res.index; made.push(res.scene); }
      if (as) refs[as] = res.line ?? res.scene ?? res.person;
    });
    return { block: a.block, scenes: made, cast: roles };
  };

  const GAME_ANCHORS = ["done", "spot", "step"];
  const gameCue = (story, a) => {
    const sc = sceneOf(story, a.scene);
    const inter = isObj(sc.interaction) ? sc.interaction : fail(`scene ${sc.id} has no game: done / spot / step are moments of its game (add_drag_game / add_tap_game)`);
    const given = GAME_ANCHORS.filter((k) => a[k] !== undefined);
    if (given.length > 1) fail(`one anchor: ${given.join(" or ")}`);
    let anchor;
    if (a.done !== undefined) {
      if (a.done !== true) fail("done: true — when the player finishes the game (before its doneLine)");
      anchor = { done: true };
    } else if (a.spot !== undefined) {
      const spots = Array.isArray(inter.spots) ? inter.spots.filter(isObj).map((sp) => sp.id) : [];
      if (!spots.includes(a.spot)) fail(`spot '${a.spot}': not a tap spot of ${sc.id} (${spots.join(", ") || "none"})`);
      anchor = { spot: a.spot };
    } else {
      const n = (Array.isArray(inter.items) ? inter.items : Array.isArray(inter.spots) ? inter.spots : []).length;
      if (!Number.isInteger(a.step) || a.step < 1 || (n && a.step > n)) fail(`step: 1…${n || "n"} — the n-th card placed / spot found`);
      anchor = { step: a.step };
    }
    person(sc, a.who);
    const acts = actions(story);
    if (a.action === undefined && a.walkTo === undefined) fail("action or walkTo: what `who` does then");
    if (a.action !== undefined && !acts.has(a.action)) fail(`action '${a.action}': no such action${near(acts, a.action).length ? ` (near: ${near(acts, a.action).join(", ")})` : ""}`);
    if (a.delay !== undefined && (typeof a.delay !== "number" || !(a.delay >= 0 && a.delay <= 60))) fail("delay: 0…60 s after it");
    if (a.walkTo !== undefined && (typeof a.walkTo !== "number" || !(a.walkTo >= -60 && a.walkTo <= 380))) fail("walkTo: an x on the 320-px stage (-60…380)");
    if (a.speed !== undefined && (typeof a.speed !== "number" || !(a.speed >= 4 && a.speed <= 160))) fail("speed: 4…160 px a second");
    if (a.then !== undefined && a.then !== "exit" && !acts.has(a.then)) fail(`then '${a.then}': a pose or action once there, or exit`);
    const d = Math.max(0, Math.round((Number(a.delay) || 0) * 10) / 10);
    const key = Object.keys(anchor)[0];
    if (!Array.isArray(sc.cues)) sc.cues = [];
    let cue = sc.cues.find((c) => isObj(c) && c[key] === anchor[key] && (Number(c.delay) || 0) === d && Array.isArray(c.people) && Object.keys(c).every((k) => [key, "delay", "people"].includes(k)));
    if (!cue) sc.cues.push((cue = { ...anchor, ...(d ? { delay: d } : {}), people: [] }));
    // one move of a kind for `who` here: a new action replaces the old, a new walk the old walk
    cue.people = cue.people.filter((mv) => !(isObj(mv) && mv.who === a.who && (a.walkTo !== undefined ? mv.walkTo !== undefined : mv.do !== undefined && mv.walkTo === undefined)));
    cue.people.push(a.walkTo !== undefined
      ? { who: a.who, walkTo: Math.round(a.walkTo), ...(a.speed !== undefined ? { speed: a.speed } : {}), ...(a.then !== undefined ? { then: a.then } : {}) }
      : { who: a.who, do: a.action });
    const on = key === "done" ? "done" : `${key} ${anchor[key]}`;
    return { scene: sc.id, on, cues: sc.cues.filter((c) => isObj(c) && c[key] === anchor[key]).flatMap((c) => (c.people || []).map((mv) => `${mv.who} · ${mv.do || `→ ${mv.walkTo}${mv.then ? ` · ${mv.then}` : ""}`}${c.delay ? ` +${c.delay}s` : ""}`)) };
  };
  const self = {
    insert_block: (story, a) => insertBlock(self, story, a),
    build_reading(story, a) {
      for (const k of ["vocab", "grammar", "quiz", "skip"]) if (a[k] !== undefined && !Array.isArray(a[k])) fail(`${k}: a list [ … ]`);
      ["vocab", "grammar", "quiz"].forEach((k) => (a[k] || []).forEach((x, i) => { if (!isObj(x) || !x.id) fail(`${k}[${i}]: an object with its id`); }));
      (a.vocab || []).forEach((v, i) => { if (!v.word || !v.meaningVi) fail(`vocab[${i}]: word and meaningVi`); });
      (a.quiz || []).forEach((q, i) => {
        if (!q.questionJa || !Array.isArray(q.options) || q.options.length < 2) fail(`quiz[${i}]: questionJa and 2+ options [{ja}]`);
        if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) fail(`quiz[${i}].correctIndex: 0…${q.options.length - 1}`);
      });
      try { return ML.readingFromLines(story, a); } catch (err) { fail(err.message); }
    },
    set_story(story, a) {
      const fields = isObj(a.fields) ? { ...a.fields } : a.fields;
      // the name and level as タヌ Studio's Thông tin bài sets them (ML.setStoryInfo): titleJa with furigana gives
      // the catalog the plain words, and the intro's title card / the reader's heading / the `タヌ劇場 · N5` credit
      // that showed the old values show the new ones
      if (!isObj(fields)) fail("set_story: fields {…}");
      for (const k of Object.keys(fields)) if (!STORY_FIELDS.has(k)) fail(`set_story: '${k}' cannot be set here`);
      const info = {};
      for (const k of ["titleJa", "titleVi", "level"]) if (typeof fields[k] === "string") { info[k] = fields[k]; delete fields[k]; }
      let done = [];
      // the field's own name in the message, as setFields says it (the Studio's form says tên bài)
      try { done = ML.setStoryInfo(story, info); } catch (err) { fail(err.message.replace(/^tên bài \(日本語\)|^tên bài(?=:)/, "titleJa").replace(/^tên bài \(Việt\)/, "titleVi").replace(/^trình độ/, "level")); }
      setFields(story, fields, (k) => STORY_FIELDS.has(k), "set_story");
      return { fields: [...done, ...Object.keys(fields)] };
    },
    add_scene(story, a) {
      const like = a.like !== undefined ? sceneOf(story, a.like) : a.after !== undefined ? sceneOf(story, a.after) : story.scenes[story.scenes.length - 1];
      const sc = ML.sceneLike(story, like);
      sceneId(story, a.id, sc);
      return { scene: sc.id, index: insertAt(story, sc, a.after) };
    },
    insert_staged_scene(story, a) {
      const s = isObj(a.staged) ? a.staged : staged[a.name];
      if (!isObj(s)) fail(`staged scene '${a.name}': none in scenes.json (${Object.keys(staged).join(", ")})`);
      const sc = ML.stagedToScene(story, a.id || a.name || "scene", s, MM.MOTIONS);
      return { scene: sc.id, index: insertAt(story, sc, a.after), people: Object.keys(sc.people), holdSec: sc.holdSec };
    },
    put_scene(story, a) {
      if (!isObj(a.json)) fail("json: a scene object {id, type, lines, …}");
      if (a.scene !== undefined) {
        const i = sceneIndex(story, a.scene);
        const next = ML.confirmEditedReadings(story.scenes[i], clone(a.json));
        if (story.scenes.some((x, k) => k !== i && isObj(x) && x.id === next.id)) fail(`scene id '${next.id}' is taken`);
        story.scenes[i] = next;
        return { scene: next.id, index: i };
      }
      const sc = ML.confirmEditedReadings(null, clone(a.json));
      if (story.scenes.some((x) => isObj(x) && x.id === sc.id)) fail(`scene id '${sc.id}' is taken`);
      return { scene: sc.id, index: insertAt(story, sc, a.after) };
    },
    set_scene(story, a) {
      const sc = sceneOf(story, a.scene);
      const { id, ...rest } = isObj(a.fields) ? a.fields : fail("fields: {…}");
      sceneId(story, id, sc);
      setFields(sc, rest, (k) => !OWN_OPS.has(k), "set_scene");
      return { scene: sc.id };
    },
    remove_scene(story, a) {
      const i = sceneIndex(story, a.scene);
      if (story.scenes.length < 2) fail("a lesson keeps at least one scene");
      const [sc] = story.scenes.splice(i, 1);
      return { removed: sc.id };
    },
    move_scene(story, a) {
      const i = sceneIndex(story, a.scene);
      if (!Number.isInteger(a.to) || a.to < 0 || a.to >= story.scenes.length) fail(`to: 0…${story.scenes.length - 1}`);
      const [sc] = story.scenes.splice(i, 1);
      story.scenes.splice(a.to, 0, sc);
      return { scene: sc.id, index: a.to };
    },
    set_backdrop(story, a) {
      const sc = sceneOf(story, a.scene);
      // the stored names (backdrop set:moon_close, set.tray, set.clear true) are taken as the knobs' (moon, dango, clear 1)
      const { set, params } = ML.knobArgs(a.set, a.params);
      if (!(set in ML.SET_FEET)) fail(`set '${a.set}': ${Object.keys(ML.SET_FEET).join(", ")}`);
      const bad = ML.knobProblems(set, params);
      if (bad.length) fail(bad.join("; ")); // a knob typed wrong was dropped without a word, a value off range drew nonsense
      const s = ML.setBackdrop(sc, set, params);
      // stored values next to the knob args that make them again (the names differ: dango → set.tray)
      return { scene: sc.id, backdrop: sc.backdrop, set: s.values, set_backdrop: ML.backdropOfScene(sc), feet: ML.feetOf(sc) };
    },
    add_person(story, a) {
      const sc = sceneOf(story, a.scene);
      const cast = mascots(story);
      if (!cast.has(a.who)) fail(`who '${a.who}': ${[...cast].join(", ")}`);
      // add_scene copies the people of the scene before: adding the same character again made a silent second one
      // (daifuku_2) standing elsewhere — a twin on stage, and the one the author meant to place never moved
      const there = Object.entries(sc.people || {}).find(([, p]) => isObj(p) && p.kind === `mascot:${a.who}`);
      if (there && a.id === undefined) fail(`${a.who} is already in scene ${sc.id} (person '${there[0]}' at x ${there[1].x}): set_person moves them — a second ${a.who} needs its own id`);
      const n = Object.keys(sc.people || {}).length;
      let pid = ML.addPerson(sc, a.who, (0.2 + n * 0.37) % 1);
      if (a.id !== undefined && a.id !== pid) {
        const want = String(a.id).trim();
        if (!/^[\w-]{1,40}$/.test(want) || sc.people[want]) fail(`id '${a.id}': taken or not a-z 0-9 _ -`);
        sc.people[want] = sc.people[pid];
        delete sc.people[pid];
        pid = want;
      }
      const p = placePerson(story, sc, pid, a);
      return { scene: sc.id, person: pid, x: p.x, y: p.y };
    },
    set_person(story, a) {
      const sc = sceneOf(story, a.scene);
      const p = placePerson(story, sc, a.person, a);
      return { scene: sc.id, person: a.person, x: p.x, y: p.y, face: p.face, pose: p.pose };
    },
    remove_person(story, a) {
      const sc = sceneOf(story, a.scene);
      person(sc, a.person);
      ML.removePerson(sc, a.person);
      return { scene: sc.id, removed: a.person };
    },
    add_voice(story, a) {
      // the same as the Studio's "giọng…" on a guest (lesson.js addVoice)
      return ML.addVoice(story, a.voice, a.speakerId, a);
    },
    add_line(story, a) {
      const sc = sceneOf(story, a.scene);
      const voice = checkVoice(story, sc, a.voice);
      const ln = ML.addLine(story, sc, voice, checkJa(a.ja, "ja"), String(a.vi || ""));
      let i = sc.lines.length - 1;
      if (a.at !== undefined) {
        if (!Number.isInteger(a.at) || a.at < 0 || a.at > i) fail(`at: 0…${i}`);
        for (; i > a.at; i -= 1) ML.moveLine(sc, i, -1);
      }
      return { scene: sc.id, line: ln.id, index: i, voice: ln.voice };
    },
    set_line(story, a) {
      const { sc, line } = findLine(story, a.line);
      if (a.ja !== undefined) ML.setLineText(line, checkJa(a.ja, "ja"));
      if (a.vi !== undefined) line.vi = String(a.vi);
      if (a.voice !== undefined) ML.setLineVoice(story, line, checkVoice(story, sc, a.voice));
      if (a.reading !== undefined) ML.setLineReading(line, a.reading);
      return { line: line.id, jaRuby: line.jaRuby, ...(line.ttsText ? { reading: line.ttsText } : {}), voice: line.voice };
    },
    add_ruby(story, a) {
      const { line } = findLine(story, a.line);
      const text = String(line.jaRuby || "");
      const word = String(a.word || "");
      if (!word) fail("word: the kanji to give furigana");
      // the nth occurrence outside {…|…}
      let from = 0, hit = -1;
      for (let k = 0; k <= (a.nth || 0); k++) {
        for (hit = text.indexOf(word, from); hit >= 0; hit = text.indexOf(word, hit + 1)) {
          let depth = 0;
          for (let j = 0; j < hit; j++) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0;
          if (depth === 0) break;
        }
        if (hit < 0) fail(`'${word}' (#${k}) is not in ${line.id} outside {…|…}: ${text}`);
        from = hit + word.length;
      }
      const next = ML.addRuby(text, hit, hit + word.length, a.reading);
      if (!next) fail(`cannot add {${word}|${a.reading}}: empty reading or braces`);
      ML.setLineText(line, next);
      return { line: line.id, jaRuby: line.jaRuby };
    },
    remove_line(story, a) {
      const { sc, line, index } = findLine(story, a.line);
      if (index < 0) fail(`line '${line.id}' is a done / tap / step line: change its scene's interaction (put_scene or a game op)`);
      ML.removeLine(sc, index);
      return { scene: sc.id, removed: line.id };
    },
    move_line(story, a) {
      const { sc, line, index } = findLine(story, a.line);
      if (index < 0) fail(`line '${line.id}' is not in the scene's lines`);
      const by = Number(a.by) || 0;
      const to = index + by;
      if (!by || to < 0 || to >= sc.lines.length) fail(`by: the line is ${index} of 0…${sc.lines.length - 1}`);
      for (let i = index; i !== to; i += Math.sign(by)) ML.moveLine(sc, i, Math.sign(by));
      return { scene: sc.id, line: line.id, index: to };
    },
    add_cue(story, a) {
      // a move when the player plays: the game done, a tap spot found, the n-th step made (cues.ts anchors) — before
      // these, a fish shown when it is caught took a put_scene of the whole scene, its clips' mouths copied by hand
      if (a.line === undefined && (a.done !== undefined || a.spot !== undefined || a.step !== undefined)) return gameCue(story, a);
      const { sc, line, index } = findLine(story, a.line);
      if (index < 0) fail(`line '${line.id}' is not in the scene's lines: cues follow scene.lines`);
      person(sc, a.who);
      const acts = actions(story);
      if (a.action === undefined && a.walkTo === undefined) fail("action or walkTo: what `who` does when the line starts");
      if (a.action !== undefined && !acts.has(a.action)) fail(`action '${a.action}': no such action${near(acts, a.action).length ? ` (near: ${near(acts, a.action).join(", ")})` : ""}`);
      if (a.delay !== undefined && (typeof a.delay !== "number" || !(a.delay >= 0 && a.delay <= 60))) fail("delay: 0…60 s after the line starts");
      if (a.walkTo !== undefined) {
        // a walk was only reachable through put_scene's raw JSON: people came into a scene standing where they talk
        if (typeof a.walkTo !== "number" || !(a.walkTo >= -60 && a.walkTo <= 380)) fail("walkTo: an x on the 320-px stage (-60…380: off the stage to walk in or out)");
        if (a.speed !== undefined && (typeof a.speed !== "number" || !(a.speed >= 4 && a.speed <= 160))) fail("speed: 4…160 px a second (24 walks, 60 runs)");
        if (a.then !== undefined && a.then !== "exit" && !acts.has(a.then)) fail(`then '${a.then}': a pose or action once there, or exit (gone from the stage)`);
        const d = Math.max(0, Math.round((Number(a.delay) || 0) * 10) / 10);
        if (!Array.isArray(sc.cues)) sc.cues = [];
        let cue = sc.cues.find((c) => isObj(c) && c.line === index && (Number(c.delay) || 0) === d && Array.isArray(c.people) && Object.keys(c).every((k) => ["line", "delay", "people"].includes(k)));
        if (!cue) sc.cues.push((cue = { line: index, ...(d ? { delay: d } : {}), people: [] }));
        cue.people = cue.people.filter((mv) => !(isObj(mv) && mv.who === a.who && mv.walkTo !== undefined));
        cue.people.push({ who: a.who, walkTo: Math.round(a.walkTo), ...(a.speed !== undefined ? { speed: a.speed } : {}), ...(a.then !== undefined ? { then: a.then } : {}) });
      }
      if (a.action !== undefined) ML.addLineAction(sc, index, a.who, a.action, a.delay || 0);
      return { scene: sc.id, line: line.id, cues: ML.lineActions(sc, index).map((x) => `${x.who} · ${x.label}${x.delay ? ` +${x.delay}s` : ""}`) };
    },
    remove_cue(story, a) {
      const { sc, line, index } = findLine(story, a.line);
      const PLAIN = new Set(["who", "do", "walkTo", "speed", "then"]);
      const mine = ML.lineActions(sc, index).filter((x) => x.who === a.who && Object.keys(sc.cues[x.ci].people[x.mi]).every((k) => PLAIN.has(k)));
      if (!mine.length) fail(`${a.who} does nothing of their own on ${line.id}`);
      // from the last: indexes of earlier moves stay right
      for (const x of mine.sort((p, q) => q.ci - p.ci || q.mi - p.mi)) ML.removeLineAction(sc, x.ci, x.mi);
      return { scene: sc.id, line: line.id, removed: mine.length };
    },
    add_drag_game(story, a) {
      const sc = sceneOf(story, a.scene);
      if (isObj(sc.interaction) && a.replace !== true) fail(`scene ${sc.id} has a ${sc.interaction.type || "?"} game: set_game / set_game_item / add_game_item change it, replace: true starts over (its lines lose their voices)`);
      ML.addDragGame(sc);
      if (a.items !== undefined) {
        if (!Array.isArray(a.items) || !a.items.length) fail("items: [{label, labelVi?, from: [x, y], to: [x, y]}, …]");
        sc.interaction.items = [];
        a.items.forEach((spec, k) => {
          if (!isObj(spec) || !spec.label) fail(`items[${k}]: {label, labelVi?, from, to}`);
          checkLabel(spec.label, `items[${k}].label`);
          const it = ML.addDragItem(sc);
          const { from, to, id, ...rest } = spec;
          Object.assign(it, clone(rest), { from: point(from, `items[${k}].from`), to: point(to, `items[${k}].to`) });
          if (id !== undefined) it.id = String(id);
        });
      }
      return game(story, sc, "drag", a);
    },
    add_tap_game(story, a) {
      const sc = sceneOf(story, a.scene);
      if (isObj(sc.interaction) && a.replace !== true) fail(`scene ${sc.id} has a ${sc.interaction.type || "?"} game: set_game / set_game_item / add_game_item change it, replace: true starts over (its lines lose their voices)`);
      ML.addTapGame(sc);
      if (a.spots !== undefined) {
        if (!Array.isArray(a.spots) || !a.spots.length) fail("spots: [{label, labelVi?, x, y, r?}, …]");
        sc.interaction.spots = [];
        a.spots.forEach((spec, k) => {
          if (!isObj(spec) || !spec.label) fail(`spots[${k}]: {label, labelVi?, x, y, r?}`);
          checkLabel(spec.label, `spots[${k}].label`);
          const sp = ML.addTapSpot(sc);
          const { line, id, ...rest } = spec;
          const [x, y] = point([spec.x, spec.y], `spots[${k}] x, y`);
          Object.assign(sp, clone(rest), { x, y });
          if (id !== undefined) sp.id = String(id);
          if (line !== undefined) sp.line = newLine(story, sc, line, `spots[${k}].line`);
        });
      }
      return game(story, sc, "tap", a);
    },
    set_game(story, a) {
      const sc = sceneOf(story, a.scene);
      const inter = gameOf(sc);
      if (a.hint !== undefined) { if (a.hint === null) delete inter.hint; else inter.hint = String(a.hint); }
      if (a.mode !== undefined) {
        if (a.mode === null) delete inter.mode;
        else if (a.mode !== "one") fail("mode: \"one\" (pick one spot) or null (every spot)");
        else inter.mode = "one";
      }
      if (a.doneLine === null) delete inter.doneLine;
      else if (a.doneLine !== undefined) {
        if (isObj(inter.doneLine) && inter.doneLine.id) fail(`doneLine is ${inter.doneLine.id}: set_line changes its words, doneLine: null removes it`);
        inter.doneLine = newLine(story, sc, a.doneLine, "doneLine");
      }
      return { scene: sc.id, type: inter.type, hint: inter.hint, mode: inter.mode ?? null, doneLine: isObj(inter.doneLine) ? inter.doneLine.id : null };
    },
    set_game_item(story, a) {
      const sc = sceneOf(story, a.scene);
      const inter = gameOf(sc);
      const list = itemsOf(sc, inter);
      const it = list.find((x) => isObj(x) && x.id === a.item);
      if (!it) fail(`item '${a.item}': ${list.map((x) => x.id).join(", ")}`);
      if (a.remove === true) {
        if (list.length < 2) fail(`${it.id} is the game's last ${inter.type === "drag" ? "card" : "spot"} (remove_game removes the game)`);
        list.splice(list.indexOf(it), 1);
        return { scene: sc.id, removed: it.id, left: list.map((x) => x.id) };
      }
      placeItem(sc, inter, it, a, "");
      return { scene: sc.id, item: it.id, ...(inter.type === "drag" ? { from: it.from, to: it.to, clashes: ML.dragClashes(sc) } : { x: it.x, y: it.y, r: it.r }) };
    },
    add_game_item(story, a) {
      const sc = sceneOf(story, a.scene);
      const inter = gameOf(sc);
      const list = itemsOf(sc, inter);
      if (!a.label) fail("label: the card's / spot's word");
      const it = inter.type === "drag" ? ML.addDragItem(sc) : ML.addTapSpot(sc);
      if (a.id !== undefined) {
        if (list.some((x) => x !== it && x.id === String(a.id))) fail(`id '${a.id}' is taken`);
        it.id = String(a.id);
      }
      if (inter.type === "drag" && (a.from === undefined || a.to === undefined)) fail("from: [x, y] and to: [x, y]");
      if (inter.type === "tap" && (a.x === undefined || a.y === undefined)) fail("x, y: where to tap");
      placeItem(sc, inter, it, a, "");
      if (inter.type === "tap" && a.line !== undefined) it.line = newLine(story, sc, a.line, "line");
      return { scene: sc.id, item: it.id, ...(inter.type === "drag" ? { clashes: ML.dragClashes(sc) } : {}) };
    },
    remove_game(story, a) {
      const sc = sceneOf(story, a.scene);
      if (!sc.interaction) fail(`scene ${sc.id} has no game`);
      delete sc.interaction;
      return { scene: sc.id };
    },
    set_direction(story, a) {
      if (!("direction" in a)) fail("direction: a preset name, {preset, …} or null");
      if (a.direction === null) {
        delete story.direction;
        return { direction: null };
      }
      const name = typeof a.direction === "string" ? a.direction : isObj(a.direction) ? a.direction.preset ?? "storybook" : null;
      if (name === null) fail("direction: a preset name, {preset, …} or null");
      if (DIRECTIONS && !DIRECTIONS.presets[name]) fail(`direction preset '${name}': ${Object.keys(DIRECTIONS.presets).join(", ")}`);
      if (isObj(a.direction)) {
        const bad = Object.keys(a.direction).filter((k) => !["preset", "autoShots", "visual", "motion", "camera", "edit"].includes(k));
        if (bad.length) fail(`direction: unknown keys ${bad.join(", ")} (preset, autoShots, visual, motion, camera, edit)`);
      }
      story.direction = clone(a.direction);
      return { direction: name };
    },
    set_shot(story, a) {
      const { line } = findLine(story, a.line);
      if (!("shot" in a)) fail("shot: 'cu', 'cu push_in', {size, move, on, to, dur} or null");
      if (a.shot === null) {
        delete line.shot;
        return { line: line.id, shot: null };
      }
      const bad = shotProblem(a.shot);
      if (bad) fail(bad);
      line.shot = clone(a.shot);
      return { line: line.id, shot: line.shot };
    },
    set_transition(story, a) {
      const sc = sceneOf(story, a.scene);
      if (!("transition" in a)) fail("transition: 'wipe', {type, dur, dir, color} or null");
      if (a.transition === null) {
        delete sc.transition;
        return { scene: sc.id, transition: null };
      }
      const type = typeof a.transition === "string" ? a.transition : isObj(a.transition) ? a.transition.type : null;
      if (DIRECTIONS && !DIRECTIONS.transitions[type]) fail(`transition '${type}': ${Object.keys(DIRECTIONS.transitions).join(", ")}`);
      sc.transition = clone(a.transition);
      return { scene: sc.id, transition: sc.transition };
    },
  };
  return self;
}

/** what is wrong with a line's `shot` (shots.ts parseShot), or "" */
function shotProblem(shot) {
  if (!DIRECTIONS) return "";
  const sizes = Object.keys(DIRECTIONS.shots);
  const moves = Object.keys(DIRECTIONS.moves);
  const help = `a size (${sizes.join(", ")}), a move (${moves.join(", ")}), both ('cu push_in') or {size, move, on, to, dur}`;
  if (typeof shot === "string") {
    const words = shot.trim().split(/\s+/).filter(Boolean);
    let size = 0;
    let move = 0;
    for (const w of words) {
      if (sizes.includes(w)) size++;
      else if (moves.includes(w)) move++;
      else return `shot '${shot}': '${w}' is not ${help}`;
    }
    return !words.length || size > 1 || move > 1 ? `shot '${shot}': ${help}` : "";
  }
  if (!isObj(shot)) return `shot: ${help}`;
  if (shot.size !== undefined && !sizes.includes(shot.size)) return `shot size '${shot.size}': ${sizes.join(", ")}`;
  if (shot.move !== undefined && !moves.includes(shot.move)) return `shot move '${shot.move}': ${moves.join(", ")}`;
  if (shot.to !== undefined && !sizes.includes(shot.to)) return `shot to '${shot.to}': ${sizes.join(", ")}`;
  return "";
}

// ------------------------------------------------------------------ what changed (paths with the values before / after)
function changes(a, b, limit = 80) {
  const out = [];
  const short = (v) => {
    if (v === undefined) return undefined;
    const s = JSON.stringify(v);
    return s.length > 240 ? `${s.slice(0, 237)}…` : JSON.parse(JSON.stringify(v));
  };
  const walk = (x, y, p) => {
    if (out.length >= limit || x === y) return;
    const ox = x && typeof x === "object", oy = y && typeof y === "object";
    if (!ox || !oy || Array.isArray(x) !== Array.isArray(y)) { out.push({ path: p || "(story)", before: short(x), after: short(y) }); return; }
    if (Array.isArray(x) && x.length !== y.length) {
      // a list that grew or shrank (lines, scenes): show it by ids where it has them
      const ids = (l) => (l.every((e) => isObj(e) && typeof e.id === "string") ? l.map((e) => e.id) : null);
      if (ids(x) && ids(y)) {
        out.push({ path: p, before: ids(x), after: ids(y) });
        const was = new Map(x.map((e) => [e.id, e]));
        y.forEach((e, k) => { if (was.has(e.id)) walk(was.get(e.id), e, `${p}[${k} ${e.id}]`); else out.push({ path: `${p}[${k} ${e.id}]`, before: undefined, after: short(e) }); });
        return;
      }
    }
    const keys = Array.isArray(x) ? [...Array(Math.max(x.length, y.length)).keys()] : [...new Set([...Object.keys(x), ...Object.keys(y)])];
    for (const k of keys) {
      const sub = Array.isArray(x) ? `${p}[${k}${isObj(y[k] ?? x[k]) && (y[k] ?? x[k]).id ? ` ${(y[k] ?? x[k]).id}` : ""}]` : p ? `${p}.${k}` : k;
      if (!(k in x) || !(k in y)) out.push({ path: sub, before: short(x[k]), after: short(y[k]) });
      else walk(x[k], y[k], sub);
    }
  };
  walk(a, b, "");
  return out;
}

// ------------------------------------------------------------------ commands
export function run(req, studio = loadStudio()) {
  const { MM, motions, staged, blocks = {} } = studio;
  const ML = MM.Lesson;
  // audioLater: a line without a voice is in needsVoice, not also an [Audio] warning
  const quick = (story, baseline) => ML.quickCheck(story, { codeActions: Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), motions, audioBaseline: baseline, audioLater: true,
    mascots: Object.keys(MM.DEFS).filter((k) => !k.startsWith("__")) });
  // the lines 🔊 "Giọng câu đã đổi" would voice (studio.js linesNeedingVoice): words to say, no clip of these words
  const needsVoice = (story, baseline) => {
    const out = new Set();
    for (const sc of story.scenes || []) if (isObj(sc)) for (const { line } of ML.spokenLines(sc)) {
      if (isObj(line) && line.id && ML.spokenText(line).trim() && ML.lineAudioState(line, story, baseline) !== "ok") out.add(line.id);
    }
    return [...out];
  };
  switch (req && req.cmd) {
    case "backdrops": // each scene's set as set_backdrop takes it (null: a painted background)
      return { scenes: (isObj(req.story) && Array.isArray(req.story.scenes) ? req.story.scenes : []).map((sc) => ML.backdropOfScene(sc)) };
    case "info": {
      return {
        stage: "320×200 px; x left→right, y down; a person's y is where their feet are",
        voices: Object.fromEntries(Object.entries(ML.VOICES).map(([k, v]) => [k, v.label])),
        sets: Object.fromEntries(Object.entries(ML.SET_FEET).map(([k, feet]) => [k, {
          feet, params: Object.fromEntries(Object.entries(ML.SET_KNOBS[k] || {}).map(([n, [min, max, step, what]]) => [n, { min, max, step, what }])) }])),
        characters: Object.fromEntries(Object.entries(MM.DEFS).filter(([k]) => !k.startsWith("__")).map(([k, d]) => [k, `${d.name || k}${d.kind ? ` (${d.kind})` : ""}`])),
        costumes: Object.keys(MM.COSTUMES),
        actions: [...new Set([...Object.keys(MM.ACT).filter((n) => !n.startsWith("__")), ...ML.packActions(motions)])].sort(),
        personPoses: ML.PERSON_POSES,
        stagedScenes: Object.fromEntries(Object.entries(staged).map(([k, s]) => [k, `${s.set}: ${(s.actors || []).map((x) => `${x.who} ${x.action}`).join(", ")}`])),
        // ready-made scenes for insert_block: what each teaches, its roles (cast: {role: character}), its picture
        blocks: Object.fromEntries(Object.entries(blocks).map(([k, b]) => [k, { title: b.title, titleJa: b.titleJa, level: b.level, about: b.about,
          roles: b.roles, game: b.game || null, thumb: b.thumb || null }])),
        direction: DIRECTIONS && {
          presets: Object.fromEntries(Object.entries(DIRECTIONS.presets).map(([k, p]) => [k, p.use])),
          shots: Object.fromEntries(Object.entries(DIRECTIONS.shots).map(([k, v]) => [k, v.use])),
          moves: Object.fromEntries(Object.entries(DIRECTIONS.moves).map(([k, v]) => [k, v.use])),
          transitions: Object.fromEntries(Object.entries(DIRECTIONS.transitions).map(([k, v]) => [k, v.use])),
        },
        ops: OPS,
      };
    }
    case "new": {
      let story;
      try {
        story = ML.newStory({ id: req.id, titleJa: req.titleJa, titleVi: req.titleVi, level: req.level || "JLPT N5" });
      } catch (err) { throw new OpError(err.message); }
      return { story, entry: ML.catalogEntry(story) };
    }
    case "check": {
      if (!isObj(req.story)) throw new OpError("story: the story.json object");
      const baseline = ML.audioBaseline(isObj(req.baseline) ? req.baseline : req.story);
      return { quick: quick(req.story, baseline), needsVoice: needsVoice(req.story, baseline) };
    }
    case "edit": {
      if (!isObj(req.story) || !Array.isArray(req.story.scenes)) throw new OpError("story: the story.json object (with scenes)");
      if (!Array.isArray(req.ops) || !req.ops.length) throw new OpError("ops: a list of {op, …} (see info.ops)");
      const before = clone(req.story);
      const story = clone(req.story);
      const baseline = ML.audioBaseline(isObj(req.baseline) ? req.baseline : before);
      const ops = makeOps(MM, motions, staged, blocks);
      const results = [];
      req.ops.forEach((o, k) => {
        const name = isObj(o) ? ALIASES[o.op] || o.op : null;
        if (!name || !ops[name]) throw new OpError(`ops[${k}]: unknown op '${isObj(o) ? o.op : o}' (${Object.keys(OPS).join(", ")})`);
        try {
          results.push({ op: o.op, ...ops[name](story, o) });
        } catch (e) {
          throw new OpError(`ops[${k}] ${o.op}: ${e.message}`);
        }
      });
      // what a Studio save does first: a clip of other words or another voice comes off its line
      const dropped = ML.dropStaleClips(story, baseline);
      return { story, results, dropped, changes: changes(before, story), quick: quick(story, baseline), needsVoice: needsVoice(story, baseline) };
    }
    default:
      throw new OpError(`cmd: info, new, check or edit (got ${JSON.stringify(req && req.cmd)})`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => (input += d));
  process.stdin.on("end", () => {
    let out, code = 0;
    try {
      out = run(JSON.parse(input || "{}"));
    } catch (e) {
      out = { error: e instanceof OpError || e instanceof SyntaxError ? e.message : String((e && e.stack) || e) };
      code = 2;
    }
    process.stdout.write(JSON.stringify(out) + "\n", () => process.exit(code));
  });
}
