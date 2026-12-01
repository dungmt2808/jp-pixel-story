#!/usr/bin/env python3
"""Mix the demo's soundtrack from the event log that record.cjs saves next to the video.

    uv run python mix_audio.py events.json duration_s out.wav

Voices and SFX are placed at their exact frame times; the day loop ducks under every voice line
(the player does the same), crossfades into the night loop, and fades out on the end card.
"""

from __future__ import annotations

import json
import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
HERE = Path(__file__).resolve().parent


def load(path: Path) -> np.ndarray:
    with wave.open(str(path)) as w:
        sr, n, ch = w.getframerate(), w.getnframes(), w.getnchannels()
        x = np.frombuffer(w.readframes(n), dtype="<i2").astype(np.float32) / 32768.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    if sr != SR:
        t = np.arange(int(len(x) * SR / sr)) / SR
        x = np.interp(t, np.arange(len(x)) / sr, x).astype(np.float32)
    return x


def add(track: np.ndarray, x: np.ndarray, t: float, gain: float) -> None:
    i = int(round(t * SR))
    if i >= len(track):
        return
    n = min(len(x), len(track) - i)
    track[i:i + n] += x[:n] * gain


def smooth(mask: np.ndarray, attack: float, release: float) -> np.ndarray:
    out = np.empty_like(mask)
    a, r = 1 - np.exp(-1 / (attack * SR)), 1 - np.exp(-1 / (release * SR))
    v = 0.0
    # block-wise for speed (5 ms blocks)
    blk = int(0.005 * SR)
    for i in range(0, len(mask), blk):
        target = mask[i:i + blk].max()
        k = a if target > v else r
        v += (target - v) * (1 - (1 - k) ** blk)
        out[i:i + blk] = v
    return out


def main() -> None:
    events = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    dur = float(sys.argv[2])
    n = int(dur * SR) + SR
    voice = np.zeros(n, np.float32)
    fx = np.zeros(n, np.float32)
    music = np.zeros(n, np.float32)
    talk = np.zeros(n, np.float32)
    cache: dict[str, np.ndarray] = {}

    def get(name: str) -> np.ndarray:
        if name not in cache:
            cache[name] = load(HERE / name)
        return cache[name]

    bgm_marks = []
    for e in events:
        if e["kind"] == "voice":
            x = get(e["file"])
            add(voice, x, e["t"], 1.0)
            i = int(e["t"] * SR)
            talk[i:i + len(x)] = 1
        elif e["kind"] == "sfx":
            add(fx, get(f"audio/sfx_{e['name']}.wav"), e["t"], e.get("vol", 0.5))
        elif e["kind"] == "bgm":
            bgm_marks.append((e["t"], e["name"]))
    # music: each cue plays its loop until the next cue, with 1.5 s crossfades
    for k, (t0, name) in enumerate(bgm_marks):
        if name == "stop":
            continue
        t1 = bgm_marks[k + 1][0] if k + 1 < len(bgm_marks) else dur
        loop = get(f"audio/bgm_{name}.wav")
        seg_len = int((t1 - t0 + 1.5) * SR)
        reps = int(np.ceil(seg_len / len(loop))) + 1
        seg = np.tile(loop, reps)[:seg_len]
        fade_in = int((0.05 if k == 0 else 1.5) * SR)
        seg[:fade_in] *= np.linspace(0, 1, fade_in)
        fade_out = int(1.5 * SR)
        seg[-fade_out:] *= np.linspace(1, 0, fade_out)
        add(music, seg, t0, 0.34 if name == "day" else 0.42)
    duck = 1 - 0.6 * smooth(talk, 0.06, 0.35)
    mix = voice * 1.0 + fx * 0.9 + music * duck
    end_fade = int(1.2 * SR)
    mix = mix[: int(dur * SR)]
    mix[-end_fade:] *= np.linspace(1, 0, end_fade)
    peak = float(np.max(np.abs(mix))) or 1
    mix = np.tanh(mix / peak * 1.1) * 0.84  # gentle limiter (headroom for AAC)
    with wave.open(sys.argv[3], "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
    print(f"mixed {len(events)} events, {dur:.1f} s -> {sys.argv[3]}")


if __name__ == "__main__":
    main()
