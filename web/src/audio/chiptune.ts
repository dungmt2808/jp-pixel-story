/**
 * BGM + retro SFX on the Web Audio API: procedural 8-bit chiptune themes and recorded loops
 * (`BGM_FILES`, small MP3s), with automatic ducking while VOICEVOX speaks and crossfades between themes.
 */

import { resolveAssetUrl } from "../utils/assetUrl";
import { BGM_BASS_SEC, BGM_BASS_VOL, BGM_FILES, BGM_LEAD_SEC, BGM_STEP_MS, BGM_THEMES, isFileTheme, resolveBgmTheme, sfxUrl } from "./themes";

/** Level of the recorded loops under the voices (and while a voice plays). */
const FILE_BGM_VOL = 0.47;
const FILE_BGM_DUCKED = 0.19;
const FILE_FADE_SEC = 0.8;

class RetroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmTimer: number | null = null;
  private step = 0;
  private muted = false;
  private ducked = false;
  private bgmTheme = "default";
  private fileGain: GainNode | null = null;
  private fileVoice: { theme: string; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private fileWanted: string | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.7;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.14;
      this.bgmGain.connect(this.masterGain);

      this.fileGain = this.ctx.createGain();
      this.fileGain.gain.value = this.ducked ? FILE_BGM_DUCKED : FILE_BGM_VOL;
      this.fileGain.connect(this.masterGain);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.7,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public setDucked(ducked: boolean): void {
    this.ducked = ducked;
    if (this.bgmGain && this.ctx) {
      const target = ducked ? 0.045 : 0.14;
      this.bgmGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
    if (this.fileGain && this.ctx) {
      this.fileGain.gain.setTargetAtTime(ducked ? FILE_BGM_DUCKED : FILE_BGM_VOL, this.ctx.currentTime, 0.12);
    }
  }

  public setBgmTheme(theme: "default" | "depato_sunny" | "depato_rain"): void {
    this.bgmTheme = theme;
    this.step = 0;
  }

  /** Start (or switch to) a BGM theme; mood aliases ("happy", "sad", "calm"...) and "none" work. */
  public startBgm(theme?: string): void {
    const resolved = resolveBgmTheme(theme ?? this.bgmTheme);
    if (resolved === "none") {
      this.stopBgm();
      return;
    }
    if (isFileTheme(resolved)) {
      this.stopChiptune();
      this.bgmTheme = resolved;
      this.startFileTheme(resolved);
      return;
    }
    this.fadeOutFile();
    if (resolved !== this.bgmTheme) this.step = 0;
    this.bgmTheme = resolved;
    const ctx = this.ensureContext();
    if (!ctx || this.bgmTimer !== null) return;

    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || !this.bgmGain || this.muted) return;
      const now = this.ctx.currentTime;
      const th = BGM_THEMES[this.bgmTheme] ?? BGM_THEMES.default;
      const mFreq = th.melody[this.step % th.melody.length];
      const bFreq = th.bass[this.step % th.bass.length];
      this.step += 1;
      if (mFreq) this.playTone(mFreq, BGM_LEAD_SEC, th.wave, th.leadVol, this.bgmGain, now);
      if (bFreq) this.playTone(bFreq, BGM_BASS_SEC, "triangle", BGM_BASS_VOL, this.bgmGain, now);
    }, BGM_STEP_MS);
  }

  /** Sound effect from the shared set (same WAV the MP4 exporter mixes in). */
  public playSfx(name: string): void {
    const url = sfxUrl(name);
    if (!url || this.muted || typeof Audio === "undefined") return;
    const a = new Audio(resolveAssetUrl(url));
    a.volume = 0.7;
    void a.play().catch(() => {});
  }

  public stopBgm(): void {
    this.stopChiptune();
    this.fadeOutFile();
    this.bgmTheme = "default";
  }

  private stopChiptune(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private loadBuffer(theme: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(theme);
    if (!p) {
      const ctx = this.ctx!;
      p = fetch(resolveAssetUrl(BGM_FILES[theme].file))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      this.buffers.set(theme, p);
    }
    return p;
  }

  /** Recorded loop: decode once, loop the middle period of the two in the file, crossfade from what played. */
  private startFileTheme(theme: string): void {
    this.fileWanted = theme;
    if (this.fileVoice && this.fileVoice.theme === theme) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.fileGain) return;
    void this.loadBuffer(theme).then((buf) => {
      if (!buf || this.fileWanted !== theme || !this.ctx || !this.fileGain) return;
      if (this.fileVoice && this.fileVoice.theme === theme) return;
      this.fadeOutFile(theme);
      const spec = BGM_FILES[theme];
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = spec.loopSec / 2;
      src.loopEnd = Math.min(buf.duration, spec.loopSec * 1.5);
      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(spec.gain, now + FILE_FADE_SEC);
      src.connect(gain);
      gain.connect(this.fileGain);
      src.start(now);
      this.fileVoice = { theme, src, gain };
    });
  }

  private fadeOutFile(keepWanted?: string): void {
    if (keepWanted === undefined) this.fileWanted = null;
    const v = this.fileVoice;
    if (!v || !this.ctx) return;
    this.fileVoice = null;
    const now = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(v.gain.gain.value, now);
    v.gain.gain.linearRampToValueAtTime(0.0001, now + FILE_FADE_SEC);
    v.src.stop(now + FILE_FADE_SEC + 0.05);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    dest: AudioNode,
    startTime?: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = startTime ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  public playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    this.playTone(680, 0.06, "square", 0.18, this.masterGain);
    this.playTone(920, 0.07, "square", 0.12, this.masterGain, ctx.currentTime + 0.04);
  }

  public playTransition(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    [330, 440, 587].forEach((f, i) => {
      this.playTone(f, 0.08, "triangle", 0.16, this.masterGain!, now + i * 0.045);
    });
  }

  public playFootstep(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    this.playTone(145, 0.045, "triangle", 0.16, this.masterGain);
  }

  public playBeepScan(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    // Authentic Japanese konbini barcode scanner "ピッ！"
    this.playTone(2150, 0.09, "square", 0.22, this.masterGain, now);
    this.playTone(2450, 0.06, "square", 0.12, this.masterGain, now + 0.09);
  }

  public playMicrowaveDing(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    // Crisp microwave "チン！" bell
    this.playTone(1568, 0.55, "sine", 0.28, this.masterGain, now);
    this.playTone(3136, 0.35, "sine", 0.12, this.masterGain, now);
  }

  public playFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.22, "square", 0.18, this.masterGain!, now + idx * 0.09);
    });
  }

  /** Traditional wooden weaving loom rhythm: "トン…カラリ…" */
  public playLoomClack(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    // Deep wooden frame thud ("トン")
    this.playTone(155, 0.075, "triangle", 0.26, this.masterGain, now);
    this.playTone(230, 0.045, "sine", 0.16, this.masterGain, now + 0.01);
    // Crisp shuttle slide & clack ("カラリ")
    this.playTone(410, 0.05, "triangle", 0.14, this.masterGain, now + 0.22);
    this.playTone(320, 0.06, "triangle", 0.18, this.masterGain, now + 0.34);
    this.playTone(170, 0.07, "triangle", 0.22, this.masterGain, now + 0.44);
  }

  /** Gentle sliding paper fusuma door on wooden track */
  public playSlideDoor(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.42);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.28;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.4);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.41);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.42);
  }

  /** Delicate Japanese pentatonic koto shimmer for magical story beats */
  public playKotoChime(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    // Japanese Hirajoshi / Yo pentatonic shimmer (D5, E5, G5, A5, D6)
    const notes = [587.33, 659.25, 783.99, 880.0, 1174.66];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.36, "triangle", 0.16, this.masterGain!, now + idx * 0.085);
      this.playTone(f * 2, 0.18, "sine", 0.06, this.masterGain!, now + idx * 0.085);
    });
  }
}

export const retroAudio = new RetroAudioEngine();
