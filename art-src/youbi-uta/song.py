#!/usr/bin/env python3
"""「ようびの うた」 — an original song (melody, lyrics, accompaniment written here), sung by VOICEVOX.

    cd mcp-server && uv run python ../art-src/youbi-uta/song.py      # render both versions (needs the engine)

Two versions of one score, each ONE clip (voices + band mixed), so the lesson plays a song as one line and its
lyrics follow the clip (`line.lyrics`), whatever the player's line gaps are:

  * song_a     — verse A (the seven days), ピヨ alone: she teaches the song;
  * song_full  — verse A by everyone, then the chorus: タヌ, ダイフク, ピヨ a part each, everyone on the last one.

How it sings: the score is notes of (lyric, MIDI key, beats); VOICEVOX's song API makes the pitch and the phoneme
timing from the notes (`/sing_frame_audio_query` with the teacher style 6000, 波音リツ) and a singer's voice
sings them (`/frame_synthesis` with the singer's style: ずんだもん 3003, 春日部つむぎ 3008, もち子さん のんびり 3080 —
the singing styles of the voices these mascots speak with). Each singer is rendered alone with rests where the
others sing, so each has its own mouth timeline (from the phonemes: the mascots' `chorus` lip sync).

The band is synthesized here with numpy (no samples): oom-pah bass, ukulele-like strums on the off-beats, a
glockenspiel doubling the tune softly, kick / clap / shaker, a little room. Everything is deterministic (seeded
noise), so a render is the same file every time; `song.json` (next to this file) stores the timings, and a build
reuses the MP3s while the score and this code are unchanged (`fingerprint`).

Key of C, 4/4, 120 BPM. A long syllable is one held note: ようび is sung よ-(held)-び, the う of
うたおう / たべよう is the held お / よ, as Japanese songs sing them. っ is a note sung as a stop (cl).
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import subprocess
import sys
import urllib.request
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SID = "youbi-uta"
AUDIO = ROOT / "web" / "public" / "stories" / SID / "audio"
STATE = HERE / "song.json"
URL = "http://127.0.0.1:50021"

BPM = 120
BEAT = 60 / BPM
FPS = 24000 / 256  # VOICEVOX song frames per second
SR = 48000
TEACHER = 6000  # 波音リツ: the style that turns notes into pitch + phoneme timing
SINGERS = {"tanu": 3003, "piyo": 3008, "daifuku": 3080}
NAMES = {"tanu": "タヌ", "piyo": "ピヨ", "daifuku": "ダイフク"}

R = None  # a rest
# Each phrase: (who sings it, caption with furigana, Vietnamese, telop over the stage, notes (lyric, key, beats))
# A phrase is 2 bars (8 beats). "all" = everyone.
VERSE = [
    ("all", "{月曜日|げつようび}　{火曜日|かようび}", "Thứ Hai, thứ Ba",
     {"text": "{月|げつ}・{火|か}", "sub": "Thứ Hai · Thứ Ba"},
     [("げ", 64, .5), ("つ", 64, .5), ("よ", 67, 1), ("び", 64, 1), ("", R, 1),
      ("か", 65, 1), ("よ", 69, 1), ("び", 67, 1), ("", R, 1)]),
    ("all", "{水曜日|すいようび}　{木曜日|もくようび}", "Thứ Tư, thứ Năm",
     {"text": "{水|すい}・{木|もく}", "sub": "Thứ Tư · Thứ Năm"},
     [("す", 64, .5), ("い", 64, .5), ("よ", 67, 1), ("び", 64, 1), ("", R, 1),
      ("も", 65, .5), ("く", 65, .5), ("よ", 69, 1), ("び", 67, 1), ("", R, 1)]),
    ("all", "{金曜日|きんようび}　{土曜日|どようび}", "Thứ Sáu, thứ Bảy",
     {"text": "{金|きん}・{土|ど}", "sub": "Thứ Sáu · Thứ Bảy"},
     [("き", 69, .5), ("ん", 69, .5), ("よ", 72, 1), ("び", 69, 1), ("", R, 1),
      ("ど", 65, 1), ("よ", 69, 1), ("び", 67, 1), ("", R, 1)]),
    ("all", "{日曜日|にちようび}　また {月曜日|げつようび}", "Chủ nhật, rồi lại thứ Hai",
     {"text": "{日|にち}　→　{月|げつ}", "sub": "Chủ nhật → lại thứ Hai"},
     [("に", 64, .5), ("ち", 64, .5), ("よ", 67, 1), ("び", 72, 1), ("ま", 69, .5), ("た", 71, .5),
      ("げ", 72, .5), ("つ", 74, .5), ("よ", 71, 1), ("び", 72, 2)]),
]
CHORUS = [
    ("tanu", "{土曜日|どようび}は おまつり", "Thứ Bảy là lễ hội",
     {"text": "{土曜日|どようび}は おまつり！", "sub": "Thứ Bảy là lễ hội!", "color": "gold"},
     [("ど", 72, .5), ("よ", 72, 1), ("び", 69, .5), ("は", 67, 1), ("", R, 1),
      ("お", 67, .5), ("ま", 69, .5), ("つ", 71, 1), ("り", 72, 1), ("", R, 1)]),
    ("daifuku", "おもちも {食|た}べよう", "Ăn cả bánh mochi nữa nào",
     {"text": "おもちも {食|た}べよう", "sub": "Ăn cả bánh mochi nữa nào", "color": "gold"},
     [("お", 72, .5), ("も", 72, .5), ("ち", 74, .5), ("も", 72, .5), ("た", 69, 1), ("べ", 65, 1),
      ("よ", 67, 2), ("", R, 2)]),
    ("piyo", "{一週間|いっしゅうかん}は {七日|なのか}", "Một tuần có bảy ngày",
     {"text": "{一週間|いっしゅうかん}は {七日|なのか}", "sub": "Một tuần = 7 ngày", "color": "gold"},
     [("い", 64, .5), ("っ", 64, .5), ("しゅ", 67, 1), ("か", 67, .5), ("ん", 67, .5), ("は", 69, 1),
      ("な", 65, 1), ("の", 69, 1), ("か", 67, 1), ("", R, 1)]),
    ("all", "みんなで うたおう　ラララ", "Cả nhà cùng hát nào, la la la",
     {"text": "みんなで うたおう ♪", "sub": "Cả nhà cùng hát nào!", "color": "gold"},
     [("み", 69, .5), ("ん", 69, .5), ("な", 72, .5), ("で", 72, .5), ("う", 71, .5), ("た", 72, .5), ("お", 74, 1),
      ("ら", 74, .5), ("ら", 71, .5), ("ら", 72, 2), ("", R, 1)]),
]
INTRO_BEATS = 4  # one bar of band before the voices (VOICEVOX also wants a rest first)
OUTRO_BEATS = 4

# chords per bar: (beat in the bar, root MIDI, chord tones as MIDI) — the intro bar, verse bars 1-8, chorus 9-16, outro
C, F, G, Am, Em, Dm, G7 = ((48, (60, 64, 67)), (41, (60, 65, 69)), (43, (59, 62, 67)), (45, (60, 64, 69)),
                           (40, (59, 64, 67)), (38, (57, 62, 65)), (43, (59, 62, 65, 67)))
INTRO_CHORDS = [[(0, C), (2, G7)]]
VERSE_CHORDS = [[(0, C)], [(0, F), (2, G)], [(0, C)], [(0, F), (2, G)],
                [(0, Am)], [(0, F), (2, G)], [(0, C), (2, Am), (3, G)], [(0, G), (2, C)]]
CHORUS_CHORDS = [[(0, F)], [(0, G), (2, C)], [(0, F)], [(0, G)],
                 [(0, Em), (2, Am)], [(0, Dm), (2, G)], [(0, F), (2, G)], [(0, C)]]
OUTRO_CHORDS = [[(0, C)]]

VERSIONS = {
    # who sings what: "all" phrases go to `everyone`
    "song_a": {"phrases": VERSE, "chords": INTRO_CHORDS + VERSE_CHORDS + OUTRO_CHORDS, "everyone": ["piyo"]},
    "song_full": {"phrases": VERSE + CHORUS, "chords": INTRO_CHORDS + VERSE_CHORDS + CHORUS_CHORDS + OUTRO_CHORDS,
                  "everyone": ["tanu", "piyo", "daifuku"]},
}
CODE_VERSION = 5
VOICE_OVER_BAND = 7.0  # bump when the band or the mix changes (a new render)


def fingerprint(name: str) -> str:
    v = VERSIONS[name]
    blob = json.dumps({"v": CODE_VERSION, "bpm": BPM, "sr": SR, "teacher": TEACHER, "singers": SINGERS,
                       "phrases": v["phrases"], "chords": v["chords"], "everyone": v["everyone"]}, ensure_ascii=False)
    return hashlib.sha256(blob.encode()).hexdigest()[:16]


def singers_of(name: str) -> list[str]:
    v = VERSIONS[name]
    out: list[str] = []
    for who, *_ in v["phrases"]:
        for s in (v["everyone"] if who == "all" else [who]):
            if s not in out:
                out.append(s)
    return out


def phrase_starts(name: str) -> list[float]:
    """beat where each phrase starts (the intro first)"""
    t, out = float(INTRO_BEATS), []
    for *_, notes in VERSIONS[name]["phrases"]:
        out.append(t)
        t += sum(b for _, _, b in notes)
    return out


def total_beats(name: str) -> float:
    return INTRO_BEATS + sum(sum(b for _, _, b in p[-1]) for p in VERSIONS[name]["phrases"]) + OUTRO_BEATS


# ---------------------------------------------------------------- voices (VOICEVOX)

def _post(path: str, body: dict) -> bytes:
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


def singer_notes(name: str, singer: str) -> list[dict]:
    """the whole score for one singer: its phrases sung, the others' phrases rests (frame lengths on the beat grid)"""
    v = VERSIONS[name]
    seq: list[tuple[str, int | None, float]] = [("", R, INTRO_BEATS)]
    for who, _ja, _vi, _telop, notes in v["phrases"]:
        sings = singer in (v["everyone"] if who == "all" else [who])
        seq += notes if sings else [("", R, sum(b for _, _, b in notes))]
    seq.append(("", R, OUTRO_BEATS))
    # merge neighbouring rests; frame lengths from the cumulative beat (no rounding drift)
    merged: list[list] = []
    for lyr, key, b in seq:
        if key is None and merged and merged[-1][1] is None:
            merged[-1][2] += b
        else:
            merged.append([lyr if key is not None else "", key, b])
    out, beat = [], 0.0
    for lyr, key, b in merged:
        f0 = round(beat * BEAT * FPS)
        beat += b
        out.append({"key": key, "frame_length": round(beat * BEAT * FPS) - f0, "lyric": lyr})
    return out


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
            for i in range(pos + scoop_frames, pos + L):
                if f0[i] > 0:
                    dev = 12 * math.log2(f0[i] / target)
                    f0[i] = target * 2 ** (hold * math.tanh(dev / hold) / 12)
        pos += L
    return {**query, "f0": f0}


def sing(notes: list[dict], singer_style: int) -> tuple[np.ndarray, list[dict]]:
    query = in_tune(json.loads(_post(f"/sing_frame_audio_query?speaker={TEACHER}", {"notes": notes})), notes)
    query["outputSamplingRate"] = SR
    query["volumeScale"] = 1.0
    wav = _post(f"/frame_synthesis?speaker={singer_style}", query)
    with wave.open(io.BytesIO(wav)) as w:
        assert w.getframerate() == SR, w.getframerate()
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return pcm, query["phonemes"]


BILABIAL = {"m", "my", "b", "by", "p", "py"}


def sung_mouth(phonemes: list[dict]) -> str:
    """mora timeline ("0.10:a 0.24:i …", lipsync.py's format) from a song query's phonemes"""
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


# ---------------------------------------------------------------- the band (numpy, deterministic)

def midi_hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


class Band:
    def __init__(self, seconds: float):
        self.out = np.zeros(int(seconds * SR) + SR, dtype=np.float64)
        self.rng = np.random.default_rng(20260606)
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

    def strum(self, t0: float, notes: tuple[int, ...], amp: float) -> None:
        for k, n in enumerate(notes):
            self.pluck(t0 + k * 0.012, n, amp * (0.8 + 0.1 * k), dur=0.9)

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


def play_band(name: str, band: Band) -> None:
    v = VERSIONS[name]
    bars = v["chords"]
    tune: list[tuple[float, int, float]] = []  # (beat, key, beats) of the sung melody
    beat = float(INTRO_BEATS)
    for *_, notes in v["phrases"]:
        for lyr, key, b in notes:
            if key is not None and lyr != "っ":
                tune.append((beat, key, b))
            beat += b
    end_beat = total_beats(name)
    for bi, bar in enumerate(bars):
        b0 = bi * 4
        last = bi == len(bars) - 1
        for ci, (cb, (root, tones)) in enumerate(bar):
            span = (bar[ci + 1][0] if ci + 1 < len(bar) else 4) - cb
            at = b0 + cb
            if last:  # the ending: one ringing chord
                t_end = at * BEAT
                band.bass(t_end, root, 0.30, dur=1.6)
                band.strum(t_end, tones + (tones[0] + 12,), 0.16)
                band.glock(t_end + 0.02, tones[0] + 24, 0.10)
                band.kick(t_end, 0.4)
                continue
            # oom-pah: the root on the chord's downbeat, the fifth two beats later; strums on the off-beats
            band.bass(at * BEAT, root, 0.30)
            if span >= 3:
                band.bass((at + 2) * BEAT, root + 7, 0.24)
            for k in range(int(span)):
                bb = at + k
                if bb % 2 == 1:
                    band.strum(bb * BEAT, tones, 0.11)
                band.strum((bb + 0.5) * BEAT, tones, 0.05)
    for bb in range(int(end_beat - OUTRO_BEATS)):
        if bb % 2 == 0:
            band.kick(bb * BEAT, 0.35)
        else:
            band.clap(bb * BEAT, 0.16 if bb >= INTRO_BEATS else 0.08)
        for h in (0.0, 0.5):
            band.shaker((bb + h) * BEAT, 0.035 if h else 0.025)
    # the intro: the glockenspiel plays the first phrase's tune so the singer finds the key
    first = v["phrases"][0][-1]
    tb = 0.0
    for lyr, key, b in first:
        if tb >= INTRO_BEATS:
            break
        if key is not None:
            band.glock(tb * BEAT, key + 12, 0.16)
        tb += b
    # under the singing: the tune an octave up, soft (it helps a learner hear the notes)
    for b, key, _ in tune:
        band.glock(b * BEAT, key + 12, 0.06)
    # a long rest at a phrase's end (the chorus): a glockenspiel run up to the next phrase
    fills = []
    beat = float(INTRO_BEATS)
    for *_, notes in v["phrases"]:
        n_beats = sum(bb for _, _, bb in notes)
        tail = 0.0
        for lyr, key, bb in reversed(notes):
            if key is not None:
                break
            tail += bb
        if tail >= 2:
            fills.append(beat + n_beats - tail)
        beat += n_beats
    for fb in fills:
        for k, key in enumerate((67, 69, 71, 72)):
            band.glock((fb + 0.5 + k * 0.375) * BEAT, key + 12, 0.08)


def render(name: str) -> dict:
    """render one version: MP3 + what the lesson needs (duration, lyrics, mouths per singer)"""
    seconds = total_beats(name) * BEAT
    band = Band(seconds)
    play_band(name, band)
    acc = reverb(band.out, 1.0, 0.10, 7)
    mouths, vox = {}, np.zeros_like(acc)
    for singer in singers_of(name):
        pcm, phonemes = sing(singer_notes(name, singer), SINGERS[singer])
        mouths[singer] = sung_mouth(phonemes)
        vox[: len(pcm)] += pcm[: len(vox)]
    n_voices = len(singers_of(name))
    vox = reverb(vox / max(1.0, math.sqrt(n_voices)), 1.3, 0.16, 11)
    # a song to learn the words from: the band sits VOICE_OVER_BAND dB under the voices while they sing
    a, b = int(INTRO_BEATS * BEAT * SR), int((total_beats(name) - OUTRO_BEATS) * BEAT * SR)
    rms = lambda x: float(np.sqrt(np.mean(x[a:b] ** 2))) + 1e-12  # noqa: E731
    mix = acc * (rms(vox) / rms(acc)) * 10 ** (-VOICE_OVER_BAND / 20) + vox
    end = int(seconds * SR) + int(0.6 * SR)  # the last chord rings out a little
    mix = mix[:end]
    fade = int(0.4 * SR)
    mix[-fade:] *= np.linspace(1, 0, fade)
    mix *= 0.89 / max(1e-9, np.abs(mix).max())
    AUDIO.mkdir(parents=True, exist_ok=True)
    wav_path = AUDIO / f"{name}.wav"
    with wave.open(str(wav_path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype(np.int16).tobytes())
    mp3 = AUDIO / f"{name}.mp3"
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(wav_path), "-ac", "1",
                    "-codec:a", "libmp3lame", "-b:a", "96k", str(mp3)], check=True)
    wav_path.unlink()
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp3)],
                               check=True, capture_output=True, text=True).stdout.strip())
    return {"fingerprint": fingerprint(name), "durationSec": round(dur, 3), "mouths": mouths}


def lyrics(name: str) -> list[dict]:
    """captions timed on the clip: the title over the intro, then each phrase a little before it is sung"""
    v = VERSIONS[name]
    out = [{"at": 0.0, "jaRuby": "♪ {曜日|ようび}の うた ♪", "vi": "♪ Bài hát các thứ trong tuần ♪"}]
    for (who, ja, vi, telop, _notes), b in zip(v["phrases"], phrase_starts(name)):
        ly = {"at": round(max(0.0, b * BEAT - 0.35), 2), "jaRuby": ja, "vi": vi, "telop": telop}
        singers = v["everyone"] if who == "all" else [who]
        ly["speakerLabel"] = "・".join(NAMES[s] for s in singers) if len(singers) < 3 else "みんな"
        out.append(ly)
    return out


def ensure(name: str, force: bool = False) -> dict:
    """the version's MP3 and metadata: reused while the score and the band are unchanged, rendered otherwise"""
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}
    have = state.get(name)
    if not force and have and have.get("fingerprint") == fingerprint(name) and (AUDIO / f"{name}.mp3").exists():
        return have
    print(f"rendering {name} (VOICEVOX singing: {', '.join(singers_of(name))}) …")
    state[name] = render(name)
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return state[name]


if __name__ == "__main__":
    for nm in VERSIONS:
        info = ensure(nm, force="--force" in sys.argv[1:])
        print(nm, info["durationSec"], "s,", ", ".join(info["mouths"]))
