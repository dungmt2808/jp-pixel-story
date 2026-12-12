"""song_maker.py, the song maker any lesson (and an AI agent through song_check / lesson_song) uses: a score is checked
before VOICEVOX ever sings it — whole bars, one mora a note, the notes singing the caption's words (a held long vowel,
the particle は sung わ), chords that exist — and its parts, captions and fingerprint are what the clip is made of."""

from __future__ import annotations

import numpy as np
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
    assert ln["lyrics"] == ly and ln["mouth"] == "0.00:n 2.07:o" and "moras" not in ln
    assert sm.sung_line(norm, {**info, "moras": "2.07 2.30"}, "tanu", "/x.mp3")["moras"] == "2.07 2.30"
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
    # the same vowel again inside a word is long too: とお held on と, おかあさん → お-か-さ-ん; sung as its own note too
    r, _ = sm.reading_morae("ここのつ とお いただきます")
    assert sm.compare_reading(list("ここのつといただきます"), r) == (True, [])
    assert sm.compare_reading(list("ここのつとおいただきます"), r) == (True, [])
    r, _ = sm.reading_morae("{お母|おかあ}さん {大|おお}きい")
    assert sm.compare_reading(list("おかさんおきい"), r) == (True, [])
    # ... but not across a space: a word that starts with the vowel is sung (はな あめ ≠ は-な-め)
    r, _ = sm.reading_morae("はな あめ")
    assert sm.compare_reading(list("はなめ"), r)[0] is False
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


def test_sung_moras_start_at_each_consonant_and_merge_across_singers() -> None:
    f = sm.FPS
    ph = [{"phoneme": "pau", "frame_length": round(0.5 * f)}, {"phoneme": "m", "frame_length": round(0.1 * f)},
          {"phoneme": "a", "frame_length": round(0.4 * f)}, {"phoneme": "N", "frame_length": round(0.2 * f)},
          {"phoneme": "pau", "frame_length": round(0.3 * f)}, {"phoneme": "o", "frame_length": round(0.2 * f)},
          {"phoneme": "cl", "frame_length": round(0.1 * f)}, {"phoneme": "t", "frame_length": round(0.05 * f)},
          {"phoneme": "e", "frame_length": round(0.3 * f)}]
    got = sm.sung_moras(ph)
    # ま at its m, ん, (rest), お, っ, て at its t
    assert [round(t, 1) for t in got] == [0.5, 1.0, 1.5, 1.7, 1.8]
    assert sm.merged_moras([[0.5, 1.0], [0.51, 2.0], [1.5]]) == "0.50 1.00 1.50 2.00"


# ------------------------------------------------------------------ more than a 4/4 song in a major key with a ukulele
WALTZ = {
    "id": "tsuki", "bpm": 132, "time": "3/4", "key": "Am", "band": "piano",
    "title": {"jaRuby": "♪ おつきさま ♪", "vi": "♪ Ông trăng ♪"},
    "singers": {"tanu": 3003, "piyo": 3008},
    "phrases": [
        {"who": "tanu", "jaRuby": "まるい まるい", "vi": "Tròn ơi là tròn",
         "notes": "ま:A4 る:C5 い:B4 ま:A4:2 る:E4 い:E4:3 _:3", "chords": "Am | Am | E7 | Am"},
        {"who": "tanu", "jaRuby": "おつきさま", "vi": "Ông trăng ơi", "harmony": {"who": "piyo", "third": "below"},
         "notes": "お:C5 つ:B4 き:A4 さ:B4:2 ま:A4:4 _:3", "chords": "F | E7 | Am | Dm E7"},
    ],
}


def test_a_waltz_in_a_minor_key() -> None:
    """time 3/4: bars of 3 beats (its chords split 2 + 1), two bars of intro and outro, the tonic of A minor opening and
    closing the song; the runs and the harmony's thirds in the key's own scale"""
    assert sm.split_bar(["Dm", "E7"], 3) == [(0.0, "Dm"), (2.0, "E7")]
    assert sm.split_bar(["C", "F", "G"], 3) == [(0.0, "C"), (1.0, "F"), (2.0, "G")]
    with pytest.raises(ValueError, match="1 to 3 chords"):
        sm.split_bar(["C", "F", "G", "C"], 3)
    rep = sm.check(WALTZ)
    assert rep["ok"] and rep["warnings"] == [], rep
    assert rep["summary"]["time"] == "3/4" and rep["summary"]["key"] == "Am" and rep["summary"]["bars"] == 2 + 8 + 1
    norm = sm.load(WALTZ)
    assert norm["intro"] == 6 and norm["outro"] == 3 and norm["introBars"] == [[(0.0, "Am")], [(0.0, "Am")]] and norm["outroChord"] == "Am"
    assert sm.scale_run_to(69, 9, scale=sm.scale_of(norm)) == [64, 65, 67, 69]  # E F G A: natural minor
    assert sm.scale_run_to(69, 9) == [64, 66, 68, 69], "the major scale's run is F# G#"
    # a phrase of 4/4 bars is not a waltz phrase
    bad = sm.check({**WALTZ, "phrases": [{**WALTZ["phrases"][0], "notes": "ま:A4:4 _:4"}]})
    assert any("whole bars of 3 beats" in e for e in bad["errors"]) and any("2 bar(s) of chords" not in e for e in bad["errors"])
    assert any("1 to 3 chords" in e for e in sm.check({**WALTZ, "introChords": "Am Dm E7 Am"})["errors"])
    assert any("whole bars of band" in e for e in sm.check({**WALTZ, "intro": 4})["errors"])
    # a long outro: the ending chord rings over all of it (no silent bar: test_every_band_plays_both_meters)
    assert sm.check({**WALTZ, "outro": 6})["ok"]
    assert any("time" in e for e in sm.check({**WALTZ, "time": "5/4"})["errors"])
    assert any("a key's name" in e for e in sm.check({**WALTZ, "key": "Amaj"})["errors"])


def test_a_second_part_in_harmony() -> None:
    """a phrase's harmony: another singer sings the tune a third below (in A minor: C5 → A4, B4 → G4, A4 → F4), each
    singer its own part and its own mouth, the caption naming both"""
    norm = sm.load(WALTZ)
    h = norm["phrases"][1]["harmony"]
    assert h["who"] == "piyo" and [n[1] for n in h["notes"] if n[1] is not None] == [69, 67, 65, 67, 65]
    assert [n[0] for n in h["notes"]] == [n[0] for n in norm["phrases"][1]["notes"]], "the same words"
    assert sm.singers_of(norm) == ["tanu", "piyo"]
    piyo = sm.singer_notes(norm, "piyo")
    assert piyo[0]["key"] is None and [n["key"] for n in piyo if n["key"] is not None] == [69, 67, 65, 67, 65]
    tanu = [n["key"] for n in sm.singer_notes(norm, "tanu") if n["key"] is not None]
    assert tanu[-5:] == [72, 71, 69, 71, 69]
    assert [x.get("speakerLabel") for x in sm.lyrics(norm)][1:] == ["tanu", "tanu・piyo"]
    # a third above in a major key; the diatonic step keeps a note outside the scale's distance
    assert sm.diatonic_shift(60, 0, sm.MAJOR, 2) == 64 and sm.diatonic_shift(64, 0, sm.MAJOR, 2) == 67
    assert sm.diatonic_shift(60, 0, sm.MAJOR, -2) == 57 and sm.diatonic_shift(66, 0, sm.MAJOR, -2) == 62  # F# (D7) → D
    assert sm.diatonic_shift(68, 9, sm.MINOR, -2) == 64 and sm.diatonic_shift(68, 9, sm.MINOR, 2) == 71  # G# (E7) → E, B
    # written out: the same beats as the tune; a long 2nd against it is warned about
    written = {**WALTZ, "phrases": [WALTZ["phrases"][0], {**WALTZ["phrases"][1], "harmony": {
        "who": "piyo", "notes": "お:A4 つ:G4 き:F4 さ:G4:2 ま:B4:4 _:3"}}]}
    rep = sm.check(written)
    assert rep["ok"] and any("a 2nd" in w and "B4" in w for w in rep["warnings"]), rep
    short = {**WALTZ, "phrases": [{**WALTZ["phrases"][1], "harmony": {"who": "piyo", "notes": "お:A4:3"}}]}
    assert any("3 beats against the tune's 12" in e for e in sm.check(short)["errors"])
    for spec, msg in (({"who": "tanu", "third": "below"}, "sings the tune"), ({"who": "neko", "third": "below"}, "one of the singers"),
                      ({"who": "piyo", "third": "sideways"}, "third"), ("piyo", "harmony")):
        bad = {**WALTZ, "phrases": [{**WALTZ["phrases"][1], "harmony": spec}]}
        assert any(msg in e for e in sm.check(bad)["errors"]), (spec, sm.check(bad)["errors"])
    allbad = {**WALTZ, "phrases": [{**WALTZ["phrases"][1], "who": "all", "harmony": {"who": "piyo", "third": "above"}}]}
    assert any("sings the tune" in e for e in sm.check(allbad)["errors"])


def test_new_parts_change_the_fingerprint_old_scores_keep_theirs() -> None:
    base = sm.fingerprint(sm.load(GOOD))
    assert sm.fingerprint(sm.load({**GOOD, "time": "4/4", "key": "C"})) == base, "the defaults written out are the same song"
    assert sm.fingerprint(sm.load({**GOOD, "key": "Am", "introChords": "C", "outroChord": "C"})) != base
    assert sm.fingerprint(sm.load({**GOOD, "band": "piano"})) != base
    harm = {**GOOD, "phrases": [{**GOOD["phrases"][0], "harmony": {"who": "piyo", "third": "below"}}, *GOOD["phrases"][1:]]}
    assert sm.fingerprint(sm.load(harm)) != base


@pytest.mark.parametrize("band", sm.BANDS)
@pytest.mark.parametrize("time", ["4/4", "3/4"])
def test_every_band_plays_both_meters(band: str, time: str) -> None:
    """the band alone (no VOICEVOX): sound in every bar, nothing clipped or broken, the same samples every time"""
    score = {**WALTZ, "outro": 6} if time == "3/4" else {**GOOD, "phrases": GOOD["phrases"][:2]}  # a two-bar ending too
    norm = sm.load({**score, "band": band})
    seconds = sm.total_beats(norm) * sm.beat_sec(norm)
    out = []
    for _ in range(2):
        b = sm.Band(seconds)
        sm.play_band(norm, b)
        out.append(b.out)
    assert np.array_equal(out[0], out[1])
    x = out[0]
    assert np.isfinite(x).all() and 0.05 < np.abs(x).max() < 4
    bar = sm.beat_sec(norm) * norm["bpb"]
    for k in range(int(seconds / bar)):
        seg = x[int(k * bar * sm.SR): int((k + 1) * bar * sm.SR)]
        assert np.sqrt(np.mean(seg ** 2)) > 0.005, f"{band} {time}: bar {k} is silent"


def test_the_pitch_report_hears_a_note_sung_off() -> None:
    """render's pitch check on a singer's take: a take on the notes passes; a note sung 70 cents sharp is named"""
    norm = sm.load(WALTZ)
    notes = sm.singer_notes(norm, "tanu")

    def take(detune: dict[int, float]) -> np.ndarray:
        f, k = [], 0
        for i, n in enumerate(notes):
            hz = sm.midi_hz(n["key"] + detune.get(i, 0) / 100) if n["key"] is not None else 0.0
            f += [hz] * round(n["frame_length"] * sm.SR / sm.FPS)
        f = np.array(f)
        ph = 2 * np.pi * np.cumsum(f) / sm.SR
        return (0.3 * (np.sin(ph) + 0.4 * np.sin(2 * ph)) * (f > 0)).astype(np.float32)

    good = sm.pitch_report(norm, {"tanu": (take({}), notes)})
    assert good["ok"] and good["checked"] >= 8 and all(abs(p["medianCents"]) < 5 for p in good["phrases"]), good
    held = next(i for i, n in enumerate(notes) if n["key"] is not None and n["frame_length"] > 2 * sm.FPS * 60 / 132)
    sharp = sm.pitch_report(norm, {"tanu": (take({held: 70}), notes)})
    assert not sharp["ok"] and len(sharp["off"]) == 1 and "+7" in sharp["off"][0] and sm.name_of(notes[held]["key"]) in sharp["off"][0], sharp
