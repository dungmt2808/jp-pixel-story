#!/usr/bin/env python3
"""Synthesize the demo's sound effects and two music loops (no samples, no licences): numpy only.

    cd mcp-server && uv run python ../labs/mascot-motion/gen_sfx.py

audio/sfx_<name>.wav (44.1 kHz mono) and audio/bgm_day.wav (a plucked-ukulele loop, C major pentatonic,
100 BPM) + audio/bgm_night.wav (a slow music box with crickets) + audio/bgm_musicbox.wav (the same music box
without the crickets: the "tender" mood of the lessons).
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent / "audio"
rng = np.random.default_rng(7)


def t_(d: float) -> np.ndarray:
    return np.arange(int(d * SR)) / SR


def env(n: int, a: float = 0.005, d: float = 0.2) -> np.ndarray:
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)


def save(name: str, x: np.ndarray, peak: float = 0.8) -> None:
    x = x / (np.max(np.abs(x)) or 1) * peak
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def sweep(f0: float, f1: float, d: float, shape: str = "sine") -> np.ndarray:
    t = t_(d)
    f = f0 * (f1 / f0) ** (t / d)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) if shape == "sine" else np.sign(np.sin(ph)) * 0.5


def lowpass(x: np.ndarray, k: int) -> np.ndarray:
    return np.convolve(x, np.ones(k) / k, mode="same")


def pluck(freq: float, d: float, bright: float = 0.5) -> np.ndarray:
    """Karplus-Strong string."""
    n = int(d * SR)
    p = max(2, int(SR / freq))
    buf = rng.uniform(-1, 1, p) * 0.8
    buf = lowpass(buf, 2) if bright < 0.6 else buf
    out = np.zeros(n)
    for i in range(n):
        j = i % p
        out[i] = buf[j]
        buf[j] = 0.996 * 0.5 * (buf[j] + buf[(j + 1) % p])
    return out * env(n, 0.002, d * 0.6)


def sfx() -> None:
    save("sfx_pop.wav", sweep(500, 1300, 0.07) * env(int(0.07 * SR), 0.001, 0.03))
    b = sweep(260, 720, 0.28) * (1 + 0.3 * np.sin(2 * np.pi * 28 * t_(0.28)))
    save("sfx_boing.wav", b * env(len(b), 0.003, 0.14), 0.6)
    n = rng.normal(0, 1, int(0.32 * SR))
    w = lowpass(n, 9) * np.sin(np.linspace(0, np.pi, len(n))) ** 2
    save("sfx_whoosh.wav", w, 0.45)
    r = np.zeros(int(0.45 * SR))
    for k in range(7):
        s0 = int((0.02 + k * 0.055) * SR)
        burst = (rng.normal(0, 1, int(0.06 * SR)) - lowpass(rng.normal(0, 1, int(0.06 * SR)), 5)) * env(int(0.06 * SR), 0.002, 0.02)
        r[s0:s0 + len(burst)] += burst[: len(r) - s0]
    save("sfx_rustle.wav", r, 0.5)
    c = np.zeros(int(0.7 * SR))
    for k, f in enumerate([1318.5, 1567.98, 2093.0]):
        s0 = int(k * 0.07 * SR)
        tone = (np.sin(2 * np.pi * f * t_(0.55)) + 0.35 * np.sin(2 * np.pi * f * 2.01 * t_(0.55))) * env(int(0.55 * SR), 0.002, 0.18)
        c[s0:s0 + len(tone)] += tone[: len(c) - s0]
    save("sfx_chime.wav", c, 0.5)
    th = np.sin(2 * np.pi * 150 * t_(0.12)) * env(int(0.12 * SR), 0.002, 0.04)
    cl = rng.normal(0, 1, int(0.12 * SR)) * env(int(0.12 * SR), 0.001, 0.008)
    save("sfx_chomp.wav", th + 0.6 * cl, 0.6)
    dd = (np.sin(2 * np.pi * 1046.5 * t_(0.6)) + 0.4 * np.sin(2 * np.pi * 2093 * t_(0.6))) * env(int(0.6 * SR), 0.002, 0.2)
    save("sfx_ding.wav", dd, 0.45)
    tp = np.sin(2 * np.pi * 1800 * t_(0.04)) * env(int(0.04 * SR), 0.0005, 0.008) + rng.normal(0, 0.3, int(0.04 * SR)) * env(int(0.04 * SR), 0.0005, 0.004)
    save("sfx_tap.wav", tp, 0.5)
    bl = sweep(880, 990, 0.06, "square") * env(int(0.06 * SR), 0.001, 0.03)
    save("sfx_blip.wav", bl, 0.25)
    bell = np.concatenate([np.sin(2 * np.pi * 784 * t_(0.12)) * env(int(0.12 * SR), 0.002, 0.08), np.sin(2 * np.pi * 1046.5 * t_(0.4)) * env(int(0.4 * SR), 0.002, 0.15)])
    save("sfx_bell.wav", bell, 0.4)
    n = rng.normal(0, 1, int(0.35 * SR))
    sw = (n - lowpass(n, 3)) * np.sin(np.linspace(0, np.pi, len(n))) ** 3
    save("sfx_swish.wav", sw, 0.3)
    st = (sweep(300, 160, 0.09) * env(int(0.09 * SR), 0.001, 0.03))
    save("sfx_step.wav", st, 0.25)


NOTE = {n: 261.63 * 2 ** (i / 12) for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def f(name: str) -> float:
    base, octv = name[:-1], int(name[-1])
    return NOTE[base] * 2 ** (octv - 4)


def bgm_day() -> None:
    bpm, bars = 100, 8
    beat = 60 / bpm
    total = bars * 4 * beat
    out = np.zeros(int(total * SR) + SR)
    chords = [["C3", "E3", "G3"], ["A2", "C3", "E3"], ["F2", "A2", "C3"], ["G2", "B2", "D3"]] * 2
    melody = [  # (beat, note, len)
        (0, "E5", 1), (1, "G5", 1), (2, "A5", 1.5), (3.5, "G5", .5), (4, "E5", 1), (5, "D5", 1), (6, "C5", 2),
        (8, "D5", 1), (9, "E5", 1), (10, "G5", 1), (11, "E5", 1), (12, "D5", 2), (14, "C5", 1), (15, "D5", 1),
        (16, "E5", 1), (17, "G5", 1), (18, "A5", 1), (19, "C6", 1), (20, "A5", 1.5), (21.5, "G5", .5), (22, "E5", 2),
        (24, "D5", 1), (25, "E5", .5), (25.5, "D5", .5), (26, "C5", 1), (27, "A4", 1), (28, "C5", 3),
    ]
    for bar, ch in enumerate(chords):
        for k in range(4):  # strum pattern: root on 1, chord on 2 & 4, root on 3
            t0 = (bar * 4 + k) * beat
            notes = [ch[0]] if k in (0, 2) else ch
            for j, nm in enumerate(notes):
                s = pluck(f(nm) * (2 if k in (1, 3) else 1), beat * 1.2) * (0.35 if k in (1, 3) else 0.5)
                i0 = int((t0 + j * 0.012) * SR)
                out[i0:i0 + len(s)] += s[: len(out) - i0]
        # soft shaker on the off-beats
        for k in range(8):
            t0 = (bar * 4 + k * 0.5 + 0.5) * beat if k % 2 == 0 else None
            if t0 is None:
                continue
            sh = (rng.normal(0, 1, int(0.05 * SR)) - lowpass(rng.normal(0, 1, int(0.05 * SR)), 3)) * env(int(0.05 * SR), 0.002, 0.015)
            i0 = int(t0 * SR)
            out[i0:i0 + len(sh)] += 0.05 * sh
    for b0, nm, ln in melody:
        t = t_(ln * beat * 0.95)
        tone = (np.sin(2 * np.pi * f(nm) * t) + 0.25 * np.sin(2 * np.pi * f(nm) * 2 * t) + 0.1 * np.sin(2 * np.pi * f(nm) * 3 * t))
        vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t)
        tone = np.sin(2 * np.pi * np.cumsum(f(nm) * vib) / SR) + 0.2 * np.sin(4 * np.pi * np.cumsum(f(nm) * vib) / SR)
        e = np.minimum(1, t / 0.02) * np.exp(-t / (ln * beat * 0.9))
        i0 = int(b0 * beat * SR)
        out[i0:i0 + len(t)] += 0.16 * tone * e
        # the same melody an octave lower on the second half (variation)
        i1 = int((b0 + 32) * beat * SR)
        if i1 < len(out):
            s = pluck(f(nm) / 2, ln * beat) * 0.25
            out[i1:i1 + len(s)] += s[: len(out) - i1]
    out = out[: int(total * SR)]
    # loop-friendly: carry the tail into the head
    save("bgm_day.wav", out, 0.6)


def bgm_night(crickets: bool = True, name: str = "bgm_night.wav") -> None:
    bpm = 66
    beat = 60 / bpm
    total = 16 * beat
    out = np.zeros(int(total * SR) + SR)
    arp = ["C5", "E5", "G5", "E5", "A4", "C5", "E5", "C5", "F4", "A4", "C5", "A4", "G4", "B4", "D5", "G5"]
    for k, nm in enumerate(arp):
        t = t_(beat * 2.5)
        tone = np.sin(2 * np.pi * f(nm) * t) + 0.3 * np.sin(2 * np.pi * f(nm) * 4.01 * t) * np.exp(-t / 0.1)
        s = tone * env(len(t), 0.003, 0.7)
        i0 = int(k * beat * SR)
        out[i0:i0 + len(s)] += 0.3 * s[: len(out) - i0]
    # crickets: short 4.6 kHz chirp trains
    for k in range(int(total * 1.6) if crickets else 0):
        t0 = rng.uniform(0, total)
        for c in range(3):
            t = t_(0.025)
            ch = np.sin(2 * np.pi * (4600 + rng.uniform(-200, 200)) * t) * np.sin(np.pi * t / 0.025)
            i0 = int((t0 + c * 0.045) * SR)
            if i0 + len(ch) < len(out):
                out[i0:i0 + len(ch)] += 0.05 * ch
    loop = out[: int(total * SR)].copy()
    if not crickets:  # notes ringing past the end come back at the start: a seamless loop
        tail = out[int(total * SR):]
        loop[: len(tail)] += tail
    save(name, loop, 0.5)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    sfx()
    bgm_day()
    bgm_night()
    bgm_night(crickets=False, name="bgm_musicbox.wav")
    print(sorted(p.name for p in OUT.glob("*.wav") if not p.name.startswith(("tanu", "piyo", "daifuku", "narr"))))
