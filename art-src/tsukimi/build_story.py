#!/usr/bin/env python3
"""お月見 as a lesson: the mascot episode labs/mascot-motion/tsukimi.html ported to a CinemaStage story.json.

    cd mcp-server && uv run python ../art-src/tsukimi/build_story.py

Same script, same voices, same worlds as the lab episode (the reference video labs/mascot-motion/videos/tsukimi.mp4):
  * worlds: `set:village`, `set:engawa`, `set:moon_close` are drawn by labs/mascot-motion/world*.js itself
    (web/src/engine/proc/tsukimi.ts), the cast by the TS mascot core (pixel-identical to the lab);
  * voices: the lab's VOICEVOX clips (labs/mascot-motion/audio/tsukimi.json, made by gen_voices_vv.py) become this
    story's MP3s with their mora timelines; `ttsHash` is computed by tts_spec, so voicevox_generate_story_audio
    keeps them and regenerates only a line whose text or voice changes;
  * interactions: drag the dango from the plate onto the sanbō (a `pool`: any dango fills the next slot) while ピヨ
    counts each one (`stepLines`), tap the three clouds so ピヨ blows them off the moon.
Writes web/public/stories/tsukimi/{story.json,audio/*.mp3} and the catalog entry.

THIS SCRIPT IS THE SOURCE of story.json. An edit made in タヌ Studio's lesson tab (or by hand) is kept until it is
copied here: a run stops when story.json is no longer what this script last wrote (build_state.json), lists what
differs and writes nothing (mcp-server/story_build_guard.py). Copy the edits into this file, then run with --force.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "mcp-server"))
from story_build_guard import write_built_story  # noqa: E402
from tts_spec import story_line_spec  # noqa: E402

LABS = ROOT / "labs" / "mascot-motion"
STORY = ROOT / "web" / "public" / "stories" / "tsukimi"
SID = "tsukimi"
MANIFEST = json.loads((LABS / "audio" / "tsukimi.json").read_text(encoding="utf-8"))

# the lab's VOICES (gen_voices_vv.py): speaker, speed, pitch, intonation; pause length = synthesize_line's default
VOICES = {
    "narr": {"label": "ナレーター (青山龍星)", "speakerId": 84, "speedScale": 1.0, "pitchScale": 0.0, "intonationScale": 1.05, "pauseLengthScale": 1.08},
    "tanu": {"label": "タヌ (ずんだもん)", "speakerId": 3, "speedScale": 1.0, "pitchScale": 0.0, "intonationScale": 1.15, "pauseLengthScale": 1.08},
    "piyo": {"label": "ピヨ (春日部つむぎ)", "speakerId": 8, "speedScale": 1.05, "pitchScale": 0.02, "intonationScale": 1.2, "pauseLengthScale": 1.08},
    "daifuku": {"label": "ダイフク (もち子さん)", "speakerId": 80, "speedScale": 1.2, "pitchScale": 0.0, "intonationScale": 1.1, "pauseLengthScale": 1.08},
}
NAME = {"narr": "ナレーター", "tanu": "タヌ", "piyo": "ピヨ", "daifuku": "ダイフク"}

# world3.js layout (ENGAWA, TRAY_SLOTS, PLATE_SLOTS, TSUKI_CLOUDS, MOON_CLOSE) in 320x200 frame px
PLATE, TRAY, MOON = (132, 188), (172, 187), (270, 44)
TRAY_SLOTS = [(TRAY[0] + dx, TRAY[1] - 15 + dy) for dx, dy in [(-9, -4), (0, -4), (9, -4), (-4.5, -11.5), (4.5, -11.5), (0, -19)]]
PLATE_SLOTS = [(PLATE[0] + dx, PLATE[1] + dy) for dx, dy in [(-10.5, -4), (-3.5, -4), (3.5, -4), (10.5, -4), (-7, -10.5), (0, -10.5), (7, -10.5)]]
CLOUDS = [(270, 38, 14), (286, 57, 11), (254, 57, 11)]
EARS, USU = (148, 56), (190, 143)


def plain(ruby: str) -> str:
    return re.sub(r"\{([^|}]+)\|[^}]+\}", r"\1", ruby)


def line(lid: str, voice: str, ruby: str, vi: str, **extra) -> dict:
    """A voiced line from the lab's clip of the same voice + text (captions keep the 分かち書き spaces)."""
    clip = MANIFEST[f"{voice}|{ruby}"]
    ln = {
        "id": lid, "voice": voice, "speakerLabel": NAME[voice],
        "jaPlain": plain(ruby).replace(" ", ""),  # what the lab sent to VOICEVOX (it pauses at every space)
        "jaRuby": ruby, "vi": vi,
    }
    ln.update(extra)
    mp3 = STORY / "audio" / f"{lid}.mp3"
    mp3.parent.mkdir(parents=True, exist_ok=True)
    # +5 dB for every clip (the lab's balance between voices kept; loudest peak -3 dBFS): soft onsets such as the
    # breath of ふーっ stay above the -40 dB onset threshold of the A/V sync test once mixed into the video
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(LABS / clip["file"]),
                    "-ac", "1", "-af", "volume=5dB", "-codec:a", "libmp3lame", "-b:a", "48k", str(mp3)], check=True)
    ln.update({
        "audioUrl": f"/stories/{SID}/audio/{lid}.mp3",
        "durationSec": clip["dur"],
        "ttsHash": story_line_spec(ln, VOICES).fingerprint(),
        "mouth": clip["mouth"],
    })
    return ln


def who(pid: str, **mv) -> dict:
    return {"who": pid, **mv}


def engawa_people(tanu: str = "sit", piyo: str = "sit", daifuku: str = "sit") -> dict:
    # tsukimi_src.js: show(tanu, 98, 186, 1.7, 1) · show(daifuku, 216, 187, 1.7, -1) · show(piyo, 266, 185, 1.7, -1)
    # tap a friend outside the mini-games and it answers (the lab episodes' "chạm các bạn"): a gesture layered on
    # what it is doing (`over`), a little hop, a sound
    return {
        "tanu": {"kind": "mascot:tanu", "x": 98, "y": 186, "scale": 1.7, "face": "right", "pose": tanu, "seed": 0.2,
                 "onTap": {"over": "wave", "hop": 0.4, "sfx": "pop"}},
        "daifuku": {"kind": "mascot:daifuku", "x": 216, "y": 187, "scale": 1.7, "face": "left", "pose": daifuku, "seed": 2.3,
                    "onTap": {"over": "laugh", "sfx": "heart"}},
        "piyo": {"kind": "mascot:piyo", "x": 266, "y": 185, "scale": 1.7, "face": "left", "pose": piyo, "seed": 1.1,
                 "onTap": {"over": "happy", "hop": 0.5, "sfx": "pop"}},
    }


COUNT = [("ひとつ！", "Một cái!"), ("ふたつ！", "Hai cái!"), ("みっつ！", "Ba cái!"), ("よっつ！", "Bốn cái!"), ("いつつ！", "Năm cái!"), ("むっつ！", "Sáu cái!")]
COUNT_TELOP = ["1 cái", "2 cái", "3 cái", "4 cái", "5 cái", "6 cái"]


def count_line(n: int, lid: str) -> dict:
    ja, vi = COUNT[n - 1]
    return line(lid, "piyo", ja, vi, telop={"text": ja.rstrip("！"), "sub": COUNT_TELOP[n - 1], "color": "gold", "x": 54, "y": 58})


def dango_drag(plate_slots: list[int], tray_slots: list[int]) -> list[dict]:
    # top of the pile last (a press takes the nearest dango; autoplay lifts the top one)
    return [{"id": f"dango{t + 1}", "item": "dango", "pool": "dango",
             "from": [round(PLATE_SLOTS[p][0], 1), round(PLATE_SLOTS[p][1], 1)],
             "to": [round(TRAY_SLOTS[t][0], 1), round(TRAY_SLOTS[t][1], 1)]}
            for p, t in zip(plate_slots, tray_slots)]


def build() -> dict:
    scenes = []
    # A. dusk falls on the village; the three walk home under the rising full moon
    scenes.append({
        "id": "village_dusk", "type": "cinema_intro", "backdrop": "set:village", "actors": [],
        "set": {"cam": 430, "tod": 1.0, "todTo": 1.8, "todSpeed": 0.085, "fullMoon": True},
        "titleCard": {"title": "お{月見|つきみ}", "subtitle": "Ngắm trăng rằm — đếm đồ vật: ひとつ・ふたつ・みっつ…", "credit": "タヌ劇場 · N5"},
        "actionLabel": "BẮT ĐẦU",
        "stamp": "ころころ村 · 十五夜",
        "people": {
            "daifuku": {"kind": "mascot:daifuku", "x": -72, "y": 178, "scale": 1, "face": "right", "pose": "walk", "seed": 2.3},
            "piyo": {"kind": "mascot:piyo", "x": -44, "y": 176, "scale": 1, "face": "right", "pose": "walk", "seed": 1.1},
            "tanu": {"kind": "mascot:tanu", "x": -14, "y": 174, "scale": 1, "face": "right", "pose": "walk", "seed": 0.2},
        },
        "cues": [
            {"at": 0, "people": [who("tanu", walkTo=196, speed=30), who("piyo", walkTo=166, speed=30), who("daifuku", walkTo=136, speed=28)]},
            {"line": 1, "people": [who("tanu", face="left", do="wave")]},
            {"line": 1, "delay": 2.2, "people": [who("tanu", do="happy"), who("piyo", do="happy"), who("daifuku", do="happy")]},
        ],
        "labels": [
            {"text": "{満月|まんげつ}", "sub": "trăng tròn", "x": 96, "y": 26, "to": [72, 34], "afterLine": 0},
            {"text": "お{月見|つきみ}", "sub": "ngắm trăng", "x": 196, "y": 122, "to": [196, 140], "afterLine": 1},
        ],
        "lines": [
            line("t01", "narr", "{今夜|こんや}は、{十五夜|じゅうごや}です。", "Đêm nay là đêm rằm tháng Tám.", waitSec=3.0),
            line("t02", "tanu", "みんなで お{月見|つきみ}を しよう！", "Cả nhóm cùng ngắm trăng nào!", waitSec=1.6, emote="note", emoteWho="piyo"),
        ],
        "holdSec": 13,
    })
    # B1. on the engawa: put the dango on the sanbō, counting them
    scenes.append({
        "id": "engawa_count", "type": "cinema_dialogue", "backdrop": "set:engawa", "actors": [],
        "set": {"plate": 2, "tray": 0}, "stamp": "えんがわ · 十五夜",
        "people": engawa_people(),
        "cues": [
            {"line": 0, "people": [who("piyo", do="count_up")]},
            *[{"step": k, "people": [who("piyo", do="count_up"), who("tanu", do="nod")]} for k in range(1, 6)],
            *[{"step": k, "delay": 0.9, "people": [who("tanu", do="sit")]} for k in range(1, 6)],
        ],
        "labels": [
            # above the heads, never on a face: the plate's tag right of タヌ, the stand's left of ダイフク
            {"text": "お{団子|だんご}", "sub": "bánh dango", "x": 146, "y": 100, "to": [134, 176], "afterLine": 0},
            {"text": "{三方|さんぼう}", "sub": "khay sanbō", "x": 196, "y": 86, "to": [176, 150], "afterLine": 0},
        ],
        "lines": [line("t03", "piyo", "お{団子|だんご}を {並|なら}べよう！", "Mình xếp bánh dango nào!", waitSec=0.9)],
        "interaction": {
            "type": "drag", "hint": "Kéo bánh dango từ đĩa lên khay sanbō — Piyo sẽ đếm",
            "items": dango_drag([6, 5, 4, 3, 2], [0, 1, 2, 3, 4]),
            "stepLines": [count_line(n, f"t04_{n}") for n in range(1, 6)],
        },
    })
    # B2. Daifuku cannot wait: one dango is gone
    scenes.append({
        "id": "engawa_paku", "type": "cinema_dialogue", "backdrop": "set:engawa", "actors": [],
        "set": {"plate": 2, "tray": 5},
        "people": engawa_people(),
        "cues": [
            {"at": 1.0, "people": [who("daifuku", do="sneak_eat")]},
            {"at": 1.4, "set": {"tray": 4}},  # sneak_eat emits `grab` at 0.4 s: the top dango goes into its mouth
            {"line": 1, "people": [who("piyo", do="surprise", hop=0.6)]},
            {"line": 2, "people": [who("daifuku", do="sit")]},
            {"line": 3, "people": [who("tanu", do="laugh")]},
            {"line": 3, "delay": 1.4, "people": [who("tanu", do="sit"), who("piyo", do="sit")]},
        ],
        "labels": [
            {"text": "{食|た}べちゃった", "sub": "lỡ ăn mất", "x": 216, "y": 104, "to": [216, 124], "afterLine": 2},
            {"text": "あと ふたつ", "sub": "còn hai cái nữa", "x": 98, "y": 104, "to": [98, 124], "afterLine": 3},
        ],
        "lines": [
            # quiet line: daifuku's sneak_eat sounds itself (grab → pop, chomp ×2 → chomp), as in the lab episode
            line("t05", "daifuku", "ぱくっ！", "Ực!", waitSec=1.55, sfx="none", emote="heart", emoteWho="daifuku"),
            line("t06", "piyo", "あっ！ ダイフク！", "Ơ kìa, Daifuku!", emote="shock", emoteWho="piyo", camera="punch"),
            line("t07", "daifuku", "えへへ… ひとつ {食|た}べちゃった。", "Hì hì… tớ lỡ ăn mất một cái rồi.", emote="sweat", emoteWho="daifuku"),
            line("t08", "tanu", "あと ふたつ！", "Còn hai cái nữa!", telop={"text": "あと ふたつ", "sub": "còn 2 cái", "color": "shu"}),
        ],
    })
    # B3. two more: いつつ、むっつ
    scenes.append({
        "id": "engawa_count2", "type": "cinema_dialogue", "backdrop": "set:engawa", "actors": [],
        "set": {"plate": 0, "tray": 4},
        "people": engawa_people(),
        "cues": [
            *[{"step": k, "people": [who("piyo", do="count_up"), who("tanu", do="nod")]} for k in (1, 2)],
            *[{"step": k, "delay": 0.9, "people": [who("tanu", do="sit")]} for k in (1, 2)],
            {"done": True, "people": [who(p, do="happy") for p in ("tanu", "piyo", "daifuku")]},
        ],
        "lines": [],
        "holdSec": 0.6,
        "interaction": {
            "type": "drag", "hint": "Thêm 2 cái nữa cho đủ sáu",
            "items": dango_drag([1, 0], [4, 5]),
            "stepLines": [count_line(n, f"t09_{n}") for n in (5, 6)],
            "doneLine": line("t10", "narr", "お{団子|だんご}が むっつ {並|なら}びました。", "Sáu chiếc bánh dango đã xếp xong."),
        },
    })
    # C. clouds hide the moon: tap them and Piyo blows them away
    blow_cues = []
    for i in range(3):
        sid = f"cloud{i + 1}"
        blow_cues += [{"spot": sid, "people": [who("piyo", face="right", do="blow")]},
                      {"spot": sid, "delay": 0.46, "set": {sid: True}}]  # blow emits `puff` at 0.46 s
    scenes.append({
        "id": "engawa_clouds", "type": "cinema_dialogue", "backdrop": "set:engawa", "actors": [],
        "set": {"plate": 0, "tray": 6},
        "people": engawa_people(tanu="moon_gaze", piyo="moon_gaze", daifuku="moon_gaze"),
        "cues": [
            {"at": 0, "people": [who(p, face="right") for p in ("tanu", "piyo", "daifuku")]},
            {"line": 1, "people": [who("piyo", do="happy", hop=0.8)]},
            {"line": 1, "delay": 1.4, "people": [who("piyo", do="sit")]},
            *blow_cues,
            {"done": True, "people": [who(p, do="moon_gaze") for p in ("tanu", "piyo", "daifuku")]},
        ],
        "labels": [{"text": "{雲|くも}", "sub": "mây", "x": 226, "y": 22, "to": [262, 36], "afterLine": 0}],
        "lines": [
            line("t11", "tanu", "でも、{雲|くも}で {月|つき}が {見|み}えないね。", "Nhưng mây che mất, chẳng thấy trăng đâu.", waitSec=0.6),
            line("t12", "piyo", "ピヨが ふきとばす！", "Để Piyo thổi bay mây đi!", emote="sparkle", emoteWho="piyo"),
        ],
        "interaction": {
            "type": "tap", "hint": "Chạm vào từng đám mây — Piyo sẽ thổi bay",
            "spots": [{"id": f"cloud{i + 1}", "x": x, "y": y, "r": r + 2,
                       # the whoosh is the blow's own `puff` key (0.46 s in), as in the lab episode
                       "line": line(f"t13_{i + 1}", "piyo", "ふーっ！", "Phù!")} for i, (x, y, r) in enumerate(CLOUDS)],
            "doneDelaySec": 1.0,
            "doneLines": [
                line("t14", "piyo", "わあ、まるい {月|つき}！", "Oa, trăng tròn quá!", bgm="night",
                     telop={"text": "まるい", "sub": "tròn", "color": "gold"}),
                line("t15", "tanu", "きれいですね。", "Đẹp quá nhỉ.", telop={"text": "きれい", "sub": "đẹp", "color": "white"}),
            ],
        },
    })
    # D. the moon close-up: a rabbit pounding mochi
    scenes.append({
        "id": "moon_rabbit", "type": "cinema_dialogue", "backdrop": "set:moon_close", "actors": [],
        "set": {"rabbit": 0}, "bgm": "night",
        "cues": [{"at": 1.0, "set": {"rabbit": 1}}],
        "labels": [
            {"text": "うさぎ", "sub": "con thỏ", "x": 112, "y": 30, "to": list(EARS), "afterLine": 0},
            {"text": "おもちを つく", "sub": "giã bánh mochi", "x": 236, "y": 176, "to": list(USU), "afterLine": 1},
        ],
        "lines": [
            line("t16", "tanu", "{月|つき}に うさぎが いるよ。", "Trên mặt trăng có một chú thỏ đấy.", waitSec=1.8),
            line("t17", "piyo", "ほんとうだ！ おもちを ついてる！", "Thật kìa! Nó đang giã bánh mochi!", waitSec=0.8),
        ],
        "holdSec": 9,
    })
    # E. back on the engawa: Daifuku is a mochi too — then everyone eats
    scenes.append({
        "id": "engawa_eat", "type": "cinema_dialogue", "backdrop": "set:engawa", "actors": [],
        "set": {"clear": True, "plate": 0, "tray": 6}, "bgm": "night",
        "people": engawa_people(tanu="moon_gaze"),
        "cues": [
            {"line": 0, "delay": 3.2, "people": [who("tanu", do="laugh"), who("piyo", do="laugh")]},
            {"line": 1, "people": [who(p, do="sit") for p in ("tanu", "piyo", "daifuku")]},
            {"line": 2, "people": [who(p, do="happy") for p in ("tanu", "piyo", "daifuku")]},
            # each takes a dango from the top of the stand
            {"line": 2, "delay": 1.3, "set": {"tray": 5}, "people": [who("tanu", do="eat")]},
            {"line": 2, "delay": 1.55, "set": {"tray": 4}, "people": [who("daifuku", do="eat")]},
            {"line": 2, "delay": 1.8, "set": {"tray": 3}, "people": [who("piyo", do="eat")]},
            {"line": 2, "delay": 3.0, "people": [who(p, do="happy") for p in ("tanu", "piyo", "daifuku")]},
        ],
        "lines": [
            line("t18", "daifuku", "おもち…？ ぼくの こと？", "Mochi…? Nói tớ đấy à?", waitSec=0.6, emote="question", emoteWho="daifuku"),
            line("t19", "tanu", "みんなで {食|た}べよう！", "Cả nhóm cùng ăn nào!", waitSec=1.4, emote="sweat", emoteWho="daifuku"),
            line("t20", "tanu", "いただきます！", "Mời cả nhà ăn!", emote="heart", emoteWho="tanu"),
        ],
        "holdSec": 15,
    })
    scenes.append({
        "id": "tsukimi_end", "type": "cinema_outro", "backdrop": "set:engawa", "actors": [],
        "set": {"clear": True, "plate": 0, "tray": 3}, "bgm": "night",
        "people": engawa_people(tanu="happy", piyo="happy", daifuku="happy"),
        "summary": "ひとつ・ふたつ・みっつ・よっつ・いつつ・むっつ — đếm đồ vật bằng 〜つ",
        "outroLabels": {"reading": "📖 ĐỌC BÀI & LÀM QUIZ →"},
        "lines": [],
    })

    by_id = {ln["id"]: ln for sc in scenes for ln in sc.get("lines", [])}
    by_id.update({ln["id"]: ln for sc in scenes for ln in (sc.get("interaction") or {}).get("doneLines", [])})
    for sc in scenes:
        inter = sc.get("interaction") or {}
        if inter.get("doneLine"):
            by_id[inter["doneLine"]["id"]] = inter["doneLine"]

    def sentence(src: str, rid: str, **hl) -> dict:
        ln = by_id[src]
        out = {k: ln[k] for k in ("voice", "speakerLabel", "jaPlain", "jaRuby", "vi", "audioUrl", "durationSec", "ttsHash", "mouth")}
        return {"id": rid, **out, **hl}

    reading = {
        "sectionTitle": "お月見の夜",
        "subtitle": "Bài đọc · Đêm ngắm trăng rằm",
        "sentences": [
            sentence("t01", "r01", highlightVocabIds=["juugoya"]),
            sentence("t02", "r02", highlightVocabIds=["tsukimi"], highlightGrammarIds=["g_ou"]),
            sentence("t03", "r03", highlightVocabIds=["dango", "naraberu"], highlightGrammarIds=["g_ou"]),
            sentence("t07", "r04", highlightVocabIds=["taberu"], highlightGrammarIds=["g_tsu", "g_chatta"]),
            sentence("t08", "r05", highlightGrammarIds=["g_ato"]),
            sentence("t10", "r06", highlightVocabIds=["dango", "naraberu"], highlightGrammarIds=["g_tsu"]),
            sentence("t11", "r07", highlightVocabIds=["kumo", "mieru"]),
            sentence("t14", "r08", highlightVocabIds=["marui"]),
            sentence("t15", "r09", highlightVocabIds=["kirei"]),
            sentence("t16", "r10", highlightVocabIds=["usagi"]),
        ],
        "chapters": [
            {"id": "ch1", "title": "{十五夜|じゅうごや}", "titleVi": "Đêm rằm", "sentenceIds": ["r01", "r02"], "scene": "village_dusk"},
            {"id": "ch2", "title": "お{団子|だんご}を {数|かぞ}える", "titleVi": "Đếm bánh dango", "sentenceIds": ["r03", "r04", "r05", "r06"], "scene": "engawa_count"},
            {"id": "ch3", "title": "まるい {月|つき}", "titleVi": "Vầng trăng tròn", "sentenceIds": ["r07", "r08", "r09", "r10"], "scene": "engawa_clouds"},
        ],
        "vocab": [
            {"id": "tsukimi", "word": "お月見", "reading": "おつきみ", "level": "N4", "partOfSpeech": "Danh từ", "meaningVi": "Ngắm trăng", "hanViet": "NGUYỆT KIẾN", "note": "Ngắm trăng rằm mùa thu, bày bánh dango và cỏ susuki."},
            {"id": "juugoya", "word": "十五夜", "reading": "じゅうごや", "level": "N4", "partOfSpeech": "Danh từ", "meaningVi": "Đêm rằm (trung thu)", "hanViet": "THẬP NGŨ DẠ", "note": "Đêm 15 tháng 8 âm lịch."},
            {"id": "dango", "word": "団子", "reading": "だんご", "level": "N4", "partOfSpeech": "Danh từ", "meaningVi": "Bánh dango (viên bột nếp)", "hanViet": "ĐOÀN TỬ", "note": "Thường nói lịch sự: お団子."},
            {"id": "naraberu", "word": "並べる", "reading": "ならべる", "level": "N4", "partOfSpeech": "Động từ nhóm 2", "meaningVi": "Xếp, bày thành hàng", "hanViet": "TỊNH", "forms": ["並べよう", "並びました"]},
            {"id": "taberu", "word": "食べる", "reading": "たべる", "level": "N5", "partOfSpeech": "Động từ nhóm 2", "meaningVi": "Ăn", "hanViet": "THỰC", "forms": ["食べちゃった", "食べよう"]},
            {"id": "kumo", "word": "雲", "reading": "くも", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Mây", "hanViet": "VÂN"},
            {"id": "mieru", "word": "見える", "reading": "みえる", "level": "N4", "partOfSpeech": "Động từ nhóm 2", "meaningVi": "Nhìn thấy được", "hanViet": "KIẾN", "forms": ["見えない"]},
            {"id": "marui", "word": "まるい", "reading": "まるい", "level": "N5", "partOfSpeech": "Tính từ い", "meaningVi": "Tròn"},
            {"id": "kirei", "word": "きれい", "reading": "きれい", "level": "N5", "partOfSpeech": "Tính từ な", "meaningVi": "Đẹp"},
            {"id": "usagi", "word": "うさぎ", "reading": "うさぎ", "level": "N5", "partOfSpeech": "Danh từ", "meaningVi": "Con thỏ", "note": "Người Nhật thấy hình con thỏ giã bánh mochi trên mặt trăng."},
        ],
        "grammar": [
            {"id": "g_tsu", "pattern": "ひとつ・ふたつ・みっつ… (〜つ)", "level": "N5", "meaningVi": "Đếm đồ vật (1–9 cái)",
             "explanation": "Số đếm chung cho đồ vật: ひとつ, ふたつ, みっつ, よっつ, いつつ, むっつ, ななつ, やっつ, ここのつ (10 = とお).",
             "exampleJa": "お団子がむっつ並びました。", "exampleRuby": "お{団子|だんご}が むっつ {並|なら}びました。", "exampleVi": "Sáu chiếc bánh dango đã xếp xong."},
            {"id": "g_ato", "pattern": "あと + số lượng", "level": "N5", "meaningVi": "Còn … nữa",
             "explanation": "あと đứng trước số lượng: phần còn thiếu để đủ.",
             "exampleJa": "あとふたつ！", "exampleRuby": "あと ふたつ！", "exampleVi": "Còn hai cái nữa!"},
            {"id": "g_ou", "pattern": "V-よう / V-おう (ý chí)", "level": "N5", "meaningVi": "Rủ rê: …nào!",
             "explanation": "Thể ý chí rủ cùng làm: しよう (する), 並べよう (並べる), 食べよう (食べる).",
             "exampleJa": "みんなでお月見をしよう！", "exampleRuby": "みんなで お{月見|つきみ}を しよう！", "exampleVi": "Cả nhóm cùng ngắm trăng nào!"},
            {"id": "g_chatta", "pattern": "V-ちゃった (= V-てしまった)", "level": "N4", "meaningVi": "Lỡ … mất rồi",
             "explanation": "Văn nói của 〜てしまった: làm xong rồi (thường là lỡ làm).",
             "exampleJa": "ひとつ食べちゃった。", "exampleRuby": "ひとつ {食|た}べちゃった。", "exampleVi": "Lỡ ăn mất một cái rồi."},
        ],
        "quiz": [
            {"id": "q1", "questionJa": "{三方|さんぼう}に お{団子|だんご}を いくつ {並|なら}べましたか。", "questionVi": "Cuối cùng có mấy cái bánh dango trên khay sanbō?",
             "options": [{"ja": "よっつ"}, {"ja": "いつつ"}, {"ja": "むっつ"}], "correctIndex": 2, "explanationVi": "ナレーター: 「お団子がむっつ並びました」 → sáu cái."},
            {"id": "q2", "questionJa": "ダイフクは なにを しましたか。", "questionVi": "Daifuku đã làm gì?",
             "options": [{"ja": "お{団子|だんご}を ひとつ {食|た}べちゃった。"}, {"ja": "{雲|くも}を ふきとばした。"}, {"ja": "おもちを ついた。"}], "correctIndex": 0, "explanationVi": "「えへへ… ひとつ食べちゃった」 — lỡ ăn mất một cái."},
            {"id": "q3", "questionJa": "{月|つき}に なにが いますか。", "questionVi": "Trên mặt trăng có gì?",
             "options": [{"ja": "ねこ"}, {"ja": "うさぎ"}, {"ja": "ピヨ"}], "correctIndex": 1, "explanationVi": "「月にうさぎがいるよ」 — một chú thỏ giã bánh mochi."},
        ],
    }

    story = {
        "id": SID, "engine": "cinema", "series": "タヌ劇場 · dàn mascot vẽ bằng code (bản lên engine từ labs/mascot-motion/tsukimi.html)",
        "titleJa": "お月見", "titleVi": "Ngắm trăng rằm cùng タヌ, ピヨ, ダイフク", "level": "JLPT N5",
        "author": "jp-pixel-studio", "palette": "tsukimi",
        "artQuality": {"outlineColor": "#2a1a14", "minOutlineCompliance": 0.9, "maxOrphanRatio": 0.1},
        "bgm": "calm", "brand": "jp-pixel-story.vn",
        "voices": VOICES,
        "assets": {"backgrounds": {}, "portraits": {}, "items": {"dango": f"/stories/{SID}/assets/items/dango.png"}},
        "cast": {},
        "characterCard": {
            "nameJa": "タヌ・ピヨ・ダイフク", "subtitle": "ころころ{村|むら}の なかよし",
            "facts": [
                {"label": "タヌ", "value": "たぬき · リーダー (con lửng tanuki, trưởng nhóm)"},
                {"label": "ピヨ", "value": "ひよこ · {数|かぞ}えるのが {好|す}き (gà con, thích đếm)"},
                {"label": "ダイフク", "value": "いちご{大福|だいふく} · ??? (bánh daifuku dâu · ???)", "locked": True},
            ],
        },
        "scenes": scenes,
        "reading": reading,
    }
    return story


def write_catalog(story: dict) -> None:
    idx_path = ROOT / "web" / "public" / "stories" / "index.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    entry = {
        "id": SID, "category": "story", "kind": "engine", "thumbStyle": "image", "thumbImage": f"stories/{SID}/thumb.png",
        "artBadge": "🌕 TẬP MASCOT", "titleJa": "お月見", "titleVi": "Ngắm trăng rằm — đếm đồ vật bằng 〜つ",
        "level": "JLPT N5",
        "description": "Tập mascot お月見 lên engine chính: タヌ, ピヨ, ダイフク xếp bánh dango (Piyo đếm ひとつ…むっつ), "
                       "chạm mây để Piyo thổi bay, thỏ giã bánh trên mặt trăng. Giọng VOICEVOX nhép miệng theo mora, "
                       "có ふりがな / Dịch, đọc bài, quiz và Daily Dictation.",
        "sceneCount": len(story["scenes"]), "vocabCount": len(story["reading"]["vocab"]),
        "grammarCount": len(story["reading"]["grammar"]), "quizCount": len(story["reading"]["quiz"]),
        "theme": "tsukimi",
    }
    stories = [s for s in idx["stories"] if s["id"] != SID]
    at = next((i for i, s in enumerate(stories) if s.get("category") == "story"), len(stories))
    stories.insert(at, entry)
    idx["stories"] = stories
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    force = "--force" in sys.argv[1:]
    st = build()
    res = write_built_story(STORY / "story.json", json.dumps(st, ensure_ascii=False, indent=1) + "\n",
                            Path(__file__).with_name("build_state.json"), force=force)
    if not res["written"]:
        print(f"{STORY.relative_to(ROOT)}/story.json was edited after this script last wrote it (タヌ Studio or by hand).")
        print("Not overwritten. What differs from this build:\n  " + "\n  ".join(res["edited"]))
        print("Copy the edits you want to keep into art-src/tsukimi/build_story.py, then run it again with --force.")
        sys.exit(2)
    if res["edited"]:
        print("--force: overwrote the edits at " + ", ".join(res["edited"]))
    write_catalog(st)
    n = sum(1 for _ in (STORY / "audio").glob("*.mp3"))
    print(f"wrote {STORY.relative_to(ROOT)}/story.json, {n} MP3s, catalog entry '{SID}'")
