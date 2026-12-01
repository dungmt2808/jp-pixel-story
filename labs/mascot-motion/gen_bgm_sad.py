#!/usr/bin/env python3
"""Music for またね (the farewell episode), numpy only: a slow A-minor music box with soft pads
(bgm_sad.wav) and the same tune under rain on the eaves (bgm_rain.wav).

    cd mcp-server && uv run python ../labs/mascot-motion/gen_bgm_sad.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gen_sfx import SR, env, f, lowpass, rng, save, t_  # noqa: E402

BEAT = 60 / 64
# melody (one note per beat, None = rest) and the chord of each bar (4 beats)
MELODY = ["A4", "C5", "E5", "D5", "C5", "B4", "A4", None,
          "F4", "A4", "C5", "B4", "A4", "G#4", "E4", None,
          "A4", "C5", "E5", "F5", "E5", "D5", "C5", None,
          "D5", "C5", "B4", "G#4", "A4", None, None, None]
CHORDS = [["A2", "E3", "A3"], ["F2", "C3", "A3"], ["D3", "F3", "A3"], ["E2", "B2", "G#3"],
          ["A2", "E3", "C4"], ["C3", "G3", "E4"], ["D3", "A3", "F4"], ["E2", "B2", "G#3"]]


def music_box(freq: float, d: float) -> np.ndarray:
    t = t_(d)
    tone = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(2 * np.pi * freq * 3.98 * t) * np.exp(-t / 0.09) + 0.12 * np.sin(2 * np.pi * freq * 2 * t)
    return tone * env(len(t), 0.002, 0.9)


def pad(freq: float, d: float) -> np.ndarray:
    t = t_(d)
    tone = sum(np.sin(2 * np.pi * freq * k * t + k) / k ** 1.6 for k in (1, 2, 3))
    a = np.minimum(1, t / 0.6) * np.minimum(1, (d - t) / 0.8)
    return tone * a * (1 + 0.06 * np.sin(2 * np.pi * 4.5 * t))


def tune() -> np.ndarray:
    total = len(MELODY) * BEAT
    out = np.zeros(int(total * SR) + SR * 2)
    for k, nm in enumerate(MELODY):
        if nm is None:
            continue
        s = 0.3 * music_box(f(nm), BEAT * 2.6)
        i = int(k * BEAT * SR)
        out[i:i + len(s)] += s[: len(out) - i]
    for b, chord in enumerate(CHORDS):
        i = int(b * 4 * BEAT * SR)
        for nm in chord:
            s = 0.08 * pad(f(nm), BEAT * 4.6)
            out[i:i + len(s)] += s[: len(out) - i]
    # the tail of the last bar wraps into the start so the loop has no click
    n = int(total * SR)
    out[: len(out) - n] += out[n:]
    return out[:n]


def rain(n: int) -> np.ndarray:
    hiss = lowpass(rng.normal(0, 1, n), 3) - lowpass(rng.normal(0, 1, n), 40)
    hiss *= 0.8 + 0.2 * np.sin(2 * np.pi * 0.07 * np.arange(n) / SR)
    drips = np.zeros(n)
    for i in rng.integers(0, n - SR, int(n / SR * 7)):  # drops off the eaves
        d = t_(0.06)
        drips[i:i + len(d)] += np.sin(2 * np.pi * (900 + rng.uniform(-200, 300)) * d) * np.exp(-d / 0.012) * rng.uniform(0.3, 1)
    return 0.22 * hiss / (np.max(np.abs(hiss)) or 1) + 0.12 * drips


def main() -> None:
    x = tune()
    save("bgm_sad.wav", x, 0.5)
    save("bgm_rain.wav", 0.55 * x / (np.max(np.abs(x)) or 1) + rain(len(x)), 0.5)
    print("ok", round(len(x) / SR, 1), "s")


if __name__ == "__main__":
    main()
