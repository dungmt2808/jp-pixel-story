import { useCallback, useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import { retroAudio } from "../../audio/chiptune";
import { playStageSound } from "../../audio/stageSound";
import { sfxUrl } from "../../audio/themes";
import { spawnBurst, type Particle } from "../../engine/cinemaFx";
import {
  angleStep,
  dialAngle,
  dropDragItem,
  hitTapSpot,
  initDrag,
  pickDragItem,
  slideProgress,
  slidePoint,
  turnTotal,
  turnValue,
  type DragItemState,
  type Vec,
} from "../../engine/cinemaUi";
import type { CueAnchors } from "../../engine/cues";
import { VIRTUAL_H, VIRTUAL_W } from "../../engine/pixelRenderer";
import { logStoryEvent } from "../../engine/stageRuntime";
import type { DialogueLine, SceneInteraction, StoryScene } from "../../types/story";
import { type CinemaPhase } from "./stageActor";

interface UseInteractionControllerParams {
  scene: StoryScene;
  phase: CinemaPhase;
  phaseRef: MutableRefObject<CinemaPhase>;
  setPhase: (phase: CinemaPhase) => void;
  autoplay: boolean;
  recordMode: boolean;
  total: number;
  anchorsRef: MutableRefObject<CueAnchors>;
  sceneStartRef: MutableRefObject<number>;
  stageStartRef: MutableRefObject<number>;
  particlesRef: MutableRefObject<Particle[]>;
  playVoiceLine: (line: DialogueLine) => Promise<void>;
  pauseableSleep: (ms: number, isCancelled?: () => boolean) => Promise<void>;
}

/**
 * Manages all pointer & keyboard mini-game interaction state (`drag`, `tap`, `hold`, `slide`, `turn`, `pump`)
 * as well as `doneLine` / `doneLines` progression for CinemaStage.
 */
export function useInteractionController({
  scene,
  phase,
  phaseRef,
  setPhase,
  autoplay,
  recordMode,
  total,
  anchorsRef,
  sceneStartRef,
  stageStartRef,
  particlesRef,
  playVoiceLine,
  pauseableSleep,
}: UseInteractionControllerParams) {
  const interaction = scene.interaction;
  const [progress, setProgress] = useState(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [foundIds, setFoundIds] = useState<string[]>([]);
  const [turnReadout, setTurnReadout] = useState<number | null>(interaction?.turn ? interaction.turn.from : null);
  const [pumpPop, setPumpPop] = useState(0);

  const dragRef = useRef<DragItemState[]>([]);
  const dragIdxRef = useRef(-1);
  const pointerRef = useRef<Vec>([0, 0]);
  const holdRef = useRef({ progress: 0, holding: false });
  const slideRef = useRef({ u: 0, dragging: false });
  const turnRef = useRef({ acc: 0, last: 0, dragging: false });
  const pumpRef = useRef({ beats: 0 });
  const stepCountRef = useRef(0);
  const stepAtRef = useRef<number | null>(null);
  const driveFrameRef = useRef<number | null>(null);
  const foundRef = useRef<string[]>([]);
  /** step lines play one after another (a fast player queues them, never two voices at once) */
  const voiceChainRef = useRef<Promise<void>>(Promise.resolve());
  const completingRef = useRef(false);
  const cancelledRef = useRef(false);

  const resetInteraction = useCallback((inter?: SceneInteraction) => {
    cancelledRef.current = false;
    completingRef.current = false;
    setProgress(0);
    setFoundIds([]);
    foundRef.current = [];
    setDraggingId(null);
    dragRef.current = initDrag(inter?.items ?? []);
    dragIdxRef.current = -1;
    holdRef.current = { progress: 0, holding: false };
    slideRef.current = { u: 0, dragging: false };
    turnRef.current = { acc: 0, last: 0, dragging: false };
    setTurnReadout(inter?.turn ? inter.turn.from : null);
    pumpRef.current = { beats: 0 };
    setPumpPop(0);
    stepCountRef.current = 0;
    stepAtRef.current = null;
    driveFrameRef.current = null;
    voiceChainRef.current = Promise.resolve();
  }, []);

  const cancelInteraction = useCallback(() => {
    cancelledRef.current = true;
  }, []);

  const completeInteraction = useCallback(
    async (leadLine?: DialogueLine) => {
      if (completingRef.current || cancelledRef.current) return;
      completingRef.current = true;
      setPhase("doneLine");
      logStoryEvent({ type: "phase", phase: "done" }, stageStartRef.current);
      const isDead = () => cancelledRef.current;
      await voiceChainRef.current; // the last counted step finishes before the fanfare and the done-lines
      if (isDead()) return;
      if (scene.interaction?.stepLines?.length) {
        await pauseableSleep(700, isDead); // a breath after the last count (the lab waits 1 s before going on)
        if (isDead()) return;
      }
      if (leadLine) {
        await playVoiceLine(leadLine);
        if (isDead()) return;
        await pauseableSleep(300, isDead);
        if (isDead()) return;
      }
      playStageSound("fanfare", stageStartRef.current, recordMode);
      spawnBurst(particlesRef.current, [160, 90], ["#ffe38c", "#f6eed8", "#f4b6c2"], 18, 70);
      anchorsRef.current.done = (performance.now() - sceneStartRef.current) / 1000;
      const inter = scene.interaction;
      if (inter?.doneDelaySec) {
        await pauseableSleep(inter.doneDelaySec * 1000, isDead);
        if (isDead()) return;
      }
      const doneList = [...(inter?.doneLine ? [inter.doneLine] : []), ...(inter?.doneLines ?? [])];
      for (let i = 0; i < doneList.length; i++) {
        if (isDead()) return;
        anchorsRef.current.doneLines[i] = (performance.now() - sceneStartRef.current) / 1000;
        await playVoiceLine(doneList[i]);
        if (isDead()) return;
        await pauseableSleep(300, isDead);
      }
      if (!isDead()) setPhase("ready");
    },
    [anchorsRef, particlesRef, pauseableSleep, playVoiceLine, recordMode, scene.interaction, sceneStartRef, setPhase, stageStartRef]
  );

  /** a line said after whatever is still being said (the voice chain the step lines share) */
  const queueLine = useCallback(
    (line: DialogueLine) => {
      const prev = voiceChainRef.current;
      // a failed clip must not stop the lines queued after it
      voiceChainRef.current = prev.then(() => (cancelledRef.current ? undefined : playVoiceLine(line))).catch(() => undefined);
    },
    [playVoiceLine]
  );

  const registerProgress = useCallback(
    (n: number, leadLine?: DialogueLine, itemLine?: DialogueLine) => {
      if (itemLine && n > stepCountRef.current) queueLine(itemLine);
      if (n > stepCountRef.current) {
        stepAtRef.current = performance.now();
        const at = (stepAtRef.current - sceneStartRef.current) / 1000;
        const steps = [...(anchorsRef.current.steps ?? [])];
        for (let k = stepCountRef.current; k < n; k++) {
          steps[k] = at;
          const line = scene.interaction?.stepLines?.[k];
          if (line) queueLine(line);
        }
        anchorsRef.current.steps = steps;
      }
      stepCountRef.current = n;
      setProgress(n);
      if (n >= total) void completeInteraction(leadLine);
    },
    [anchorsRef, completeInteraction, queueLine, scene.interaction, sceneStartRef, total]
  );

  const registerProgressRef = useRef(registerProgress);
  registerProgressRef.current = registerProgress;

  const toVirtual = useCallback((e: ReactPointerEvent<HTMLCanvasElement>): Vec => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * VIRTUAL_W, ((e.clientY - rect.top) / rect.height) * VIRTUAL_H];
  }, []);

  const pressAt = useCallback(
    (p: Vec) => {
      pointerRef.current = p;
      if (phaseRef.current !== "interact" || !interaction) return;
      if (interaction.type === "drag") {
        const i = pickDragItem(dragRef.current, p);
        if (i >= 0) {
          dragIdxRef.current = i;
          setDraggingId(dragRef.current[i].id);
          playStageSound("click", stageStartRef.current, recordMode);
        }
      } else if (interaction.type === "tap") {
        const id = hitTapSpot(interaction.spots ?? [], foundRef.current, p);
        if (id) {
          const spot = interaction.spots?.find((s) => s.id === id);
          anchorsRef.current.spots = {
            ...(anchorsRef.current.spots ?? {}),
            [id]: (performance.now() - sceneStartRef.current) / 1000,
          };
          playStageSound("scan", stageStartRef.current, recordMode);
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
          playStageSound("click", stageStartRef.current, recordMode);
        }
      } else if (interaction.type === "turn" && interaction.turn) {
        const tn = interaction.turn;
        if (Math.hypot(p[0] - tn.x, p[1] - tn.y) <= tn.r + 10) {
          turnRef.current.dragging = true;
          turnRef.current.last = dialAngle([tn.x, tn.y], p);
          playStageSound("click", stageStartRef.current, recordMode);
        }
      } else if (interaction.type === "pump" && interaction.pump) {
        const pm = interaction.pump;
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
    [anchorsRef, interaction, particlesRef, phaseRef, playVoiceLine, recordMode, registerProgress, sceneStartRef, stageStartRef, total]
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
          playStageSound("scan", stageStartRef.current, recordMode);
          registerProgressRef.current(1);
        }
      } else if (interaction.type === "turn" && interaction.turn && turnRef.current.dragging) {
        const tn = interaction.turn;
        const tr = turnRef.current;
        const ang = dialAngle([tn.x, tn.y], p);
        const fullTurn = turnTotal(tn);
        tr.acc = Math.max(0, Math.min(fullTurn, tr.acc + angleStep(tr.last, ang)));
        tr.last = ang;
        setTurnReadout(turnValue(tn, tr.acc / fullTurn));
        if (tr.acc >= fullTurn * 0.995) {
          tr.acc = fullTurn;
          tr.dragging = false;
          playStageSound("scan", stageStartRef.current, recordMode);
          registerProgressRef.current(1);
        }
      }
    },
    [interaction, phaseRef, recordMode, stageStartRef]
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
        playStageSound("scan", stageStartRef.current, recordMode);
        spawnBurst(particlesRef.current, r.items[i].target, ["#c78b56", "#f6eed8", "#995f39"], 12, 40);
        registerProgress(r.items.filter((it) => it.placed).length, undefined, interaction?.type === "drag" ? interaction.items?.[i]?.line : undefined);
      }
    },
    [interaction, particlesRef, recordMode, registerProgress, stageStartRef]
  );

  // pump: Space / Enter is a beat too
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

  return {
    progress,
    draggingId,
    foundIds,
    turnReadout,
    pumpPop,
    dragRef,
    dragIdxRef,
    pointerRef,
    holdRef,
    slideRef,
    turnRef,
    pumpRef,
    stepCountRef,
    stepAtRef,
    driveFrameRef,
    foundRef,
    registerProgressRef,
    resetInteraction,
    cancelInteraction,
    toVirtual,
    pressAt,
    moveTo,
    releaseAt,
  };
}
