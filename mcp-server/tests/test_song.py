"""「ようびの うた」 (art-src/youbi-uta/song.py): the score, the parts each singer sings, the mouths and the captions —
and that the committed MP3s are the current score's (a change to the song must be rendered again)."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "art-src" / "youbi-uta"


@pytest.fixture(scope="module")
def song():
    spec = importlib.util.spec_from_file_location("youbi_song", SRC / "song.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_every_phrase_is_two_bars_and_sings_only_what_voicevox_can(song):
    for name, v in song.VERSIONS.items():
        assert len(v["chords"]) == len(v["phrases"]) * 2 + 2, f"{name}: a chord bar for the intro, each bar, the outro"
        for who, ja, vi, telop, notes in v["phrases"]:
            assert sum(b for _, _, b in notes) == 8, f"{name}: {ja}"
            assert who == "all" or who in song.SINGERS
            assert vi and telop["text"] and telop["sub"]
            for lyric, key, _b in notes:
                assert (key is None) == (lyric == ""), "a rest has no lyric, a note always one"
                assert "ー" not in lyric, "the song API has no long-vowel mark: hold the note instead"


def test_each_singer_sings_its_parts_and_rests_through_the_others(song):
    for name in song.VERSIONS:
        total = round(song.total_beats(name) * song.BEAT * song.FPS)
        for singer in song.singers_of(name):
            notes = song.singer_notes(name, singer)
            assert notes[0]["key"] is None, "VOICEVOX wants a rest first"
            assert sum(n["frame_length"] for n in notes) == total, f"{name}/{singer}: every part as long as the song"
            assert all(n["frame_length"] > 0 for n in notes)
            assert all(not (a["key"] is None and b["key"] is None) for a, b in zip(notes, notes[1:])), "rests merged"
    assert song.singers_of("song_a") == ["piyo"]
    assert song.singers_of("song_full") == ["tanu", "piyo", "daifuku"]
    # the chorus: ダイフク's solo is a rest for タヌ and ピヨ, so their mouths stay shut while he sings
    tanu = "".join(n["lyric"] for n in song.singer_notes("song_full", "tanu"))
    daifuku = "".join(n["lyric"] for n in song.singer_notes("song_full", "daifuku"))
    assert "おもちもたべよ" in daifuku and "おもちもたべよ" not in tanu
    assert "どよびわおまつり" in tanu and "どよびわおまつり" not in daifuku, "the particle は is sung わ"


def test_sung_mouth_follows_the_vowels(song):
    f = song.FPS
    ph = [{"phoneme": "pau", "frame_length": round(0.5 * f)}, {"phoneme": "m", "frame_length": round(0.1 * f)},
          {"phoneme": "a", "frame_length": round(0.4 * f)}, {"phoneme": "N", "frame_length": round(0.2 * f)},
          {"phoneme": "t", "frame_length": round(0.05 * f)}, {"phoneme": "o", "frame_length": round(0.3 * f)},
          {"phoneme": "pau", "frame_length": round(0.5 * f)}]
    marks = [m.split(":") for m in song.sung_mouth(ph).split()]
    shapes = [s for _, s in marks]
    assert shapes == ["n", "a", "n", "o", "n"], "closed on rests, ん and lips (m b p); open on each vowel"
    assert marks[1][0] == "0.60", "the vowel opens after the m (closed lips)"
    times = [float(t) for t, _ in marks]
    assert times == sorted(times)


def test_captions_are_timed_on_the_clip(song):
    state = json.loads((SRC / "song.json").read_text(encoding="utf-8"))
    for name in song.VERSIONS:
        ly = song.lyrics(name)
        assert ly[0]["at"] == 0 and len(ly) == len(song.VERSIONS[name]["phrases"]) + 1
        ats = [c["at"] for c in ly]
        assert ats == sorted(ats) and len(set(ats)) == len(ats)
        assert ats[-1] < state[name]["durationSec"]
        # each phrase's caption shows a little before it is sung
        for c, b in zip(ly[1:], song.phrase_starts(name)):
            assert 0 < b * song.BEAT - c["at"] <= 0.35 + 1e-9
    assert {c["speakerLabel"] for c in song.lyrics("song_full")[1:]} >= {"みんな", "タヌ", "ダイフク", "ピヨ"}
    assert {c["speakerLabel"] for c in song.lyrics("song_a")[1:]} == {"ピヨ"}


def test_the_committed_song_is_the_current_score(song):
    """song.json + audio/<version>.mp3 come from this score and this band: a change to either renders again
    (cd mcp-server && uv run python ../art-src/youbi-uta/song.py, with the VOICEVOX engine running)."""
    state = json.loads((SRC / "song.json").read_text(encoding="utf-8"))
    story = json.loads((ROOT / "web" / "public" / "stories" / "youbi-uta" / "story.json").read_text(encoding="utf-8"))
    sung = {ln["audioUrl"].rsplit("/", 1)[-1][:-4]: ln for sc in story["scenes"] for ln in sc.get("lines", []) if ln.get("lyrics")}
    assert set(sung) == set(song.VERSIONS)
    for name in song.VERSIONS:
        assert state[name]["fingerprint"] == song.fingerprint(name), f"{name}: the score changed — render it again"
        assert (ROOT / "web" / "public" / "stories" / "youbi-uta" / "audio" / f"{name}.mp3").exists()
        ln = sung[name]
        assert ln["durationSec"] == state[name]["durationSec"]
        assert ln["lyrics"] == song.lyrics(name)
        singers = song.singers_of(name)
        assert set(state[name]["mouths"]) == set(singers)
        # the voice's own person lip-syncs with `mouth`, the others with their own timelines in `chorus`; their
        # singing voices are in `singers`, so the credits name them too
        assert set(ln.get("chorus", {})) == set(singers) - {ln["voice"]}
        assert ln.get("singers", {}) == {who: song.SINGERS[who] for who in ln.get("chorus", {})}
    import lesson_package

    credits = {e["character"]: e["speakerIds"] for e in lesson_package.voice_credits(story)}
    assert 3003 in credits["ずんだもん"] and 3080 in credits["もち子さん"] and 3008 in credits["春日部つむぎ"]
