"""Mouth timelines from VOICEVOX audio queries (pure, no engine)."""

from lipsync import mouth_marks, mouth_string, parse_mouth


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


def test_string_round_trip() -> None:
    s = mouth_string(_query())
    assert s.startswith("0.00:n 0.15:a")
    assert parse_mouth(s)[1] == (0.15, "a")
