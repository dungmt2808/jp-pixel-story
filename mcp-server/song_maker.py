"""Songs for lessons, written as a score: an AI agent (or a person) writes the melody, the lyrics and the chords as
JSON; this checks the score, has VOICEVOX sing each part and a small band (numpy) play the chords, mixes them into ONE
clip and gives the sung line its fields — the lyrics timed on the clip, each singer's mouth, the singers to credit.
The MCP tools `song_check` / `lesson_song` (server.py) and art-src/youbi-uta/song.py use it.

A score (story-schema.md "Songs: writing one"):

    {"id": "youbi", "bpm": 120, "key": "C", "band": "ukulele",
     "title": {"jaRuby": "♪ {曜日|ようび}の うた ♪", "vi": "♪ Bài hát các thứ ♪"},       # the caption over the intro
     "singers": {"piyo": 3008, "tanu": 3003},    # who sings → VOICEVOX singing style (3000 + the talk style's id)
     "names": {"piyo": "ピヨ", "tanu": "タヌ"},    # the caption's speaker labels (default: the ids)
     "everyone": ["piyo", "tanu"],                # who sings an "all" phrase (default: every singer)
     "intro": 4, "outro": 4,                      # beats of band before the first and after the last phrase
     "introChords": "C | G7", "outroChord": "C",
     "phrases": [
       {"who": "all", "jaRuby": "{月曜日|げつようび}　{火曜日|かようび}", "vi": "Thứ Hai, thứ Ba",
        "telop": {"text": "{月|げつ}・{火|か}", "sub": "Thứ Hai · Thứ Ba"},             # optional: a title over the stage
        "notes": "げ:E4:.5 つ:E4:.5 よ:G4 び:E4 _ か:F4 よ:A4 び:G4 _",
        "chords": "C | F G"}]}

Notes: `lyric:pitch:beats` (beats 1 when left out), `_:beats` a rest; a pitch is a note name (C4 = middle C, F#4, Bb3)
or a MIDI number; or a list of [lyric, pitch, beats] with "" / null for a rest. ONE mora per note (か, しゅ, っ, ん),
a long vowel is the note held (ようび is sung よ-び with the よ long), never ー; the particle は is sung わ, を お, へ え.
Chords: one string per phrase, its bars split by "|"; a bar's chords share its 4 beats (1 → 4, 2 → 2 + 2, 3 → 2 + 1 + 1,
4 → 1 each). A phrase is whole bars of 4/4.

Rendering (needs the VOICEVOX engine): `/sing_frame_audio_query` with the teacher style 6000 (波音リツ) turns the
notes into pitch + phoneme timing, `in_tune` pulls the pitch onto the written notes, `/frame_synthesis` with each
singer's style sings them. Each singer sings the whole song alone, resting where the others sing, so each has its own
mouth timeline (`chorus`). Deterministic: the same score gives the same file.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.request
import wave
from pathlib import Path
from typing import Any

import numpy as np

def engine_url() -> str:
    """the VOICEVOX engine (VOICEVOX_URL, read at each call: a test or the MCP server may point it elsewhere)"""
    return os.environ.get("VOICEVOX_URL", "http://127.0.0.1:50021").rstrip("/")



FPS = 24000 / 256  # VOICEVOX song frames per second
SR = 48000
TEACHER = 6000  # 波音リツ: the style that turns notes into pitch + phoneme timing
CODE_VERSION = 1  # bump when the singing, the band or the mix changes (every song renders again)
VOICE_OVER_BAND = 7.0  # dB: a song to learn the words from, the voices well over the band
BANDS = ("ukulele", "lullaby")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,40}$")

R = None  # a rest

# ------------------------------------------------------------------ pitches, chords
NOTE_RE = re.compile(r"^([A-Ga-g])([#b]?)(-?\d)$")
PC = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
CHORD_RE = re.compile(r"^([A-G])([#b]?)(maj7|m7|m|7|dim|aug|sus4|sus2|6)?$")
QUALITY = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "m7": (0, 3, 7, 10), "maj7": (0, 4, 7, 11),
           "dim": (0, 3, 6), "aug": (0, 4, 8), "sus4": (0, 5, 7), "sus2": (0, 2, 7), "6": (0, 4, 7, 9)}
MAJOR = (0, 2, 4, 5, 7, 9, 11)
# a comfortable range for VOICEVOX's singers (the teacher sings it in tune; outside, it strains or growls)
RANGE_OK = (55, 79)  # G3 … G5
RANGE_MAX = (45, 86)


def midi_hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


def pitch_of(p: Any) -> int:
    """'E4' / 'F#4' / 'Bb3' / 64 → MIDI (C4 = 60)"""
    if isinstance(p, bool):
        raise ValueError(f"pitch {p!r}")
    if isinstance(p, (int, float)) and float(p).is_integer():
        return int(p)
    m = NOTE_RE.match(str(p).strip())
    if not m:
        raise ValueError(f"pitch '{p}': a note name (C4 = middle C, F#4, Bb3) or a MIDI number")
    pc = PC[m.group(1).upper()] + {"#": 1, "b": -1, "": 0}[m.group(2)]
    return 12 * (int(m.group(3)) + 1) + pc


def chord_of(name: str) -> tuple[int, tuple[int, ...]]:
    """'G7' → (bass root, chord tones): the root in E2…F3 (an oom-pah bass), the tones close round middle C"""
    m = CHORD_RE.match(name.strip())
    if not m:
        raise ValueError(f"chord '{name}': C, Dm, G7, Am, Fmaj7, Bb, F#m, Esus4, …")
    root = (PC[m.group(1)] + {"#": 1, "b": -1, "": 0}[m.group(2)]) % 12
    pcs = [(root + iv) % 12 for iv in QUALITY[m.group(3) or ""]]
    bass = next(n for n in range(38, 50) if n % 12 == root)
    tones = tuple(sorted(next(n for n in range(58, 70) if n % 12 == pc) for pc in pcs))
    return bass, tones


def split_bar(chords: list[str]) -> list[tuple[float, str]]:
    """a bar's chords and the beat each starts on: 1 → 4 beats, 2 → 2 + 2, 3 → 2 + 1 + 1, 4 → 1 each"""
    starts = {1: (0,), 2: (0, 2), 3: (0, 2, 3), 4: (0, 1, 2, 3)}.get(len(chords))
    if not starts:
        raise ValueError(f"a bar holds 1 to 4 chords, not {len(chords)}: {' '.join(chords)}")
    return [(float(b), c) for b, c in zip(starts, chords)]


def parse_bars(text: Any) -> list[list[tuple[float, str]]]:
    if isinstance(text, list):
        text = " | ".join(str(x) for x in text)
    bars = [b.split() for b in str(text or "").split("|")]
    if not all(bars):
        raise ValueError(f"chords '{text}': bars split by '|', each with 1 to 4 chords")
    out = [split_bar(b) for b in bars]
    for bar in out:
        for _, c in bar:
            chord_of(c)
    return out


# ------------------------------------------------------------------ kana
SMALL = set("ゃゅょぁぃぅぇぉゎ")
O_ROW = set("おこそとのほもよろごぞどぼぽょ")
U_ROW = set("うくすつぬふむゆるぐずづぶぷゅ")
E_ROW = set("えけせてねへめれげぜでべぺ")
A_ROW = set("あかさたなはまやらわがざだばぱゃゎ")
I_ROW = set("いきしちにひみりぎじぢびぴぃ")
VOWEL_KANA = {"a": "あ", "i": "い", "u": "う", "e": "え", "o": "お"}


def vowel_of(mora: str) -> str:
    c = mora[-1] if mora else ""
    for v, row in (("a", A_ROW), ("i", I_ROW), ("u", U_ROW), ("e", E_ROW), ("o", O_ROW)):
        if c in row:
            return v
    return ""


SEP = set(" 　、。，．,.！？!?・…〜~♪→「」『』（）()-")


def hira(text: str) -> str:
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in text)


def morae(kana: str) -> list[str]:
    out: list[str] = []
    for c in kana:
        if c in SMALL and out:
            out[-1] += c
        else:
            out.append(c)
    return out


def is_mora(lyric: str) -> bool:
    k = hira(lyric)
    return bool(re.fullmatch(r"[ぁ-ゖ][ゃゅょぁぃぅぇぉゎ]?", k)) and k[0] not in SMALL and k != "ー"


def reading_morae(ja_ruby: str) -> tuple[list[tuple[str, bool]], bool]:
    """the caption's reading as (mora, ends a word) — {漢字|よみ} gives よみ; False when it has kanji without a reading"""
    text = re.sub(r"\{([^|{}]*)\|([^{}]*)\}", lambda m: m.group(2), ja_ruby)
    kana = hira(text)
    complete = not re.search(r"[一-鿿々]", kana)
    out: list[tuple[str, bool]] = []
    for c in kana:
        if c in SEP:
            if out:
                out[-1] = (out[-1][0], True)
            continue
        if not ("ぁ" <= c <= "ゖ" or c == "ー"):
            continue
        if c in SMALL and out:
            out[-1] = (out[-1][0] + c, out[-1][1])
        else:
            out.append((c, False))
    if out:
        out[-1] = (out[-1][0], True)
    return out, complete


SUNG_AS = {"は": "わ", "を": "お", "へ": "え"}


def compare_reading(sung: list[str], reading: list[tuple[str, bool]]) -> tuple[bool, list[str]]:
    """Do the notes sing the caption? A long vowel may be held instead of sung again (よう → よ, しゅう → しゅ,
    せい → せ, ー) or sung on a note of its own as its vowel (きょう → きょ-お), a particle は / を / へ is sung
    わ / お / え. Returns (matches, hints) — hints: a は / を / へ ending a word written as is in a note."""
    sung = [hira(x) for x in sung]
    memo: dict[tuple[int, int], list[str] | None] = {}

    def walk(i: int, j: int) -> list[str] | None:  # the hints of a way to sing reading[j:] with sung[i:], or None
        if (i, j) in memo:
            return memo[(i, j)]
        out: list[str] | None = None
        if j == len(reading):
            out = [] if i == len(sung) else None
        else:
            r, word_end = reading[j]
            pv = vowel_of(reading[j - 1][0]) if j else ""
            long_vowel = j > 0 and (r == "ー" or (r == "う" and pv in ("o", "u")) or (r == "い" and pv == "e"))
            s = sung[i] if i < len(sung) else None
            tries: list[tuple[int, int, list[str]]] = []
            if s is not None and s == r:
                hint = [f"「{r}」 ends a word here (a particle?): it is sung {SUNG_AS[s]} — write {SUNG_AS[s]} in the note"] \
                    if s in SUNG_AS and word_end and j > 0 else []
                tries.append((i + 1, j + 1, hint))
            if s is not None and SUNG_AS.get(r) == s:
                tries.append((i + 1, j + 1, []))
            if long_vowel and s is not None and s == VOWEL_KANA.get(pv):
                tries.append((i + 1, j + 1, []))
            if long_vowel:
                tries.append((i, j + 1, []))  # held on the note before
            for ni, nj, hint in tries:
                rest = walk(ni, nj)
                if rest is not None:
                    out = hint + rest
                    break
        memo[(i, j)] = out
        return out

    found = walk(0, 0)
    return (True, found) if found is not None else (False, [])


# ------------------------------------------------------------------ the score
class ScoreError(ValueError):
    """the score cannot be sung: the message lists every problem"""


def _notes(spec: Any) -> list[tuple[str, int | None, float]]:
    out: list[tuple[str, int | None, float]] = []
    items = spec if isinstance(spec, list) else str(spec or "").split()
    for it in items:
        if isinstance(it, (list, tuple)):
            parts = list(it) + [None] * (3 - len(it))
            lyr, p, b = parts[0], parts[1], parts[2]
        else:
            bits = str(it).split(":")
            lyr = bits[0]
            p = bits[1] if len(bits) > 1 and bits[0] not in ("_", "-", "") else None
            b = bits[-1] if (len(bits) == 3 or (len(bits) == 2 and bits[0] in ("_", "-"))) else None
        rest = lyr in (None, "", "_", "-") or p in (None, "")
        beats = 1.0 if b in (None, "") else float(b)
        if beats <= 0:
            raise ValueError(f"'{it}': beats must be > 0")
        out.append(("", R, beats) if rest else (str(lyr), pitch_of(p), beats))
    return out


def parse_score(score: dict) -> tuple[dict, list[str], list[str]]:
    """the score as the renderer reads it, the errors (it cannot be sung) and the warnings (it can, but…)"""
    if isinstance(score, str):
        score = json.loads(score)
    if not isinstance(score, dict):
        raise ScoreError("a score is a JSON object (see song_maker.py)")
    errors: list[str] = []
    warns: list[str] = []
    sid = str(score.get("id", "song"))
    if not ID_RE.match(sid):
        errors.append(f"id '{sid}': a-z 0-9 _ - (the clip's name)")
    bpm = score.get("bpm", 110)
    if not isinstance(bpm, (int, float)) or isinstance(bpm, bool) or not 60 <= bpm <= 180:
        errors.append(f"bpm {bpm!r}: 60…180 (a children's song: 100…130)")
        bpm = 110
    key = str(score.get("key", "C"))
    key_m = re.match(r"^([A-G])([#b]?)$", key)
    if not key_m:
        errors.append(f"key '{key}': a major key's name (C, G, F, Bb, …)")
    key_pc = (PC[key_m.group(1)] + {"#": 1, "b": -1, "": 0}[key_m.group(2)]) % 12 if key_m else 0
    band = str(score.get("band", "ukulele"))
    if band not in BANDS:
        errors.append(f"band '{band}': {', '.join(BANDS)}")
    singers_in = score.get("singers") or {}
    if isinstance(singers_in, list):
        singers_in = {s: None for s in singers_in}
    if not isinstance(singers_in, dict) or not singers_in:
        errors.append("singers: {who: VOICEVOX singing style id} (3000 + the talk style's id: ずんだもん 3 → 3003)")
        singers_in = {}
    singers: dict[str, int] = {}
    for who, st in singers_in.items():
        if not isinstance(st, int) or isinstance(st, bool) or not (3000 <= st < 7000):
            errors.append(f"singers.{who}: {st!r} is no singing style (3000…: 3000 + the talk style's id)")
        else:
            singers[str(who)] = st
    names = {str(k): str(v) for k, v in (score.get("names") or {}).items()}
    everyone = [str(x) for x in (score.get("everyone") or list(singers))]
    for w in everyone:
        if w not in singers_in:
            errors.append(f"everyone: '{w}' is not in singers")
    intro, outro = score.get("intro", 4), score.get("outro", 4)
    for nm, v in (("intro", intro), ("outro", outro)):
        if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 1 or v % 4:
            errors.append(f"{nm} {v!r}: whole bars of band, in beats (4, 8): VOICEVOX wants a rest before the first note")
    try:
        intro_bars = parse_bars(score.get("introChords") or "C")
        if len(intro_bars) != int(intro) // 4 if isinstance(intro, (int, float)) else False:
            intro_bars = (intro_bars * 8)[: max(1, int(intro) // 4)]
    except ValueError as exc:
        errors.append(f"introChords: {exc}")
        intro_bars = [[(0.0, "C")]]
    try:
        outro_chord = str(score.get("outroChord") or "C")
        chord_of(outro_chord)
    except ValueError as exc:
        errors.append(f"outroChord: {exc}")
        outro_chord = "C"
    title = score.get("title") or {}
    if not isinstance(title, dict) or not title.get("jaRuby"):
        title = {"jaRuby": "♪", "vi": "♪", **(title if isinstance(title, dict) else {})}
    phrases: list[dict] = []
    raw = score.get("phrases")
    if not isinstance(raw, list) or not raw:
        errors.append("phrases: a list of {who, jaRuby, vi, notes, chords}")
        raw = []
    for k, ph in enumerate(raw):
        where = f"phrases[{k}]"
        if not isinstance(ph, dict):
            errors.append(f"{where}: an object")
            continue
        who = str(ph.get("who", "all"))
        if who != "all" and who not in singers_in:
            errors.append(f"{where}.who '{who}': 'all' or one of the singers ({', '.join(singers_in)})")
        ja, vi = ph.get("jaRuby"), ph.get("vi")
        if not isinstance(ja, str) or not ja.strip():
            errors.append(f"{where}.jaRuby: the words with furigana, as the caption shows them")
            ja = ""
        if not isinstance(vi, str) or not vi.strip():
            errors.append(f"{where}.vi: the Vietnamese caption")
        try:
            notes = _notes(ph.get("notes"))
        except ValueError as exc:
            errors.append(f"{where}.notes: {exc}")
            continue
        if not any(n[1] is not None for n in notes):
            errors.append(f"{where}.notes: no note to sing")
        beats = sum(b for _, _, b in notes)
        if abs(beats / 4 - round(beats / 4)) > 1e-9 or beats < 4:
            errors.append(f"{where}.notes: {beats:g} beats — a phrase is whole bars of 4 beats (rest to the bar's end)")
        for lyr, key_n, b in notes:
            if key_n is None:
                continue
            if not is_mora(lyr):
                errors.append(f"{where}: note '{lyr}' — one mora of kana per note (か, しゅ, っ, ん); a long vowel is a held note, never ー")
            if not RANGE_MAX[0] <= key_n <= RANGE_MAX[1]:
                errors.append(f"{where}: '{lyr}' at MIDI {key_n} — out of a singer's range")
            elif not RANGE_OK[0] <= key_n <= RANGE_OK[1]:
                warns.append(f"{where}: '{lyr}' at MIDI {key_n} — outside G3…G5, the singers strain there")
            if b < 0.25:
                warns.append(f"{where}: '{lyr}' lasts {b:g} beat — too short to hear its consonant")
            if hira(lyr) in ("を", "へ"):
                warns.append(f"{where}: '{lyr}' — the particle is sung {SUNG_AS[hira(lyr)]}: write {SUNG_AS[hira(lyr)]}")
        sung = [n for n in notes if n[1] is not None]
        for a, b2 in zip(sung, sung[1:]):
            if abs(b2[1] - a[1]) > 9:
                warns.append(f"{where}: a leap of {abs(b2[1] - a[1])} semitones ({a[0]} → {b2[0]}) — hard to sing, and to learn")
        try:
            bars = parse_bars(ph.get("chords") or "")
            if abs(len(bars) * 4 - beats) > 1e-9:
                errors.append(f"{where}.chords: {len(bars)} bar(s) of chords for {beats:g} beats of notes")
        except ValueError as exc:
            errors.append(f"{where}.chords: {exc}")
            bars = []
        if ja:
            reading, complete = reading_morae(ja)
            if not complete:
                warns.append(f"{where}: the caption has kanji without furigana — the notes cannot be checked against it")
            else:
                ok, hints = compare_reading([lyr for lyr, kk, _ in notes if kk is not None], reading)
                warns += [f"{where}: {h}" for h in hints]
                if not ok:
                    warns.append(f"{where}: the notes sing 「{''.join(hira(lyr) for lyr, kk, _ in notes if kk is not None)}」, "
                                 f"the caption reads 「{''.join(r for r, _ in reading)}」")
        tel = ph.get("telop")
        phrases.append({"who": who, "jaRuby": ja, "vi": vi or "", "notes": notes, "bars": bars,
                        **({"telop": tel} if isinstance(tel, dict) else {})})
    norm = {"id": sid, "bpm": float(bpm), "key": key_pc, "band": band, "singers": singers, "names": names,
            "everyone": everyone, "intro": float(intro) if isinstance(intro, (int, float)) else 4.0,
            "outro": float(outro) if isinstance(outro, (int, float)) else 4.0, "introBars": intro_bars,
            "outroChord": outro_chord, "title": {"jaRuby": str(title.get("jaRuby")), "vi": str(title.get("vi", ""))},
            "phrases": phrases}
    if not errors:
        secs = total_beats(norm) * beat_sec(norm)
        if secs > 75:
            warns.append(f"{secs:.0f} s: a lesson's song is best 20…45 s (one verse to learn, a chorus to sing along)")
    return norm, errors, warns


def load(score: dict | str) -> dict:
    """the parsed score, or ScoreError with every problem"""
    norm, errors, _ = parse_score(score)
    if errors:
        raise ScoreError("; ".join(errors))
    return norm


def beat_sec(norm: dict) -> float:
    return 60.0 / norm["bpm"]


def total_beats(norm: dict) -> float:
    return norm["intro"] + sum(sum(b for _, _, b in p["notes"]) for p in norm["phrases"]) + norm["outro"]


def phrase_starts(norm: dict) -> list[float]:
    """the beat each phrase starts on (after the intro)"""
    t, out = norm["intro"], []
    for p in norm["phrases"]:
        out.append(t)
        t += sum(b for _, _, b in p["notes"])
    return out


def sings(norm: dict, who: str, singer: str) -> bool:
    return singer in (norm["everyone"] if who == "all" else [who])


def singers_of(norm: dict) -> list[str]:
    out: list[str] = []
    for p in norm["phrases"]:
        for s in (norm["everyone"] if p["who"] == "all" else [p["who"]]):
            if s not in out:
                out.append(s)
    return out


def fingerprint(norm: dict) -> str:
    """what the clip is made of: the notes, who sings them with which voice, the chords, the band (not the captions:
    a new translation or furigana keeps the clip)"""
    sung = singers_of(norm)
    blob = json.dumps({"v": CODE_VERSION, "mix": VOICE_OVER_BAND, "sr": SR, "teacher": TEACHER, "bpm": norm["bpm"],
                       "key": norm["key"], "band": norm["band"], "singers": {s: norm["singers"][s] for s in sung},
                       "everyone": norm["everyone"], "intro": norm["intro"], "outro": norm["outro"],
                       "introBars": norm["introBars"], "outroChord": norm["outroChord"],
                       "phrases": [{"who": p["who"], "notes": p["notes"], "bars": p["bars"]} for p in norm["phrases"]]},
                      ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(blob.encode()).hexdigest()[:12]


def singer_notes(norm: dict, singer: str) -> list[dict]:
    """the whole song for one singer: its phrases sung, the others' phrases rests, on the frame grid (no drift)"""
    seq: list[tuple[str, int | None, float]] = [("", R, norm["intro"])]
    for p in norm["phrases"]:
        seq += p["notes"] if sings(norm, p["who"], singer) else [("", R, sum(b for _, _, b in p["notes"]))]
    seq.append(("", R, norm["outro"]))
    merged: list[list] = []
    for lyr, key, b in seq:
        if key is None and merged and merged[-1][1] is None:
            merged[-1][2] += b
        else:
            merged.append([hira(lyr) if key is not None else "", key, b])
    out, beat, spb = [], 0.0, beat_sec(norm)
    for lyr, key, b in merged:
        f0 = round(beat * spb * FPS)
        beat += b
        out.append({"key": key, "frame_length": round(beat * spb * FPS) - f0, "lyric": lyr})
    return out


def lyrics(norm: dict, lead: float = 0.35) -> list[dict]:
    """the captions timed on the clip: the title over the intro, then each phrase `lead` s before it is sung"""
    out = [{"at": 0.0, "jaRuby": norm["title"]["jaRuby"], "vi": norm["title"]["vi"]}]
    spb = beat_sec(norm)
    for p, b in zip(norm["phrases"], phrase_starts(norm)):
        ly: dict[str, Any] = {"at": round(max(0.01, b * spb - lead), 2), "jaRuby": p["jaRuby"], "vi": p["vi"]}
        if p.get("telop"):
            ly["telop"] = p["telop"]
        who = norm["everyone"] if p["who"] == "all" else [p["who"]]
        ly["speakerLabel"] = "・".join(norm["names"].get(s, s) for s in who) if len(who) < 3 else "みんな"
        out.append(ly)
    return out


# ------------------------------------------------------------------ singing (VOICEVOX)
class VoicevoxUnavailable(RuntimeError):
    pass


def _post(url: str, path: str, body: dict) -> bytes:
    req = urllib.request.Request(url + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.read()
    except urllib.error.HTTPError as exc:
        raise ScoreError(f"VOICEVOX {path.split('?')[0]}: {exc.code} {exc.read()[:300]!r}") from exc
    except (urllib.error.URLError, OSError) as exc:
        raise VoicevoxUnavailable(f"VOICEVOX is not running at {url} ({exc})") from exc


def in_tune(query: dict, notes: list[dict], hold: float = 0.3, scoop_frames: int = 3) -> dict:
    """Pitch correction: past its first frames (a short scoop stays), each sung note's pitch is pulled onto the
    written key — deviations are squashed to ±`hold` semitones (vibrato kept, the teacher's slow slides from below
    the first note of a phrase, up to 1.6 semitones flat mid-note, gone)."""
    f0 = list(query["f0"])
    pos = 0
    for n in notes:
        L = n["frame_length"]
        if n["key"] is not None and n["lyric"] != "っ":
            target = midi_hz(n["key"])
            for i in range(pos + scoop_frames, min(len(f0), pos + L)):
                if f0[i] > 0:
                    dev = 12 * math.log2(f0[i] / target)
                    f0[i] = target * 2 ** (hold * math.tanh(dev / hold) / 12)
        pos += L
    return {**query, "f0": f0}


def sing(notes: list[dict], singer_style: int, url: str | None = None) -> tuple[np.ndarray, list[dict]]:
    url = url or engine_url()
    query = in_tune(json.loads(_post(url, f"/sing_frame_audio_query?speaker={TEACHER}", {"notes": notes})), notes)
    query["outputSamplingRate"] = SR
    query["volumeScale"] = 1.0
    wav = _post(url, f"/frame_synthesis?speaker={singer_style}", query)
    with wave.open(io.BytesIO(wav)) as w:
        if w.getframerate() != SR:
            raise ScoreError(f"VOICEVOX answered {w.getframerate()} Hz, not {SR}")
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return pcm, query["phonemes"]


BILABIAL = {"m", "my", "b", "by", "p", "py"}


def sung_mouth(phonemes: list[dict]) -> str:
    """mora timeline ("0.10:a 0.24:i …", lipsync.py's format) from a song query's phonemes: open on each vowel,
    shut on rests, ん, っ and the lips of m / b / p"""
    marks: list[tuple[float, str]] = [(0.0, "n")]
    t = 0.0
    for p in phonemes:
        ph = p["phoneme"]
        if ph in ("a", "i", "u", "e", "o"):
            marks.append((t, ph))
        elif ph in ("pau", "cl", "N", "sil") or ph in BILABIAL:
            marks.append((t, "n"))
        t += p["frame_length"] / FPS
    marks.append((t, "n"))
    out: list[tuple[float, str]] = []
    for tm, shape in marks:
        tm = round(tm, 3)
        if out and out[-1][1] == shape:
            continue
        if out and abs(out[-1][0] - tm) < 1e-6:
            out[-1] = (tm, shape)
            continue
        out.append((tm, shape))
    return " ".join(f"{tm:.2f}:{s}" for tm, s in out)


# ------------------------------------------------------------------ the band (numpy, deterministic)
class Band:
    def __init__(self, seconds: float, seed: int = 20260606):
        self.out = np.zeros(int(seconds * SR) + SR, dtype=np.float64)
        self.rng = np.random.default_rng(seed)
        self.noise = self.rng.standard_normal(SR)

    def add(self, t0: float, sig: np.ndarray, amp: float) -> None:
        i0 = int(round(t0 * SR))
        seg = self.out[i0:i0 + len(sig)]
        seg += amp * sig[:len(seg)]

    @staticmethod
    def _t(dur: float) -> np.ndarray:
        return np.arange(int(dur * SR)) / SR

    def pluck(self, t0: float, midi: float, amp: float, dur: float = 1.2, bright: float = 0.55) -> None:
        """ukulele-ish: harmonics that die faster the higher they are"""
        t, f = self._t(dur), midi_hz(midi)
        sig = sum((bright ** (h - 1)) * np.exp(-t * (2.2 + 1.6 * h)) * np.sin(2 * math.pi * f * h * t) for h in range(1, 7))
        sig *= np.minimum(1, t * 300)
        self.add(t0, sig, amp)

    def strum(self, t0: float, notes: tuple[int, ...], amp: float, gap: float = 0.012) -> None:
        for k, n in enumerate(notes):
            self.pluck(t0 + k * gap, n, amp * (0.8 + 0.1 * k), dur=0.9)

    def bass(self, t0: float, midi: float, amp: float, dur: float = 0.42) -> None:
        t, f = self._t(dur), midi_hz(midi)
        # the 2nd and 3rd harmonics let a phone speaker hear the line the fundamental cannot play
        sig = (np.sin(2 * math.pi * f * t) + 0.5 * np.sin(4 * math.pi * f * t) + 0.2 * np.sin(6 * math.pi * f * t)) * np.exp(-t * 4.5)
        sig *= np.minimum(1, t * 200) * np.minimum(1, (dur - t) * 40)
        self.add(t0, sig, amp)

    def glock(self, t0: float, midi: float, amp: float) -> None:
        t, f = self._t(1.4), midi_hz(midi)
        sig = (np.sin(2 * math.pi * f * t) * np.exp(-t * 3.0) + 0.35 * np.sin(2 * math.pi * f * 2.76 * t) * np.exp(-t * 9)
               + 0.12 * np.sin(2 * math.pi * f * 5.4 * t) * np.exp(-t * 16))
        sig *= np.minimum(1, t * 800)
        self.add(t0, sig, amp)

    def kick(self, t0: float, amp: float) -> None:
        t = self._t(0.3)
        ph = 2 * math.pi * (45 * t + (120 - 45) * (1 - np.exp(-t * 30)) / 30)
        self.add(t0, np.sin(ph) * np.exp(-t * 14), amp)

    def _noise(self, dur: float, lo: float, hi: float) -> np.ndarray:
        n = int(dur * SR)
        spec = np.fft.rfft(self.noise[:n])
        fr = np.fft.rfftfreq(n, 1 / SR)
        spec[(fr < lo) | (fr > hi)] = 0
        return np.fft.irfft(spec, n)

    def clap(self, t0: float, amp: float) -> None:
        sig = self._noise(0.25, 900, 5000)
        t = self._t(0.25)
        env = np.exp(-t * 22) * (1 + 0.6 * (t < 0.012))
        self.add(t0, sig * env / max(1e-9, np.abs(sig).max()), amp)

    def shaker(self, t0: float, amp: float) -> None:
        sig = self._noise(0.09, 5000, 14000)
        t = self._t(0.09)
        self.add(t0, sig * np.exp(-t * 55) * np.minimum(1, t * 400) / max(1e-9, np.abs(sig).max()), amp)


def reverb(x: np.ndarray, seconds: float, wet: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * (6.9 / seconds))
    ir[: int(0.012 * SR)] = 0  # a little pre-delay
    ir /= np.sqrt(np.sum(ir ** 2))
    m = 1 << int(math.ceil(math.log2(len(x) + n)))
    y = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[: len(x)]
    return x + wet * y


def all_bars(norm: dict) -> list[list[tuple[float, str]]]:
    return norm["introBars"] + [bar for p in norm["phrases"] for bar in p["bars"]] + [[(0.0, norm["outroChord"])]]


def play_band(norm: dict, band: Band) -> None:
    """ukulele: oom-pah bass, strums on the off-beats, kick / clap / shaker, a glockenspiel doubling the tune;
    lullaby: the bass on the bar, slow broken chords, no drums, the glockenspiel softer"""
    spb = beat_sec(norm)
    soft = norm["band"] == "lullaby"
    bars = all_bars(norm)
    tune: list[tuple[float, int, float]] = []
    beat = norm["intro"]
    for p in norm["phrases"]:
        for lyr, key, b in p["notes"]:
            if key is not None and hira(lyr) != "っ":
                tune.append((beat, key, b))
            beat += b
    end_beat = total_beats(norm)
    for bi, bar in enumerate(bars):
        b0 = bi * 4
        last = bi == len(bars) - 1
        for ci, (cb, name) in enumerate(bar):
            root, tones = chord_of(name)
            span = (bar[ci + 1][0] if ci + 1 < len(bar) else 4) - cb
            at = b0 + cb
            if last:  # the ending: one ringing chord
                band.bass(at * spb, root, 0.30, dur=1.6)
                band.strum(at * spb, tones + (tones[0] + 12,), 0.16, gap=0.03 if soft else 0.012)
                band.glock(at * spb + 0.02, tones[0] + 24, 0.10)
                if not soft:
                    band.kick(at * spb, 0.4)
                continue
            if soft:
                band.bass(at * spb, root, 0.26, dur=min(1.6, span * spb))
                for k in range(int(span * 2)):
                    band.pluck((at + k * 0.5) * spb, tones[k % len(tones)] + (12 if k % 4 == 3 else 0), 0.07, dur=1.0)
                continue
            band.bass(at * spb, root, 0.30)
            if span >= 3:
                band.bass((at + 2) * spb, root + 7, 0.24)
            for k in range(int(span)):
                bb = at + k
                if bb % 2 == 1:
                    band.strum(bb * spb, tones, 0.11)
                band.strum((bb + 0.5) * spb, tones, 0.05)
    if not soft:
        for bb in range(int(end_beat - norm["outro"])):
            if bb % 2 == 0:
                band.kick(bb * spb, 0.35)
            else:
                band.clap(bb * spb, 0.16 if bb >= norm["intro"] else 0.08)
            for h in (0.0, 0.5):
                band.shaker((bb + h) * spb, 0.035 if h else 0.025)
    # the intro: the glockenspiel plays the first phrase's tune so the singer finds the key
    tb = 0.0
    for lyr, key, b in norm["phrases"][0]["notes"]:
        if tb >= norm["intro"]:
            break
        if key is not None:
            band.glock(tb * spb, key + 12, 0.12 if soft else 0.16)
        tb += b
    # under the singing: the tune an octave up, soft (it helps a learner hear the notes)
    for b, key, _ in tune:
        band.glock(b * spb, key + 12, 0.045 if soft else 0.06)
    # a phrase ending on two beats of rest or more: a glockenspiel run up the scale to the next phrase's first note
    beat = norm["intro"]
    for k, p in enumerate(norm["phrases"]):
        n_beats = sum(bb for _, _, bb in p["notes"])
        tail = 0.0
        for lyr, key, bb in reversed(p["notes"]):
            if key is not None:
                break
            tail += bb
        nxt = next((key for _, key, _ in norm["phrases"][k + 1]["notes"] if key is not None), None) if k + 1 < len(norm["phrases"]) else None
        if tail >= 2 and nxt is not None:
            run = scale_run_to(nxt, norm["key"])
            fb = beat + n_beats - tail
            for j, key in enumerate(run):
                band.glock((fb + 0.5 + j * 0.375) * spb, key + 12, 0.08)
        beat += n_beats


def scale_run_to(target: int, key_pc: int, n: int = 4) -> list[int]:
    """the n notes of the key's major scale that climb to `target` (target last)"""
    out = [target]
    m = target
    while len(out) < n:
        m -= 1
        if (m - key_pc) % 12 in MAJOR:
            out.insert(0, m)
    return out


def render(norm: dict, out_path: Path, url: str | None = None) -> dict:
    """the song as one clip (MP3 with ffmpeg, else WAV): {fingerprint, durationSec, mouths: {singer: timeline}}"""
    spb = beat_sec(norm)
    seconds = total_beats(norm) * spb
    band = Band(seconds)
    play_band(norm, band)
    acc = reverb(band.out, 1.0, 0.10, 7)
    mouths, vox = {}, np.zeros_like(acc)
    for singer in singers_of(norm):
        pcm, phonemes = sing(singer_notes(norm, singer), norm["singers"][singer], url)
        mouths[singer] = sung_mouth(phonemes)
        vox[: len(pcm)] += pcm[: len(vox)]
    n_voices = len(mouths)
    vox = reverb(vox / max(1.0, math.sqrt(n_voices)), 1.3, 0.16, 11)
    a, b = int(norm["intro"] * spb * SR), int((total_beats(norm) - norm["outro"]) * spb * SR)
    rms = lambda x: float(np.sqrt(np.mean(x[a:b] ** 2))) + 1e-12  # noqa: E731
    mix = acc * (rms(vox) / rms(acc)) * 10 ** (-VOICE_OVER_BAND / 20) + vox
    mix = mix[: int(seconds * SR) + int(0.6 * SR)]  # the last chord rings out a little
    fade = int(0.4 * SR)
    mix[-fade:] *= np.linspace(1, 0, fade)
    mix *= 0.89 / max(1e-9, np.abs(mix).max())
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    wav_path = out_path.with_suffix(".wav")
    with wave.open(str(wav_path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype(np.int16).tobytes())
    if out_path.suffix == ".mp3":
        if not shutil.which("ffmpeg"):
            raise ScoreError("ffmpeg is needed for an MP3 (or ask for a .wav)")
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(wav_path), "-ac", "1",
                        "-codec:a", "libmp3lame", "-b:a", "96k", str(out_path)], check=True)
        wav_path.unlink()
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out_path)],
                                   check=True, capture_output=True, text=True).stdout.strip())
    else:
        dur = len(mix) / SR
    return {"fingerprint": fingerprint(norm), "durationSec": round(dur, 3), "mouths": mouths}


def plain(ja_ruby: str) -> str:
    return re.sub(r"\{([^|{}]*)\|[^{}]*\}", lambda m: m.group(1), ja_ruby)


def sung_line(norm: dict, info: dict, voice: str, audio_url: str, vi: str = "") -> dict:
    """the line that plays the clip: the whole lyric as its words (the transcript), `lyrics` for the caption while it
    plays, `voice`'s mouth, the others' in `chorus`, their singing voices in `singers` (credited)"""
    ly = lyrics(norm)
    if voice not in info["mouths"]:
        raise ScoreError(f"voice '{voice}' does not sing in this song ({', '.join(info['mouths'])})")
    ln: dict[str, Any] = {
        "voice": voice,
        "speakerLabel": f"{norm['names'].get(voice, voice)} ♪" if len(info["mouths"]) == 1 else "みんな ♪",
        "speakerId": norm["singers"][voice],
        "jaPlain": "".join(plain(str(x["jaRuby"])).replace("　", "").replace(" ", "") for x in ly[1:]),
        "jaRuby": "　".join(str(x["jaRuby"]) for x in ly[1:]),
        "vi": vi or "♪ " + " / ".join(p["vi"] for p in norm["phrases"][:2]) + (" …" if len(norm["phrases"]) > 2 else "") + " ♪",
        "lyrics": ly,
        "audioUrl": audio_url,
        "durationSec": info["durationSec"],
        "mouth": info["mouths"][voice],
        "sfx": "none",
        "songFingerprint": info["fingerprint"],
    }
    others = {who: m for who, m in info["mouths"].items() if who != voice}
    if others:
        ln["chorus"] = others
        ln["singers"] = {who: norm["singers"][who] for who in others}
    return ln


def summary(norm: dict) -> dict:
    spb = beat_sec(norm)
    return {"id": norm["id"], "seconds": round(total_beats(norm) * spb + 0.6, 2), "bpm": norm["bpm"],
            "bars": int(total_beats(norm) // 4), "phrases": len(norm["phrases"]), "singers": singers_of(norm),
            "fingerprint": fingerprint(norm),
            "lyrics": [{"at": x["at"], "who": x.get("speakerLabel", ""), "jaRuby": x["jaRuby"]} for x in lyrics(norm)]}


def check(score: dict | str) -> dict:
    """everything about a score without singing it: errors (it cannot be sung), warnings, and when it can, its length,
    bars, singers and the captions' times"""
    try:
        norm, errors, warns = parse_score(score)
    except (ScoreError, ValueError) as exc:
        return {"ok": False, "errors": [str(exc)], "warnings": []}
    out: dict[str, Any] = {"ok": not errors, "errors": errors, "warnings": warns}
    if not errors:
        out["summary"] = summary(norm)
    return out
