"""Mouth timelines from VOICEVOX audio queries (pure, no engine)."""

from lipsync import lip_timing, mora_marks, mora_string, mouth_marks, mouth_string, parse_mouth


def _query(**kw):
    q = {
        "accent_phrases": [
            {"moras": [
                {"text": "マ", "consonant": "m", "consonant_length": 0.05, "vowel": "a", "vowel_length": 0.10},
                {"text": "ス", "consonant": "s", "consonant_length": 0.06, "vowel": "U", "vowel_length": 0.05},
                {"text": "ン", "consonant": None, "consonant_length": None, "vowel": "N", "vowel_length": 0.08},
            ], "pause_mora": {"text": "、", "vowel": "pau", "vowel_length": 0.2}},
            {"moras": [
                {"text": "オ", "consonant": None, "consonant_length": None, "vowel": "o", "vowel_length": 0.12},
                {"text": "イ", "consonant": None, "consonant_length": None, "vowel": "i", "vowel_length": 0.1},
            ], "pause_mora": None},
        ],
        "speedScale": 1.0, "pauseLengthScale": 1.0, "prePhonemeLength": 0.1, "postPhonemeLength": 0.1,
    }
    q.update(kw)
    return q


def test_marks_follow_the_moras_and_close_on_lips_pauses_and_devoiced_vowels() -> None:
    marks = mouth_marks(_query())
    shapes = [s for _, s in marks]
    assert shapes == ["n", "a", "n", "o", "i", "n"]  # m closes, devoiced U + ン + pause stay closed
    assert marks[1] == (0.15, "a")  # 0.1 lead-in + 0.05 of "m"
    assert marks[3][0] == 0.64  # after ス, ン and the 0.2 s pause


def test_real_duration_rescales_and_speed_scale_is_the_fallback() -> None:
    total = 0.1 + 0.05 + 0.1 + 0.06 + 0.05 + 0.08 + 0.2 + 0.12 + 0.1 + 0.1
    doubled = dict(mouth_marks(_query(), duration=total * 2))
    assert abs(min(t for t, s in doubled.items() if s == "o") - 1.28) < 0.01
    fast = mouth_marks(_query(speedScale=2.0))
    assert fast[1] == (0.075, "a")


def test_mora_onsets_start_at_each_consonant_skip_pauses_and_share_the_clip_scale() -> None:
    marks = mora_marks(_query())
    assert [k for _, k in marks] == ["マ", "ス", "ン", "オ", "イ"]
    # マ at the lead-in (its m starts there), ス after マ, オ after the 0.2 s pause
    assert [t for t, _ in marks] == [0.1, 0.25, 0.36, 0.64, 0.76]
    # the same instants as the mouth: オ opens the mouth when its mora starts
    assert dict((s, t) for t, s in mouth_marks(_query()))["o"] == marks[3][0]
    total = 0.1 + 0.05 + 0.1 + 0.06 + 0.05 + 0.08 + 0.2 + 0.12 + 0.1 + 0.1
    assert mora_marks(_query(), duration=total * 2)[3][0] == 1.28
    assert mora_string(_query()) == "0.10:マ 0.25:ス 0.36:ン 0.64:オ 0.76:イ"
    assert set(lip_timing(_query())) == {"mouth", "moras"}


def test_string_round_trip() -> None:
    s = mouth_string(_query())
    assert s.startswith("0.00:n 0.15:a")
    assert parse_mouth(s)[1] == (0.15, "a")


# ------------------------------------------------------------------ any audio: Rhubarb or loudness
import json
import math
import os
import stat
import struct
import wave
from pathlib import Path

import pytest

from lipsync import fill_story_mouths, mouth_from_audio, mouth_from_levels, mouth_from_rhubarb


def _wav(path: Path, parts: list[tuple[float, float]], rate: int = 16000) -> Path:
    """parts: (seconds, amplitude 0..1) of a 220 Hz tone; amplitude 0 = silence."""
    frames = bytearray()
    n = 0
    for sec, amp in parts:
        for _ in range(int(sec * rate)):
            frames += struct.pack("<h", int(amp * 30000 * math.sin(2 * math.pi * 220 * n / rate)))
            n += 1
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))
    return path


def test_loudness_opens_on_syllables_and_closes_in_pauses(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("RHUBARB_BIN", raising=False)
    wav = _wav(tmp_path / "v.wav", [(0.2, 0), (0.3, 0.8), (0.25, 0), (0.3, 0.8), (0.3, 0)])
    res = mouth_from_audio(wav)
    assert res["method"] == "loudness" and abs(res["durationSec"] - 1.35) < 0.02
    marks = [(float(t), s) for t, s in (m.split(":") for m in res["mouth"].split())]
    open_at = [t for t, s in marks if s != "n"]
    shut_at = [t for t, s in marks if s == "n"]
    assert open_at and abs(open_at[0] - 0.2) < 0.03          # opens when the voice starts
    assert any(abs(t - 0.5) < 0.03 for t in shut_at)          # shuts in the pause
    assert any(abs(t - 0.75) < 0.03 for t in open_at)         # second syllable
    assert marks[-1][1] == "n" and abs(marks[-1][0] - 1.05) < 0.03


def test_levels_never_flicker_shorter_than_the_hold() -> None:
    levels = [0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0] * 10  # a 10 ms buzz
    marks = mouth_from_levels(levels)
    gaps = [b[0] - a[0] for a, b in zip(marks[1:], marks[2:])]
    assert all(g >= 0.05 - 1e-9 for g in gaps), marks


def test_rhubarb_shapes_map_to_ours_and_its_binary_is_used(tmp_path: Path) -> None:
    cues = {"mouthCues": [{"start": 0.0, "end": 0.12, "value": "X"}, {"start": 0.12, "end": 0.3, "value": "D"},
                          {"start": 0.3, "end": 0.42, "value": "A"}, {"start": 0.42, "end": 0.6, "value": "E"},
                          {"start": 0.6, "end": 0.7, "value": "F"}]}
    assert mouth_from_rhubarb(cues) == [(0.0, "n"), (0.12, "a"), (0.3, "n"), (0.42, "o"), (0.6, "u"), (0.7, "n")]
    fake = tmp_path / "rhubarb"
    log = tmp_path / "args.txt"
    fake.write_text(f"#!/bin/sh\necho \"$@\" > {log}\necho '{json.dumps(cues)}'\n")
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    wav = _wav(tmp_path / "v.wav", [(0.7, 0.5)])
    res = mouth_from_audio(wav, text="こんばんは", rhubarb_bin=str(fake))
    assert res["method"] == "rhubarb" and res["mouth"] == "0.00:n 0.12:a 0.30:n 0.42:o 0.60:u 0.70:n"
    args = log.read_text()
    assert "--recognizer phonetic" in args and "-d " in args and "-f json" in args


def test_fill_story_mouths_only_where_missing_and_keeps_the_indent(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("RHUBARB_BIN", raising=False)
    (tmp_path / "audio").mkdir()
    _wav(tmp_path / "audio" / "rec.wav", [(0.1, 0), (0.3, 0.8), (0.1, 0)])
    story = {"id": "x", "scenes": [{"lines": [
        {"id": "a", "audioUrl": "/stories/x/audio/rec.wav", "jaPlain": "はい"},
        {"id": "b", "audioUrl": "/stories/x/audio/vv.mp3", "mouth": "0.00:n 0.10:a"},
        {"id": "c", "audioUrl": "/stories/x/audio/gone.mp3"}],
        "doneLine": {"id": "d", "audioUrl": "/stories/x/audio/rec.wav"}}]}
    (tmp_path / "story.json").write_text(json.dumps(story, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    res = fill_story_mouths(tmp_path)
    assert [f["id"] for f in res["filled"]] == ["a", "d"] and res["missingAudio"] == ["/stories/x/audio/gone.mp3"]
    text = (tmp_path / "story.json").read_text(encoding="utf-8")
    assert text.startswith('{\n "id"')
    out = json.loads(text)["scenes"][0]
    assert out["lines"][0]["mouth"].startswith("0.00:n") and out["lines"][1]["mouth"] == "0.00:n 0.10:a"
    assert out["doneLine"]["mouth"]


def test_fill_story_mouths_keeps_a_save_made_while_it_ran(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """タヌ Studio saved story.json while the clips were read (a new title; line b now has another clip): the old code
    wrote back the story it read first. Now the save stays, and only the clip still on its line gets its mouth."""
    import lipsync

    (tmp_path / "audio").mkdir()
    story = {"id": "x", "scenes": [{"lines": [
        {"id": "a", "audioUrl": "/stories/x/audio/a.wav", "ttsHash": "ha"},
        {"id": "b", "audioUrl": "/stories/x/audio/b.wav", "ttsHash": "hb"}]}]}
    (tmp_path / "story.json").write_text(json.dumps(story, indent=1) + "\n", encoding="utf-8")
    for n in ("a", "b"):
        (tmp_path / "audio" / f"{n}.wav").write_bytes(b"RIFF")
    calls = []

    def fake_mouth(audio, text=None, rhubarb_bin=None):
        calls.append(audio.name)
        if len(calls) == 2:  # the Studio saves between the two clips
            saved = json.loads((tmp_path / "story.json").read_text(encoding="utf-8"))
            saved["title"] = "edited"
            saved["scenes"][0]["lines"][1].update(audioUrl="/stories/x/audio/b-new.wav", ttsHash="hb2")
            (tmp_path / "story.json").write_text(json.dumps(saved, indent=1) + "\n", encoding="utf-8")
        return {"mouth": f"0.00:n 0.10:{audio.stem[0]}", "method": "fake"}

    monkeypatch.setattr(lipsync, "mouth_from_audio", fake_mouth)
    res = fill_story_mouths(tmp_path)
    out = json.loads((tmp_path / "story.json").read_text(encoding="utf-8"))
    assert out["title"] == "edited" and res.get("changedMeanwhile") is True
    a, b = out["scenes"][0]["lines"]
    assert a["mouth"] == "0.00:n 0.10:a", "the clip still on its line gets its mouth"
    assert "mouth" not in b and b["audioUrl"].endswith("b-new.wav"), "no mouth of the clip the line no longer plays"


def test_stereo_wav_at_an_odd_rate_needs_no_ffmpeg(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """CI runs pytest before ffmpeg is installed: a PCM WAV is read with the standard library, any rate or channels."""
    monkeypatch.delenv("RHUBARB_BIN", raising=False)
    monkeypatch.setattr("shutil.which", lambda name: None)  # as if ffmpeg were missing
    rate, n = 22050, 0
    frames = bytearray()
    for sec, amp in [(0.3, 0), (0.4, 0.8), (0.3, 0)]:
        for _ in range(int(sec * rate)):
            v = int(amp * 30000 * math.sin(2 * math.pi * 220 * n / rate))
            frames += struct.pack("<hh", v, v)
            n += 1
    path = tmp_path / "stereo.wav"
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))
    res = mouth_from_audio(path)
    marks = [(float(t), s) for t, s in (m.split(":") for m in res["mouth"].split())]
    assert abs(res["durationSec"] - 1.0) < 0.01
    assert abs(next(t for t, s in marks if s != "n") - 0.3) < 0.03
    assert marks[-1][1] == "n" and abs(marks[-1][0] - 0.7) < 0.03
    mp3 = tmp_path / "x.mp3"
    mp3.write_bytes(b"ID3")
    with pytest.raises(RuntimeError, match="ffmpeg is needed"):
        mouth_from_audio(mp3)
