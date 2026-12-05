/**
 * TypeScript types for the procedural pixel-art mascot engine (タヌ Studio core).
 */
import type { Ctx } from "../proc/pixelKit";

export type EaseName = "linear" | "in" | "out" | "inOut" | "back" | "bounce" | "step";
export type CubicBezierTuple = [number, number, number, number];
export type EaseSpec = EaseName | CubicBezierTuple;
export type DuetLayerOrder = "auto" | "AB" | "BA" | "splitA" | "splitB" | "wrapA" | "wrapB";
export type EyeMode =
  | "dot"
  | "blink"
  | "happy"
  | "closed"
  | "wide"
  | "squeeze"
  | "sad"
  | "spiral"
  | "star"
  | "teary"
  | (string & {});

export type MouthMode =
  | "smile"
  | "w"
  | "open"
  | "a"
  | "e"
  | "i"
  | "o"
  | "u"
  | "flat"
  | "wavy"
  | "frown"
  | "grin"
  | "chomp"
  | "chew"
  | "small"
  | "wail"
  | (string & {});

export interface MascotPose {
  sq: number;
  lean: number;
  hop: number;
  roll: number;
  headX: number;
  headY: number;
  headTilt: number;
  armL: number;
  armR: number;
  armFront: number;
  /** 0..1: the body turns toward its partner, the far arm comes to the front from its shoulder (a hug) */
  armLTurn?: number;
  armMain?: number;
  armRLen?: number;
  armLLen?: number;
  reachR?: number;
  reachL?: number;
  armRX?: number;
  armRY?: number;
  armRBend?: number;
  legL: number;
  legR: number;
  footLx: number;
  footRx: number;
  tail: number;
  leaf: number;
  turn: number;
  lookX: number;
  lookY: number;
  blush: number;
  cheek: number;
  eyes: EyeMode;
  mouth: MouthMode;
  tears: number;
  worry: number;
  x?: number;
  gait?: number;
  rodA?: number;
  rodBend?: number;
  wingLX?: number;
  wingLY?: number;
  /** Scene time (used for deterministic falling tears). */
  _t?: number;
  [field: string]: number | string | undefined;
}

export interface MascotKeyframe {
  t: number;
  ease?: EaseSpec;
  eases?: Record<string, EaseSpec>;
  emit?: string;
  eyes?: EyeMode;
  mouth?: MouthMode;
  [field: string]: number | string | EaseSpec | Record<string, EaseSpec> | undefined;
}

export interface MascotMotion {
  dur: number;
  loop?: boolean;
  interp?: "hold" | "channel";
  base?: string;
  main?: "R" | "L";
  keys: MascotKeyframe[];
  _filled?: Record<string, unknown>[];
  _channels?: Record<string, { t: number; v: unknown; ease?: EaseSpec }[]>;
}

export interface MascotDuet {
  dur: number;
  interp?: "hold" | "channel";
  base?: string;
  sep?: number;
  layerOrder?: DuetLayerOrder;
  main?: { A?: "R" | "L"; B?: "R" | "L" };
  contact?: {
    A?: { R?: [number, number, number?]; L?: [number, number, number?] };
    B?: { R?: [number, number, number?]; L?: [number, number, number?] };
  };
  tracks: {
    A: MascotKeyframe[];
    B: MascotKeyframe[];
  };
}

export interface BipedGuestSpec {
  kind: "biped";
  name: string;
  ears?: "round" | "pointy" | "long" | "eyes" | "none";
  tail?: "bushy" | "curl" | "none";
  whiskers?: boolean;
  stripes?: boolean;
  bowtie?: string;
  height?: number;
  eye?: [number, number];
  colors: Record<string, string>;
}

export interface BirdGuestSpec {
  kind: "bird";
  name: string;
  colors: Record<string, string>;
}

export type GuestSpec = BipedGuestSpec | BirdGuestSpec;

export interface CharacterPack {
  palette?: Record<string, string>;
  guests?: Record<string, GuestSpec>;
}

export type MotionPack = Record<string, MascotMotion | MascotDuet>;

export interface MascotAnchors {
  hand?: [number, number];
  handF?: [number, number];
  mouth?: [number, number];
  top?: [number, number];
  eyeL?: [number, number];
  eyeR?: [number, number];
  sh?: [number, number];
  shF?: [number, number];
  feet: [number, number];
  [k: string]: [number, number] | undefined;
}

export interface PartShape {
  type: "e" | "c" | "p";
  z: number;
  g: unknown;
  fill: string;
  shade: string;
  ol: boolean;
  sd?: number;
  clipY?: number;
  clipTop?: number;
  hl?: string;
  tag?: string;
}

export interface FeatureShape {
  t: string;
  x?: number;
  y?: number;
  rx?: number;
  ry?: number;
  r?: number;
  side?: number;
  color?: string;
  pts?: [number, number][];
  f?: ((x: number, y: number) => [number, number]) & { rot?: number };
}

export interface BuiltMascotGeometry {
  parts: PartShape[];
  feats: FeatureShape[];
  anchors: Omit<MascotAnchors, "feet"> & { feet?: [number, number] };
  geo?: {
    f: ((x: number, y: number) => [number, number]) & { rot: number };
    t: number;
    fx: number;
    shN?: [number, number];
    hN?: [number, number];
    shF?: [number, number];
    hF?: [number, number];
    fz?: number;
    /** the far arm's duet layer tag ("armN" when it is drawn over the partner) */
    ftag?: string;
    tb?: [number, number];
    eyes?: [number, number][];
    muzzle?: [number, number];
  };
}

export interface MascotDef {
  name: string;
  skeleton: "biped" | "wing" | "nub" | "bird";
  height: number;
  stride: number;
  bounds: [number, number, number, number];
  eye: [number, number];
  wingReach?: boolean;
  /** duet contact points on this body sit this much higher than on a tanu-height body (a crane on its legs) */
  hugLift?: number;
  guest?: boolean;
  spec?: GuestSpec;
  build: (pose: MascotPose) => BuiltMascotGeometry;
}

export interface SpringNode {
  v: number;
  vel: number;
}

export interface MascotSpringState {
  leaf: SpringNode;
  tail: SpringNode;
  headTilt: SpringNode;
  prevX: number;
  prevHop: number;
  prevLean: number;
}

export interface MascotLipMark {
  t: number;
  v: string;
}

export interface MascotLipTimeline {
  marks: MascotLipMark[];
  duration: number;
  audioDur?: number;
  scale?: number;
  env?: number[];
  vv?: [number, string][];
}

export interface MascotInstance {
  key: string;
  def: MascotDef;
  x: number;
  y: number;
  s: number;
  facing: 1 | -1;
  action: string;
  actionStart: number;
  prevAction?: string;
  prevStart?: number;
  seed: number;
  dist: number;
  costume?: string;
  costumeOpts?: { kasa?: boolean };
  turnOverride?: number;
  eyesOverride?: EyeMode;
  lip?: MascotLipTimeline | null;
  lipStart?: number;
  only?: "armN";
  skip?: "armN";
  springs?: MascotSpringState;
  pose: MascotPose;
  baseX?: number;
  dir?: number;
}

export interface DrawMascotOptions {
  only?: "armN";
  skip?: "armN";
}

export interface RasterCacheStats {
  size: number;
  hits: number;
  misses: number;
}

export type MascotActionFn = (t: number, m: MascotInstance) => Partial<MascotPose>;
export type MascotContext2D = Ctx;
