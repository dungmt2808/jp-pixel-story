import { useCallback, useEffect, useRef, useState } from "react";
import { cameraSourceRect, IDENTITY_VIEW, type CameraView } from "./cinemaVibe";
import { retroAudio } from "../audio/chiptune";
import { playStageSound } from "../audio/stageSound";
import type { DialogueLine, StoryData } from "../types/story";
import { resolveAssetUrl } from "../utils/assetUrl";
import { drawBayerDitherOverlay } from "./bayerDither";
import { composeTransition, parseTransition, type TransitionSpec } from "./direction/transitions";
import { VIRTUAL_H, VIRTUAL_W } from "./pixelRenderer";
import { loadRig, type Rig } from "./rigAnimator";
import { loadSpriteSheet, type SpriteSheet } from "./spriteAnimator";
import {
  backingScale,
  captionOf,
  idleTransition,
  isRecordMode,
  logStoryEvent,
  stepTransition,
  voiceHoldMs,
  VoiceClock,
  type TransitionState,
} from "./stageRuntime";

export type StageDrawFn = (ctx: CanvasRenderingContext2D, now: number, dt: number) => void;

/**
 * Blit the 320x200 virtual frame onto the visible canvas at a WHOLE-NUMBER scale.
 * The browser then only has to shrink that slightly (smoothly) to the CSS size, so every
 * virtual pixel ends up the same size on screen (no 3px/4px column banding at odd widths).
 */
function present(canvas: HTMLCanvasElement, buffer: HTMLCanvasElement, view: CameraView = IDENTITY_VIEW): void {
  const cssW = canvas.getBoundingClientRect().width || VIRTUAL_W;
  const k = backingScale(cssW, VIRTUAL_W, window.devicePixelRatio || 1);
  if (canvas.width !== VIRTUAL_W * k || canvas.height !== VIRTUAL_H * k) {
    canvas.width = VIRTUAL_W * k;
    canvas.height = VIRTUAL_H * k;
    canvas.style.imageRendering = "auto";
  }
  const out = canvas.getContext("2d");
  if (!out) return;
  out.imageSmoothingEnabled = false;
  if (view.zoom <= 1 && view.cx === VIRTUAL_W / 2 && view.cy === VIRTUAL_H / 2) {
    out.drawImage(buffer, 0, 0, canvas.width, canvas.height);
    return;
  }
  // camera move: present a crop of the frame (the virtual frame itself is never resampled)
  const { sx, sy, sw, sh } = cameraSourceRect(view);
  out.drawImage(buffer, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}

const makeFrameCanvas = () => Object.assign(document.createElement("canvas"), { width: VIRTUAL_W, height: VIRTUAL_H });

/**
 * The frame as the camera shows it, at 320x200 (a crop scaled up by whole source pixels, no smoothing) in `into`;
 * the identity view copies the buffer as it is.
 */
function bakeView(buffer: HTMLCanvasElement, view: CameraView, into: HTMLCanvasElement): HTMLCanvasElement {
  const c = into.getContext("2d", { willReadFrequently: true });
  if (!c) return buffer;
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, VIRTUAL_W, VIRTUAL_H);
  if (view.zoom <= 1 && view.cx === VIRTUAL_W / 2 && view.cy === VIRTUAL_H / 2) c.drawImage(buffer, 0, 0);
  else {
    const { sx, sy, sw, sh } = cameraSourceRect(view);
    c.drawImage(buffer, sx, sy, sw, sh, 0, 0, VIRTUAL_W, VIRTUAL_H);
  }
  return into;
}

/**
 * Everything the interactive stages used to copy-paste: asset + sprite preloading, VOICEVOX
 * line playback (with autoplay-safe timing and deterministic record mode), Bayer scene
 * transitions, the render loop with integer-scaled presentation, and exporter signals.
 */
export function useStageRuntime({
  story,
  muted,
  initialScene = 0,
  playbackRate = 1,
  paused = false,
}: {
  story: StoryData;
  muted: boolean;
  /** Start at this scene (e.g. "watch this scene again" from the reading page). */
  initialScene?: number;
  /** Audio & fallback timing rate (0.75..1.5; ignored and forced to 1 in recordMode). */
  playbackRate?: number;
  /** Interactive pause flag (ignored in recordMode). */
  paused?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bufferRef = useRef<HTMLCanvasElement | null>(null);
  /** Camera view the stage sets every frame (vibe kit); identity = whole frame. */
  const cameraRef = useRef<CameraView>(IDENTITY_VIEW);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioFallbackRef = useRef<(() => void) | null>(null);
  const replayAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceTimerMetaRef = useRef<{ deadline: number; remainingMs: number; onDone: () => void } | null>(null);
  const imagesRef = useRef<Record<string, HTMLImageElement>>({});
  const spritesRef = useRef<Record<string, SpriteSheet>>({});
  const rigsRef = useRef<Record<string, Rig>>({});
  const mutedRef = useRef(muted);
  const recordMode = useRef(isRecordMode()).current;
  const playbackRateRef = useRef(recordMode ? 1 : Math.max(0.5, Math.min(2, playbackRate)));
  const pausedRef = useRef(recordMode ? false : paused);
  /** the lip-sync clock of the current voice line (clip seconds: stops on pause, runs at the playback rate) */
  const voiceClockRef = useRef(new VoiceClock());

  const [assetsReady, setAssetsReady] = useState(false);
  const [sceneIdx, setSceneIdx] = useState(() =>
    Math.max(0, Math.min(initialScene, story.scenes.length - 1))
  );
  const [activeLine, setActiveLine] = useState<DialogueLine | null>(null);

  const transitionRef = useRef<TransitionState>(idleTransition());
  /**
   * Scene transitions of the direction kit (dissolve, wipe, iris…): the old scene's last frame as it was shown (its
   * camera crop baked in) and the progress 0 → 1 against the new scene's live frames.
   */
  const sceneFxRef = useRef<{ spec: TransitionSpec | null; snapshot: ImageData | null; p: number; canvas: HTMLCanvasElement | null }>({
    spec: null,
    snapshot: null,
    p: 1,
    canvas: null,
  });
  const sceneStartRef = useRef<number>(performance.now());
  const stageStartRef = useRef<number>(performance.now());
  const speakingRef = useRef<string | null>(null);

  // Preload every PNG + spritesheet declared in story.assets
  useEffect(() => {
    let cancelled = false;
    window.__JP_STAGE_READY__ = false;
    const images: Record<string, HTMLImageElement> = {};
    const sprites: Record<string, SpriteSheet> = {};
    const rigs: Record<string, Rig> = {};
    const jobs: Promise<void>[] = [];
    const addImage = (key: string, url: string) =>
      jobs.push(
        new Promise<void>((resolve) => {
          const im = new Image();
          im.onload = () => {
            images[key] = im;
            resolve();
          };
          im.onerror = () => {
            console.warn(`[stage] image failed to load: ${url}`);
            resolve();
          };
          im.src = resolveAssetUrl(url);
        })
      );
    const a = story.assets;
    if (a) {
      for (const [k, v] of Object.entries(a.backgrounds ?? {})) addImage(`bg:${k}`, v);
      for (const [k, v] of Object.entries(a.portraits ?? {})) addImage(`p:${k}`, v);
      for (const [k, v] of Object.entries(a.items ?? {})) addImage(`i:${k}`, v);
      for (const [k, v] of Object.entries(a.sprites ?? {})) {
        jobs.push(
          loadSpriteSheet(v, resolveAssetUrl)
            .then((s) => {
              sprites[k] = s;
            })
            .catch((err) => console.warn(`[stage] sprite "${k}" failed: ${String(err)}`))
        );
      }
      for (const [k, v] of Object.entries(a.rigs ?? {})) {
        jobs.push(
          loadRig(v, resolveAssetUrl)
            .then((r) => {
              rigs[k] = r;
            })
            .catch((err) => console.warn(`[stage] rig "${k}" failed: ${String(err)}`))
        );
      }
    }
    void Promise.all(jobs).then(() => {
      if (cancelled) return;
      imagesRef.current = images;
      spritesRef.current = sprites;
      rigsRef.current = rigs;
      stageStartRef.current = performance.now();
      setAssetsReady(true);
      window.__JP_STAGE_READY__ = true;
    });
    return () => {
      cancelled = true;
    };
  }, [story]);

  useEffect(() => {
    mutedRef.current = muted;
    if (audioElRef.current) audioElRef.current.muted = muted;
    if (replayAudioRef.current) replayAudioRef.current.muted = muted;
    retroAudio.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const rate = recordMode ? 1 : Math.max(0.5, Math.min(2, playbackRate));
    playbackRateRef.current = rate;
    voiceClockRef.current.setRate(performance.now(), rate);
    if (audioElRef.current) audioElRef.current.playbackRate = rate;
    if (replayAudioRef.current) replayAudioRef.current.playbackRate = rate;
  }, [playbackRate, recordMode]);

  useEffect(() => {
    const nextPaused = recordMode ? false : paused;
    const prevPaused = pausedRef.current;
    pausedRef.current = nextPaused;
    if (prevPaused === nextPaused) return;
    if (nextPaused) voiceClockRef.current.pause(performance.now());
    else voiceClockRef.current.resume(performance.now());
    if (nextPaused) {
      if (audioElRef.current && !audioElRef.current.paused) audioElRef.current.pause();
      if (voiceTimerRef.current !== null && voiceTimerMetaRef.current) {
        window.clearTimeout(voiceTimerRef.current);
        voiceTimerRef.current = null;
        voiceTimerMetaRef.current.remainingMs = Math.max(40, voiceTimerMetaRef.current.deadline - performance.now());
      }
      retroAudio.setDucked(false);
    } else {
      if (audioElRef.current) {
        audioElRef.current.playbackRate = playbackRateRef.current;
        const fb = audioFallbackRef.current;
        audioElRef.current.play().catch(() => fb?.());
        retroAudio.setDucked(true);
      }
      if (voiceTimerMetaRef.current && voiceTimerRef.current === null) {
        const meta = voiceTimerMetaRef.current;
        const ms = meta.remainingMs;
        meta.deadline = performance.now() + ms;
        voiceTimerRef.current = window.setTimeout(() => {
          voiceTimerRef.current = null;
          voiceTimerMetaRef.current = null;
          meta.onDone();
        }, ms);
      }
    }
  }, [paused, recordMode]);

  const stopVoice = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
    audioFallbackRef.current = null;
    if (replayAudioRef.current) {
      replayAudioRef.current.pause();
      replayAudioRef.current.currentTime = 0;
      replayAudioRef.current = null;
    }
    if (voiceTimerRef.current !== null) {
      window.clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    voiceTimerMetaRef.current = null;
    speakingRef.current = null;
    retroAudio.setDucked(false);
  }, []);

  /** Play any dialogue line ad-hoc (Transcript click or Replay shortcut `R`) without disturbing timeline state. */
  const replayAudioLine = useCallback(
    (line: DialogueLine | null | undefined) => {
      if (!line?.audioUrl || recordMode) return;
      if (replayAudioRef.current) {
        replayAudioRef.current.pause();
        replayAudioRef.current.currentTime = 0;
      }
      const audio = new Audio(resolveAssetUrl(line.audioUrl));
      audio.muted = mutedRef.current;
      audio.playbackRate = playbackRateRef.current;
      replayAudioRef.current = audio;
      audio.addEventListener(
        "ended",
        () => {
          if (replayAudioRef.current === audio) replayAudioRef.current = null;
        },
        { once: true }
      );
      audio.play().catch(() => {});
    },
    [recordMode]
  );

  /** Pause-aware sleep: deterministic single timeout in recordMode, pauseable ticker in interactive mode. */
  const pauseableSleep = useCallback(
    (ms: number, isCancelled?: () => boolean): Promise<void> => {
      if (recordMode || ms <= 0) {
        return new Promise((resolve) => {
          window.setTimeout(resolve, Math.max(0, ms));
        });
      }
      return new Promise((resolve) => {
        let remaining = ms / playbackRateRef.current;
        let lastTick = performance.now();
        const step = () => {
          if (isCancelled?.()) {
            resolve();
            return;
          }
          const now = performance.now();
          const delta = now - lastTick;
          lastTick = now;
          if (!pausedRef.current) remaining -= delta;
          if (remaining <= 0) {
            resolve();
            return;
          }
          window.setTimeout(step, Math.min(40, Math.max(12, remaining)));
        };
        window.setTimeout(step, Math.min(40, Math.max(12, remaining)));
      });
    },
    [recordMode]
  );

  /**
   * Show the subtitle and speak `line`; resolves when the line is finished.
   * - record mode: no browser audio, waits exactly `durationSec` (exporter muxes the clip);
   * - autoplay blocked / decode error: waits the real `durationSec` instead of skipping ahead.
   */
  const playVoiceLine = useCallback(
    (line: DialogueLine): Promise<void> =>
      new Promise((resolve) => {
        stopVoice();
        setActiveLine(line);
        speakingRef.current = line.voice;
        voiceClockRef.current.start(performance.now(), playbackRateRef.current, !recordMode && pausedRef.current);
        logStoryEvent(
          { type: "voice", audioUrl: line.audioUrl, durationSec: line.durationSec, lineId: line.id, caption: captionOf(line) },
          stageStartRef.current
        );
        const finish = () => {
          voiceTimerMetaRef.current = null;
          speakingRef.current = null;
          retroAudio.setDucked(false);
          resolve();
        };
        const scheduleHold = (ms: number) => {
          const scaledMs = Math.max(50, Math.round(ms));
          if (!recordMode && pausedRef.current) {
            voiceTimerMetaRef.current = { deadline: performance.now() + scaledMs, remainingMs: scaledMs, onDone: finish };
            return;
          }
          voiceTimerMetaRef.current = { deadline: performance.now() + scaledMs, remainingMs: scaledMs, onDone: finish };
          voiceTimerRef.current = window.setTimeout(() => {
            voiceTimerRef.current = null;
            voiceTimerMetaRef.current = null;
            finish();
          }, scaledMs);
        };

        if (!line.audioUrl) {
          scheduleHold(Math.max(1800, voiceHoldMs(line.durationSec)) / playbackRateRef.current);
          return;
        }
        if (recordMode) {
          retroAudio.setDucked(true);
          scheduleHold(Math.round((line.durationSec ?? 2.5) * 1000));
          return;
        }
        const audio = new Audio(resolveAssetUrl(line.audioUrl));
        audio.muted = mutedRef.current;
        audio.playbackRate = playbackRateRef.current;
        audioElRef.current = audio;
        let settled = false;
        let fellBack = false;
        const done = () => {
          if (settled) return;
          settled = true;
          audioFallbackRef.current = null;
          if (audioElRef.current === audio) audioElRef.current = null;
          finish();
        };
        const fallback = () => {
          if (fellBack || settled) return;
          fellBack = true;
          audioFallbackRef.current = null;
          // the line goes on by the timer: a resume after a pause must not start this clip as well (it played over the
          // next line when play() had only been refused, e.g. autoplay blocked)
          if (audioElRef.current === audio) audioElRef.current = null;
          audio.pause();
          scheduleHold(voiceHoldMs(line.durationSec) / playbackRateRef.current);
          // Override onDone so fallback settles properly
          if (voiceTimerMetaRef.current) voiceTimerMetaRef.current.onDone = done;
        };
        audioFallbackRef.current = fallback;
        audio.addEventListener("ended", done, { once: true });
        audio.addEventListener("error", fallback, { once: true });
        if (pausedRef.current) {
          // Will play when paused turns false
          return;
        }
        retroAudio.setDucked(true);
        audio.play().catch(fallback);
      }),
    [recordMode, stopVoice]
  );

  /**
   * "fade": Bayer-dither to a solid colour, swap, dither back (legacy stages).
   * "dissolve" or a transition of the direction kit ({ type: "wipe", … }): swap at once and compose the OLD frame
   * with the new scene's frames (engine/direction/transitions.ts); "cut" swaps with nothing between.
   */
  const goToScene = useCallback(
    (targetIdx: number, style: "fade" | "dissolve" | TransitionSpec = "fade") => {
      if (transitionRef.current.active || sceneFxRef.current.spec) return;
      stopVoice();
      playStageSound("transition", stageStartRef.current, recordMode);
      if (style === "fade") {
        transitionRef.current = { active: true, phase: "out", amount: 0, nextIdx: targetIdx };
        return;
      }
      const spec = style === "dissolve" ? parseTransition("dissolve")! : style;
      const buffer = bufferRef.current;
      if (spec.type !== "cut" && spec.dur > 0 && buffer) {
        const fx = sceneFxRef.current;
        const shown = bakeView(buffer, cameraRef.current, (fx.canvas ??= makeFrameCanvas()));
        const sctx = shown.getContext("2d", { willReadFrequently: true });
        if (sctx) Object.assign(fx, { spec, snapshot: sctx.getImageData(0, 0, VIRTUAL_W, VIRTUAL_H), p: 0 });
      }
      setSceneIdx(targetIdx);
    },
    [recordMode, stopVoice]
  );

  useEffect(() => {
    if (!assetsReady) return;
    logStoryEvent({ type: "scene", sceneIdx }, stageStartRef.current);
  }, [assetsReady, sceneIdx]);

  const markDone = useCallback(() => {
    logStoryEvent({ type: "done" }, stageStartRef.current);
    window.__JP_STORY_DONE__ = true;
  }, []);

  /**
   * Start the 60 fps loop. `draw` paints the 320x200 virtual frame; the runtime then advances
   * and paints the Bayer transition and presents the frame at an integer scale.
   * Returns the cleanup function (use it as the effect's return value).
   */
  const startLoop = useCallback((draw: StageDrawFn, transitionColor = "#101322", transitionSpeed = 2.8) => {
    let rafId = 0;
    let stopped = false;
    let loggedErr = false;
    let last = performance.now();
    const frame = (now: number) => {
      if (stopped) return;
      const rawDt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (pausedRef.current) {
        sceneStartRef.current += rawDt * 1000;
      }
      const dt = pausedRef.current ? 0 : rawDt;
      const canvas = canvasRef.current;
      if (canvas) {
        let buffer = bufferRef.current;
        if (!buffer) {
          buffer = document.createElement("canvas");
          buffer.width = VIRTUAL_W;
          buffer.height = VIRTUAL_H;
          bufferRef.current = buffer;
        }
        // willReadFrequently: the dither dissolve reads the frame back every tick
        const ctx = buffer.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          const perf = window.__JP_PERF__;
          const drawStart = perf ? performance.now() : 0;
          try {
            draw(ctx, now, dt);
            if (perf) {
              perf.frames += 1;
              perf.drawMs += performance.now() - drawStart;
            }
          } catch (err) {
            // one bad frame must never freeze the stage: report it once and keep the loop alive
            if (!loggedErr) {
              loggedErr = true;
              console.error("stage draw failed:", err);
            }
          }
          const tr = transitionRef.current;
          const swapTo = stepTransition(tr, dt, transitionSpeed);
          if (swapTo !== null) setSceneIdx(swapTo);
          if (tr.active) drawBayerDitherOverlay(ctx, tr.amount, transitionColor);
          const fx = sceneFxRef.current;
          if (fx.spec && fx.snapshot && fx.canvas) {
            // the new frame as it will be shown (camera baked in), composed with the old one, shown uncropped
            const shown = bakeView(buffer, cameraRef.current, fx.canvas);
            const sctx = shown.getContext("2d", { willReadFrequently: true });
            if (sctx) {
              const img = sctx.getImageData(0, 0, VIRTUAL_W, VIRTUAL_H);
              composeTransition(img.data, fx.snapshot.data, VIRTUAL_W, VIRTUAL_H, fx.spec, fx.p);
              const fctx = fx.canvas.getContext("2d", { willReadFrequently: true });
              fctx?.putImageData(img, 0, 0);
            }
            fx.p = Math.min(1, fx.p + dt / fx.spec.dur);
            if (fx.p >= 1) Object.assign(fx, { spec: null, snapshot: null });
            present(canvas, fx.canvas, IDENTITY_VIEW);
          } else present(canvas, buffer, cameraRef.current);
        }
      }
      rafId = window.requestAnimationFrame(frame);
    };
    // the first frame now, not at the next animation frame: a recording's frame 0 (the clock is paused until the
    // exporter steps it) showed an empty stage under the title card — the thumbnail a video site picks
    frame(performance.now());
    return () => {
      stopped = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  /**
   * Clip seconds into the current voice line at `now` (the time base of its `mouth` marks): the playing clip's own
   * currentTime while it plays (0 while it loads), else the VoiceClock (no clip, autoplay blocked, decode error).
   */
  const voiceAge = useCallback((now: number): number => {
    const a = audioElRef.current;
    // audioFallbackRef is set while the clip is live (not ended, not fallen back to the timer)
    if (a && audioFallbackRef.current) return a.currentTime;
    return voiceClockRef.current.age(now);
  }, []);

  return {
    canvasRef,
    cameraRef,
    pausedRef,
    playbackRateRef,
    voiceAge,
    imagesRef,
    spritesRef,
    rigsRef,
    assetsReady,
    sceneIdx,
    setSceneIdx,
    activeLine,
    setActiveLine,
    transitionRef,
    sceneStartRef,
    stageStartRef,
    speakingRef,
    recordMode,
    playVoiceLine,
    replayAudioLine,
    pauseableSleep,
    stopVoice,
    goToScene,
    markDone,
    startLoop,
  };
}
