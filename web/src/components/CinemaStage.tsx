import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { retroAudio } from "../audio/chiptune";
import { sfxUrl } from "../audio/themes";
import { FrameClock, emotePerson, logStoryEvent, overlayPass, worldCacheable as canCacheWorld } from "../engine/stageRuntime";
import { LEGACY_BADGE_OVERLAY, OVERLAYS, OVERLAYS_OVER_GRADE, drawBackdrop } from "../engine/cinemaBackdrops";
import {
  drawArcHint,
  drawCursor,
  drawDial,
  drawDitherVignette,
  drawLeaderLine,
  drawMeter,
  drawPump,
  drawSlideTrack,
  drawStream,
  drawTapBeacon,
  drawTargetGlow,
  drawThoughtFrame,
  drawWordCard,
  spawnBurst,
  stepAndDrawParticles,
  type Particle,
} from "../engine/cinemaFx";
import { actorFocus, actorX, cinemaSceneKind, resolveCast, sceneBackdropRef, visibleActors, type Side } from "../engine/cinemaModel";
import {
  dialAngle,
  driveFrame,
  HOLD_ITEM_DY,
  HOLD_METER_W,
  hintText,
  pumpBeat,
  stepHold,
  THOUGHT_GAP,
  THOUGHT_PAD,
  thoughtLayout,
  turnTotal,
  turnValue,
  type Vec,
  interactionTotal,
} from "../engine/cinemaUi";
import { cameraAt, drawEmote, drawGrade, drawLightGrade, IDENTITY_VIEW, type CameraView } from "../engine/cinemaVibe";
import {
  directionCssVars,
  parseShot,
  planScene,
  progress as stepProgress,
  resolveDirection,
  resolveEasing,
  shotView,
  transitionInto,
  type FrameSpec,
  type Subject,
} from "../engine/direction";
import { actorsAt, backdropAt, cueMoves, cueTime, setStateAt } from "../engine/cues";
import { claimStoryPacks, defaultMascotCast, releaseStoryPacks } from "../engine/mascot";
import { BUST_H, BUST_TOP, BUST_W, moodForEmote } from "../engine/mascot/stackchan";
import { drawMascotDuet, drawPerson, duetPair, personAt, personBox, type DuetSide, type PersonMove, type PersonState } from "../engine/people";
import { duetRole, eventSoundsBetween } from "../engine/proc/mascotProps";
import { VIRTUAL_H, VIRTUAL_W } from "../engine/pixelRenderer";
import { drawPixelImage } from "../engine/pixelScale";
import { captionPagesOf, PAGE_BUDGET } from "../engine/captionPages";
import { lineAtLyric, lyricIndexAt } from "../engine/lyrics";
import { isPortraitMode, portraitBox } from "../engine/portrait";
import { PROC_SET_LAYERS, PROC_SETS, type CastLight } from "../engine/proc/sets";
import { drawSceneMotion, followPoint, fxAlpha, sceneRumble, type MotionFx } from "../engine/sceneMotion";
import { poseFrames } from "../engine/spriteAnimator";
import { karaokeOf } from "../engine/karaoke";
import { KaraokeHighlighter } from "../engine/karaokeDom";
import { useStageRuntime } from "../engine/useStageRuntime";
import type { DialogueLine, LineTelop, StoryData, VocabItem } from "../types/story";
import { furiganaShortLabel, type FuriganaMode } from "../utils/furigana";
import { rubyToPlain } from "../utils/ruby";
import { createSrsCard, loadSrsDeck, saveSrsDeck, srsCardId, toggleSrsCard, type SrsCard } from "../utils/srsDeck";
import { CaptionBar } from "./cinema/CaptionBar";
import { drawActor, stampOf, type CinemaPhase } from "./cinema/stageActor";
import { StageOverlays } from "./cinema/StageOverlays";
import { TranscriptDrawer } from "./cinema/TranscriptDrawer";
import { useInteractionController } from "./cinema/useInteractionController";
import { useScenePlayback } from "./cinema/useScenePlayback";
import { WordCard } from "./reading/WordCard";

interface CinemaStageProps {
  story: StoryData;
  furiganaMode: FuriganaMode;
  showVi: boolean;
  muted: boolean;
  autoplay: boolean;
  onCycleFurigana: () => void;
  onToggleVi: () => void;
  onToggleMute: () => void;
  /** ✕ back to the library; none inside <jp-lesson> (the page round it is the way out) */
  onClose?: () => void;
  onOpenReading: () => void;
  onOpenDictation: () => void;
  /** Scene index to start from (reading page "watch this scene again"). */
  startScene?: number;
  /** Line of `startScene` to start from (タヌ Studio: "listen from this line"); the lines before it count as
   *  already said at the scene start, so the cues anchored on them have played. */
  startLine?: number;
}

const SPEED_OPTIONS = [0.75, 1, 1.25] as const;

/**
 * Modular data-driven Cinema Player (v3):
 * - Canvas stage runtime (`useStageRuntime`) + split hooks (`useInteractionController`, `useScenePlayback`)
 * - Learner controls: Pause/Resume (`P`/`Space`), Replay line (`R`), Speed (`0.75×/1×/1.25×`),
 *   Smart Furigana (`ふ 全 / N4+ / OFF`), Transcript drawer, and clickable vocab -> SRS/Anki deck.
 */
export function CinemaStage({
  story,
  furiganaMode,
  showVi,
  muted,
  autoplay,
  onCycleFurigana,
  onToggleVi,
  onToggleMute,
  onClose,
  onOpenReading,
  onOpenDictation,
  startScene = 0,
  startLine = 0,
}: CinemaStageProps) {
  const [paused, setPaused] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [drawerTab, setDrawerTab] = useState<"transcript" | "srs" | null>(null);
  const [srsDeck, setSrsDeck] = useState<SrsCard[]>(() => loadSrsDeck());
  const [pickedVocab, setPickedVocab] = useState<{ item: VocabItem; line: DialogueLine } | null>(null);
  // a word card pauses the lesson while the learner reads it (the next line used to run on and the scene change closed
  // the card); closing it plays on only if the card was what paused it
  const pausedForWord = useRef(false);
  const openWord = useCallback(
    (item: VocabItem, line: DialogueLine) => {
      if (!paused) {
        pausedForWord.current = true;
        setPaused(true);
      }
      setPickedVocab({ item, line });
    },
    [paused]
  );
  const closeWord = useCallback(() => {
    setPickedVocab(null);
    if (pausedForWord.current) {
      pausedForWord.current = false;
      setPaused(false);
    }
  }, []);

  const rt = useStageRuntime({ story, muted, initialScene: startScene, playbackRate, paused });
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
    replayAudioLine,
    pauseableSleep,
    stopVoice,
    goToScene,
    markDone,
    startLoop,
    cameraRef,
    stageStartRef,
    recordMode,
    pausedRef,
    playbackRateRef,
    voiceAge,
  } = rt;
  // the stage's own clock (backdrop, weather, props) and the line clock's shift: still while paused, lines at the rate
  const frameClockRef = useRef(new FrameClock());

  const [phase, setPhase] = useState<CinemaPhase>("lines");
  const [showCard, setShowCard] = useState(false);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [cameraZoomed, setCameraZoomed] = useState(false);
  const cameraZoomedRef = useRef(false);
  const phaseRef = useRef<CinemaPhase>("lines");
  phaseRef.current = phase;
  const particlesRef = useRef<Particle[]>([]);
  const peopleStateRef = useRef<Record<string, PersonState>>({});
  const lastSpokenRef = useRef<DialogueLine | null>(null);
  if (activeLine) lastSpokenRef.current = activeLine;
  // a sung line (`lyrics`): which lyric its clip is at, set by the draw loop on the mouths' clock
  const [lyricAt, setLyricAt] = useState<{ line: string; idx: number } | null>(null);
  const lyricAtRef = useRef<{ line: string; idx: number } | null>(null);
  // karaoke: the caption's words light up as the voice says them, on the mouths' clock (engine/karaoke.ts)
  const capJaRef = useRef<HTMLDivElement | null>(null);
  const karaokeRef = useRef<KaraokeHighlighter | null>(null);
  const karaokeOn = useMemo(
    () => typeof window === "undefined" || new URLSearchParams(window.location.search).get("karaoke") !== "off",
    []
  );
  useEffect(() => () => karaokeRef.current?.clear(), []);
  // Portrait (9:16, `?aspect=9:16`): the stage sits in a phone-shaped frame and each scene shows a window of it
  // round its people (engine/portrait.ts); the caption goes under it. The voices are credited at the end of a video
  // (exporter: the end card, <out>.description.txt) and under the player, never over the lesson.
  const portrait = useMemo(() => isPortraitMode(), []);
  // A caption box of a fixed height (9:16, a video) shows a long line in parts, each while the voice says it
  // (engine/captionPages.ts); the landscape app's caption grows with its line instead.
  const pageBudget = portrait ? PAGE_BUDGET.portrait : recordMode ? PAGE_BUDGET.landscape : null;
  /** what a line's caption follows on its voice's clock: a song's lyrics, or a long line's parts */
  const cuesOf = useCallback(
    (line: DialogueLine | null | undefined) =>
      line?.lyrics?.length ? line.lyrics : pageBudget ? captionPagesOf(line, pageBudget) ?? undefined : undefined,
    [pageBudget]
  );
  const cuesOfRef = useRef(cuesOf);
  cuesOfRef.current = cuesOf;
  // never the whole song: until the draw loop has read the clip's clock (the line's first frame) or before the first
  // lyric's `at`, its first lyric — the line's own jaRuby is every verse at once (a 9:16 caption cannot hold it)
  const activeCues = cuesOf(activeLine);
  const shownLine =
    activeLine && activeCues
      ? lineAtLyric(activeLine, lyricAt && lyricAt.line === activeLine.id ? Math.max(0, lyricAt.idx) : 0, activeCues)
      : activeLine;

  const currentScene = story.scenes[sceneIdx];
  // the lesson's direction (engine/direction): shots per line, transitions, motion timing, visual hierarchy
  // `?direction=<preset>` (or "off") tries a preset on any lesson without editing it (the exporter's --direction)
  const direction = useMemo(() => {
    const asked = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("direction") : null;
    if (asked) return asked === "off" ? null : resolveDirection({ direction: asked });
    return resolveDirection(story);
  }, [story]);
  const directionVars = useMemo(() => (direction ? directionCssVars(direction) : undefined), [direction]);
  const enterEase = useMemo(() => (direction ? resolveEasing(direction.motion.enter) : undefined), [direction]);
  const shotPlan = useMemo(() => planScene(story, sceneIdx, direction), [story, sceneIdx, direction]);
  /** the view each line ended on (a `pan` starts from the last one) */
  const lineViewRef = useRef<{ scene: number; line: string | null; view: CameraView; from: CameraView | null }>({
    scene: -1,
    line: null,
    view: IDENTITY_VIEW,
    from: null,
  });
  /** portrait: shots put their subject in the middle of the window shown, and crop less (the window already does) */
  const frameSpecRef = useRef<FrameSpec>({});
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [pinHost, setPinHost] = useState<HTMLDivElement | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = frameRef.current;
    if (!portrait || !el) return;
    // the padding box: what the absolutely placed stage is positioned in (the frame's borders are outside it)
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      setFrameSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [portrait]);
  const stageBox = portrait && frameSize && frameSize.w > 0 ? portraitBox(currentScene, story, frameSize, window.devicePixelRatio || 1) : null;
  frameSpecRef.current = stageBox
    ? { anchorX: stageBox.window.x, maxZoom: Math.max(1, Math.min(2.4, (2.6 * stageBox.window.w) / VIRTUAL_W)) }
    : {};
  // the part of the stage the frame shows (the stage is cut left and right, or letterboxed top and bottom): where
  // TIẾP TỤC and a reveal note are pinned, on the picture and never off it
  const pinRect = (() => {
    if (!stageBox || !frameSize) return undefined;
    const left = Math.max(0, stageBox.left), top = Math.max(0, stageBox.top);
    const width = Math.min(frameSize.w, stageBox.left + stageBox.width) - left;
    const height = Math.min(frameSize.h, stageBox.top + stageBox.height) - top;
    return { left, top, width, height, right: "auto", bottom: "auto" };
  })();
  const kind = cinemaSceneKind(currentScene.type);
  const cast = useMemo(() => ({ ...resolveCast(story), ...(currentScene.cast ?? {}) }), [story, currentScene]);
  const interaction = currentScene.interaction;
  const total = interaction ? interactionTotal(interaction) : 0;

  const go = useCallback(
    (idx: number) => goToScene(idx, transitionInto(story, sceneIdx, idx, direction?.edit)),
    [goToScene, story, sceneIdx, direction]
  );

  // shared pack (タヌ Studio's motions / characters) + this story's own; back to the shared pack on leave.
  // Installed while rendering (idempotent) so the very first frame already knows the story's motions, AND in the
  // effect: React StrictMode (main.tsx) runs effect → cleanup → effect on mount, and a cleanup-only effect left
  // the shared pack installed for the whole lesson (story motions then fell back to idle).
  // The registries are shared: a leaving stage puts the shared pack back only if no other stage claimed them since.
  const packOwner = useRef({});
  useMemo(() => claimStoryPacks(packOwner.current, story), [story]);
  useEffect(() => {
    const owner = packOwner.current;
    claimStoryPacks(owner, story);
    return () => releaseStoryPacks(owner);
  }, [story]);

  /** what the player's taps on people started in this scene (people `onTap`), on the scene clock */
  const tapReactionsRef = useRef<{ move: PersonMove; time: number }[]>([]);
  const lastTapRef = useRef<Record<string, number>>({});
  useEffect(() => {
    tapReactionsRef.current = [];
    lastTapRef.current = {};
  }, [sceneIdx]);
  /** the sounds of the people's motions already played in this scene (a hug's ding, a cast's whoosh), and up to when */
  const eventSoundsRef = useRef<{ scene: string; until: number; heard: Set<string> }>({ scene: "", until: 0, heard: new Set() });
  const castLayerRef = useRef<HTMLCanvasElement | null>(null);
  const worldCacheRef = useRef<{ canvas: HTMLCanvasElement | null; at: number; key: string; costMs: number }>({
    canvas: null,
    at: -1e9,
    key: "",
    costMs: 0,
  });
  const castMaskRef = useRef<HTMLCanvasElement | null>(null);
  const anchorsRefShared = useRef({ lines: [] as number[], doneLines: [] as number[] });

  const interactionCtrl = useInteractionController({
    scene: currentScene,
    phase,
    phaseRef,
    setPhase,
    autoplay,
    recordMode,
    total,
    anchorsRef: anchorsRefShared,
    sceneStartRef,
    stageStartRef,
    particlesRef,
    playVoiceLine,
    pauseableSleep,
  });

  const onResetSceneUi = useCallback(() => {
    peopleStateRef.current = {};
    cameraZoomedRef.current = false;
    setCameraZoomed(false);
    setPickedVocab(null);
    particlesRef.current = [];
  }, []);

  const onReachEnd = useCallback(() => setReachedEnd(true), []);

  const playback = useScenePlayback({
    story,
    sceneIdx,
    currentScene,
    kind,
    assetsReady,
    startScene,
    startLine,
    autoplay,
    recordMode,
    phase,
    setPhase,
    activeLine,
    setActiveLine,
    sceneStartRef,
    stageStartRef,
    playVoiceLine,
    pauseableSleep,
    stopVoice,
    go,
    markDone,
    interactionCtrl,
    onResetSceneUi,
    onReachEnd,
  });

  // Sync shared cue anchors ref between playback & interaction controller
  anchorsRefShared.current = playback.anchorsRef.current;

  const updateDeck = useCallback((next: SrsCard[]) => {
    setSrsDeck(next);
    saveSrsDeck(next);
  }, []);

  const savedVocabIds = useMemo(() => {
    const prefix = `${story.id}:`;
    const out = new Set<string>();
    for (const c of srsDeck) {
      if (c.id.startsWith(prefix)) out.add(c.id.slice(prefix.length));
    }
    return out;
  }, [srsDeck, story.id]);

  // Learner keyboard shortcuts: R = replay line, P / Space = pause/resume, Esc = close popovers
  useEffect(() => {
    if (recordMode || autoplay) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") {
        setDrawerTab(null);
        setPickedVocab(null);
        setShowCard(false);
        return;
      }
      if ((e.key === "r" || e.key === "R") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (lastSpokenRef.current) {
          e.preventDefault();
          replayAudioLine(lastSpokenRef.current);
        }
        return;
      }
      const isPumpActive = phaseRef.current === "interact" && interaction?.type === "pump";
      if ((e.key === "p" || e.key === "P" || (e.code === "Space" && !isPumpActive && phaseRef.current !== "interact")) && !e.repeat) {
        e.preventDefault();
        pausedForWord.current = false; // the learner's own choice now: closing the word card leaves it as it is
        setPaused((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [autoplay, interaction?.type, recordMode, replayAudioLine]);

  // --- render loop ------------------------------------------------------------------------------
  const showLabels = !cameraZoomed && phase !== "interact";
  const visibleLabels = showLabels
    ? (currentScene.labels ?? []).filter((l) => l.afterLine === undefined || playback.lineIdx >= l.afterLine || phase !== "lines")
    : [];
  const labelsRef = useRef(visibleLabels);
  labelsRef.current = visibleLabels;

  useEffect(() => {
    if (!assetsReady) return;
    const baseBackdrop = sceneBackdropRef(currentScene, playback.backdropOverride);
    const overlayNames = playback.backdropOverride
      ? []
      : ([currentScene.overlay ?? LEGACY_BADGE_OVERLAY[baseBackdrop], ...(currentScene.overlays ?? [])].filter(Boolean) as string[]);
    const sides = visibleActors(currentScene);
    const inter = currentScene.interaction;

    const actorBox = (side: Side) => {
      const base = cast[side];
      if (!base) return null;
      const actor = playback.portraitsRef.current[side] ? { ...base, portrait: playback.portraitsRef.current[side] } : base;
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
      const { rig, sheet } = {
        rig: actor.rig ? rigsRef.current[actor.rig] : actor.sprite ? undefined : actor.portrait ? rigsRef.current[actor.portrait] : undefined,
        sheet: actor.sprite ? spritesRef.current[actor.sprite] : actor.portrait ? spritesRef.current[actor.portrait] : undefined,
      };
      const im = actor.portrait ? imagesRef.current[`p:${actor.portrait}`] : undefined;
      const w = (rig?.data.frameWidth ?? sheet?.meta.frameWidth ?? im?.naturalWidth ?? 64) * scale;
      const h = (rig?.data.frameHeight ?? sheet?.meta.frameHeight ?? im?.naturalHeight ?? 96) * scale;
      return { side, x: actorX(side, actor), top: VIRTUAL_H - h, w, h };
    };

    return startLoop((ctx, now, dt) => {
      // paused, the backdrop and the weather hold still, and so do the line's own animations (emotes, camera moves,
      // actions), like the scene clock; playing, those run at the playback rate, as the voice does
      const { t, lineShift } = frameClockRef.current.tick(now, pausedRef.current, playbackRateRef.current);
      playback.vibeRef.current.start += lineShift;
      const elapsed = (now - sceneStartRef.current) / 1000;
      const imgs = imagesRef.current;
      const anchors = playback.anchorsRef.current;
      const backdropRef = playback.backdropOverride ? baseBackdrop : backdropAt(baseBackdrop, currentScene.cues, anchors, elapsed);

      const vibe = playback.vibeRef.current;
      const vLine = speakingRef.current !== null ? vibe.line : null;
      const vAge = Math.max(0, (now - vibe.start) / 1000);
      // the mouth follows the clip (paused with it, at its rate); recording keeps the virtual clock
      const lipAge = recordMode ? vAge : voiceAge(now);
      const vCues = cuesOfRef.current(vLine);
      if (vLine && vCues) {
        const idx = lyricIndexAt(vCues, lipAge);
        const was = lyricAtRef.current;
        if (!was || was.line !== vLine.id || was.idx !== idx) {
          lyricAtRef.current = { line: vLine.id, idx };
          setLyricAt(lyricAtRef.current);
        }
      }
      if (karaokeOn) {
        const kh = (karaokeRef.current ??= new KaraokeHighlighter("jp-karaoke"));
        if (vLine) {
          // the part shown (a long line's page, a song's lyric) lights within its own stretch of the clip
          const ci = vCues ? Math.max(0, lyricIndexAt(vCues, lipAge)) : -1;
          const cue = vCues?.[ci];
          const span: [number, number] | undefined = cue && vCues ? [cue.at, vCues[ci + 1]?.at ?? Infinity] : undefined;
          // only while the caption shows the line being said (a tap's line can speak under another caption)
          const root = capJaRef.current?.dataset.line === vLine.id ? capJaRef.current : null;
          kh.update(root, `${vLine.id}#${ci}`, () => karaokeOf(cue ? cue.jaRuby : vLine.jaRuby, vLine, span), lipAge);
        } else kh.finish(capJaRef.current);
      }
      const lipProbe = window.__JP_LIP_PROBE__;
      if (lipProbe) {
        lipProbe.age = lipAge;
        lipProbe.lineAge = vAge;
        lipProbe.stageT = t;
        lipProbe.line = vLine?.id ?? null;
        lipProbe.frames += 1;
      }
      const phaseNow = phaseRef.current;
      const cutSides = actorsAt(sides, currentScene.cues, anchors, elapsed);
      const sidesNow = phaseNow === "interact" && inter?.actors ? inter.actors : cutSides;
      const onStage = kind === "intro" ? [] : sidesNow;
      const speakerSide = vLine ? onStage.find((sd) => cast[sd]?.voice === vLine.voice) : undefined;
      const focusSide = vLine?.emoteSide && onStage.includes(vLine.emoteSide) ? vLine.emoteSide : speakerSide;
      const focusBox = focusSide ? actorBox(focusSide) : null;
      const who = vLine?.emoteWho ? peopleStateRef.current[vLine.emoteWho] : undefined;
      const whoDef = vLine?.emoteWho ? currentScene.people?.[vLine.emoteWho] : undefined;
      const focus: [number, number] =
        who && whoDef
          ? [who.x, who.y - personBox(whoDef.kind, spritesRef.current, whoDef.scale).h / 2]
          : focusBox
            ? [focusBox.x, focusBox.top + focusBox.h * 0.3]
            : [VIRTUAL_W / 2, VIRTUAL_H / 2];
      // a line's shot (its own `shot`, else the direction's plan) > its legacy `camera` > the whole stage; the
      // mini-game always sees the whole stage (its targets are placed on it)
      const lv = lineViewRef.current;
      const lineKey = vLine?.id ?? null;
      if (lv.scene !== sceneIdx) Object.assign(lv, { scene: sceneIdx, line: lineKey, from: null, view: IDENTITY_VIEW });
      else if (lv.line !== lineKey) Object.assign(lv, { line: lineKey, from: lv.view });
      // the plan has the scene's lines (explicit shots too, their subject found as the planner finds speakers); a
      // done / spot / answer line with its own `shot` is read as written
      const shot =
        vLine && phaseNow !== "interact" ? shotPlan.get(vLine.id) ?? (vLine.shot !== undefined ? parseShot(vLine.shot) : null) : null;
      if (shot) {
        const subjectOf = (on: string | null | undefined): Subject | null => {
          if (on === "left" || on === "right") {
            if (!onStage.includes(on)) return null;
            const b = actorBox(on);
            return b ? { x: b.x, y: b.top + b.h * 0.3, face: on === "left" ? 1 : -1 } : null;
          }
          const st = on ? peopleStateRef.current[on] : undefined;
          const def = on ? currentScene.people?.[on] : undefined;
          if (!st || !def || !st.visible) return null;
          const h = personBox(def.kind, spritesRef.current, def.scale).h;
          return { x: st.x, y: st.y - h * 0.8, face: st.face === "right" ? 1 : st.face === "left" ? -1 : 0 };
        };
        const on = shot.on ?? (who && vLine?.emoteWho) ?? focusSide ?? null;
        const both = on === "both";
        const subject = both ? subjectOf("left") : subjectOf(on);
        const partner = both ? subjectOf("right") : on === "left" ? subjectOf("right") : on === "right" ? subjectOf("left") : null;
        cameraRef.current = shotView(both ? { ...shot, size: "two" } : shot, vAge, {
          subject,
          partner,
          prev: lv.from,
          frame: frameSpecRef.current,
          sceneT: elapsed,
        });
      } else cameraRef.current = vLine?.camera ? cameraAt(vLine.camera, vAge, focus, vLine.durationSec ?? 3) : IDENTITY_VIEW;
      lv.view = cameraRef.current;
      const zoomed = (!shot && Boolean(vLine?.camera)) || cameraRef.current.zoom > 1.01;
      if (zoomed !== cameraZoomedRef.current) {
        cameraZoomedRef.current = zoomed;
        setCameraZoomed(zoomed);
      }

      const bgKey = backdropRef.startsWith("bg:") ? backdropRef.slice(3) : "";
      const ownBackdrop = !playback.backdropOverride && backdropRef === baseBackdrop;
      const motion = [...(story.backdropMotion?.[bgKey] ?? []), ...(ownBackdrop ? currentScene.motion ?? [] : [])];
      const bgImg = imgs[backdropRef.startsWith("bg:") ? backdropRef : `bg:${backdropRef}`];
      const bump = sceneRumble(motion, elapsed);
      if (bump) {
        if (bgImg) ctx.drawImage(bgImg, 0, 0, VIRTUAL_W, bump, 0, 0, VIRTUAL_W, bump);
        else drawBackdrop(ctx, backdropRef, t, imgs);
      }
      ctx.save();
      if (bump) ctx.translate(0, bump);
      const setName = backdropRef.startsWith("set:") ? backdropRef.slice(4) : "";
      const setState = setName && PROC_SETS[setName] ? setStateAt(currentScene.set, currentScene.cues, anchors, elapsed) : null;
      // Live play of a code-drawn world with a cast (タヌ Studio's sets, procedural mascots): the world (set, the
      // overlays under the cast, people, props, their light) is redrawn 30 times a second — 20 when one redraw costs
      // over 4 ms (a slow phone) — and reused on the frames between; the UI, cursor, emotes and the overlays over the
      // grade still run every frame. Recording draws every frame (the exporter steps at 30 fps), so videos are unchanged.
      const wc = worldCacheRef.current;
      const worldInterval = wc.costMs > 4 ? 1000 / 20 : 1000 / 30;
      const worldCacheable = canCacheWorld({
        recordMode,
        procSet: !!setState && !!PROC_SET_LAYERS[setName],
        motion: motion.length,
        bump,
        slide: inter?.type === "slide",
      });
      const reuseWorld =
        worldCacheable && wc.canvas !== null && now - wc.at < worldInterval - 2 && now >= wc.at && wc.key === `${currentScene.id}|${backdropRef}`;
      const worldStart = worldCacheable && !reuseWorld ? performance.now() : 0;
      if (reuseWorld) {
        ctx.drawImage(wc.canvas!, 0, 0);
      } else if (setName && setState) {
        PROC_SETS[setName](ctx, setState);
      } else if (!drawBackdrop(ctx, backdropRef, t, imgs)) {
        ctx.fillStyle = "#101322";
        ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      }

      const sl = inter?.type === "slide" ? inter.slide : undefined;
      if (sl?.panel && backdropRef === baseBackdrop && bgImg) {
        const u = phaseRef.current === "interact" ? interactionCtrl.slideRef.current.u : phaseRef.current === "lines" ? 0 : 1;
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

      const cueMovesNow = currentScene.people ? cueMoves(currentScene.cues, anchors) : [];
      const litLayer: (() => void)[] = [];
      for (const fx of motion) {
        const timed = fx.type !== "mover" && fx.startOn ? cueTime(fx.startOn, anchors) : 0;
        const ended = fx.endOn ? cueTime(fx.endOn, anchors) : null;
        const alpha = fxAlpha(timed, ended, elapsed, fx.fadeSec);
        if (alpha <= 0) continue;
        let drawn: MotionFx =
          fx.type === "mover" && fx.startOn ? { ...fx, delaySec: (cueTime(fx.startOn, anchors) ?? 1e9) + (fx.delaySec ?? 0) } : fx;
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
        const pass = overlayPass(OVERLAYS_OVER_GRADE.has(name), reuseWorld);
        if (pass === "lit") litLayer.push(() => OVERLAYS[name]?.(ctx, t));
        else if (pass === "under") OVERLAYS[name]?.(ctx, t);
      }

      // a set's props stand among the people by depth, and the set's light colours them (never the painted set)
      const layers = setState && !reuseWorld ? PROC_SET_LAYERS[setName] : undefined;
      const setProps = setState && layers?.props ? layers.props(setState) : [];
      const castLight: CastLight | null = setState && layers?.castLight ? layers.castLight(setState) : null;
      let castCtx: CanvasRenderingContext2D = ctx;
      if (castLight) {
        const layer = (castLayerRef.current ??= Object.assign(document.createElement("canvas"), { width: VIRTUAL_W, height: VIRTUAL_H }));
        castCtx = layer.getContext("2d")!;
        castCtx.imageSmoothingEnabled = false;
        castCtx.clearRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      }
      const depthQueue: { y: number; draw: () => void }[] = setProps.map((pr) => ({ y: pr.y, draw: () => pr.draw(castCtx) }));
      // the light is applied only where the cast and props can be (generous: hops, raised arms)
      const lightBox = [VIRTUAL_W, VIRTUAL_H, 0, 0];
      const growLight = (x0: number, y0: number, x1: number, y1: number) => {
        lightBox[0] = Math.min(lightBox[0], x0);
        lightBox[1] = Math.min(lightBox[1], y0);
        lightBox[2] = Math.max(lightBox[2], x1);
        lightBox[3] = Math.max(lightBox[3], y1);
      };
      for (const pr of setProps) growLight(...pr.box);
      // who is speaking among the people: a mascot whose id is the line's voice talks, the others glance at it
      const speakerId = vLine && currentScene.people?.[vLine.voice] ? vLine.voice : undefined;

      if (currentScene.people && !reuseWorld) {
        const moves = [...cueMoves(currentScene.cues, anchors), ...tapReactionsRef.current];
        const states = Object.fromEntries(
          Object.entries(currentScene.people).map(([id, def]) => [id, personAt(def, moves.filter((m) => m.move.who === id), elapsed)])
        );
        // people act on the SCENE clock: personAt gives poseSince / overSince / the pose history in scene seconds, so a
        // one-shot action (a cued bow, a hug, a cast) plays from its first key, not from wherever the page clock is
        const pt = elapsed;
        // what their motions sound like: each event once, logged at its own scene time (the MP4 mixes it there, not a
        // frame late); heard live unless paused or long past (a tab coming back), never twice. Another scene, or the
        // scene clock going back (a replay), starts over; a pause only holds the clock (useStageRuntime), and a lesson
        // edited in the Studio's preview keeps its scene id.
        const es = eventSoundsRef.current;
        const sceneKey = `${sceneIdx}|${currentScene.id}`;
        if (es.scene !== sceneKey || elapsed + 0.05 < es.until) Object.assign(es, { scene: sceneKey, until: 0, heard: new Set<string>() });
        for (const [id, def] of Object.entries(currentScene.people)) {
          if (!def.kind.startsWith("mascot:") || !states[id].visible) continue;
          for (const snd of eventSoundsBetween(id, states[id].history, es.until - 0.25, elapsed)) {
            if (es.heard.has(snd.key)) continue;
            es.heard.add(snd.key);
            const url = sfxUrl(snd.sfx);
            if (url) logStoryEvent({ type: "sfx", audioUrl: url, lineId: `event:${id}:${snd.event}` }, stageStartRef.current, sceneStartRef.current + snd.at * 1000);
            if (!recordMode && !pausedRef.current && elapsed - snd.at < 0.3) retroAudio.playSfx(snd.sfx);
          }
        }
        es.until = elapsed;
        // two mascots playing the two roles of a duet (hug_duet.A / .B) are drawn together, at the nearer one's depth
        const duets: Record<string, { A?: DuetSide & { y: number; id: string }; B?: DuetSide & { y: number; id: string } }> = {};
        for (const [id, def] of Object.entries(currentScene.people)) {
          const st = states[id];
          peopleStateRef.current[id] = st;
          if (def.hideWhileInteract && phaseNow === "interact") continue;
          if (def.onlyWhileInteract && phaseNow !== "interact") continue;
          const saying = playback.tipWhoRef.current === id && !st.pose.startsWith("walk") ? { ...st, pose: "wave" as const } : st;
          let frame: number | undefined;
          const drv = inter?.drive?.who === id ? inter.drive : undefined;
          const sheet = drv && def.kind.startsWith("sprite:") ? spritesRef.current[def.kind.slice(7)] : undefined;
          if (drv && sheet && inter) {
            const steps = Math.max(1, interactionTotal(inter));
            const finished = phaseNow === "doneLine" || phaseNow === "ready";
            const live =
              inter.type === "hold"
                ? interactionCtrl.holdRef.current.progress
                : inter.type === "slide"
                  ? interactionCtrl.slideRef.current.u
                  : inter.type === "turn" && inter.turn
                    ? interactionCtrl.turnRef.current.acc / turnTotal(inter.turn)
                    : interactionCtrl.stepCountRef.current / Math.max(1, steps);
            const progress01 = finished ? 1 : live;
            const active =
              phaseNow === "interact" &&
              (inter.type === "hold"
                ? interactionCtrl.holdRef.current.holding
                : inter.type === "slide"
                  ? interactionCtrl.slideRef.current.dragging
                  : inter.type === "turn"
                    ? interactionCtrl.turnRef.current.dragging
                    : interactionCtrl.dragIdxRef.current >= 0);
            const stepAge = interactionCtrl.stepAtRef.current === null ? null : (now - interactionCtrl.stepAtRef.current) / 1000;
            frame = driveFrame(poseFrames(sheet.meta, drv.pose), drv.by, {
              active,
              progress: progress01,
              t,
              stepAge,
              fps: drv.fps,
              stepSec: drv.stepSec,
            });
            if (drv.flash && drv.by !== "holding" && interactionCtrl.driveFrameRef.current !== null && frame !== interactionCtrl.driveFrameRef.current) {
              spawnBurst(particlesRef.current, drv.flash, ["#ffffff", "#ffe38c", "#f6eed8"], 10, 36);
            }
            interactionCtrl.driveFrameRef.current = frame;
          }
          // singing along (`chorus`): this person's own mora timeline on the same clip
          const along = vLine?.chorus?.[id];
          const talk =
            def.kind.startsWith("mascot:") && vLine
              ? id === speakerId || along !== undefined
                ? { talk: { mouth: id === speakerId ? vLine.mouth : along || vLine.mouth, age: lipAge, dur: vLine.durationSec ?? 1.5 } }
                : speakerId && states[speakerId]?.visible
                  ? { lookAtX: states[speakerId].x }
                  : undefined
              : undefined;
          const shown = drv ? { ...saying, pose: drv.pose } : saying;
          if (castLight && st.visible) {
            // a mascot's light is never smaller than one at the default 1.4
            const box = personBox(def.kind, spritesRef.current, def.kind.startsWith("mascot:") ? Math.max(1.4, def.scale ?? 1.4) : def.scale);
            growLight(st.x - box.w / 2 - 28, st.y - box.h - 64, st.x + box.w / 2 + 28, st.y + 10);
          }
          const dr = def.kind.startsWith("mascot:") && frame === undefined ? duetRole(shown.pose) : null;
          if (dr && !duets[dr.name]?.[dr.role]) {
            (duets[dr.name] ??= {})[dr.role] = { def, s: shown, talk, y: st.y, id };
            continue;
          }
          depthQueue.push({ y: st.y, draw: () => drawPerson(castCtx, def, shown, pt, spritesRef.current, frame, talk) });
        }
        for (const [name, { A, B }] of Object.entries(duets)) {
          if (A && B) {
            const pair = duetPair(name, A, B, pt);
            // where the duet put them, for what follows a person (emotes, thought bubbles, tips, taps)
            if (pair) {
              for (const [side, m] of [[A, pair.mA], [B, pair.mB]] as const) {
                peopleStateRef.current[side.id] = { ...peopleStateRef.current[side.id], x: m.x, face: m.facing === 1 ? "right" : "left" };
              }
            }
            depthQueue.push({ y: Math.max(A.y, B.y), draw: () => drawMascotDuet(castCtx, name, A, B, pt, pair) });
          } else for (const side of [A, B]) if (side) depthQueue.push({ y: side.y, draw: () => drawPerson(castCtx, side.def, side.s, pt, spritesRef.current, undefined, side.talk) });
        }
      }
      // by depth only where a set brings props (other stories keep their people in the order they list them)
      (setProps.length ? depthQueue.sort((a, b) => a.y - b.y) : depthQueue).forEach((d) => d.draw());
      if (castLight && castLayerRef.current) {
        // the lab's grade: multiply the cast layer by the light colour, keep its alpha, add the warm lamplight on top
        const layer = castLayerRef.current;
        const mask = (castMaskRef.current ??= Object.assign(document.createElement("canvas"), { width: VIRTUAL_W, height: VIRTUAL_H }));
        const mk = mask.getContext("2d")!;
        const lx = Math.max(0, Math.floor(lightBox[0])), ly = Math.max(0, Math.floor(lightBox[1]));
        const lw = Math.min(VIRTUAL_W, Math.ceil(lightBox[2])) - lx, lh = Math.min(VIRTUAL_H, Math.ceil(lightBox[3])) - ly;
        if (lw > 0 && lh > 0) {
          mk.clearRect(lx, ly, lw, lh);
          mk.drawImage(layer, lx, ly, lw, lh, lx, ly, lw, lh);
          castCtx.globalCompositeOperation = "multiply";
          castCtx.fillStyle = `rgb(${castLight.rgb.map((v) => Math.round(v)).join(",")})`;
          castCtx.fillRect(lx, ly, lw, lh);
          castCtx.globalCompositeOperation = "destination-in";
          castCtx.drawImage(mask, lx, ly, lw, lh, lx, ly, lw, lh);
        }
        if (castLight.warm && lw > 0 && lh > 0) {
          const [wx, wy, wr, rgb, a] = castLight.warm;
          const g = castCtx.createRadialGradient(wx, wy, 0, wx, wy, wr);
          g.addColorStop(0, `rgba(${rgb},${a})`);
          g.addColorStop(1, `rgba(${rgb},0)`);
          castCtx.globalCompositeOperation = "source-atop";
          castCtx.fillStyle = g;
          castCtx.fillRect(Math.floor(wx - wr), Math.floor(wy - wr), Math.ceil(2 * wr), Math.ceil(2 * wr));
        }
        castCtx.globalCompositeOperation = "source-over";
        if (lw > 0 && lh > 0) ctx.drawImage(layer, lx, ly, lw, lh, lx, ly, lw, lh);
      }
      if (worldCacheable && !reuseWorld) {
        const cache = (wc.canvas ??= Object.assign(document.createElement("canvas"), { width: VIRTUAL_W, height: VIRTUAL_H }));
        const cc = cache.getContext("2d")!;
        cc.clearRect(0, 0, VIRTUAL_W, VIRTUAL_H);
        cc.drawImage(ctx.canvas, 0, 0);
        wc.at = now;
        wc.key = `${currentScene.id}|${backdropRef}`;
        wc.costMs = wc.costMs * 0.8 + (performance.now() - worldStart) * 0.2; // smoothed cost of one redraw
      }

      if (kind !== "intro") {
        const speaking = speakingRef.current;
        const actionSide = vLine?.action ? vLine.actionSide ?? vLine.emoteSide ?? speakerSide : undefined;
        sidesNow.forEach((side, i) => {
          const base = cast[side];
          if (!base) return;
          const actor = playback.portraitsRef.current[side] ? { ...base, portrait: playback.portraitsRef.current[side] } : base;
          const focusObj = actorFocus(side, cast, speaking, sidesNow);
          const exitAt = playback.exitRef.current[side];
          const stay = exitAt === undefined ? 1 : Math.max(0, Math.min(1, 1 - (now - exitAt) / 600));
          if (stay <= 0) return;
          const myLine = focusObj.talking ? playback.vibeRef.current.line : null;
          drawActor(
            ctx,
            side,
            actor.mascot && !actor.wear ? { ...actor, wear: story.mascot?.wear } : actor,
            { imgs, sprites: spritesRef.current, rigs: rigsRef.current },
            {
              ...focusObj,
              enterProgress:
                (direction ? stepProgress(elapsed, i * direction.motion.stagger, direction.motion.base) : Math.min(elapsed / (0.5 + i * 0.1), 1)) *
                stay,
              enterEase,
              dim: direction?.visual.dimListener,
              t,
              action: side === actionSide ? vLine?.action : undefined,
              actionAge: vAge,
              mood: myLine ? myLine.mascotMood ?? moodForEmote(myLine.emote) ?? "idle" : "idle",
              mouth: myLine?.mouth,
              lineAge: lipAge,
            }
          );
        });
      }
      ctx.restore();

      const interacting = phaseNow === "interact";
      const uiLayer: (() => void)[] = [];
      if (inter?.type === "drag") {
        const items = interactionCtrl.dragRef.current;
        const firstOpen = items.findIndex((it) => !it.placed);
        items.forEach((it, i) => {
          const spec = inter.items?.[i];
          const im = spec ? imgs[`i:${spec.item}`] : undefined;
          const dragging = interactionCtrl.dragIdxRef.current === i;
          if (interacting && !it.placed && i === firstOpen && !dragging) {
            uiLayer.push(() => {
              drawTargetGlow(ctx, it.target, t);
              drawArcHint(ctx, it.pos, it.target, t);
            });
          }
          if (interacting && dragging) uiLayer.push(() => drawTargetGlow(ctx, it.target, t));
          const pos = dragging ? interactionCtrl.pointerRef.current : it.pos;
          const personDef = spec?.person ? currentScene.people?.[spec.person] : undefined;
          if (im) {
            const bob = !it.placed && !dragging && interacting ? Math.round(Math.sin(t * 4 + i) * 1) : 0;
            drawPixelImage(ctx, im, Math.round(pos[0] - im.naturalWidth / 2), Math.round(pos[1] - im.naturalHeight / 2) + bob, im.naturalWidth, im.naturalHeight);
          } else if (personDef && interacting) {
            const st: PersonState = { x: pos[0], y: pos[1], face: "right", pose: dragging ? "walk" : "stand", visible: true, alpha: 1, lift: 0 };
            drawPerson(ctx, personDef, st, t, spritesRef.current);
          } else if (spec && !spec.item && !spec.person && (interacting || it.placed)) {
            // no picture yet (a lesson made in the Studio): a word card, its label above it
            const bob = !it.placed && !dragging && interacting ? Math.round(Math.sin(t * 4 + i) * 1) : 0;
            drawWordCard(ctx, [pos[0], pos[1] + bob], i, dragging);
          }
        });
      } else if (inter?.type === "tap") {
        for (const s of inter.spots ?? []) {
          const found = interactionCtrl.foundRef.current.includes(s.id);
          const im = s.item ? imgs[`i:${s.item}`] : undefined;
          if (found && im) {
            drawPixelImage(ctx, im, Math.round(s.x - im.naturalWidth / 2), Math.round(s.y - im.naturalHeight / 2), im.naturalWidth, im.naturalHeight);
          } else if (!found && interacting) {
            uiLayer.push(() => drawTapBeacon(ctx, [s.x, s.y], t, s.x));
          }
        }
      } else if (inter?.type === "slide" && inter.slide && interacting) {
        const sSpec = inter.slide;
        uiLayer.push(() => drawSlideTrack(ctx, sSpec.from, sSpec.to, interactionCtrl.slideRef.current.u, t, interactionCtrl.slideRef.current.dragging));
      } else if (inter?.type === "turn" && inter.turn && interacting) {
        const tn = inter.turn;
        const fullTurn = turnTotal(tn);
        const p01 = interactionCtrl.turnRef.current.acc / fullTurn;
        const clock = (tn.kind ?? "clock") === "clock";
        const value = turnValue(tn, p01);
        const angle = clock ? (value % 1) * Math.PI * 2 : -0.75 * Math.PI + p01 * fullTurn;
        const target = clock ? angle + (fullTurn - interactionCtrl.turnRef.current.acc) : -0.75 * Math.PI + fullTurn;
        const dragging = interactionCtrl.turnRef.current.dragging;
        uiLayer.push(() => drawDial(ctx, [tn.x, tn.y], tn.r, { kind: clock ? "clock" : "knob", hours: value, angle, targetAngle: target, t, dragging }));
      } else if (inter?.type === "pump" && inter.pump && interacting) {
        const pm = inter.pump;
        const hitAge = interactionCtrl.stepAtRef.current === null ? null : (now - interactionCtrl.stepAtRef.current) / 1000;
        const done = interactionCtrl.pumpRef.current.beats;
        uiLayer.push(() =>
          drawPump(ctx, [pm.x, pm.y], pm.r, {
            count: Math.max(1, pm.count),
            done,
            beat: pumpBeat(t, pm.beatSec),
            hitAge,
            t,
          })
        );
      } else if (inter?.type === "hold" && inter.hold) {
        const h = inter.hold;
        const hr = interactionCtrl.holdRef.current;
        if (interacting) {
          const before = hr.progress;
          hr.progress = stepHold(hr.progress, hr.holding, dt, h.durationSec);
          if (before < 1 && hr.progress >= 1) {
            hr.holding = false;
            interactionCtrl.registerProgressRef.current(1);
          }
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

      drawLightGrade(ctx, currentScene.light);
      if (direction?.visual.grade) drawGrade(ctx, direction.visual.grade);
      for (const draw of litLayer) draw();
      for (const draw of uiLayer) draw();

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
            head = [Math.round(pst.x), Math.round(pst.y - personBox(pdef.kind, spritesRef.current, pdef.scale).h + 2)];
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

      // over its person (emoteWho, or the speaker of a scene with no bust on stage), else over a bust
      const emoteKey = vLine?.emote ? emotePerson(vLine, currentScene.people, onStage.length) : null;
      const emoteWho = emoteKey ? peopleStateRef.current[emoteKey] : undefined;
      const emoteDef = emoteKey ? currentScene.people?.[emoteKey] : undefined;
      if (vLine?.emote && emoteWho && emoteDef && (vLine.emoteWho || emoteWho.visible)) {
        const box = personBox(emoteDef.kind, spritesRef.current, emoteDef.scale);
        drawEmote(ctx, vLine.emote, emoteWho.x + (emoteWho.face === "right" ? 4 : -4), emoteWho.y - box.h - 2, vAge, 1);
      } else if (vLine?.emote) {
        const emoteSide = vLine.emoteSide ?? speakerSide ?? onStage[0];
        const b = emoteSide ? actorBox(emoteSide) : null;
        if (b) {
          const dir = b.side === "left" ? 1 : -1;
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
      const c = playback.cursorRef.current;
      if (c.visible && autoplay) drawCursor(ctx, c.x, c.y, c.down);
    });
  }, [
    assetsReady,
    autoplay,
    cameraRef,
    cast,
    currentScene,
    imagesRef,
    interactionCtrl,
    kind,
    playback,
    rigsRef,
    sceneStartRef,
    speakingRef,
    spritesRef,
    startLoop,
    story.backdropMotion,
    story.look?.vignette,
    direction,
    enterEase,
    shotPlan,
    sceneIdx,
  ]);

  const stamp = stampOf(currentScene.stamp);
  const telop: LineTelop | null = shownLine?.telop
    ? typeof shownLine.telop === "string"
      ? { text: shownLine.telop }
      : shownLine.telop
    : null;
  const title = currentScene.titleCard?.title ?? currentScene.bannerTitle ?? story.titleJa;
  const subtitle = currentScene.titleCard?.subtitle ?? currentScene.bannerSubtitle ?? story.level;
  const isLast = sceneIdx + 1 >= story.scenes.length;
  const stageHint = phase === "interact" && interaction ? hintText(interaction.hint, interactionCtrl.progress, total) : null;

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    setPlaybackRate(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]);
  };

  /** a tap on a person with `onTap`, outside a mini-game: it reacts (the living cast of the lab episodes) */
  const tapPerson = (p: [number, number]): boolean => {
    const people = currentScene.people ?? {};
    const elapsed = (performance.now() - sceneStartRef.current) / 1000;
    for (const [id, def] of Object.entries(people)) {
      const tap = def.onTap;
      const st = peopleStateRef.current[id];
      if (!tap || !st?.visible) continue;
      // a mascot's tap box is never smaller than one at the default 1.4 (a small one stays easy to hit)
      const box = personBox(def.kind, spritesRef.current, def.kind.startsWith("mascot:") ? Math.max(1.4, def.scale ?? 1.4) : def.scale);
      const w = box.w / 2 + 4, h = box.h + 4;
      if (Math.abs(p[0] - st.x) > w || p[1] > st.y + 4 || p[1] < st.y - h) continue;
      if (elapsed - (lastTapRef.current[id] ?? -9) < 0.8) return true; // one reaction at a time
      lastTapRef.current[id] = elapsed;
      tapReactionsRef.current = [
        ...tapReactionsRef.current,
        { move: { who: id, ...(tap.do ? { do: tap.do } : {}), ...(tap.over ? { over: tap.over } : {}), ...(tap.hop ? { hop: tap.hop } : {}) }, time: elapsed },
      ];
      const sfx = tap.sfx ?? "pop";
      const url = sfxUrl(sfx);
      if (url) logStoryEvent({ type: "sfx", audioUrl: url, lineId: `tap:${id}` }, stageStartRef.current); // like a pump beat
      retroAudio.playSfx(sfx);
      spawnBurst(particlesRef.current, [st.x, st.y - h * 0.7], ["#ffe38c", "#f6eed8", "#f4b6c2"], 8, 30);
      if (tap.line && speakingRef.current === null) void playVoiceLine(tap.line as unknown as DialogueLine);
      return true;
    }
    return false;
  };

  return (
    <div
      className={`cine-player${portrait ? " portrait" : ""}${recordMode ? " record" : ""} ${showVi ? "" : "hide-vi"}`}
      data-direction={direction?.preset}
      data-telop-pop={direction?.visual.telopPop}
      style={directionVars as CSSProperties | undefined}
    >
      <div className="cine-topbar">
        <span className="cine-title">
          {story.titleJa} · {story.level}
        </span>
        <div className="cine-tools">
          {!recordMode && (
            <>
              <button
                type="button"
                className={`cine-tool ${paused ? "on" : ""}`}
                onClick={() => {
                  pausedForWord.current = false;
                  setPaused((v) => !v);
                }}
                title={paused ? "Tiếp tục (P)" : "Tạm dừng (P)"}
              >
                {paused ? "▶" : "⏸"}
              </button>
              <button
                type="button"
                className="cine-tool"
                disabled={!lastSpokenRef.current}
                onClick={() => replayAudioLine(lastSpokenRef.current)}
                title="Nghe lại câu vừa rồi (R)"
              >
                ↺
              </button>
              <button type="button" className="cine-tool" onClick={cycleSpeed} title="Tốc độ giọng">
                {playbackRate}×
              </button>
              <button
                type="button"
                className={`cine-tool ${drawerTab !== null ? "on" : ""}`}
                onClick={() => setDrawerTab((prev) => (prev ? null : "transcript"))}
                title="Lịch sử hội thoại & Thẻ SRS"
              >
                📜{srsDeck.length > 0 ? ` ${srsDeck.length}` : ""}
              </button>
            </>
          )}
          {story.characterCard && (
            <button type="button" className="cine-tool" onClick={() => setShowCard(true)} title="Thẻ thông tin">
              ?
            </button>
          )}
          <button
            type="button"
            className={`cine-tool ${furiganaMode !== "off" ? "on" : ""}`}
            onClick={onCycleFurigana}
            title="Chế độ Furigana: Tất cả / Thông minh (N4+) / Tắt"
          >
            {furiganaShortLabel(furiganaMode)}
          </button>
          <button type="button" className={`cine-tool ${showVi ? "on" : ""}`} onClick={onToggleVi} title="Phụ đề tiếng Việt">
            {showVi ? "JA·VI" : "JA"}
          </button>
          <button type="button" className="cine-tool" onClick={onToggleMute} title="Âm thanh">
            {muted ? "🔇" : "🔊"}
          </button>
          {onClose && (
            <button type="button" className="cine-tool" onClick={onClose} title="Đóng">
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="cine-frame" ref={frameRef}>
        <div
          className="cine-stage canvas-viewport"
          style={stageBox ? { left: stageBox.left, top: stageBox.top, width: stageBox.width, height: stageBox.height } : undefined}
        >
          <canvas
            ref={canvasRef}
            width={VIRTUAL_W}
            height={VIRTUAL_H}
            className="pixel-canvas"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = interactionCtrl.toVirtual(e);
              if (phaseRef.current !== "interact" && tapPerson(p)) return;
              interactionCtrl.pressAt(p);
            }}
            onPointerMove={(e) => interactionCtrl.moveTo(interactionCtrl.toVirtual(e))}
            onPointerUp={(e) => interactionCtrl.releaseAt(interactionCtrl.toVirtual(e))}
            onPointerCancel={(e) => interactionCtrl.releaseAt(interactionCtrl.toVirtual(e))}
          />

          <StageOverlays
            story={story}
            sceneIdx={sceneIdx}
            currentScene={currentScene}
            kind={kind}
            phase={phase}
            furiganaMode={furiganaMode}
            stageHint={stageHint}
            stamp={stamp}
            visibleLabels={visibleLabels}
            progress={interactionCtrl.progress}
            total={total}
            draggingId={interactionCtrl.draggingId}
            cameraZoomed={cameraZoomed}
            foundIds={interactionCtrl.foundIds}
            turnReadout={interactionCtrl.turnReadout}
            pumpPop={interactionCtrl.pumpPop}
            dragRef={interactionCtrl.dragRef}
            spritesRef={spritesRef}
            peopleStateRef={peopleStateRef}
            telop={telop}
            telopOn={playback.telopOn}
            telopColor={direction?.visual.telopColor}
            activeLineId={shownLine && shownLine !== activeLine && lyricAt ? `${shownLine.id}#${lyricAt.idx}` : activeLine?.id}
            tip={playback.tip}
            title={title}
            subtitle={subtitle}
            checklistChoices={playback.checklistChoices}
            checkedIds={playback.checkedIds}
            pickOne={playback.pickOne}
            allChecked={playback.allChecked}
            isLast={isLast}
            showVi={showVi}
            showCard={showCard}
            reachedEnd={reachedEnd}
            frameHost={portrait ? pinHost : null}
            onStartMusic={playback.startMusic}
            onGoScene={go}
            onSelectChoice={playback.selectChoice}
            onCloseCard={() => setShowCard(false)}
          />
        </div>
        {portrait && <div className="cine-frame-pins" ref={setPinHost} style={pinRect} />}
      </div>

      <CaptionBar
        currentScene={currentScene}
        kind={kind}
        phase={phase}
        checkedCount={playback.checkedIds.length}
        activeLine={shownLine}
        furiganaMode={furiganaMode}
        recordMode={recordMode}
        vocab={story.reading?.vocab ?? []}
        savedVocabIds={savedVocabIds}
        onReplayLine={replayAudioLine}
        onPickVocab={openWord}
        onOpenReading={onOpenReading}
        onOpenDictation={onOpenDictation}
        onOpenCard={() => setShowCard(true)}
        onReplayStory={() => go(0)}
        jaRef={capJaRef}
      />

      {pickedVocab && (
        <div className="cine-word-pop">
          <WordCard
            item={pickedVocab.item}
            showFurigana={furiganaMode}
            showVi={showVi}
            savedInSrs={srsDeck.some((c) => c.id === srsCardId(story.id, pickedVocab.item.id))}
            onToggleSrs={() => {
              const card = createSrsCard(pickedVocab.item, {
                storyId: story.id,
                storyTitle: story.titleJa,
                exampleJa: rubyToPlain(pickedVocab.line.jaRuby),
                exampleVi: pickedVocab.line.vi,
              });
              updateDeck(toggleSrsCard(srsDeck, card).deck);
            }}
            onClose={closeWord}
          />
        </div>
      )}

      {drawerTab && !recordMode && (
        <TranscriptDrawer
          tab={drawerTab}
          onChangeTab={setDrawerTab}
          onClose={() => setDrawerTab(null)}
          entries={playback.history}
          activeLineId={activeLine?.id}
          furiganaMode={furiganaMode}
          showVi={showVi}
          onReplayLine={replayAudioLine}
          deck={srsDeck}
          onUpdateDeck={updateDeck}
        />
      )}
    </div>
  );
}
