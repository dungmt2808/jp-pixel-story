#!/usr/bin/env python3
"""An original jersey-club beat for the dances (dances.mjs), numpy only — no samples, no licences.

140 BPM, F minor, 8 bars (32 beats: two times a 16-beat dance), so a dance started with it stays on the beat for
as long as it loops. The jersey "bed squeak" kick pattern (5 kicks a bar: 1, 2, 3, the "a" of 3, the "and" of 4),
claps on 2 and 4, hats on the 8ths, an 808 bass on the kicks, off-beat chord stabs and a plucked riff.

Writes web/public/audio/bgm/club.mp3 (TWO periods, as every looped theme: the player and the MP4 exporter loop
[period / 2, 1.5 × period), away from the MP3 padding; web/src/audio/themes.ts BGM_FILES.club). The first sample of
each period is the downbeat of bar 1, so a scene whose BGM starts with its dance is on the beat.

    cd mcp-server && uv run python ../labs/mascot-motion/gen_bgm_club.py [--bpm 140]
"""

from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gen_sfx import SR, f, t_  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "web" / "public" / "audio" / "bgm" / "club.mp3"
rng = np.random.default_rng(140)

CHORDS = [["F3", "G#3", "C4"], ["C#3", "F3", "G#3"], ["G#2", "C3", "D#3"], ["D#3", "G3", "A#3"]] * 2
ROOTS = ["F1", "C#2", "G#1", "D#2"] * 2
# the riff: (beat in the 2-bar phrase, note, length in beats); played on bars 3-4 and 7-8
RIFF = [(0, "C5", 0.5), (0.75, "G#4", 0.5), (1.5, "C5", 0.5), (2, "D#5", 0.75), (3, "C5", 0.5), (3.5, "G#4", 0.5),
        (4, "A#4", 0.5), (4.75, "G#4", 0.5), (5.5, "G4", 0.5), (6, "F4", 1.25), (7.5, "G#4", 0.5)]
KICKS = [0, 1, 2, 2.75, 3.5]           # the jersey bar
KICKS_FILL = [0, 1, 2, 2.5, 3, 3.25, 3.5, 3.75]  # the last bar of each 4: a roll into the next


def kick(d: float = 0.32) -> np.ndarray:
    t = t_(d)
    freq = 46 + 110 * np.exp(-t / 0.035)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t / 0.16)
    click = rng.normal(0, 1, len(t)) * np.exp(-t / 0.003) * 0.25
    return np.tanh(1.6 * (body + click))


def clap() -> np.ndarray:
    out = np.zeros(int(0.22 * SR))
    for k, delay in enumerate((0, 0.011, 0.022)):
        n = rng.normal(0, 1, int(0.2 * SR))
        n = n - np.convolve(n, np.ones(6) / 6, mode="same")  # bright: high-passed noise
        e = np.exp(-t_(0.2) / (0.012 if k < 2 else 0.07))
        i = int(delay * SR)
        out[i:i + len(n)] += (n * e)[: len(out) - i]
    return out * 0.55


def hat(open_: bool = False) -> np.ndarray:
    d = 0.22 if open_ else 0.045
    n = rng.normal(0, 1, int(d * SR))
    n = n - np.convolve(n, np.ones(3) / 3, mode="same")
    return n * np.exp(-t_(d) / (0.06 if open_ else 0.012)) * 0.22


def bass(freq: float, d: float) -> np.ndarray:
    t = t_(d)
    tone = np.sin(2 * np.pi * freq * t) + 0.18 * np.sin(2 * np.pi * freq * 2 * t)
    return np.tanh(1.4 * tone) * np.minimum(1, t / 0.004) * np.exp(-t / 0.28) * np.minimum(1, (d - t) / 0.01)


def pluck(freq: float, d: float) -> np.ndarray:
    """a bright synth pluck: harmonics that fade faster the higher they are"""
    t = t_(d)
    tone = sum(np.sin(2 * np.pi * freq * k * t) * np.exp(-t * (4 + 7 * k)) / k for k in range(1, 9))
    return tone * np.minimum(1, t / 0.002) * np.minimum(1, (d - t) / 0.02)


def stab(notes: list[str], d: float) -> np.ndarray:
    t = t_(d)
    tone = sum(np.sign(np.sin(2 * np.pi * f(n) * t)) * 0.5 + np.sin(2 * np.pi * f(n) * 2 * t) * 0.3 for n in notes)
    return tone * np.minimum(1, t / 0.003) * np.exp(-t / 0.05)


def beat_loop(bpm: float) -> np.ndarray:
    beat = 60 / bpm
    bars = 8
    n = int(round(bars * 4 * beat * SR))
    out = np.zeros(n + SR * 2)

    def put(x: np.ndarray, at_beat: float, gain: float) -> None:
        i = int(round(at_beat * beat * SR))
        out[i:i + len(x)] += gain * x[: len(out) - i]

    k, c, h, ho = kick(), clap(), hat(), hat(True)
    for bar in range(bars):
        b0 = bar * 4
        pattern = KICKS_FILL if bar % 4 == 3 else KICKS
        for kb in pattern:
            put(k, b0 + kb, 0.95 if kb == 0 else 0.8)
            # the 808 follows the kicks, on the chord's root
            put(bass(f(ROOTS[bar]), 0.9 * beat if kb < 3.5 else 0.45 * beat), b0 + kb, 0.55)
        for cb in (1, 3):
            put(c, b0 + cb, 0.7)
        for e in range(8):
            put(h, b0 + e / 2, 0.55 if e % 2 else 0.3)
        put(ho, b0 + 3.5, 0.35)
        for sb in (0.5, 1.5, 2.5):
            put(stab(CHORDS[bar], 0.18), b0 + sb, 0.09)
        if bar % 4 >= 2:  # the riff answers on bars 3-4 and 7-8
            for rb, note, ln in RIFF:
                if (bar % 2) * 4 <= rb < (bar % 2) * 4 + 4:
                    put(pluck(f(note), ln * beat + 0.15), b0 - (bar % 2) * 4 + rb, 0.22)
    # what rings past the last bar wraps into the start, so the loop has no click
    out[: len(out) - n] += out[n:]
    return out[:n]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bpm", type=float, default=140)
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args()
    x = beat_loop(a.bpm)
    # the level of the other loops (ukulele: about -21.5 dB mean, -5 dB peak)
    x = x / (np.max(np.abs(x)) or 1) * 0.56
    two = np.concatenate([x, x])
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "club.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes((np.clip(two, -1, 1) * 32767).astype("<i2").tobytes())
        a.out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(wav), "-codec:a", "libmp3lame",
                        "-b:a", "64k", str(a.out)], check=True)
    print(f"{a.out}: {len(x) / SR:.4f} s a period ({a.bpm:g} BPM, 32 beats), two periods")


if __name__ == "__main__":
    main()
