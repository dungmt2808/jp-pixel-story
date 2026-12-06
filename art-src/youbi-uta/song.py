#!/usr/bin/env python3
"""「ようびの うた」 — an original song (melody, lyrics, accompaniment written here), sung by VOICEVOX.

    cd mcp-server && uv run python ../art-src/youbi-uta/song.py      # render both versions (needs the engine)

Two versions of one score, each ONE clip (voices + band mixed), so the lesson plays a song as one line and its
lyrics follow the clip (`line.lyrics`), whatever the player's line gaps are:

  * song_a     — verse A (the seven days), ピヨ alone: she teaches the song;
  * song_full  — verse A by everyone, then the chorus: タヌ, ダイフク, ピヨ a part each, everyone on the last one.

The score below is rendered by mcp-server/song_maker.py — the song maker any lesson can use (the MCP tools song_check
and lesson_song): VOICEVOX's song API makes the pitch and the phoneme timing from the notes (`/sing_frame_audio_query`
with the teacher style 6000, 波音リツ) and a singer's voice sings them (`/frame_synthesis` with the singer's style:
ずんだもん 3003, 春日部つむぎ 3008, もち子さん のんびり 3080 — the singing styles of the voices these mascots speak
with). Each singer is rendered alone with rests where the others sing, so each has its own mouth timeline (the
mascots' `chorus` lip sync). The band is numpy (no samples): oom-pah bass, ukulele-like strums on the off-beats, a
glockenspiel doubling the tune softly, kick / clap / shaker, a little room. Deterministic: `song.json` (next to this
file) stores the timings, and a build reuses the MP3s while the score and the maker are unchanged (`fingerprint`).

Key of C, 4/4, 120 BPM. A long syllable is one held note: ようび is sung よ-(held)-び, the う of
うたおう / たべよう is the held お / よ, as Japanese songs sing them. っ is a note sung as a stop (cl). The particle は
is sung わ (どようびは → ど-よ-び-わ), as every Japanese song sings it.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "mcp-server"))
import song_maker as sm  # noqa: E402

SID = "youbi-uta"
AUDIO = ROOT / "web" / "public" / "stories" / SID / "audio"
STATE = HERE / "song.json"

BPM = 120
BEAT = 60 / BPM
FPS = sm.FPS
SINGERS = {"tanu": 3003, "piyo": 3008, "daifuku": 3080}
NAMES = {"tanu": "タヌ", "piyo": "ピヨ", "daifuku": "ダイフク"}
sung_mouth = sm.sung_mouth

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
     [("ど", 72, .5), ("よ", 72, 1), ("び", 69, .5), ("わ", 67, 1), ("", R, 1),
      ("お", 67, .5), ("ま", 69, .5), ("つ", 71, 1), ("り", 72, 1), ("", R, 1)]),
    ("daifuku", "おもちも {食|た}べよう", "Ăn cả bánh mochi nữa nào",
     {"text": "おもちも {食|た}べよう", "sub": "Ăn cả bánh mochi nữa nào", "color": "gold"},
     [("お", 72, .5), ("も", 72, .5), ("ち", 74, .5), ("も", 72, .5), ("た", 69, 1), ("べ", 65, 1),
      ("よ", 67, 2), ("", R, 2)]),
    ("piyo", "{一週間|いっしゅうかん}は {七日|なのか}", "Một tuần có bảy ngày",
     {"text": "{一週間|いっしゅうかん}は {七日|なのか}", "sub": "Một tuần = 7 ngày", "color": "gold"},
     [("い", 64, .5), ("っ", 64, .5), ("しゅ", 67, 1), ("か", 67, .5), ("ん", 67, .5), ("わ", 69, 1),
      ("な", 65, 1), ("の", 69, 1), ("か", 67, 1), ("", R, 1)]),
    ("all", "みんなで うたおう　ラララ", "Cả nhà cùng hát nào, la la la",
     {"text": "みんなで うたおう ♪", "sub": "Cả nhà cùng hát nào!", "color": "gold"},
     [("み", 69, .5), ("ん", 69, .5), ("な", 72, .5), ("で", 72, .5), ("う", 71, .5), ("た", 72, .5), ("お", 74, 1),
      ("ら", 74, .5), ("ら", 71, .5), ("ら", 72, 2), ("", R, 1)]),
]
INTRO_BEATS = 4  # one bar of band before the voices (VOICEVOX also wants a rest first)
OUTRO_BEATS = 4

# the chords of each bar (song_maker splits a bar's chords: 1 → 4 beats, 2 → 2 + 2, 3 → 2 + 1 + 1)
INTRO_CHORDS = ["C G7"]
VERSE_CHORDS = ["C", "F G", "C", "F G", "Am", "F G", "C Am G", "G C"]
CHORUS_CHORDS = ["F", "G C", "F", "G", "Em Am", "Dm G", "F G", "C"]
OUTRO_CHORDS = ["C"]

VERSIONS = {
    # who sings what: "all" phrases go to `everyone`
    "song_a": {"phrases": VERSE, "chords": INTRO_CHORDS + VERSE_CHORDS + OUTRO_CHORDS, "everyone": ["piyo"]},
    "song_full": {"phrases": VERSE + CHORUS, "chords": INTRO_CHORDS + VERSE_CHORDS + CHORUS_CHORDS + OUTRO_CHORDS,
                  "everyone": ["tanu", "piyo", "daifuku"]},
}
TITLE = {"jaRuby": "♪ {曜日|ようび}の うた ♪", "vi": "♪ Bài hát các thứ trong tuần ♪"}


def score(name: str) -> dict:
    """the version as a song_maker score (the JSON an agent would write for lesson_song)"""
    v = VERSIONS[name]
    bars = v["chords"][len(INTRO_CHORDS):-len(OUTRO_CHORDS)]
    phrases = []
    for k, (who, ja, vi, telop, notes) in enumerate(v["phrases"]):
        n_bars = round(sum(b for _, _, b in notes) / 4)
        chords = " | ".join(bars[:n_bars])
        bars = bars[n_bars:]
        phrases.append({"who": who, "jaRuby": ja, "vi": vi, "telop": telop, "chords": chords,
                        "notes": [[lyr, key, b] if key is not None else ["", None, b] for lyr, key, b in notes]})
    return {"id": name, "bpm": BPM, "key": "C", "band": "ukulele", "title": TITLE,
            "singers": {s: SINGERS[s] for s in SINGERS}, "names": NAMES, "everyone": v["everyone"],
            "intro": INTRO_BEATS, "outro": OUTRO_BEATS, "introChords": " | ".join(INTRO_CHORDS), "outroChord": OUTRO_CHORDS[-1],
            "phrases": phrases}


def norm(name: str) -> dict:
    return sm.load(score(name))


def fingerprint(name: str) -> str:
    return sm.fingerprint(norm(name))


def singers_of(name: str) -> list[str]:
    return sm.singers_of(norm(name))


def phrase_starts(name: str) -> list[float]:
    return sm.phrase_starts(norm(name))


def total_beats(name: str) -> float:
    return sm.total_beats(norm(name))


def singer_notes(name: str, singer: str) -> list[dict]:
    return sm.singer_notes(norm(name), singer)


def lyrics(name: str) -> list[dict]:
    return sm.lyrics(norm(name))


def ensure(name: str, force: bool = False) -> dict:
    """the version's MP3 and metadata: reused while the score and the maker are unchanged, rendered otherwise"""
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}
    have = state.get(name)
    if not force and have and have.get("fingerprint") == fingerprint(name) and (AUDIO / f"{name}.mp3").exists():
        return have
    print(f"rendering {name} (VOICEVOX singing: {', '.join(singers_of(name))}) …")
    state[name] = sm.render(norm(name), AUDIO / f"{name}.mp3")
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return state[name]


if __name__ == "__main__":
    for nm in VERSIONS:
        rep = sm.check(score(nm))
        for w in rep["warnings"]:
            print(f"  ! {nm}: {w}")
        info = ensure(nm, force="--force" in sys.argv[1:])
        print(nm, info["durationSec"], "s,", ", ".join(info["mouths"]))
