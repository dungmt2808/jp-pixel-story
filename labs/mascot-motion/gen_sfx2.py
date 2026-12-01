#!/usr/bin/env python3
"""Extra sounds for タヌ劇場 (numpy only): ぽん, crane call, knock, sliding door, loom, applause,
a koto folk-tale loop (miyako-bushi scale) and a quiet winter music box.

    cd mcp-server && uv run python ../labs/mascot-motion/gen_sfx2.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gen_sfx import OUT, SR, env, f, lowpass, pluck, rng, save, sweep, t_  # noqa: E402


def sfx() -> None:
    pop = sweep(420, 1600, 0.09) * env(int(0.09 * SR), 0.001, 0.035)
    puff = lowpass(rng.normal(0, 1, int(0.35 * SR)), 6) * env(int(0.35 * SR), 0.01, 0.12)
    x = np.zeros(int(0.4 * SR)); x[: len(pop)] += pop; x[: len(puff)] += 0.6 * puff
    save("sfx_pon.wav", x, 0.6)
    call = np.zeros(int(0.9 * SR))
    for k, t0 in enumerate([0.0, 0.42]):
        s = sweep(820, 1250, 0.32) + 0.35 * sweep(1640, 2500, 0.32) + 0.15 * sweep(2460, 3750, 0.32)
        s *= np.sin(np.linspace(0, np.pi, len(s))) ** 0.6
        i = int(t0 * SR); call[i:i + len(s)] += s * (1 - 0.25 * k)
    save("sfx_crane.wav", call, 0.45)
    knock = np.zeros(int(0.45 * SR))
    for t0 in (0.0, 0.2):
        th = np.sin(2 * np.pi * 210 * t_(0.08)) * env(int(0.08 * SR), 0.001, 0.02) + 0.5 * rng.normal(0, 1, int(0.08 * SR)) * env(int(0.08 * SR), 0.0005, 0.006)
        i = int(t0 * SR); knock[i:i + len(th)] += th
    save("sfx_knock.wav", knock, 0.6)
    n = rng.normal(0, 1, int(0.55 * SR))
    door = lowpass(n, 14) * np.sin(np.linspace(0, np.pi, len(n))) ** 0.5 * (1 + 0.3 * np.sin(2 * np.pi * 23 * t_(0.55)))
    save("sfx_door.wav", door, 0.35)
    clack = rng.normal(0, 1, int(0.03 * SR)) * env(int(0.03 * SR), 0.0005, 0.005)
    thump = np.sin(2 * np.pi * 140 * t_(0.12)) * env(int(0.12 * SR), 0.002, 0.04)
    loom = np.zeros(int(0.35 * SR)); loom[: len(clack)] += clack; i = int(0.16 * SR); loom[i:i + len(thump)] += thump
    save("sfx_loom.wav", loom, 0.45)
    ap = np.zeros(int(2.6 * SR))
    for _ in range(260):
        t0 = min(2.5, rng.uniform(0, 2.3) ** 1.15)
        c = (rng.normal(0, 1, int(0.02 * SR)) - lowpass(rng.normal(0, 1, int(0.02 * SR)), 3)) * env(int(0.02 * SR), 0.0005, 0.004)
        i = int(t0 * SR); n_ = min(len(c), len(ap) - i); ap[i:i + n_] += c[:n_] * rng.uniform(0.3, 1)
    ap *= np.linspace(1, 0.2, len(ap))
    save("sfx_applause.wav", ap, 0.5)
    n = rng.normal(0, 1, int(0.5 * SR))
    sp = lowpass(n, 4) * env(len(n), 0.002, 0.12)
    for k in range(5):
        b = sweep(700 + k * 180, 1300 + k * 200, 0.05) * env(int(0.05 * SR), 0.001, 0.02)
        i = int((0.06 + k * 0.05) * SR); sp[i:i + len(b)] += 0.4 * b
    save("sfx_splash.wav", sp, 0.5)
    save("sfx_plop.wav", sweep(300, 900, 0.07) * env(int(0.07 * SR), 0.001, 0.03), 0.45)
    n = rng.normal(0, 1, int(1.1 * SR))
    save("sfx_curtain.wav", lowpass(n, 20) * np.sin(np.linspace(0, np.pi, len(n))), 0.35)


def koto() -> None:
    """Folk-tale loop: miyako-bushi scale on a plucked koto, 72 BPM."""
    beat = 60 / 72
    scale = ["E4", "F4", "A4", "B4", "C5", "E5", "F5", "A5"]
    melody = [7, 5, 4, 3, 4, 2, None, 4, 3, 2, 1, 0, None, 2, 3, 4, 5, 4, 3, 2, 4, 3, 1, 0]
    total = len(melody) * beat
    out = np.zeros(int(total * SR) + SR)
    for k, idx in enumerate(melody):
        i = int(k * beat * SR)
        if idx is not None:
            s = pluck(f(scale[idx]), beat * 2.2) * 0.55
            out[i:i + len(s)] += s[: len(out) - i]
        if k % 4 == 0:
            for j, nm in enumerate(["E3", "B3"]):
                s = pluck(f(nm), beat * 3.5) * 0.3
                ii = i + int(j * 0.03 * SR); out[ii:ii + len(s)] += s[: len(out) - ii]
    save("bgm_koto.wav", out[: int(total * SR)], 0.55)


def winter() -> None:
    beat = 60 / 60
    arp = ["A4", "C5", "E5", "C5", "F4", "A4", "C5", "A4", "E4", "G#4", "B4", "E5", "A4", "C5", "E5", "A5"]
    total = len(arp) * beat
    out = np.zeros(int(total * SR) + SR)
    for k, nm in enumerate(arp):
        t = t_(beat * 2.5)
        tone = np.sin(2 * np.pi * f(nm) * t) + 0.3 * np.sin(2 * np.pi * f(nm) * 4.01 * t) * np.exp(-t / 0.1)
        s = tone * env(len(t), 0.003, 0.8)
        i = int(k * beat * SR); out[i:i + len(s)] += 0.3 * s[: len(out) - i]
    wind = lowpass(rng.normal(0, 1, len(out)), 60) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.11 * np.arange(len(out)) / SR))
    out += 0.12 * wind / (np.max(np.abs(wind)) or 1)
    save("bgm_winter.wav", out[: int(total * SR)], 0.5)


if __name__ == "__main__":
    sfx(); koto(); winter()
    print("ok")
