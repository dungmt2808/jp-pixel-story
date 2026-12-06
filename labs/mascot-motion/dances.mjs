/**
 * Dances written in BEATS, made into the motions of motions.json at a tempo (BPM).
 *
 * A dance is counted like a choreographer counts it: every key sits on a beat (or half / quarter beat) of the music,
 * so the same dance fits any song once its tempo is known. `dances.mjs` turns the beats into seconds and writes the
 * motion into motions.json (`"bpm"`, `"beats"` say what it was made for); the Studio, the lab pages and the lessons
 * then play it like any other motion. Change the tempo by writing it again: `node dances.mjs --bpm 150 --write`.
 *
 * Channels are separate (`interp: "channel"`): the bounce on every beat, the sway, the arms of each section and the
 * face are written apart and played together.
 *
 * A dance made for one song keeps that song's tempo (`bpm` in DANCES: sing_sway is the 120 BPM of 「ようびの うた」,
 * art-src/youbi-uta/song.py); `--bpm` re-times the others, and that one only when it is named with `--dance`.
 *
 *   node dances.mjs                     # what it would write, checked, nothing written
 *   node dances.mjs --bpm 150 --write   # write the dances into motions.json, the club dances at 150 BPM
 *   node dances.mjs --dance sing_sway --bpm 100 --write   # one dance at another tempo
 *   node dances.mjs --json --bpm 150    # the motions as JSON on stdout (a lesson's own mascotMotions)
 *   node dances.mjs --song 132/3        # the sway of a 132 BPM song in 3/4: {name, motion} (null: motions.json has it)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BPM = 140; // jersey club sits around 135-145 BPM

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * dance_wassup — 16 beats (4 bars of 4), looped. An original routine in the spirit of the 2026 "wassup (been a
 * minute)" jersey-club trend: a bouncing groove, a hand-to-forehead "wassup" salute, a point at the camera, the
 * jersey arm pump, hands on the head swaying, a jump to finish the phrase.
 *
 *   beats 0-3   groove: knees bounce on every beat, the body sways every 2 beats, arms swing low, feet step
 *   beats 4-5   "wassup": the near hand snaps to the forehead (a salute) and flicks out
 *   beats 6-7   face the camera, point at it twice
 *   beats 8-11  jersey pump: arms pump in turn on every half beat, double-time bounce
 *   beats 12-13 both hands on the head, sway left, right
 *   beats 14-15 crouch, jump with both arms up, land
 */
function wassup() {
  const keys = [];
  const at = (b, fields, ease) => keys.push({ b, ...fields, ...(ease ? { ease } : {}) });

  // ---- face and body turn by section
  at(0, { turn: 0.35, eyes: "happy", mouth: "smile", blush: 1.2 });
  at(3.75, { turn: 0.35 });
  at(4, { eyes: "dot", mouth: "grin" }, "out");
  at(5, { mouth: "open" });
  at(5.75, { turn: 0.35 });
  at(6, { turn: 0, eyes: "dot", mouth: "smile" }, "out");
  at(7.75, { turn: 0 });
  at(8, { turn: 0.35, eyes: "happy", mouth: "w" }, "out");
  at(12, { eyes: "closed", mouth: "grin" });
  at(14, { eyes: "dot", mouth: "o" });
  at(14.5, { eyes: "star", mouth: "grin", blush: 1.6 });
  at(15.5, { eyes: "happy", mouth: "smile", blush: 1.2 });
  at(16, { turn: 0.35 });

  // ---- bounce: knees down on the beat, up between (double time in the pump), a jump on 14
  for (let b = 0; b < 16; b++) {
    if (b === 14 || b === 15) continue;
    const pump = b >= 8 && b < 12;
    at(b, { sq: pump ? 0.05 : 0.07, hop: 0 }, "out");
    if (pump) {
      at(b + 0.25, { sq: -0.03, hop: 1.5 }, "out");
      at(b + 0.5, { sq: 0.05, hop: 0 }, "in");
      at(b + 0.75, { sq: -0.03, hop: 1.5 }, "out");
    } else {
      at(b + 0.5, { sq: -0.05, hop: 2.5 }, "out");
    }
  }
  at(14, { sq: 0.14, hop: 0 }, "in"); // crouch
  at(14.5, { sq: -0.14, hop: 11 }, "out"); // up
  at(15, { sq: 0.12, hop: 0 }, "in"); // land
  at(15.5, { sq: -0.04, hop: 1.5 }, "out");
  at(16, { sq: 0.07, hop: 0 }, "out");

  // ---- sway (lean) and the head against it
  for (const [b, side] of [[0, 1], [2, -1], [4, 1], [6, 0], [8, 1], [9, -1], [10, 1], [11, -1], [12, 1], [13, -1]]) {
    const big = b >= 12 ? 0.22 : b >= 8 ? 0.07 : 0.16;
    at(b, { lean: side * big, headTilt: side ? -side * (b >= 12 ? 0.2 : 0.1) : 0 }, "inOut"); // no -0: JSON writes 0
  }
  at(14, { lean: 0.08, headTilt: 0 }, "inOut");
  at(14.5, { lean: -0.06 }, "out");
  at(15, { lean: 0.06 }, "in");
  at(16, { lean: 0.16, headTilt: -0.1 }, "inOut");

  // ---- arms
  // groove: low swing, the arms in turn
  for (let b = 0; b < 4; b++) at(b, b % 2 ? { armR: 0.25, armL: 0.95, armFront: 0, armRBend: 0 } : { armR: 0.95, armL: 0.25, armFront: 0, armRBend: 0 }, "inOut");
  // "wassup": the hand snaps to the forehead, holds, flicks out
  at(3.75, { armR: 1.2, armL: 0.3, armRBend: 0.3 }, "inOut");
  at(4, { armR: 3.1, armL: 0.25, armRBend: 0.55 }, "back");
  at(4.75, { armR: 3.1, armRBend: 0.55 });
  at(5, { armR: 2.2, armL: 0.35, armRBend: 0 }, "out");
  at(5.5, { armR: 2.3, armRBend: 0 });
  // point at the camera twice
  at(6, { armR: 1.6, armL: 0.3, armRBend: 0 }, "back");
  at(6.5, { armR: 1.45 }, "inOut");
  at(7, { armR: 1.65 }, "back");
  at(7.5, { armR: 1.45 }, "inOut");
  // jersey pump: bent arms in turn on every half beat
  for (let h = 0; h < 8; h++) {
    const b = 8 + h / 2;
    at(b, h % 2 ? { armR: 0.7, armL: 1.5, armRBend: 0.8, armFront: 0 } : { armR: 1.5, armL: 0.7, armRBend: 0.8, armFront: 0 }, "out");
  }
  // hands on the head
  at(12, { armR: 2.75, armL: 2.75, armFront: 1, armRBend: 1 }, "back");
  at(13.75, { armR: 2.75, armL: 2.75, armFront: 1, armRBend: 1 });
  // jump: arms up, down on the landing
  at(14, { armR: 0.6, armL: 0.6, armFront: 0, armRBend: 0 }, "in");
  at(14.5, { armR: 3.05, armL: 3.05 }, "out");
  at(15, { armR: 2.4, armL: 2.4 }, "in");
  at(15.5, { armR: 1.0, armL: 0.4 }, "inOut");
  at(16, { armR: 0.95, armL: 0.25, armRBend: 0 }, "inOut");

  // ---- feet: a step on every groove beat (lift on the "and"), still in the pump, tucked in the jump
  for (let b = 0; b < 8; b++) {
    if (b === 4 || b === 5) continue;
    at(b, { legL: 0, legR: 0 }, "in");
    at(b + 0.5, b % 2 ? { legR: 2.5, legL: 0 } : { legL: 2.5, legR: 0 }, "out");
  }
  at(8, { legL: 0, legR: 0 });
  at(14, { legL: 0, legR: 0 });
  at(14.5, { legL: 2, legR: 2 }, "out");
  at(15, { legL: 0, legR: 0 }, "in");
  at(16, { legL: 0, legR: 0 });

  // ---- tail and leaf follow the groove
  for (let b = 0; b <= 16; b += 1) at(b, { tail: b % 2 ? -0.5 : 0.5, leaf: b % 2 ? 0.4 : -0.4 }, "inOut");

  return { beats: 16, keys, emits: [] };
}

/**
 * sing_sway — 8 beats (2 bars), looped: how the cast sings along. A small bounce on every beat, a sway every two
 * beats with the head against it, arms swinging low for a bar, then up and waving like a crowd at a concert for the
 * next. No mouth keys: the lip sync of the song (`chorus` mouths) moves the mouth.
 */
function singSway() {
  const keys = [];
  const at = (b, fields, ease) => keys.push({ b, ...fields, ...(ease ? { ease } : {}) });
  at(0, { turn: 0.2, eyes: "happy", blush: 1.1, legL: 0, legR: 0 });
  at(8, { turn: 0.2, legL: 0, legR: 0 });
  for (let b = 0; b < 8; b++) {
    at(b, { sq: 0.045, hop: 0 }, "out");
    at(b + 0.5, { sq: -0.03, hop: 1.2 }, "out");
  }
  at(8, { sq: 0.045, hop: 0 }, "out");
  for (const [b, side] of [[0, 1], [2, -1], [4, 1], [6, -1], [8, 1]]) at(b, { lean: side * 0.13, headTilt: -side * 0.12 }, "inOut");
  // arms: low with the sway (bar 1), up and waving (bar 2), down again for the loop
  at(0, { armR: 1.0, armL: 0.35, armRBend: 0, armFront: 0 }, "inOut");
  at(2, { armR: 0.35, armL: 1.0 }, "inOut");
  at(3.5, { armR: 1.2, armL: 1.2 }, "inOut");
  at(4, { armR: 2.7, armL: 2.7 }, "back");
  at(5, { armR: 2.45, armL: 2.95 }, "inOut");
  at(6, { armR: 2.95, armL: 2.45 }, "inOut");
  at(7, { armR: 2.45, armL: 2.95 }, "inOut");
  at(7.5, { armR: 1.6, armL: 1.2 }, "inOut");
  at(8, { armR: 1.0, armL: 0.35, armRBend: 0, armFront: 0 }, "inOut");
  for (let b = 0; b <= 8; b++) at(b, { tail: b % 2 ? -0.4 : 0.4, leaf: b % 2 ? 0.3 : -0.3 }, "inOut");
  return { beats: 8, keys, emits: [] };
}

/**
 * sing_sway_waltz — 6 beats (2 bars of 3/4), looped: sing_sway for a waltz. The bounce on every beat (deeper on the
 * bar's first), one sway a bar with the head against it, arms low for a bar, then up and waving for the next.
 */
function singSwayWaltz() {
  const keys = [];
  const at = (b, fields, ease) => keys.push({ b, ...fields, ...(ease ? { ease } : {}) });
  at(0, { turn: 0.2, eyes: "happy", blush: 1.1, legL: 0, legR: 0 });
  at(6, { turn: 0.2, legL: 0, legR: 0 });
  for (let b = 0; b < 6; b++) {
    const one = b % 3 === 0; // ONE two three
    at(b, { sq: one ? 0.06 : 0.035, hop: 0 }, "out");
    at(b + 0.5, { sq: -0.03, hop: one ? 1.4 : 0.8 }, "out");
  }
  at(6, { sq: 0.06, hop: 0 }, "out");
  for (const [b, side] of [[0, 1], [3, -1], [6, 1]]) at(b, { lean: side * 0.13, headTilt: -side * 0.12 }, "inOut");
  at(0, { armR: 1.0, armL: 0.35, armRBend: 0, armFront: 0 }, "inOut");
  at(1.5, { armR: 0.35, armL: 1.0 }, "inOut");
  at(2.5, { armR: 1.2, armL: 1.2 }, "inOut");
  at(3, { armR: 2.7, armL: 2.7 }, "back");
  at(4, { armR: 2.45, armL: 2.95 }, "inOut");
  at(5, { armR: 2.95, armL: 2.45 }, "inOut");
  at(5.5, { armR: 1.6, armL: 1.2 }, "inOut");
  at(6, { armR: 1.0, armL: 0.35, armRBend: 0, armFront: 0 }, "inOut");
  for (let b = 0; b <= 6; b++) at(b, { tail: b % 2 ? -0.4 : 0.4, leaf: b % 2 ? 0.3 : -0.3 }, "inOut");
  return { beats: 6, keys, emits: [] };
}

export const DANCES = {
  dance_wassup: { make: wassup, doc: "an original 16-beat jersey-club routine in the spirit of the 2026 'wassup' trend: groove, salute, point, pump, hands on the head, jump" },
  sing_sway: { make: singSway, bpm: 120, doc: "singing along: bounce on the beat, sway every two beats, arms low then up and waving (8 beats; the 120 BPM of 「ようびの うた」)" },
  sing_sway_waltz: { make: singSwayWaltz, bpm: 120, doc: "singing along to a 3/4 song: bounce on every beat (deeper on the one), a sway a bar, arms low then up and waving (6 beats)" },
};

/**
 * The sway that keeps a song's time: sing_sway (4/4) or sing_sway_waltz (3/4), as it is in motions.json at 120 BPM, or
 * re-timed to the song's tempo as `<dance>_<bpm>` — a motion the lesson carries (story.mascotMotions). lesson_song and
 * the Studio's ♪ Bài hát use it; a sway at 120 BPM over a 132 BPM waltz bounced off the beat.
 */
export function songDance(bpm, time = "4/4") {
  const base = time === "3/4" ? "sing_sway_waltz" : "sing_sway";
  const b = Math.round(Number(bpm) * 10) / 10;
  if (Math.abs(b - DANCES[base].bpm) < 0.05) return { name: base, motion: null };
  return { name: `${base}_${String(b).replace(".", "_")}`, motion: danceMotion(base, b) };
}

/** a dance at `bpm` (default: its song's tempo, else the club tempo) as a motion of motions.json (t / dur in seconds,
 *  channel interpolation, looped) */
export function danceMotion(name, bpm) {
  const d = DANCES[name];
  if (!d) throw new Error(`no dance '${name}' (${Object.keys(DANCES).join(", ")})`);
  bpm ??= d.bpm ?? DEFAULT_BPM;
  if (!(bpm >= 60 && bpm <= 200)) throw new Error(`bpm ${bpm}: 60…200`);
  const { beats, keys } = d.make();
  const sec = 60 / bpm;
  // one key per time: the fields of every part on that beat merged, each with its own ease (a salute's "back" must not
  // become the sway's "inOut" because both fall on beat 4): the commonest ease is the key's, the others go in `eases`
  const byT = new Map();
  for (const { b, ease, ...fields } of keys) {
    if (!(b >= 0 && b <= beats)) throw new Error(`${name}: beat ${b} outside 0…${beats}`);
    const t = r3(b * sec);
    const k = byT.get(t) || { t, fields: {}, ease: {} };
    for (const [f, v] of Object.entries(fields)) {
      k.fields[f] = v;
      k.ease[f] = ease || "inOut"; // the player's default
    }
    byT.set(t, k);
  }
  const out = [...byT.values()]
    .sort((a, b) => a.t - b.t)
    .map(({ t, fields, ease }) => {
      const count = {};
      for (const e of Object.values(ease)) count[e] = (count[e] || 0) + 1;
      const main = Object.keys(count).sort((a, b) => count[b] - count[a] || (a < b ? -1 : 1))[0];
      const eases = Object.fromEntries(Object.entries(ease).filter(([, e]) => e !== main));
      return { t, ...fields, ...(main !== "inOut" ? { ease: main } : {}), ...(Object.keys(eases).length ? { eases } : {}) };
    });
  return { dur: r3(beats * sec), loop: true, interp: "channel", bpm, beats, keys: out };
}

/** every dance (or the one named): `bpm` re-times the club dances; a song's dance keeps its song's tempo unless named */
export function allDances(bpm, only) {
  if (only && !DANCES[only]) throw new Error(`no dance '${only}' (${Object.keys(DANCES).join(", ")})`);
  const names = only ? [only] : Object.keys(DANCES);
  return Object.fromEntries(names.map((n) => [n, danceMotion(n, DANCES[n].bpm && !only ? undefined : bpm)]));
}

function main(argv) {
  const opt = { bpm: undefined, dance: undefined, write: false, json: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--bpm") opt.bpm = Number(argv[++i]);
    else if (argv[i] === "--dance") opt.dance = argv[++i];
    else if (argv[i] === "--write") opt.write = true;
    else if (argv[i] === "--json") opt.json = true;
    else if (argv[i] === "--song") opt.song = argv[++i]; // "<bpm>/<time>": the sway of a song, as JSON {name, motion}
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  if (opt.song) {
    const [bpm, beats] = opt.song.split("/");
    process.stdout.write(JSON.stringify(songDance(Number(bpm), beats === "3" ? "3/4" : "4/4")) + "\n");
    return;
  }
  const motions = allDances(opt.bpm, opt.dance);
  if (opt.json) {
    process.stdout.write(JSON.stringify(motions, null, 1) + "\n");
    return;
  }
  const file = process.env.MOTIONS_JSON || path.join(HERE, "motions.json");
  const pack = JSON.parse(fs.readFileSync(file, "utf8"));
  const changed = Object.keys(motions).filter((n) => JSON.stringify(pack[n]) !== JSON.stringify(motions[n]));
  for (const [n, m] of Object.entries(motions)) console.log(`${n}: ${m.beats} beats at ${m.bpm} BPM = ${m.dur} s, ${m.keys.length} keys${changed.includes(n) ? " (changed)" : ""}`);
  if (!opt.write) return;
  Object.assign(pack, motions);
  fs.writeFileSync(file, JSON.stringify(pack, null, 1) + "\n");
  console.log(`wrote ${changed.length} dance(s) into ${path.relative(process.cwd(), file) || file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv);
