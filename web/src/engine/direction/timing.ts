/**
 * Motion timing for the direction kit, in the shape of Remotion's helpers (interpolate, spring, Easing,
 * measureSpring) so a motion written for one reads the same in the other, but pure and dependency-free: every value
 * is a function of seconds on the scene clock, so the live player and the exporter's virtual clock draw the same
 * frame.
 *
 * Named easings are the easings.net cubic-béziers, the SAME curves the CSS side uses (`cssEasing`), so a caption that
 * pops in CSS and an actor that slides on the canvas share one feel.
 */
import { cubicBezier } from "../mascot/keyframes";

export type EaseFn = (k: number) => number;

/** [x1, y1, x2, y2] of each named easing (easings.net); "linear" is the identity */
export const BEZIERS: Record<string, [number, number, number, number]> = {
  inSine: [0.12, 0, 0.39, 0],
  outSine: [0.61, 1, 0.88, 1],
  inOutSine: [0.37, 0, 0.63, 1],
  inQuad: [0.11, 0, 0.5, 0],
  outQuad: [0.5, 1, 0.89, 1],
  inOutQuad: [0.45, 0, 0.55, 1],
  inCubic: [0.32, 0, 0.67, 0],
  outCubic: [0.33, 1, 0.68, 1],
  inOutCubic: [0.65, 0, 0.35, 1],
  inBack: [0.36, 0, 0.66, -0.56],
  outBack: [0.34, 1.56, 0.64, 1],
  inOutBack: [0.68, -0.6, 0.32, 1.6],
};

export const EASING_NAMES = ["linear", ...Object.keys(BEZIERS)] as const;

const linear: EaseFn = (k) => k;

/** a named easing, a [x1, y1, x2, y2] bezier or a spring config; anything else is linear */
export function resolveEasing(spec: unknown): EaseFn {
  if (typeof spec === "string") {
    const b = BEZIERS[spec];
    return b ? cubicBezier(b[0], b[1], b[2], b[3]) : linear;
  }
  if (Array.isArray(spec) && spec.length === 4 && spec.every((n) => typeof n === "number" && Number.isFinite(n))) {
    return cubicBezier(spec[0], spec[1], spec[2], spec[3]);
  }
  if (spec && typeof spec === "object" && "stiffness" in spec) return springEasing(spec as SpringConfig);
  return linear;
}

/** CSS `animation-timing-function` of a named easing (the same curve as resolveEasing) */
export function cssEasing(name: string | undefined): string {
  const b = name ? BEZIERS[name] : undefined;
  return b ? `cubic-bezier(${b.join(", ")})` : "linear";
}

export type Extrapolate = "clamp" | "extend" | "identity";

/**
 * Map `input` from `inRange` to `outRange` (both the same length ≥ 2, `inRange` increasing), Remotion's
 * `interpolate`: piecewise, each segment eased by `easing`; outside the range "clamp" (default), "extend" (keep the
 * slope) or "identity" (return the input).
 */
export function interpolate(
  input: number,
  inRange: readonly number[],
  outRange: readonly number[],
  opts: { easing?: EaseFn; extrapolateLeft?: Extrapolate; extrapolateRight?: Extrapolate } = {}
): number {
  if (inRange.length !== outRange.length || inRange.length < 2) throw new Error("interpolate: ranges need the same length ≥ 2");
  for (let i = 1; i < inRange.length; i++) {
    if (!(inRange[i] > inRange[i - 1])) throw new Error("interpolate: inRange must be strictly increasing");
  }
  const easing = opts.easing ?? linear;
  const n = inRange.length;
  if (input < inRange[0]) {
    const mode = opts.extrapolateLeft ?? "clamp";
    if (mode === "clamp") return outRange[0];
    if (mode === "identity") return input;
  }
  if (input > inRange[n - 1]) {
    const mode = opts.extrapolateRight ?? "clamp";
    if (mode === "clamp") return outRange[n - 1];
    if (mode === "identity") return input;
  }
  let i = 1;
  while (i < n - 1 && input > inRange[i]) i++;
  const a = inRange[i - 1];
  const b = inRange[i];
  const u = (input - a) / (b - a);
  // inside: eased; outside ("extend"): the segment's straight line, as Remotion does
  const k = u >= 0 && u <= 1 ? easing(u) : u;
  return outRange[i - 1] + (outRange[i] - outRange[i - 1]) * k;
}

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
  /** stop at the target instead of passing it */
  overshootClamping?: boolean;
}

export const DEFAULT_SPRING: Required<SpringConfig> = { stiffness: 100, damping: 10, mass: 1, overshootClamping: false };

/**
 * Position of a damped spring released at 0 toward 1 after `t` seconds (Remotion's `spring`, solved in closed form:
 * the same curve at any frame rate). Under-damped springs pass 1 and settle back (the bounce).
 */
export function spring(t: number, config: Partial<SpringConfig> = {}): number {
  const { stiffness: k, damping: c, mass: m, overshootClamping } = { ...DEFAULT_SPRING, ...config };
  if (t <= 0) return 0;
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  let d: number;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    d = Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  } else if (zeta === 1) {
    d = Math.exp(-w0 * t) * (1 + w0 * t);
  } else {
    const s = Math.sqrt(zeta * zeta - 1);
    const r1 = -w0 * (zeta - s);
    const r2 = -w0 * (zeta + s);
    d = (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  }
  const x = 1 - d;
  return overshootClamping ? Math.min(1, x) : x;
}

/** seconds until the spring stays within `threshold` of its target (Remotion's measureSpring) */
export function measureSpring(config: Partial<SpringConfig> = {}, threshold = 0.005): number {
  const step = 1 / 600;
  let last = 0;
  for (let t = step; t < 10; t += step) {
    if (Math.abs(1 - spring(t, config)) > threshold) last = t;
  }
  return Math.round((last + step) * 1000) / 1000;
}

/** the spring as an easing over its own settle time: k 0..1 → position (may pass 1) */
export function springEasing(config: Partial<SpringConfig>): EaseFn {
  const T = measureSpring(config);
  return (k) => (k >= 1 ? 1 : spring(k * T, config));
}

/**
 * The spring as a CSS `linear()` easing + its duration, so an HTML element (a telop, a choice card) bounces with the
 * same spring the canvas uses.
 */
export function springToCss(config: Partial<SpringConfig>, samples = 24): { easing: string; durationSec: number } {
  const T = measureSpring(config);
  const pts: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const k = i / samples;
    const v = i === samples ? 1 : spring(k * T, config);
    pts.push(i === 0 || i === samples ? `${+v.toFixed(4)}` : `${+v.toFixed(4)} ${+(k * 100).toFixed(2)}%`);
  }
  return { easing: `linear(${pts.join(", ")})`, durationSec: T };
}

/** delay of the i-th element of a group that appears one after another */
export function stagger(i: number, step: number, max = Infinity): number {
  return Math.min(Math.max(0, i) * step, max);
}

/** 0..1 progress of an element that starts `delay` s into `t` and takes `dur` s */
export function progress(t: number, delay: number, dur: number): number {
  if (dur <= 0) return t >= delay ? 1 : 0;
  return Math.max(0, Math.min(1, (t - delay) / dur));
}
