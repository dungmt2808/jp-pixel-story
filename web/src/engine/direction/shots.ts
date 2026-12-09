/**
 * Shots: what the camera frames on a line, and how it moves — the cinematography half of the direction kit.
 *
 * A shot is a SIZE on the ladder ws → fs → ms → mcu → cu → ecu (plus `two`, a two-shot) and a MOVE (static, push_in,
 * pull_out, zoom_in, zoom_out, pan, shake, handheld) on a SUBJECT (a bust side, a person of the scene, both).
 * Framing follows the rules a camera operator learns first:
 *  - the eyes sit on the upper third of the frame (headroom), not in the middle;
 *  - a face looking right sits on the left third, with the open space in front of it (lead room);
 *  - pixel art is never cropped more than `framing.maxZoom` (a 320×200 stage blown up further turns to blocks);
 *  - a move interpolates zoom on a log scale, so a push-in feels the same speed at 1× and at 2×.
 *
 * `planShots` is the editor that picks a shot for every line of a scene from the preset's camera grammar (establish a
 * new place wide, shot / reverse shot on the speakers, a close reaction for a feeling, a snap zoom for a shock, wide
 * for a narrator and a song, a pull-out to close) and then applies the continuity rules (no jump cut between two
 * near-identical shots of one subject, no cut on a line too short to read, never two push-ins in a row).
 *
 * Pure functions of (line age, scene time, the subject's position): the exporter's virtual clock gets the same frames.
 */
import { IDENTITY_VIEW, VH, VW, type CameraView } from "../cinemaVibe";
import data from "./directions.json";
import { resolveEasing } from "./timing";

export type ShotSize = "ws" | "fs" | "ms" | "mcu" | "cu" | "ecu" | "two";
export type MoveName = "static" | "push_in" | "pull_out" | "zoom_in" | "zoom_out" | "pan" | "shake" | "handheld";

export const SHOT_SIZES = Object.keys(data.shots) as ShotSize[];
export const MOVES = Object.keys(data.moves) as MoveName[];
const LADDER = data.ladder as ShotSize[];
const F = data.framing;

export interface Shot {
  size: ShotSize;
  move: MoveName;
  /** who: "left" / "right" (a bust), "both" (two-shot), a key of `scene.people`; default the speaker */
  on?: string;
  /** where a push / pull ends (push_in, zoom_in: where it starts) — default `steps` along the ladder */
  to?: ShotSize;
  /** seconds the move takes (default from directions.json) */
  dur?: number;
  /** a slow drift on top (the preset's handheld camera) */
  handheld?: boolean;
}

/** the camera's subject: the head (stage px) and where the face looks (+1 right, −1 left, 0 the camera) */
export interface Subject {
  x: number;
  y: number;
  face: number;
}

export interface FrameSpec {
  /** where on the presented frame the subject's head goes across (portrait: the middle of the window shown) */
  anchorX?: number;
  /** the most this frame may be cropped (portrait windows are already narrow) */
  maxZoom?: number;
}

export interface ShotContext {
  subject: Subject | null;
  /** the other speaker (two-shot, pan start) */
  partner?: Subject | null;
  /** the view the previous line ended on (a pan starts there) */
  prev?: CameraView | null;
  frame?: FrameSpec;
  /** scene seconds (the handheld drift runs across lines without a jump) */
  sceneT?: number;
}

const isSize = (v: unknown): v is ShotSize => typeof v === "string" && v in data.shots;
const isMove = (v: unknown): v is MoveName => typeof v === "string" && v in data.moves;

/**
 * A line's `shot`: "cu", "cu push_in", "push_in" (on its own: the move at a medium close-up) or
 * { size, move, on, to, dur }. Unknown words give null (the validator names them).
 */
export function parseShot(v: unknown): Shot | null {
  if (typeof v === "string") {
    const words = v.trim().split(/\s+/).filter(Boolean);
    if (!words.length || words.length > 2) return null;
    let size: ShotSize | undefined;
    let move: MoveName | undefined;
    for (const w of words) {
      if (isSize(w) && !size) size = w;
      else if (isMove(w) && !move) move = w;
      else return null;
    }
    return { size: size ?? "mcu", move: move ?? "static" };
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (o.size !== undefined && !isSize(o.size)) return null;
    if (o.move !== undefined && !isMove(o.move)) return null;
    if (o.to !== undefined && !isSize(o.to)) return null;
    const shot: Shot = { size: (o.size as ShotSize) ?? "mcu", move: (o.move as MoveName) ?? "static" };
    if (typeof o.on === "string" && o.on) shot.on = o.on;
    if (o.to) shot.to = o.to as ShotSize;
    if (typeof o.dur === "number" && o.dur > 0) shot.dur = o.dur;
    if (o.handheld === true) shot.handheld = true;
    return shot;
  }
  return null;
}

export function zoomOf(size: ShotSize): number {
  return data.shots[size]?.zoom ?? 1;
}

/** `steps` along the ladder: negative = wider, positive = tighter (a two-shot counts as a medium shot) */
export function stepSize(size: ShotSize, steps: number): ShotSize {
  const i = LADDER.indexOf(size === "two" ? "ms" : size);
  return LADDER[Math.max(0, Math.min(LADDER.length - 1, i + steps))];
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** keep the crop inside the stage (so a move between two views never slides past an edge) */
function clampView(v: CameraView): CameraView {
  const sw = VW / v.zoom;
  const sh = VH / v.zoom;
  return { zoom: v.zoom, cx: clamp(v.cx, sw / 2, VW - sw / 2), cy: clamp(v.cy, sh / 2, VH - sh / 2) };
}

/** the view that frames `subject` at `zoom`: eyes on the upper third, lead room in front of the face */
export function frameView(zoom: number, subject: Subject | null, frame: FrameSpec = {}): CameraView {
  const z = clamp(zoom, 1, frame.maxZoom ?? F.maxZoom);
  // nobody to frame (the speaker is off stage, hidden, a narrator): the whole stage, never an arbitrary crop
  if (z <= 1.001 || !subject) return IDENTITY_VIEW;
  const ax = frame.anchorX ?? VW / 2 - subject.face * VW * F.leadRoom;
  return clampView({ zoom: z, cx: subject.x + (VW / 2 - ax) / z, cy: subject.y + (VH / 2 - VH * F.eyeLine) / z });
}

/** a view between two: zoom on a log scale (constant feel), the centre straight across */
export function mixView(a: CameraView, b: CameraView, u: number): CameraView {
  const zoom = Math.exp(lerp(Math.log(a.zoom), Math.log(b.zoom), u));
  return { zoom, cx: lerp(a.cx, b.cx, u), cy: lerp(a.cy, b.cy, u) };
}

function twoShot(a: Subject | null, b: Subject | null | undefined): { subject: Subject | null; zoom: number } {
  if (!a || !b) return { subject: a, zoom: zoomOf("two") };
  const span = Math.abs(a.x - b.x);
  return {
    subject: { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y), face: 0 },
    zoom: Math.min(zoomOf("two"), VW / (span + 96)),
  };
}

/** The camera `age` seconds into a line shot with `shot`. */
export function shotView(shot: Shot, age: number, ctx: ShotContext): CameraView {
  const frame = ctx.frame ?? {};
  const two = shot.size === "two" ? twoShot(ctx.subject, ctx.partner) : null;
  const subject = two ? two.subject : ctx.subject;
  const viewOf = (size: ShotSize) => frameView(size === "two" && two ? two.zoom : zoomOf(size), subject, frame);
  const spec = data.moves[shot.move] as { dur?: number; ease?: string; spring?: object; steps?: number; amp?: number; hz?: number };
  const dur = shot.dur ?? spec.dur ?? 1;
  const ease = resolveEasing(spec.spring ? spec.spring : spec.ease);
  const u = (k: number) => ease(clamp(k, 0, 1));
  let view: CameraView;
  switch (shot.move) {
    case "push_in":
    case "zoom_in":
      view = mixView(viewOf(shot.to ?? stepSize(shot.size, -(spec.steps ?? 1))), viewOf(shot.size), u(age / dur));
      break;
    case "pull_out":
    case "zoom_out":
      view = mixView(viewOf(shot.size), viewOf(shot.to ?? stepSize(shot.size, -(spec.steps ?? 2))), u(age / dur));
      break;
    case "pan": {
      const from = ctx.prev ?? (ctx.partner ? frameView(zoomOf(shot.size), ctx.partner, frame) : viewOf(shot.size));
      view = mixView(from, viewOf(shot.size), u(age / dur));
      break;
    }
    case "shake": {
      const base = viewOf(shot.size);
      const z = Math.max(base.zoom, 1.05);
      const decay = Math.max(0, 1 - age / dur);
      const amp = spec.amp ?? 3;
      view = clampView({ zoom: z, cx: base.cx + Math.round(Math.sin(age * 55) * amp * decay), cy: base.cy + Math.round(Math.cos(age * 47) * amp * 0.7 * decay) });
      break;
    }
    default:
      view = viewOf(shot.size);
  }
  if ((shot.handheld || shot.move === "handheld") && view.zoom > 1.01) {
    const hh = data.moves.handheld;
    const w = 2 * Math.PI * hh.hz;
    const t = ctx.sceneT ?? age;
    const ox = (hh.amp * (Math.sin(w * t) + 0.6 * Math.sin(w * 2.17 * t + 1.3))) / 1.6;
    const oy = (hh.amp * 0.7 * (Math.sin(w * 1.31 * t + 0.7) + 0.6 * Math.sin(w * 2.73 * t + 2.1))) / 1.6;
    view = clampView({ zoom: view.zoom, cx: view.cx + ox, cy: view.cy + oy });
  }
  // a spring may pass its target a little; never past the art's limit by more than that
  const zoom = clamp(view.zoom, 1, (frame.maxZoom ?? F.maxZoom) * 1.08);
  if (zoom <= 1.001) return IDENTITY_VIEW;
  return zoom === view.zoom ? view : clampView({ ...view, zoom });
}

// ---------------------------------------------------------------------------------------------------------------------
// The planner: a shot for every line from the preset's camera grammar, then the continuity rules.
// ---------------------------------------------------------------------------------------------------------------------

export interface PlanLine {
  id: string;
  voice?: string;
  shot?: unknown;
  camera?: string;
  emote?: string;
  emoteSide?: string;
  emoteWho?: string;
  action?: string;
  durationSec?: number;
  [k: string]: unknown;
}

export interface PlanInput {
  lines: PlanLine[];
  /** the bust sides on stage and the voice of each */
  sides: string[];
  voiceOf: Record<string, string | undefined>;
  /** keys of `scene.people` */
  people: string[];
  /** the first line is at a place the viewer has not seen yet */
  newPlace: boolean;
  /** this scene has the lesson's last spoken line */
  closing: boolean;
  camera: CameraGrammar;
}

export interface CameraGrammar {
  establish: string;
  dialogue: string;
  reaction: string;
  narrator: string;
  emphasis: string;
  shock: string;
  song: string;
  closing: string;
  handheld: boolean;
}

export interface PlannedShot extends Shot {
  /** the grammar rule that chose it (shown by the Studio and the tests) */
  rule: string;
}

const R = data.rules;

/** who says the line: a person of the scene (emoteWho, or a person keyed like the voice), else a bust side */
export function speakerOf(line: PlanLine, input: Pick<PlanInput, "sides" | "voiceOf" | "people">): string | null {
  if (line.emoteWho && input.people.includes(line.emoteWho)) return line.emoteWho;
  if (line.voice && input.people.includes(line.voice)) return line.voice;
  const side = input.sides.find((s) => input.voiceOf[s] && input.voiceOf[s] === line.voice);
  return side ?? null;
}

/** whom the line's feeling belongs to (the emote's owner), else the speaker */
function feelerOf(line: PlanLine, input: PlanInput, speaker: string | null): string | null {
  if (line.emoteWho && input.people.includes(line.emoteWho)) return line.emoteWho;
  if (line.emoteSide && input.sides.includes(line.emoteSide)) return line.emoteSide;
  return speaker;
}

function grammar(spec: string, on: string | null, rule: string, handheld: boolean): PlannedShot {
  const s = parseShot(spec) ?? { size: "ws" as ShotSize, move: "static" as MoveName };
  const out: PlannedShot = { ...s, rule };
  if (on) out.on = on;
  if (handheld && s.size !== "ws") out.handheld = true;
  return out;
}

const sameFrame = (a: PlannedShot | null, b: PlannedShot | null) => Boolean(a && b && (a.on ?? null) === (b.on ?? null));

/**
 * A shot for each line (null: the line keeps the legacy `camera` or the identity view). Explicit `shot`s are kept as
 * written; legacy `camera` lines are left to cameraAt.
 */
export function planShots(input: PlanInput): (PlannedShot | null)[] {
  const g = input.camera;
  const hh = Boolean(g.handheld);
  const out: (PlannedShot | null)[] = [];
  let lastSpoken = -1;
  input.lines.forEach((l, i) => {
    if (l.voice) lastSpoken = i;
  });
  input.lines.forEach((line, i) => {
    const explicit = line.shot !== undefined ? parseShot(line.shot) : null;
    if (explicit) {
      out.push({ ...explicit, on: explicit.on ?? speakerOf(line, input) ?? undefined, rule: "explicit" });
      return;
    }
    if (line.camera) {
      out.push(null);
      return;
    }
    const speaker = speakerOf(line, input);
    const feeler = feelerOf(line, input, speaker);
    const wide = R.wideLines.some((k) => line[k] !== undefined && line[k] !== null && line[k] !== 0);
    let shot: PlannedShot;
    if (line.lyrics) shot = grammar(g.song, null, "song", false);
    else if (wide) shot = grammar(g.establish, null, "wide-action", false);
    else if (i === 0 && input.newPlace) shot = grammar(g.establish, null, "establish", false);
    else if (input.closing && i === lastSpoken) shot = grammar(g.closing, speaker, "closing", hh);
    else if (!speaker && !feeler) shot = grammar(g.narrator, null, "narrator", false);
    else if ((line.emote && R.shockEmotes.includes(line.emote)) || (line.action && R.shockActions.includes(line.action)))
      shot = grammar(g.shock, feeler, "shock", hh);
    else if (line.emote && R.reactionEmotes.includes(line.emote))
      shot = feeler !== speaker ? grammar(g.reaction, feeler, "reaction", hh) : grammar(g.emphasis, feeler, "emphasis", hh);
    else if (!speaker) shot = grammar(g.narrator, null, "narrator", false);
    else shot = grammar(g.dialogue, speaker, "dialogue", hh);

    // continuity
    const prev = [...out].reverse().find((s): s is PlannedShot => s !== null) ?? null;
    if (prev && shot.rule !== "establish") {
      const moving = (s: PlannedShot) => s.move !== "static" && s.move !== "handheld";
      const endSize = (s: PlannedShot) => (s.move === "pull_out" || s.move === "zoom_out" ? s.to ?? stepSize(s.size, -2) : s.size);
      // never two pushes in a row on one face: the second holds where the first ended
      if (sameFrame(prev, shot) && moving(prev) && moving(shot) && (prev.move === shot.move || (prev.move.endsWith("_in") && shot.move.endsWith("_in")))) {
        shot = { ...shot, move: "static", size: endSize(prev), rule: `${shot.rule}+hold-after-move` };
      }
      // a line too short to read a new shot keeps the last one (a shock is the exception: the cut IS the joke)
      const short = (line.durationSec ?? Infinity) < R.minHoldSec;
      if (short && shot.rule !== "shock" && !moving(shot)) {
        shot = { ...prev, move: "static", size: endSize(prev), rule: `${shot.rule}+min-hold` };
      }
      // jump cut: the same subject, both still, sizes too close to read as a new shot → hold the previous framing
      if (sameFrame(prev, shot) && !moving(shot)) {
        const a = zoomOf(endSize(prev));
        const b = zoomOf(shot.size);
        if (a !== b && Math.max(a, b) / Math.min(a, b) < R.jumpCutRatio) {
          shot = { ...shot, size: endSize(prev), rule: `${shot.rule}+no-jump-cut` };
        }
      }
    }
    out.push(shot);
  });
  return out;
}
