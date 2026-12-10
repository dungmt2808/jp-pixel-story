/**
 * Keyframe & Duet Engine (the one keyframe core: the lessons import it, タヌ Studio and the episodes load its build labs/mascot-motion/mm_core.js):
 * - Named easing curves + CSS cubic-bezier([x1, y1, x2, y2])
 * - Per-channel interpolation (`interp: "channel"`) or legacy snapshot hold (`interp: "hold"`)
 * - Per-field easing overrides (`key.eases[field]`)
 * - Data-driven duet layer ordering (`"auto" | "AB" | "BA" | "splitA" | "splitB" | "wrapA" | "wrapB"`)
 */
import type {
  CubicBezierTuple,
  DuetLayerOrder,
  EaseName,
  EaseSpec,
  MascotActionFn,
  MascotAnchors,
  MascotDuet,
  MascotInstance,
  MascotKeyframe,
  MascotMotion,
  MascotPose,
  MotionPack,
} from "./types";

export const EASE: Record<EaseName, (k: number) => number> = {
  linear: (k) => k,
  in: (k) => k * k,
  out: (k) => 1 - (1 - k) * (1 - k),
  inOut: (k) => k * k * (3 - 2 * k),
  back: (k) => {
    const c = 1.7;
    return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
  },
  bounce: (k) => {
    const n = 7.5625;
    const d = 2.75;
    if (k < 1 / d) return n * k * k;
    if (k < 2 / d) {
      const t = k - 1.5 / d;
      return n * t * t + 0.75;
    }
    if (k < 2.5 / d) {
      const t = k - 2.25 / d;
      return n * t * t + 0.9375;
    }
    const t = k - 2.625 / d;
    return n * t * t + 0.984375;
  },
  step: () => 0,
};

const _bezierCache = new Map<string, (t: number) => number>();

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const key = `${x1},${y1},${x2},${y2}`;
  const cached = _bezierCache.get(key);
  if (cached) return cached;
  const ax = 3 * x1 - 3 * x2 + 1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1;
  const by = 3 * y2 - 6 * y1;
  const cy = 3 * y1;
  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;

  const fn = (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 6; i++) {
      const err = sampleX(u) - t;
      if (Math.abs(err) < 1e-5) return sampleY(u);
      const dx = sampleDX(u);
      if (Math.abs(dx) < 1e-6) break;
      u -= err / dx;
    }
    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 16; i++) {
      const x = sampleX(u);
      if (Math.abs(x - t) < 1e-5) break;
      if (t > x) lo = u;
      else hi = u;
      u = 0.5 * (lo + hi);
    }
    return sampleY(u);
  };
  _bezierCache.set(key, fn);
  return fn;
}

export function isBezierSpec(spec: unknown): spec is CubicBezierTuple {
  return (
    Array.isArray(spec) &&
    spec.length === 4 &&
    spec.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    spec[0] >= 0 &&
    spec[0] <= 1 &&
    spec[2] >= 0 &&
    spec[2] <= 1 &&
    spec[1] >= -2 &&
    spec[1] <= 3 &&
    spec[3] >= -2 &&
    spec[3] <= 3
  );
}

export function checkEaseSpec(spec: unknown): boolean {
  if (typeof spec === "string") return spec in EASE;
  return isBezierSpec(spec);
}

export function resolveEase(spec: unknown): (k: number) => number {
  if (typeof spec === "string" && spec in EASE) return EASE[spec as EaseName];
  if (isBezierSpec(spec)) return cubicBezier(spec[0], spec[1], spec[2], spec[3]);
  return EASE.inOut;
}

export const RANGE: Record<string, [number, number]> = {
  armL: [-1.2, 3.2],
  armR: [-1.2, 3.2],
  armFront: [0, 1],
  armLTurn: [0, 1],
  armMain: [0, 1],
  armRLen: [0.6, 2.8],
  armLLen: [0.6, 6],
  reachR: [0, 1],
  reachL: [0, 1],
  armRX: [-3, 4.5],
  armRY: [-3, 4],
  armRBend: [-1, 1],
  x: [-80, 80],
  gait: [0, 1],
  lean: [-0.8, 0.8],
  sq: [-0.3, 0.3],
  hop: [0, 30],
  headTilt: [-0.5, 0.5],
  headX: [-3, 3],
  headY: [-4, 4],
  legL: [-2, 5],
  legR: [-2, 5],
  footLx: [-5, 5],
  footRx: [-5, 5],
  tail: [-2, 2],
  leaf: [-1.5, 1.5],
  turn: [0, 1],
  lookX: [-1, 1],
  lookY: [-1, 1],
  blush: [0, 2],
  cheek: [0, 1.5],
  rodA: [-3.2, 1.2],
  rodBend: [0, 1.2],
  tears: [0, 1.5],
  worry: [0, 1],
};

export const EYES = ["dot", "blink", "happy", "closed", "wide", "squeeze", "sad", "spiral", "star", "teary"] as const;
export const MOUTHS = [
  "smile",
  "w",
  "open",
  "a",
  "e",
  "i",
  "o",
  "u",
  "flat",
  "wavy",
  "frown",
  "grin",
  "chomp",
  "chew",
  "small",
  "wail",
] as const;

// wrapA: A, then B, then A's front arm over B (a one-sided hug: A's other arm goes round B's back, under it)
export const DUET_LAYERS: readonly DuetLayerOrder[] = ["auto", "AB", "BA", "splitA", "splitB", "wrapA", "wrapB"];

export const FIELD_DOC: Record<string, string> = {
  armR: "near/right arm angle, rad (0 down, 1.57 forward, 3 straight up)",
  armL: "far/left arm angle, rad (same as armR)",
  armFront: '1 = far arm comes in front too (two-handed work)',
  armLTurn:
    "1 = the body turns toward its partner: the far shoulder comes to the front of the chest and the far arm reaches forward from it, full length (a hug)",
  armMain: '1 = far arm is the main one (set by "main")',
  armRLen: "right arm length x",
  armLLen: "left arm length x",
  reachR: "weight of the right hand on the contact point (duets)",
  reachL: "weight of the left hand on the contact point (duets)",
  armRX: "right shoulder shift x (px)",
  armRY: "right shoulder shift y (px)",
  armRBend: "right elbow bend",
  x: "duets: units walked toward the partner",
  gait: "duets: 1 = feet walk",
  lean: "body lean, rad (+ forward)",
  sq: "squash (+) / stretch (-)",
  hop: "jump height, px",
  headTilt: "head tilt, rad",
  headX: "head shift x",
  headY: "head shift y",
  legL: "left foot lift",
  legR: "right foot lift",
  footLx: "left foot x",
  footRx: "right foot x",
  tail: "tail swing",
  leaf: "leaf / tuft swing",
  turn: "0 = faces the viewer, 1 = faces its direction",
  lookX: "pupils x",
  lookY: "pupils y (-1 up)",
  blush: "cheek blush",
  cheek: "puffed cheeks",
  rodA: "fishing rod angle (prop)",
  rodBend: "rod bend (prop)",
  tears: "tears: 0.25 a pool on the lower lid, 0.7+ a stream down the cheek and falling drops, 1.2+ a wider stream",
  worry: "sad brows: 1 = the inner ends raised (sad / teary eyes always have them)",
};

export function playKeys(m: MascotMotion, t: number): Partial<MascotPose> {
  const T = m.loop ? ((t % m.dur) + m.dur) % m.dur : Math.max(0, Math.min(t, m.dur));
  if (m.interp === "channel" && m._channels) {
    const out: Partial<MascotPose> = {};
    for (const [f, ch] of Object.entries(m._channels)) {
      if (!ch.length) continue;
      if (T <= ch[0].t) {
        out[f] = ch[0].v as number | string;
        continue;
      }
      if (T >= ch[ch.length - 1].t) {
        out[f] = ch[ch.length - 1].v as number | string;
        continue;
      }
      let i = 0;
      while (i < ch.length - 2 && ch[i + 1].t <= T) i++;
      const a = ch[i];
      const b = ch[i + 1];
      const k = b.t > a.t ? Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t))) : 1;
      const e = resolveEase(b.ease)(k);
      out[f] =
        typeof a.v === "number" && typeof b.v === "number"
          ? a.v + (b.v - a.v) * e
          : k < 1
            ? (a.v as string)
            : (b.v as string);
    }
    return out;
  }

  const keys = m._filled ?? [];
  if (!keys.length) return {};
  let i = 0;
  while (i < keys.length - 2 && Number(keys[i + 1].t) <= T) i++;
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const ta = Number(a.t);
  const tb = Number(b.t);
  const k = tb > ta ? Math.max(0, Math.min(1, (T - ta) / (tb - ta))) : 1;
  const defaultEase = resolveEase(b.ease);
  const bEases = b.eases as Record<string, EaseSpec> | undefined;
  const out: Partial<MascotPose> = {};
  for (const f in a) {
    if (f === "t" || f === "ease" || f === "eases" || f === "emit") continue;
    const va = a[f];
    const vb = b[f];
    const e = bEases && bEases[f] != null ? resolveEase(bEases[f])(k) : defaultEase(k);
    out[f] =
      typeof va === "number" && typeof vb === "number"
        ? va + (vb - va) * e
        : k < 1
          ? (va as string)
          : (vb as string);
  }
  return out;
}

export function motionEvents(m: MascotMotion | undefined, t0: number, t1: number): string[] {
  if (!m) return [];
  const out: string[] = [];
  const wrap = (t: number) => (m.loop ? ((t % m.dur) + m.dur) % m.dur : t);
  const a = wrap(t0);
  const b = wrap(t1);
  for (const k of m.keys) {
    if (k.emit && (a <= b ? k.t > a && k.t <= b : k.t > a || k.t <= b)) out.push(k.emit);
  }
  return out;
}

/**
 * The names of a motion pack in an order where every `base` is defined before the motions built on it, so a
 * pack means the same whatever the order of its keys. `known(name)` says whether an action exists outside the
 * pack (code actions, an earlier pack). A missing base or a cycle is reported and its motions left out (with
 * the ones built on them) instead of stopping the whole pack. Same rules as labs `MM.packOrder`.
 */
export function packOrder(pack: MotionPack, known: (name: string) => boolean): { order: string[]; errors: string[] } {
  const items = Object.keys(pack || {}).filter((k) => !k.startsWith("_"));
  const inPack = new Set(items);
  const isDuet = (k: string) => !!(pack[k] && typeof pack[k] === "object" && "tracks" in (pack[k] as object));
  /** the pack entry a base name points at: a solo motion, or the duet behind "<duet>.A" */
  const entryOf = (b: string): string | null => {
    if (inPack.has(b) && !isDuet(b)) return b;
    const m = /^(.*)\.(A|B)$/.exec(b);
    if (m && inPack.has(m[1]) && isDuet(m[1])) return m[1];
    return null;
  };
  const order: string[] = [];
  const errors: string[] = [];
  const state: Record<string, "visiting" | "done" | "bad"> = {};
  const visit = (k: string, path: string[]): boolean => {
    if (state[k] === "done") return true;
    if (state[k] === "bad") return false;
    if (state[k] === "visiting") {
      const cyc = [...path.slice(path.indexOf(k)), k];
      errors.push(`${k}: base cycle ${cyc.join(" → ")}`);
      return false;
    }
    state[k] = "visiting";
    const base = (pack[k] as { base?: unknown }).base;
    let ok = true;
    if (typeof base === "string" && base) {
      const dep = entryOf(base);
      if (dep) {
        if (!visit(dep, [...path, k])) {
          ok = false;
          if (!errors.some((e) => e.startsWith(`${k}:`))) errors.push(`${k}: its base ${base} could not be loaded`);
        }
      } else if (!known(base)) {
        ok = false;
        errors.push(`${k}: unknown base ${base}`);
      }
    }
    state[k] = ok ? "done" : "bad";
    if (ok) order.push(k);
    return ok;
  };
  for (const k of items) visit(k, []);
  return { order, errors };
}

export class MotionRegistry {
  readonly builtinActions: Record<string, MascotActionFn>;
  readonly motions: Record<string, MascotMotion> = {};
  readonly duets: Record<string, MascotDuet> = {};
  readonly actions: Record<string, MascotActionFn> = {};
  private readonly applyReachHook?: (m: MascotInstance, target: [number, number], which: "R" | "L", maxLen?: number) => void;

  constructor(
    builtinActions: Record<string, MascotActionFn> = {},
    applyReachHook?: (m: MascotInstance, target: [number, number], which: "R" | "L", maxLen?: number) => void
  ) {
    this.builtinActions = { ...builtinActions };
    this.applyReachHook = applyReachHook;
    Object.assign(this.actions, this.builtinActions);
  }

  checkMotion(name: string, m: MascotMotion): string[] {
    const errs: string[] = [];
    if (!(m.dur > 0 && m.dur <= 20)) errs.push(`${name}: dur ${m.dur} not in (0, 20]`);
    if (m.interp != null && m.interp !== "hold" && m.interp !== "channel") {
      errs.push(`${name}: interp must be "hold" or "channel"`);
    }
    if (!Array.isArray(m.keys) || m.keys.length < 2) errs.push(`${name}: needs at least 2 keys`);
    let last = -1;
    for (const k of m.keys || []) {
      if (!(k.t >= 0 && k.t <= m.dur + 1e-6) || k.t < last) errs.push(`${name}: key t=${k.t} out of order / range`);
      last = k.t;
      for (const [f, v] of Object.entries(k)) {
        if (f === "t") continue;
        if (f === "ease") {
          if (!checkEaseSpec(v)) errs.push(`${name}: unknown ease ${JSON.stringify(v)}`);
          continue;
        }
        if (f === "eases") {
          if (!v || typeof v !== "object" || Array.isArray(v)) {
            errs.push(`${name}: eases must be an object`);
            continue;
          }
          for (const [ef, ev] of Object.entries(v)) {
            if (!RANGE[ef] && ef !== "eyes" && ef !== "mouth") errs.push(`${name}: eases.${ef} unknown field`);
            else if (!checkEaseSpec(ev)) errs.push(`${name}: eases.${ef} invalid ease ${JSON.stringify(ev)}`);
          }
          continue;
        }
        if (f === "eyes") {
          if (!EYES.includes(v as (typeof EYES)[number])) errs.push(`${name}: unknown eyes ${String(v)}`);
          continue;
        }
        if (f === "mouth") {
          if (!MOUTHS.includes(v as (typeof MOUTHS)[number])) errs.push(`${name}: unknown mouth ${String(v)}`);
          continue;
        }
        if (f === "emit") continue;
        const r = RANGE[f];
        if (!r) errs.push(`${name}: unknown field ${f}`);
        else if (typeof v !== "number" || !(v >= r[0] && v <= r[1])) errs.push(`${name}: ${f}=${String(v)} outside ${r}`);
      }
    }
    if (m.base && !this.actions[m.base] && !this.motions[m.base]) errs.push(`${name}: unknown base ${m.base}`);
    if (m.main && m.main !== "R" && m.main !== "L") errs.push(`${name}: main must be "R" or "L" (screen side)`);
    return errs;
  }

  defineMotion(name: string, m: MascotMotion): void {
    const errs = this.checkMotion(name, m);
    if (errs.length) throw new Error(errs[0]);
    const filled: Record<string, unknown>[] = [];
    let acc: Record<string, unknown> = {};
    for (const k of m.keys) {
      acc = { ...acc, ...k };
      filled.push({ ...acc, ease: k.ease, eases: k.eases, emit: k.emit });
    }
    for (const k of filled) {
      for (const f of Object.keys(acc)) {
        if (!(f in k) && f !== "ease" && f !== "eases" && f !== "emit") {
          const first = m.keys.find((q) => f in q);
          if (first) k[f] = first[f];
        }
      }
    }
    const compiled: MascotMotion = { ...m, _filled: filled };
    const channels: Record<string, { t: number; v: unknown; ease?: EaseSpec }[]> = {};
    for (const k of m.keys) {
      for (const [f, v] of Object.entries(k)) {
        if (f === "t" || f === "ease" || f === "eases" || f === "emit") continue;
        (channels[f] = channels[f] || []).push({ t: k.t, v, ease: k.eases?.[f] ?? k.ease });
      }
    }
    compiled._channels = channels;
    this.motions[name] = compiled;
    this.actions[name] = (t, mascot) => {
      const k = playKeys(compiled, t);
      const baseFn = compiled.base ? this.actions[compiled.base] : undefined;
      const out: Partial<MascotPose> = { ...(baseFn ? baseFn(t, mascot) : {}), ...k };
      if (compiled.main) out.armMain = (compiled.main === "R") === ((mascot.facing || 1) === 1) ? 0 : 1;
      if ((k.gait ?? 0) > 0 && this.actions.walk) {
        const w = this.actions.walk(t, mascot);
        const gait = k.gait ?? 0;
        for (const f of ["legL", "legR", "footLx", "footRx", "hop", "tail", "leaf"] as const) {
          if (w[f] != null) out[f] = Number(k[f] ?? 0) * (1 - gait) + Number(w[f]) * gait;
        }
      }
      return out;
    };
  }

  checkDuet(name: string, d: MascotDuet): string[] {
    const errs: string[] = [];
    if (!d.tracks || !d.tracks.A || !d.tracks.B) errs.push(`${name}: a duet needs tracks A and B`);
    if (d.sep != null && !(d.sep >= 5 && d.sep <= 120)) errs.push(`${name}: sep ${d.sep} not in [5, 120] (start distance, body units)`);
    if (d.layerOrder != null && !DUET_LAYERS.includes(d.layerOrder)) {
      errs.push(`${name}: layerOrder must be one of ${DUET_LAYERS.join(", ")}`);
    }
    // every track is checked, a stray one ("C") too: it is a mistake the author should see
    for (const role of Object.keys(d.tracks || {})) {
      const track = (d.tracks as Record<string, MascotMotion["keys"]>)[role];
      errs.push(
        ...this.checkMotion(`${name}.${role}`, {
          dur: d.dur,
          interp: d.interp,
          base: d.base,
          main: (d.main as Record<string, "R" | "L"> | undefined)?.[role],
          keys: track,
        })
      );
    }
    for (const [role, c] of Object.entries(d.contact || {})) {
      if (role !== "A" && role !== "B") {
        errs.push(`${name}: contact role ${role} (A or B)`);
        continue;
      }
      for (const [hand, v] of Object.entries(c || {})) {
        if (hand !== "R" && hand !== "L") errs.push(`${name}: contact.${role}.${hand} (R or L)`);
        else if (!Array.isArray(v) || v.length < 2 || v.length > 3 || v.some((n) => typeof n !== "number" || !(Math.abs(n) <= 40))) {
          errs.push(`${name}: contact.${role}.${hand} = [x, y, maxLen?] within ±40`);
        }
      }
    }
    return errs;
  }

  defineDuet(name: string, d: MascotDuet): void {
    const errs = this.checkDuet(name, d);
    if (errs.length) throw new Error(errs[0]);
    this.duets[name] = d;
    for (const role of ["A", "B"] as const) {
      this.defineMotion(`${name}.${role}`, {
        dur: d.dur,
        interp: d.interp,
        base: d.base,
        main: d.main?.[role],
        keys: d.tracks[role],
      });
    }
  }

  unregister(name: string): void {
    delete this.motions[name];
    delete this.duets[name];
    if (!(name in this.builtinActions)) delete this.actions[name];
    for (const role of ["A", "B"] as const) {
      const sub = `${name}.${role}`;
      delete this.motions[sub];
      if (!(sub in this.builtinActions)) delete this.actions[sub];
    }
  }

  clear(keepPrefix = "__"): void {
    const names = new Set([...Object.keys(this.motions), ...Object.keys(this.duets)]);
    for (const k of names) {
      if (keepPrefix && k.startsWith(keepPrefix)) continue;
      this.unregister(k.replace(/\.[AB]$/, ""));
    }
  }

  /**
   * Define every motion / duet of a pack, bases first (packOrder). Never throws: a broken entry is left out and
   * reported (console + the returned list), so one bad motion cannot take the page down.
   */
  loadPack(pack: MotionPack): string[] {
    const { order, errors } = packOrder(pack, (n) => !!this.actions[n]);
    for (const k of order) {
      const item = pack[k];
      try {
        if (item && typeof item === "object" && "tracks" in item && item.tracks) this.defineDuet(k, item as MascotDuet);
        else this.defineMotion(k, item as MascotMotion);
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (errors.length && typeof console !== "undefined") console.warn(`mascot motions left out:\n${errors.join("\n")}`);
    return errors;
  }

  getAction(name: string): MascotActionFn | undefined {
    return this.actions[name];
  }

  getMotion(name: string): MascotMotion | undefined {
    return this.motions[name];
  }

  getDuet(name: string): MascotDuet | undefined {
    return this.duets[name];
  }

  duetPlace(m: MascotInstance): void {
    if (m.baseX == null || m.dir == null) return;
    const nx = m.baseX + m.dir * (m.pose.x ?? 0) * m.s;
    m.dist += Math.abs(nx - m.x) / m.s;
    m.x = nx;
  }

  duetContact(name: string, A: MascotInstance, B: MascotInstance): void {
    const d = this.duets[name];
    if (!d || !d.contact) return;
    const pairs: [ "A" | "B", MascotInstance, MascotInstance ][] = [
      ["A", A, B],
      ["B", B, A],
    ];
    for (const [role, m, o] of pairs) {
      const c = d.contact[role];
      if (!c) continue;
      for (const hand of ["R", "L"] as const) {
        const spec = c[hand];
        if (!spec) continue;
        const [lx, ly, maxLen] = spec;
        const T: [number, number] = [o.x + lx * o.s * (o.facing || 1), o.y + (ly + (o.def.hugLift ?? 0)) * o.s];
        if (hand === "L" && m.def.wingReach) {
          const w = Math.max(0, Math.min(1, m.pose.reachL ?? 0));
          const aL = m.pose.armL ?? 0;
          if (w > 0.02) {
            const defX = -9.4 - aL * 0.8;
            const defY = -7.6 - aL * 2.4;
            const tx = ((T[0] - m.x) / m.s) * (m.facing || 1);
            const ty = (T[1] - m.y) / m.s;
            m.pose.wingLX = defX + (tx - defX) * w;
            m.pose.wingLY = defY + (ty - defY) * w;
          } else {
            delete m.pose.wingLX;
            delete m.pose.wingLY;
          }
        } else if (this.applyReachHook) {
          this.applyReachHook(m, T, hand, maxLen);
        }
      }
    }
  }

  drawDuet(
    A: MascotInstance,
    B: MascotInstance,
    draw: (m: MascotInstance, extra?: { only?: "armN"; skip?: "armN" }) => MascotAnchors | void,
    duetNameOrOrder?: string
  ): void {
    const d = duetNameOrOrder ? this.duets[duetNameOrOrder] : undefined;
    const mode: DuetLayerOrder = d
      ? (d.layerOrder ?? "auto")
      : DUET_LAYERS.includes(duetNameOrOrder as DuetLayerOrder)
        ? (duetNameOrOrder as DuetLayerOrder)
        : "auto";
    if (mode === "AB") {
      draw(A);
      draw(B);
      return;
    }
    if (mode === "BA") {
      draw(B);
      draw(A);
      return;
    }
    const splitA = () => {
      draw(B, { only: "armN" });
      draw(A, { skip: "armN" });
      draw(B, { skip: "armN" });
      draw(A, { only: "armN" });
    };
    const splitB = () => {
      draw(A, { only: "armN" });
      draw(B, { skip: "armN" });
      draw(A, { skip: "armN" });
      draw(B, { only: "armN" });
    };
    if (mode === "wrapA") {
      draw(A, { skip: "armN" });
      draw(B);
      draw(A, { only: "armN" });
      return;
    }
    if (mode === "wrapB") {
      draw(B, { skip: "armN" });
      draw(A);
      draw(B, { only: "armN" });
      return;
    }
    if (mode === "splitA") {
      splitA();
      return;
    }
    if (mode === "splitB") {
      splitB();
      return;
    }
    const aReaches = (A.pose.reachR ?? 0) > 0.3 || ((A.pose.reachL ?? 0) > 0.3 && (A.pose.armMain ?? 0) > 0.5);
    const bReaches = (B.pose.reachR ?? 0) > 0.3 || ((B.pose.reachL ?? 0) > 0.3 && (B.pose.armMain ?? 0) > 0.5);
    if (aReaches) splitA();
    else if (bReaches) splitB();
    else {
      draw(A);
      draw(B);
    }
  }
}

export const checkMotion = (name: string, m: MascotMotion, reg?: MotionRegistry): string[] =>
  (reg ?? new MotionRegistry()).checkMotion(name, m);

export const checkDuet = (name: string, d: MascotDuet, reg?: MotionRegistry): string[] =>
  (reg ?? new MotionRegistry()).checkDuet(name, d);
