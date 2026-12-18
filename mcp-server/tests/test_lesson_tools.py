"""タヌ Studio by command (lesson_tools.py, the MCP lesson_* / character_* tools): a lesson made, edited, voiced,
checked and packaged on a scratch lessons folder, with copies of the Studio's data and a stand-in VOICEVOX — nothing
is written into web/public or labs/. The pictures and the MP4 run in exporter/tests/mcp.e2e.mjs (a browser)."""

from __future__ import annotations

import io
import json
import os
import math
import shutil
import struct
import threading
import wave
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest

import lesson_package
import lesson_tools as lt

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is needed for the studio's lesson.js")


class _FakeVoicevox(BaseHTTPRequestHandler):
    """audio_query + synthesis: a real WAV of 0.12 s per mora (a 220 Hz tone)"""

    spoken: list[str] = []
    sung: list[list[dict]] = []
    # how this VOICEVOX reads kanji (its moras are the text with these words in katakana): 日本 as ニッポン, as the real one
    yomi = {"今日": "キョオ", "天気": "テンキ", "元気": "ゲンキ", "月": "ツキ", "一日": "イチニチ", "日本": "ニッポン", "朝": "アサ", "来": "キ"}

    def log_message(self, *args) -> None:  # noqa: D401
        pass

    def do_POST(self) -> None:  # noqa: N802
        u = urlparse(self.path)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if u.path == "/audio_query":
            text = parse_qs(u.query).get("text", [""])[0]
            _FakeVoicevox.spoken.append(text)
            said = text
            for word, kana in sorted(_FakeVoicevox.yomi.items(), key=lambda kv: -len(kv[0])):
                said = said.replace(word, kana)
            moras = [{"text": c, "consonant": "k", "consonant_length": 0.04, "vowel": "a", "vowel_length": 0.08, "pitch": 5.5}
                     for c in said if c not in "、。！？!? "]
            out = json.dumps({"accent_phrases": [{"moras": moras, "accent": 1, "pause_mora": None}], "speedScale": 1, "pitchScale": 0,
                              "intonationScale": 1, "volumeScale": 1, "prePhonemeLength": 0.1, "postPhonemeLength": 0.1,
                              "outputSamplingRate": 24000, "outputStereo": False, "kana": text}).encode()
            ctype = "application/json"
        elif u.path == "/sing_frame_audio_query":
            # the song API: each note → its frames (a rest pau, a sung note "k" + its vowel), a flat f0 on the note
            notes = json.loads(body or b"{}")["notes"]
            _FakeVoicevox.sung.append(notes)
            phonemes, f0 = [], []
            vowel = {"あ": "a", "い": "i", "う": "u", "え": "e", "お": "o"}
            for n in notes:
                L = n["frame_length"]
                if n["key"] is None:
                    phonemes.append({"phoneme": "pau", "frame_length": L, "note_id": None})
                    f0 += [0.0] * L
                else:
                    v = vowel.get(n["lyric"][-1], "a")
                    phonemes += [{"phoneme": "k", "frame_length": min(2, L - 1), "note_id": None}, {"phoneme": v, "frame_length": L - min(2, L - 1), "note_id": None}]
                    f0 += [440.0 * 2 ** ((n["key"] - 69) / 12)] * L
            out = json.dumps({"f0": f0, "volume": [0.1] * len(f0), "phonemes": phonemes, "volumeScale": 1, "outputSamplingRate": 24000,
                              "outputStereo": False}).encode()
            ctype = "application/json"
        elif u.path == "/frame_synthesis":
            q = json.loads(body or b"{}")
            rate = q.get("outputSamplingRate", 24000)
            frames = sum(p["frame_length"] for p in q["phonemes"])
            buf = io.BytesIO()
            # sung on the query's pitch (song_maker's pitch check hears it in tune), silent on the rests
            per = rate * 256 / 24000
            pcm, phase = [], 0.0
            for k, hz in enumerate(q.get("f0") or [0.0] * frames):
                for _ in range(round((k + 1) * per) - round(k * per)):
                    phase += 2 * math.pi * hz / rate
                    pcm.append(int(4000 * math.sin(phase)) if hz > 0 else 0)
            with wave.open(buf, "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(rate)
                w.writeframes(struct.pack(f"<{len(pcm)}h", *pcm))
            out, ctype = buf.getvalue(), "audio/wav"
        elif u.path == "/synthesis":
            q = json.loads(body or b"{}")
            n = len((q.get("accent_phrases") or [{}])[0].get("moras") or [])
            rate, sec = 24000, 0.12 * n + q.get("prePhonemeLength", 0) + q.get("postPhonemeLength", 0)
            buf = io.BytesIO()
            with wave.open(buf, "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(rate)
                w.writeframes(b"".join(struct.pack("<h", int(6000 * math.sin(i / rate * 2 * math.pi * 220))) for i in range(int(sec * rate))))
            out, ctype = buf.getvalue(), "audio/wav"
        else:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.end_headers()
        self.wfile.write(out)


@pytest.fixture()
def studio(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    stories = tmp_path / "public" / "stories"
    stories.mkdir(parents=True)
    (stories / "index.json").write_text('{\n  "stories": []\n}\n', encoding="utf-8")
    monkeypatch.setattr(lt.studio(), "STORIES_DIR", stories)
    labs = tmp_path / "labs"
    labs.mkdir()
    for name, env in (("characters.json", "CHARACTERS_JSON"), ("motions.json", "MOTIONS_JSON"), ("scenes.json", "SCENES_JSON")):
        shutil.copy(lt.LABS / name, labs / name)
        monkeypatch.setenv(env, str(labs / name))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), _FakeVoicevox)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("VOICEVOX_URL", f"http://127.0.0.1:{srv.server_address[1]}")
    _FakeVoicevox.spoken = []
    _FakeVoicevox.sung = []
    yield {"stories": stories, "labs": labs, "out": tmp_path / "out"}
    srv.shutdown()


def _story(stories: Path, lid: str) -> dict:
    return json.loads((stories / lid / "story.json").read_text(encoding="utf-8"))


def test_list_says_what_a_lesson_can_use(studio) -> None:
    res = lt.lesson_list()
    info = res["studio"]
    assert res["lessons"] == []
    assert set(info["voices"]) == {"narr", "tanu", "piyo", "daifuku", "neko", "tsuru"}
    assert info["sets"]["village"] == {"feet": 174, "params": {"tod": {"min": 0, "max": 2, "step": 0.01, "what": "giờ (0 ngày → 1 hoàng hôn → 2 đêm)"},
                                                                "cam": {"min": 0, "max": 900, "step": 1, "what": "máy quay x"},
                                                                "matsuri": {"min": 0, "max": 1, "step": 1,
                                                                            "what": "lễ hội: quầy 屋台 (máy quay x 230…820) và đèn lồng 提灯, sáng về đêm"}}}
    assert info["sets"]["plain"]["params"] == {} and set(info["sets"]["engawa"]["params"]) == {"clear", "dango", "plate"}
    assert {"set_game", "set_game_item", "add_game_item"} <= set(info["ops"])
    assert info["sets"]["snow"]["feet"] == 168
    assert {"tanu", "piyo", "daifuku", "neko", "tsuru"} <= set(info["characters"])
    assert {"wave", "nod", "hug_one.A", "hug_one.B"} <= set(info["actions"])
    assert "engawa_tsukimi" in info["stagedScenes"]
    assert {"add_line", "add_cue", "add_drag_game", "insert_staged_scene", "put_scene", "set_person"} <= set(info["ops"])
    # the vibe names the validator takes: an agent picks one instead of guessing ('village' is a set, not a bgm)
    assert {"ukulele", "calm", "none"} <= set(res["vibe"]["bgm"]) and "village" not in res["vibe"]["bgm"]
    assert {"moonlit", "golden"} <= set(res["vibe"]["light"]) and "snow" in res["vibe"]["overlays"]
    assert "sparkle" in res["vibe"]["emote"] and "ding" in res["vibe"]["sfx"]


def test_a_lesson_made_by_commands_voiced_checked_and_packaged(studio) -> None:
    stories = studio["stories"]
    made = lt.lesson_create("aisatsu", "あいさつ", "Chào hỏi", author="Lớp cô Lan", license="CC BY 4.0")
    assert made["created"] and made["entry"]["id"] == "aisatsu"
    assert json.loads((stories / "index.json").read_text(encoding="utf-8"))["stories"][0]["id"] == "aisatsu"
    assert [s["id"] for s in made["scenes"]] == ["intro", "talk"]
    assert made["needs_voice"] == ["l01", "l02", "l03"]
    assert _story(stories, "aisatsu")["author"] == "Lớp cô Lan"

    ops = [
        {"op": "add_line", "scene": "talk", "voice": "tanu", "ja": "{元気|げんき}ですか。", "vi": "Khỏe không?"},
        {"op": "add_cue", "line": "l04", "who": "tanu", "action": "nod", "delay": 0.3},
        {"op": "set_person", "scene": "talk", "person": "piyo", "x": 210},
        {"op": "insert_staged_scene", "name": "engawa_tsukimi", "id": "moon"},
        {"op": "add_line", "scene": "moon", "ja": "お{月|つき}さま、きれい！", "vi": "Trăng đẹp quá!"},
        {"op": "add_drag_game", "scene": "moon", "hint": "KÉO CHỮ", "items": [
            {"label": "つき", "labelVi": "trăng", "from": [60, 180], "to": [250, 60]},
            {"label": "だんご", "labelVi": "bánh", "from": [120, 180], "to": [200, 150]}],
         "doneLine": {"ja": "できた！", "voice": "tanu"}},
    ]
    ed = lt.lesson_edit("aisatsu", ops, base_version=made["version"])
    assert ed["saved"], ed
    assert [r["op"] for r in ed["results"]] == [o["op"] for o in ops]
    assert ed["results"][3]["people"] == ["tanu", "daifuku", "piyo"]
    assert ed["results"][5]["clashes"] == []
    paths = [c["path"] for c in ed["changes"]]
    assert "scenes[1 talk].people.piyo.x" in paths and {"path": "scenes", "before": ["intro", "talk"], "after": ["intro", "talk", "moon"]} in ed["changes"]
    assert ed["needs_voice"] == ["l01", "l02", "l03", "l04", "l05", "l06"]
    # not voiced yet: saved anyway, and said once (needs_voice), not again per line in the quick check and the issues
    assert ed["issues"] == ["[Missing audioUrl] 6 line(s) of needs_voice: lesson_voice makes them"], ed["issues"]
    assert not [w for w in ed["quick"]["warnings"] if w.startswith("[Audio]")], ed["quick"]
    st = _story(stories, "aisatsu")
    talk = st["scenes"][1]
    assert talk["lines"][2] == {"id": "l04", "voice": "tanu", "speakerLabel": "タヌ", "jaPlain": "元気ですか。", "jaRuby": "{元気|げんき}ですか。", "vi": "Khỏe không?"}
    assert {"line": 2, "delay": 0.3, "people": [{"who": "tanu", "do": "nod"}]} in talk["cues"]
    assert st["scenes"][2]["interaction"]["doneLine"]["id"] == "l06"

    # an edit from an old version is never written over the newer file
    stale = lt.lesson_edit("aisatsu", [{"op": "set_line", "line": "l02", "vi": "x"}], base_version=made["version"])
    assert stale["conflict"] and not stale["saved"] and stale["version"] == ed["version"]
    # all or nothing: a bad op leaves the file as it was
    before = (stories / "aisatsu" / "story.json").read_text(encoding="utf-8")
    with pytest.raises(lt.LessonToolError, match=r"ops\[1\] add_cue: action 'nodd': no such action \(near: nod"):
        lt.lesson_edit("aisatsu", [{"op": "set_line", "line": "l02", "vi": "y"}, {"op": "add_cue", "line": "l02", "who": "tanu", "action": "nodd"}])
    with pytest.raises(lt.LessonToolError, match="kanji chưa có furigana: 元気"):
        lt.lesson_edit("aisatsu", [{"op": "add_line", "scene": "talk", "ja": "元気？"}])
    with pytest.raises(lt.LessonToolError, match="person 'neko' is not in scene talk"):
        lt.lesson_edit("aisatsu", [{"op": "add_cue", "line": "l02", "who": "neko", "action": "wave"}])
    assert (stories / "aisatsu" / "story.json").read_text(encoding="utf-8") == before

    # packaging refuses a lesson with no voices; the voices come from VOICEVOX
    assert not lt.lesson_package("aisatsu", out_path=str(studio["out"] / "x.zip"))["packaged"]
    vo = lt.lesson_voice("aisatsu")
    assert vo["saved"] and vo["voiced"] == ["l01", "l02", "l03", "l04", "l05", "l06"] and vo["errors"] == {}
    assert "readings" not in vo, vo  # every clip says its furigana
    assert len(_FakeVoicevox.spoken) == 6 and "お月さま、きれい！" in _FakeVoicevox.spoken
    ck = lt.lesson_check("aisatsu")
    assert ck["ok"] and ck["issues"] == [] and ck["needs_voice"] == [], ck
    for ln in _story(stories, "aisatsu")["scenes"][1]["lines"]:
        assert (stories.parent / ln["audioUrl"].lstrip("/")).is_file() and ln["durationSec"] > 0.3 and ln["mouth"]

    # new words: the old clip comes off that line only, and only that line is voiced again
    ed2 = lt.lesson_edit("aisatsu", [{"op": "set_line", "line": "l04", "ja": "お{元気|げんき}ですか。"}], base_version=ck["version"])
    assert ed2["saved"] and ed2["dropped_clips"] == ["talk/l04"] and ed2["needs_voice"] == ["l04"]
    assert lt.lesson_voice("aisatsu")["voiced"] == ["l04"]
    assert _FakeVoicevox.spoken[-1] == "お元気ですか。"
    assert lt.lesson_voice("aisatsu")["voiced"] == []

    pk = lt.lesson_package("aisatsu", out_path=str(studio["out"] / "aisatsu.lesson.zip"))
    assert pk["packaged"], pk
    credits = [c["credit"] for c in pk["credits"]]
    assert "VOICEVOX:ずんだもん" in credits and "VOICEVOX:春日部つむぎ" in credits and "VOICEVOX:青山龍星" in credits
    verified = lesson_package.validate_package(Path(pk["path"]).read_bytes())  # = lesson_package.py verify --validate
    assert verified["manifest"]["id"] == "aisatsu" and verified["issues"] == [], verified["issues"]
    names = zipfile.ZipFile(pk["path"]).namelist()
    assert "stories/aisatsu/story.json" in names and sum(n.startswith("stories/aisatsu/audio/") for n in names) == 6


def test_lesson_get_summary_and_scene_json(studio) -> None:
    made = lt.lesson_create("yomu", "よむ", "Đọc")
    got = lt.lesson_get("yomu", scene="talk")
    assert got["version"] == made["version"] and got["generator"] is None
    talk = got["scenes"][1]
    assert talk["people"]["tanu"] == {"kind": "mascot:tanu", "x": 120, "y": 174, "face": "right", "pose": "idle", "scale": 1.4}
    assert [ln["id"] for ln in talk["lines"]] == ["l02", "l03"] and talk["lines"][0]["voiced"] is False
    assert got["scene_json"]["id"] == "talk" and "story" not in got
    assert lt.lesson_get("yomu", full=True)["story"]["id"] == "yomu"
    with pytest.raises(lt.LessonToolError, match="no story.json"):
        lt.lesson_get("nope")


def test_backdrops_people_and_scenes(studio) -> None:
    made = lt.lesson_create("basho", "ばしょ", "Nơi chốn")
    ops = [
        {"op": "add_person", "scene": "talk", "who": "neko", "id": "zachou", "x": 250, "face": "left", "costume": "musume"},
        {"op": "set_backdrop", "scene": "talk", "set": "snow", "params": {"night": 0.5}},
        {"op": "add_scene", "after": "talk", "id": "next"},
        {"op": "move_line", "line": "l03", "by": -1},
        {"op": "remove_person", "scene": "next", "person": "piyo"},
        {"op": "set_scene", "scene": "next", "fields": {"holdSec": 4, "stamp": "つぎ"}},
        {"op": "put_scene", "after": "next", "json": {"id": "bare", "type": "cinema_dialogue", "backdrop": "set:plain", "actors": [],
                                                      "lines": [{"id": "l90", "voice": "narr", "jaRuby": "元気な元気", "jaPlain": "元気な元気", "vi": "x"}]}},
        {"op": "add_ruby", "line": "l90", "word": "元気", "reading": "げんき", "nth": 1},
        {"op": "add_ruby", "line": "l90", "word": "元気", "reading": "げんき"},
        {"op": "add_tap_game", "scene": "bare", "spots": [{"label": "ここ", "x": 100, "y": 100, "line": {"ja": "そこ！"}}]},
    ]
    ed = lt.lesson_edit("basho", ops, base_version=made["version"])
    assert ed["saved"], ed
    st = _story(studio["stories"], "basho")
    talk, nxt, bare = st["scenes"][1], st["scenes"][2], st["scenes"][3]
    # the snowfield's ground is 168: people on the village ground (174, piyo 176) stand on it
    assert talk["backdrop"] == "set:snow" and talk["set"] == {"cam": 200, "night": 0.5}
    assert (talk["people"]["tanu"]["y"], talk["people"]["piyo"]["y"], talk["people"]["zachou"]["y"]) == (168, 170, 168)
    assert talk["people"]["zachou"] == {"kind": "mascot:neko", "x": 250, "y": 168, "scale": 1.4, "face": "left", "pose": "idle", "seed": 0.94, "costume": "musume"}
    assert [ln["id"] for ln in talk["lines"]] == ["l03", "l02"] and talk["cues"] == [{"line": 1, "people": [{"who": "tanu", "do": "wave"}]}]
    assert nxt["holdSec"] == 4 and nxt["stamp"] == "つぎ" and nxt["lines"] == [] and set(nxt["people"]) == {"tanu", "zachou"}
    assert bare["lines"][0]["jaRuby"] == "{元気|げんき}な{元気|げんき}"
    assert bare["interaction"]["spots"][0]["line"]["id"] == "l91" and bare["interaction"]["spots"][0]["x"] == 100
    assert ed["quick"]["ok"], ed["quick"]

    with pytest.raises(lt.LessonToolError, match="costume 'kimono'"):
        lt.lesson_edit("basho", [{"op": "set_person", "scene": "talk", "person": "tanu", "costume": "kimono"}])
    with pytest.raises(lt.LessonToolError, match="who 'kappa'"):
        lt.lesson_edit("basho", [{"op": "add_person", "scene": "talk", "who": "kappa"}])
    with pytest.raises(lt.LessonToolError, match=r"items\[1\].from: \[400,10\] is off the 320×200 stage"):
        lt.lesson_edit("basho", [{"op": "add_drag_game", "scene": "next", "items": [{"label": "a", "from": [10, 10], "to": [50, 50]},
                                                                                     {"label": "b", "from": [400, 10], "to": [60, 60]}]}])
    # cards on top of each other: saved only with force (the validator's [Drag Clash]; a press picks the wrong one)
    clash = lt.lesson_edit("basho", [{"op": "add_drag_game", "scene": "next", "items": [{"label": "a", "from": [10, 150], "to": [50, 50]},
                                                                                          {"label": "b", "from": [20, 150], "to": [90, 60]}]}])
    assert not clash["saved"] and any("[Drag Clash]" in m for m in clash["issues"]) and clash["results"][0]["clashes"] == [["w1", "w2"]]


def test_dry_run_and_generated_lessons(studio) -> None:
    made = lt.lesson_create("tamesu", "ためす", "Thử")
    dry = lt.lesson_edit("tamesu", [{"op": "set_line", "line": "l01", "vi": "Trời đẹp lắm."}], save=False)
    # the changes, not the whole story: a long lesson's story.json is more than an MCP client takes in one answer
    assert not dry["saved"] and dry["version"] == made["version"] and "story" not in dry
    assert {"path": "scenes[0 intro].lines[0 l01].vi", "before": "Hôm nay trời đẹp.", "after": "Trời đẹp lắm."} in dry["changes"], dry["changes"]
    dry = lt.lesson_edit("tamesu", [{"op": "set_line", "line": "l01", "vi": "Trời đẹp lắm."}], save=False, full=True)
    assert not dry["saved"] and dry["story"]["scenes"][0]["lines"][0]["vi"] == "Trời đẹp lắm."
    assert _story(studio["stories"], "tamesu")["scenes"][0]["lines"][0]["vi"] == "Hôm nay trời đẹp."
    # tsukimi is written by art-src/tsukimi/build_story.py: an edit of its story.json is refused (rule 14)
    shutil.copytree(lt.REPO_ROOT / "web" / "public" / "stories" / "tsukimi", studio["stories"] / "tsukimi",
                    ignore=shutil.ignore_patterns("*.mp3", "*.wav", "*.png", "*.webp"))
    res = lt.lesson_edit("tsukimi", [{"op": "set_story", "fields": {"titleVi": "x"}}])
    assert not res["saved"] and "art-src/tsukimi/build_story.py" in res["error"] and "rule 14" in res["error"]
    assert _story(studio["stories"], "tsukimi")["titleVi"] != "x"


def test_character_card_round_trip(studio) -> None:
    out = studio["out"]
    ex = lt.character_export_card("neko", out_dir=str(out), request="thành một chú ếch xanh")
    card_path = out / "neko.character.json"
    assert [Path(f).name for f in ex["files"]] == ["neko.character.json", "neko.sheet.png", "neko.prompt.md"]
    assert (out / "neko.sheet.png").read_bytes()[:4] == b"\x89PNG"
    assert "thành một chú ếch xanh" in (out / "neko.prompt.md").read_text(encoding="utf-8")
    card = json.loads(card_path.read_text(encoding="utf-8"))
    assert card["format"] == "tanu-character/1" and card["spec"]["kind"] == "biped" and "ears" in card["guide"]["schema"]["biped"]
    with pytest.raises(lt.LessonToolError, match="drawn by its own code"):
        lt.character_export_card("tanu", out_dir=str(out))

    # the other AI's frog: a main-cast key is refused, a flat shadow needs force, then it is a guest a lesson can cast
    card["spec"].update(name="カエル", ears="eyes", tail="none")
    card["spec"]["colors"].update(fur="#78c870", furD="#a8e69a", furL="#c8f0bc")
    card_path.write_text(json.dumps(card, ensure_ascii=False), encoding="utf-8")
    assert lt.character_import_card(str(card_path))["errors"] == ["neko: a main-cast character — pick another key"]
    flat = lt.character_import_card(str(card_path), as_key="kaeru")
    assert not flat["written"] and "not darker than fur" in flat["warnings"][0]
    card["spec"]["colors"]["furD"] = "#4f9a46"
    card_path.write_text(json.dumps(card, ensure_ascii=False), encoding="utf-8")
    checked = lt.character_import_card(str(card_path), as_key="kaeru", write=False)
    assert checked["ok"] and Path(checked["sheet"]).is_file() and "kaeru" not in json.loads((studio["labs"] / "characters.json").read_text(encoding="utf-8"))["guests"]
    done = lt.character_import_card(str(card_path), as_key="kaeru")
    assert done["written"] and done["action"] == "added" and done["lessons"] == []
    assert json.loads((studio["labs"] / "characters.json").read_text(encoding="utf-8"))["guests"]["kaeru"]["name"] == "カエル"

    made = lt.lesson_create("kaeru-no-uta", "カエルのうた", "Bài hát con ếch")
    ed = lt.lesson_edit("kaeru-no-uta", [{"op": "add_person", "scene": "talk", "who": "kaeru", "x": 260}], base_version=made["version"])
    assert ed["saved"] and ed["quick"]["ok"]
    again = lt.character_import_card(str(card_path), as_key="kaeru")
    assert again["action"] == "updated" and again["lessons"] == ["stories/kaeru-no-uta"]


def test_title_with_furigana_set_knobs_and_game_edits(studio) -> None:
    # the title card shows furigana; the catalog and titleJa take the plain words; bare kanji are refused at once
    made = lt.lesson_create("ichinichi", "{一日|いちにち}のあいさつ", "Chào hỏi")
    st = _story(studio["stories"], "ichinichi")
    assert (st["titleJa"], st["scenes"][0]["titleCard"]["title"], made["entry"]["titleJa"]) == ("一日のあいさつ", "{一日|いちにち}のあいさつ", "一日のあいさつ")
    assert not any("Furigana" in m for m in lt.lesson_check("ichinichi")["issues"])
    with pytest.raises(lt.LessonToolError, match="tên bài: kanji chưa có furigana: 一日"):
        lt.lesson_create("ichinichi-2", "一日のあいさつ")
    assert not (studio["stories"] / "ichinichi-2").exists()

    # a set's knobs: a name it has not, a value off its range — refused with the range and its meaning
    with pytest.raises(lt.LessonToolError, match="village has no knob 'todd' \\(tod, cam, matsuri\\)"):
        lt.lesson_edit("ichinichi", [{"op": "set_backdrop", "scene": "talk", "set": "village", "params": {"todd": 1}}])
    with pytest.raises(lt.LessonToolError, match="tod 3: 0…2 — giờ \\(0 ngày → 1 hoàng hôn → 2 đêm\\)"):
        lt.lesson_edit("ichinichi", [{"op": "set_backdrop", "scene": "talk", "set": "village", "params": {"tod": 3}}])

    ops = [
        {"op": "add_drag_game", "scene": "talk", "items": [{"label": "おはよう", "from": [200, 190], "to": [88, 104]},
                                                          {"label": "こんばんは", "from": [120, 190], "to": [232, 104]}],
         "doneLine": {"ja": "できた！", "voice": "tanu"}},
        {"op": "set_game_item", "scene": "talk", "item": "w1", "to": [70, 100], "labelVi": "bạn bè"},
        {"op": "add_game_item", "scene": "talk", "label": "おやすみ", "from": [160, 186], "to": [160, 60]},
        {"op": "set_game", "scene": "talk", "hint": "KÉO CÂU CHÀO"},
    ]
    ed = lt.lesson_edit("ichinichi", ops, base_version=made["version"])
    assert ed["saved"], ed
    game = _story(studio["stories"], "ichinichi")["scenes"][1]["interaction"]
    assert [(it["id"], it["from"], it["to"]) for it in game["items"]] == [("w1", [200, 190], [70, 100]), ("w2", [120, 190], [232, 104]), ("w3", [160, 186], [160, 60])]
    assert game["items"][0]["labelVi"] == "bạn bè" and game["hint"] == "KÉO CÂU CHÀO" and game["doneLine"]["id"] == "l04"
    # a second add_* would drop the game and its voiced lines: refused without replace
    with pytest.raises(lt.LessonToolError, match="has a drag game: set_game / set_game_item / add_game_item change it, replace: true"):
        lt.lesson_edit("ichinichi", [{"op": "add_drag_game", "scene": "talk", "items": [{"label": "x", "from": [10, 10], "to": [30, 30]}]}])
    with pytest.raises(lt.LessonToolError, match="doneLine is l04: set_line changes its words"):
        lt.lesson_edit("ichinichi", [{"op": "set_game", "scene": "talk", "doneLine": {"ja": "また"}}])
    with pytest.raises(lt.LessonToolError, match="item 'w9': w1, w2, w3"):
        lt.lesson_edit("ichinichi", [{"op": "set_game_item", "scene": "talk", "item": "w9", "to": [1, 1]}])
    with pytest.raises(lt.LessonToolError, match="x: a drag card moves by from / to"):
        lt.lesson_edit("ichinichi", [{"op": "set_game_item", "scene": "talk", "item": "w1", "x": 5}])
    gone = lt.lesson_edit("ichinichi", [{"op": "set_game_item", "scene": "talk", "item": "w3", "remove": True}], base_version=ed["version"])
    assert gone["results"][0] == {"op": "set_game_item", "scene": "talk", "removed": "w3", "left": ["w1", "w2"]}
    again = lt.lesson_edit("ichinichi", [{"op": "add_tap_game", "scene": "talk", "replace": True, "mode": "one",
                                          "spots": [{"label": "つき", "x": 58, "y": 30, "r": 12}]}], base_version=gone["version"])
    tap = _story(studio["stories"], "ichinichi")["scenes"][1]["interaction"]
    assert again["saved"] and tap["type"] == "tap" and tap["mode"] == "one" and tap["spots"][0]["r"] == 12
    with pytest.raises(lt.LessonToolError, match="s1 is the game's last spot"):
        lt.lesson_edit("ichinichi", [{"op": "set_game_item", "scene": "talk", "item": "s1", "remove": True}])
    with pytest.raises(lt.LessonToolError, match="r: 6…60 px"):
        lt.lesson_edit("ichinichi", [{"op": "set_game_item", "scene": "talk", "item": "s1", "r": 200}])
    # what lesson_preview(grid=True) marks on the stage
    marks = lt.stage_marks(_story(studio["stories"], "ichinichi")["scenes"][1])
    assert {"label": "tanu", "x": 120, "y": 174} in marks and {"label": "つき", "x": 58, "y": 30, "r": 12} in marks


def test_a_title_renamed_with_furigana(studio) -> None:
    # set_story takes a title as lesson_create does: titleJa and the catalog get the plain words, the intro's card
    # (which showed the old title) the furigana — a ruby title once went into the catalog with its {…|…}
    lt.lesson_create("ichinichi", "{一日|いちにち}のあいさつ", "Chào hỏi")
    ed = lt.lesson_edit("ichinichi", [{"op": "set_story", "fields": {"titleJa": "{朝|あさ}のあいさつ"}}])
    st = _story(studio["stories"], "ichinichi")
    assert (st["titleJa"], st["scenes"][0]["titleCard"]["title"]) == ("朝のあいさつ", "{朝|あさ}のあいさつ"), st["scenes"][0]["titleCard"]
    assert ed["catalog"]["titleJa"] == ["一日のあいさつ", "朝のあいさつ"]
    with pytest.raises(lt.LessonToolError, match="titleJa: kanji chưa có furigana: 夜"):
        lt.lesson_edit("ichinichi", [{"op": "set_story", "fields": {"titleJa": "{朝|あさ}と夜"}}])
    lt.lesson_edit("ichinichi", [{"op": "set_story", "fields": {"titleJa": "一日のあいさつ"}}])  # plain words: kept as they are
    assert _story(studio["stories"], "ichinichi")["titleJa"] == "一日のあいさつ"


def test_level_and_title_follow_on_the_card_and_the_reader(studio) -> None:
    # a lesson made as N5 kept 'タヌ劇場 · N5' on its title card after set_story level N4 (no op knew the card), and
    # lesson_create / the Studio's form had no level
    made = lt.lesson_create("yuki", "{雪|ゆき}の{日|ひ}", "Ngày tuyết")
    ed = lt.lesson_edit("yuki", [{"op": "set_story", "fields": {"level": "N4", "titleVi": "Ngày tuyết rơi", "author": "A"}}],
                        base_version=made["version"])
    st = _story(studio["stories"], "yuki")
    card = st["scenes"][0]["titleCard"]
    assert st["level"] == "JLPT N4" and card["credit"] == "タヌ劇場 · N4" and st["author"] == "A"
    assert st["titleVi"] == card["subtitle"] == "Ngày tuyết rơi" and st["reading"]["subtitle"] == "Bài đọc · Ngày tuyết rơi"
    assert set(ed["results"][0]["fields"]) >= {"level", "titleVi", "author"}
    with pytest.raises(lt.LessonToolError, match="level: một trong JLPT N5"):
        lt.lesson_edit("yuki", [{"op": "set_story", "fields": {"level": "N7"}}])
    with pytest.raises(lt.LessonToolError, match="'mood' cannot be set here"):
        lt.lesson_edit("yuki", [{"op": "set_story", "fields": {"mood": "x"}}])


def test_cues_on_the_game_and_a_guest_done_line(studio) -> None:
    # add_cue only took a line: a fish shown when the game was done / a spot found needed put_scene by hand; and a
    # guest's doneLine went out with speakerLabel 'kero' (its voice id) instead of its name
    made = lt.lesson_create("tsuri", "つり", "Câu cá")
    ops = [
        {"op": "add_voice", "voice": "kero", "speakerId": 42, "name": "ケロ"},
        {"op": "add_tap_game", "scene": "talk", "spots": [{"id": "uki", "label": "うき", "x": 250, "y": 160}],
         "doneLine": {"ja": "つれた！", "vi": "Câu được rồi!", "voice": "kero"}},
        {"op": "add_cue", "scene": "talk", "done": True, "who": "tanu", "action": "hop"},
        {"op": "add_cue", "scene": "talk", "spot": "uki", "who": "piyo", "action": "wave", "delay": 0.5},
        {"op": "add_cue", "scene": "talk", "done": True, "who": "piyo", "walkTo": 300},
    ]
    ed = lt.lesson_edit("tsuri", ops, base_version=made["version"])
    talk = _story(studio["stories"], "tsuri")["scenes"][1]
    assert talk["interaction"]["doneLine"]["speakerLabel"] == "ケロ"
    assert {"done": True, "people": [{"who": "tanu", "do": "hop"}, {"who": "piyo", "walkTo": 300}]} in talk["cues"]
    assert {"spot": "uki", "delay": 0.5, "people": [{"who": "piyo", "do": "wave"}]} in talk["cues"]
    assert ed["results"][2]["on"] == "done" and ed["results"][3]["on"] == "spot uki"
    with pytest.raises(lt.LessonToolError, match="spot 'nope'"):
        lt.lesson_edit("tsuri", [{"op": "add_cue", "scene": "talk", "spot": "nope", "who": "tanu", "action": "hop"}])
    with pytest.raises(lt.LessonToolError, match="one anchor: done or spot"):
        lt.lesson_edit("tsuri", [{"op": "add_cue", "scene": "talk", "done": True, "spot": "uki", "who": "tanu", "action": "hop"}])
    with pytest.raises(lt.LessonToolError, match="no game"):
        lt.lesson_edit("tsuri", [{"op": "add_cue", "scene": "intro", "done": True, "who": "tanu", "action": "hop"}])


def test_build_reading_from_the_voiced_lines(studio) -> None:
    # no op wrote the reader (Bài đọc): sentences, chapters, vocab, grammar, quiz were hand-written JSON
    made = lt.lesson_create("yomu", "{本|ほん}を{読|よ}む", "Đọc sách")
    ed = lt.lesson_edit("yomu", [{"op": "add_line", "scene": "talk", "voice": "tanu", "ja": "{本|ほん}を {読|よ}みます。", "vi": "Tớ đọc sách."}],
                        base_version=made["version"])
    vo = lt.lesson_voice("yomu", base_version=ed["version"])
    ops = [{"op": "build_reading", "skip": ["l03"], "titles": {"talk": {"title": "{本|ほん}の{話|はなし}", "titleVi": "Chuyện sách"}},
            "vocab": [{"id": "v1", "word": "本", "reading": "ほん", "meaningVi": "sách"}],
            "grammar": [{"id": "g1", "pattern": "〜ます", "meaningVi": "thể lịch sự", "exampleRuby": "{本|ほん}を {読|よ}みます。"}],
            "quiz": [{"id": "q1", "questionJa": "タヌは なにを よみますか。", "options": [{"ja": "ほん"}, {"ja": "まんが"}], "correctIndex": 0}]}]
    lt.lesson_edit("yomu", ops, base_version=vo["version"])
    rd = _story(studio["stories"], "yomu")["reading"]
    ids = [s["id"] for s in rd["sentences"]]
    assert len(ids) == 3 and all(s.get("audioUrl") for s in rd["sentences"])  # l01, l02, l04: l03 skipped
    said = next(s for s in rd["sentences"] if "読" in s["jaRuby"])
    assert said["highlightVocabIds"] == ["v1"]
    assert [c["title"] for c in rd["chapters"]] == ["{第|だい}1{章|しょう}", "{本|ほん}の{話|はなし}"] and rd["chapters"][1]["titleVi"] == "Chuyện sách"
    assert rd["grammar"][0]["exampleJa"] == "本を読みます。" and rd["quiz"][0]["correctIndex"] == 0
    # the library card counts the reader's parts (a Studio entry had only vocabCount)
    entry = next(e for e in json.loads((studio["stories"] / "index.json").read_text(encoding="utf-8"))["stories"] if e["id"] == "yomu")
    assert (entry["vocabCount"], entry["grammarCount"], entry["quizCount"]) == (1, 1, 1)
    assert not [c for c in lt.lesson_check("yomu")["checks"] if c["severity"] == "error"]
    with pytest.raises(lt.LessonToolError, match="correctIndex"):
        lt.lesson_edit("yomu", [{"op": "build_reading", "quiz": [{"id": "q", "questionJa": "x", "options": [{"ja": "a"}, {"ja": "b"}], "correctIndex": 3}]}])


def test_reading_check_warns_when_a_clip_does_not_say_its_furigana(studio) -> None:
    import reading_check as rc
    # spellings as VOICEVOX 0.26 answered them (audio_query moras)
    assert rc.reading_mismatches("{日本|にほん}へ {行|い}きます。", "ニッポンエイキマス") == [{"word": "日本", "reading": "にほん"}]
    assert rc.reading_mismatches("{十分|じゅっぷん} まちます。", "ジュウブンマチマス") == [{"word": "十分", "reading": "じゅっぷん"}]
    assert rc.reading_mismatches("{一日|ついたち}に {会|あ}いましょう。", "イチニチニアイマショオ") == [{"word": "一日", "reading": "ついたち"}]
    for ja, heard in [("{時計|とけい}と {先生|せんせい}と {東京|とうきょう}。", "トケエトセンセエトトオキョオ"), ("{経営|けいえい}の {話|はなし}。", "ケエエエノハナシ"),
                      ("{英語|えいご}を {勉強|べんきょう}します。", "エエゴオベンキョオシマス"), ("{妹|いもうと}と {弟|おとうと}", "イモオトトオトオト"),
                      ("{今日|きょう}は {映画|えいが}を {見|み}ます。", "キョオワエエガオミマス"), ("{十分|じゅうぶん}", "ジュウブン"), ("{三|みっ}つ", "ミッツ")]:
        assert rc.reading_mismatches(ja, heard) == [], ja
    assert rc.heard_kana({"accent_phrases": [{"moras": [{"text": "ニ"}, {"text": "ッ"}], "pause_mora": {"text": "、"}}, {"moras": [{"text": "ポン"}]}]}) == "ニッポン"

    # lesson_voice (as 🔊) says which line's clip misses its furigana; a reading fixes it
    made = lt.lesson_create("kuni", "くに", "Đất nước")
    ed = lt.lesson_edit("kuni", [{"op": "add_line", "scene": "talk", "ja": "{日本|にほん}の {朝|あさ}です。", "vi": "Buổi sáng ở Nhật."}], base_version=made["version"])
    vo = lt.lesson_voice("kuni", base_version=ed["version"])
    assert vo["saved"] and set(vo["readings"]) == {"l04"} and "ニッポン" in vo["readings"]["l04"] and "日本=にほん" in vo["readings"]["l04"]
    # ... and every check after says it too (the line's moras keep what the clip says): the fix is the reading
    said = [c for c in lt.lesson_check("kuni")["checks"] if c["code"] == "reading"]
    assert len(said) == 1 and said[0]["line"] == "l04" and "ニッポン" in said[0]["message"], said
    assert said[0]["fix"] == {"op": "set_line", "line": "l04", "reading": "にほんの あさです。"} and said[0]["severity"] == "warning"
    fix = lt.lesson_edit("kuni", [said[0]["fix"]], base_version=vo["version"])
    assert fix["needs_voice"] == ["l04"]
    vo2 = lt.lesson_voice("kuni", base_version=fix["version"])
    assert vo2["voiced"] == ["l04"] and "readings" not in vo2 and _FakeVoicevox.spoken[-1] == "にほんの あさです。"
    assert not [c for c in lt.lesson_check("kuni")["checks"] if c["code"] == "reading"]


def test_mp4_export_is_a_job_the_client_waits_on(studio, monkeypatch) -> None:
    import threading
    import time

    gate = threading.Event()
    calls = []

    def fake_run(lesson_id, zip_bytes, out, fps, width, voice_only, max_sec, log_path, aspect="16:10"):
        calls.append(lesson_id)
        log_path.write_text("Rendering x (30 fps)\n  15s rendered (40s wall)\n", encoding="utf-8")
        gate.wait(10)
        if lesson_id == "boom":
            raise lt.LessonToolError("export_video.mjs failed (1): no web/dist")
        return {"exported": True, "mp4": str(out), "durationSec": 12.5, "voices": [], "frames": [], "problems": []}

    monkeypatch.setattr(lt, "_package_bytes", lambda lesson_id, force: {"packaged": True, "zip": b"PK", "issues": []})
    monkeypatch.setattr(lt, "_export_mp4_run", fake_run)
    out = studio["out"] / "a.mp4"
    first = lt.lesson_export_mp4("aisatsu", out_path=str(out), wait_sec=0.2)
    assert first["running"] and not first["done"] and first["progress"] == "15s rendered (40s wall)" and first["mp4"] == str(out)
    # the same video asked for again while it is made: that job, not a second render
    same = lt.lesson_export_mp4("aisatsu", out_path=str(out), wait_sec=0)
    assert same["job"] == first["job"] and "being made already" in same["note"] and calls == ["aisatsu"]
    gate.set()
    done = lt.lesson_export_status(job=first["job"], wait_sec=5)
    assert done["done"] and done["exported"] and done["durationSec"] == 12.5
    assert lt.lesson_export_status(lesson_id="aisatsu", wait_sec=0)["job"] == first["job"]
    boom = lt.lesson_export_mp4("boom", out_path=str(studio["out"] / "b.mp4"), wait_sec=5)
    assert boom["done"] and not boom["exported"] and "no web/dist" in boom["error"]
    with pytest.raises(lt.LessonToolError, match="no MP4 job 'nope'"):
        lt.lesson_export_status(job="nope", wait_sec=0)
    # vertical: the exporter is asked for 9:16 (and its own 1080 width unless one is given); a wrong aspect is refused
    assert lt._aspect_args("9:16", 0) == ["--aspect", "9:16"] and lt._aspect_args("vertical", 720) == ["--aspect", "9:16", "--width", "720"]
    assert lt._aspect_args("16:10", 0) == [] and lt._aspect_args("16:10", 960) == ["--width", "960"]
    with pytest.raises(lt.LessonToolError, match="aspect '1:1'"):
        lt.lesson_export_mp4("aisatsu", out_path=str(studio["out"] / "c.mp4"), aspect="1:1", wait_sec=0)


def test_a_preview_is_a_job_the_client_waits_on(studio, monkeypatch) -> None:
    """the first lesson_preview of a fresh container took 66 s (Chromium's first start), over the minute an MCP client
    waits: the answer was lost and the agent asked again, starting a second browser. Now it answers {running, job}
    within wait_sec, lesson_preview(job=) waits again, the same preview asked again is that job"""
    import threading

    gate = threading.Event()
    runs = []

    def fake_run(lesson_id, zip_bytes, out, args):
        runs.append(args)
        gate.wait(10)
        if "--grid" in args:
            raise lt.LessonToolError("lesson_frames.mjs: no web/dist")
        return {"frames": [{"file": str(out / "a.png"), "sceneIdx": 1}], "errors": [], "ok": True}

    monkeypatch.setattr(lt, "_package_bytes", lambda lesson_id, force: {"packaged": True, "zip": b"PK", "issues": ["[Audio] x"]})
    monkeypatch.setattr(lt, "_preview_run", fake_run)
    out = str(studio["out"] / "frames")
    lt.lesson_create("aisatsu", "あいさつ", "Chào hỏi")  # grid reads the scene's people from story.json
    first = lt.lesson_preview("aisatsu", scene=1, at=[0.6], out_dir=out, wait_sec=0.1)
    assert first["running"] and not first["done"] and 'job="' in first["next"] and "frames" not in first, first
    same = lt.lesson_preview("aisatsu", scene=1, at=[0.6], out_dir=out, wait_sec=0)
    assert same["job"] == first["job"] and "being made already" in same["note"] and len(runs) == 1
    other = lt.lesson_preview("aisatsu", scene=1, at=[2.0], out_dir=out, wait_sec=0)  # other seconds: a picture of its own
    assert other["job"] != first["job"] and len(runs) == 2
    gate.set()
    done = lt.lesson_preview("aisatsu", job=first["job"], wait_sec=5)
    assert done["done"] and done["ok"] and done["frames"][0]["sceneIdx"] == 1 and done["issues"] == ["[Audio] x"], done
    assert "look_at" in done and lt.lesson_preview("aisatsu", job=first["job"], wait_sec=0)["frames"] == done["frames"]
    # a finished preview asked again is made again (the lesson may have changed)
    again = lt.lesson_preview("aisatsu", scene=1, at=[0.6], out_dir=out, wait_sec=5)
    assert again["done"] and again["job"] != first["job"] and len(runs) == 3
    with pytest.raises(lt.LessonToolError, match="no web/dist"):
        lt.lesson_preview("aisatsu", scene=1, grid=True, out_dir=out, wait_sec=5)
    with pytest.raises(lt.LessonToolError, match=r"no preview job 'nope' of 'aisatsu'"):
        lt.lesson_preview("aisatsu", job="nope", wait_sec=0)
    with pytest.raises(lt.LessonToolError, match="no preview job"):  # another lesson's job
        lt.lesson_preview("other", job=first["job"], wait_sec=0)


def test_a_preview_seeks_to_a_line_and_the_timeline_is_a_job_of_its_own(studio, monkeypatch) -> None:
    """lesson_preview(line=…) opens the line's scene at that line and takes `at` from where it starts (start / mid /
    end or seconds), for a scene's line or a game's; lesson_timeline measures the lesson in a job of its own"""
    runs = []

    def fake_run(lesson_id, zip_bytes, out, args):
        runs.append(args)
        return {"frames": [{"file": str(out / "a.png"), "at": "mid"}], "errors": [], "ok": True}

    monkeypatch.setattr(lt, "_package_bytes", lambda lesson_id, force: {"packaged": True, "zip": b"PK", "issues": []})
    monkeypatch.setattr(lt, "_preview_run", fake_run)
    made = lt.lesson_create("aisatsu", "あいさつ", "Chào hỏi")
    story = _story(studio["stories"], "aisatsu")
    scene, line = next((i, sc["lines"][-1]["id"]) for i, sc in enumerate(story["scenes"]) if i > 0 and sc.get("lines"))
    story["scenes"][scene]["interaction"] = {"type": "tap", "hint": "Chạm", "doneLine": {"id": "zdone", "speaker": "tanu", "ja": "できた", "vi": "Xong"},
                                             "spots": [{"id": "a", "x": 40, "y": 40, "line": {"id": "zspot", "speaker": "tanu", "ja": "ひとつ", "vi": "Một"}}]}
    lt.lesson_edit("aisatsu", [{"op": "put_scene", "scene": scene, "json": story["scenes"][scene]}], base_version=made["version"])
    out = str(studio["out"] / "frames")
    lt.lesson_preview("aisatsu", line=line, out_dir=out, wait_sec=5)
    assert runs[-1][:2] == ["--line", line] and "--scene" not in runs[-1] and "--at" not in runs[-1], runs[-1]
    lt.lesson_preview("aisatsu", line="zdone", at=["end", 0.5], out_dir=out, wait_sec=5)  # a game's done line
    assert runs[-1][:4] == ["--line", "zdone", "--at", "end,0.5"], runs[-1]
    lt.lesson_preview("aisatsu", line="zspot", at=["start"], out_dir=out, wait_sec=5)  # a tap spot's line (it was "no line")
    assert runs[-1][:4] == ["--line", "zspot", "--at", "start"], runs[-1]
    with pytest.raises(lt.LessonToolError, match="no line 'l99'"):
        lt.lesson_preview("aisatsu", line="l99", wait_sec=0)
    with pytest.raises(lt.LessonToolError, match="need line="):
        lt.lesson_preview("aisatsu", scene=1, at=["mid"], wait_sec=0)
    with pytest.raises(lt.LessonToolError, match="start / mid / end"):
        lt.lesson_preview("aisatsu", line=line, at=["soon"], wait_sec=0)

    measured = {"timeline": {"durationSec": 9.5, "scenes": [{"idx": 0, "lines": []}]}, "text": "0:09.5 in 1 scene(s)", "problems": []}
    monkeypatch.setattr(lt, "timeline_of_package", lambda lesson_id, zip_bytes, out: measured)
    tl = lt.lesson_timeline("aisatsu", wait_sec=5)
    assert tl["done"] and tl["timeline"]["durationSec"] == 9.5 and tl["text"].startswith("0:09.5") and "look_at" not in tl, tl
    assert "-timeline-" in tl["job"] and lt.lesson_timeline("aisatsu", job=tl["job"], wait_sec=0)["timeline"] == measured["timeline"]
    with pytest.raises(lt.LessonToolError, match="no preview job"):  # a timeline job is not a preview's
        lt.lesson_preview("aisatsu", job=tl["job"], wait_sec=0)


def test_the_timeline_reads_the_check_run_of_the_package(studio, monkeypatch, tmp_path) -> None:
    """timeline_of_package: export_video.mjs --check --timeline on the package; its report's timeline, the text beside
    it, and the problems the run found (a failed run says why)"""
    calls = []

    class Done:
        returncode = 0
        stdout = stderr = ""

    def fake_run(cmd, **kw):
        calls.append(cmd)
        out = Path(cmd[cmd.index("--out") + 1]).parent
        (out / "aisatsu.check.json").write_text(json.dumps({"timeline": {"durationSec": 3.0, "scenes": []}, "errors": [],
                                                            "missingAudio": ["/stories/aisatsu/audio/l01.mp3"], "overlaps": []}))
        (out / "aisatsu.timeline.txt").write_text("0:03.0 in 0 scene(s)\n")
        return Done()

    import contextlib
    monkeypatch.setattr(lt, "_serve_app", lambda: contextlib.nullcontext("http://127.0.0.1:1"))
    monkeypatch.setattr(lt.subprocess, "run", fake_run)
    res = lt.timeline_of_package("aisatsu", b"PK", tmp_path / "tl")
    assert "--check" in calls[0] and "--timeline" in calls[0] and "--package" in calls[0]
    assert res["timeline"]["durationSec"] == 3.0 and res["text"].startswith("0:03.0")
    assert res["problems"] == ["missing audio: /stories/aisatsu/audio/l01.mp3"]

    def failed(cmd, **kw):
        Done.returncode, Done.stdout = 1, "Error: the stage never got ready"
        return Done()

    monkeypatch.setattr(lt.subprocess, "run", failed)
    with pytest.raises(lt.LessonToolError, match="never got ready"):
        lt.timeline_of_package("aisatsu", b"PK", tmp_path / "tl")


def test_every_ready_made_block_passes_the_content_validator(studio) -> None:
    """insert_block (blocks.json, the Studio's 📚 Thư viện) through lesson_edit: each block, with another cast, is a
    scene content_validator passes — only the voices are left to make (lesson_voice)"""
    made = lt.lesson_create("thuvien", "ライブラリ", "Thư viện")
    blocks = lt.lesson_list()["studio"]["blocks"]
    assert {"aisatsu_asa", "jikoshoukai", "kaimono", "kazoe", "michi", "sayonara"} <= set(blocks)
    ops = [{"op": "insert_block", "block": name, **({"cast": {"a": "neko"}} if name == "michi" else {})} for name in blocks]
    ed = lt.lesson_edit("thuvien", ops, base_version=made["version"])
    assert ed["saved"], ed
    story = _story(studio["stories"], "thuvien")
    assert [sc["id"] for sc in story["scenes"]][-len(blocks):] == [r["scenes"][0] for r in ed["results"]]
    checked = lt.lesson_check("thuvien")
    errors = [c for c in checked["checks"] if c["severity"] == "error" and c["code"] != "missing-audio"]
    assert errors == [], errors
    assert {ln for sc in story["scenes"][-len(blocks):] for ln in [x["id"] for x in sc["lines"]]} <= set(checked["needs_voice"])


def test_a_save_keeps_the_catalog_entry_in_step(studio) -> None:
    made = lt.lesson_create("mukashi", "むかし", "Ngày xưa")
    ed = lt.lesson_edit("mukashi", [{"op": "add_scene", "id": "yoru"}, {"op": "set_story", "fields": {"titleVi": "Chuyện xưa", "level": "JLPT N4"}}],
                        base_version=made["version"])
    assert ed["saved"] and ed["catalog"] == {"sceneCount": [2, 3], "titleVi": ["Ngày xưa", "Chuyện xưa"], "level": ["JLPT N5", "JLPT N4"],
                                             "description": ["Bài soạn trong タヌ Studio: Ngày xưa.", "Bài soạn trong タヌ Studio: Chuyện xưa."]}
    entry = next(e for e in json.loads((studio["stories"] / "index.json").read_text(encoding="utf-8"))["stories"] if e["id"] == "mukashi")
    assert (entry["sceneCount"], entry["titleVi"], entry["level"]) == (3, "Chuyện xưa", "JLPT N4")
    # nothing to change: index.json is not written; a hand-written entry keeps its own words, only its scene count follows
    stamp = (studio["stories"] / "index.json").stat().st_mtime_ns
    again = lt.lesson_edit("mukashi", [{"op": "set_line", "line": "l02", "vi": "Chào!"}], base_version=ed["version"])
    assert again["saved"] and "catalog" not in again and (studio["stories"] / "index.json").stat().st_mtime_ns == stamp
    index = json.loads((studio["stories"] / "index.json").read_text(encoding="utf-8"))
    for e in index["stories"]:
        if e["id"] == "mukashi":
            e.update(artBadge="🎎 BÀI VIẾT TAY", titleVi="Ngày xưa ngày xưa (bản dài)", sceneCount=9)
    (studio["stories"] / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    hand = lt.lesson_edit("mukashi", [{"op": "set_story", "fields": {"titleVi": "Khác"}}], base_version=again["version"])
    assert hand["catalog"] == {"sceneCount": [9, 3]}


SONG = {
    "id": "aisatsu", "bpm": 116, "title": {"jaRuby": "♪ あいさつの うた ♪", "vi": "♪ Bài hát chào hỏi ♪"},
    "phrases": [
        {"who": "tanu", "jaRuby": "おはよう おはよう", "vi": "Chào buổi sáng!",
         "notes": "お:C4:.5 は:D4:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _", "chords": "C | C"},
        {"who": "all", "jaRuby": "こんにちは みんな", "vi": "Xin chào mọi người!",
         "notes": "こ:G4:.5 ん:G4:.5 に:A4:.5 ち:G4:.5 わ:E4 _ み:F4:.5 ん:E4:.5 な:D4 _:2", "chords": "F | G C"},
    ],
}


def test_a_song_sung_in_a_lesson(studio) -> None:
    """lesson_song: the score checked, each singer sung with the singing style of the voice it talks with, one clip
    in the lesson's audio, a line with the lyrics, the mouths (voice + chorus) and the singers credited"""
    stories = studio["stories"]
    made = lt.lesson_create("uta", "うた", "Hát", author="Lớp cô Lan", license="CC BY 4.0")
    # the singers come from the scene (タヌ and ピヨ in "talk") and their voices (ずんだもん 3 → 3003, つむぎ 8 → 3008)
    chk = lt.song_check(SONG, "uta", "talk")
    assert chk["ok"] and chk["summary"]["singers"] == ["tanu", "piyo"] and chk["warnings"] == [], chk
    assert not lt.song_check(SONG)["ok"], "no singers without a lesson to take them from"
    res = lt.lesson_song("uta", SONG, "talk", base_version=made["version"])
    assert res["saved"], res
    assert res["voice"] == "tanu" and res["singers"] == {"tanu": 3003, "piyo": 3008} and res["line"] == "l04"
    assert res["pitch"]["ok"] and res["warnings"] == [], (res["pitch"], res["warnings"])
    # each singer sang the whole song alone (a rest first; タヌ's solo is a rest for ピヨ)
    assert len(_FakeVoicevox.sung) == 2 and all(n[0]["key"] is None for n in _FakeVoicevox.sung)
    assert "".join(n["lyric"] for n in _FakeVoicevox.sung[0]).startswith("おはよ")
    assert not "".join(n["lyric"] for n in _FakeVoicevox.sung[1]).startswith("おはよ")
    story = _story(stories, "uta")
    ln = next(x for x in story["scenes"][1]["lines"] if x["id"] == "l04")
    assert ln["voice"] == "tanu" and ln["speakerId"] == 3003 and ln["singers"] == {"piyo": 3008}
    assert set(ln["chorus"]) == {"piyo"} and ln["mouth"].startswith("0.00:n") and ":o" in ln["mouth"]
    assert [x["jaRuby"] for x in ln["lyrics"]] == ["♪ あいさつの うた ♪", "おはよう おはよう", "こんにちは みんな"]
    assert [x.get("speakerLabel") for x in ln["lyrics"][1:]] == ["タヌ", "タヌ・ピヨ"]
    assert ln["audioUrl"].startswith("/stories/uta/audio/l04-") and (stories / ln["audioUrl"][len("/stories/"):]).is_file()
    assert ln["durationSec"] > 20 * 60 / 116  # 4 beats of intro + two 8-beat phrases, and the tail
    # the song is its line's clip: not a line to voice; no lyric / chorus / credit problem
    chk = lt.lesson_check("uta")
    assert "l04" not in chk["needs_voice"]
    assert not [m for m in chk["issues"] if m.startswith(("[Lyrics]", "[Bad Chorus]", "[Credit]"))], chk["issues"]
    pk = lesson_package.voice_credits(story)
    assert {e["character"] for e in pk} >= {"ずんだもん", "春日部つむぎ"}
    # sung again in place (a faster tempo): the same line, a new clip; the old one is pruned by the save
    faster = lt.lesson_song("uta", {**SONG, "bpm": 126}, "talk", line="l04", base_version=res["version"])
    assert faster["saved"] and faster["line"] == "l04"
    ln2 = next(x for x in _story(stories, "uta")["scenes"][1]["lines"] if x["id"] == "l04")
    assert ln2["audioUrl"] != ln["audioUrl"] and ln2["durationSec"] < ln["durationSec"]
    assert not (stories / ln["audioUrl"][len("/stories/"):]).exists()
    # what cannot be sung is refused before VOICEVOX sings; a singer who is not a mascot of the scene too
    bad = lt.lesson_song("uta", {**SONG, "phrases": [{**SONG["phrases"][0], "notes": "お:C4:3"}]}, "talk")
    assert not bad["saved"] and any("whole bars" in e for e in bad["errors"])
    neko = lt.lesson_song("uta", {**SONG, "singers": ["neko"]}, "talk")
    assert not neko["saved"] and any("not a mascot of scene" in e for e in neko["errors"]), neko
    with pytest.raises(lt.LessonToolError, match="no such scene"):
        lt.lesson_song("uta", SONG, "nope")


def test_a_song_of_a_draft_checked_heard_and_sung_without_saving(studio, monkeypatch) -> None:
    """what タヌ Studio's ♪ Bài hát calls on its unsaved draft: song_check_story (no VOICEVOX), song_preview (a scratch
    clip, nothing of the lesson changes) and sing_line (the clip in the lesson's audio, the line's fields to merge)"""
    stories = studio["stories"]
    monkeypatch.setattr(lt, "OUT_DIR", studio["out"])
    lt.lesson_create("nhap", "うた", "Hát")
    draft = _story(stories, "nhap")
    on_disk = json.dumps(draft, sort_keys=True)
    chk = lt.song_check_story(draft, SONG, 1)
    assert chk["ok"] and [x["vi"] for x in chk["summary"]["lyrics"]][1:] == [p["vi"] for p in SONG["phrases"]], chk
    assert not _FakeVoicevox.sung, "a check sings nothing"
    assert not lt.song_check_story(draft, "{ nope", 1)["ok"]
    assert any("not a mascot" in e for e in lt.song_check_story(draft, {**SONG, "singers": ["neko"]}, "talk")["errors"])
    heard = lt.song_preview(draft, SONG, "talk")
    assert heard["ok"] and heard["file"].is_file() and heard["file"].parent == studio["out"] / "song-preview"
    assert heard["pitch"]["ok"] and heard["pitch"]["checked"] >= 10 and heard["warnings"] == [], heard["pitch"]
    assert heard["singers"] == ["tanu", "piyo"] and len(heard["lyrics"]) == 3 and len(_FakeVoicevox.sung) == 2
    again = lt.song_preview(draft, SONG, "talk")
    assert again["file"] == heard["file"] and len(_FakeVoicevox.sung) == 2, "the same score is not sung twice"
    assert again["pitch"] == heard["pitch"], "its pitch check is kept with it"
    # another engine never hands back this one's clip (a test's stand-in VOICEVOX once left its clip for the real one)
    monkeypatch.setenv("VOICEVOX_URL", os.environ["VOICEVOX_URL"].replace("127.0.0.1", "localhost"))
    other = lt.song_preview(draft, SONG, "talk")
    assert other["file"] != heard["file"] and len(_FakeVoicevox.sung) == 4, "sung anew by the other engine"
    monkeypatch.setenv("VOICEVOX_URL", os.environ["VOICEVOX_URL"].replace("localhost", "127.0.0.1"))
    sung = lt.sing_line("nhap", draft, SONG, "talk", "l09")
    f = sung["fields"]
    assert sung["ok"] and sung["voice"] == "tanu" and sung["audio"].is_file() and sung["audio"].parent == stories / "nhap" / "audio"
    assert f["audioUrl"] == f"/stories/nhap/audio/{sung['audio'].name}" and sung["audio"].name.startswith("l09-")
    assert f["songScore"] == SONG and f["lyrics"][0]["jaRuby"] == SONG["title"]["jaRuby"] and f["chorus"].keys() == {"piyo"}
    assert f["ttsHash"] and f["speakerId"] == 3003 and sung["pitch"]["ok"]
    assert json.dumps(_story(stories, "nhap"), sort_keys=True) == on_disk, "nothing of the lesson is saved"
    with pytest.raises(lt.LessonToolError, match="line id"):
        lt.sing_line("nhap", draft, SONG, "talk", "../x")
    with pytest.raises(lt.LessonToolError, match="sings no phrase"):
        lt.sing_line("nhap", draft, SONG, "talk", "l09", voice="narr")


def test_the_whole_cast_speaks_walks_in_and_is_never_doubled(studio) -> None:
    """found making a long lesson by MCP only: ネコ座長 could not say a line (only the three mascots had voices), nobody
    could walk (walkTo only by put_scene's raw JSON), a person waiting off stage (x 370) was refused, and add_person of
    someone add_scene had already copied made a silent second one (daifuku_2)"""
    made = lt.lesson_create("yatai", "やたい", "Quầy hàng")
    ops = [
        {"op": "add_person", "scene": "talk", "who": "neko", "x": 250, "face": "left"},
        {"op": "add_person", "scene": "talk", "who": "daifuku", "x": 370, "face": "left"},
        {"op": "add_line", "scene": "talk", "voice": "neko", "ja": "いらっしゃい！", "vi": "Mời vào!"},
        {"op": "add_cue", "line": "l04", "who": "daifuku", "walkTo": 290, "speed": 40, "then": "wave"},
        {"op": "add_cue", "line": "l04", "who": "daifuku", "action": "hop", "delay": 2.5},
        {"op": "add_voice", "voice": "kitsune", "speakerId": 55, "name": "キツネ", "speedScale": 1.1},
        {"op": "add_line", "scene": "talk", "voice": "kitsune", "ja": "こんばんは。", "vi": "Chào buổi tối."},
        {"op": "add_person", "scene": "talk", "who": "tanu", "id": "tanu2", "x": 30},
    ]
    ed = lt.lesson_edit("yatai", ops, base_version=made["version"])
    assert ed["saved"], ed
    st = _story(studio["stories"], "yatai")
    talk = st["scenes"][1]
    neko, kitsune = talk["lines"][2], talk["lines"][3]
    assert neko["voice"] == "neko" and neko["speakerLabel"] == "ネコ座長" and st["voices"]["neko"]["speakerId"] == 56
    assert kitsune["speakerLabel"] == "キツネ" and st["voices"]["kitsune"] == {
        "speedScale": 1.1, "pitchScale": 0.0, "intonationScale": 1.1, "pauseLengthScale": 1.08, "speakerId": 55, "name": "キツネ",
        "label": "キツネ (VOICEVOX 55)"}
    assert talk["people"]["daifuku"]["x"] == 370 and set(talk["people"]) == {"tanu", "piyo", "neko", "daifuku", "tanu2"}
    assert {"line": 2, "people": [{"who": "daifuku", "walkTo": 290, "speed": 40, "then": "wave"}]} in talk["cues"]
    assert {"line": 2, "delay": 2.5, "people": [{"who": "daifuku", "do": "hop"}]} in talk["cues"]
    # voiced and credited like the mascots: 猫使アル for ネコ座長, 猫使アル ノーマル for the guest's own voice
    lt.lesson_voice("yatai")
    credits = {e["character"]: e for e in lesson_package.voice_credits(_story(studio["stories"], "yatai"))}
    assert credits["猫使アル"]["roles"] == ["ネコ座長", "キツネ"] and sorted(credits["猫使アル"]["speakerIds"]) == [55, 56]
    assert not [m for m in lt.lesson_check("yatai")["issues"] if m.startswith("[Credit]")]

    with pytest.raises(lt.LessonToolError, match="neko is already in scene talk .person 'neko' at x 250.: set_person moves them"):
        lt.lesson_edit("yatai", [{"op": "add_person", "scene": "talk", "who": "neko"}])
    with pytest.raises(lt.LessonToolError, match=r"x 400: -60…380"):
        lt.lesson_edit("yatai", [{"op": "set_person", "scene": "talk", "person": "neko", "x": 400}])
    with pytest.raises(lt.LessonToolError, match="action or walkTo"):
        lt.lesson_edit("yatai", [{"op": "add_cue", "line": "l04", "who": "neko"}])
    with pytest.raises(lt.LessonToolError, match="then 'fly_away'"):
        lt.lesson_edit("yatai", [{"op": "add_cue", "line": "l04", "who": "neko", "walkTo": 100, "then": "fly_away"}])
    with pytest.raises(lt.LessonToolError, match="speakerId: a VOICEVOX talk style"):
        lt.lesson_edit("yatai", [{"op": "add_voice", "voice": "kitsune", "speakerId": 3055}])
    # remove_cue takes the walk away with the action
    rm = lt.lesson_edit("yatai", [{"op": "remove_cue", "line": "l04", "who": "daifuku"}])
    assert rm["results"][0]["removed"] == 2 and not any(
        mv.get("who") == "daifuku" for c in _story(studio["stories"], "yatai")["scenes"][1].get("cues", []) for mv in c.get("people", []))


def test_game_words_need_furigana_before_the_save(studio) -> None:
    """a tap spot labelled 鳥居 passed the op and the quick check, then the validator refused the save"""
    lt.lesson_create("jinja", "じんじゃ", "Đền")
    with pytest.raises(lt.LessonToolError, match=r"spots\[0\].label: .*鳥居.* — write \{漢字\|かんじ\}"):
        lt.lesson_edit("jinja", [{"op": "add_tap_game", "scene": "talk", "spots": [{"label": "鳥居", "x": 200, "y": 100}]}])
    with pytest.raises(lt.LessonToolError, match=r"items\[0\].label"):
        lt.lesson_edit("jinja", [{"op": "add_drag_game", "scene": "talk", "items": [{"label": "金魚", "from": [20, 20], "to": [200, 60]}]}])
    ok = lt.lesson_edit("jinja", [{"op": "add_tap_game", "scene": "talk", "spots": [{"label": "{鳥居|とりい}", "x": 200, "y": 100}]}])
    assert ok["saved"], ok
    with pytest.raises(lt.LessonToolError, match=r"label: .*山"):
        lt.lesson_edit("jinja", [{"op": "set_game_item", "scene": "talk", "item": "s1", "label": "山"}])
    # a label written into the JSON by hand: the quick check finds it too
    sc = _story(studio["stories"], "jinja")["scenes"][1]
    sc["interaction"]["spots"][0]["label"] = "山"
    dry = lt.lesson_edit("jinja", [{"op": "put_scene", "scene": "talk", "json": sc}], save=False)
    assert any(m.startswith("[Furigana] talk/interaction s1.label") for m in dry["quick"]["issues"]), dry["quick"]


WALTZ_SONG = {
    "id": "tsuki", "bpm": 132, "time": "3/4", "key": "F", "band": "piano",
    "title": {"jaRuby": "♪ おつきさま ♪", "vi": "♪ Ông trăng ♪"},
    "phrases": [
        {"who": "tanu", "jaRuby": "まるい まるい", "vi": "Tròn ơi là tròn",
         "notes": "ま:F4 る:A4 い:G4 ま:F4:2 る:C4 い:C4:3 _:3", "chords": "F | F | C7 | F"},
        {"who": "tanu", "jaRuby": "おつきさま", "vi": "Ông trăng ơi", "harmony": {"who": "piyo", "third": "below"},
         "notes": "お:A4 つ:G4 き:F4 さ:G4:2 ま:F4:4 _:3", "chords": "F | C7 | F | F"},
    ],
}


def test_a_song_sways_in_its_own_time(studio) -> None:
    """sing_sway was 120 BPM in 4/4 for every song: a 132 BPM waltz bounced off the beat. lesson_song gives the sway in
    the song's time (sing_sway_waltz re-timed: a motion the lesson carries), sway=True cues it on the singers only —
    not on a mascot of the scene who sings nothing (ネコ座長 hosting the show) — and the quick check warns of a sway
    out of time"""
    stories = studio["stories"]
    made = lt.lesson_create("odori", "おどり", "Nhảy")
    v = lt.lesson_edit("odori", [{"op": "add_person", "scene": "talk", "who": "neko", "x": 270, "face": "left"}],
                       base_version=made["version"])["version"]
    assert lt.song_dance({"bpm": 120.0, "bpb": 4}) == {"name": "sing_sway", "motion": None}
    assert lt.song_dance({"bpm": 120.0, "bpb": 3}) == {"name": "sing_sway_waltz", "motion": None}
    res = lt.lesson_song("odori", WALTZ_SONG, "talk", base_version=v, sway=True)
    assert res["saved"], res
    assert res["dance"] == "sing_sway_waltz_132" and res["swaying"] == ["tanu", "piyo"] and res["singers"] == {"tanu": 3003, "piyo": 3008}
    st = _story(stories, "odori")
    talk = st["scenes"][1]
    motion = st["mascotMotions"]["sing_sway_waltz_132"]
    assert motion["bpm"] == 132 and motion["beats"] == 6 and motion["loop"] and abs(motion["dur"] - 6 * 60 / 132) < 0.002
    li = next(i for i, ln in enumerate(talk["lines"]) if ln["id"] == res["line"])
    sways = {mv["who"]: mv["do"] for c in talk["cues"] if c.get("line") == li for mv in c["people"]}
    assert sways == {"tanu": "sing_sway_waltz_132", "piyo": "sing_sway_waltz_132"}, "ネコ座長 sings nothing: no sway"
    assert not [m for m in lt.lesson_check("odori")["quick"]["warnings"] if m.startswith("[Dance]")]
    # sung again at 120 BPM: the shared motion, and the lesson's re-timed one goes with the cues that played it
    again = lt.lesson_song("odori", {**WALTZ_SONG, "bpm": 120}, "talk", line=res["line"], base_version=res["version"], sway=True)
    assert again["dance"] == "sing_sway_waltz"
    st2 = _story(stories, "odori")
    assert "mascotMotions" not in st2, st2.get("mascotMotions")
    # a 4/4 sway on the waltz: the quick check says which one keeps its time
    sc = st2["scenes"][1]
    for c in sc["cues"]:
        for mv in c.get("people", []):
            if mv.get("do") == "sing_sway_waltz":
                mv["do"] = "sing_sway"
    dry = lt.lesson_edit("odori", [{"op": "put_scene", "scene": "talk", "json": sc}], save=False)
    warn = [m for m in dry["quick"]["warnings"] if m.startswith("[Dance]")]
    assert len(warn) == 2 and "'sing_sway_waltz'" in warn[0], dry["quick"]
    # sung again as a solo: ピヨ sings no more and stops swaying (no sway of the old song left behind)
    solo = {**WALTZ_SONG, "phrases": [{k: v for k, v in ph.items() if k != "harmony"} for ph in WALTZ_SONG["phrases"]]}
    third = lt.lesson_song("odori", solo, "talk", line=res["line"], base_version=again["version"], sway=True)
    assert third["swaying"] == ["tanu"] and third["singers"] == {"tanu": 3003}, third
    sc3 = _story(stories, "odori")["scenes"][1]
    assert {mv["who"]: mv["do"] for c in sc3["cues"] if c.get("line") == li for mv in c["people"]} == {"tanu": "sing_sway_waltz_132"}
    assert not [m for m in lt.lesson_check("odori")["quick"]["warnings"] if m.startswith("[Dance]")]


def test_a_festival_village(studio) -> None:
    """夏祭り: the village's matsuri knob puts yatai stalls and chōchin lanterns on the set (world.js drawMatsuri)"""
    made = lt.lesson_create("matsuri", "まつり", "Lễ hội")
    ed = lt.lesson_edit("matsuri", [{"op": "set_backdrop", "scene": "talk", "set": "village", "params": {"cam": 260, "tod": 2, "matsuri": 1}}],
                        base_version=made["version"])
    assert ed["saved"] and ed["results"][0]["set"] == {"cam": 260, "tod": 2, "matsuri": True}, ed
    assert _story(studio["stories"], "matsuri")["scenes"][1]["set"] == {"cam": 260, "tod": 2, "matsuri": True}
    with pytest.raises(lt.LessonToolError, match=r"matsuri 2: 0…1 — lễ hội"):
        lt.lesson_edit("matsuri", [{"op": "set_backdrop", "scene": "talk", "set": "village", "params": {"matsuri": 2}}])
    # off again: the key goes (a plain village)
    off = lt.lesson_edit("matsuri", [{"op": "set_backdrop", "scene": "talk", "set": "village", "params": {"cam": 260, "tod": 2, "matsuri": 0}}])
    assert "matsuri" not in _story(studio["stories"], "matsuri")["scenes"][1]["set"], off


def test_set_backdrop_takes_what_lesson_get_shows(studio) -> None:
    """engawa's knob is dango but the scene stores set.tray, the moon set is stored as set:moon_close, clear as true:
    an agent that passed the stored names back got 'unknown knob tray' / 'set moon_close'. lesson_get now shows each set
    scene's set_backdrop args, and set_backdrop takes the stored names too — the same scene either way"""
    made = lt.lesson_create("engawa", "えんがわ", "Hiên nhà")
    ed = lt.lesson_edit("engawa", [{"op": "set_backdrop", "scene": "talk", "set": "engawa", "params": {"dango": 3, "clear": 1, "plate": 2}},
                                   {"op": "set_backdrop", "scene": "intro", "set": "moon", "params": {"rabbit": 1}}],
                        base_version=made["version"])
    assert ed["saved"], ed
    knob = ed["results"][0]
    assert knob["set"] == {"plate": 2, "tray": 3, "clear": True}, knob
    assert knob["set_backdrop"] == {"set": "engawa", "params": {"clear": 1, "plate": 2, "dango": 3}}, knob
    got = lt.lesson_get("engawa")
    by_id = {s["id"]: s for s in got["scenes"]}
    assert by_id["talk"]["set_backdrop"] == knob["set_backdrop"], by_id["talk"]
    assert by_id["intro"]["backdrop"] == "set:moon_close" and by_id["intro"]["set_backdrop"] == {"set": "moon", "params": {"rabbit": 1}}
    before = _story(studio["stories"], "engawa")["scenes"]
    # the stored names back in: the same scenes
    again = lt.lesson_edit("engawa", [{"op": "set_backdrop", "scene": "talk", "set": "set:engawa", "params": by_id["talk"]["set"]},
                                      {"op": "set_backdrop", "scene": "intro", "set": by_id["intro"]["backdrop"], "params": by_id["intro"]["set"]}])
    assert again["saved"] and _story(studio["stories"], "engawa")["scenes"] == before, again
    # and lesson_get's own args round-trip
    lt.lesson_edit("engawa", [{"op": "set_backdrop", "scene": s["id"], **s["set_backdrop"]} for s in got["scenes"] if s.get("set_backdrop")])
    assert _story(studio["stories"], "engawa")["scenes"] == before
    with pytest.raises(lt.LessonToolError, match=r"dango 9"):
        lt.lesson_edit("engawa", [{"op": "set_backdrop", "scene": "talk", "set": "engawa", "params": {"tray": 9}}])


# ------------------------------------------------------------------ furigana VOICEVOX misreads: asked (elicitation)
class _AskingClient:
    """a client's side of ctx.elicit: records each question, answers from `answers` ("decline" or the form's fields)"""

    def __init__(self, answers: list, can: bool = True) -> None:
        from mcp.types import ClientCapabilities, ElicitationCapability, FormElicitationCapability
        self.client_capabilities = ClientCapabilities(elicitation=ElicitationCapability(form=FormElicitationCapability())) if can else ClientCapabilities()
        self.answers = list(answers)
        self.asked: list[tuple[str, dict]] = []

    async def elicit(self, message, schema):
        from mcp.server.elicitation import AcceptedElicitation, DeclinedElicitation
        self.asked.append((message, schema.model_json_schema()))
        a = self.answers.pop(0)
        return DeclinedElicitation() if a == "decline" else AcceptedElicitation(data=schema(**a))


def _misread_lesson(lid: str) -> str:
    made = lt.lesson_create(lid, "くに", "Đất nước")
    ed = lt.lesson_edit(lid, [{"op": "add_line", "scene": "talk", "ja": "{日本|にほん}の {朝|あさ}です。", "vi": "Buổi sáng ở Nhật."}],
                        base_version=made["version"])
    return ed["version"]


def test_a_misread_furigana_is_asked_and_a_yes_voices_it_again_from_the_furigana(studio) -> None:
    import asyncio
    import server
    version = _misread_lesson("kuni")
    client = _AskingClient([{"use_furigana": True, "reading": "にほんの あさです。"}])
    vo = json.loads(asyncio.run(server.lesson_voice("kuni", base_version=version, ctx=client)))
    (message, form), = client.asked
    assert "l04" in message and "ニッポン" in message and "日本=にほん" in message and "「にほんの あさです。」" in message
    assert form["properties"]["reading"]["default"] == "にほんの あさです。" and form["properties"]["use_furigana"]["default"] is True
    assert vo["asked"] == {"l04": "fixed"} and vo["revoiced"] == ["l04"] and "readings" not in vo, vo
    assert _FakeVoicevox.spoken[-1] == "にほんの あさです。", "voiced again from the reading"
    line = next(ln for ln in _story(studio["stories"], "kuni")["scenes"][1]["lines"] if ln["id"] == "l04")
    assert line["ttsText"] == "にほんの あさです。" and vo["version"] == lt._read("kuni")[2], "saved, and the answer's version is the lesson's"


def test_a_misread_declined_or_a_client_that_cannot_ask_keeps_the_readings(studio) -> None:
    import asyncio
    import server
    version = _misread_lesson("kuni")
    no = _AskingClient(["decline"])
    _FakeVoicevox.spoken = []
    vo = json.loads(asyncio.run(server.lesson_voice("kuni", base_version=version, ctx=no)))
    assert vo["asked"] == {"l04": "decline"} and set(vo["readings"]) == {"l04"} and "ニッポン" in vo["readings"]["l04"]
    assert _FakeVoicevox.spoken[-1] == "日本の朝です。" and _FakeVoicevox.spoken.count("日本の朝です。") == 1 and "ttsText" not in _story(studio["stories"], "kuni")["scenes"][1]["lines"][-1], "nothing voiced again"
    # a client without elicitation, or ask=False: the readings as before, nobody asked
    version = _misread_lesson("kuni2")
    mute = _AskingClient([], can=False)
    vo = json.loads(asyncio.run(server.lesson_voice("kuni2", base_version=version, ctx=mute)))
    assert set(vo["readings"]) == {"l04"} and "asked" not in vo and mute.asked == []
    version = _misread_lesson("kuni3")
    quiet = _AskingClient([{"use_furigana": True, "reading": "x"}])
    vo = json.loads(asyncio.run(server.lesson_voice("kuni3", base_version=version, ask=False, ctx=quiet)))
    assert set(vo["readings"]) == {"l04"} and quiet.asked == []


# ------------------------------------------------------------------ lesson_play: the lesson in the chat (MCP Apps)
def test_lesson_play_gives_an_apps_client_the_package_and_any_client_the_script(studio, monkeypatch) -> None:
    import asyncio
    import base64
    import io
    import zipfile
    import lesson_app
    import server
    made = lt.lesson_create("asobi", "あそび", "Chơi")
    lt.lesson_edit("asobi", [{"op": "insert_block", "block": "kaimono", "cast": {"a": "piyo", "b": "neko"}}], base_version=made["version"])
    # a new lesson: the published site has none (its branch as this checkout knows it)
    monkeypatch.delenv("JP_STUDIO_PLAYER_URL", raising=False)
    monkeypatch.setattr(lesson_app, "published_story", lambda lid: ("no", None))
    monkeypatch.setattr(lesson_app, "studio_status", lambda: "not running")
    for_model, for_view, package = lesson_app.play("asobi", scene=9, aspect="9x16", autoplay=True)
    assert for_view["scene"] == 2 and for_view["aspect"] == "9:16" and for_view["autoplay"] is True, "scene clamped, aspect named"
    shop = for_view["scenes"][2]
    assert shop["game"] == "tap" and [ln.get("kind") for ln in shop["lines"]][-1] == "game", "the game's done line is in the script"
    assert shop["lines"][0]["ja"].startswith("すみません") and shop["lines"][0]["vi"]
    # what a spot says while the learner plays is in the script too (the counting ひとつ, ふたつ … was left out)
    count = lesson_app.script_of({"scenes": [{"lines": [], "interaction": {"type": "tap", "spots": [
        {"id": "a", "x": 1, "y": 1, "line": {"id": "t1", "ja": "ひとつ", "vi": "Một"}}], "doneLine": {"id": "d", "ja": "できた"}},
        "people": {"neko": {"onTap": {"line": {"id": "p1", "ja": "にゃあ"}}}}}]})[0]["lines"]
    assert [(ln["id"], ln.get("kind")) for ln in count] == [("t1", "game"), ("d", "game"), ("p1", "tap")], count
    pkg = zipfile.ZipFile(io.BytesIO(base64.b64decode(package["base64"])))
    assert json.loads(pkg.read("manifest.json"))["id"] == "asobi" and for_model["package_bytes"] == package["bytes"]
    assert for_view["package"] == {"name": "asobi.lesson.zip", "bytes": package["bytes"], "meta": lesson_app.PACKAGE_META}
    # the site has no page for it: the link plays it as saved through タヌ Studio's server here, the package anywhere
    assert for_view["player"] == lesson_app.DEFAULT_PLAYER and for_model["site"] == "not published"
    assert for_model["link"] == for_view["link"] == "http://127.0.0.1:8765/app/?story=asobi&scene=2", for_model
    assert for_model["site_link"] == f"{lesson_app.DEFAULT_PLAYER}?story=asobi&scene=2"
    assert "no page" in for_model["how"] and "studio_server.py" in for_model["how"] and "📦 Mở gói bài" in for_model["how"]
    assert "asobi.lesson.zip" in for_model["how"] and "lesson_package" in for_model["how"]
    assert "base64" not in json.dumps(for_model) and "base64" not in json.dumps(for_view), "the package only in _meta"
    # too big for a chat app: no package, the site's copy, and why
    monkeypatch.setattr(lesson_app, "MAX_PACKAGE_BYTES", 100)
    _, big, none = lesson_app.play("asobi")
    assert none is None and big["package"] is None and "MB" in big["note"]
    monkeypatch.setattr(lesson_app, "MAX_PACKAGE_BYTES", 6 * 1024 * 1024)
    # through the server: the model's text, the View's script, the package in _meta (no client shows it to a model)
    res = asyncio.run(server.mcp.call_tool("lesson_play", {"lesson_id": "asobi"}))
    text = json.loads(res.content[0].text)
    assert not res.is_error and res.structured_content["scenes"][2]["lines"][0]["ja"].startswith("すみません")
    assert res.meta[lesson_app.PACKAGE_META]["bytes"] == text["package_bytes"] and "MCP Apps" in text["shown"]
    assert "base64" not in res.content[0].text
    bad = asyncio.run(server.mcp.call_tool("lesson_play", {"lesson_id": "nope"}))
    assert bad.is_error and "nope" in bad.content[0].text
    # published as saved: the site's page; an older version there: the Studio's server again; no git: the site's page
    story = lt.lesson_get("asobi", full=True)["story"]
    monkeypatch.setattr(lesson_app, "published_story", lambda lid: ("yes", json.loads(json.dumps(story))))
    m, v, _ = lesson_app.play("asobi")
    assert (m["site"], m["link"], v["link"]) == ("published", f"{lesson_app.DEFAULT_PLAYER}?story=asobi", f"{lesson_app.DEFAULT_PLAYER}?story=asobi")
    assert "site_link" not in m and "as saved" in m["how"]
    monkeypatch.setattr(lesson_app, "published_story", lambda lid: ("yes", {**story, "titleVi": "cũ"}))
    monkeypatch.setattr(lesson_app, "studio_status", lambda: "running")
    m, _, _ = lesson_app.play("asobi", scene=1)
    assert (m["site"], m["link"]) == ("older version", "http://127.0.0.1:8765/app/?story=asobi&scene=1") and "running now" in m["how"]
    monkeypatch.setenv("JP_STUDIO_SERVER_URL", "http://127.0.0.1:9000")
    assert lesson_app.play("asobi")[0]["link"] == "http://127.0.0.1:9000/app/?story=asobi"
    monkeypatch.setattr(lesson_app, "published_story", lambda lid: ("unknown", None))
    m, _, _ = lesson_app.play("asobi")
    assert (m["site"], m["link"]) == ("not checked", f"{lesson_app.DEFAULT_PLAYER}?story=asobi") and "origin/main" in m["how"]
    # another player (a local preview): JP_STUDIO_PLAYER_URL, ending with /; what it serves is not checked
    monkeypatch.setenv("JP_STUDIO_PLAYER_URL", "http://127.0.0.1:4173/jp-pixel-story")
    m, _, _ = lesson_app.play("asobi")
    assert (m["site"], m["link"]) == ("not checked", "http://127.0.0.1:4173/jp-pixel-story/?story=asobi")
    assert lesson_app.player_url() == "http://127.0.0.1:4173/jp-pixel-story/" and lesson_app.player_origin() == "http://127.0.0.1:4173"
    monkeypatch.setenv("JP_STUDIO_PLAYER_URL", "file:///x")
    with pytest.raises(lesson_app.LessonAppError):
        lesson_app.player_url()
    monkeypatch.setenv("JP_STUDIO_SERVER_URL", "ftp://x")
    with pytest.raises(lesson_app.LessonAppError):
        lesson_app.studio_url()


def test_lesson_play_asks_the_studio_server_and_git_what_plays_a_lesson(monkeypatch: pytest.MonkeyPatch) -> None:
    import lesson_app

    class Status(BaseHTTPRequestHandler):
        app: str | None = "app/"

        def do_GET(self) -> None:  # noqa: N802
            body = json.dumps({"ok": True, "app": Status.app}).encode()
            self.send_response(200 if self.path == "/api/status" else 404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: object) -> None:
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Status)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        monkeypatch.setenv("JP_STUDIO_SERVER_URL", f"http://127.0.0.1:{srv.server_address[1]}")
        assert lesson_app.studio_status() == "running"
        Status.app = None
        assert lesson_app.studio_status() == "no app", "running, without web/dist"
    finally:
        srv.shutdown()
        srv.server_close()
    assert lesson_app.studio_status() == "not running"
    # the published branch's copy, by git: a lesson of the site, a lesson it has not (a checkout without the branch:
    # unknown, and lesson_play says it did not check)
    found, story = lesson_app.published_story("youbi-uta")
    assert found in ("yes", "unknown")
    if found == "yes":
        assert story["id"] == "youbi-uta" and lesson_app.published_story("no-such-lesson-zz") == ("no", None)
    monkeypatch.setattr(lesson_app, "PUBLISHED_REF", "refs/heads/no-such-branch-zz")
    assert lesson_app.published_story("youbi-uta") == ("unknown", None)


def test_lesson_play_is_bound_to_its_view_which_may_frame_only_the_player() -> None:
    import asyncio
    import lesson_app
    import server
    tool = next(t for t in asyncio.run(server.mcp.list_tools()) if t.name == "lesson_play")
    assert tool.meta["ui"]["resourceUri"] == lesson_app.VIEW_URI and tool.annotations.read_only_hint
    res = next(r for r in asyncio.run(server.mcp.list_resources()) if str(r.uri) == lesson_app.VIEW_URI)
    assert res.mime_type == "text/html;profile=mcp-app"
    assert res.meta["ui"]["csp"] == {"frameDomains": [lesson_app.player_origin()]}, "frames from the player's site only"
    html = asyncio.run(server.mcp.read_resource(lesson_app.VIEW_URI))[0].content
    assert html.startswith("<!doctype html>") and '"ui/initialize"' in html and "ui/notifications/tool-result" in html
    assert "fetch(" not in html, "no network of its own: the package comes in the result"
