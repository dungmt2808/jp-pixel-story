"""タヌ Studio by command (lesson_tools.py, the MCP lesson_* / character_* tools): a lesson made, edited, voiced,
checked and packaged on a scratch lessons folder, with copies of the Studio's data and a stand-in VOICEVOX — nothing
is written into web/public or labs/. The pictures and the MP4 run in exporter/tests/mcp.e2e.mjs (a browser)."""

from __future__ import annotations

import io
import json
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

    def log_message(self, *args) -> None:  # noqa: D401
        pass

    def do_POST(self) -> None:  # noqa: N802
        u = urlparse(self.path)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if u.path == "/audio_query":
            text = parse_qs(u.query).get("text", [""])[0]
            _FakeVoicevox.spoken.append(text)
            moras = [{"text": c, "consonant": "k", "consonant_length": 0.04, "vowel": "a", "vowel_length": 0.08, "pitch": 5.5}
                     for c in text if c not in "、。！？!? "]
            out = json.dumps({"accent_phrases": [{"moras": moras, "accent": 1, "pause_mora": None}], "speedScale": 1, "pitchScale": 0,
                              "intonationScale": 1, "volumeScale": 1, "prePhonemeLength": 0.1, "postPhonemeLength": 0.1,
                              "outputSamplingRate": 24000, "outputStereo": False, "kana": text}).encode()
            ctype = "application/json"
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
    yield {"stories": stories, "labs": labs, "out": tmp_path / "out"}
    srv.shutdown()


def _story(stories: Path, lid: str) -> dict:
    return json.loads((stories / lid / "story.json").read_text(encoding="utf-8"))


def test_list_says_what_a_lesson_can_use(studio) -> None:
    res = lt.lesson_list()
    info = res["studio"]
    assert res["lessons"] == []
    assert set(info["voices"]) == {"narr", "tanu", "piyo", "daifuku"}
    assert info["sets"]["village"] == {"feet": 174, "params": ["cam", "tod"]}
    assert info["sets"]["snow"]["feet"] == 168
    assert {"tanu", "piyo", "daifuku", "neko", "tsuru"} <= set(info["characters"])
    assert {"wave", "nod", "hug_one.A", "hug_one.B"} <= set(info["actions"])
    assert "engawa_tsukimi" in info["stagedScenes"]
    assert {"add_line", "add_cue", "add_drag_game", "insert_staged_scene", "put_scene", "set_person"} <= set(info["ops"])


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
    assert all(m.startswith("[Missing audioUrl]") for m in ed["issues"])  # not voiced yet: saved anyway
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
    assert not dry["saved"] and dry["version"] == made["version"] and dry["story"]["scenes"][0]["lines"][0]["vi"] == "Trời đẹp lắm."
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
