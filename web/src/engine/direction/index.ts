/**
 * The direction kit: one reusable system for how a lesson LOOKS (visual), MOVES (motion), is SHOT (camera) and CUT
 * (edit). A lesson opts in with `story.direction` — a preset name, or { preset, autoShots, visual, motion, camera,
 * edit } to change parts of one — and every scene, line and caption follows it; a line's own `shot` / `camera` and a
 * scene's own `transition` still win. Without `story.direction` the player is as it always was.
 *
 * Data (shot ladder, moves, transitions, presets, rules) lives in directions.json, which the validator and the MCP
 * tools read too (mcp-server/direction.py). The method behind it: .claude/skills/jp-pixel-story/references/direction.md.
 */
import { cinemaSceneKind, resolveCast, sceneBackdropRef, visibleActors } from "../cinemaModel";
import type { StoryData, StoryScene } from "../../types/story";
import data from "./directions.json";
import { planShots, type CameraGrammar, type PlanLine, type PlannedShot } from "./shots";
import { cssEasing, springToCss, type SpringConfig } from "./timing";
import type { EditGrammar } from "./transitions";

export * from "./shots";
export * from "./timing";
export * from "./transitions";

export type PresetName = keyof typeof data.presets;
export const PRESETS = Object.keys(data.presets) as PresetName[];
export const DEFAULT_PRESET: PresetName = "storybook";

export interface Grade {
  multiply?: [string, number];
  screen?: [string, number];
}

export interface VisualDirection {
  palette: string;
  light: string;
  texture: string;
  typography: string;
  characters: string;
  hierarchy: string;
  artPrompt: string;
  grade: Grade | null;
  /** brightness of a bust that listens while the other speaks (1 = no dimming) */
  dimListener: number;
  telopColor: "shu" | "gold" | "ai" | "white";
  telopPop: "steps" | "spring";
}

export interface MotionDirection {
  tempo: string;
  fast: number;
  base: number;
  slow: number;
  enter: string;
  exit: string;
  move: string;
  spring: SpringConfig;
  stagger: number;
}

export interface Direction {
  preset: PresetName;
  /** pick a shot for every line from the camera grammar (default true) */
  autoShots: boolean;
  visual: VisualDirection;
  motion: MotionDirection;
  camera: CameraGrammar;
  edit: EditGrammar;
}

export interface DirectionSpec {
  preset?: string;
  autoShots?: boolean;
  visual?: Partial<VisualDirection>;
  motion?: Partial<MotionDirection>;
  camera?: Partial<CameraGrammar>;
  edit?: Partial<EditGrammar>;
}

/** the lesson's direction (its preset with its own changes on top), or null when it has none */
export function resolveDirection(story: { direction?: string | DirectionSpec | null }): Direction | null {
  const raw = story.direction;
  if (!raw) return null;
  const spec: DirectionSpec = typeof raw === "string" ? { preset: raw } : raw;
  const name = (spec.preset && spec.preset in data.presets ? spec.preset : DEFAULT_PRESET) as PresetName;
  const p = data.presets[name];
  return {
    preset: name,
    autoShots: spec.autoShots !== false,
    visual: { ...(p.visual as VisualDirection), ...(spec.visual ?? {}) },
    motion: { ...(p.motion as MotionDirection), ...(spec.motion ?? {}) },
    camera: { ...(p.camera as CameraGrammar), ...(spec.camera ?? {}) },
    edit: { ...(p.edit as EditGrammar), ...(spec.edit ?? {}) },
  };
}

/** CSS custom properties of the player for a direction (the HTML layer moves with the canvas) */
export function directionCssVars(dir: Direction): Record<string, string> {
  const m = dir.motion;
  const pop = springToCss(m.spring);
  return {
    "--dir-fast": `${m.fast}s`,
    "--dir-base": `${m.base}s`,
    "--dir-slow": `${m.slow}s`,
    "--dir-enter-ease": cssEasing(m.enter),
    "--dir-exit-ease": cssEasing(m.exit),
    "--dir-move-ease": cssEasing(m.move),
    "--dir-stagger": `${m.stagger}s`,
    "--dir-spring-ease": pop.easing,
    "--dir-spring-dur": `${Math.min(1.2, pop.durationSec).toFixed(3)}s`,
  };
}

const spokenScene = (s: StoryScene) => cinemaSceneKind(s.type) !== "outro" && cinemaSceneKind(s.type) !== "intro" && s.lines.some((l) => l.voice);

/**
 * The planned shot of every line of scene `idx`, by line id (lines with their own `camera` are not in it). Empty
 * when the lesson has no direction or turned autoShots off — explicit `shot`s are planned either way.
 */
export function planScene(story: StoryData, idx: number, dir: Direction | null): Map<string, PlannedShot> {
  const scene = story.scenes[idx];
  const out = new Map<string, PlannedShot>();
  if (!scene) return out;
  const kind = cinemaSceneKind(scene.type);
  if (kind === "intro") return out;
  const cast = { ...resolveCast(story), ...(scene.cast ?? {}) };
  const sides = visibleActors(scene);
  let prev: StoryScene | undefined;
  for (let i = idx - 1; i >= 0; i--) {
    if (cinemaSceneKind(story.scenes[i].type) !== "intro") {
      prev = story.scenes[i];
      break;
    }
  }
  let lastSpoken = -1;
  story.scenes.forEach((s, i) => {
    if (spokenScene(s)) lastSpoken = i;
  });
  const grammar: CameraGrammar = dir
    ? dir.camera
    : { establish: "ws", dialogue: "ws", reaction: "ws", narrator: "ws", emphasis: "ws", shock: "ws", song: "ws", closing: "ws", handheld: false };
  const plan = planShots({
    lines: scene.lines as unknown as PlanLine[],
    sides,
    voiceOf: { left: cast.left?.voice, right: cast.right?.voice },
    people: Object.keys(scene.people ?? {}),
    newPlace: !prev || sceneBackdropRef(prev, null) !== sceneBackdropRef(scene, null),
    closing: idx === lastSpoken,
    camera: grammar,
  });
  scene.lines.forEach((line, i) => {
    const shot = plan[i];
    if (!shot) return;
    if (!dir?.autoShots && shot.rule !== "explicit") return;
    if (kind === "outro" && shot.rule !== "explicit") return;
    out.set(line.id, shot);
  });
  return out;
}
