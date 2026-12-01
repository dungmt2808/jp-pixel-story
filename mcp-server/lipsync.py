"""Mouth timelines from VOICEVOX audio queries (network-free, pure).

A VOICEVOX `audio_query` lists every mora with its consonant / vowel and their lengths, so the mouth of a
talking character can follow the real speech instead of looping open/closed:

    "0.10:a 0.24:i 0.31:n 0.40:o ..."   (seconds from the start of the clip : shape)

Shapes: a, i, u, e, o, n (closed: ん, っ, pauses, devoiced vowels and lips closed on m / b / p).
The engine maps them onto bust frames (open / small / closed, `web/src/engine/lipSync.ts`).
"""

from __future__ import annotations

from typing import Any

BILABIAL = {"m", "my", "b", "by", "p", "py"}


def _shape(vowel: str | None) -> str:
    if not vowel:
        return "n"
    if vowel in ("N", "cl", "pau") or vowel.isupper():  # ん, っ, pause, devoiced (す in です)
        return "n"
    return vowel if vowel in ("a", "i", "u", "e", "o") else "n"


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
    total = t + float(query.get("postPhonemeLength") or 0.0)
    if duration and total > 0:
        k = duration / total
    else:
        k = 1.0 / float(query.get("speedScale") or 1.0)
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
