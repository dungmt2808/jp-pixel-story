"""song_maker.py, the song maker any lesson (and an AI agent through song_check / lesson_song) uses: a score is checked
before VOICEVOX ever sings it — whole bars, one mora a note, the notes singing the caption's words (a held long vowel,
the particle は sung わ), chords that exist — and its parts, captions and fingerprint are what the clip is made of."""

from __future__ import annotations

import pytest

import song_maker as sm

GOOD = {
    "id": "aisatsu",
    "bpm": 116,
    "title": {"jaRuby": "♪ あいさつの うた ♪", "vi": "♪ Bài hát chào hỏi ♪"},
    "singers": {"tanu": 3003, "piyo": 3008},
    "names": {"tanu": "タヌ", "piyo": "ピヨ"},
    "phrases": [
        {"who": "tanu", "jaRuby": "おはよう おはよう", "vi": "Chào buổi sáng!",
         "notes": "お:C4:.5 は:D4:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _", "chords": "C | C"},
        {"who": "piyo", "jaRuby": "こんにちは みんな", "vi": "Xin chào mọi người!",
         "notes": "こ:G4:.5 ん:G4:.5 に:A4:.5 ち:G4:.5 わ:E4 _ み:F4:.5 ん:E4:.5 な:D4 _:2", "chords": "F | G"},
        {"who": "all", "jaRuby": "{今日|きょう}も いっしょに", "vi": "Hôm nay cũng cùng nhau!",
         "notes": [["きょ", "E4", 1], ["お", "E4", 0.5], ["も", "D4", 0.5], ["", None, 1], ["い", "C4", 0.5], ["っ", "D4", 0.5],
                   ["しょ", "E4", 0.5], ["に", "D4", 0.5], ["", None, 3]], "chords": "F G | C"},
    ],
}


def test_pitches_and_chords() -> None:
    assert sm.pitch_of("C4") == 60 and sm.pitch_of("F#4") == 66 and sm.pitch_of("Bb3") == 58 and sm.pitch_of(64) == 64
    with pytest.raises(ValueError):
        sm.pitch_of("H4")
    # the oom-pah bass in D2…C#3, the strummed tones close round middle C
    assert sm.chord_of("C") == (48, (60, 64, 67))
    assert sm.chord_of("G7") == (43, (59, 62, 65, 67))
    assert sm.chord_of("Am") == (45, (60, 64, 69))
    assert sm.chord_of("Fmaj7")[1] == (60, 64, 65, 69)
    with pytest.raises(ValueError):
        sm.chord_of("Cmaj9")
    assert sm.split_bar(["C", "Am", "G"]) == [(0.0, "C"), (2.0, "Am"), (3.0, "G")]
    assert sm.parse_bars("C | F G") == [[(0.0, "C")], [(0.0, "F"), (2.0, "G")]]
    assert sm.scale_run_to(72, 0) == [67, 69, 71, 72] and sm.scale_run_to(64, 7)[-1] == 64


def test_a_good_score_and_what_it_gives() -> None:
    rep = sm.check(GOOD)
    assert rep["ok"] and rep["errors"] == [] and rep["warnings"] == [], rep
    norm = sm.load(GOOD)
    assert sm.singers_of(norm) == ["tanu", "piyo"]
    assert sm.total_beats(norm) == 4 + 24 + 4 and sm.phrase_starts(norm) == [4, 12, 20]
    # each singer sings the whole song: a rest first, its parts, rests where the other sings, on the frame grid
    total = round(sm.total_beats(norm) * sm.beat_sec(norm) * sm.FPS)
    for who in ("tanu", "piyo"):
        notes = sm.singer_notes(norm, who)
        assert notes[0]["key"] is None and sum(n["frame_length"] for n in notes) == total
        assert all(not (a["key"] is None and b["key"] is None) for a, b in zip(notes, notes[1:]))
    tanu = "".join(n["lyric"] for n in sm.singer_notes(norm, "tanu"))
    assert tanu.startswith("おはよお") and "こんにち" not in tanu and tanu.endswith("きょおもいっしょに")
    ly = sm.lyrics(norm)
    assert ly[0] == {"at": 0.0, "jaRuby": "♪ あいさつの うた ♪", "vi": "♪ Bài hát chào hỏi ♪"}
    assert [x["speakerLabel"] for x in ly[1:]] == ["タヌ", "ピヨ", "タヌ・ピヨ"]
    for x, b in zip(ly[1:], sm.phrase_starts(norm)):
        assert 0 < b * sm.beat_sec(norm) - x["at"] <= 0.355 + 1e-9  # 0.35 s, rounded to 10 ms
    info = {"fingerprint": sm.fingerprint(norm), "durationSec": 17.2, "mouths": {"tanu": "0.00:n 2.07:o", "piyo": "0.00:n 6.21:o"}}
    ln = sm.sung_line(norm, info, "tanu", "/stories/x/audio/l04-abc.mp3")
    assert ln["speakerId"] == 3003 and ln["chorus"] == {"piyo": "0.00:n 6.21:o"} and ln["singers"] == {"piyo": 3008}
    assert ln["speakerLabel"] == "みんな ♪" and ln["jaPlain"] == "おはようおはようこんにちはみんな今日もいっしょに"
    assert ln["lyrics"] == ly and ln["mouth"] == "0.00:n 2.07:o"
    with pytest.raises(sm.ScoreError):
        sm.sung_line(norm, info, "daifuku", "/x.mp3")


def test_the_fingerprint_is_the_sound_not_the_captions() -> None:
    fp = sm.fingerprint(sm.load(GOOD))
    recaptioned = {**GOOD, "title": {"jaRuby": "♪", "vi": "♪"}, "phrases": [{**p, "vi": "khác"} for p in GOOD["phrases"]]}
    assert sm.fingerprint(sm.load(recaptioned)) == fp
    faster = {**GOOD, "bpm": 120}
    other_voice = {**GOOD, "singers": {"tanu": 3001, "piyo": 3008}}
    lullaby = {**GOOD, "band": "lullaby"}
    assert len({fp, sm.fingerprint(sm.load(faster)), sm.fingerprint(sm.load(other_voice)), sm.fingerprint(sm.load(lullaby))}) == 4


@pytest.mark.parametrize("change, message", [
    ({"notes": "お:C4:.5 は:D4:.5 よ:E4:2 お:E4:.5 は:F4:.5 よ:G4:2"}, "6 beats — a phrase is whole bars"),
    ({"notes": "おは:C4:4 よ:E4:4"}, "one mora of kana per note"),
    ({"notes": "お:C4:4 よー:E4:4"}, "never ー"),
    ({"notes": "お:C4:4 よ:C7:4"}, "out of a singer's range"),
    ({"chords": "C"}, "1 bar(s) of chords for 8 beats"),
    ({"chords": "C | X7"}, "chord 'X7'"),
    ({"who": "daifuku"}, "'all' or one of the singers"),
    ({"vi": ""}, ".vi: the Vietnamese caption"),
])
def test_what_cannot_be_sung(change: dict, message: str) -> None:
    bad = {**GOOD, "phrases": [{**GOOD["phrases"][0], **change}, *GOOD["phrases"][1:]]}
    rep = sm.check(bad)
    assert not rep["ok"] and any(message in e for e in rep["errors"]), rep["errors"]
    with pytest.raises(sm.ScoreError):
        sm.load(bad)


def test_score_level_errors() -> None:
    assert any("singing style" in e for e in sm.check({**GOOD, "singers": {"tanu": 3}})["errors"])
    assert any("bpm" in e for e in sm.check({**GOOD, "bpm": 300})["errors"])
    assert any("intro" in e for e in sm.check({**GOOD, "intro": 0})["errors"])
    assert any("band" in e for e in sm.check({**GOOD, "band": "metal"})["errors"])
    assert any("id" in e for e in sm.check({**GOOD, "id": "Bad Id"})["errors"])
    assert not sm.check("not json {")["ok"]


def test_the_notes_sing_the_caption() -> None:
    # a long vowel is held, not sung again: ようび → よ-び, いっしゅうかん → い-っ-しゅ-か-ん, せんせい → せ-ん-せ
    r, _ = sm.reading_morae("{曜日|ようび}　{一週間|いっしゅうかん}　{先生|せんせい}")
    assert sm.compare_reading(list("よびいっ") + ["しゅ"] + list("かんせんせ"), r) == (True, [])
    # the particle は is sung わ: written は in the note, a hint; わ is right
    r, _ = sm.reading_morae("{土曜日|どようび}は おまつり")
    ok, hints = sm.compare_reading(list("どよびはおまつり"), r)
    assert ok and len(hints) == 1 and "sung わ" in hints[0]
    assert sm.compare_reading(list("どよびわおまつり"), r) == (True, [])
    # は inside a word (おはよう, はな) is は
    r, _ = sm.reading_morae("おはよう")
    assert sm.compare_reading(list("おはよ"), r) == (True, [])
    # other words than the caption's: a warning, with both
    bad = {**GOOD, "phrases": [{**GOOD["phrases"][0], "notes": "お:C4:.5 や:D4:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _"}, *GOOD["phrases"][1:]]}
    rep = sm.check(bad)
    assert rep["ok"] and any("the notes sing 「おやよおはよ」" in w for w in rep["warnings"]), rep["warnings"]
    # kanji without furigana cannot be checked
    nofuri = {**GOOD, "phrases": [*GOOD["phrases"][:2], {**GOOD["phrases"][2], "jaRuby": "今日も いっしょに"}]}
    assert any("without furigana" in w for w in sm.check(nofuri)["warnings"])
    assert sm.is_mora("しゅ") and sm.is_mora("ン") and not sm.is_mora("ょ") and not sm.is_mora("か゛") and not sm.is_mora("ー")


def test_singable_warnings() -> None:
    leap = {**GOOD, "phrases": [{**GOOD["phrases"][0], "notes": "お:C4:.5 は:C5:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _"}, *GOOD["phrases"][1:]]}
    assert any("leap of 12" in w for w in sm.check(leap)["warnings"])
    low = {**GOOD, "phrases": [{**GOOD["phrases"][0], "notes": "お:F3:.5 は:D4:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _"}, *GOOD["phrases"][1:]]}
    assert any("outside G3…G5" in w for w in sm.check(low)["warnings"])
    wo = {**GOOD, "phrases": [{**GOOD["phrases"][0], "jaRuby": "おはよう を", "notes": "お:C4:.5 は:D4:.5 よ:E4:2 _ を:E4:.5 は:F4:.5 よ:G4:2 _"}, *GOOD["phrases"][1:]]}
    assert any("sung お" in w for w in sm.check(wo)["warnings"])


def test_the_mouth_follows_the_vowels() -> None:
    f = sm.FPS
    ph = [{"phoneme": "pau", "frame_length": round(0.5 * f)}, {"phoneme": "m", "frame_length": round(0.1 * f)},
          {"phoneme": "a", "frame_length": round(0.4 * f)}, {"phoneme": "N", "frame_length": round(0.2 * f)},
          {"phoneme": "pau", "frame_length": round(0.5 * f)}]
    assert [m.split(":")[1] for m in sm.sung_mouth(ph).split()] == ["n", "a", "n"]
