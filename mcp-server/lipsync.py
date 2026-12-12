"""Mouth timelines from VOICEVOX audio queries (network-free, pure).

A VOICEVOX `audio_query` lists every mora with its consonant / vowel and their lengths, so the mouth of a
talking character can follow the real speech instead of looping open/closed:

    "0.10:a 0.24:i 0.31:n 0.40:o ..."   (seconds from the start of the clip : shape)

Shapes: a, i, u, e, o, n (closed: ん, っ, pauses, devoiced vowels and lips closed on m / b / p).
The engine maps them onto bust frames (open / small / closed, `web/src/engine/lipSync.ts`).
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path
from typing import Any

import safe_write

BILABIAL = {"m", "my", "b", "by", "p", "py"}


def _shape(vowel: str | None) -> str:
    if not vowel:
        return "n"
    if vowel in ("N", "cl", "pau") or vowel.isupper():  # ん, っ, pause, devoiced (す in です)
        return "n"
    return vowel if vowel in ("a", "i", "u", "e", "o") else "n"


def _clip_scale(query: dict[str, Any], spoken: float, duration: float | None) -> float:
    """query seconds -> clip seconds: the real WAV length when known (exact whatever speed / pause scaling the
    engine applied), else the query's speedScale"""
    total = spoken + float(query.get("postPhonemeLength") or 0.0)
    if duration and total > 0:
        return duration / total
    return 1.0 / float(query.get("speedScale") or 1.0)


def mora_marks(query: dict[str, Any], duration: float | None = None) -> list[tuple[float, str]]:
    """(onset, mora) of every mora of one clip — where its consonant starts, else its vowel — timed exactly as
    mouth_marks. Pauses are no mora. The caption lights up by them (karaoke, web/src/engine/karaoke.ts)."""
    pause_scale = float(query.get("pauseLengthScale") or 1.0)
    t = float(query.get("prePhonemeLength") or 0.0)
    out: list[tuple[float, str]] = []
    for phrase in query.get("accent_phrases") or []:
        for mora in phrase.get("moras") or []:
            out.append((t, str(mora.get("text") or "").strip()))
            t += float(mora.get("consonant_length") or 0.0) + float(mora.get("vowel_length") or 0.0)
        pause = phrase.get("pause_mora")
        if pause:
            t += float(pause.get("vowel_length") or 0.0) * pause_scale
    k = _clip_scale(query, t, duration)
    return [(round(tm * k, 3), text) for tm, text in out]


def mora_string(query: dict[str, Any], duration: float | None = None) -> str:
    """"0.10:コ 0.24:ン 0.31:ニ …" — a line's `moras`"""
    return " ".join(f"{tm:.2f}:{text}" if text and ":" not in text else f"{tm:.2f}" for tm, text in mora_marks(query, duration))


def lip_timing(query: dict[str, Any], duration: float | None = None) -> dict[str, str]:
    """what a voiced line gets from its clip's query: `mouth` (lip sync) and `moras` (karaoke)"""
    return {"mouth": mouth_string(query, duration), "moras": mora_string(query, duration)}


def mouth_marks(query: dict[str, Any], duration: float | None = None) -> list[tuple[float, str]]:
    """(time, shape) marks of one clip. `duration` (the real WAV length) rescales the query's own timing,
    which makes the result exact whatever speed / pause scaling the engine applied."""
    pause_scale = float(query.get("pauseLengthScale") or 1.0)
    t = float(query.get("prePhonemeLength") or 0.0)
    marks: list[tuple[float, str]] = [(0.0, "n")]
    for phrase in query.get("accent_phrases") or []:
        for mora in phrase.get("moras") or []:
            cons = mora.get("consonant")
            clen = float(mora.get("consonant_length") or 0.0)
            if cons and clen > 0:
                if cons in BILABIAL:
                    marks.append((t, "n"))
                t += clen
            marks.append((t, _shape(mora.get("vowel"))))
            t += float(mora.get("vowel_length") or 0.0)
        pause = phrase.get("pause_mora")
        if pause:
            marks.append((t, "n"))
            t += float(pause.get("vowel_length") or 0.0) * pause_scale
    marks.append((t, "n"))
    k = _clip_scale(query, t, duration)
    out: list[tuple[float, str]] = []
    for tm, shape in marks:
        tm = round(tm * k, 3)
        if out and out[-1][1] == shape:
            continue
        if out and abs(out[-1][0] - tm) < 1e-6:
            out[-1] = (tm, shape)
            continue
        out.append((tm, shape))
    return out


def mouth_string(query: dict[str, Any], duration: float | None = None) -> str:
    return " ".join(f"{tm:.2f}:{shape}" for tm, shape in mouth_marks(query, duration))


def parse_mouth(text: str) -> list[tuple[float, str]]:
    out = []
    for tok in (text or "").split():
        tm, _, shape = tok.partition(":")
        out.append((float(tm), shape))
    return out


# ------------------------------------------------------------------ mouths from any audio (no VOICEVOX query)
# Rhubarb Lip Sync (github.com/DanielSWolf/rhubarb-lip-sync) mouth shapes -> ours. A closed (m b p), B slightly open
# (most consonants, "ee"), C open ("eh"), D wide ("ah"), E rounded ("oh"), F puckered ("oo", w), G teeth on lip (f v),
# H tongue (l), X rest.
RHUBARB_SHAPES = {"A": "n", "B": "i", "C": "e", "D": "a", "E": "o", "F": "u", "G": "i", "H": "e", "X": "n"}

FRAME_SEC = 0.01      # loudness window
HOLD_SEC = 0.05       # a shape lasts at least this long (no flicker)
QUIET, LOUD = 0.12, 0.38  # fractions of the clip's loud level (95th percentile RMS)


def _compact(marks: list[tuple[float, str]]) -> list[tuple[float, str]]:
    out: list[tuple[float, str]] = []
    for tm, shape in marks:
        tm = round(tm, 3)
        if out and out[-1][1] == shape:
            continue
        if out and tm - out[-1][0] < HOLD_SEC and len(out) > 1:
            out[-1] = (out[-1][0], shape)  # too short: the previous mark takes this shape
            if len(out) > 1 and out[-2][1] == shape:
                out.pop()
            continue
        out.append((tm, shape))
    return out or [(0.0, "n")]


def mouth_from_rhubarb(result: dict[str, Any]) -> list[tuple[float, str]]:
    """Rhubarb's JSON (`rhubarb -f json …`): {"mouthCues": [{"start", "end", "value": "A".."H"|"X"}]} -> our marks."""
    marks = [(float(c["start"]), RHUBARB_SHAPES.get(str(c.get("value", "X")).upper(), "n")) for c in result.get("mouthCues") or []]
    cues = result.get("mouthCues") or []
    if cues:
        marks.append((float(cues[-1].get("end", cues[-1]["start"])), "n"))
    return _compact([(0.0, "n"), *marks])


def mouth_from_levels(levels: list[float], frame_sec: float = FRAME_SEC) -> list[tuple[float, str]]:
    """Loudness per frame -> marks: quiet = closed, a little = small (u / i alternating per syllable), loud = open
    (a / o alternating). No phonemes, but the mouth opens on the syllables and shuts in the pauses."""
    if not levels:
        return [(0.0, "n")]
    srt = sorted(levels)
    ref = srt[min(len(srt) - 1, int(len(srt) * 0.95))] or 1.0
    marks: list[tuple[float, str]] = [(0.0, "n")]
    syll = 0
    prev = "n"
    for i, v in enumerate(levels):
        k = v / ref
        if k < QUIET:
            shape = "n"
        elif k < LOUD:
            shape = "u" if syll % 2 else "i"
        else:
            shape = "o" if syll % 3 == 2 else "a"
        if shape != "n" and prev == "n":
            syll += 1  # a new syllable after a pause or a dip
        if shape != prev:
            marks.append((i * frame_sec, shape))
        prev = shape
    marks.append((len(levels) * frame_sec, "n"))
    return _compact(marks)


def _pcm16_wav(path: Path) -> tuple[list[int], int] | None:
    """Mono samples + rate of a 16-bit PCM WAV, read with the standard library (no ffmpeg); None for anything else."""
    import wave

    try:
        with wave.open(str(path), "rb") as wf:
            if wf.getsampwidth() != 2 or wf.getcomptype() != "NONE":
                return None
            rate, chans, n = wf.getframerate(), wf.getnchannels() or 1, wf.getnframes()
            raw = wf.readframes(n)
    except (wave.Error, EOFError):
        return None
    samples = struct.unpack(f"<{len(raw) // 2}h", raw[: len(raw) // 2 * 2])
    if chans > 1:
        samples = tuple(sum(samples[i:i + chans]) // chans for i in range(0, len(samples) - chans + 1, chans))
    return list(samples), rate


def _decode(path: Path) -> tuple[list[int], int]:
    """Mono 16-bit samples + rate: a PCM WAV directly, anything else (MP3, OGG, M4A…) through ffmpeg at 16 kHz."""
    import shutil
    import subprocess

    wav = _pcm16_wav(path)
    if wav is not None:
        return wav
    if shutil.which("ffmpeg") is None:
        raise RuntimeError(f"{path.name}: ffmpeg is needed to read {path.suffix or 'this'} audio (a 16-bit PCM WAV works without it)")
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    n = len(raw) // 2
    return list(struct.unpack(f"<{n}h", raw[: n * 2])), 16000


def _pcm_levels(path: Path, frame_sec: float = FRAME_SEC) -> tuple[list[float], float, float]:
    """RMS per frame of an audio file, its duration and the frame length actually used (whole samples)."""
    samples, rate = _decode(path)
    step = max(1, int(rate * frame_sec))
    levels = []
    for i in range(0, len(samples), step):
        chunk = samples[i:i + step]
        levels.append(math.sqrt(sum(v * v for v in chunk) / len(chunk)) / 32768.0)
    return levels, len(samples) / float(rate), step / float(rate)


def mouth_from_audio(path: str | Path, text: str | None = None, rhubarb_bin: str | None = None) -> dict[str, Any]:
    """Mouth timeline of any recording. With Rhubarb (rhubarb_bin or $RHUBARB_BIN): its phonetic recognizer (works for
    Japanese; `text` is passed as the dialog hint); otherwise the loudness of the voice. Returns
    {"mouth": "0.00:n 0.12:a …", "method": "rhubarb" | "loudness", "durationSec": …}."""
    import os
    import subprocess
    import tempfile

    p = Path(path).expanduser().resolve()
    if not p.exists():
        raise FileNotFoundError(p)
    levels, dur, frame = _pcm_levels(p)
    binary = rhubarb_bin or os.environ.get("RHUBARB_BIN")
    if binary:
        with tempfile.TemporaryDirectory() as td:
            wav = p
            if _pcm16_wav(p) is None:  # Rhubarb reads WAV / OGG: convert the rest
                wav = Path(td) / "in.wav"
                subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(p), "-ac", "1", "-ar", "16000", str(wav)], check=True)
            args = [binary, "-f", "json", "--recognizer", "phonetic", str(wav)]
            if text:
                dialog = Path(td) / "dialog.txt"
                dialog.write_text(text, encoding="utf-8")
                args[1:1] = ["-d", str(dialog)]
            out = subprocess.run(args, capture_output=True, text=True, check=True).stdout
        marks = mouth_from_rhubarb(json.loads(out))
        method = "rhubarb"
    else:
        marks = mouth_from_levels(levels, frame)
        method = "loudness"
    return {"mouth": " ".join(f"{tm:.2f}:{shape}" for tm, shape in marks), "method": method, "durationSec": round(dur, 3)}


def fill_story_mouths(story_dir: str | Path, overwrite: bool = False, rhubarb_bin: str | None = None,
                      write: bool = True) -> dict[str, Any]:
    """Give every spoken line of a story.json that has an audio file but no `mouth` (recorded voices, other TTS)
    a mouth timeline from its audio. VOICEVOX lines already have theirs from the audio query (kept unless
    overwrite=True). Walks scenes, lines, doneLine, stepLines, tap lines: any object with `audioUrl`."""
    folder = Path(story_dir).expanduser().resolve()
    path = folder / "story.json"
    text = path.read_text(encoding="utf-8")
    story = json.loads(text)
    second = text.split("\n", 2)[1] if text.count("\n") > 1 else ""
    indent = (len(second) - len(second.lstrip(" "))) or 2  # keep the file's own indent
    done: list[dict[str, Any]] = []
    missing: list[str] = []

    def visit(node: Any) -> None:
        if isinstance(node, list):
            for v in node:
                visit(v)
            return
        if not isinstance(node, dict):
            return
        url = node.get("audioUrl")
        # a song's mouths come from its score (song.py: the phonemes VOICEVOX sang), not from a mix with a band in it
        sung = bool(node.get("lyrics")) and bool(node.get("mouth"))
        if isinstance(url, str) and url and not sung and (overwrite or not node.get("mouth")):
            audio = folder / "audio" / Path(url).name
            if audio.exists():
                res = mouth_from_audio(audio, text=node.get("jaPlain"), rhubarb_bin=rhubarb_bin)
                node["mouth"] = res["mouth"]
                done.append({"id": node.get("id", Path(url).stem), "method": res["method"]})
            else:
                missing.append(url)
        for v in node.values():
            if isinstance(v, (dict, list)):
                visit(v)

    visit(story)
    changed_meanwhile = False
    if write and done:
        # under the lesson's lock (safe_write: タヌ Studio's server, lesson_edit): a save made while the clips were
        # read keeps its edits, and gets the mouths of the clips still on it (same audioUrl and ttsHash)
        with safe_write.locked(path):
            now = path.read_text(encoding="utf-8")
            if now != text:
                changed_meanwhile = True
                mouths = {(n.get("audioUrl"), n.get("ttsHash")): n["mouth"] for n in _with_audio(story) if n.get("mouth")}
                story = json.loads(now)
                indent = safe_write.json_indent(now)
                for node in _with_audio(story):
                    sung = bool(node.get("lyrics")) and bool(node.get("mouth"))
                    got = mouths.get((node.get("audioUrl"), node.get("ttsHash")))
                    if got and not sung and (overwrite or not node.get("mouth")):
                        node["mouth"] = got
            safe_write.atomic_write_text(path, json.dumps(story, ensure_ascii=False, indent=indent) + "\n")
    return {"story": str(path), "filled": done, "missingAudio": missing, "written": bool(write and done),
            **({"changedMeanwhile": True} if changed_meanwhile else {})}


def _with_audio(node: Any) -> list[dict[str, Any]]:
    """every object in a story with an `audioUrl` (lines, doneLine, stepLines, tap lines)"""
    out: list[dict[str, Any]] = []
    stack = [node]
    while stack:
        n = stack.pop()
        if isinstance(n, list):
            stack.extend(reversed(n))
        elif isinstance(n, dict):
            if isinstance(n.get("audioUrl"), str) and n["audioUrl"]:
                out.append(n)
            stack.extend(v for v in reversed(list(n.values())) if isinstance(v, (dict, list)))
    return out
