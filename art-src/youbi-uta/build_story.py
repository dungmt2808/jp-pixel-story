#!/usr/bin/env python3
"""「ようびの うた」 — a lesson with a song: the seven days of the week (N5), an original story and an original song.

    cd mcp-server && uv run python ../art-src/youbi-uta/build_story.py

The story: on a Wednesday morning タヌ is sure it is festival day; the festival is on Saturday, and タヌ (and
ダイフク) cannot keep the days apart. ピヨ teaches them a song of the days (she sings it alone), they put the seven
day cards on the village board in order (the player drags them, ピヨ names each one), practise all week, and on
Saturday the three sing it together on the festival stage — タヌ, ダイフク and ピヨ a line each in the chorus.

  * the song: art-src/youbi-uta/song.py (its score: melody, lyrics, chords; mcp-server/song_maker.py has VOICEVOX
    sing it and the band play it). Each version is ONE
    clip; its line carries `lyrics` (captions timed on the clip, each with a telop of the days' kanji) and `chorus`
    (who sings along, each with the mouth of its own parts; `singers`: the voice each sings with, credited). The singers sway on the beat (`sing_sway`, a dance of
    labs/mascot-motion/dances.mjs at the song's 120 BPM), started by a cue on the song's line: beat 0 = clip start.
  * the props: art-src/youbi-uta/make_art.py (day cards, the week board); the drag targets are the board's slots.
  * the spoken lines: synthesized here with the local VOICEVOX engine (mcp-server/voicevox_client.py's clip cache:
    a clip is kept while its text and voice are unchanged).
Writes web/public/stories/youbi-uta/{story.json,audio/*.mp3} and the catalog entry.

THIS SCRIPT IS THE SOURCE of story.json. An edit made in タヌ Studio's lesson tab (or by hand) is kept until it is
copied here: a run stops when story.json is no longer what this script last wrote (build_state.json), lists what
differs and writes nothing (mcp-server/story_build_guard.py). Copy the edits into this file, then run with --force.
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "mcp-server"))
sys.path.insert(0, str(HERE))
import make_art  # noqa: E402
import song  # noqa: E402
from story_build_guard import write_built_story  # noqa: E402
from tts_spec import iter_story_lines, story_line_spec  # noqa: E402
from voicevox_client import DEFAULT_VOICEVOX_URL, _ClipCache  # noqa: E402

SID = "youbi-uta"
STORY = ROOT / "web" / "public" / "stories" / SID
AUDIO = STORY / "audio"

# the cast's voices (as in お月見): speaker, speed, pitch, intonation, pauses
VOICES = {
    "narr": {"label": "ナレーター (青山龍星)", "speakerId": 84, "speedScale": 1.0, "pitchScale": 0.0, "intonationScale": 1.05, "pauseLengthScale": 1.08},
    "tanu": {"label": "タヌ (ずんだもん)", "speakerId": 3, "speedScale": 1.0, "pitchScale": 0.0, "intonationScale": 1.15, "pauseLengthScale": 1.08},
    "piyo": {"label": "ピヨ (春日部つむぎ)", "speakerId": 8, "speedScale": 1.05, "pitchScale": 0.02, "intonationScale": 1.2, "pauseLengthScale": 1.08},
    "daifuku": {"label": "ダイフク (もち子さん)", "speakerId": 80, "speedScale": 1.2, "pitchScale": 0.0, "intonationScale": 1.1, "pauseLengthScale": 1.08},
}
NAME = {"narr": "ナレーター", "tanu": "タヌ", "piyo": "ピヨ", "daifuku": "ダイフク"}
SEED = {"tanu": 0.2, "piyo": 1.1, "daifuku": 2.3}

DAY_RUBY = ["{月曜日|げつようび}", "{火曜日|かようび}", "{水曜日|すいようび}", "{木曜日|もくようび}",
            "{金曜日|きんようび}", "{土曜日|どようび}", "{日曜日|にちようび}"]
DAY_VI = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"]

# the week board in the village (make_art.py's geometry): its slots are the drag targets
BOARD = (160, 150)
# where the cards lie before the game: shuffled, 23 px apart (a press takes the last card within 18 px), above the
# progress pill at the foot of the frame, between タヌ and ピヨ
CARD_FROM_X = [96, 119, 142, 165, 188, 211, 234]
CARD_ORDER = [2, 6, 0, 4, 1, 5, 3]  # which day lies at each place on the ground: 水 日 月 金 火 土 木
CARD_Y = 166


def plain(ruby: str) -> str:
    return re.sub(r"\{([^|}]+)\|[^}]+\}", r"\1", ruby)


def line(lid: str, voice: str, ruby: str, vi: str, **extra) -> dict:
    """a spoken line (voiced below by VOICEVOX); captions keep the 分かち書き spaces, the engine reads without them"""
    ln = {"id": lid, "voice": voice, "speakerLabel": NAME[voice], "jaPlain": plain(ruby).replace(" ", "").replace("　", ""),
          "jaRuby": ruby, "vi": vi}
    ln.update(extra)
    return ln


def sung_line(lid: str, version: str, voice: str, vi: str, **extra) -> dict:
    """one version of the song as one line: the clip, its lyrics and every singer's mouth (song.py)"""
    info = song.ensure(version)
    lyr = song.lyrics(version)
    ln = {
        "id": lid, "voice": voice, "speakerLabel": f"{NAME[voice]} ♪" if len(info["mouths"]) == 1 else "みんな ♪",
        "speakerId": song.SINGERS[voice],
        # the whole lyric as the line's text (the transcript shows it); the caption follows `lyrics` while it plays
        "jaPlain": "".join(plain(str(x["jaRuby"])).replace("　", "").replace(" ", "") for x in lyr[1:]),
        "jaRuby": "　".join(str(x["jaRuby"]) for x in lyr[1:]), "vi": vi,
        "lyrics": lyr,
        "audioUrl": f"/stories/{SID}/audio/{version}.mp3",
        "durationSec": info["durationSec"],
        "mouth": info["mouths"][voice],
    }
    others = {who: m for who, m in info["mouths"].items() if who != voice}
    if others:
        ln["chorus"] = others
        ln["singers"] = {who: song.SINGERS[who] for who in others}  # their voices are in the clip: credited
    ln.update(extra)
    ln["ttsHash"] = story_line_spec(ln, VOICES).fingerprint()  # the clip is kept by voicevox_generate_story_audio
    return ln


def who(pid: str, **mv) -> dict:
    return {"who": pid, **mv}


def mascot(pid: str, x: float, y: float, face: str, pose: str = "idle", scale: float = 1.4, **extra) -> dict:
    return {"kind": f"mascot:{pid}", "x": x, "y": y, "scale": scale, "face": face, "pose": pose, "seed": SEED[pid], **extra}


def board(pose: str) -> dict:
    return {"kind": "sprite:week_board", "x": BOARD[0], "y": BOARD[1], "pose": pose, "prop": True}


def build_scenes() -> list[dict]:
    scenes: list[dict] = []
    # 1. Wednesday morning in the village: タヌ runs in, all excited
    scenes.append({
        "id": "morning", "type": "cinema_intro", "backdrop": "set:village", "actors": [],
        "set": {"cam": 430, "tod": 0.15}, "overlays": ["light_rays"], "bgm": "happy",
        "titleCard": {"title": "{曜日|ようび}の うた", "subtitle": "Bài hát các thứ trong tuần — 月曜日・火曜日 … 日曜日",
                      "credit": "タヌ劇場 · N5 · bài hát gốc"},
        "actionLabel": "BẮT ĐẦU",
        "stamp": "ころころ村 · 水曜日の朝",
        "people": {
            "piyo": mascot("piyo", 214, 176, "left"),
            "tanu": mascot("tanu", -20, 174, "right", "run"),
        },
        "cues": [
            {"at": 0, "people": [who("tanu", walkTo=132, speed=46, then="happy")]},
            {"line": 1, "people": [who("piyo", do="wave")]},
        ],
        "lines": [
            line("y01", "narr", "ころころ{村|むら}の あさです。", "Buổi sáng ở làng Korokoro.", waitSec=2.6),
            line("y02", "narr", "タヌは おまつりが だいすきです。", "Tanu rất thích lễ hội.", emote="heart", emoteWho="tanu"),
        ],
        "holdSec": 9,
    })
    # 2. "today is the festival!" — no, it is Wednesday; ダイフク does not know the days either
    scenes.append({
        "id": "which_day", "type": "cinema_dialogue", "backdrop": "set:village", "actors": [],
        "set": {"cam": 430, "tod": 0.15}, "overlays": ["light_rays"],
        "people": {
            "tanu": mascot("tanu", 132, 174, "right"),
            "piyo": mascot("piyo", 200, 176, "left"),
            "daifuku": mascot("daifuku", -24, 178, "right", "walk"),
        },
        "cues": [
            {"line": 0, "people": [who("tanu", do="happy", hop=0.6)]},
            {"line": 1, "people": [who("piyo", do="surprise")]},
            {"line": 2, "people": [who("tanu", do="think")]},
            {"line": 3, "people": [who("piyo", do="point")]},
            {"line": 4, "people": [who("tanu", do="worried")]},
            {"line": 4, "delay": 0.6, "people": [who("daifuku", walkTo=74, speed=30, then="idle")]},
            {"line": 5, "people": [who("daifuku", face="right", do="worried")]},
            {"line": 6, "people": [who("piyo", do="happy", hop=0.5), who("tanu", do="idle"), who("daifuku", do="idle")]},
        ],
        "labels": [
            {"text": "{何曜日|なんようび}", "sub": "thứ mấy", "x": 132, "y": 96, "to": [132, 116], "afterLine": 2},
        ],
        "lines": [
            line("y03", "tanu", "ピヨ！ きょうは おまつりだね！", "Piyo! Hôm nay là lễ hội nhỉ!", emote="sparkle", emoteWho="tanu"),
            line("y04", "piyo", "え？ おまつりは {土曜日|どようび}だよ。", "Hả? Lễ hội là thứ Bảy mà.", emote="question", emoteWho="piyo",
                 telop={"text": "{土曜日|どようび}", "sub": "thứ Bảy", "color": "gold"}),
            line("y05", "tanu", "じゃあ、 きょうは {何曜日|なんようび}？", "Vậy hôm nay là thứ mấy?", emote="question", emoteWho="tanu"),
            line("y06", "piyo", "きょうは {水曜日|すいようび}。", "Hôm nay là thứ Tư.",
                 telop={"text": "{水曜日|すいようび}", "sub": "thứ Tư", "color": "ai"}),
            line("y07", "tanu", "{水曜日|すいようび}…？ {曜日|ようび}が ぜんぜん わからない…", "Thứ Tư…? Tớ chẳng phân biệt nổi các thứ…",
                 emote="sweat", emoteWho="tanu", camera="punch"),
            line("y08", "daifuku", "ぼくも わからない。", "Tớ cũng chịu.", waitSec=0.4, emote="dots", emoteWho="daifuku"),
            line("y09", "piyo", "だいじょうぶ！ {曜日|ようび}の うたを おしえるね。", "Không sao! Tớ dạy các cậu bài hát các thứ nhé.",
                 emote="note", emoteWho="piyo"),
        ],
    })
    # 3. ピヨ sings verse A (the seven days) under the village tree; タヌ and ダイフク sit and listen
    scenes.append({
        "id": "piyo_sings", "type": "cinema_dialogue", "backdrop": "set:village", "actors": [],
        "set": {"cam": 300, "tod": 0.3}, "overlays": ["petals"], "bgm": "none",
        "people": {
            "tanu": mascot("tanu", 82, 182, "right", "sit"),
            "piyo": mascot("piyo", 160, 186, "right", "idle", scale=1.6),
            "daifuku": mascot("daifuku", 240, 182, "left", "sit"),
        },
        "cues": [
            {"line": 0, "people": [who("piyo", do="sing_sway")]},
            {"line": 1, "people": [who("piyo", do="happy"), who("tanu", do="happy", hop=0.7)]},
            {"line": 2, "people": [who("piyo", do="count_up"), who("daifuku", do="nod")]},
        ],
        "lines": [
            sung_line("y10", "song_a", "piyo", "♪ Piyo hát: thứ Hai, thứ Ba, thứ Tư, thứ Năm, thứ Sáu, thứ Bảy, Chủ nhật ♪",
                      emote="note", emoteWho="piyo", sfx="none"),
            line("y11", "tanu", "{月|げつ}、 {火|か}、 {水|すい}、 {木|もく}、 {金|きん}、 {土|ど}、 {日|にち}！",
                 "Hai, Ba, Tư, Năm, Sáu, Bảy, Chủ nhật!", ttsText="げつ、か、すい、もく、きん、ど、にち！",
                 emote="sparkle", emoteWho="tanu", bgm="happy",
                 telop={"text": "{月|げつ}{火|か}{水|すい}{木|もく}{金|きん}{土|ど}{日|にち}", "sub": "Thứ Hai → Chủ nhật", "color": "gold"}),
            line("y12", "piyo", "そう！ {一週間|いっしゅうかん}は {七日|なのか}だよ。", "Đúng rồi! Một tuần có bảy ngày.",
                 emote="heart", emoteWho="piyo"),
        ],
    })
    # 4. the week board: the player puts the seven cards in order, ピヨ names each one as it goes up
    slots = [make_art.slot_centre(k, *BOARD) for k in range(7)]
    items = []
    for place, day in enumerate(CARD_ORDER):
        key = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"][day]
        items.append({
            "id": f"card_{key}", "item": f"card_{key}",
            "from": [CARD_FROM_X[place], CARD_Y], "to": [slots[day][0], slots[day][1]],
            "line": line(f"y14{'abcdefg'[day]}", "piyo", f"{DAY_RUBY[day]}！", f"{DAY_VI[day]}!"),
        })
    scenes.append({
        "id": "week_board", "type": "cinema_dialogue", "backdrop": "set:village", "actors": [],
        "set": {"cam": 430, "tod": 0.45}, "overlays": ["light_rays"], "bgm": "happy",
        "stamp": "ころころ村 · 曜日のボード",
        "people": {
            "board": board("idle"),
            "daifuku": mascot("daifuku", 30, 182, "right"),
            "tanu": mascot("tanu", 64, 186, "right"),
            "piyo": mascot("piyo", 274, 186, "left"),
        },
        "cues": [
            {"line": 0, "people": [who("piyo", do="point")]},
            *[{"step": k, "people": [who("piyo", do="nod"), who("tanu", do="happy")]} for k in range(1, 8)],
            {"done": True, "people": [who("tanu", do="happy", hop=0.8), who("daifuku", do="happy", hop=0.6), who("piyo", do="happy")]},
        ],
        "lines": [
            line("y13", "piyo", "カードを {並|なら}べよう！ {月曜日|げつようび}から {日曜日|にちようび}まで。",
                 "Mình xếp thẻ nào! Từ thứ Hai đến Chủ nhật.", waitSec=0.6),
        ],
        "interaction": {
            "type": "drag", "hint": "Kéo thẻ lên bảng theo thứ tự: 月 → 日",
            "items": [items[i] for i in sorted(range(7), key=lambda i: CARD_ORDER[i])],
            "doneLines": [
                line("y15", "tanu", "できた！ {月|げつ}、 {火|か}、 {水|すい}、 {木|もく}、 {金|きん}、 {土|ど}、 {日|にち}！",
                     "Xong rồi! Hai, Ba, Tư, Năm, Sáu, Bảy, Chủ nhật!", ttsText="できた！げつ、か、すい、もく、きん、ど、にち！",
                     emote="sparkle", emoteWho="tanu"),
                line("y16", "piyo", "きょうは {水曜日|すいようび}。 おまつりまで あと {三日|みっか}！",
                     "Hôm nay là thứ Tư. Còn ba ngày nữa là đến lễ hội!", emote="note", emoteWho="piyo",
                     telop={"text": "あと {三日|みっか}", "sub": "còn 3 ngày", "color": "shu"}),
            ],
        },
    })
    # 5. Thursday, Friday: they practise every day (the day goes by over the board, the three sway)
    scenes.append({
        "id": "practice", "type": "cinema_dialogue", "backdrop": "set:village", "actors": [],
        "set": {"cam": 430, "tod": 0.5, "todTo": 1.9, "todSpeed": 0.22}, "overlays": ["petals"], "bgm": "happy",
        "stamp": "木曜日 · 金曜日",
        "people": {
            "board": board("full"),
            "tanu": mascot("tanu", 112, 186, "right", "sing_sway"),
            "daifuku": mascot("daifuku", 160, 188, "right", "sing_sway"),
            "piyo": mascot("piyo", 208, 186, "left", "sing_sway"),
        },
        "lines": [
            line("y17", "narr", "{木曜日|もくようび}も {金曜日|きんようび}も、 みんなで うたの れんしゅうを しました。",
                 "Cả thứ Năm lẫn thứ Sáu, cả nhóm đều cùng tập hát.", waitSec=1.0),
        ],
        "holdSec": 9,
    })
    # 6. Saturday: the festival stage — the curtains open, the three sing the whole song
    scenes.append({
        "id": "festival", "type": "cinema_dialogue", "backdrop": "set:stage", "actors": [],
        "set": {"curtain": 0}, "overlays": ["petals"], "bgm": "none",
        "stamp": "土曜日 · おまつり",
        "people": {
            "piyo": mascot("piyo", 106, 186, "right"),
            "daifuku": mascot("daifuku", 214, 186, "left"),
            "tanu": mascot("tanu", 160, 194, "right", scale=1.8),
        },
        "cues": [
            {"line": 0, "delay": 1.2, "set": {"curtain": 1}},
            {"line": 1, "people": [who("tanu", do="sing_sway"), who("piyo", do="sing_sway"), who("daifuku", do="sing_sway")]},
            {"line": 2, "people": [who("tanu", do="happy", hop=0.8), who("piyo", do="happy"), who("daifuku", do="happy")]},
            {"line": 3, "people": [who("daifuku", do="laugh")]},
            {"line": 4, "people": [who("piyo", do="wave")]},
        ],
        "portrait": {"w": 150},
        "lines": [
            line("y18", "narr", "そして、 {土曜日|どようび}。 おまつりの {日|ひ}です！", "Và rồi, thứ Bảy. Ngày lễ hội đã đến!", waitSec=0.8,
                 telop={"text": "{土曜日|どようび}", "sub": "thứ Bảy · lễ hội", "color": "gold"}),
            sung_line("y19", "song_full", "piyo", "♪ Cả nhóm hát: các thứ trong tuần, lễ hội thứ Bảy ♪",
                      waitSec=0.6, emote="note", emoteWho="tanu", sfx="none"),
            line("y20", "tanu", "{曜日|ようび}、 もう わかるよ！", "Giờ tớ thuộc các thứ rồi!", emote="sparkle", emoteWho="tanu",
                 bgm="happy", sfx="sparkle"),
            line("y21", "daifuku", "ぼくも！ {土曜日|どようび}、 だいすき！", "Tớ cũng vậy! Tớ thích thứ Bảy nhất!", emote="heart", emoteWho="daifuku"),
            line("y22", "piyo", "また {来週|らいしゅう}も うたおうね！", "Tuần sau mình lại hát nữa nhé!", emote="note", emoteWho="piyo"),
        ],
    })
    # 7. the end: the three on the stage, bowing to the village
    scenes.append({
        "id": "youbi_end", "type": "cinema_outro", "backdrop": "set:stage", "actors": [],
        "set": {"curtain": 1}, "overlays": ["petals"], "bgm": "happy",
        "people": {
            "piyo": mascot("piyo", 106, 186, "right", "bow"),
            "daifuku": mascot("daifuku", 214, 186, "left", "bow"),
            "tanu": mascot("tanu", 160, 194, "right", "happy", scale=1.8),
        },
        "summary": "{月|げつ}・{火|か}・{水|すい}・{木|もく}・{金|きん}・{土|ど}・{日|にち} ＋ {曜日|ようび} — {一週間|いっしゅうかん}は {七日|なのか}",
        "outroLabels": {"reading": "📖 ĐỌC BÀI & LÀM QUIZ →"},
        "lines": [],
    })
    return scenes


async def voice(scenes: list[dict], previous: dict[str, dict]) -> dict:
    """synthesize the spoken lines (the song lines are song.py's); a clip whose text and voice are unchanged is kept"""
    cache = _ClipCache(AUDIO, "mp3", False, DEFAULT_VOICEVOX_URL)
    for ln, default_id in iter_story_lines({"scenes": scenes}):
        if ln.get("lyrics"):
            continue
        spec = story_line_spec(ln, VOICES)
        old = previous.get(ln["id"], {})
        same = old.get("ttsHash") == spec.fingerprint()
        name, duration, tts_hash, mouth = await cache.ensure(
            ln["id"], spec, old.get("ttsHash"), old.get("durationSec"), old.get("mouth") if same else None,
            want_mouth=True, existing=Path(str(old.get("audioUrl") or "")).name or None, keep_unnamed=False,
        )
        ln.update({"audioUrl": f"/stories/{SID}/audio/{name}", "durationSec": round(duration, 3), "ttsHash": tts_hash})
        if mouth:
            ln["mouth"] = mouth
    return cache.summary()


def previous_lines() -> dict[str, dict]:
    """the voiced lines of the story.json this script wrote last (their clips are reused)"""
    path = STORY / "story.json"
    if not path.exists():
        return {}
    return {ln["id"]: ln for ln, _ in iter_story_lines(json.loads(path.read_text(encoding="utf-8"))) if ln.get("id")}


def build() -> tuple[dict, dict]:
    scenes = build_scenes()
    summary = asyncio.run(voice(scenes, previous_lines()))
    by_id = {ln["id"]: ln for ln, _ in iter_story_lines({"scenes": scenes})}

    def sentence(src: str, rid: str, **hl) -> dict:
        ln = by_id[src]
        out = {k: ln[k] for k in ("voice", "speakerLabel", "jaPlain", "jaRuby", "vi", "audioUrl", "durationSec", "ttsHash", "mouth") if k in ln}
        if "ttsText" in ln:
            out["ttsText"] = ln["ttsText"]
        return {"id": rid, **out, **hl}

    reading = {
        "sectionTitle": "{曜日|ようび}の うた",
        "subtitle": "Bài đọc · Bài hát các thứ trong tuần",
        "sentences": [
            sentence("y01", "r01"),
            sentence("y02", "r02", highlightVocabIds=["matsuri"]),
            sentence("y04", "r03", highlightVocabIds=["matsuri", "doyoubi"], highlightGrammarIds=["g_wa_da"]),
            sentence("y05", "r04", highlightVocabIds=["nanyoubi"], highlightGrammarIds=["g_nanyoubi"]),
            sentence("y06", "r05", highlightVocabIds=["suiyoubi"], highlightGrammarIds=["g_wa_da"]),
            sentence("y07", "r06", highlightVocabIds=["youbi"]),
            sentence("y12", "r07", highlightVocabIds=["isshuukan", "nanoka"], highlightGrammarIds=["g_wa_da"]),
            sentence("y13", "r08", highlightVocabIds=["getsuyoubi", "nichiyoubi"], highlightGrammarIds=["g_kara_made", "g_ou"]),
            sentence("y17", "r09", highlightVocabIds=["mokuyoubi", "kinyoubi", "renshuu"], highlightGrammarIds=["g_mo_mo"]),
            sentence("y18", "r10", highlightVocabIds=["doyoubi", "matsuri"]),
            sentence("y22", "r11", highlightVocabIds=["raishuu", "utau"], highlightGrammarIds=["g_ou"]),
        ],
        "chapters": [
            {"id": "ch1", "title": "{水曜日|すいようび}の あさ", "titleVi": "Sáng thứ Tư", "sentenceIds": ["r01", "r02", "r03", "r04", "r05", "r06"], "scene": "which_day"},
            {"id": "ch2", "title": "{曜日|ようび}の うた", "titleVi": "Bài hát các thứ", "sentenceIds": ["r07", "r08"], "scene": "piyo_sings"},
            {"id": "ch3", "title": "{土曜日|どようび}の おまつり", "titleVi": "Lễ hội thứ Bảy", "sentenceIds": ["r09", "r10", "r11"], "scene": "festival"},
        ],
        "vocab": [
            {"id": "youbi", "word": "曜日", "reading": "ようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ (trong tuần)", "hanViet": "DIỆU NHẬT",
             "note": "Tên mỗi thứ = chữ của một thiên thể + 曜日."},
            {"id": "nanyoubi", "word": "何曜日", "reading": "なんようび", "level": "N5", "partOfSpeech": "Từ để hỏi", "meaningVi": "Thứ mấy", "hanViet": "HÀ DIỆU NHẬT"},
            {"id": "getsuyoubi", "word": "月曜日", "reading": "げつようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ Hai", "hanViet": "NGUYỆT DIỆU NHẬT", "note": "月 = mặt trăng."},
            {"id": "kayoubi", "word": "火曜日", "reading": "かようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ Ba", "hanViet": "HỎA DIỆU NHẬT", "note": "火 = lửa."},
            {"id": "suiyoubi", "word": "水曜日", "reading": "すいようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ Tư", "hanViet": "THỦY DIỆU NHẬT", "note": "水 = nước."},
            {"id": "mokuyoubi", "word": "木曜日", "reading": "もくようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ Năm", "hanViet": "MỘC DIỆU NHẬT", "note": "木 = cây."},
            {"id": "kinyoubi", "word": "金曜日", "reading": "きんようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ Sáu", "hanViet": "KIM DIỆU NHẬT", "note": "金 = vàng, kim loại."},
            {"id": "doyoubi", "word": "土曜日", "reading": "どようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Thứ Bảy", "hanViet": "THỔ DIỆU NHẬT", "note": "土 = đất."},
            {"id": "nichiyoubi", "word": "日曜日", "reading": "にちようび", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Chủ nhật", "hanViet": "NHẬT DIỆU NHẬT", "note": "日 = mặt trời."},
            {"id": "isshuukan", "word": "一週間", "reading": "いっしゅうかん", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Một tuần", "hanViet": "NHẤT CHU GIAN"},
            {"id": "nanoka", "word": "七日", "reading": "なのか", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Bảy ngày; ngày mùng 7", "hanViet": "THẤT NHẬT",
             "note": "Đếm ngày: ふつか (2), みっか (3), よっか (4), いつか (5), むいか (6), なのか (7)."},
            {"id": "mikka", "word": "三日", "reading": "みっか", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Ba ngày; ngày mùng 3", "hanViet": "TAM NHẬT"},
            {"id": "raishuu", "word": "来週", "reading": "らいしゅう", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Tuần sau", "hanViet": "LAI CHU"},
            {"id": "matsuri", "word": "お祭り", "reading": "おまつり", "level": "N4", "partOfSpeech": "Danh từ", "meaningVi": "Lễ hội", "hanViet": "TẾ",
             "note": "Trong bài viết bằng hiragana: おまつり.", "forms": ["おまつり"]},
            {"id": "utau", "word": "歌う", "reading": "うたう", "level": "N5", "partOfSpeech": "Động từ nhóm 1", "meaningVi": "Hát", "hanViet": "CA", "forms": ["うたおう", "うたの"]},
            {"id": "renshuu", "word": "練習", "reading": "れんしゅう", "level": "N4", "partOfSpeech": "Danh từ / する", "meaningVi": "Luyện tập", "hanViet": "LUYỆN TẬP", "forms": ["れんしゅう"]},
        ],
        "grammar": [
            {"id": "g_nanyoubi", "pattern": "きょうは 何曜日ですか", "level": "N5", "meaningVi": "Hôm nay là thứ mấy?",
             "explanation": "何曜日 (なんようび) hỏi thứ trong tuần. Văn nói thân mật: きょうは 何曜日？",
             "exampleJa": "きょうは何曜日ですか。— 水曜日です。", "exampleRuby": "きょうは {何曜日|なんようび}ですか。— {水曜日|すいようび}です。",
             "exampleVi": "Hôm nay thứ mấy? — Thứ Tư."},
            {"id": "g_wa_da", "pattern": "N1 は N2 だ / です", "level": "N5", "meaningVi": "N1 là N2",
             "explanation": "Câu khẳng định danh từ. だ là thể thường (bạn bè), です là thể lịch sự; だよ thêm ý \"đấy\".",
             "exampleJa": "おまつりは土曜日だよ。", "exampleRuby": "おまつりは {土曜日|どようび}だよ。", "exampleVi": "Lễ hội là thứ Bảy đấy."},
            {"id": "g_kara_made", "pattern": "N1 から N2 まで", "level": "N5", "meaningVi": "Từ N1 đến N2",
             "explanation": "から = điểm bắt đầu, まで = điểm kết thúc (thời gian, nơi chốn).",
             "exampleJa": "月曜日から金曜日まで学校です。", "exampleRuby": "{月曜日|げつようび}から {金曜日|きんようび}まで {学校|がっこう}です。",
             "exampleVi": "Từ thứ Hai đến thứ Sáu là đi học."},
            {"id": "g_mo_mo", "pattern": "N1 も N2 も", "level": "N5", "meaningVi": "Cả N1 lẫn N2",
             "explanation": "も thay cho は / が / を: cả hai đều như nhau.",
             "exampleJa": "木曜日も金曜日も練習しました。", "exampleRuby": "{木曜日|もくようび}も {金曜日|きんようび}も {練習|れんしゅう}しました。",
             "exampleVi": "Cả thứ Năm lẫn thứ Sáu đều đã luyện tập."},
            {"id": "g_ou", "pattern": "V-よう / V-おう (ý chí)", "level": "N5", "meaningVi": "Rủ rê: …nào!",
             "explanation": "Thể ý chí rủ cùng làm: 並べよう (並べる), うたおう (うたう). Thêm ね: うたおうね (…nhé).",
             "exampleJa": "みんなで歌おう！", "exampleRuby": "みんなで {歌|うた}おう！", "exampleVi": "Cả nhà cùng hát nào!"},
        ],
        "quiz": [
            {"id": "q1", "questionJa": "おまつりは {何曜日|なんようび}ですか。", "questionVi": "Lễ hội vào thứ mấy?",
             "options": [{"ja": "{水曜日|すいようび}"}, {"ja": "{土曜日|どようび}"}, {"ja": "{日曜日|にちようび}"}], "correctIndex": 1,
             "explanationVi": "ピヨ: 「おまつりは土曜日だよ」 — thứ Bảy."},
            {"id": "q2", "questionJa": "タヌが「おまつりだね！」と いった {日|ひ}は {何曜日|なんようび}でしたか。", "questionVi": "Hôm Tanu tưởng là lễ hội là thứ mấy?",
             "options": [{"ja": "{月曜日|げつようび}"}, {"ja": "{水曜日|すいようび}"}, {"ja": "{金曜日|きんようび}"}], "correctIndex": 1,
             "explanationVi": "「きょうは水曜日」 — hôm đó là thứ Tư, còn 3 ngày nữa mới đến lễ hội."},
            {"id": "q3", "questionJa": "{一週間|いっしゅうかん}は なん{日|にち}ですか。", "questionVi": "Một tuần có mấy ngày?",
             "options": [{"ja": "{五日|いつか}"}, {"ja": "{七日|なのか}"}, {"ja": "{十日|とおか}"}], "correctIndex": 1,
             "explanationVi": "「一週間は七日だよ」 — bảy ngày."},
            {"id": "q4", "questionJa": "{水曜日|すいようび}の つぎは {何曜日|なんようび}ですか。", "questionVi": "Sau thứ Tư là thứ mấy?",
             "options": [{"ja": "{火曜日|かようび}"}, {"ja": "{木曜日|もくようび}"}, {"ja": "{土曜日|どようび}"}], "correctIndex": 1,
             "explanationVi": "げつ・か・すい・もく… — sau 水 (thứ Tư) là 木 (thứ Năm)."},
        ],
    }

    story = {
        "id": SID, "engine": "cinema", "series": "タヌ劇場 · dàn mascot vẽ bằng code · bài hát gốc",
        "titleJa": "ようびの うた", "titleVi": "Bài hát các thứ trong tuần cùng タヌ, ピヨ, ダイフク", "level": "JLPT N5",
        "author": "jp-pixel-studio — bài hát gốc (lời, giai điệu, phối khí)",
        "license": "CC BY 4.0",
        "palette": "youbi_uta",
        "artQuality": {"outlineColor": "#2a1a14", "minOutlineCompliance": 0.9, "maxOrphanRatio": 0.1},
        "bgm": "happy", "brand": "jp-pixel-story.vn",
        "voices": VOICES,
        "assets": {
            "backgrounds": {}, "portraits": {},
            "items": {f"card_{d}": f"/stories/{SID}/assets/items/card_{d}.png" for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")},
            "sprites": {"week_board": f"/stories/{SID}/assets/sprites/week_board/meta.json"},
        },
        "cast": {},
        "characterCard": {
            "nameJa": "タヌ・ピヨ・ダイフク", "subtitle": "ころころ{村|むら}の なかよし",
            "facts": [
                {"label": "タヌ", "value": "たぬき · おまつりが {大好|だいす}き (mê lễ hội)"},
                {"label": "ピヨ", "value": "ひよこ · {歌|うた}が じょうず (hát hay)"},
                {"label": "ダイフク", "value": "いちご{大福|だいふく} · {土曜日|どようび}が いちばん {好|す}き (thích thứ Bảy nhất)", "locked": True},
            ],
        },
        "scenes": scenes,
        "reading": reading,
    }
    return story, summary


def write_catalog(story: dict) -> None:
    idx_path = ROOT / "web" / "public" / "stories" / "index.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    entry = {
        "id": SID, "category": "story", "kind": "engine", "thumbStyle": "image", "thumbImage": f"stories/{SID}/thumb.png",
        "artBadge": "🎵 BÀI HÁT", "titleJa": "ようびの うた", "titleVi": "Bài hát các thứ trong tuần — 月曜日〜日曜日",
        "level": "JLPT N5",
        "description": "Bài học có hát: タヌ tưởng hôm nay là lễ hội, nhưng mới thứ Tư! ピヨ dạy cả nhóm một bài hát các thứ "
                       "(lời và nhạc gốc, VOICEVOX hát, lời chạy theo giai điệu), kéo 7 thẻ 月火水木金土日 lên bảng, rồi cả ba "
                       "cùng hát trên sân khấu lễ hội thứ Bảy. Có ふりがな / Dịch, đọc bài, quiz và Daily Dictation.",
        "sceneCount": len(story["scenes"]), "vocabCount": len(story["reading"]["vocab"]),
        "grammarCount": len(story["reading"]["grammar"]), "quizCount": len(story["reading"]["quiz"]),
        "theme": "youbi_uta",
    }
    stories = [s for s in idx["stories"] if s["id"] != SID]
    at = next((i for i, s in enumerate(stories) if s.get("category") == "story"), len(stories))
    stories.insert(at, entry)
    idx["stories"] = stories
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    force = "--force" in sys.argv[1:]
    make_art.main()
    st, summary = build()
    res = write_built_story(STORY / "story.json", json.dumps(st, ensure_ascii=False, indent=1) + "\n",
                            Path(__file__).with_name("build_state.json"), force=force)
    if not res["written"]:
        print(f"{STORY.relative_to(ROOT)}/story.json was edited after this script last wrote it (タヌ Studio or by hand).")
        print("Not overwritten. What differs from this build:\n  " + "\n  ".join(res["edited"]))
        print("Copy the edits you want to keep into art-src/youbi-uta/build_story.py, then run it again with --force.")
        sys.exit(2)
    if res["edited"]:
        print("--force: overwrote the edits at " + ", ".join(res["edited"]))
    write_catalog(st)
    n = sum(1 for _ in AUDIO.glob("*.mp3"))
    print(f"wrote {STORY.relative_to(ROOT)}/story.json, {n} MP3s ({summary['generated_count']} new), catalog entry '{SID}'")
