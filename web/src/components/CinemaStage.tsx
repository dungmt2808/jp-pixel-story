import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { retroAudio } from "../audio/chiptune";
import { resolveBgmTheme, sfxUrl } from "../audio/themes";
import { LEGACY_BADGE_OVERLAY, OVERLAYS, OVERLAYS_OVER_GRADE, drawBackdrop } from "../engine/cinemaBackdrops";
import {
  drawArcHint,
  drawDial,
  drawPump,
  drawSlideTrack,
  drawThoughtFrame,
  drawCursor,
  drawDitherVignette,
  drawLeaderLine,
  drawMeter,
  drawStream,
  drawTapBeacon,
  drawTargetGlow,
  spawnBurst,
  stepAndDrawParticles,
  type Particle,
} from "../engine/cinemaFx";
import {
  actorFocus,
  actorX,
  cinemaSceneKind,
  resolveCast,
  sceneBackdropRef,
  visibleActors,
  type Side,
} from "../engine/cinemaModel";
import {
  angleStep,
  dialAngle,
  driveFrame,
  jaClockRuby,
  PUMP_BEAT_SEC,
  pumpBeat,
  slidePoint,
  slideProgress,
  THOUGHT_GAP,
  THOUGHT_PAD,
  thoughtLayout,
  turnTotal,
  turnValue,
  dropDragItem,
  HOLD_ITEM_DY,
  HOLD_METER_W,
  hintText,
  hitTapSpot,
  initDrag,
  pickDragItem,
  stepHold,
  tagEdge,
  toPct,
  type DragItemState,
  type Vec,
} from "../engine/cinemaUi";
import { drawPixelImage } from "../engine/pixelScale";
import { VIRTUAL_H, VIRTUAL_W } from "../engine/pixelRenderer";
import { drawRig, rigHeadFrame, rigPose } from "../engine/rigAnimator";
import { mouthAt, mouthFrame, parseMouth } from "../engine/lipSync";
import { drawSpriteFrame, frameAt, poseFrames } from "../engine/spriteAnimator";
import { useStageRuntime } from "../engine/useStageRuntime";
import { actorActionOffset, cameraAt, drawEmote, drawLightGrade, IDENTITY_VIEW, lineSfx } from "../engine/cinemaVibe";
import { drawSceneMotion, followPoint, fxAlpha, sceneRumble, type MotionFx } from "../engine/sceneMotion";
import { BUST_H, BUST_TOP, BUST_W, drawStackChanBust, moodForEmote } from "../engine/mascot/stackchan";
import { defaultMascotCast, defaultMotionRegistry, type CharacterPack, type MotionPack } from "../engine/mascot";
import { actorsAt, backdropAt, cueMoves, cueTime, setStateAt, type CueAnchors } from "../engine/cues";
import { drawPerson, personAt, personBox, type PersonState } from "../engine/people";
import { PROC_SETS } from "../engine/proc/sets";
import { logStoryEvent, voiceHoldMs } from "../engine/stageRuntime";
import type { CinemaActor, DialogueLine, LineTelop, MascotTip, MiniGameChoice, SceneStamp, StoryData } from "../types/story";
import { InfoCard } from "./cinema/InfoCard";
import { MascotBubble, MascotCorner, tipSeconds } from "./cinema/MascotCorner";
import { RubyText } from "./RubyText";

interface CinemaStageProps {
  story: StoryData;
  showFurigana: boolean;
  showVi: boolean;
  muted: boolean;
  autoplay: boolean;
  onToggleFurigana: () => void;
  onToggleVi: () => void;
  onToggleMute: () => void;
  onClose: () => void;
  onOpenReading: () => void;
  onOpenDictation: () => void;
  /** Scene index to start from (reading page "watch this scene again"). */
  startScene?: number;
}

type Phase = "lines" | "interact" | "doneLine" | "ready";

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - Math.pow(1 - u, 3);
}

/**
 * The animation of an actor: its own `rig` / `sprite`, else the expression sheet made for its
 * current portrait (`assets.rigs[portrait]` / `assets.sprites[portrait]`, see art.json
 * `characters`). So a story drawn with static portraits starts talking and blinking as soon as
 * the sheets exist, and line `castPortrait` keeps switching expressions.
 */
function actorAnimation(
  actor: CinemaActor,
  res: {
    sprites: ReturnType<typeof useStageRuntime>["spritesRef"]["current"];
    rigs: ReturnType<typeof useStageRuntime>["rigsRef"]["current"];
  }
) {
  const key = actor.portrait;
  const rig = actor.rig ? res.rigs[actor.rig] : actor.sprite ? undefined : key ? res.rigs[key] : undefined;
  const sheet = actor.sprite ? res.sprites[actor.sprite] : key ? res.sprites[key] : undefined;
  return { rig, sheet };
}

/**
 * Frameless actor standing on the bottom edge: rig (head/body) > sprite clips > static portrait.
 * Always whole-pixel scale and offsets.
 */
function drawActor(
  ctx: CanvasRenderingContext2D,
  side: Side,
  actor: CinemaActor,
  res: {
    imgs: Record<string, HTMLImageElement>;
    sprites: ReturnType<typeof useStageRuntime>["spritesRef"]["current"];
    rigs: ReturnType<typeof useStageRuntime>["rigsRef"]["current"];
  },
  state: {
    talking: boolean;
    active: boolean;
    listening: boolean;
    enterProgress: number;
    t: number;
    action?: string;
    actionAge?: number;
    mood?: string;
    /** the speaking line's VOICEVOX mouth timeline and seconds since it started (lip sync) */
    mouth?: string;
    lineAge?: number;
  }
): void {
  const ease = easeOutCubic(state.enterProgress);
  const dir = side === "left" ? -1 : 1;
  const slide = Math.round(26 * (1 - ease)) * dir;
  const focusShift = state.active ? 0 : 4 * dir;
  const act = actorActionOffset(state.action, state.actionAge ?? 0, side);
  const x = actorX(side, actor) + slide + focusShift + act.dx;
  const groundY = VIRTUAL_H + act.dy;
  const scale = Math.max(1, Math.floor(actor.scale ?? 1));

  ctx.save();
  // gentle: a heavy brightness cut reads as a different skin tone on pixel portraits
  if (!state.active) ctx.filter = "brightness(0.8) saturate(0.9)";
  ctx.globalAlpha = clamp01(ease);
  const { rig, sheet } = actorAnimation(actor, res);
  if (actor.mascot === "stackchan") {
    // the series mascot, drawn in code: whole-pixel scale, feet on the stage bottom
    const k = Math.max(1, Math.floor(actor.scale ?? 4));
    const w = BUST_W * k;
    const h = (BUST_TOP + BUST_H) * k;
    drawStackChanBust(ctx, x - Math.floor(w / 2), groundY - h + k, k, {
      mood: state.mood,
      t: state.t,
      talking: state.talking,
      wear: actor.wear,
      lookX: side === "left" ? 1 : -1,
    });
  } else if (actor.mascot) {
    const k = Math.max(1, Math.floor(actor.scale ?? 3));
    const cosStr = actor.costume ?? "";
    const [cosName, extra] = cosStr.split("+");
    const facing: 1 | -1 = actor.flipX ? (side === "left" ? -1 : 1) : side === "left" ? 1 : -1;
    const inst = defaultMascotCast.makeMascot(actor.mascot, x, groundY + Math.round(k * 2), {
      s: k,
      facing,
      action: actor.mascotAction ?? "idle",
      seed: side === "left" ? 0.3 : 1.9,
      costume: cosName || undefined,
      costumeOpts: extra === "kasa" ? { kasa: true } : {},
    });
    defaultMascotCast.updatePose(inst, state.t, defaultMotionRegistry);
    if (state.mood === "happy" || state.mood === "star" || state.mood === "kira") {
      inst.pose.eyes = "happy";
    } else if (state.mood === "sad") {
      inst.pose.eyes = "sad";
      inst.pose.worry = 1;
      inst.pose.tears = 0.3;
    } else if (state.mood === "cry") {
      inst.pose.eyes = "teary";
      inst.pose.worry = 1;
      inst.pose.tears = 1.1;
      if (!state.talking) inst.pose.mouth = "wail";
    } else if (state.mood === "surprise") {
      inst.pose.eyes = "wide";
      if (!state.talking) inst.pose.mouth = "o";
    } else if (state.mood === "sleep") {
      inst.pose.eyes = "closed";
    } else if (state.mood === "wink") {
      inst.pose.eyes = "squeeze";
    } else if (state.mood === "think") {
      inst.pose.lookX = 0.6;
      inst.pose.lookY = -0.3;
    }
    if (state.talking) {
      const shape = mouthAt(parseMouth(state.mouth), state.lineAge ?? 0);
      inst.pose.mouth = shape ? (shape === "n" ? "smile" : shape) : Math.floor(state.t * 8) % 2 === 0 ? "a" : "u";
    }
    defaultMascotCast.drawMascot(ctx, inst);
  } else if (rig) {
    const basePose = rigPose(state, state.t, side === "left" ? 0 : 1.3);
    const pose = { ...basePose, headDy: basePose.headDy + act.headDy };
    const shape = state.talking ? mouthAt(parseMouth(state.mouth), state.lineAge ?? 0) : null;
    const frame = shape ? mouthFrame(rig.data.head, shape) : rigHeadFrame(rig.data, state.talking, state.t, actor.talkClip, actor.idleClip);
    drawRig(ctx, rig, frame, x, groundY, pose, { scale, flipX: actor.flipX });
  } else if (sheet) {
    const clip = state.talking ? actor.talkClip ?? "talk" : actor.idleClip ?? "idle";
    const talkBob = state.talking && Math.floor(state.t * 4) % 2 === 0 ? -1 : 0;
    const shape = state.talking ? mouthAt(parseMouth(state.mouth), state.lineAge ?? 0) : null;
    const frame = shape ? mouthFrame(sheet.meta, shape) : frameAt(sheet.meta, clip, state.t);
    drawSpriteFrame(ctx, sheet, frame, x, groundY + talkBob, { scale, flipX: actor.flipX });
  } else {
    const im = actor.portrait ? res.imgs[`p:${actor.portrait}`] : undefined;
    if (im) {
      const w = im.naturalWidth * scale;
      const h = im.naturalHeight * scale;
      const breath = Math.round(Math.sin(state.t * 2.2 + (side === "left" ? 0 : 1.7)) * 0.8);
      const talkBob = state.talking ? -Math.round(Math.abs(Math.sin(state.t * 9.5)) * 2) : 0;
      if (actor.flipX) {
        ctx.translate(x * 2, 0);
        ctx.scale(-1, 1);
      }
      drawPixelImage(ctx, im, x - Math.floor(w / 2), groundY - h + breath + talkBob + 1, w, h);
    }
  }
  ctx.restore();
}

function stampOf(stamp: string | SceneStamp | undefined): SceneStamp | null {
  if (!stamp) return null;
  return typeof stamp === "string" ? { text: stamp } : stamp;
}

/**
 * Cinematic player v2 (data-driven): thin top bar with ふ / JA·VI / sound / close, a framed pixel
 * stage with in-scene tags, stamps, title card and mini-games, and a caption bar UNDER the stage
 * (bilingual line, or an uppercase instruction with progress), like a classic adventure game.
 */
export function CinemaStage({
  story,
  showFurigana,
  showVi,
  muted,
  autoplay,
  onToggleFurigana,
  onToggleVi,
  onToggleMute,
  onClose,
  onOpenReading,
  onOpenDictation,
  startScene = 0,
}: CinemaStageProps) {
  const rt = useStageRuntime({ story, muted, initialScene: startScene });
  const {
    canvasRef,
    imagesRef,
    spritesRef,
    rigsRef,
    assetsReady,
    sceneIdx,
    activeLine,
    setActiveLine,
    sceneStartRef,
    speakingRef,
    playVoiceLine,
    stopVoice,
    goToScene,
    markDone,
    startLoop,
    cameraRef,
    stageStartRef,
    recordMode,
  } = rt;

  const [phase, setPhase] = useState<Phase>("lines");
  const [lineIdx, setLineIdx] = useState(-1);
  const [showCard, setShowCard] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [backdropOverride, setBackdropOverride] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [foundIds, setFoundIds] = useState<string[]>([]);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [cameraZoomed, setCameraZoomed] = useState(false);
  const cameraZoomedRef = useRef(false);

  const currentScene = story.scenes[sceneIdx];
  const kind = cinemaSceneKind(currentScene.type);
  // story cast, with the scene's own cast for a side if it has one (a new character in a new place)
  const cast = useMemo(() => ({ ...resolveCast(story), ...(currentScene.cast ?? {}) }), [story, currentScene]);
  const interaction = currentScene.interaction;
  const total = interaction
    ? interaction.type === "drag"
      ? interaction.items?.length ?? 0
      : interaction.type === "tap"
        ? interaction.spots?.length ?? 0
        : interaction.type === "pump"
          ? Math.max(1, interaction.pump?.count ?? 1)
          : 1
    : 0;

  // interaction runtime state (refs: read every frame by the render loop)
  const dragRef = useRef<DragItemState[]>([]);
  const dragIdxRef = useRef(-1);
  const pointerRef = useRef<Vec>([0, 0]);
  const holdRef = useRef({ progress: 0, holding: false });
  // slide (door / lever) and turn (dial): live progress 0..1 and whether the player is dragging it
  const slideRef = useRef({ u: 0, dragging: false });
  const turnRef = useRef({ acc: 0, last: 0, dragging: false });
  const [turnReadout, setTurnReadout] = useState<number | null>(null);
  // pump (rhythm button): beats so far, read by the render loop; `pumpPop` re-keys the word that pops up
  const pumpRef = useRef({ beats: 0 });
  const [pumpPop, setPumpPop] = useState(0);
  // interaction.drive: steps done so far, when the last one happened, the frame drawn last
  const stepCountRef = useRef(0);
  const stepAtRef = useRef<number | null>(null);
  const driveFrameRef = useRef<number | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const cursorRef = useRef({ x: 160, y: 120, down: false, visible: false });
  const phaseRef = useRef<Phase>("lines");
  phaseRef.current = phase;
  const completingRef = useRef(false);
  // cue anchors: scene time each line / done-line started and when the mini-game was completed
  const anchorsRef = useRef<CueAnchors>({ lines: [], doneLines: [] });
  // every choice picked so far in the story (cues can react with `ifChoice`, even scenes later)
  const pickedRef = useRef<string[]>([]);
  // expression changes of the cast within the current scene (line `castPortrait`)
  const portraitsRef = useRef<Partial<Record<Side, string>>>({});
  // cast members leaving the stage within the current scene (line `castExit`): side -> start time
  const exitRef = useRef<Partial<Record<Side, number>>>({});
  const peopleStateRef = useRef<Record<string, PersonState>>({});
  const foundRef = useRef<string[]>([]);

  const go = useCallback((idx: number) => goToScene(idx, "dissolve"), [goToScene]);

  useEffect(() => {
    if (story.mascotCast) defaultMascotCast.loadCharacters(story.mascotCast as CharacterPack);
    if (story.mascotMotions) defaultMotionRegistry.loadPack(story.mascotMotions as MotionPack);
    return () => {
      defaultMascotCast.reset();
      defaultMotionRegistry.clear();
    };
  }, [story.mascotCast, story.mascotMotions]);

  // Scene script runner: lines -> (interaction) -> ready
  useEffect(() => {
    if (!assetsReady) return;
    let cancelled = false;
    sceneStartRef.current = performance.now();
    anchorsRef.current = { lines: [], doneLines: [], choices: {}, spots: {}, steps: [], picked: pickedRef.current };
    portraitsRef.current = {};
    exitRef.current = {};
    peopleStateRef.current = {};
    setPhase("lines");
    setTip(null);
    setLineIdx(-1);
    setActiveLine(null);
    setCheckedIds([]);
    setBackdropOverride(null);
    setProgress(0);
    setFoundIds([]);
    foundRef.current = [];
    setDraggingId(null);
    cameraZoomedRef.current = false;
    setCameraZoomed(false);
    completingRef.current = false;
    dragRef.current = initDrag(currentScene.interaction?.items ?? []);
    dragIdxRef.current = -1;
    holdRef.current = { progress: 0, holding: false };
    slideRef.current = { u: 0, dragging: false };
    turnRef.current = { acc: 0, last: 0, dragging: false };
    setTurnReadout(currentScene.interaction?.turn ? currentScene.interaction.turn.from : null);
    pumpRef.current = { beats: 0 };
    setPumpPop(0);
    stepCountRef.current = 0;
    stepAtRef.current = null;
    driveFrameRef.current = null;
    particlesRef.current = [];
    if (sceneIdx === story.scenes.length - 1) setReachedEnd(true);

    // the mascot pops into the corner between lines (scene `tips`, `after` = line index, -1 = first)
    const showTips = async (after: number) => {
      for (const tp of (currentScene.tips ?? []).filter((x) => (x.after ?? -1) === after)) {
        if (cancelled) return;
        setTip(tp);
        const url = sfxUrl("pop");
        if (url) logStoryEvent({ type: "sfx", audioUrl: url, lineId: `tip:${after}` }, stageStartRef.current);
        if (!recordMode) retroAudio.playSfx("pop");
        await sleep(tipSeconds(tp) * 1000);
        setTip(null);
        if (cancelled) return;
        await sleep(250);
      }
    };
    const run = async () => {
      await showTips(-1);
      for (let i = 0; i < currentScene.lines.length; i++) {
        if (cancelled) return;
        setLineIdx(i);
        anchorsRef.current.lines[i] = (performance.now() - sceneStartRef.current) / 1000;
        await playVoiceLine(currentScene.lines[i]);
        if (cancelled) return;
        await sleep(420);
        await showTips(i);
      }
      if (cancelled) return;
      const holdLeft = (currentScene.holdSec ?? 0) * 1000 - (performance.now() - sceneStartRef.current);
      if (holdLeft > 0) await sleep(holdLeft);
      if (cancelled) return;
      if (currentScene.interaction) {
        // the last line's subtitle goes: during the interaction the caption only shows what is said now
        setActiveLine(null);
        setPhase("interact");
      } else {
        setPhase("ready");
        if (kind === "outro") retroAudio.playKotoChime();
      }
    };
    void run();
    return () => {
      cancelled = true;
      stopVoice();
    };
  }, [assetsReady, currentScene, kind, playVoiceLine, sceneIdx, sceneStartRef, setActiveLine, stopVoice, story.scenes.length]);

  // Vibe kit: remember when each line starts and play its sound effect (logged for the MP4).
  const vibeRef = useRef<{ line: DialogueLine | null; start: number }>({ line: null, start: 0 });
  // telop stays up while its line is spoken (also for checklist answers, which play in "ready")
  const [telopOn, setTelopOn] = useState(false);
  // the mascot tip on screen (scene `tips`)
  const [tip, setTip] = useState<MascotTip | null>(null);
  const tipWhoRef = useRef<string | null>(null);
  tipWhoRef.current = tip?.who ?? null;
  useEffect(() => {
    if (!activeLine?.telop) {
      setTelopOn(false);
      return;
    }
    setTelopOn(true);
    const id = window.setTimeout(() => setTelopOn(false), Math.round((activeLine.durationSec ?? 3) * 1000) + 300);
    return () => window.clearTimeout(id);
  }, [activeLine]);

  useEffect(() => {
    if (activeLine?.castPortrait) portraitsRef.current = { ...portraitsRef.current, ...activeLine.castPortrait };
    for (const side of activeLine?.castExit ?? []) exitRef.current[side] ??= performance.now();
    vibeRef.current = { line: activeLine, start: performance.now() };
    const name = lineSfx(activeLine);
    const url = name ? sfxUrl(name) : null;
    if (!name || !url) return;
    logStoryEvent({ type: "sfx", audioUrl: url, lineId: activeLine?.id }, stageStartRef.current);
    if (!recordMode) retroAudio.playSfx(name);
  }, [activeLine, recordMode, stageStartRef]);

  // BGM mood per scene (scene.bgm > story.bgm); the exporter renders the same themes into the MP4.
  const bgmThemeRef = useRef<string | null>(null);
  // entering mid-story comes from a click (reading page), which already unlocked audio
  const bgmStartedRef = useRef(startScene > 0);
  const switchBgm = useCallback(
    (name: string) => {
      const theme = resolveBgmTheme(name);
      if (theme === bgmThemeRef.current) return;
      bgmThemeRef.current = theme;
      logStoryEvent({ type: "bgm", theme }, stageStartRef.current);
      if (bgmStartedRef.current && !recordMode) retroAudio.startBgm(theme);
    },
    [recordMode, stageStartRef]
  );
  useEffect(() => {
    if (!assetsReady) return;
    switchBgm(currentScene.bgm ?? story.bgm ?? "default");
  }, [assetsReady, currentScene, story.bgm, switchBgm]);
  // a line may change the music when it starts (the store switches to its "rain" song mid-scene)
  useEffect(() => {
    if (assetsReady && activeLine?.bgm) switchBgm(activeLine.bgm);
  }, [activeLine, assetsReady, switchBgm]);
  /** First user gesture (BEGIN) starts the music of the current scene. */
  const startMusic = useCallback(() => {
    bgmStartedRef.current = true;
    if (!recordMode) retroAudio.startBgm(bgmThemeRef.current ?? story.bgm ?? "default");
  }, [recordMode, story.bgm]);

  // Entered past the title card (e.g. "watch this scene again" from the reading page): there is
  // no BEGIN click, so the first tap / key press anywhere starts the music (browsers need a gesture).
  useEffect(() => {
    if (recordMode) return;
    // startBgm is idempotent; calling it inside a gesture also resumes a suspended AudioContext
    const onFirstGesture = () => startMusic();
    window.addEventListener("pointerdown", onFirstGesture, { once: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, [recordMode, startMusic]);

  const completeInteraction = useCallback(async (leadLine?: DialogueLine) => {
    if (completingRef.current) return;
    completingRef.current = true;
    setPhase("doneLine");
    if (leadLine) {
      await playVoiceLine(leadLine);
      await sleep(300);
    }
    retroAudio.playFanfare();
    spawnBurst(particlesRef.current, [160, 90], ["#ffe38c", "#f6eed8", "#f4b6c2"], 18, 70);
    anchorsRef.current.done = (performance.now() - sceneStartRef.current) / 1000;
    const inter = currentScene.interaction;
    if (inter?.doneDelaySec) await sleep(inter.doneDelaySec * 1000);
    // `doneLine` (if any) is done-line 0, then `doneLines` follow
    const doneList = [...(inter?.doneLine ? [inter.doneLine] : []), ...(inter?.doneLines ?? [])];
    for (let i = 0; i < doneList.length; i++) {
      anchorsRef.current.doneLines[i] = (performance.now() - sceneStartRef.current) / 1000;
      await playVoiceLine(doneList[i]);
      await sleep(300);
    }
    setPhase("ready");
  }, [currentScene, playVoiceLine]);

  const registerProgress = useCallback(
    (n: number, leadLine?: DialogueLine) => {
      if (n > stepCountRef.current) {
        stepAtRef.current = performance.now();
        // cue / motion anchors `step`: each new step is a moment the world can answer
        const at = (stepAtRef.current - sceneStartRef.current) / 1000;
        const steps = [...(anchorsRef.current.steps ?? [])];
        for (let k = stepCountRef.current; k < n; k++) steps[k] = at;
        anchorsRef.current.steps = steps;
      }
      stepCountRef.current = n;
      setProgress(n);
      if (n >= total) void completeInteraction(leadLine);
    },
    [completeInteraction, total]
  );

  // --- pointer input --------------------------------------------------------------------------
  const toVirtual = (e: React.PointerEvent<HTMLCanvasElement>): Vec => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * VIRTUAL_W, ((e.clientY - rect.top) / rect.height) * VIRTUAL_H];
  };

  const pressAt = useCallback(
    (p: Vec) => {
      pointerRef.current = p;
      if (phaseRef.current !== "interact" || !interaction) return;
      if (interaction.type === "drag") {
        const i = pickDragItem(dragRef.current, p);
        if (i >= 0) {
          dragIdxRef.current = i;
          setDraggingId(dragRef.current[i].id);
          retroAudio.playClick();
        }
      } else if (interaction.type === "tap") {
        // read/write through the ref: several taps can happen before React re-renders
        const id = hitTapSpot(interaction.spots ?? [], foundRef.current, p);
        if (id) {
          const spot = interaction.spots?.find((s) => s.id === id);
          // cue anchor `spot`: the world reacts to this find (a pose, a cut...)
          anchorsRef.current.spots = { ...(anchorsRef.current.spots ?? {}), [id]: (performance.now() - sceneStartRef.current) / 1000 };
          retroAudio.playBeepScan();
          spawnBurst(particlesRef.current, [spot?.x ?? p[0], spot?.y ?? p[1]], ["#ffe38c", "#f6eed8"], 10, 45);
          const next = [...foundRef.current, id];
          foundRef.current = next;
          setFoundIds(next);
          if (next.length >= total) {
            registerProgress(next.length, spot?.line);
          } else {
            if (spot?.line) void playVoiceLine(spot.line);
            registerProgress(next.length);
          }
        }
      } else if (interaction.type === "hold") {
        holdRef.current.holding = true;
      } else if (interaction.type === "slide" && interaction.slide) {
        const sl = interaction.slide;
        const [hx, hy] = slidePoint(sl.from, sl.to, slideRef.current.u);
        if (slideRef.current.u < 1 && Math.hypot(p[0] - hx, p[1] - hy) <= 14) {
          slideRef.current.dragging = true;
          retroAudio.playClick();
        }
      } else if (interaction.type === "turn" && interaction.turn) {
        const tn = interaction.turn;
        if (Math.hypot(p[0] - tn.x, p[1] - tn.y) <= tn.r + 10) {
          turnRef.current.dragging = true;
          turnRef.current.last = dialAngle([tn.x, tn.y], p);
          retroAudio.playClick();
        }
      } else if (interaction.type === "pump" && interaction.pump) {
        const pm = interaction.pump;
        // every press near the button is one beat, on the beat or not (a children's game never fails)
        if (Math.hypot(p[0] - pm.x, p[1] - pm.y) > pm.r + 12 || pumpRef.current.beats >= total) return;
        const n = pumpRef.current.beats + 1;
        pumpRef.current.beats = n;
        setPumpPop(n);
        const name = pm.sfx ?? "thud";
        const url = sfxUrl(name);
        if (url) logStoryEvent({ type: "sfx", audioUrl: url, lineId: `pump:${n}` }, stageStartRef.current);
        if (!recordMode) retroAudio.playSfx(name);
        spawnBurst(particlesRef.current, [pm.x, pm.y - pm.r], ["#ffffff", "#ffe38c", "#f6eed8"], 8, 40);
        registerProgress(n);
      }
    },
    [interaction, playVoiceLine, recordMode, registerProgress, stageStartRef, total]
  );

  const moveTo = useCallback(
    (p: Vec) => {
      pointerRef.current = p;
      if (phaseRef.current !== "interact" || !interaction) return;
      if (interaction.type === "slide" && interaction.slide && slideRef.current.dragging) {
        const u = slideProgress(interaction.slide.from, interaction.slide.to, p);
        slideRef.current.u = u >= 0.97 ? 1 : u;
        if (u >= 0.97) {
          slideRef.current.dragging = false;
          retroAudio.playBeepScan();
          registerProgressRef.current(1);
        }
      } else if (interaction.type === "turn" && interaction.turn && turnRef.current.dragging) {
        const tn = interaction.turn;
        const tr = turnRef.current;
        const ang = dialAngle([tn.x, tn.y], p);
        const total = turnTotal(tn);
        tr.acc = Math.max(0, Math.min(total, tr.acc + angleStep(tr.last, ang)));
        tr.last = ang;
        setTurnReadout(turnValue(tn, tr.acc / total));
        if (tr.acc >= total * 0.995) {
          tr.acc = total;
          tr.dragging = false;
          retroAudio.playBeepScan();
          registerProgressRef.current(1);
        }
      }
    },
    [interaction]
  );

  const releaseAt = useCallback(
    (p: Vec) => {
      pointerRef.current = p;
      holdRef.current.holding = false;
      slideRef.current.dragging = false;
      turnRef.current.dragging = false;
      const i = dragIdxRef.current;
      if (i < 0) return;
      dragIdxRef.current = -1;
      setDraggingId(null);
      const r = dropDragItem(dragRef.current, i, p);
      dragRef.current = r.items;
      if (r.placed) {
        retroAudio.playBeepScan();
        spawnBurst(particlesRef.current, r.items[i].target, ["#c78b56", "#f6eed8", "#995f39"], 12, 40);
        registerProgress(r.items.filter((it) => it.placed).length);
      }
    },
    [registerProgress]
  );

  // pump: Space / Enter is a beat too (keyboard players, and a rhythm is easier to keep on a key)
  useEffect(() => {
    const pm = interaction?.type === "pump" ? interaction.pump : undefined;
    if (!pm || phase !== "interact" || autoplay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.code !== "Space" && e.key !== "Enter")) return;
      e.preventDefault();
      pressAt([pm.x, pm.y]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [autoplay, interaction, phase, pressAt]);

  // --- checklist (legacy cinema_checklist / cinema_explore) -------------------------------------
  const selectChoice = useCallback(
    async (choice: MiniGameChoice) => {
      retroAudio.playClick();
      const now = (performance.now() - sceneStartRef.current) / 1000;
      anchorsRef.current.choices = { ...(anchorsRef.current.choices ?? {}), [choice.id]: now };
      if (!pickedRef.current.includes(choice.id)) pickedRef.current = [...pickedRef.current, choice.id];
      anchorsRef.current.picked = pickedRef.current;
      setBackdropOverride(choice.backdrop ?? null);
      setCheckedIds((prev) => (prev.includes(choice.id) ? prev : [...prev, choice.id]));
      await playVoiceLine(choice.responseLine);
    },
    [playVoiceLine]
  );
  const checklistChoices = currentScene.minigame?.choices ?? [];
  // "one": a single answer (pick, hear the reply, continue); default: try every choice
  const pickOne = currentScene.minigame?.mode === "one";
  const allChecked =
    checklistChoices.length === 0 || (pickOne ? checkedIds.length > 0 : checklistChoices.every((c) => checkedIds.includes(c.id)));

  // --- autoplay director (hands-free demo + deterministic MP4 export) ---------------------------
  const moveCursor = useCallback(async (to: Vec, ms: number, down: boolean, onStep?: (p: Vec) => void) => {
    const c = cursorRef.current;
    const from: Vec = [c.x, c.y];
    const steps = Math.max(1, Math.round(ms / 33));
    for (let s = 1; s <= steps; s++) {
      const u = easeOutCubic(s / steps);
      const p: Vec = [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u - (down ? Math.sin(u * Math.PI) * 14 : 0)];
      c.x = p[0];
      c.y = p[1];
      c.down = down;
      onStep?.(p);
      await sleep(33);
    }
  }, []);

  useEffect(() => {
    if (!autoplay || !assetsReady) return;
    let cancelled = false;
    const c = cursorRef.current;
    const direct = async () => {
      if (phase === "interact" && interaction) {
        c.visible = true;
        await sleep(500);
        if (interaction.type === "drag") {
          for (let i = 0; i < dragRef.current.length; i++) {
            const it = dragRef.current[i];
            if (cancelled) return;
            if (it.placed) continue;
            await moveCursor(it.pos, 450, false);
            if (cancelled) return;
            pressAt(it.pos);
            await moveCursor(it.target, 900, true, moveTo);
            if (cancelled) return;
            releaseAt(it.target);
            c.down = false;
            await sleep(450);
          }
        } else if (interaction.type === "tap") {
          for (const s of interaction.spots ?? []) {
            if (cancelled) return;
            await moveCursor([s.x, s.y], 550, false);
            if (cancelled) return;
            c.down = true;
            pressAt([s.x, s.y]);
            await sleep(140);
            c.down = false;
            const spotLine = s.line ? voiceHoldMs(s.line.durationSec) + 300 : 650;
            await sleep(spotLine);
          }
        } else if (interaction.type === "slide" && interaction.slide) {
          const sl = interaction.slide;
          await moveCursor(sl.from, 550, false);
          if (cancelled) return;
          c.down = true;
          pressAt(sl.from);
          for (let k = 1; k <= 30 && !cancelled; k++) {
            const q = slidePoint(sl.from, sl.to, easeOutCubic(k / 30));
            c.x = q[0];
            c.y = q[1];
            moveTo(q);
            await sleep(33);
          }
          releaseAt(sl.to);
          c.down = false;
        } else if (interaction.type === "turn" && interaction.turn) {
          const tn = interaction.turn;
          const total = turnTotal(tn);
          const start = (tn.kind ?? "clock") === "clock" ? ((tn.from % 1) + 1) % 1 * Math.PI * 2 : 0;
          const tip = (ang: number): Vec => [tn.x + Math.sin(ang) * (tn.r - 5), tn.y - Math.cos(ang) * (tn.r - 5)];
          await moveCursor(tip(start), 550, false);
          if (cancelled) return;
          c.down = true;
          pressAt(tip(start));
          const steps = Math.max(20, Math.round(total / 0.12));
          for (let k = 1; k <= steps && !cancelled; k++) {
            const q = tip(start + (total * 1.01 * k) / steps);
            c.x = q[0];
            c.y = q[1];
            moveTo(q);
            await sleep(33);
          }
          releaseAt(tip(start + total));
          c.down = false;
        } else if (interaction.type === "pump" && interaction.pump) {
          const pm = interaction.pump;
          const beatMs = Math.round((pm.beatSec ?? PUMP_BEAT_SEC) * 1000);
          await moveCursor([pm.x, pm.y], 550, false);
          for (let k = 0; k < Math.max(1, pm.count) && !cancelled; k++) {
            c.down = true;
            pressAt([pm.x, pm.y]);
            await sleep(120);
            c.down = false;
            await sleep(Math.max(80, beatMs - 120));
          }
        } else if (interaction.type === "hold" && interaction.hold) {
          await moveCursor([interaction.hold.x, interaction.hold.y + 12], 500, false);
          if (cancelled) return;
          c.down = true;
          pressAt([interaction.hold.x, interaction.hold.y]);
          await sleep(interaction.hold.durationSec * 1000 + 250);
          c.down = false;
          releaseAt([interaction.hold.x, interaction.hold.y]);
        }
        return;
      }
      if (phase !== "ready") return;
      c.visible = false;
      if (kind === "checklist") {
        const autoPick = currentScene.minigame?.autoPick;
        const toPick = pickOne
          ? [checklistChoices.find((ch) => ch.id === autoPick) ?? checklistChoices[0]].filter(Boolean)
          : checklistChoices;
        for (const choice of toPick) {
          if (cancelled) return;
          await sleep(700);
          if (cancelled) return;
          await selectChoice(choice);
          if (cancelled) return;
          await sleep(500);
        }
      }
      await sleep(1100);
      if (cancelled) return;
      if (sceneIdx + 1 < story.scenes.length) {
        if (kind === "intro") startMusic();
        go(sceneIdx + 1);
      } else {
        markDone();
      }
    };
    void direct();
    return () => {
      cancelled = true;
    };
    // checklistChoices/interaction derive from currentScene (covered by sceneIdx)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetsReady, autoplay, go, kind, markDone, phase, sceneIdx, selectChoice, startMusic, story]);

  // --- render loop ------------------------------------------------------------------------------
  // refs mirrored for the render loop (it must not restart on every state change)
  const registerProgressRef = useRef(registerProgress);
  registerProgressRef.current = registerProgress;

  const showLabels = !cameraZoomed && phase !== "interact";
  const visibleLabels = showLabels
    ? (currentScene.labels ?? []).filter((l) => l.afterLine === undefined || lineIdx >= l.afterLine || phase !== "lines")
    : [];
  const labelsRef = useRef(visibleLabels);
  labelsRef.current = visibleLabels;

  useEffect(() => {
    if (!assetsReady) return;
    const baseBackdrop = sceneBackdropRef(currentScene, backdropOverride);
    const overlayNames = backdropOverride
      ? []
      : [currentScene.overlay ?? LEGACY_BADGE_OVERLAY[baseBackdrop], ...(currentScene.overlays ?? [])].filter(Boolean) as string[];
    const sides = visibleActors(currentScene);
    const inter = currentScene.interaction;

    const actorBox = (side: Side) => {
      const base = cast[side];
      if (!base) return null;
      const actor = portraitsRef.current[side] ? { ...base, portrait: portraitsRef.current[side] } : base;
      const scale = Math.max(1, Math.floor(actor.scale ?? 1));
      if (actor.mascot === "stackchan") {
        const k = Math.max(1, Math.floor(actor.scale ?? 4));
        const mh = (BUST_TOP + BUST_H) * k;
        return { side, x: actorX(side, actor), top: VIRTUAL_H - mh, w: BUST_W * k, h: mh };
      }
      if (actor.mascot) {
        const k = Math.max(1, Math.floor(actor.scale ?? 3));
        const def = defaultMascotCast.get(actor.mascot);
        const w = Math.round(((def?.bounds[2] ?? 22) - (def?.bounds[0] ?? -22)) * k);
        const h = Math.round((def?.height ?? 34) * k);
        return { side, x: actorX(side, actor), top: VIRTUAL_H - h, w, h };
      }
      const { rig, sheet } = actorAnimation(actor, { sprites: spritesRef.current, rigs: rigsRef.current });
      const im = actor.portrait ? imagesRef.current[`p:${actor.portrait}`] : undefined;
      const w = (rig?.data.frameWidth ?? sheet?.meta.frameWidth ?? im?.naturalWidth ?? 64) * scale;
      const h = (rig?.data.frameHeight ?? sheet?.meta.frameHeight ?? im?.naturalHeight ?? 96) * scale;
      return { side, x: actorX(side, actor), top: VIRTUAL_H - h, w, h };
    };

    return startLoop((ctx, now, dt) => {
      const t = now / 1000;
      const elapsed = (now - sceneStartRef.current) / 1000;
      const imgs = imagesRef.current;
      // a cue may switch the backdrop mid-scene (a door slides open on another room)
      const backdropRef = backdropOverride
        ? baseBackdrop
        : backdropAt(baseBackdrop, currentScene.cues, anchorsRef.current, elapsed);

      // vibe kit: who is speaking, how long into the line
      const vibe = vibeRef.current;
      const vLine = speakingRef.current !== null ? vibe.line : null;
      // rAF `now` is the frame start and can be slightly older than the line start
      const vAge = Math.max(0, (now - vibe.start) / 1000);
      const phaseNow = phaseRef.current;
      // interaction.actors: who stays on stage while the player acts ([] = a medium shot of `people`);
      // otherwise a cue `actors` may cut to another shot (a key pose acting a line)
      const cutSides = actorsAt(sides, currentScene.cues, anchorsRef.current, elapsed);
      const sidesNow = phaseNow === "interact" && inter?.actors ? inter.actors : cutSides;
      const onStage = kind === "intro" ? [] : sidesNow;
      const speakerSide = vLine ? onStage.find((sd) => cast[sd]?.voice === vLine.voice) : undefined;
      // the camera frames whoever reacts (emoteSide) or else the speaker
      const focusSide = vLine?.emoteSide && onStage.includes(vLine.emoteSide) ? vLine.emoteSide : speakerSide;
      const focusBox = focusSide ? actorBox(focusSide) : null;
      const who = vLine?.emoteWho ? peopleStateRef.current[vLine.emoteWho] : undefined;
      const whoDef = vLine?.emoteWho ? currentScene.people?.[vLine.emoteWho] : undefined;
      const focus: [number, number] =
        who && whoDef
          ? [who.x, who.y - personBox(whoDef.kind, spritesRef.current).h / 2]
          : focusBox
            ? [focusBox.x, focusBox.top + focusBox.h * 0.3]
            : [VIRTUAL_W / 2, VIRTUAL_H / 2];
      cameraRef.current = vLine?.camera ? cameraAt(vLine.camera, vAge, focus, vLine.durationSec ?? 3) : IDENTITY_VIEW;
      const zoomed = Boolean(vLine?.camera) || cameraRef.current.zoom > 1.01;
      if (zoomed !== cameraZoomedRef.current) {
        cameraZoomedRef.current = zoomed;
        setCameraZoomed(zoomed);
      }

      // route C: the world (backdrop + motion layers + actors) may bump 1 px on a rumble beat
      // ambient motion of the painting on screen + the scene's own scripted motion (movers...)
      const bgKey = backdropRef.startsWith("bg:") ? backdropRef.slice(3) : "";
      // the scene's own motion belongs to the scene's backdrop: a choice override or a cue that
      // cuts to another room leaves it behind (that room brings its own backdropMotion)
      const ownBackdrop = !backdropOverride && backdropRef === baseBackdrop;
      const motion = [...(story.backdropMotion?.[bgKey] ?? []), ...(ownBackdrop ? currentScene.motion ?? [] : [])];
      const bgImg = imgs[backdropRef.startsWith("bg:") ? backdropRef : `bg:${backdropRef}`];
      const bump = sceneRumble(motion, elapsed);
      if (bump) {
        // the 1 px shift uncovers the top row: copy just that row from the painting
        if (bgImg) ctx.drawImage(bgImg, 0, 0, VIRTUAL_W, bump, 0, 0, VIRTUAL_W, bump);
        else drawBackdrop(ctx, backdropRef, t, imgs);
      }
      ctx.save();
      if (bump) ctx.translate(0, bump);
      const setName = backdropRef.startsWith("set:") ? backdropRef.slice(4) : "";
      if (setName && PROC_SETS[setName]) {
        PROC_SETS[setName](ctx, setStateAt(currentScene.set, currentScene.cues, anchorsRef.current, elapsed));
      } else if (!drawBackdrop(ctx, backdropRef, t, imgs)) {
        ctx.fillStyle = "#101322";
        ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      }
      // slide: the panel (a rect of the painting) moves with the handle; the next room shows where it was
      const sl = inter?.type === "slide" ? inter.slide : undefined;
      if (sl?.panel && backdropRef === baseBackdrop && bgImg) {
        const u = phaseRef.current === "interact" ? slideRef.current.u : phaseRef.current === "lines" ? 0 : 1;
        if (u > 0) {
          const [x0, y0, x1, y1] = sl.panel;
          const dx = Math.round((sl.to[0] - sl.from[0]) * u);
          const dy = Math.round((sl.to[1] - sl.from[1]) * u);
          const reveal = sl.reveal ? imgs[sl.reveal.startsWith("bg:") ? sl.reveal : `bg:${sl.reveal}`] : undefined;
          if (reveal) ctx.drawImage(reveal, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
          else {
            ctx.fillStyle = "#100807";
            ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
          }
          ctx.drawImage(bgImg, x0, y0, x1 - x0, y1 - y0, x0 + dx, y0 + dy, x1 - x0, y1 - y0);
        }
      }
      const cueMovesNow = currentScene.people ? cueMoves(currentScene.cues, anchorsRef.current) : [];
      // light sources (`lit` glows, fireflies) shine over the time-of-day grade, drawn after it
      const litLayer: (() => void)[] = [];
      for (const fx of motion) {
        // a mover's `startOn` starts its clock; on every other layer `startOn` / `endOn` fade it in and out
        const timed = fx.type !== "mover" && fx.startOn ? cueTime(fx.startOn, anchorsRef.current) : 0;
        const ended = fx.endOn ? cueTime(fx.endOn, anchorsRef.current) : null;
        const alpha = fxAlpha(timed, ended, elapsed, fx.fadeSec);
        if (alpha <= 0) continue;
        let drawn: MotionFx = fx.type === "mover" && fx.startOn
          ? { ...fx, delaySec: (cueTime(fx.startOn, anchorsRef.current) ?? 1e9) + (fx.delaySec ?? 0) }
          : fx;
        if (fx.type === "glow" && fx.follow) {
          const def = currentScene.people?.[fx.follow];
          if (!def) continue;
          const st = personAt(def, cueMovesNow.filter((m) => m.move.who === fx.follow), elapsed);
          if (!st.visible) continue;
          const sheet = def.kind.startsWith("sprite:") ? spritesRef.current[def.kind.slice(7)] : undefined;
          const mirrored = sheet ? st.face !== (sheet.meta.facing ?? "right") : st.face === "left";
          drawn = { ...fx, at: followPoint(fx.at, st, mirrored) };
        }
        const paint = () => {
          ctx.save();
          ctx.globalAlpha = alpha;
          drawSceneMotion(ctx, [drawn], elapsed, imgs, bgImg);
          ctx.restore();
        };
        if (drawn.type === "glow" && drawn.lit) {
          const shift = bump;
          litLayer.push(() => {
            ctx.save();
            if (shift) ctx.translate(0, shift);
            paint();
            ctx.restore();
          });
        } else paint();
      }
      for (const name of overlayNames) {
        if (OVERLAYS_OVER_GRADE.has(name)) litLayer.push(() => OVERLAYS[name]?.(ctx, t));
        else OVERLAYS[name]?.(ctx, t);
      }

      // route B: full-body people in the shot, moved by cues
      if (currentScene.people) {
        const moves = cueMoves(currentScene.cues, anchorsRef.current);
        for (const [id, def] of Object.entries(currentScene.people)) {
          const st = personAt(def, moves.filter((m) => m.move.who === id), elapsed);
          peopleStateRef.current[id] = st;
          if (def.hideWhileInteract && phaseNow === "interact") continue;
          if (def.onlyWhileInteract && phaseNow !== "interact") continue;
          // the mascot in the shot says the tip itself: it waves while its bubble is up
          const saying = tipWhoRef.current === id && !st.pose.startsWith("walk") ? { ...st, pose: "wave" as const } : st;
          // interaction.drive: the player's action picks the frame of this person's key pose
          let frame: number | undefined;
          const drv = inter?.drive?.who === id ? inter.drive : undefined;
          const sheet = drv && def.kind.startsWith("sprite:") ? spritesRef.current[def.kind.slice(7)] : undefined;
          if (drv && sheet && inter) {
            const steps =
              inter.type === "drag" ? inter.items?.length ?? 1
              : inter.type === "tap" ? inter.spots?.length ?? 1
              : inter.type === "pump" ? Math.max(1, inter.pump?.count ?? 1)
              : 1;
            const finished = phaseNow === "doneLine" || phaseNow === "ready";
            const live =
              inter.type === "hold" ? holdRef.current.progress
              : inter.type === "slide" ? slideRef.current.u
              : inter.type === "turn" && inter.turn ? turnRef.current.acc / turnTotal(inter.turn)
              : stepCountRef.current / Math.max(1, steps);
            const progress01 = finished ? 1 : live;
            const active =
              phaseNow === "interact" &&
              (inter.type === "hold" ? holdRef.current.holding
                : inter.type === "slide" ? slideRef.current.dragging
                : inter.type === "turn" ? turnRef.current.dragging
                : dragIdxRef.current >= 0);
            const stepAge = stepAtRef.current === null ? null : (now - stepAtRef.current) / 1000;
            frame = driveFrame(poseFrames(sheet.meta, drv.pose), drv.by, {
              active, progress: progress01, t, stepAge, fps: drv.fps, stepSec: drv.stepSec,
            });
            if (drv.flash && drv.by !== "holding" && driveFrameRef.current !== null && frame !== driveFrameRef.current) {
              spawnBurst(particlesRef.current, drv.flash, ["#ffffff", "#ffe38c", "#f6eed8"], 10, 36);
            }
            driveFrameRef.current = frame;
          }
          drawPerson(ctx, def, drv ? { ...saying, pose: drv.pose } : saying, t, spritesRef.current, frame);
        }
      }

      if (kind !== "intro") {
        const speaking = speakingRef.current;
        const actionSide = vLine?.action ? (vLine.actionSide ?? vLine.emoteSide ?? speakerSide) : undefined;
        sidesNow.forEach((side, i) => {
          const base = cast[side];
          if (!base) return;
          const actor = portraitsRef.current[side] ? { ...base, portrait: portraitsRef.current[side] } : base;
          const focus = actorFocus(side, cast, speaking, sidesNow);
          // line `castExit`: the actor slides back out the way it came in
          const exitAt = exitRef.current[side];
          const stay = exitAt === undefined ? 1 : clamp01(1 - (now - exitAt) / 600);
          if (stay <= 0) return;
          const myLine = focus.talking ? vibeRef.current.line : null;
          drawActor(ctx, side, actor.mascot && !actor.wear ? { ...actor, wear: story.mascot?.wear } : actor, {
            imgs, sprites: spritesRef.current, rigs: rigsRef.current,
          }, {
            ...focus,
            enterProgress: Math.min(elapsed / (0.5 + i * 0.1), 1) * stay,
            t,
            action: side === actionSide ? vLine?.action : undefined,
            actionAge: vAge,
            mood: myLine ? myLine.mascotMood ?? moodForEmote(myLine.emote) ?? "idle" : "idle",
            mouth: myLine?.mouth,
            lineAge: vAge,
          });
        });
      }
      ctx.restore();

      // interaction layer: objects of the world (dragged items, found items, the held can) take the light
      // grade below; the game UI (beacons, glows, tracks, dials, meters) is drawn after it, so it stays
      // readable in a dark scene
      const interacting = phaseNow === "interact";
      const uiLayer: (() => void)[] = [];
      if (inter?.type === "drag") {
        const items = dragRef.current;
        const firstOpen = items.findIndex((it) => !it.placed);
        items.forEach((it, i) => {
          const spec = inter.items?.[i];
          const im = spec ? imgs[`i:${spec.item}`] : undefined;
          const dragging = dragIdxRef.current === i;
          if (interacting && !it.placed && i === firstOpen && !dragging) {
            uiLayer.push(() => {
              drawTargetGlow(ctx, it.target, t);
              drawArcHint(ctx, it.pos, it.target, t);
            });
          }
          if (interacting && dragging) uiLayer.push(() => drawTargetGlow(ctx, it.target, t));
          const pos = dragging ? pointerRef.current : it.pos;
          const personDef = spec?.person ? currentScene.people?.[spec.person] : undefined;
          if (im) {
            const bob = !it.placed && !dragging && interacting ? Math.round(Math.sin(t * 4 + i) * 1) : 0;
            drawPixelImage(ctx, im, Math.round(pos[0] - im.naturalWidth / 2), Math.round(pos[1] - im.naturalHeight / 2) + bob, im.naturalWidth, im.naturalHeight);
          } else if (personDef && interacting) {
            // a person stand-in (its scene copy hides while the game runs); `pos` is its feet
            const st: PersonState = { x: pos[0], y: pos[1], face: "right", pose: dragging ? "walk" : "stand", visible: true, alpha: 1, lift: 0 };
            drawPerson(ctx, personDef, st, t, spritesRef.current);
          }
        });
      } else if (inter?.type === "tap") {
        for (const s of inter.spots ?? []) {
          const found = foundRef.current.includes(s.id);
          const im = s.item ? imgs[`i:${s.item}`] : undefined;
          if (found && im) {
            drawPixelImage(ctx, im, Math.round(s.x - im.naturalWidth / 2), Math.round(s.y - im.naturalHeight / 2), im.naturalWidth, im.naturalHeight);
          } else if (!found && interacting) {
            uiLayer.push(() => drawTapBeacon(ctx, [s.x, s.y], t, s.x));
          }
        }
      } else if (inter?.type === "slide" && inter.slide && interacting) {
        const sl = inter.slide;
        uiLayer.push(() => drawSlideTrack(ctx, sl.from, sl.to, slideRef.current.u, t, slideRef.current.dragging));
      } else if (inter?.type === "turn" && inter.turn && interacting) {
        const tn = inter.turn;
        const total = turnTotal(tn);
        const p01 = turnRef.current.acc / total;
        const clock = (tn.kind ?? "clock") === "clock";
        const value = turnValue(tn, p01);
        const angle = clock ? (value % 1) * Math.PI * 2 : -0.75 * Math.PI + p01 * total;
        const target = clock ? angle + (total - turnRef.current.acc) : -0.75 * Math.PI + total;
        const dragging = turnRef.current.dragging;
        uiLayer.push(() => drawDial(ctx, [tn.x, tn.y], tn.r, { kind: clock ? "clock" : "knob", hours: value, angle, targetAngle: target, t, dragging }));
      } else if (inter?.type === "pump" && inter.pump && interacting) {
        const pm = inter.pump;
        const hitAge = stepAtRef.current === null ? null : (now - stepAtRef.current) / 1000;
        const done = pumpRef.current.beats;
        uiLayer.push(() => drawPump(ctx, [pm.x, pm.y], pm.r, {
          count: Math.max(1, pm.count), done, beat: pumpBeat(t, pm.beatSec), hitAge, t,
        }));
      } else if (inter?.type === "hold" && inter.hold) {
        const h = inter.hold;
        const hr = holdRef.current;
        if (interacting) {
          const before = hr.progress;
          hr.progress = stepHold(hr.progress, hr.holding, dt, h.durationSec);
          if (before < 1 && hr.progress >= 1) {
            hr.holding = false;
            registerProgressRef.current(1);
          }
        }
        if (interacting) {
          const streamTo = h.streamTo;
          if (!hr.holding && streamTo) uiLayer.push(() => drawTargetGlow(ctx, streamTo, t, 12));
          const im = h.item ? imgs[`i:${h.item}`] : undefined;
          const canCx = Math.round(h.x);
          const canCy = Math.round(h.y + HOLD_ITEM_DY);
          if (im) {
            const bob = hr.holding ? Math.round(Math.sin(t * 10) * 1) : Math.round(Math.sin(t * 3.5) * 1);
            ctx.save();
            ctx.translate(canCx, canCy + bob);
            if (hr.holding) ctx.rotate(0.32);
            drawPixelImage(ctx, im, -Math.floor(im.naturalWidth / 2), -Math.floor(im.naturalHeight / 2), im.naturalWidth, im.naturalHeight);
            ctx.restore();
          }
          if (hr.holding && h.streamTo) {
            const spout: Vec = im ? [canCx + Math.floor(im.naturalWidth / 2) - 1, canCy + 2] : [h.x + 8, h.y + 8];
            drawStream(ctx, spout, h.streamTo, t, h.streamColor);
          }
          const held = hr.progress;
          uiLayer.push(() => drawMeter(ctx, h.x, h.y, HOLD_METER_W, held));
        }
      }

      // one light grade over the whole world layer (backdrop, actors, items) = one time of day
      drawLightGrade(ctx, currentScene.light);
      for (const draw of litLayer) draw();
      for (const draw of uiLayer) draw();

      // thought bubble of the line being spoken (〜たい / 〜たかった: what the speaker wishes),
      // drawn after the light grade so the imagined picture keeps its own colours at night
      const th = vLine?.thought;
      if (th && th.images.length) {
        const pics = th.images.flatMap((pic) => {
          if (pic.item) {
            const img = imgs[`i:${pic.item}`];
            if (!img) return [];
            const k = Math.max(1, Math.floor(pic.scale ?? 2));
            const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
            return [{ w, h, draw: (x: number, y: number) => drawPixelImage(ctx, img, x, y, w, h) }];
          }
          const sheet = pic.sprite ? spritesRef.current[pic.sprite] : undefined;
          if (!sheet) return [];
          const fw = sheet.meta.frameWidth;
          const [c0, c1, c2, c3] = pic.crop ?? [0, 0, fw, sheet.meta.frameHeight];
          const k = Math.max(1, Math.floor(pic.scale ?? 1));
          const [w, h] = [(c2 - c0) * k, (c3 - c1) * k];
          const sx = (pic.frame ?? 0) * fw + c0;
          return [{ w, h, draw: (x: number, y: number) => ctx.drawImage(sheet.image, sx, c1, c2 - c0, c3 - c1, x, y, w, h) }];
        });
        if (pics.length) {
          const thinker = th.who ?? vLine?.emoteWho;
          const pst = thinker ? peopleStateRef.current[thinker] : undefined;
          const pdef = thinker ? currentScene.people?.[thinker] : undefined;
          let head: Vec = [VIRTUAL_W / 2, 120];
          if (pst && pdef) {
            head = [Math.round(pst.x), Math.round(pst.y - personBox(pdef.kind, spritesRef.current).h + 2)];
          } else {
            const side = th.side ?? speakerSide;
            const b = side ? actorBox(side) : null;
            if (b) head = [b.x, b.top + Math.round(b.h * 0.15)];
          }
          const w = pics.reduce((a, pic) => a + pic.w, 0) + THOUGHT_GAP * (pics.length - 1);
          const h = Math.max(...pics.map((pic) => pic.h));
          const origin = drawThoughtFrame(ctx, thoughtLayout(head, w, h, th.at), vAge, th.bg);
          if (origin) {
            let x = origin[0] + THOUGHT_PAD;
            for (const pic of pics) {
              pic.draw(x, origin[1] + THOUGHT_PAD + Math.round((h - pic.h) / 2));
              x += pic.w + THOUGHT_GAP;
            }
          }
        }
      }
      if (vLine?.emote && who && whoDef) {
        const box = personBox(whoDef.kind, spritesRef.current);
        drawEmote(ctx, vLine.emote, who.x + (who.face === "right" ? 4 : -4), who.y - box.h - 2, vAge, 1);
      } else if (vLine?.emote) {
        const emoteSide = vLine.emoteSide ?? speakerSide ?? onStage[0];
        const b = emoteSide ? actorBox(emoteSide) : null;
        if (b) {
          const dir = b.side === "left" ? 1 : -1;
          // big portraits get pixel-doubled symbols so they read at the same visual weight
          const k = b.h >= 64 ? 2 : 1;
          drawEmote(ctx, vLine.emote, b.x + dir * Math.round(b.w * 0.3), b.top + Math.round(b.h * 0.22), vAge, k);
        } else {
          drawEmote(ctx, vLine.emote, VIRTUAL_W / 2, 60, vAge, 2);
        }
      }

      if (!zoomed) {
        for (const l of labelsRef.current) {
          if (l.to) drawLeaderLine(ctx, [l.x, l.y + 6], l.to);
        }
      }
      particlesRef.current = stepAndDrawParticles(ctx, particlesRef.current, dt);
      if (story.look?.vignette) drawDitherVignette(ctx);
      const c = cursorRef.current;
      if (c.visible && autoplay) drawCursor(ctx, c.x, c.y, c.down);
    });
  }, [
    assetsReady,
    autoplay,
    backdropOverride,
    cast,
    currentScene,
    imagesRef,
    kind,
    rigsRef,
    sceneStartRef,
    speakingRef,
    spritesRef,
    startLoop,
    story.look,
  ]);

  // --- UI ------------------------------------------------------------------------------------
  const stamp = stampOf(currentScene.stamp);
  const telop: LineTelop | null = activeLine?.telop
    ? typeof activeLine.telop === "string"
      ? { text: activeLine.telop }
      : activeLine.telop
    : null;
  const title = currentScene.titleCard?.title ?? currentScene.bannerTitle ?? story.titleJa;
  const subtitle = currentScene.titleCard?.subtitle ?? currentScene.bannerSubtitle ?? story.level;
  const labels = currentScene.outroLabels ?? {};
  const isLast = sceneIdx + 1 >= story.scenes.length;

  // the interaction instruction sits at the top of the frame (like the reference player), so the
  // caption bar stays free for the subtitles of lines spoken during the interaction (tap spots)
  const stageHint = phase === "interact" && interaction ? hintText(interaction.hint, progress, total) : null;
  let caption: ReactNode = null;
  const choicePrompt = kind === "checklist" && phase === "ready" && checkedIds.length === 0 ? currentScene.minigame?.prompt : undefined;
  if (choicePrompt) {
    caption = <div className="cine-cap-hint">{choicePrompt.toLocaleUpperCase("vi-VN")}</div>;
  } else if (kind === "outro" && phase === "ready") {
    caption = (
      <>
        {currentScene.summary && (
          <div className="cine-cap-summary">
            <RubyText segments={currentScene.summary} showFurigana={showFurigana} />
          </div>
        )}
        <div className="cine-cap-actions">
          <button type="button" className="cine-btn" onClick={() => { retroAudio.playClick(); onOpenReading(); }}>
            {labels.reading ?? "📖 ĐỌC BÀI & LÀM QUIZ →"}
          </button>
          <button type="button" className="cine-btn ghost" onClick={() => { retroAudio.playClick(); onOpenDictation(); }}>
            {labels.dictation ?? "🎧 NGHE CHÉP"}
          </button>
          <button type="button" className="cine-btn ghost" onClick={() => { retroAudio.playClick(); setShowCard(true); }}>
            {labels.card ?? "THẺ NHÂN VẬT"}
          </button>
          <button type="button" className="cine-btn ghost" onClick={() => { retroAudio.playClick(); go(0); }}>
            {labels.replay ?? "↺ XEM LẠI"}
          </button>
        </div>
      </>
    );
  } else if (activeLine) {
    caption = (
      <>
        {activeLine.speakerLabel && <div className="cine-cap-speaker">{activeLine.speakerLabel}</div>}
        <div className="cine-cap-ja">
          <RubyText segments={activeLine.jaRuby} showFurigana={showFurigana} />
        </div>
        <div className="cine-cap-vi">{activeLine.vi}</div>
      </>
    );
  } else if (currentScene.instruction && kind !== "intro") {
    caption = <div className="cine-cap-hint">{currentScene.instruction.toLocaleUpperCase("vi-VN")}</div>;
  }

  return (
    <div className={`cine-player ${showVi ? "" : "hide-vi"}`}>
      <div className="cine-topbar">
        <span className="cine-title">
          {story.titleJa} · {story.level}
        </span>
        <div className="cine-tools">
          {story.characterCard && (
            <button type="button" className="cine-tool" onClick={() => setShowCard(true)} title="Thẻ thông tin">
              ?
            </button>
          )}
          <button type="button" className={`cine-tool ${showFurigana ? "on" : ""}`} onClick={onToggleFurigana} title="Furigana">
            ふ
          </button>
          <button type="button" className={`cine-tool ${showVi ? "on" : ""}`} onClick={onToggleVi} title="Phụ đề tiếng Việt">
            {showVi ? "JA·VI" : "JA"}
          </button>
          <button type="button" className="cine-tool" onClick={onToggleMute} title="Âm thanh">
            {muted ? "🔇" : "🔊"}
          </button>
          <button type="button" className="cine-tool" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>
      </div>

      <div className="cine-stage canvas-viewport">
        <canvas
          ref={canvasRef}
          width={VIRTUAL_W}
          height={VIRTUAL_H}
          className="pixel-canvas"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pressAt(toVirtual(e));
          }}
          onPointerMove={(e) => moveTo(toVirtual(e))}
          onPointerUp={(e) => releaseAt(toVirtual(e))}
          onPointerCancel={(e) => releaseAt(toVirtual(e))}
        />
        {!stageHint && <div className="cine-brand">{story.brand ?? "jp-pixel-story"}</div>}

        {stamp && kind !== "intro" && !stageHint && (
          <div className="cine-stamp" style={toPct(stamp.x ?? 160, stamp.y ?? 18)}>
            {stamp.text}
          </div>
        )}
        {stageHint && <div className="cine-hint">{stageHint}</div>}

        {visibleLabels.map((l, i) => (
          <div key={`${sceneIdx}-${i}`} className={`cine-tag ${l.style === "letter" ? "letter" : ""} ${tagEdge(l.x)}`} style={toPct(l.x, l.y)}>
            <RubyText segments={l.text} showFurigana={showFurigana} />
            {l.sub && <span className="cine-tag-sub">{l.sub}</span>}
          </div>
        ))}

        {interaction?.type === "drag" &&
          phase === "interact" &&
          (interaction.items ?? []).map((it, i) => {
            if (!it.label || dragRef.current[i]?.placed || draggingId === it.id) return null;
            const pdef = it.person ? currentScene.people?.[it.person] : undefined;
            const lift = pdef ? personBox(pdef.kind, spritesRef.current).h + 12 : 22;
            return (
              <div key={it.id} className={`cine-tag ${tagEdge(it.from[0])}`} style={toPct(it.from[0], it.from[1] - lift)}>
                <RubyText segments={it.label} showFurigana={showFurigana} />
                {it.labelVi && <span className="cine-tag-sub">{it.labelVi}</span>}
              </div>
            );
          })}
        {interaction?.type === "tap" &&
          (interaction.spots ?? []).map((s) =>
            foundIds.includes(s.id) && s.label ? (
              <div key={s.id} className={`cine-tag ${tagEdge(s.x)}`} style={toPct(s.x, s.y - 18)}>
                <RubyText segments={s.label} showFurigana={showFurigana} />
                {s.labelVi && <span className="cine-tag-sub">{s.labelVi}</span>}
              </div>
            ) : null
          )}
        {interaction?.type === "slide" && phase === "interact" && interaction.slide?.label && (
          <div className={`cine-tag ${tagEdge(interaction.slide.from[0])}`} style={toPct(interaction.slide.from[0], interaction.slide.from[1] - 16)}>
            <RubyText segments={interaction.slide.label} showFurigana={showFurigana} />
          </div>
        )}
        {interaction?.type === "turn" && phase === "interact" && interaction.turn && turnReadout !== null && (
          <div className="cine-tag cine-readout" style={toPct(interaction.turn.x, interaction.turn.y + interaction.turn.r + 9)}>
            {interaction.turn.label && (
              <span className="cine-tag-sub">
                <RubyText segments={interaction.turn.label} showFurigana={showFurigana} />
              </span>
            )}
            <RubyText
              segments={(interaction.turn.kind ?? "clock") === "clock" ? jaClockRuby(turnReadout) : `${Math.round(turnReadout)}${interaction.turn.unit ?? ""}`}
              showFurigana={showFurigana}
            />
          </div>
        )}
        {interaction?.type === "pump" && phase === "interact" && interaction.pump?.label && pumpPop > 0 && (
          <div
            key={`pump-${pumpPop}`}
            className={`cine-tag cine-pump-pop ${tagEdge(interaction.pump.x)}`}
            style={toPct(interaction.pump.x, interaction.pump.y - interaction.pump.r - 10)}
          >
            <RubyText segments={interaction.pump.label} showFurigana={showFurigana} />
          </div>
        )}
        {interaction?.type === "hold" && phase === "interact" && interaction.hold && (
          <div className={`cine-tag ${tagEdge(interaction.hold.x)}`} style={toPct(interaction.hold.x, interaction.hold.y - 12)}>
            <RubyText segments={interaction.hold.label} showFurigana={showFurigana} />
          </div>
        )}
        {telop && telopOn && phase !== "interact" && (
          <div
            key={activeLine?.id}
            className={`cine-telop ${telop.color ?? "shu"}`}
            // default below the location stamp when the scene has one (they used to collide)
            style={{ left: `${telop.x ?? 50}%`, top: `${telop.y ?? (stamp ? 32 : 24)}%` }}
          >
            <div className="cine-telop-t">
              <RubyText segments={telop.text} showFurigana={showFurigana} />
            </div>
            {telop.sub && showVi && <div className="cine-telop-s">{telop.sub}</div>}
          </div>
        )}
        {tip && tip.who && peopleStateRef.current[tip.who] ? (
          <MascotBubble
            key={tip.text}
            tip={tip}
            showFurigana={showFurigana}
            at={[
              peopleStateRef.current[tip.who].x,
              peopleStateRef.current[tip.who].y - personBox(currentScene.people?.[tip.who]?.kind ?? "", spritesRef.current).h - 6,
            ]}
          />
        ) : (
          tip && <MascotCorner key={tip.text} tip={tip} wear={story.mascot?.wear} showFurigana={showFurigana} />
        )}
        {interaction && phase === "interact" && total > 1 && (
          <div className="cine-counter">
            {progress} / {total}
          </div>
        )}

        {kind === "intro" && (
          <div className="cine-titlecard">
            <h1>
              <RubyText segments={title} showFurigana={showFurigana} />
            </h1>
            <div className="sub">{subtitle}</div>
            <button
              type="button"
              className="cine-btn"
              onClick={() => {
                startMusic();
                retroAudio.playClick();
                go(1);
              }}
            >
              ▶ {currentScene.actionLabel ?? "BẮT ĐẦU"}
            </button>
            {currentScene.titleCard?.credit && <div className="credit">{currentScene.titleCard.credit}</div>}
          </div>
        )}

        {currentScene.revealNote && phase === "ready" && (
          <div className="cine-note">
            {currentScene.revealNote.map((note, i) => (
              <div key={i}>
                <b style={{ color: note.color ?? "#ffd875" }}>{note.label}</b> {note.text}
              </div>
            ))}
          </div>
        )}

        {kind === "checklist" && phase === "ready" && (
          <div className="cine-choices">
            {checklistChoices.map((ch) => (
              <button
                key={ch.id}
                type="button"
                className={`cine-choice ${checkedIds.includes(ch.id) ? "done" : ""}`}
                disabled={pickOne && checkedIds.length > 0 && !checkedIds.includes(ch.id)}
                onClick={() => void selectChoice(ch)}
              >
                {checkedIds.includes(ch.id) ? "✓ " : ""}
                {ch.labelRuby ? <RubyText segments={ch.labelRuby} showFurigana={showFurigana} /> : ch.labelJa}
              </button>
            ))}
          </div>
        )}

        {phase === "ready" && !isLast && kind !== "intro" && (kind !== "checklist" || allChecked) && (
          <div className="cine-stage-actions">
            <button
              type="button"
              className="cine-btn"
              onClick={() => {
                retroAudio.playClick();
                go(sceneIdx + 1);
              }}
            >
              {currentScene.actionLabel ?? "TIẾP TỤC →"}
            </button>
          </div>
        )}

        {showCard && story.characterCard && (
          <InfoCard
            card={story.characterCard}
            portraitUrl={story.assets?.cardPortrait}
            unlocked={reachedEnd}
            showFurigana={showFurigana}
            onClose={() => {
              retroAudio.playClick();
              setShowCard(false);
            }}
          />
        )}
      </div>

      <div className="cine-caption">{caption}</div>
    </div>
  );
}
