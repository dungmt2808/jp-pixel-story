import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { retroAudio } from "../../audio/chiptune";
import { playStageSound } from "../../audio/stageSound";
import { resolveBgmTheme, sfxUrl } from "../../audio/themes";
import { type CinemaSceneKind, type Side } from "../../engine/cinemaModel";
import type { Vec } from "../../engine/cinemaUi";
import { lineSfx } from "../../engine/cinemaVibe";
import type { CueAnchors } from "../../engine/cues";
import { hasTelop } from "../../engine/lyrics";
import { bgmAroundLine, logStoryEvent } from "../../engine/stageRuntime";
import type { DialogueLine, MascotTip, MiniGameChoice, StoryData, StoryScene } from "../../types/story";
import { easeOutCubic, type CinemaPhase } from "./stageActor";
import type { useInteractionController } from "./useInteractionController";

export interface TranscriptEntry {
  key: string;
  sceneIdx: number;
  sceneTitle: string;
  line: DialogueLine;
}

interface UseScenePlaybackParams {
  story: StoryData;
  sceneIdx: number;
  currentScene: StoryScene;
  kind: CinemaSceneKind;
  assetsReady: boolean;
  startScene: number;
  /** first line to play in `startScene`, until another scene is shown (0 = from the start) */
  startLine?: number;
  autoplay: boolean;
  recordMode: boolean;
  phase: CinemaPhase;
  setPhase: (phase: CinemaPhase) => void;
  activeLine: DialogueLine | null;
  setActiveLine: (line: DialogueLine | null) => void;
  sceneStartRef: MutableRefObject<number>;
  stageStartRef: MutableRefObject<number>;
  playVoiceLine: (line: DialogueLine) => Promise<void>;
  pauseableSleep: (ms: number, isCancelled?: () => boolean) => Promise<void>;
  stopVoice: () => void;
  go: (idx: number) => void;
  markDone: () => void;
  interactionCtrl: ReturnType<typeof useInteractionController>;
  onResetSceneUi: () => void;
  onReachEnd: () => void;
}

/**
 * Manages CinemaStage scene timeline (`lines` -> `holdSec` -> `interact`/`ready`),
 * BGM & vibe SFX triggers, checklist choices, hands-free autoplay director, and transcript backlog.
 */
export function useScenePlayback({
  story,
  sceneIdx,
  currentScene,
  kind,
  assetsReady,
  startScene,
  startLine = 0,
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
}: UseScenePlaybackParams) {
  const [lineIdx, setLineIdx] = useState(-1);
  const [tip, setTip] = useState<MascotTip | null>(null);
  const [telopOn, setTelopOn] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [backdropOverride, setBackdropOverride] = useState<string | null>(null);
  const [history, setHistory] = useState<TranscriptEntry[]>([]);

  const anchorsRef = useRef<CueAnchors>({ lines: [], doneLines: [] });
  const pickedRef = useRef<string[]>([]);
  const portraitsRef = useRef<Partial<Record<Side, string>>>({});
  const exitRef = useRef<Partial<Record<Side, number>>>({});
  const vibeRef = useRef<{ line: DialogueLine | null; start: number }>({ line: null, start: 0 });
  const tipWhoRef = useRef<string | null>(null);
  tipWhoRef.current = tip?.who ?? null;
  const cursorRef = useRef({ x: 160, y: 120, down: false, visible: false });
  const bgmThemeRef = useRef<string | null>(null);
  const bgmStartedRef = useRef(startScene > 0);
  // "listen from line K" holds for the first scene only: once another scene was shown, every scene plays whole
  const leftStartRef = useRef(false);
  if (sceneIdx !== startScene) leftStartRef.current = true;

  // BGM switching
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

  // Record every active line into Transcript history (deduplicated per sceneIdx + line id)
  useEffect(() => {
    if (!activeLine) return;
    const key = `${sceneIdx}:${activeLine.id}`;
    const sceneTitle = currentScene.bannerTitle ?? currentScene.titleCard?.title ?? `Cảnh ${sceneIdx + 1}`;
    setHistory((prev) => (prev.some((e) => e.key === key) ? prev : [...prev, { key, sceneIdx, sceneTitle, line: activeLine }]));
  }, [activeLine, currentScene.bannerTitle, currentScene.titleCard?.title, sceneIdx]);

  // Main scene script runner
  useEffect(() => {
    if (!assetsReady) return;
    let cancelled = false;
    const isCancelled = () => cancelled;
    sceneStartRef.current = performance.now();
    anchorsRef.current = { lines: [], doneLines: [], choices: {}, spots: {}, steps: [], picked: pickedRef.current };
    portraitsRef.current = {};
    exitRef.current = {};
    onResetSceneUi();
    setPhase("lines");
    setTip(null);
    setLineIdx(-1);
    setActiveLine(null);
    setCheckedIds([]);
    setBackdropOverride(null);
    interactionCtrl.resetInteraction(currentScene.interaction);
    if (sceneIdx === story.scenes.length - 1) onReachEnd();

    const showTips = async (after: number) => {
      for (const tp of (currentScene.tips ?? []).filter((x) => (x.after ?? -1) === after)) {
        if (cancelled) return;
        setTip(tp);
        const url = sfxUrl("pop");
        if (url) logStoryEvent({ type: "sfx", audioUrl: url, lineId: `tip:${after}` }, stageStartRef.current);
        if (!recordMode) retroAudio.playSfx("pop");
        await pauseableSleep((tp.sec ?? Math.max(3.6, Math.min(7.5, Math.ceil((tp.text.length + (tp.ja?.length ?? 0)) * 0.1)))) * 1000, isCancelled);
        setTip(null);
        if (cancelled) return;
        await pauseableSleep(250, isCancelled);
      }
    };

    const from = !leftStartRef.current && sceneIdx === startScene ? Math.max(0, Math.min(startLine, currentScene.lines.length)) : 0;
    const run = async () => {
      if (from === 0) await showTips(-1);
      for (let i = 0; i < currentScene.lines.length; i++) {
        if (cancelled) return;
        if (i < from) {
          anchorsRef.current.lines[i] = 0; // said before the preview started: its cues have played
          continue;
        }
        const wait = currentScene.lines[i].waitSec ?? 0;
        if (wait > 0) {
          await pauseableSleep(wait * 1000, isCancelled);
          if (cancelled) return;
        }
        setLineIdx(i);
        anchorsRef.current.lines[i] = (performance.now() - sceneStartRef.current) / 1000;
        const music = bgmAroundLine(currentScene.lines[i], bgmThemeRef.current); // a song's band, not the scene's music
        if (music.during) switchBgm(music.during);
        await playVoiceLine(currentScene.lines[i]);
        if (cancelled) return;
        if (music.after && bgmThemeRef.current === "none") switchBgm(music.after);
        await pauseableSleep(420, isCancelled);
        await showTips(i);
      }
      if (cancelled) return;
      const holdLeft = (currentScene.holdSec ?? 0) * 1000 - (performance.now() - sceneStartRef.current);
      if (holdLeft > 0) await pauseableSleep(holdLeft, isCancelled);
      if (cancelled) return;
      if (currentScene.interaction) {
        setActiveLine(null);
        setPhase("interact");
        logStoryEvent({ type: "phase", phase: "interact", sceneIdx }, stageStartRef.current);
      } else {
        setPhase("ready");
        if (kind === "outro") playStageSound("chime", stageStartRef.current, recordMode);
      }
    };
    void run();

    return () => {
      cancelled = true;
      interactionCtrl.cancelInteraction();
      stopVoice();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetsReady, currentScene, kind, playVoiceLine, pauseableSleep, recordMode, sceneIdx, stopVoice, story.scenes.length]);

  // Telop display lifetime
  useEffect(() => {
    if (!hasTelop(activeLine)) {
      setTelopOn(false);
      return;
    }
    setTelopOn(true);
    // the line's time on screen, on the player's clock: held while paused, at the playback rate (a raw timeout took
    // the telop away mid-line after a pause, and too early at 0.75x)
    let cancelled = false;
    void pauseableSleep(Math.round((activeLine?.durationSec ?? 3) * 1000) + 300, () => cancelled).then(() => {
      if (!cancelled) setTelopOn(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeLine, pauseableSleep]);

  // Portraits, exits, and line SFX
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

  useEffect(() => {
    if (!assetsReady) return;
    switchBgm(currentScene.bgm ?? story.bgm ?? "calm");
  }, [assetsReady, currentScene, story.bgm, switchBgm]);

  useEffect(() => {
    if (assetsReady && activeLine?.bgm) switchBgm(activeLine.bgm);
  }, [activeLine, assetsReady, switchBgm]);

  const startMusic = useCallback(() => {
    bgmStartedRef.current = true;
    if (!recordMode) retroAudio.startBgm(bgmThemeRef.current ?? story.bgm ?? "calm");
  }, [recordMode, story.bgm]);

  useEffect(() => {
    if (recordMode) return;
    const onFirstGesture = () => startMusic();
    window.addEventListener("pointerdown", onFirstGesture, { once: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, [recordMode, startMusic]);

  // Checklist choices
  const selectChoice = useCallback(
    async (choice: MiniGameChoice) => {
      playStageSound("click", stageStartRef.current, recordMode);
      const now = (performance.now() - sceneStartRef.current) / 1000;
      anchorsRef.current.choices = { ...(anchorsRef.current.choices ?? {}), [choice.id]: now };
      if (!pickedRef.current.includes(choice.id)) pickedRef.current = [...pickedRef.current, choice.id];
      anchorsRef.current.picked = pickedRef.current;
      setBackdropOverride(choice.backdrop ?? null);
      setCheckedIds((prev) => (prev.includes(choice.id) ? prev : [...prev, choice.id]));
      await playVoiceLine(choice.responseLine);
    },
    [playVoiceLine, recordMode, sceneStartRef, stageStartRef]
  );

  const checklistChoices = currentScene.minigame?.choices ?? [];
  const pickOne = currentScene.minigame?.mode === "one";
  const allChecked =
    checklistChoices.length === 0 ||
    (pickOne ? checkedIds.length > 0 : checklistChoices.every((c) => checkedIds.includes(c.id)));

  // played by hand to the end (the last scene's lines said, its game won, its choices picked): the same done signal
  // as autoplay (`__JP_STORY_DONE__`, a `done` event), so a lesson opened from a package can be checked as finished.
  // The first commit of a scene still holds the scene before's phase ("ready" when its TIẾP TỤC was pressed): skipped,
  // or the last scene would be done the moment it starts.
  const doneSceneRef = useRef(-1);
  useEffect(() => {
    if (doneSceneRef.current !== sceneIdx) {
      doneSceneRef.current = sceneIdx;
      return;
    }
    if (autoplay || !assetsReady || phase !== "ready" || sceneIdx !== story.scenes.length - 1) return;
    if (kind === "checklist" && !allChecked) return;
    if (!window.__JP_STORY_DONE__) markDone();
  }, [allChecked, assetsReady, autoplay, kind, markDone, phase, sceneIdx, story.scenes.length]);

  // Autoplay / deterministic exporter director
  const moveCursor = useCallback(async (to: Vec, ms: number, down: boolean, onStep?: (p: Vec) => void) => {
    const c = cursorRef.current;
    const from: Vec = [c.x, c.y];
    const steps = Math.max(1, Math.round(ms / 33));
    for (let s = 1; s <= steps; s++) {
      const u = easeOutCubic(s / steps);
      const p: Vec = [
        from[0] + (to[0] - from[0]) * u,
        from[1] + (to[1] - from[1]) * u - (down ? Math.sin(u * Math.PI) * 14 : 0),
      ];
      c.x = p[0];
      c.y = p[1];
      c.down = down;
      onStep?.(p);
      await pauseableSleep(33);
    }
  }, [pauseableSleep]);

  useEffect(() => {
    if (!autoplay || !assetsReady) return;
    let cancelled = false;
    const isCancelled = () => cancelled;
    const c = cursorRef.current;
    const interaction = currentScene.interaction;
    const { dragRef, holdRef, pressAt, moveTo, releaseAt } = interactionCtrl;

    const direct = async () => {
      if (phase === "interact" && interaction) {
        c.visible = true;
        await pauseableSleep(500, isCancelled);
        // a step's line (counting aloud) is heard before the cursor makes the next step
        const waitStepLine = async (k: number) => {
          const ln = interaction.stepLines?.[k - 1];
          if (ln) await pauseableSleep((ln.durationSec ?? 1.2) * 1000 + 350, isCancelled);
        };
        if (interaction.type === "drag") {
          // items in list order, once; pooled (interchangeable) items: always the top of the pile (the item a
          // press there picks) until every slot is filled
          const pooled = dragRef.current.some((it) => it.pool !== undefined);
          const rounds = pooled ? dragRef.current.length * 2 : dragRef.current.length;
          for (let r = 0; r < rounds; r++) {
            if (cancelled) return;
            const loose = dragRef.current.map((d, j) => (d.placed ? -1 : j)).filter((j) => j >= 0);
            const i = pooled ? loose[loose.length - 1] : r;
            if (i === undefined) break;
            const it = dragRef.current[i];
            if (it.placed) continue;
            await moveCursor(it.pos, 450, false);
            if (cancelled) return;
            pressAt(it.pos);
            await moveCursor(it.target, 900, true, moveTo);
            if (cancelled) return;
            releaseAt(it.target);
            c.down = false;
            await pauseableSleep(450, isCancelled);
            await waitStepLine(dragRef.current.filter((d) => d.placed).length);
            // the item's own line (a card's name as it goes up) is heard before the next one
            const said = interaction.items?.[i]?.line;
            if (said && dragRef.current[i]?.placed) await pauseableSleep((said.durationSec ?? 1.2) * 1000 + 350, isCancelled);
          }
        } else if (interaction.type === "tap") {
          // a pick-one game ends on its first spot: the director taps that one
          const toTap = interaction.mode === "one" ? (interaction.spots ?? []).slice(0, 1) : interaction.spots ?? [];
          for (const s of toTap) {
            if (cancelled) return;
            await moveCursor([s.x, s.y], 550, false);
            if (cancelled) return;
            c.down = true;
            pressAt([s.x, s.y]);
            await pauseableSleep(220, isCancelled);
            c.down = false;
            if (s.line) await pauseableSleep((s.line.durationSec ?? 2.5) * 1000 + 600, isCancelled);
            else await pauseableSleep(350, isCancelled);
            await waitStepLine(interactionCtrl.foundRef.current.length);
          }
        } else if (interaction.type === "slide" && interaction.slide) {
          const sl = interaction.slide;
          await moveCursor(sl.from, 450, false);
          if (cancelled) return;
          pressAt(sl.from);
          await moveCursor(sl.to, 900, true, moveTo);
          if (cancelled) return;
          releaseAt(sl.to);
          c.down = false;
        } else if (interaction.type === "turn" && interaction.turn) {
          const tn = interaction.turn;
          const totalRad = (tn.turns ?? (Math.abs(tn.to - tn.from) || 0.75)) * Math.PI * 2;
          const rim = (a: number): Vec => [tn.x + Math.sin(a) * tn.r, tn.y - Math.cos(a) * tn.r];
          await moveCursor(rim(0), 450, false);
          if (cancelled) return;
          pressAt(rim(0));
          const steps = Math.max(12, Math.round(totalRad * 14));
          for (let i = 1; i <= steps; i++) {
            if (cancelled) return;
            const p = rim((i / steps) * totalRad);
            c.x = p[0];
            c.y = p[1];
            c.down = true;
            moveTo(p);
            await pauseableSleep(33, isCancelled);
          }
          releaseAt(rim(totalRad));
          c.down = false;
        } else if (interaction.type === "pump" && interaction.pump) {
          const pm = interaction.pump;
          const count = Math.max(1, pm.count);
          const beatMs = Math.max(260, Math.round((pm.beatSec ?? 0.55) * 1000));
          await moveCursor([pm.x, pm.y], 450, false);
          for (let i = 0; i < count; i++) {
            if (cancelled) return;
            c.down = true;
            pressAt([pm.x, pm.y]);
            await pauseableSleep(110, isCancelled);
            c.down = false;
            await pauseableSleep(Math.max(140, beatMs - 110), isCancelled);
          }
        } else if (interaction.type === "hold" && interaction.hold) {
          await moveCursor([interaction.hold.x, interaction.hold.y + 12], 500, false);
          if (cancelled) return;
          c.down = true;
          pressAt([interaction.hold.x, interaction.hold.y]);
          await pauseableSleep(interaction.hold.durationSec * 1000 + 250, isCancelled);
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
          await pauseableSleep(700, isCancelled);
          if (cancelled) return;
          await selectChoice(choice);
          if (cancelled) return;
          await pauseableSleep(500, isCancelled);
        }
      }
      await pauseableSleep(1100, isCancelled);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetsReady, autoplay, go, kind, markDone, phase, sceneIdx, selectChoice, startMusic, story]);

  return {
    lineIdx,
    tip,
    tipWhoRef,
    telopOn,
    checkedIds,
    backdropOverride,
    history,
    anchorsRef,
    portraitsRef,
    exitRef,
    vibeRef,
    cursorRef,
    startMusic,
    selectChoice,
    checklistChoices,
    pickOne,
    allChecked,
  };
}
