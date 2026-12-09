/**
 * Procedural pixel mascots — fixed cast + customizable guests rasterized cleanly onto the 320x200 frame
 * with consistent 1-2 px outlines, 2-bone arm IK, secondary springs, lip-sync, costumes, and a 128-entry
 * pose-hash LRU raster cache.
 */
import { MotionRegistry } from "./keyframes";
import { installMascotPacks } from "./sharedPack";
import type {
  BipedGuestSpec,
  BirdGuestSpec,
  BuiltMascotGeometry,
  CharacterPack,
  DrawMascotOptions,
  EyeMode,
  FeatureShape,
  GuestSpec,
  MascotActionFn,
  MascotAnchors,
  MascotContext2D,
  MascotDef,
  MascotInstance,
  MascotLipMark,
  MascotLipTimeline,
  MascotPose,
  MouthMode,
  PartShape,
  RasterCacheStats,
} from "./types";

export const BUILTIN_MASCOT_KEYS = ["tanu", "piyo", "daifuku", "neko", "tsuru"] as const;
export const MASCOT_COSTUME_KEYS = ["ojiisan", "ojiisan+kasa", "obaasan", "musume"] as const;
export const OUTLINE = "#3a2620";
export const SHOULDER: readonly [number, number] = [7.6, -12.2];
/**
 * `armLTurn` (0..1, a hug): the body turns toward where it faces, so the far shoulder comes round to the front of the
 * chest (SHOULDER_TURNED, under the chin) and the far arm swings forward with it, the same length as ever (armL is
 * then its angle like the near arm's). The turn and the swing happen behind the body (0..0.5); from 0.5 the arm is in
 * front, already reaching where it points. It never leaves its shoulder.
 */
export const SHOULDER_TURNED: readonly [number, number] = [2.4, -11.8];
export const RASTER_CACHE_MAX = 128;

export const DEFAULT_COLORS: Record<string, string> = {
  tan: "#d9a066",
  tanD: "#b27a45",
  tanL: "#ecbf88",
  brown: "#7a4a2c",
  brownD: "#5c3520",
  cream: "#fbe9c8",
  creamD: "#e8cc9f",
  mask: "#a96d3e",
  yel: "#ffe170",
  yelD: "#f2b43c",
  yelL: "#fff3b0",
  org: "#f7943c",
  orgD: "#d96b22",
  mochi: "#fffaf4",
  mochiD: "#f1d2cc",
  red: "#ff5a6e",
  redD: "#d63a52",
  leaf: "#68c04c",
  leafD: "#3e8d3a",
  pink: "#f59aa5",
  mouth: "#6e2430",
  tongue: "#f07c8c",
  white: "#ffffff",
  eye: "#2a1a14",
  tear: "#7cc8ff",
  tearD: "#3c8fe0",
};

export const PALETTE_GROUPS: Record<string, string[]> = {
  tanu: ["tan", "tanD", "tanL", "brown", "brownD", "cream", "creamD", "mask", "leaf", "leafD"],
  piyo: ["yel", "yelD", "yelL", "org", "orgD"],
  daifuku: ["mochi", "mochiD", "red", "redD", "leaf", "leafD"],
  face: ["eye", "white", "pink", "mouth", "tongue", "tear", "tearD"],
};

export const GUEST_SCHEMA = {
  biped: {
    ears: ["round", "pointy", "long", "eyes", "none"],
    tail: ["bushy", "curl", "none"],
    flags: ["whiskers", "stripes"],
    accessory: "bowtie",
    colors: ["fur", "furD", "furL", "belly", "bellyD", "dark", "darkD", "ear", "nose", "paw"],
    optional: ["ear", "nose", "paw"],
  },
  bird: {
    colors: ["body", "bodyD", "tail", "tip", "neck", "crown", "beak", "beakD", "leg"],
    optional: [] as string[],
  },
} as const;

export const BASE_POSE: MascotPose = {
  sq: 0,
  lean: 0,
  hop: 0,
  roll: 0,
  headX: 0,
  headY: 0,
  headTilt: 0,
  armL: 0,
  armR: 0,
  armFront: 0,
  legL: 0,
  legR: 0,
  footLx: 0,
  footRx: 0,
  tail: 0,
  leaf: 0,
  turn: 1,
  lookX: 0,
  lookY: 0,
  blush: 1,
  cheek: 0,
  eyes: "dot",
  mouth: "smile",
  tears: 0,
  worry: 0,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothStep = (v: number) => {
  const k = clamp01(v);
  return k * k * (3 - 2 * k);
};

// ------------------------------------------------------------------------------------ shapes
interface EllipseGeom {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
  flat?: boolean;
}
interface CapsuleGeom {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
}
type PolyGeom = [number, number][];

function inEllipse(x: number, y: number, g: EllipseGeom): boolean {
  let dx = x - g.cx;
  let dy = y - g.cy;
  if (g.rot) {
    const c = Math.cos(g.rot);
    const s = Math.sin(g.rot);
    const ndx = dx * c + dy * s;
    dy = -dx * s + dy * c;
    dx = ndx;
  }
  const nx = dx / g.rx;
  const ny = dy / g.ry;
  if (g.flat && ny > 0) return Math.pow(Math.abs(nx), 2.6) + Math.pow(ny, 2.6) <= 1;
  return nx * nx + ny * ny <= 1;
}

function inCapsule(x: number, y: number, g: CapsuleGeom): boolean {
  const vx = g.x2 - g.x1;
  const vy = g.y2 - g.y1;
  const L = vx * vx + vy * vy || 1e-9;
  let t = ((x - g.x1) * vx + (y - g.y1) * vy) / L;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = x - (g.x1 + vx * t);
  const dy = y - (g.y1 + vy * t);
  return dx * dx + dy * dy <= g.r * g.r;
}

function inPoly(x: number, y: number, pts: PolyGeom): boolean {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

function inside(p: PartShape, x: number, y: number): boolean {
  if (p.clipY != null && y > p.clipY) return false;
  if (p.clipTop != null && y < p.clipTop) return false;
  if (p.type === "e") return inEllipse(x, y, p.g as EllipseGeom);
  if (p.type === "c") return inCapsule(x, y, p.g as CapsuleGeom);
  return inPoly(x, y, p.g as PolyGeom);
}

/** A box no point inside the part can leave (the raster loop skips parts whose box misses the pixel: same
 *  pixels, far fewer shape tests). A rotated or "flat" (superellipse) ellipse reaches its rx x ry corners. */
function hitBox(p: PartShape): [number, number, number, number] {
  if (p.type === "e") {
    const g = p.g as EllipseGeom;
    const r = g.rot || g.flat ? Math.hypot(g.rx, g.ry) : Math.max(g.rx, g.ry);
    return [g.cx - r - 1e-6, g.cy - r - 1e-6, g.cx + r + 1e-6, g.cy + r + 1e-6];
  }
  const e = extent(p);
  return [e[0] - 1e-6, e[1] - 1e-6, e[2] + 1e-6, e[3] + 1e-6];
}

function extent(p: PartShape): [number, number, number, number] {
  if (p.type === "e") {
    const g = p.g as EllipseGeom;
    const r = Math.max(g.rx, g.ry);
    return [g.cx - r, g.cy - r, g.cx + r, g.cy + r];
  }
  if (p.type === "c") {
    const g = p.g as CapsuleGeom;
    return [Math.min(g.x1, g.x2) - g.r, Math.min(g.y1, g.y2) - g.r, Math.max(g.x1, g.x2) + g.r, Math.max(g.y1, g.y2) + g.r];
  }
  const pts = p.g as PolyGeom;
  let a: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9];
  for (const [x, y] of pts) a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)];
  return a;
}

const E = (
  z: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: string,
  shade: string,
  o: { rot?: number; flat?: boolean; ol?: boolean; sd?: number; clipY?: number; clipTop?: number; hl?: string; tag?: string } = {}
): PartShape => ({
  type: "e",
  z,
  g: { cx, cy, rx, ry, rot: o.rot || 0, flat: o.flat },
  fill,
  shade,
  ol: o.ol !== false,
  sd: o.sd,
  clipY: o.clipY,
  clipTop: o.clipTop,
  hl: o.hl,
  tag: o.tag,
});

const K = (
  z: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number,
  fill: string,
  shade: string,
  o: { ol?: boolean; sd?: number; tag?: string } = {}
): PartShape => ({
  type: "c",
  z,
  g: { x1, y1, x2, y2, r },
  fill,
  shade,
  ol: o.ol !== false,
  sd: o.sd,
  tag: o.tag,
});

const P = (
  z: number,
  pts: PolyGeom,
  fill: string,
  shade: string,
  o: { ol?: boolean; sd?: number } = {}
): PartShape => ({
  type: "p",
  z,
  g: pts,
  fill,
  shade,
  ol: o.ol !== false,
  sd: o.sd,
});

type HeadXf = ((x: number, y: number) => [number, number]) & { rot: number };

function headXf(pose: MascotPose, neck: [number, number]): HeadXf {
  const a = pose.headTilt || 0;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const ox = pose.headX || 0;
  const oy = pose.headY || 0;
  const f = ((x: number, y: number): [number, number] => {
    const dx = x - neck[0];
    const dy = y - neck[1];
    return [neck[0] + dx * c - dy * s + ox, neck[1] + dx * s + dy * c + oy];
  }) as HeadXf;
  f.rot = a;
  return f;
}

function eH(
  f: HeadXf,
  z: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: string,
  shade: string,
  o: { rot?: number; flat?: boolean; ol?: boolean; sd?: number; clipY?: number; clipTop?: number; hl?: string; tag?: string } = {}
): PartShape {
  const [x, y] = f(cx, cy);
  return E(z, x, y, rx, ry, fill, shade, { ...o, rot: (o.rot || 0) + f.rot });
}

function arm(sh: readonly [number, number], a: number, len: number, side: number): [number, number] {
  const th = (0.35 + a) * side;
  return [sh[0] + Math.sin(th) * len, sh[1] + Math.cos(th) * len];
}

/** Analytic 2-bone IK solver: returns `{ elbow, hand }` in local coordinates; +bendSign bends downward. */
export function solveTwoBoneIK(
  sh: readonly [number, number],
  target: readonly [number, number],
  l1: number,
  l2: number,
  bendSign = 1
): { elbow: [number, number]; hand: [number, number] } {
  const vx = target[0] - sh[0];
  const vy = target[1] - sh[1];
  const rawD = Math.hypot(vx, vy);
  const minD = Math.abs(l1 - l2) + 1e-4;
  const maxD = l1 + l2 - 1e-4;
  if (rawD < 1e-6) {
    return {
      elbow: [sh[0], sh[1] + l1 * (bendSign >= 0 ? 1 : -1)],
      hand: [sh[0] + Math.max(0, l1 - l2), sh[1]],
    };
  }
  const nx = vx / rawD;
  const ny = vy / rawD;
  const d = Math.max(minD, Math.min(maxD, rawD));
  const hand: [number, number] =
    rawD > l1 + l2 ? [sh[0] + nx * (l1 + l2), sh[1] + ny * (l1 + l2)] : [target[0], target[1]];
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  let px = -ny;
  let py = nx;
  if (py < 0) {
    px = -px;
    py = -py;
  }
  const sgn = bendSign >= 0 ? 1 : -1;
  const elbow: [number, number] = [sh[0] + nx * a + px * h * sgn, sh[1] + ny * a + py * h * sgn];
  return { elbow, hand };
}

/**
 * The near arm's duet layer: tag armN (drawn over the partner) unless armMain hands that role to the far arm, or the
 * body is turned for a hug (armLTurn): then it stays in front of its own body but under the partner (round its back).
 */
export const nearTag = (p: MascotPose): "armN" | undefined =>
  (p.armMain || 0) > 0.5 || (p.armLTurn || 0) > 0 ? undefined : "armN";

function nearArmParts(
  sh: [number, number],
  h: [number, number],
  p: MascotPose,
  r: number,
  fill: string,
  shade: string,
  paw?: [string, string]
): PartShape[] {
  const bend = p.armRBend || 0;
  const out: PartShape[] = [];
  const support = (p.armMain || 0) > 0.5;
  const z0 = support ? 1.1 : 10;
  const tg = nearTag(p);
  if (paw) out.push(E(z0 + 0.06, h[0], h[1], r * 1.08, r * 1.0, paw[0], paw[1], { tag: tg }));
  if (Math.abs(bend) < 0.05) {
    out.push(K(z0, sh[0], sh[1], h[0], h[1], r, fill, shade, { tag: tg }));
  } else {
    const L = Math.hypot(h[0] - sh[0], h[1] - sh[1]) || 1;
    const seg = Math.max(L * 0.5, 2.8) * (1 + Math.min(0.45, Math.abs(bend) * 0.35));
    const { elbow: e } = solveTwoBoneIK(sh, h, seg, seg, bend >= 0 ? 1 : -1);
    out.push(K(z0, sh[0], sh[1], e[0], e[1], r, fill, shade, { tag: tg }));
    out.push(K(z0 + 0.02, e[0], e[1], h[0], h[1], r * 0.95, fill, shade, { tag: tg }));
    if (!paw) out.push(E(z0 + 0.04, h[0], h[1], r * 1.15, r * 1.05, fill, shade, { tag: tg }));
  }
  return out;
}

function farArm(p: MascotPose): { shF: [number, number]; hF: [number, number]; fz: number; ftag?: string } {
  const sh0: [number, number] = [-SHOULDER[0], SHOULDER[1]];
  const k = p.armLLen || 1;
  const turn = Math.max(0, Math.min(1, p.armLTurn || 0));
  if (turn > 0) {
    const a = p.armL || 0;
    const ST = SHOULDER_TURNED;
    const v = Math.min(1, turn * 2);
    const sh: [number, number] = [sh0[0] + (ST[0] - sh0[0]) * v, sh0[1] + (ST[1] - sh0[1]) * v];
    const th = (0.35 + a) * (2 * v - 1);
    const front = turn > 0.5;
    const main = (p.armMain || 0) > 0.5;
    // in front it is the arm drawn over the partner (tag armN); the near arm then stays under the partner
    return {
      shF: sh,
      hF: [sh[0] + Math.sin(th) * 5.2 * k, sh[1] + Math.cos(th) * 5.2 * k],
      fz: main || front ? 9.9 : 1,
      ftag: main || front ? "armN" : undefined,
    };
  }
  const fr = Math.max(0, Math.min(1, p.armFront || 0));
  const a = p.armL || 0;
  const sh1: [number, number] = [-2.2, SHOULDER[1] + 0.6];
  const h0 = arm(sh0, a, 5.2 * k, -1);
  const h1 = arm(sh1, a * 0.9, 5.0 * k, 1);
  const L = (u: number, v: number) => u + (v - u) * fr;
  const main = (p.armMain || 0) > 0.5;
  return {
    shF: [L(sh0[0], sh1[0]), L(sh0[1], sh1[1])],
    hF: [L(h0[0], h1[0] - 3), L(h0[1], h1[1])],
    fz: main || fr > 0.5 ? 9.9 : 1,
    ftag: main ? "armN" : undefined,
  };
}

// ------------------------------------------------------------------------------------ wardrobe
const W = {
  navy: "#3d4a78",
  navyD: "#2c3660",
  white: "#fbfbf6",
  whiteD: "#dcdcd2",
  straw: "#d9b56a",
  strawD: "#b08a46",
  obi: "#8a5a34",
  purple: "#8b6db8",
  purpleD: "#6a4f94",
  apron: "#f4efe2",
  apronD: "#ddd5c2",
  red: "#d9445a",
  redD: "#a83246",
  gold: "#f2c14e",
  goldD: "#cf9a2a",
  pinkF: "#ff9fc0",
  sash: "#e9d8b0",
};

type CostumeGeo = NonNullable<BuiltMascotGeometry["geo"]>;
type CostumeFn = (
  key: string,
  g: CostumeGeo,
  p: MascotPose,
  o?: { kasa?: boolean },
  plan?: string
) => { parts: PartShape[]; feats: FeatureShape[] };
type CostumeOut = { parts: PartShape[]; feats: FeatureShape[] };
type Pt = [number, number];

// Each costume was drawn for one body (おじいさん on タヌ, おばあさん on ダイフク, むすめ on ピヨ: タヌ劇場) and is drawn
// exactly so on it and on the bodies it already fitted. On another body plan (`plan`: the wearer's skeleton) it is
// fitted to that body's landmarks (labs/mascot-motion/mascots.js FIT, pixel-identical: mascot_parity.test.mjs).
const FIT: Record<string, { body: [number, number, number, number]; top: number; dress: number; mouth: number; hatZ: number; flat: boolean }> = {
  wing: { body: [0, -11.5, 11.2, 10.6], top: -22.1, dress: -9.2, mouth: -11.4, hatZ: 6.45, flat: false },
  nub: { body: [0, -10.5, 13.4, 10.6], top: -21.1, dress: -6.6, mouth: -8.1, hatZ: 3.95, flat: true },
};
/** the kasa on a head whose top is `top` and half width `half` (タヌ: -33.6, 12.6), centred at head-local x `hx` */
function kasaOn(f: CostumeGeo["f"], top: number, half: number, hx: number, z: number): PartShape[] {
  const k = half / 12.6;
  const brim = top + 2.1 * Math.min(1, k * 1.6);
  return [
    P(z, [f(hx, brim - 11 * k), f(hx - 17 * k, brim), f(hx + 17 * k, brim)], W.straw, W.strawD),
    K(z + 0.01, ...f(hx - 15 * k, brim - 0.2 * k), ...f(hx + 15 * k, brim - 0.2 * k), 0.8, W.strawD, W.strawD),
  ];
}
/** the half width of an upright ellipse body [cx, cy, rx, ry] at height y */
const chord = ([, cy, rx, ry]: [number, number, number, number], y: number): number =>
  rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));
function fittedOjiisan(g: CostumeGeo, o: { kasa?: boolean }, plan: string): CostumeOut {
  const parts: PartShape[] = [];
  const feats: FeatureShape[] = [];
  const { f } = g;
  const fx = g.fx || 0;
  if (plan === "bird") {
    // a crane: the jacket on its body (legs free), the collar at the neck, a small beard under the beak
    parts.push(E(3.3, 0, -23, 9.5, 6.7, W.navy, W.navyD, { rot: -0.12 }));
    parts.push(P(3.35, [[3.4, -28.2], [7.2, -27.6], [5.0, -24.4]], W.sash, W.sash));
    parts.push(K(3.4, -7.8, -21.0, 8.2, -22.8, 1.3, W.obi, W.obi));
    const [bx, by] = f(11.4, -37.0);
    parts.push(E(5.45, bx, by, 2.2, 1.5, W.white, W.whiteD, { rot: f.rot }));
    parts.push(P(5.46, [f(10.2, -36.6), f(11.6, -34.4), f(12.8, -36.6)], W.white, W.whiteD));
    for (const [ex, ey] of g.eyes || []) {
      const [x, y] = f(ex, ey - 1.7);
      parts.push(E(5.5, x, y, 1.5, 0.6, W.white, W.white, { ol: false, rot: f.rot }));
    }
    if (o.kasa) parts.push(...kasaOn(f, -41.9, 5.3, 9.4, 5.6));
    return { parts, feats };
  }
  // ピヨ / ダイフク: a round body is its own head — the jacket covers it below the face
  const F = FIT[plan] || FIT.wing;
  const B = F.body;
  parts.push(E(4.2, B[0], B[1], B[2] + 0.25, B[3] + 0.25, W.navy, W.navyD, { clipTop: F.dress, flat: F.flat }));
  parts.push(P(4.3, [[-2.8 + fx, F.dress], [2.8 + fx, F.dress], [fx, F.dress + 3.4]], W.sash, W.sash));
  const oy = F.dress + (B[1] + B[3] - F.dress) * 0.5;
  const ow = chord(B, oy) - 0.3;
  parts.push(K(4.4, -ow, oy, ow, oy, 1.5, W.obi, W.obi));
  const mx = fx * 1.2;
  const [bx, by] = f(mx, F.mouth + 2.6);
  parts.push(E(7.9, bx, by, 4.2, 3.0, W.white, W.whiteD, { rot: f.rot }));
  parts.push(P(7.95, [f(mx - 2.3, F.mouth + 3.5), f(mx + 0.3, F.mouth + 6.8), f(mx + 2.3, F.mouth + 3.5)], W.white, W.whiteD));
  for (const [ex, ey] of g.eyes || []) {
    const [x, y] = f(ex, ey - 3.1);
    parts.push(E(7.6, x, y, 2.5, 1.05, W.white, W.white, { ol: false, rot: f.rot }));
  }
  if (o.kasa) parts.push(...kasaOn(f, F.top, B[2], 0, F.hatZ));
  return { parts, feats };
}
function fittedObaasan(g: CostumeGeo, plan: string): CostumeOut {
  const parts: PartShape[] = [];
  const feats: FeatureShape[] = [];
  const { f } = g;
  const eyes = g.eyes || [];
  if (plan === "bird") {
    // a tenugui over the crane's small head (the crown under it), glasses round its eye, an apron on its front
    const [cx, cy] = f(9.3, -41.2);
    parts.push(E(5.6, cx, cy, 4.2, 2.5, W.purple, W.purpleD, { clipY: cy + 1.0, rot: f.rot }));
    const [kx, ky] = f(5.6, -40.6);
    parts.push(E(5.65, kx, ky, 1.2, 0.9, W.purple, W.purpleD));
    parts.push(E(5.65, kx - 1.1, ky + 0.9, 0.8, 1.1, W.purple, W.purpleD, { rot: 0.5 }));
    const dots: Pt[] = [
      [7.6, -42.0],
      [10.4, -42.6],
      [11.8, -41.2],
    ];
    feats.push({ t: "dots", pts: dots.map(([a, b]) => f(a, b)), color: "#e8dcf6" });
    parts.push(E(3.4, 1.2, -19.8, 6.2, 3.4, W.apron, W.apronD, { clipTop: -21.6 }));
    for (const [ex, ey] of eyes) feats.push({ t: "ring", x: ex, y: ey, r: 1.7, f });
    return { parts, feats };
  }
  // biped (タヌ, guests): the headscarf on the head — over the ears, under the leaf — and the apron over the belly
  const sy = -28.1;
  const [cx, cy] = f(0, sy);
  parts.push(E(6.4, cx, cy, 12.8, 7.2, W.purple, W.purpleD, { clipY: cy + 2.2, rot: f.rot }));
  const [kx, ky] = f(-12.0, sy + 3.4);
  parts.push(E(6.45, kx, ky, 2.3, 1.7, W.purple, W.purpleD));
  parts.push(E(6.45, kx - 2.2, ky + 1.6, 1.4, 2.0, W.purple, W.purpleD, { rot: 0.5 }));
  const dots: Pt[] = [
    [-6, -17.5],
    [-1, -19.5],
    [5, -18],
    [9, -15.5],
    [-9.5, -14.8],
    [2, -15.2],
  ];
  feats.push({ t: "dots", pts: dots.map(([a, b]) => f(a * 0.94, b - 12.5)), color: "#e8dcf6" });
  parts.push(E(4.05, 1.0 * g.t, -5.4, 8.6, 5.2, W.apron, W.apronD, { clipTop: -9.5 }));
  for (const [ex, ey] of eyes) feats.push({ t: "ring", x: ex, y: ey, r: 2.6, f });
  if (eyes.length >= 2) {
    feats.push({
      t: "lines",
      pts: [
        [eyes[0][0] + 2.6, eyes[0][1]],
        [eyes[1][0] - 2.6, eyes[1][1]],
      ],
      f,
    });
  }
  return { parts, feats };
}
function birdMusume(g: CostumeGeo): CostumeOut {
  const parts: PartShape[] = [];
  const feats: FeatureShape[] = [];
  const { f } = g;
  // the kimono on the crane's body (legs free), the collar at the neck, the flower by its red crown
  parts.push(E(3.3, 0.2, -22.6, 9.5, 6.6, W.red, W.redD, { rot: -0.12, clipTop: -24.2 }));
  parts.push(P(3.35, [[3.0, -25.6], [7.0, -26.2], [5.2, -22.6]], W.white, W.whiteD));
  parts.push(P(3.36, [[4.0, -25.7], [6.2, -26.0], [5.2, -24.0]], W.red, W.redD));
  parts.push(K(3.4, -7.6, -20.9, 8.4, -22.8, 1.4, W.gold, W.goldD));
  const [hx, hy] = f(7.6, -42.4);
  parts.push(E(5.3, hx, hy, 1.7, 1.5, W.pinkF, "#e87aa0"));
  parts.push(E(5.35, hx, hy, 0.6, 0.6, W.gold, W.gold, { ol: false }));
  return { parts, feats };
}

export const COSTUMES: Record<string, CostumeFn> = {
  ojiisan(_key, g, p, o = {}, plan = "biped") {
    if (plan !== "biped") return fittedOjiisan(g, o, plan);
    const parts: PartShape[] = [];
    const feats: FeatureShape[] = [];
    const { f } = g;
    const fx = g.fx || 0;
    parts.push(E(4.2, 0, -10, 10.25, 9.25, W.navy, W.navyD));
    parts.push(
      P(
        4.3,
        [
          [-3.4 + fx, -18.5],
          [3.4 + fx, -18.5],
          [fx, -9.5],
        ],
        W.sash,
        W.sash
      )
    );
    parts.push(K(4.4, -9.6, -6.4, 9.6, -6.4, 1.5, W.obi, W.obi));
    const sl = (sh: [number, number], h: [number, number], k: number): [number, number, number, number] => [
      sh[0],
      sh[1],
      sh[0] + (h[0] - sh[0]) * k,
      sh[1] + (h[1] - sh[1]) * k,
    ];
    const farMain = (p.armMain || 0) > 0.5;
    // the sleeves are on the arms' layers (a hug turns them: see nearTag / farArm)
    if (g.shF && g.hF) {
      parts.push(K((g.fz || 1) + 0.05, ...sl(g.shF, g.hF, 0.62), 2.7, W.navy, W.navyD, { tag: g.ftag }));
    }
    if (g.shN && g.hN) {
      parts.push(K(farMain ? 1.15 : 10.05, ...sl(g.shN, g.hN, 0.62), 2.7, W.navy, W.navyD, { tag: nearTag(p) }));
    }
    const [bx, by] = f(fx * 1.2, -15.2);
    parts.push(E(8.6, bx, by, 5.4, 3.9, W.white, W.whiteD, { rot: f.rot }));
    parts.push(P(8.65, [f(fx * 1.2 - 3, -14), f(fx * 1.2 + 0.4, -9.6), f(fx * 1.2 + 3, -14)], W.white, W.whiteD));
    for (const [ex, ey] of g.eyes || []) {
      const [x, y] = f(ex, ey - 3.1);
      parts.push(E(7.6, x, y, 2.5, 1.05, W.white, W.white, { ol: false, rot: f.rot }));
    }
    if (o.kasa) {
      parts.push(P(6.45, [f(0, -42.5), f(-17, -31.5), f(17, -31.5)], W.straw, W.strawD));
      parts.push(K(6.46, ...f(-15, -31.7), ...f(15, -31.7), 0.8, W.strawD, W.strawD));
    }
    return { parts, feats };
  },
  obaasan(_key, g, _p, _o = {}, plan = "nub") {
    if (plan === "biped" || plan === "bird") return fittedObaasan(g, plan);
    const parts: PartShape[] = [];
    const feats: FeatureShape[] = [];
    const { f } = g;
    const [cx, cy] = f(0, -15.6);
    parts.push(E(4.5, cx, cy, 13.6, 7.2, W.purple, W.purpleD, { clipY: cy + 2.2, rot: f.rot }));
    const [kx, ky] = f(-12.6, -12.2);
    parts.push(E(4.6, kx, ky, 2.3, 1.7, W.purple, W.purpleD));
    parts.push(E(4.6, kx - 2.2, ky + 1.6, 1.4, 2.0, W.purple, W.purpleD, { rot: 0.5 }));
    feats.push({
      t: "dots",
      pts: [
        [-6, -17.5],
        [-1, -19.5],
        [5, -18],
        [9, -15.5],
        [-9.5, -14.8],
        [2, -15.2],
      ].map(([a, b]) => f(a, b)),
      color: "#e8dcf6",
    });
    parts.push(E(3.6, 1.0 * g.t, -5.4, 8.6, 5.2, W.apron, W.apronD, { clipTop: -9.5 }));
    const eyes = g.eyes || [];
    for (const [ex, ey] of eyes) feats.push({ t: "ring", x: ex, y: ey, r: 2.6, f });
    if (eyes.length >= 2) {
      feats.push({
        t: "lines",
        pts: [
          [eyes[0][0] + 2.6, eyes[0][1]],
          [eyes[1][0] - 2.6, eyes[1][1]],
        ],
        f,
      });
    }
    return { parts, feats };
  },
  musume(_key, g, _p, _o = {}, plan = "wing") {
    if (plan === "bird") return birdMusume(g);
    const parts: PartShape[] = [];
    const feats: FeatureShape[] = [];
    parts.push(E(4.5, 0, -11.5, 11.5, 10.9, W.red, W.redD, { clipTop: -9.2 }));
    parts.push(
      P(
        4.6,
        [
          [-4.2 + g.fx, -9.3],
          [4.2 + g.fx, -9.3],
          [g.fx, -4.6],
        ],
        W.white,
        W.whiteD
      )
    );
    parts.push(
      P(
        4.65,
        [
          [-2.2 + g.fx, -9.3],
          [2.2 + g.fx, -9.3],
          [g.fx, -6.6],
        ],
        W.red,
        W.redD
      )
    );
    parts.push(K(4.7, -10.4, -5.6, 10.4, -5.6, 1.6, W.gold, W.goldD));
    // the flower: in ピヨ's tuft; on a biped's head by the right ear, on ダイフク beside the strawberry — in front of the
    // head (it was drawn behind it there: no flower at all)
    let hx: number;
    let hy: number;
    let fz = 1.3;
    if (g.tb) [hx, hy] = [g.tb[0] + 3.4, g.tb[1] - 2.6];
    else if (plan === "biped") {
      [hx, hy] = g.f(8.6, -31.8);
      fz = 6.6;
    } else if (plan === "nub") {
      [hx, hy] = g.f(0.8 * g.t + 4.6, -20.4);
      fz = 4.05;
    } else [hx, hy] = g.f ? g.f(6.2, (g.eyes?.[0]?.[1] ?? -23) - 6.5) : [6.2, -29.5];
    parts.push(E(fz, hx, hy, 2.2, 2.0, W.pinkF, "#e87aa0"));
    parts.push(E(fz + 0.05, hx, hy, 0.8, 0.8, W.gold, W.gold, { ol: false }));
    return { parts, feats };
  },
};

// ------------------------------------------------------------------------------------ guest builders & cast defs
export function makeBiped(spec: BipedGuestSpec): MascotDef {
  const c = spec.colors;
  return {
    name: spec.name,
    skeleton: "biped",
    height: spec.height || 32,
    stride: 13,
    bounds: [-22, -44, 22, 3],
    eye: spec.eye || [1.1, 1.55],
    guest: true,
    spec: { ...spec, kind: "biped" },
    build(p) {
      const t = p.turn;
      const fx = 1.6 * t;
      const parts: PartShape[] = [];
      const f = headXf(p, [0, -15]);
      const ta = -2.3 + (p.tail || 0) * 0.4;
      const tb: [number, number] = [-7.5, -7];
      if (spec.tail === "curl") {
        const pts: [number, number][] = [];
        for (let k = 0; k <= 6; k++) {
          pts.push([
            tb[0] - 2.2 * k + Math.sin(k * 0.9 + (p.tail || 0)) * 1.2,
            tb[1] - 2.0 * k + (k > 4 ? (k - 4) * 1.8 : 0),
          ]);
        }
        for (let k = 0; k < pts.length - 1; k++) {
          parts.push(K(0, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], 1.7, c.fur, c.furD));
        }
        parts.push(K(0.2, pts[5][0], pts[5][1], pts[6][0], pts[6][1], 1.8, c.dark, c.darkD));
      } else if (spec.tail === "bushy") {
        const tt: [number, number] = [tb[0] + Math.cos(ta) * 10, tb[1] + Math.sin(ta) * 10];
        parts.push(K(0, tb[0], tb[1], tt[0], tt[1], 4.2, c.fur, c.furD));
        parts.push(K(0.5, tb[0] + Math.cos(ta) * 8, tb[1] + Math.sin(ta) * 8, tt[0], tt[1], 3.6, c.belly, c.bellyD));
      }
      const shN: [number, number] = [SHOULDER[0] + (p.armRX || 0), SHOULDER[1] + (p.armRY || 0)];
      const hN = arm(shN, p.armR || 0, 5.2 * (p.armRLen || 1), 1);
      const { shF, hF, fz, ftag } = farArm(p);
      parts.push(K(fz, shF[0], shF[1], hF[0], hF[1], 2.2, c.fur, c.furD, { tag: ftag }));
      parts.push(E(2, -4.4 + (p.footLx || 0), -2.0 - (p.legL || 0), 3.3, 2.2, c.paw || c.fur, c.furD));
      parts.push(E(2.1, 4.4 + (p.footRx || 0), -2.0 - (p.legR || 0), 3.3, 2.2, c.paw || c.fur, c.furD));
      parts.push(E(3, 0, -10, 9.6, 8.8, c.fur, c.furD));
      parts.push(E(4, 1.5 * t, -8.6, 5.8, 5.6, c.belly, c.bellyD, { ol: false, sd: 1.2 }));
      if (spec.ears === "pointy") {
        for (const sd of [-1, 1]) {
          parts.push(P(5, [f(sd * 10.8, -27), f(sd * 8.6, -36.5), f(sd * 3.2, -31.5)], c.fur, c.furD));
          parts.push(P(5.05, [f(sd * 9.2, -28.6), f(sd * 8.2, -34), f(sd * 5.0, -31.2)], c.ear || c.belly, c.ear || c.belly));
        }
      } else if (spec.ears === "long") {
        for (const sd of [-1, 1]) {
          parts.push(eH(f, 5, sd * 5.2, -37.5, 2.7, 7.6, c.fur, c.furD, { rot: sd * 0.16 }));
          parts.push(eH(f, 5.05, sd * 5.4, -37, 1.2, 5.4, c.ear || c.belly, c.ear || c.belly, { rot: sd * 0.16, ol: false }));
        }
      } else if (spec.ears === "eyes") {
        for (const sd of [-1, 1]) parts.push(eH(f, 6.3, sd * 5.4, -29.4, 4.3, 3.9, c.fur, c.furD, { hl: c.furL }));
      } else if (spec.ears !== "none") {
        for (const sd of [-1, 1]) parts.push(eH(f, 5, sd * 8.6, -31, 3.4, 3.4, c.dark, c.darkD));
      }
      parts.push(eH(f, 6, 0, -23, 12.4, 10.4, c.fur, c.furD, { hl: c.furL }));
      if (spec.stripes) {
        for (const [x0, y0, x1, y1] of [
          [-3, -33, -2, -29],
          [0, -33.5, 0, -29],
          [3, -33, 2, -29],
        ]) {
          parts.push(K(6.2, ...f(x0, y0), ...f(x1, y1), 0.75, c.dark, c.dark, { ol: false }));
        }
      }
      parts.push(eH(f, 8, fx * 1.2, -18.4, 4.6, 3.2, c.belly, c.bellyD, { ol: false, sd: 1.1 }));
      parts.push(eH(f, 9, fx * 1.35, -20.3, 1.3, 0.9, c.nose || OUTLINE, c.nose || OUTLINE, { ol: false }));
      parts.push(...nearArmParts(shN, hN, p, 2.2, c.fur, c.furD));
      if (spec.bowtie) {
        const [bx, by] = f(fx * 0.8, -13.6);
        parts.push(P(9.5, [[bx, by], [bx - 4, by - 2.2], [bx - 4, by + 2.2]], spec.bowtie, "#a8323e"));
        parts.push(P(9.5, [[bx, by], [bx + 4, by - 2.2], [bx + 4, by + 2.2]], spec.bowtie, "#a8323e"));
        parts.push(E(9.6, bx, by, 1.2, 1.2, spec.bowtie, "#a8323e"));
      }
      const frog = spec.ears === "eyes";
      const ex = frog ? 5.4 : 4.1;
      const ey = frog ? -29.2 : -23.4;
      const feats: FeatureShape[] = [
        { t: "blush", x: -7.6 + fx * 0.6, y: -18.4, rx: 2.0, ry: 1.1, f },
        { t: "blush", x: 7.6 + fx * 0.9, y: -18.4, rx: 2.0, ry: 1.1, f },
        { t: "eye", x: -ex + fx, y: ey, side: -1, f },
        { t: "eye", x: ex + fx, y: ey, side: 1, f },
        { t: "mouth", x: fx * 1.35, y: -16.8, f },
      ];
      if (spec.whiskers) {
        for (const sd of [-1, 1]) {
          feats.push({ t: "lines", f, pts: [[fx + sd * 5.6, -18.8], [fx + sd * 9.8, -19.8]] });
          feats.push({ t: "lines", f, pts: [[fx + sd * 5.6, -17.6], [fx + sd * 9.8, -17.2]] });
        }
      }
      const anchors = {
        hand: hN,
        handF: hF,
        mouth: f(fx * 1.35, -16.6),
        top: f(0, -38),
        eyeL: f(-ex + fx, ey),
        eyeR: f(ex + fx, ey),
      };
      return {
        parts,
        feats,
        anchors,
        geo: { f, t, fx, shN, hN, shF, hF, fz, ftag, eyes: [[-ex + fx, ey], [ex + fx, ey]] },
      };
    },
  };
}

export function makeBird(spec: BirdGuestSpec): MascotDef {
  const c = spec.colors;
  return {
    name: spec.name,
    skeleton: "bird",
    height: 46,
    stride: 16,
    bounds: [-24, -52, 24, 3],
    eye: [0.9, 1.2],
    // a partner's hands (a duet's contact points, made for a body round y = -10) go up to this body on its legs
    hugLift: -13,
    guest: true,
    spec: { ...spec, kind: "bird" },
    build(p) {
      const parts: PartShape[] = [];
      const f = headXf(p, [6, -30]);
      const legs: [number, number, number, number][] = [
        [-2.6, p.legL || 0, p.footLx || 0, 1],
        [2.4, p.legR || 0, p.footRx || 0, 2.1],
      ];
      for (const [hx, lift, fxo, z] of legs) {
        parts.push(K(z, hx, -17, hx + fxo * 0.8, -9 - lift * 0.6, 0.75, c.leg, c.leg));
        parts.push(K(z, hx + fxo * 0.8, -9 - lift * 0.6, hx + fxo, -0.8 - lift, 0.75, c.leg, c.leg));
        parts.push(K(z, hx + fxo - 1.8, -0.6 - lift, hx + fxo + 2.2, -0.6 - lift, 0.6, c.leg, c.leg));
      }
      parts.push(
        P(
          1.5,
          [
            [-8, -25],
            [-17, -19.5],
            [-16, -16.5],
            [-12.5, -17.5],
            [-7, -19],
          ],
          c.tail,
          c.tail
        )
      );
      const wing = (a: number, z: number, near: boolean) => {
        const open = Math.min(1, Math.max(0, a / 2.2));
        const rot = (near ? -0.25 : -0.35) - open * 1.25;
        const cx = -1 + (near ? 1 : -1) - open * 2;
        const cy = -24 - open * 7;
        parts.push(E(z, cx, cy, 8.4 + open * 3.4, 3.6 + open * 0.6, c.body, c.bodyD, { rot }));
        parts.push(
          E(z + 0.05, cx - Math.cos(rot) * (6.6 + open * 3), cy - Math.sin(rot) * (6.6 + open * 3), 3.0, 2.4, c.tip, c.tip, {
            rot,
            ol: false,
          })
        );
      };
      wing(p.armL || 0, 2.5, false);
      parts.push(E(3, 0, -23, 9.2, 6.4, c.body, c.bodyD, { rot: -0.12, hl: "#ffffff" }));
      const [n0x, n0y] = [5.5, -26];
      const [n1x, n1y] = f(8.6, -37);
      parts.push(K(4, n0x, n0y, (n0x + n1x) / 2, (n0y + n1y) / 2, 1.8, c.body, c.bodyD));
      parts.push(K(4.1, (n0x + n1x) / 2, (n0y + n1y) / 2, n1x, n1y, 1.6, c.neck, c.neck));
      parts.push(eH(f, 5, 9.6, -39.2, 3.3, 2.7, c.body, c.bodyD));
      parts.push(eH(f, 5.2, 9.4, -41.4, 1.7, 1.0, c.crown, c.crown, { ol: false }));
      parts.push(eH(f, 5.1, 11.2, -38.2, 1.6, 1.3, c.neck, c.neck, { ol: false }));
      const open = ["open", "a", "e", "o", "grin", "chomp"].includes(p.mouth) ? 1 : 0;
      parts.push(P(5.5, [f(12.2, -39.6), f(18.6, -38.6 + open * 0.6), f(12.2, -38.2)], c.beak, c.beakD));
      if (open) parts.push(P(5.4, [f(12.2, -38.2), f(17.4, -36.6), f(12.2, -37.4)], c.beakD, c.beakD));
      wing(p.armR || 0, 6, true);
      const openR = Math.min(1, Math.max(0, (p.armR || 0) / 2.2));
      const openL = Math.min(1, Math.max(0, (p.armL || 0) / 2.2));
      const feats: FeatureShape[] = [{ t: "eye", x: 9.6, y: -39.6, side: 1, f }];
      const anchors = {
        hand: [6 - openR * 2, -24 - openR * 7] as [number, number],
        handF: [-8 - openL * 2, -24 - openL * 7] as [number, number],
        mouth: f(14, -38.4),
        top: f(9, -45),
        eyeL: f(9.6, -39.6),
        eyeR: f(9.6, -39.6),
      };
      return { parts, feats, anchors, geo: { f, t: p.turn, fx: 0, eyes: [[9.6, -39.6]] } };
    },
  };
}

function makeBuiltinDefs(C: Record<string, string>): Record<string, MascotDef> {
  return {
    tanu: {
      name: "タヌ",
      skeleton: "biped",
      height: 34,
      stride: 13,
      bounds: [-22, -44, 22, 3],
      eye: [1.15, 1.6],
      build(p) {
        const t = p.turn;
        const fx = 1.7 * t;
        const parts: PartShape[] = [];
        const ta = -2.9 + (p.tail || 0) * 0.22;
        const tb: [number, number] = [-7.5, -5.5];
        const at = (k: number): [number, number] => [tb[0] + Math.cos(ta) * k, tb[1] + Math.sin(ta) * k];
        parts.push(K(0, ...tb, ...at(9.5), 3.9, C.tan, C.tanD));
        parts.push(K(0.4, ...at(4.2), ...at(9.8), 4.0, C.brown, C.brownD));
        const shN: [number, number] = [SHOULDER[0] + (p.armRX || 0), SHOULDER[1] + (p.armRY || 0)];
        const hN = arm(shN, p.armR || 0, 5.2 * (p.armRLen || 1), 1);
        const { shF, hF, fz, ftag } = farArm(p);
        parts.push(K(fz, shF[0], shF[1], hF[0], hF[1], 2.7, C.tan, C.tanD, { tag: ftag }));
        parts.push(E(fz + 0.02, hF[0], hF[1], 2.9, 2.7, C.brown, C.brownD, { tag: ftag }));
        parts.push(E(2, -4.5 + (p.footLx || 0), -2.1 - (p.legL || 0), 3.6, 2.4, C.brown, C.brownD));
        parts.push(E(2.1, 4.5 + (p.footRx || 0), -2.1 - (p.legR || 0), 3.6, 2.4, C.brown, C.brownD));
        parts.push(E(3, 0, -10, 10, 9, C.tan, C.tanD));
        parts.push(E(4, 1.6 * t, -8.8, 6.2, 5.8, C.cream, C.creamD, { ol: false, sd: 1.2 }));
        const f = headXf(p, [0, -15]);
        const ex = 4.1;
        const ey = -23.2;
        parts.push(eH(f, 5, -8.8, -31.2, 3.5, 3.5, C.brown, C.brownD));
        parts.push(eH(f, 5, 8.8, -31.2, 3.5, 3.5, C.brown, C.brownD));
        parts.push(eH(f, 6, 0, -23, 12.6, 10.6, C.tan, C.tanD, { hl: C.tanL }));
        parts.push(eH(f, 7, -ex + fx - 0.5, ey + 0.9, 3.3, 2.6, C.mask, C.mask, { ol: false, rot: 0.25 }));
        parts.push(eH(f, 7, ex + fx + 0.5, ey + 0.9, 3.3, 2.6, C.mask, C.mask, { ol: false, rot: -0.25 }));
        parts.push(eH(f, 8, fx * 1.2, -18.2, 4.9, 3.4, C.cream, C.creamD, { ol: false, sd: 1.1 }));
        parts.push(eH(f, 9, fx * 1.35, -20.2, 1.5, 1.05, OUTLINE, OUTLINE, { ol: false }));
        const la = -0.55 + (p.leaf || 0);
        const [lx, ly] = f(1.2, -33.5);
        parts.push(E(6.5, lx + Math.cos(la - 1.2) * 3.6, ly + Math.sin(la - 1.2) * 3.6, 4.1, 2.2, C.leaf, C.leafD, { rot: la + f.rot }));
        parts.push(...nearArmParts(shN, hN, p, 2.7, C.tan, C.tanD, [C.brown, C.brownD]));
        const feats: FeatureShape[] = [
          { t: "blush", x: -7.6 + fx * 0.6, y: -18.3, rx: 2.1, ry: 1.15, f },
          { t: "blush", x: 7.6 + fx * 0.9, y: -18.3, rx: 2.1, ry: 1.15, f },
          { t: "eye", x: -ex + fx, y: ey, side: -1, f },
          { t: "eye", x: ex + fx, y: ey, side: 1, f },
          { t: "mouth", x: fx * 1.35, y: -16.7, f },
        ];
        const anchors = {
          hand: hN,
          handF: hF,
          mouth: f(fx * 1.35, -16.5),
          top: f(0, -38),
          eyeL: f(-ex + fx, ey),
          eyeR: f(ex + fx, ey),
        };
        return {
          parts,
          feats,
          anchors,
          geo: { f, t, fx, shN, hN, shF, hF, fz, ftag, eyes: [[-ex + fx, ey], [ex + fx, ey]], muzzle: [fx * 1.2, -18.2] },
        };
      },
    },
    piyo: {
      name: "ピヨ",
      skeleton: "wing",
      height: 27,
      stride: 10,
      bounds: [-18, -34, 18, 3],
      eye: [1.05, 1.45],
      wingReach: true,
      build(p) {
        const t = p.turn;
        const fx = 1.6 * t;
        const parts: PartShape[] = [];
        const f = headXf(p, [0, -10]);
        const tb = f(0, -21);
        const tw = (p.leaf || 0) * 2.2;
        parts.push(K(0.8, tb[0], tb[1], tb[0] - 2.1 + tw * 0.6, tb[1] - 4.4, 0.95, C.yel, C.yelD));
        parts.push(K(0.9, tb[0], tb[1], tb[0] + 0.7 + tw, tb[1] - 5.6, 0.95, C.yel, C.yelD));
        parts.push(K(1, tb[0], tb[1], tb[0] + 3.4 + tw * 0.8, tb[1] - 3.8, 0.95, C.yel, C.yelD));
        const farMain = (p.armMain || 0) > 0.5;
        const fw: [number, number] =
          p.wingLX != null ? [p.wingLX, p.wingLY ?? -7.6] : [-9.4 - (p.armL || 0) * 0.8, -7.6 - (p.armL || 0) * 2.4];
        parts.push(
          E(farMain ? 9.9 : 1.5, fw[0], fw[1], 2.8, 4.2, C.yel, C.yelD, {
            rot: 0.15 + (p.armL || 0) * 1.0,
            tag: p.wingLX != null || farMain ? "armN" : undefined,
          })
        );
        parts.push(K(2, -3.6 + (p.footLx || 0), -1 - (p.legL || 0), -1.2 + (p.footLx || 0), -0.6 - (p.legL || 0), 1.15, C.org, C.orgD));
        parts.push(K(2.1, 2.2 + (p.footRx || 0), -1 - (p.legR || 0), 4.6 + (p.footRx || 0), -0.6 - (p.legR || 0), 1.15, C.org, C.orgD));
        parts.push(E(3, 0, -11.5, 11.2, 10.6, C.yel, C.yelD, { hl: C.yelL }));
        parts.push(E(4, 1.8 * t, -8, 6.8, 5.2, C.yelL, C.yel, { ol: false, sd: 1.0 }));
        const open =
          p.mouth === "open" || p.mouth === "a" || p.mouth === "e" || p.mouth === "grin" || p.mouth === "chomp" || p.mouth === "wail"
            ? 1
            : p.mouth === "o" || p.mouth === "u"
              ? 0.6
              : 0;
        const [bx, by] = f(1.9 * t, -11.4);
        parts.push(E(8, bx + 0.2 * t, by + 1.2 + open * 1.1, 2.0 + 0.3 * t, 1.1 + open * 0.5, C.orgD, C.orgD, { rot: f.rot }));
        parts.push(E(9, bx + 0.5 * t, by, 2.7 + 0.5 * t, 1.35, C.org, C.orgD, { rot: f.rot, sd: 0.9 }));
        parts.push(
          E(farMain ? 1.5 : 10, 9.6 + (p.armR || 0) * 0.8, -7.4 - (p.armR || 0) * 2.4, 2.8, 4.2, C.yel, C.yelD, {
            rot: -0.15 - (p.armR || 0) * 1.0,
            tag: nearTag(p),
          })
        );
        const ex = 3.6;
        const feats: FeatureShape[] = [
          { t: "blush", x: -5.8 + fx * 0.5, y: -9.6, rx: 2.0, ry: 1.1, f },
          { t: "blush", x: 6.6 + fx * 0.6, y: -9.2, rx: 2.0, ry: 1.1, f },
          { t: "eye", x: -ex + fx * 0.8, y: -14.6, side: -1, f },
          { t: "eye", x: ex + fx * 0.8, y: -14.6, side: 1, f },
        ];
        const anchors = {
          hand: [10.6, -6 - (p.armR || 0) * 2.2] as [number, number],
          handF: fw,
          mouth: [bx, by + 1] as [number, number],
          top: f(0, -28),
          eyeL: f(-ex + fx * 0.8, -14.6),
          eyeR: f(ex + fx * 0.8, -14.6),
        };
        return { parts, feats, anchors, geo: { f, t, fx, tb, eyes: [[-ex + fx * 0.8, -14.6], [ex + fx * 0.8, -14.6]] } };
      },
    },
    daifuku: {
      name: "ダイフク",
      skeleton: "nub",
      height: 29,
      stride: 16,
      bounds: [-20, -36, 20, 3],
      eye: [1.1, 1.5],
      build(p) {
        const t = p.turn;
        const fx = 1.5 * t;
        const parts: PartShape[] = [];
        const f = headXf(p, [0, -6]);
        const aF = p.armL || 0;
        const aN = p.armR || 0;
        const farMain = (p.armMain || 0) > 0.5;
        parts.push(
          E(farMain ? 9.9 : 1, -12.2 + Math.sin(aF) * 0.8, -7.5 - aF * 3.2, 2.5, 2.0, C.mochi, C.mochiD, {
            rot: -aF * 0.6,
            tag: farMain ? "armN" : undefined,
          })
        );
        parts.push(E(3, 0, -10.5, 13.4, 10.6, C.mochi, C.mochiD, { flat: true, hl: C.white }));
        const [sx, sy] = f(0.8 * t, -22.4);
        parts.push(E(4, sx, sy, 4.7, 4.3, C.red, C.redD, { rot: 0.15 + f.rot, hl: "#ff97a3" }));
        const cr = f(0.8 * t, -26.2);
        const lw = (p.leaf || 0) * 1.5;
        parts.push(P(5, [[cr[0] - 4.2, cr[1] + 0.9], [cr[0] - 1.4 + lw, cr[1] - 2.6], [cr[0] + 0.2, cr[1] + 0.6]], C.leaf, C.leafD));
        parts.push(P(5.1, [[cr[0] + 4.4, cr[1] + 1.0], [cr[0] + 1.8 + lw, cr[1] - 2.4], [cr[0] - 0.4, cr[1] + 0.7]], C.leaf, C.leafD));
        parts.push(P(5.2, [[cr[0] - 1.2, cr[1] + 0.8], [cr[0] + 0.3 + lw, cr[1] - 3.6], [cr[0] + 1.6, cr[1] + 0.8]], C.leaf, C.leafD));
        parts.push(
          E(farMain ? 1.1 : 10, 12.4 + Math.sin(aN) * 0.6, -7.4 - aN * 3.4, 2.5, 2.0, C.mochi, C.mochiD, {
            rot: aN * 0.6,
            tag: nearTag(p),
          })
        );
        const ex = 4.3;
        const feats: FeatureShape[] = [
          { t: "blush", x: -8.6 + fx * 0.5, y: -8.5, rx: 2.6, ry: 1.35, f },
          { t: "blush", x: 8.9 + fx * 0.6, y: -8.5, rx: 2.6, ry: 1.35, f },
          { t: "eye", x: -ex + fx, y: -11.6, side: -1, f },
          { t: "eye", x: ex + fx, y: -11.6, side: 1, f },
          { t: "mouth", x: fx * 1.2, y: -8.1, f },
          {
            t: "seeds",
            pts: [
              [-1.6, -23.2],
              [1.8, -21.4],
              [0.2, -24.9],
              [2.6, -23.8],
              [-0.8, -20.6],
            ].map(([a, b]) => f(a + 0.8 * t, b)),
          },
        ];
        const anchors = {
          hand: [12.4, -8 - aN * 3.4] as [number, number],
          handF: [-12.2 + Math.sin(aF) * 0.8, -7.5 - aF * 3.2] as [number, number],
          mouth: f(fx * 1.2, -8),
          top: f(0, -30),
          eyeL: f(-ex + fx, -11.6),
          eyeR: f(ex + fx, -11.6),
        };
        return { parts, feats, anchors, geo: { f, t, fx, eyes: [[-ex + fx, -11.6], [ex + fx, -11.6]] } };
      },
    },
    neko: makeBiped({
      kind: "biped",
      name: "ネコ座長",
      ears: "pointy",
      tail: "curl",
      whiskers: true,
      stripes: true,
      bowtie: "#e2483d",
      colors: {
        fur: "#c8ccd8",
        furD: "#9ea4b8",
        furL: "#e4e7ef",
        belly: "#fbfbf8",
        bellyD: "#e2e2dc",
        dark: "#6f7690",
        darkD: "#575d74",
        ear: "#f4b2c0",
        nose: "#e88a9a",
      },
    }),
    tsuru: makeBird({
      kind: "bird",
      name: "つる",
      colors: {
        body: "#fbfcff",
        bodyD: "#d6deea",
        tail: "#2b2b36",
        tip: "#2b2b36",
        neck: "#2b2b36",
        crown: "#e2483d",
        beak: "#c9b47a",
        beakD: "#9e8a52",
        leg: "#3a3a44",
      },
    }),
  };
}

export function checkCharacter(key: string, spec: GuestSpec): string[] {
  const errs: string[] = [];
  const sc = GUEST_SCHEMA[spec.kind];
  if (!/^[a-z][a-z0-9_]{1,23}$/.test(key)) errs.push(`${key}: key = lowercase letters/digits/_`);
  if (!sc) return [...errs, `${key}: kind must be "biped" or "bird"`];
  if (!spec.name || typeof spec.name !== "string") errs.push(`${key}: needs a name`);
  for (const c of sc.colors) {
    const v = (spec.colors || {})[c];
    if (v == null) {
      if (!(sc.optional as readonly string[]).includes(c)) errs.push(`${key}: colors.${c} missing`);
    } else if (!HEX.test(v)) {
      errs.push(`${key}: colors.${c} = ${v} (#rrggbb)`);
    }
  }
  if (spec.kind === "biped") {
    if (spec.ears && !(GUEST_SCHEMA.biped.ears as readonly string[]).includes(spec.ears)) {
      errs.push(`${key}: ears ${spec.ears}`);
    }
    if (spec.tail && !(GUEST_SCHEMA.biped.tail as readonly string[]).includes(spec.tail)) {
      errs.push(`${key}: tail ${spec.tail}`);
    }
    if (spec.bowtie && !HEX.test(spec.bowtie)) errs.push(`${key}: bowtie = #rrggbb or nothing`);
    if (spec.height != null && !(spec.height >= 24 && spec.height <= 44)) errs.push(`${key}: height 24..44`);
  }
  return errs;
}

// ------------------------------------------------------------------------------------ built-in actions
function blink(t: number, seed: number): boolean {
  const ph = (((t + seed * 1.7) % 3.4) + 3.4) % 3.4;
  return ph < 0.12;
}

function gait(m: MascotInstance, run: boolean): { c: number; ph: number; s: number } {
  const st = m.def.stride * (run ? 1.6 : 1);
  const ph = (m.dist || 0) / st;
  const c = ph * TAU;
  return { c, ph, s: Math.sin(c) };
}

function mochiHop(m: MascotInstance, run: boolean): Partial<MascotPose> {
  const st = m.def.stride * (run ? 1.5 : 1);
  const ph = (((m.dist || 0) / st) % 1 + 1) % 1;
  const air = Math.sin(ph * Math.PI);
  const land = ph < 0.12 ? 1 - ph / 0.12 : ph > 0.9 ? (ph - 0.9) / 0.1 : 0;
  return {
    hop: air * (run ? 7 : 4.5),
    sq: 0.2 * land - 0.1 * air,
    lean: run ? 0.12 : 0.05,
    armR: air * 0.8,
    armL: air * 0.8,
    leaf: -air * 0.6,
    eyes: run ? "squeeze" : air > 0.6 ? "happy" : "dot",
    mouth: run ? "open" : "smile",
  };
}

function jumpCurve(u: number, height: number): { sq: number; hop: number } {
  if (u < 0.16) return { sq: 0.24 * smoothStep(u / 0.16), hop: 0 };
  if (u < 0.74) {
    const k = (u - 0.16) / 0.58;
    return { sq: -0.16 * (1 - Math.abs(2 * k - 1)), hop: 4 * height * k * (1 - k) };
  }
  if (u < 0.9) return { sq: 0.22 * (1 - (u - 0.74) / 0.16), hop: 0 };
  return { sq: 0, hop: 0 };
}

export const BUILTIN_ACTIONS: Record<string, MascotActionFn> = {
  idle: (t, m) => ({
    sq: 0.035 * Math.sin((TAU * t) / 2.4),
    tail: Math.sin(t * 2.3),
    leaf: Math.sin(t * 1.9) * 0.12,
    armL: 0.05 * Math.sin(t * 2.4),
    armR: 0.05 * Math.sin(t * 2.4 + 1),
    eyes: blink(t, m.seed) ? "blink" : "dot",
    lookX: Math.sin(t * 0.7 + m.seed) > 0.85 ? 0.6 : 0,
  }),
  walk: (t, m) => {
    const { c } = gait(m, false);
    if (m.key === "daifuku" || m.def.skeleton === "nub") return mochiHop(m, false);
    const piyo = m.key === "piyo" || m.def.skeleton === "wing";
    return {
      legL: Math.max(0, Math.sin(c)) * (piyo ? 1.6 : 2.2),
      legR: Math.max(0, -Math.sin(c)) * (piyo ? 1.6 : 2.2),
      footLx: Math.cos(c) * 2.1,
      footRx: -Math.cos(c) * 2.1,
      hop: Math.abs(Math.sin(c)) * 1.2,
      lean: 0.05 + Math.sin(c) * (piyo ? 0.09 : 0.05),
      sq: -Math.abs(Math.sin(c)) * 0.03,
      armR: 0.3 + Math.sin(c) * 0.45,
      armL: 0.3 - Math.sin(c) * 0.45,
      tail: Math.sin(c * 2),
      leaf: Math.sin(c) * 0.25,
      headTilt: Math.sin(c) * 0.03,
      eyes: blink(t, m.seed) ? "blink" : "dot",
    };
  },
  run: (_t, m) => {
    if (m.key === "daifuku" || m.def.skeleton === "nub") return mochiHop(m, true);
    const { c } = gait(m, true);
    return {
      legL: Math.max(0, Math.sin(c)) * 3.2,
      legR: Math.max(0, -Math.sin(c)) * 3.2,
      footLx: Math.cos(c) * 3.4,
      footRx: -Math.cos(c) * 3.4,
      hop: Math.abs(Math.sin(c)) * 2.6,
      lean: 0.2,
      sq: -Math.abs(Math.sin(c)) * 0.06 + 0.02,
      armR: -0.5 + Math.sin(c) * 0.9,
      armL: -0.5 - Math.sin(c) * 0.9,
      tail: Math.sin(c * 2) * 1.5,
      leaf: -0.5 + Math.sin(c * 2) * 0.2,
      headTilt: 0.05,
      eyes: "dot",
      mouth: "open",
    };
  },
  roll: (_t, m) => ({ roll: (m.dist || 0) / (m.def.height * 0.4), eyes: "spiral", mouth: "open", armL: 0.4, armR: 0.4 }),
  hop: (t) => {
    const u = ((t % 0.9) + 0.9) % 0.9 / 0.9;
    const j = jumpCurve(u, 9);
    return {
      ...j,
      armL: j.hop > 0 ? 1.6 : 0.1,
      armR: j.hop > 0 ? 1.6 : 0.1,
      leaf: j.hop > 0 ? -0.6 : 0.3,
      eyes: j.hop > 0 ? "happy" : "dot",
      mouth: j.hop > 0 ? "open" : "smile",
      tail: j.hop > 0 ? 1 : -0.5,
    };
  },
  happy: (t) => {
    const u = ((t % 0.55) + 0.55) % 0.55 / 0.55;
    const j = jumpCurve(u, 4.5);
    return {
      ...j,
      armL: 2.2 + Math.sin(t * 18) * 0.3,
      armR: 2.2 - Math.sin(t * 18) * 0.3,
      eyes: "happy",
      mouth: "grin",
      leaf: Math.sin(t * 12) * 0.3,
      tail: Math.sin(t * 16),
      blush: 1.4,
      turn: 0.4,
    };
  },
  wave: (t, m) => ({
    armR: 2.5 + Math.sin(t * 10) * 0.4,
    armL: 0.1,
    eyes: t < 1.6 ? "happy" : blink(t, m.seed) ? "blink" : "dot",
    mouth: "open",
    lean: -0.05,
    headTilt: Math.sin(t * 5) * 0.06,
    sq: 0.03 * Math.sin(t * 10),
    turn: 0.6,
    tail: Math.sin(t * 6),
  }),
  bow: (t) => {
    const k = t < 0.35 ? smoothStep(t / 0.35) : t < 1.15 ? 1 : 1 - smoothStep((t - 1.15) / 0.4);
    return { lean: 0.5 * k, headTilt: 0.18 * k, eyes: k > 0.3 ? "closed" : "dot", mouth: "smile", armL: 0, armR: 0, sq: 0.04 * k };
  },
  surprise: (t) => {
    const j = t < 0.6 ? jumpCurve((t / 0.6) * 0.9, 6) : { sq: 0, hop: 0 };
    return { ...j, eyes: "wide", mouth: "o", armL: 2.4, armR: 2.4, leaf: -0.8, tail: 1.5, blush: 0.6, turn: 0.3 };
  },
  cry: (t) => ({
    eyes: "squeeze",
    mouth: "wavy",
    tears: 1.1,
    worry: 1,
    sq: 0.06,
    headX: Math.round(Math.sin(t * 40)) * 0.4,
    armL: 0.6,
    armR: 0.6,
    blush: 1.3,
    leaf: 0.5,
    tail: -1,
    turn: 0.3,
  }),
  laugh: (t) => ({
    eyes: "happy",
    mouth: "grin",
    hop: Math.abs(Math.sin(t * 13)) * 1.4,
    lean: -0.08,
    sq: -0.02 * Math.abs(Math.sin(t * 13)),
    armL: 1.2 + Math.sin(t * 13) * 0.3,
    armR: 1.2 - Math.sin(t * 13) * 0.3,
    blush: 1.4,
    tail: Math.sin(t * 14) * 1.2,
    turn: 0.4,
  }),
  eat: (t) => {
    const ch = Math.floor(t / 0.2) % 2;
    return {
      armR: 1.7,
      armL: 1.4,
      armFront: 1,
      mouth: ch ? "chomp" : "chew",
      eyes: ch ? "dot" : "happy",
      cheek: 1 - ch * 0.4,
      blush: 1.3,
      sq: ch ? 0.04 : -0.02,
      headTilt: ch ? 0.04 : -0.02,
      turn: 0.6,
    };
  },
  sleep: (t, m) => {
    const b = Math.sin((TAU * t) / 3);
    const melt = m.key === "daifuku" || m.def.skeleton === "nub" ? 0.18 : 0.06;
    return {
      eyes: "closed",
      mouth: b > 0.3 ? "o" : "small",
      sq: melt + 0.05 * b,
      headTilt: 0.22,
      lean: -0.04,
      armL: 0,
      armR: 0,
      leaf: 0.6,
      tail: -0.8,
      turn: 0.2,
    };
  },
  think: (t, m) => ({
    armR: 2.05,
    armL: 0.1,
    eyes: blink(t, m.seed) ? "blink" : "dot",
    lookX: 0.6,
    lookY: -0.8,
    mouth: "flat",
    headTilt: -0.12,
    tail: Math.sin(t * 1.5) * 0.5,
    turn: 0.5,
  }),
  catch: () => ({ armL: 2.6, armR: 2.6, lookY: -1, lookX: 0.3, mouth: "o", eyes: "dot", sq: -0.04, leaf: -0.3, turn: 0.5 }),
  point: () => ({ armR: 1.55, armL: 0.1, mouth: "open", eyes: "dot", lean: 0.06, turn: 1 }),
  nod: (t) => ({ headTilt: Math.max(0, Math.sin(t * 9)) * 0.2, eyes: "happy", mouth: "smile", turn: 0.5 }),
  yawn: (t) => {
    const k = Math.sin(clamp01(t / 1.4) * Math.PI);
    return { mouth: k > 0.4 ? "o" : "small", eyes: k > 0.3 ? "closed" : "dot", armL: 2.0 * k, armR: 2.0 * k, sq: -0.08 * k, lean: -0.08 * k, turn: 0.4 };
  },
  lookup: (t, m) => ({ lookY: -1, lookX: 0.4, eyes: blink(t, m.seed) ? "blink" : "dot", mouth: "o", headTilt: -0.15, turn: 0.6 }),
  // as labs/mascot-motion/mascots.js: idle (with its glances) + the near arm gesturing, half turned
  talk: (t, m) => ({ ...BUILTIN_ACTIONS.idle(t, m), armR: 0.4 + Math.sin(t * 3) * 0.25, turn: 0.5 }),
  fly: (t) => {
    const w = Math.sin(t * 11);
    return { armL: 1.2 + w * 1.1, armR: 1.2 + w * 1.1, legL: 1.5, legR: 1.5, footLx: -2, footRx: -2, lean: 0.25, headTilt: -0.1, eyes: "dot", mouth: "smile", sq: -0.03 * w };
  },
  trapped: (t) => {
    const k = Math.sin(t * 7);
    return {
      lean: -0.12 + k * 0.1,
      armL: 0.8 + Math.max(0, k) * 1.6,
      armR: 0.8 + Math.max(0, -k) * 1.6,
      eyes: "squeeze",
      mouth: "open",
      legR: 0,
      legL: 1 + Math.max(0, k) * 1.5,
      headTilt: -0.2 + k * 0.08,
    };
  },
  weave: (t) => {
    const k = Math.sin(t * 8);
    return { armR: 1.3 + k * 0.5, armL: 1.3 - k * 0.5, headTilt: 0.22 + Math.abs(k) * 0.05, lean: 0.1, eyes: "dot", lookY: 0.6, mouth: "flat" };
  },
  knock: (t) => ({ armR: 1.5 + Math.max(0, Math.sin(t * 14)) * 0.35, armL: 0.1, lean: 0.05, eyes: "dot", mouth: "smile", turn: 1 }),
  shiver: (t) => ({ headX: Math.round(Math.sin(t * 45)) * 0.35, armL: 0.9, armR: 0.9, sq: 0.06, eyes: "squeeze", mouth: "wavy", blush: 0.6 }),
  peek: () => ({ lean: 0.22, headTilt: 0.12, eyes: "wide", mouth: "o", armR: 1.1, armL: 0.2, turn: 1 }),
  // as labs/mascot-motion/mascots.js: idle (breath, glances, blinks) with its own slower squash and folded legs
  sit: (t, m) => ({ ...BUILTIN_ACTIONS.idle(t, m), sq: 0.1 + 0.03 * Math.sin((TAU * t) / 2.6), legL: -1, legR: -1, footLx: 2, footRx: 2 }),
};

// ------------------------------------------------------------------------------------ lip sync
const VOWEL: Record<string, string> = {};
const VOWEL_ROWS: Record<string, string> = {
  a: "あかさたなはまやらわがざだばぱぁゃアカサタナハマヤラワガザダバパァャ",
  i: "いきしちにひみりぎじぢびぴぃイキシチニヒミリギジヂビピィ",
  u: "うくすつぬふむゆるぐずづぶぷぅゅウクスツヌフムユルグズヅブプゥュヴ",
  e: "えけせてねへめれげぜでべぺぇエケセテネヘメレゲゼデベペェ",
  o: "おこそとのほもよろをごぞどぼぽぉょオコソトノホモヨロヲゴゾドボポォョ",
};
for (const v of Object.keys(VOWEL_ROWS)) for (const ch of VOWEL_ROWS[v]) VOWEL[ch] = v;
const SMALL_KANA = "ゃゅょぁぃぅぇぉャュョァィゥェォ";

export function lipTimeline(kana: string, mora = 0.125): MascotLipTimeline {
  const out: MascotLipMark[] = [];
  let t = 0;
  let last = "a";
  const chars = [...kana];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (SMALL_KANA.includes(ch)) {
      if (out.length) out[out.length - 1].v = VOWEL[ch] || out[out.length - 1].v;
      continue;
    }
    if (ch === "ー") {
      out.push({ t, v: last });
      t += mora;
      continue;
    }
    if (ch === "っ" || ch === "ッ" || ch === "ん" || ch === "ン") {
      out.push({ t, v: "n" });
      t += mora;
      continue;
    }
    if ("、。！？!?…　 ".includes(ch)) {
      out.push({ t, v: "n" });
      t += ch === "、" || ch === " " || ch === "　" ? 0.18 : 0.3;
      continue;
    }
    const v = VOWEL[ch];
    if (!v) continue;
    out.push({ t, v });
    last = v;
    t += mora;
  }
  out.push({ t, v: "n" });
  return { marks: out, duration: t };
}

export function mouthAtMascot(tl: MascotLipTimeline | null | undefined, t: number): MouthMode | null {
  if (!tl) return null;
  const MAP: Record<string, MouthMode> = { a: "a", i: "i", u: "u", e: "e", o: "o", n: "smile" };
  if (tl.vv) {
    if (t < 0 || t > (tl.audioDur ?? tl.duration)) return null;
    let v = "n";
    for (const [mt, shape] of tl.vv) {
      if (mt <= t) v = shape;
      else break;
    }
    return MAP[v] ?? "smile";
  }
  const end = tl.audioDur ?? tl.duration;
  if (t < 0 || t >= end) return null;
  const tm = t / (tl.scale || 1);
  let v = "n";
  for (const mk of tl.marks) {
    if (mk.t <= tm) v = mk.v;
    else break;
  }
  if (tl.env) {
    const e = tl.env[Math.min(tl.env.length - 1, Math.floor(t * 30))] || 0;
    if (e < 0.14) return "smile";
    if (e < 0.32) return v === "i" ? "i" : "u";
    if (v === "n") v = "e";
  } else if (v !== "n" && ((tm % 0.125) / 0.125) > 0.82) {
    return "small";
  }
  return MAP[v] ?? "smile";
}

// ------------------------------------------------------------------------------------ transforms, IK reach & springs
export function stablePose(m: MascotInstance, pose: MascotPose): MascotPose {
  const H = m.def.height * m.s;
  const q = 1 / Math.max(8, H);
  return {
    ...pose,
    sq: Math.round((pose.sq || 0) / q) * q,
    lean: Math.round((pose.lean || 0) / 0.025) * 0.025,
    hop: Math.round((pose.hop || 0) * m.s) / m.s,
    headX: Math.round((pose.headX || 0) * m.s) / m.s,
    headY: Math.round((pose.headY || 0) * m.s) / m.s,
  };
}

export function poseTransform(m: MascotInstance, pose: MascotPose) {
  const s = m.s;
  const fc = m.facing || 1;
  const sq = pose.sq || 0;
  const sy = 1 - sq;
  const sx = 1 + sq * 0.75;
  const lean = (pose.lean || 0) * fc + (pose.roll || 0) * fc;
  const ca = Math.cos(lean);
  const sa = Math.sin(lean);
  const rootX = Math.round(m.x);
  const rootY = Math.round(m.y - (pose.hop || 0) * s);
  const rollPivot = pose.roll ? -m.def.height * 0.38 : 0;
  const fwd = (u: number, v: number): [number, number] => {
    const x = u * sx * fc;
    const y = v * sy - rollPivot;
    const rx = x * ca - y * sa;
    const ry = x * sa + y * ca;
    return [rootX + rx * s, rootY + (ry + rollPivot) * s];
  };
  const inv = (X: number, Y: number): [number, number] => {
    const x = (X - rootX) / s;
    const y = (Y - rootY) / s - rollPivot;
    const ux = x * ca + y * sa;
    const uy = -x * sa + y * ca;
    return [(ux / sx) * fc, (uy + rollPivot) / sy];
  };
  return { fwd, inv, rootX, rootY, sx, sy, lean, ca, sa };
}

export function localToWorld(m: MascotInstance, pose: MascotPose, u: number, v: number): [number, number] {
  return poseTransform(m, stablePose(m, pose)).fwd(u, v);
}

export function worldToLocal(m: MascotInstance, pose: MascotPose, X: number, Y: number): [number, number] {
  return poseTransform(m, stablePose(m, pose)).inv(X, Y);
}

export function applyReach(m: MascotInstance, target: readonly [number, number], which: "R" | "L" = "R", maxLen?: number): void {
  const w = Math.max(0, Math.min(1, (which === "R" ? m.pose.reachR : m.pose.reachL) || 0));
  if (!w || !target) return;
  const p = m.pose;
  const T = worldToLocal(m, p, target[0], target[1]);
  const skel = m.def.skeleton || "biped";
  if (skel === "wing") {
    if (which === "R") {
      const restY = -6 - (p.armR || 0) * 2.2;
      const hy = restY + (T[1] - restY) * w;
      p.armR = (-6 - hy) / 2.2;
    } else {
      const restY = -7.6 - (p.armL || 0) * 2.4;
      const hy = restY + (T[1] - restY) * w;
      p.armL = (-7.6 - hy) / 2.4;
    }
    return;
  }
  if (skel === "nub") {
    // a nub reaches no higher than its upper body: round a tall partner (a crane) it hugs the legs
    const ty = Math.max(T[1], -14);
    if (which === "R") {
      const restY = -8 - (p.armR || 0) * 3.4;
      const hy = restY + (ty - restY) * w;
      p.armR = (-8 - hy) / 3.4;
    } else {
      const restY = -7.5 - (p.armL || 0) * 3.2;
      const hy = restY + (ty - restY) * w;
      p.armL = (-7.5 - hy) / 3.2;
    }
    return;
  }
  if (skel === "bird") {
    const field = which === "R" ? "armR" : "armL";
    const restY = -24 - Math.min(1, Math.max(0, (p[field] || 0) / 2.2)) * 7;
    const hy = restY + (T[1] - restY) * w;
    p[field] = Math.min(1, Math.max(0, (-24 - hy) / 7)) * 2.2; // the inverse of restY: a wing opens 0..2.2
    return;
  }
  if (which === "R") {
    const sh: [number, number] = [SHOULDER[0] + (p.armRX || 0), SHOULDER[1] + (p.armRY || 0)];
    const rest = arm(sh, p.armR || 0, 5.2 * (p.armRLen || 1), 1);
    const H: [number, number] = [rest[0] + (T[0] - rest[0]) * w, rest[1] + (T[1] - rest[1]) * w];
    const vx = H[0] - sh[0];
    const vy = H[1] - sh[1];
    p.armR = Math.atan2(vx, vy) - 0.35;
    p.armRLen = Math.min(maxLen || 1.9, Math.max(1, Math.hypot(vx, vy) / 5.2));
  } else if ((p.armLTurn || 0) > 0.5) {
    // the turned far arm (a hug): aimed at the target, its own length unless maxLen lets it grow
    const { shF, hF } = farArm(p);
    const H: [number, number] = [hF[0] + (T[0] - hF[0]) * w, hF[1] + (T[1] - hF[1]) * w];
    const vx = H[0] - shF[0];
    const vy = H[1] - shF[1];
    p.armL = Math.atan2(vx, vy) - 0.35;
    p.armLLen = Math.min(maxLen || 1, Math.max(1, Math.hypot(vx, vy) / 5.2));
  } else {
    const { shF, hF } = farArm(p);
    const front = (p.armFront || 0) > 0.5;
    const H: [number, number] = [hF[0] + (T[0] - hF[0]) * w, hF[1] + (T[1] - hF[1]) * w];
    const vx = H[0] + (front ? 3 : 0) - shF[0];
    const vy = H[1] - shF[1];
    const th = Math.atan2(vx, vy);
    p.armL = front ? (th - 0.35) / 0.9 : -th - 0.35;
    p.armLLen = Math.min(maxLen || 6, Math.max(1, Math.hypot(vx, vy) / (front ? 5.0 : 5.2)));
  }
}

export function stepSprings(m: MascotInstance, dt: number): MascotPose {
  if (!m || !m.pose) return m.pose;
  const hop = m.pose.hop || 0;
  const lean = m.pose.lean || 0;
  if (!m.springs) {
    m.springs = {
      leaf: { v: 0, vel: 0 },
      tail: { v: 0, vel: 0 },
      headTilt: { v: 0, vel: 0 },
      prevX: m.x,
      prevHop: hop,
      prevLean: lean,
    };
    return m.pose;
  }
  if (!(dt > 0 && dt <= 0.1)) return m.pose;
  const sp = m.springs;
  const vx = ((m.x - sp.prevX) / Math.max(1e-3, dt * (m.s || 1))) * (m.facing || 1);
  const vhop = (hop - sp.prevHop) / dt;
  const vlean = (lean - sp.prevLean) / dt;
  sp.prevX = m.x;
  sp.prevHop = hop;
  sp.prevLean = lean;

  const k = 140;
  const c = 14;
  const step = (node: { v: number; vel: number }, drive: number, limit: number) => {
    const acc = -k * node.v - c * node.vel + drive;
    node.vel += acc * dt;
    node.v = Math.max(-limit, Math.min(limit, node.v + node.vel * dt));
    return node.v;
  };
  m.pose.leaf = (m.pose.leaf || 0) + step(sp.leaf, -vx * 0.12 - vhop * 0.18, 0.6);
  m.pose.tail = (m.pose.tail || 0) + step(sp.tail, -vx * 0.15 + vhop * 0.12, 0.7);
  m.pose.headTilt = (m.pose.headTilt || 0) + step(sp.headTilt, -vlean * 0.45 - vhop * 0.04, 0.18);
  return m.pose;
}

export function disc(c: MascotContext2D, cx: number, cy: number, r: number, col: string, ry = r): void {
  c.fillStyle = col;
  const y0 = Math.ceil(cy - ry - 0.5);
  const y1 = Math.floor(cy + ry - 0.5);
  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) / ry;
    const w = r * Math.sqrt(Math.max(0, 1 - dy * dy));
    const xa = Math.round(cx - w);
    const xb = Math.round(cx + w);
    if (xb > xa) c.fillRect(xa, y, xb - xa, 1);
  }
}

export function groundShadow(c: MascotContext2D, x: number, y: number, h: number, z = 0, col = "rgba(58,38,32,0.2)"): void {
  const k = 1 - Math.min(0.55, z / 110);
  const rx = h * 0.36 * k;
  const ry = Math.max(1.2, h * 0.045) * k;
  disc(c, x, y - ry * 0.4, rx, col, ry);
  disc(c, x, y - ry * 0.4, rx * 0.66, col, ry * 0.7);
}

// ------------------------------------------------------------------------------------ face stamps
const EYE_ST: Record<string, string[]> = {
  dot: ["w#", "##", "##"],
  blink: ["..", "..", "##"],
  happy: [".#.", "#.#"],
  closed: ["#.#", ".#."],
  wide: ["w##", "###", "###"],
  squeeze_l: ["#..", ".##", "#.."],
  squeeze_r: ["..#", "##.", "..#"],
  sad: ["w#", "##", "##"],
  teary: ["w#", "#w", "bb"],
  spiral: ["##", "##"],
  star: [".w.", "www", ".w."],
};

const MOUTH_ST: Record<string, string[]> = {
  smile: ["#.#", ".#."],
  w: ["#.#.#", ".#.#."],
  open: [".rr.", "rrrr", ".rr."],
  a: [".rr.", "rrrr", ".rr."],
  e: ["rrrr", ".rr."],
  i: ["####"],
  o: [".r.", "r.r", ".r."],
  u: ["rr", "rr"],
  n: ["#.#", ".#."],
  flat: ["###"],
  wavy: ["#.#.", ".#.#"],
  frown: [".#.", "#.#"],
  grin: ["rrrrr", ".rrr."],
  chomp: [".rr.", "rrrr", ".rr."],
  chew: ["#.#.#", ".#.#."],
  small: ["##"],
  wail: [".r.", "rrr"],
};

// ------------------------------------------------------------------------------------ shared raster pools & LRU cache
interface ScratchCanvasLike {
  width: number;
  height: number;
  getContext(type: "2d"): {
    createImageData(w: number, h: number): { width: number; height: number; data: Uint8ClampedArray };
    putImageData(img: unknown, x: number, y: number): void;
  } | null;
}

interface CacheEntry {
  img: { width: number; height: number; data: Uint8ClampedArray };
  dx: number;
  dy: number;
  W: number;
  Hh: number;
  anchorsLocal: Record<string, [number, number]>;
}

const EYE_DIMS_FALLBACK: [number, number] = [1.1, 1.5];

/**
 * Registry of built-in & custom guest procedural mascots, palette state, and shared LRU raster cache.
 */
const warnedActions = new Set<string>();
/** an action no pack defines plays idle, and says so once (a renamed / deleted motion, a pack that failed to load) */
function unknownAction(name: string): MascotActionFn {
  if (name && !warnedActions.has(name)) {
    warnedActions.add(name);
    console.warn(`[mascot] unknown action '${name}': playing idle (check motions.json / story.mascotMotions)`);
  }
  return BUILTIN_ACTIONS.idle;
}

export class MascotCastRegistry {
  readonly colors: Record<string, string> = { ...DEFAULT_COLORS };
  readonly defs: Record<string, MascotDef>;
  paletteVersion = 1;

  private scratch: HTMLCanvasElement | ScratchCanvasLike | null = null;
  private scratchCtx: ReturnType<ScratchCanvasLike["getContext"]> | null = null;
  private scratchCapW = 0;
  private scratchCapH = 0;
  private bufCap = 0;
  private idxBuf = new Int16Array(0);
  private colBuf = new Uint32Array(0);
  private markBuf = new Uint8Array(0);
  private bodyBuf = new Uint8Array(0);
  private readonly rgbCache = new Map<string, number>();
  private readonly rasterCache = new Map<string, CacheEntry>();
  private cacheHits = 0;
  private cacheMisses = 0;

  constructor(pack?: CharacterPack) {
    this.defs = makeBuiltinDefs(this.colors);
    if (pack) this.loadCharacters(pack);
  }

  get(key: string): MascotDef | undefined {
    return this.defs[key];
  }

  keys(): string[] {
    return Object.keys(this.defs);
  }

  loadCharacters(pack: CharacterPack): void {
    for (const k of Object.keys(DEFAULT_COLORS)) this.colors[k] = DEFAULT_COLORS[k];
    for (const k of Object.keys(this.defs)) {
      if (!(BUILTIN_MASCOT_KEYS as readonly string[]).includes(k) && !k.startsWith("__")) delete this.defs[k];
    }
    for (const [k, v] of Object.entries(pack.palette || {})) {
      if (k in this.colors && HEX.test(v)) this.colors[k] = v;
    }
    for (const [key, spec] of Object.entries(pack.guests || {})) {
      const errs = checkCharacter(key, spec);
      if (errs.length) continue;
      this.defs[key] = spec.kind === "bird" ? makeBird(spec as BirdGuestSpec) : makeBiped(spec as BipedGuestSpec);
    }
    this.paletteVersion++;
    this.clearRasterCache();
  }

  reset(): void {
    this.loadCharacters({ palette: {}, guests: {} });
  }

  clearRasterCache(): void {
    this.rasterCache.clear();
    this.cacheHits = 0;
    this.cacheMisses = 0;
  }

  rasterCacheStats(): RasterCacheStats {
    return { size: this.rasterCache.size, hits: this.cacheHits, misses: this.cacheMisses };
  }

  makeMascot(
    key: string,
    x: number,
    y: number,
    opts: { s?: number; facing?: 1 | -1; action?: string; seed?: number; costume?: string; costumeOpts?: { kasa?: boolean } } = {}
  ): MascotInstance {
    const def = this.defs[key] ?? this.defs.tanu;
    return {
      key: def === this.defs[key] ? key : "tanu",
      def,
      x,
      y,
      s: opts.s ?? 1,
      facing: opts.facing ?? 1,
      action: opts.action ?? "idle",
      actionStart: 0,
      seed: opts.seed ?? 0.5,
      dist: 0,
      costume: opts.costume,
      costumeOpts: opts.costumeOpts,
      pose: { ...BASE_POSE },
    };
  }

  setAction(m: MascotInstance, action: string, time: number): void {
    if (m.action === action) return;
    m.prevAction = m.action;
    m.prevStart = m.actionStart;
    m.action = action;
    m.actionStart = time;
  }

  updatePose(m: MascotInstance, time: number, motionReg?: MotionRegistry): MascotPose {
    const actMap = motionReg ? motionReg.actions : BUILTIN_ACTIONS;
    const cur = actMap[m.action] || BUILTIN_ACTIONS[m.action] || unknownAction(m.action);
    const tA = time - (m.actionStart || 0);
    const pose: MascotPose = { ...BASE_POSE, ...cur(tA, m) };
    if (m.prevAction && tA < 0.16) {
      const prevFn = actMap[m.prevAction] || BUILTIN_ACTIONS[m.prevAction] || BUILTIN_ACTIONS.idle;
      const prev: MascotPose = { ...BASE_POSE, ...prevFn(time - (m.prevStart || 0), m) };
      const k = smoothStep(tA / 0.16);
      for (const key of Object.keys(pose)) {
        const va = prev[key];
        const vb = pose[key];
        if (typeof va === "number" && typeof vb === "number") pose[key] = va + (vb - va) * k;
      }
      if (k < 0.5) {
        pose.eyes = prev.eyes;
        pose.mouth = prev.mouth;
      }
    }
    if (m.turnOverride != null) pose.turn = m.turnOverride;
    if (m.lip) {
      const mo = mouthAtMascot(m.lip, time - (m.lipStart ?? 0));
      if (mo) pose.mouth = mo;
      else m.lip = null;
    }
    if (m.eyesOverride) pose.eyes = m.eyesOverride;
    pose._t = time;
    m.pose = pose;
    return pose;
  }

  private rgb(hex: string): number {
    let v = this.rgbCache.get(hex);
    if (v === undefined) {
      const n = parseInt(hex.slice(1), 16);
      v = (255 << 24) | ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255);
      this.rgbCache.set(hex, v);
    }
    return v;
  }

  private ensureScratch(W: number, Hh: number): void {
    if (!this.scratch) {
      if (typeof document !== "undefined") {
        this.scratch = document.createElement("canvas");
      } else {
        this.scratch = {
          width: W,
          height: Hh,
          getContext: () => ({
            createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: () => {},
          }),
        };
      }
      this.scratchCtx = this.scratch.getContext("2d");
    }
    if (W > this.scratchCapW || Hh > this.scratchCapH) {
      this.scratchCapW = Math.max(this.scratchCapW, W, 64);
      this.scratchCapH = Math.max(this.scratchCapH, Hh, 64);
      this.scratch.width = this.scratchCapW;
      this.scratch.height = this.scratchCapH;
    }
  }

  private ensurePools(n: number, needBody: boolean): void {
    if (n > this.bufCap) {
      this.bufCap = Math.max(this.bufCap * 2, n, 4096);
      this.idxBuf = new Int16Array(this.bufCap);
      this.colBuf = new Uint32Array(this.bufCap);
      this.markBuf = new Uint8Array(this.bufCap);
      this.bodyBuf = new Uint8Array(this.bufCap);
    }
    this.idxBuf.fill(-1, 0, n);
    this.colBuf.fill(0, 0, n);
    this.markBuf.fill(0, 0, n);
    if (needBody) this.bodyBuf.fill(0, 0, n);
  }

  private poseCacheKey(m: MascotInstance, pose: MascotPose, only?: "armN", skip?: "armN"): string {
    const keys = Object.keys(pose)
      .filter((k) => k !== "_t")
      .sort();
    const parts: (string | number)[] = [
      m.key,
      m.s,
      m.facing || 1,
      m.costume || "",
      m.costumeOpts ? JSON.stringify(m.costumeOpts) : "",
      only || "",
      skip || "",
      this.paletteVersion,
    ];
    if (m.def.guest) parts.push(JSON.stringify(m.def.spec || ""));
    for (const k of keys) {
      const v = pose[k];
      parts.push(`${k}:${typeof v === "number" ? Math.round(v * 1000) / 1000 : String(v)}`);
    }
    if ((pose.tears || 0) >= 0.7) {
      const ph = Math.floor(((((pose._t || 0) * 1.25) % 1) + 1) % 1 * 12);
      parts.push(`tph:${ph}`);
    }
    return parts.join("|");
  }

  drawMascot(ctx: MascotContext2D, m: MascotInstance, opts: DrawMascotOptions = {}): MascotAnchors {
    const only = opts.only ?? m.only;
    const skip = opts.skip ?? m.skip;
    const pose = stablePose(m, m.pose);
    const { fwd, inv, rootX, rootY, sx } = poseTransform(m, pose);
    const ckey = this.poseCacheKey(m, pose, only, skip);
    const hit = this.rasterCache.get(ckey);
    if (hit) {
      this.cacheHits++;
      this.rasterCache.delete(ckey);
      this.rasterCache.set(ckey, hit);
      this.ensureScratch(hit.W, hit.Hh);
      this.scratchCtx?.putImageData(hit.img, 0, 0);
      if (this.scratch) {
        ctx.drawImage(this.scratch as unknown as CanvasImageSource, 0, 0, hit.W, hit.Hh, rootX + hit.dx, rootY + hit.dy, hit.W, hit.Hh);
      }
      const A: MascotAnchors = { feet: [rootX, Math.round(m.y)] };
      for (const k of Object.keys(hit.anchorsLocal)) {
        A[k] = [rootX + hit.anchorsLocal[k][0], rootY + hit.anchorsLocal[k][1]];
      }
      return A;
    }

    this.cacheMisses++;
    const built = m.def.build(pose);
    const { parts, feats, anchors } = built;
    if (built.geo?.shN) {
      anchors.sh = built.geo.shN;
      anchors.shF = built.geo.shF;
    }
    if (m.costume && COSTUMES[m.costume] && built.geo) {
      const extra = COSTUMES[m.costume](m.key, built.geo, pose, m.costumeOpts || {}, m.def.skeleton || "biped");
      parts.push(...extra.parts);
      feats.push(...extra.feats);
    }

    let bodyParts: PartShape[] | null = null;
    if (only === "armN") {
      bodyParts = parts.filter((q) => q.tag !== "armN");
      const keep = parts.filter((q) => q.tag === "armN");
      parts.length = 0;
      parts.push(...keep);
      feats.length = 0;
    } else if (skip === "armN") {
      const keep = parts.filter((q) => q.tag !== "armN");
      parts.length = 0;
      parts.push(...keep);
    }
    parts.sort((a, b) => a.z - b.z);

    const s = m.s;
    const fc = m.facing || 1;
    let bx0 = 1e9;
    let by0 = 1e9;
    let bx1 = -1e9;
    let by1 = -1e9;
    for (const p of parts) {
      const e = extent(p);
      for (const [u, v] of [
        [e[0], e[1]],
        [e[2], e[1]],
        [e[0], e[3]],
        [e[2], e[3]],
      ]) {
        const [X, Y] = fwd(u, v);
        bx0 = Math.min(bx0, X);
        by0 = Math.min(by0, Y);
        bx1 = Math.max(bx1, X);
        by1 = Math.max(by1, Y);
      }
    }
    const ow = s >= 2.4 ? 2 : 1;
    const pad = ow + 2;
    const X0 = Math.floor(bx0) - pad;
    const Y0 = Math.floor(by0) - pad;
    const Wp = Math.ceil(bx1) + pad - X0;
    const Hh = Math.ceil(by1) + pad - Y0;
    if (Wp <= 0 || Hh <= 0 || Wp > 900 || Hh > 900) {
      return { ...anchors, feet: [rootX, Math.round(m.y)] } as MascotAnchors;
    }

    const n = Wp * Hh;
    this.ensurePools(n, !!bodyParts);
    const idx = this.idxBuf;
    const col = this.colBuf;
    const mark = this.markBuf;
    const bodyMask = bodyParts ? this.bodyBuf : null;

    const boxes = parts.map(hitBox);
    const bodyBoxes = bodyParts ? bodyParts.map(hitBox) : [];
    const out = (b: [number, number, number, number], u: number, v: number) => u < b[0] || u > b[2] || v < b[1] || v > b[3];
    for (let j = 0; j < Hh; j++) {
      for (let i = 0; i < Wp; i++) {
        const [u, v] = inv(X0 + i + 0.5, Y0 + j + 0.5);
        if (bodyMask) {
          for (let q = 0; q < bodyParts!.length; q++) {
            if (out(bodyBoxes[q], u, v)) continue;
            if (inside(bodyParts![q], u, v)) {
              bodyMask[j * Wp + i] = 1;
              break;
            }
          }
        }
        for (let k = parts.length - 1; k >= 0; k--) {
          if (out(boxes[k], u, v)) continue;
          const p = parts[k];
          if (!inside(p, u, v)) continue;
          const d = p.sd ?? 1.7;
          let c = p.fill;
          if (p.shade !== p.fill && !inside(p, u + d * 0.55 * fc, v + d)) c = p.shade;
          else if (p.hl && s >= 2 && !inside(p, u - 0.9 * fc, v - 1.3) && inside(p, u + 2.2 * fc, v + 2.2)) c = p.hl;
          idx[j * Wp + i] = k;
          col[j * Wp + i] = this.rgb(c);
          break;
        }
      }
    }

    const outC = this.rgb(OUTLINE);
    // outline: a pixel next to (within ow px, 4-neighbourhood) the figure, or a ridge where a part meets one below
    // it. Same tests in the same order as before, without allocating neighbour lists per pixel.
    const DI = [-1, 1, 0, 0];
    const DJ = [0, 0, -1, 1];
    for (let j = 0; j < Hh; j++) {
      for (let i = 0; i < Wp; i++) {
        const o = j * Wp + i;
        const a = idx[o];
        const pa = a >= 0 ? parts[a] : null;
        for (let r = 1; r <= ow; r++) {
          for (let q = 0; q < 4; q++) {
            const ii = i + DI[q] * r;
            const jj = j + DJ[q] * r;
            if (ii < 0 || jj < 0 || ii >= Wp || jj >= Hh) continue;
            const b = idx[jj * Wp + ii];
            if (a < 0 && b >= 0 && !(bodyMask && bodyMask[o])) mark[o] = 1;
            else if (pa && b >= 0 && b !== a && pa.ol) {
              const pb = parts[b];
              if (pb.z < pa.z - 0.05 && !(pb.z >= pa.z - 0.6 && pb.fill === pa.fill)) mark[o] = 2;
            }
          }
        }
      }
    }
    for (let o = 0; o < n; o++) if (mark[o]) col[o] = outC;

    const C = this.colors;
    const putF = (X: number, Y: number, hex: string) => {
      const i = Math.floor(X) - X0;
      const j = Math.floor(Y) - Y0;
      if (i >= 0 && j >= 0 && i < Wp && j < Hh) col[j * Wp + i] = this.rgb(hex);
    };
    const fillEll = (cx: number, cy: number, rx: number, ry: number, hex: string) => {
      for (let Y = Math.floor(cy - ry - 1); Y <= cy + ry + 1; Y++) {
        for (let X = Math.floor(cx - rx - 1); X <= cx + rx + 1; X++) {
          const dx = (X + 0.5 - cx) / rx;
          const dy = (Y + 0.5 - cy) / ry;
          if (dx * dx + dy * dy <= 1) putF(X, Y, hex);
        }
      }
    };
    const line = (pts: [number, number][], hex: string, w: number) => {
      for (let q = 0; q < pts.length - 1; q++) {
        let x0 = Math.round(pts[q][0]);
        let y0 = Math.round(pts[q][1]);
        const x1 = Math.round(pts[q + 1][0]);
        const y1 = Math.round(pts[q + 1][1]);
        const dx = Math.abs(x1 - x0);
        const dy = -Math.abs(y1 - y0);
        const sxx = x0 < x1 ? 1 : -1;
        const syy = y0 < y1 ? 1 : -1;
        let e = dx + dy;
        for (let g = 0; g < 400; g++) {
          for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) putF(x0 + a - (w >> 1), y0 + b - (w >> 1), hex);
          if (x0 === x1 && y0 === y1) break;
          const e2 = 2 * e;
          if (e2 >= dy) {
            e += dy;
            x0 += sxx;
          }
          if (e2 <= dx) {
            e += dx;
            y0 += syy;
          }
        }
      }
    };
    const stamp = (rows: string[], cx: number, cy: number, flip: boolean, pal: Record<string, string>) => {
      const h = rows.length;
      const w = rows[0].length;
      const x0 = Math.round(cx - w / 2);
      const y0 = Math.round(cy - h / 2);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const ch = rows[j][flip ? w - 1 - i : i];
          if (ch !== "." && ch !== " ") putF(x0 + i, y0 + j, pal[ch]);
        }
      }
    };

    const PAL = { "#": C.eye, w: C.white, r: C.mouth, p: C.tongue, b: C.tear };
    const eyeSpots: { at: [number, number]; side: number; mode: EyeMode }[] = [];
    const big = s >= 2;
    const eyeMode: EyeMode = pose.eyes || "dot";
    const lookX = pose.lookX || 0;
    const lookY = pose.lookY || 0;

    for (const ft of feats) {
      if (ft.t === "ring") {
        const [cx, cy] = fwd(...ft.f!(ft.x!, ft.y!));
        const r = ft.r! * s;
        const pts: [number, number][] = [];
        for (let a = 0; a <= 16; a++) {
          pts.push([cx + Math.cos((a / 16) * TAU) * r, cy + Math.sin((a / 16) * TAU) * r * 0.9]);
        }
        line(pts, OUTLINE, s >= 2.4 ? 2 : 1);
        continue;
      }
      if (ft.t === "lines") {
        line(
          ft.pts!.map(([a, b]) => {
            const p2: [number, number] = ft.f ? ft.f(a, b) : [a, b];
            return fwd(p2[0], p2[1]);
          }),
          OUTLINE,
          1
        );
        continue;
      }
      if (ft.t === "dots") {
        for (const pt of ft.pts!) {
          const [X, Y] = fwd(pt[0], pt[1]);
          if (s >= 2) fillEll(X, Y, 0.45 * s, 0.45 * s, ft.color!);
          else putF(X, Y, ft.color!);
        }
        continue;
      }
      if (ft.t === "seeds") {
        if (!big) {
          const [X, Y] = fwd(...ft.pts![0]);
          putF(X, Y, "#ffe9a8");
          const [X2, Y2] = fwd(...ft.pts![1]);
          putF(X2, Y2, "#ffe9a8");
          continue;
        }
        for (const pt of ft.pts!) {
          const [X, Y] = fwd(pt[0], pt[1]);
          fillEll(X, Y, 0.35 * s, 0.5 * s, "#ffe9a8");
        }
        continue;
      }
      const [lx, ly] = ft.f!(ft.x!, ft.y!);
      if (ft.t === "blush") {
        const k = pose.blush ?? 1;
        if (k <= 0) continue;
        const [X, Y] = fwd(lx, ly);
        const puff = 1 + (pose.cheek || 0) * 0.5;
        fillEll(X, Y, ft.rx! * s * puff * sx, ft.ry! * s * puff * (k > 1.2 ? 1.25 : 1), C.pink);
        continue;
      }
      if (ft.t === "eye") {
        const [X, Y] = fwd(lx + lookX * 0.7, ly + lookY * 0.7);
        const mode: EyeMode = eyeMode === "squeeze" ? (ft.side! * fc < 0 ? "squeeze_l" : "squeeze_r") : eyeMode;
        eyeSpots.push({ at: fwd(lx, ly), side: ft.side!, mode });
        if (!big) {
          const rows = EYE_ST[mode] || EYE_ST.dot;
          stamp(rows, X, Y, fc < 0 && rows[0].includes("w"), PAL);
          continue;
        }
        const [erx, ery] = m.def.eye || EYE_DIMS_FALLBACK;
        const w = s >= 2.4 ? 2 : 1;
        const Rdim = (mul: number): [number, number] => [erx * s * mul, ery * s * mul];
        if (mode === "dot" || mode === "wide" || mode === "sad" || mode === "star") {
          const [rx, ry] = Rdim(mode === "wide" ? 1.3 : 1);
          const cx = Math.round(X);
          const cy = Math.round(Y);
          fillEll(cx, cy, rx, ry, C.eye);
          fillEll(cx - rx * 0.35 * fc, cy - ry * 0.42, rx * 0.42, ry * 0.32, C.white);
          fillEll(cx + rx * 0.35 * fc, cy + ry * 0.45, rx * 0.18, ry * 0.14, C.white);
        } else if (mode === "teary") {
          const [rx, ry] = Rdim(1.12);
          const cx = Math.round(X);
          const cy = Math.round(Y);
          fillEll(cx, cy, rx, ry, C.eye);
          for (let yy = Math.floor(cy + ry * 0.35); yy <= cy + ry; yy++) {
            for (let xx = Math.floor(cx - rx); xx <= cx + rx; xx++) {
              const dx = (xx + 0.5 - cx) / rx;
              const dy = (yy + 0.5 - cy) / ry;
              if (dx * dx + dy * dy <= 1) putF(xx, yy, C.tearD);
            }
          }
          fillEll(cx - rx * 0.3 * fc, cy - ry * 0.36, rx * 0.5, ry * 0.36, C.white);
          fillEll(cx + rx * 0.36 * fc, cy + ry * 0.2, rx * 0.24, ry * 0.18, C.white);
          fillEll(cx - rx * 0.05 * fc, cy + ry * 0.62, rx * 0.5, ry * 0.12, C.tear);
        } else if (mode === "blink") {
          const [rx] = Rdim(1.1);
          line([[X - rx, Y + 1], [X + rx, Y + 1]], C.eye, w);
        } else if (mode === "happy") {
          const [rx, ry] = Rdim(1.2);
          line(
            [
              [X - rx, Y + ry * 0.4],
              [X - rx * 0.45, Y - ry * 0.35],
              [X, Y - ry * 0.5],
              [X + rx * 0.45, Y - ry * 0.35],
              [X + rx, Y + ry * 0.4],
            ],
            C.eye,
            w
          );
        } else if (mode === "closed") {
          const [rx, ry] = Rdim(1.2);
          line(
            [
              [X - rx, Y - ry * 0.1],
              [X - rx * 0.45, Y + ry * 0.45],
              [X, Y + ry * 0.55],
              [X + rx * 0.45, Y + ry * 0.45],
              [X + rx, Y - ry * 0.1],
            ],
            C.eye,
            w
          );
        } else if (mode.startsWith("squeeze")) {
          const [rx, ry] = Rdim(1.1);
          const d = mode === "squeeze_l" ? 1 : -1;
          line([[X - rx * d, Y - ry * 0.7], [X + rx * d, Y], [X - rx * d, Y + ry * 0.7]], C.eye, w);
        } else if (mode === "spiral") {
          const [rx] = Rdim(1.1);
          const pts: [number, number][] = [];
          for (let a = 0; a < 14; a += 0.5) pts.push([X + Math.cos(a) * ((rx * a) / 14), Y + Math.sin(a) * ((rx * a) / 14)]);
          line(pts, C.eye, 1);
        }
        continue;
      }
      if (ft.t === "mouth") {
        const mode: MouthMode = pose.mouth || "smile";
        const [X, Y] = fwd(lx, ly);
        if (!big) {
          const rows = MOUTH_ST[mode] || MOUTH_ST.smile;
          stamp(rows, X, Y, false, PAL);
          continue;
        }
        const w = s >= 2.4 ? 2 : 1;
        const u = s;
        if (mode === "smile" || mode === "n" || mode === "chew" || mode === "w") {
          if (mode === "w" || mode === "chew") {
            line(
              [
                [X - 2.2 * u, Y - 0.3 * u],
                [X - 1.1 * u, Y + 0.7 * u],
                [X, Y - 0.1 * u],
                [X + 1.1 * u, Y + 0.7 * u],
                [X + 2.2 * u, Y - 0.3 * u],
              ],
              C.eye,
              w
            );
          } else {
            line(
              [
                [X - 1.6 * u, Y - 0.2 * u],
                [X - 0.6 * u, Y + 0.6 * u],
                [X + 0.6 * u, Y + 0.6 * u],
                [X + 1.6 * u, Y - 0.2 * u],
              ],
              C.eye,
              w
            );
          }
        } else if (mode === "flat" || mode === "i" || mode === "small") {
          line([[X - 1.4 * u, Y + 0.2 * u], [X + 1.4 * u, Y + 0.2 * u]], C.eye, w);
        } else if (mode === "frown") {
          line([[X - 1.5 * u, Y + 0.6 * u], [X, Y - 0.3 * u], [X + 1.5 * u, Y + 0.6 * u]], C.eye, w);
        } else if (mode === "wavy") {
          line(
            [
              [X - 2 * u, Y],
              [X - 1 * u, Y - 0.6 * u],
              [X, Y],
              [X + 1 * u, Y - 0.6 * u],
              [X + 2 * u, Y],
            ],
            C.eye,
            w
          );
        } else if (mode === "wail") {
          const rx = 2.0 * u;
          const ry = 1.9 * u;
          const cy = Y + 1.3 * u;
          const inW = (x: number, y: number, g: number) => {
            const dx = (x + 0.5 - X) / (rx + g);
            const dy = (y + 0.5 - cy) / (ry + g);
            return dx * dx + dy * dy <= 1 && y + 0.5 <= cy + ry * 0.38 + g;
          };
          for (let yy = Math.floor(cy - ry - w - 1); yy <= cy + ry + w; yy++) {
            for (let xx = Math.floor(X - rx - w - 1); xx <= X + rx + w; xx++) {
              if (inW(xx, yy, 0)) putF(xx, yy, yy + 0.5 > cy + ry * 0.38 - 1.1 * u ? C.tongue : C.mouth);
              else if (inW(xx, yy, w)) putF(xx, yy, OUTLINE);
            }
          }
        } else {
          const DIMS: Record<string, [number, number]> = {
            open: [1.8, 1.5],
            a: [1.8, 1.6],
            e: [1.7, 1.1],
            o: [1.1, 1.3],
            u: [0.8, 0.9],
            grin: [2.4, 1.6],
            chomp: [1.9, 1.6],
          };
          const dims = DIMS[mode] || [1.5, 1.2];
          const rx = dims[0] * u;
          const ry = dims[1] * u;
          const cy = mode === "grin" ? Y + ry * 0.3 : Y + ry * 0.4;
          fillEll(X, cy, rx + w, ry + w, OUTLINE);
          fillEll(X, cy, rx, ry, C.mouth);
          if (rx > 3 && ry > 3) fillEll(X, cy + ry * 0.45, rx * 0.62, ry * 0.42, C.tongue);
        }
      }
    }

    // worry brows + tears
    const worry = Math.max(pose.worry || 0, eyeMode === "sad" || eyeMode === "teary" ? 1 : 0);
    const tears = pose.tears || 0;
    const [erx, ery] = m.def.eye || EYE_DIMS_FALLBACK;
    for (const e of eyeSpots) {
      const [X, Y] = e.at;
      const so = e.side * fc;
      if (e.mode === "happy" && worry < 0.3) continue;
      if (worry >= 0.3) {
        const k = Math.min(1, worry);
        if (!big) line([[X + so * 1.5, Y - 3], [X - so * 0.5, Y - 3 - Math.round(k)]], C.eye, 1);
        else {
          const rx = erx * s;
          const ry = ery * s;
          const lift = ry * (0.25 + 0.6 * k);
          line([[X + so * rx * 1.5, Y - ry * 1.8], [X - so * rx * 0.7, Y - ry * 1.8 - lift]], C.eye, s >= 2.4 ? 2 : 1);
        }
      }
      if (tears < 0.25) continue;
      const ph = (((((pose._t || 0) * 1.25 + (e.side > 0 ? 0.5 : 0)) % 1) + 1) % 1);
      if (!big) {
        if (e.mode !== "teary") {
          putF(X - 1, Y + 2, C.tear);
          putF(X, Y + 2, C.tear);
        }
        if (tears >= 0.7) {
          const x = Math.floor(X + so * 1.2);
          const count = tears > 1.1 ? 3 : 2;
          for (let j = 0; j < count; j++) putF(x, Y + 3 + j, C.tear);
          if (ph < 0.8) putF(x, Y + 4 + count + Math.floor(ph * 3), C.tearD);
        }
        continue;
      }
      const rx = erx * s;
      const ry = ery * s;
      const w = s >= 2.4 ? 2 : 1;
      if (e.mode !== "teary") line([[X - rx * 0.9, Y + ry + w * 0.5], [X + rx * 0.9, Y + ry + w * 0.5]], C.tear, w);
      if (tears >= 0.7) {
        const x0 = X + so * rx * 0.75;
        const y0 = Y + ry * 0.8;
        const L = s * (2.6 + (tears - 0.7) * 8);
        const ww = w + (tears > 1.2 ? 1 : 0);
        const pts: [number, number][] = [];
        for (let k = 0; k <= 6; k++) {
          const u = k / 6;
          pts.push([x0 + so * u * u * s * 0.9, y0 + u * L]);
        }
        line(
          pts.map(([px, py]) => [px + so * ww * 0.6, py]),
          C.tearD,
          ww
        );
        line(pts, C.tear, ww);
        putF(pts[1][0] - so * 0.4, pts[1][1], C.white);
        const end = pts[6];
        if (ph < 0.85) {
          const dy = ph * s * 5;
          fillEll(end[0] + so * 0.5, end[1] + s * 1.2 + dy, s * 0.55 + 0.4, s * 0.7 + 0.4, C.tear);
          putF(end[0], end[1] + s * 1.2 + dy - s * 0.3, C.white);
        }
      }
    }

    this.ensureScratch(Wp, Hh);
    const img = this.scratchCtx!.createImageData(Wp, Hh);
    const u32 = new Uint32Array(img.data.buffer);
    for (let o = 0; o < n; o++) if (idx[o] >= 0 || mark[o]) u32[o] = col[o];
    this.scratchCtx!.putImageData(img, 0, 0);
    if (this.scratch) {
      ctx.drawImage(this.scratch as unknown as CanvasImageSource, 0, 0, Wp, Hh, X0, Y0, Wp, Hh);
    }

    const A: MascotAnchors = { feet: [rootX, Math.round(m.y)] };
    const anchorsLocal: Record<string, [number, number]> = {};
    for (const k of Object.keys(anchors)) {
      const pt = anchors[k];
      if (!pt) continue;
      const [X, Y] = fwd(pt[0], pt[1]);
      A[k] = [X, Y];
      anchorsLocal[k] = [X - rootX, Y - rootY];
    }
    if (this.rasterCache.size >= RASTER_CACHE_MAX) {
      const oldest = this.rasterCache.keys().next().value;
      if (oldest !== undefined) this.rasterCache.delete(oldest);
    }
    this.rasterCache.set(ckey, { img, dx: X0 - rootX, dy: Y0 - rootY, W: Wp, Hh, anchorsLocal });
    return A;
  }
}

export const defaultMascotCast = new MascotCastRegistry();
export const defaultMotionRegistry = new MotionRegistry(BUILTIN_ACTIONS, applyReach);
// the default registries start with タヌ Studio's shared pack (labs/mascot-motion), see sharedPack.ts
installMascotPacks(defaultMotionRegistry, defaultMascotCast);

let storyPacksOwner: object | null = null;

/**
 * A stage puts its story's motions and guests into the default registries (the people and actors it draws read them).
 * `owner` is that stage (any object it keeps): releasing puts the shared pack back only while it is still the last
 * stage that claimed — a stage leaving after another one claimed (a story switch, a second stage) used to wipe the
 * other's motions, which then idled.
 */
export function claimStoryPacks(owner: object, story: { mascotMotions?: unknown; mascotCast?: unknown }): void {
  installMascotPacks(defaultMotionRegistry, defaultMascotCast, story);
  storyPacksOwner = owner;
}

export function releaseStoryPacks(owner: object): void {
  if (storyPacksOwner !== owner) return;
  installMascotPacks(defaultMotionRegistry, defaultMascotCast);
  storyPacksOwner = null;
}

export const makeMascot = (
  key: string,
  x: number,
  y: number,
  opts?: { s?: number; facing?: 1 | -1; action?: string; seed?: number; costume?: string; costumeOpts?: { kasa?: boolean } }
) => defaultMascotCast.makeMascot(key, x, y, opts);

export const updatePose = (m: MascotInstance, time: number, motionReg: MotionRegistry = defaultMotionRegistry) =>
  defaultMascotCast.updatePose(m, time, motionReg);

export const drawMascot = (ctx: MascotContext2D, m: MascotInstance, opts?: DrawMascotOptions) =>
  defaultMascotCast.drawMascot(ctx, m, opts);

export const clearRasterCache = () => defaultMascotCast.clearRasterCache();
export const rasterCacheStats = () => defaultMascotCast.rasterCacheStats();
