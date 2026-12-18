"""Tests for labs/mascot-motion/studio_server.py (P0 safety & concurrency)."""

from __future__ import annotations

import importlib.util
import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path


def _load_studio_server():
    path = Path(__file__).resolve().parents[2] / "labs" / "mascot-motion" / "studio_server.py"
    spec = importlib.util.spec_from_file_location("studio_server", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


studio_server = _load_studio_server()


def _http_json(url: str, method: str = "GET", body: dict | None = None, headers: dict[str, str] | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = dict(headers or {})
    if data is not None:
        req_headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=req_headers)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))


def test_write_json_concurrent_atomic_no_tmp_leftover(tmp_path: Path) -> None:
    target = tmp_path / "motions.json"
    errors: list[Exception] = []

    def worker(idx: int) -> None:
        try:
            for step in range(8):
                studio_server.write_json(target, {"worker": idx, "step": step})
        except Exception as exc:  # pragma: no cover
            errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert not errors
    loaded = json.loads(target.read_text(encoding="utf-8"))
    assert "worker" in loaded and "step" in loaded
    leftover_tmps = list(tmp_path.glob("*.tmp"))
    assert leftover_tmps == []


def test_origin_host_guard_and_ai_key_status(tmp_path: Path, monkeypatch) -> None:
    for var in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "STUDIO_AI_PROXY"):
        monkeypatch.delenv(var, raising=False)

    gemini_calls: list[str] = []
    monkeypatch.setattr(studio_server, "gemini", lambda prompt, temp: gemini_calls.append(prompt) or ("{}", "mock"))

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    port = srv.server_port
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{port}"

        code, status_no_key = _http_json(f"{base}/api/status")
        assert code == 200
        assert status_no_key["ok"] is True
        assert status_no_key["ai"] is False

        # Cross-origin / wrong-port / Sec-Fetch-Site must be blocked with 403
        code, err = _http_json(
            f"{base}/api/save/motions.json",
            method="PUT",
            body={"a": 1},
            headers={"Origin": "https://evil.example"},
        )
        assert code == 403
        assert err["error"] == "forbidden origin"

        code, _ = _http_json(
            f"{base}/api/export",
            method="POST",
            body={"name": "test", "files": {}},
            headers={"Origin": "http://127.0.0.1:9999"},
        )
        assert code == 403

        code, _ = _http_json(
            f"{base}/api/ai",
            method="POST",
            body={"prompt": "jump"},
            headers={"Sec-Fetch-Site": "cross-site"},
        )
        assert code == 403

        # Missing API key fails fast with 400 and never calls gemini()
        code, ai_err = _http_json(
            f"{base}/api/ai",
            method="POST",
            body={"prompt": "jump", "n": 1},
            headers={"Origin": base},
        )
        assert code == 400
        assert "GEMINI_API_KEY" in ai_err["error"]
        assert gemini_calls == []

        # Valid same-origin PUT succeeds and writes inside tmp_path
        motions = {"_doc": "x", "nod": {"dur": 1, "keys": [{"t": 0, "headTilt": 0.1}]}}
        code, saved = _http_json(
            f"{base}/api/save/motions.json",
            method="PUT",
            body=motions,
            headers={"Origin": base},
        )
        assert code == 200
        assert saved == {"saved": "motions.json"}
        assert json.loads((tmp_path / "motions.json").read_text(encoding="utf-8")) == motions

        # With GEMINI_API_KEY configured, /api/status reports ai: True
        monkeypatch.setenv("GEMINI_API_KEY", "test-key")
        code, status_with_key = _http_json(f"{base}/api/status")
        assert code == 200
        assert status_with_key["ai"] is True
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=5)


def _make_pcm_wav_bytes(duration_sec: float = 0.25, rate: int = 24000) -> bytes:
    import io
    import math
    import struct
    import wave

    nframes = int(duration_sec * rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        frames = bytearray()
        for i in range(nframes):
            val = int(12000 * math.sin(2 * math.pi * 440 * i / rate))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def test_studio_server_palettes_tts_and_rig_export(tmp_path: Path, monkeypatch) -> None:
    import base64
    import io

    mock_query = {
        "accent_phrases": [
            {
                "moras": [
                    {"consonant": "k", "consonant_length": 0.04, "vowel": "o", "vowel_length": 0.08},
                    {"consonant": "n", "consonant_length": 0.04, "vowel": "N", "vowel_length": 0.06},
                    {"consonant": None, "consonant_length": None, "vowel": "a", "vowel_length": 0.07},
                ],
                "pause_mora": None,
            }
        ],
        "speedScale": 1.0,
        "prePhonemeLength": 0.0,
        "postPhonemeLength": 0.0,
    }
    wav_bytes = _make_pcm_wav_bytes()

    class _FakeResp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    real_urlopen = urllib.request.urlopen
    voicevox_down = {"flag": False}

    def fake_urlopen(req, *args, **kwargs):
        url = req.full_url if isinstance(req, urllib.request.Request) else str(req)
        if "127.0.0.1:50021" in url:
            if voicevox_down["flag"]:
                raise urllib.error.URLError("connection refused")
            if "/audio_query" in url:
                return _FakeResp(json.dumps(mock_query).encode("utf-8"))
            if "/synthesis" in url:
                return _FakeResp(wav_bytes)
        return real_urlopen(req, *args, **kwargs)

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    port = srv.server_port
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{port}"

        code, pals = _http_json(f"{base}/api/palettes")
        assert code == 200
        assert "jp_story_master" in pals["palettes"]
        assert len(pals["palettes"]["jp_story_master"]["colors"]) >= 16

        # POST /api/tts succeeds with mocked VOICEVOX + lipsync.py + 60 normalized peaks
        code, tts = _http_json(
            f"{base}/api/tts",
            method="POST",
            body={"text": "こんあ", "speakerId": 3, "speedScale": 1.0},
            headers={"Origin": base},
        )
        assert code == 200
        assert tts["audioDataUrl"].startswith("data:audio/wav;base64,")
        assert tts["durationSec"] > 0.2
        assert ":o" in tts["mouth"] or ":a" in tts["mouth"]
        assert ":n" in tts["mouth"]
        assert tts["moras"] and all(float(tok.split(":")[0]) >= 0 for tok in tts["moras"].split())
        assert len(tts["peaks"]) == 60
        assert all(0.0 <= p <= 1.0 for p in tts["peaks"])

        # Cross-origin blocked on /api/tts
        code, err = _http_json(
            f"{base}/api/tts",
            method="POST",
            body={"text": "こんあ", "speakerId": 3},
            headers={"Origin": "https://evil.example"},
        )
        assert code == 403
        assert err["error"] == "forbidden origin"

        # 503 when VOICEVOX is unreachable
        voicevox_down["flag"] = True
        code, err503 = _http_json(
            f"{base}/api/tts",
            method="POST",
            body={"text": "こんあ", "speakerId": 3},
            headers={"Origin": base},
        )
        assert code == 503
        assert "VOICEVOX" in err503["error"]

        # POST /api/export supports Bust+Rig files
        dummy_png = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n").decode("ascii")
        code, ex = _http_json(
            f"{base}/api/export",
            method="POST",
            body={
                "name": "tanu_bust",
                "files": {
                    "spritesheet.png": dummy_png,
                    "meta.json": {"frameWidth": 16, "frameHeight": 16, "frameCount": 4},
                    "rig.json": {"version": 1, "frameWidth": 16, "frameHeight": 16, "neckRow": 9},
                    "body.png": dummy_png,
                    "head.png": dummy_png,
                },
            },
            headers={"Origin": base},
        )
        assert code == 200
        assert "export/tanu_bust/rig.json" in ex["written"]
        assert "export/tanu_bust/body.png" in ex["written"]
        assert "export/tanu_bust/head.png" in ex["written"]
        assert (tmp_path / "export" / "tanu_bust" / "rig.json").exists()
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=5)


def test_missing_files_get_a_real_404_and_bad_fields_a_400(tmp_path: Path) -> None:
    """A 404 used to crash log_message (args[0] is an HTTPStatus there) and the browser got an empty response."""

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    (tmp_path / "studio.html").write_text("<!doctype html>", encoding="utf-8")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    port = srv.server_port
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{port}"
        for missing in ("/favicon.ico", "/audio/sfx_nope.wav"):
            try:
                urllib.request.urlopen(base + missing, timeout=5)
                raise AssertionError("expected a 404")
            except urllib.error.HTTPError as exc:
                assert exc.code == 404
        with urllib.request.urlopen(base + "/studio.html", timeout=5) as resp:
            assert resp.status == 200

        code, err = _http_json(f"{base}/api/tts", method="POST", body={"text": "あ", "speakerId": "zunda"}, headers={"Origin": base})
        assert code == 400 and "speakerId" in err["error"]
        code, err = _http_json(f"{base}/api/tts", method="POST", body={"text": "あ", "speedScale": 9}, headers={"Origin": base})
        assert code == 400 and "speedScale" in err["error"]
        code, err = _http_json(f"{base}/api/ai", method="POST", body={"prompt": "x", "n": "many"}, headers={"Origin": base})
        assert code == 400
        code, err = _http_json(f"{base}/api/export", method="POST", body=[1, 2], headers={"Origin": base})
        assert code == 400
        code, err = _http_json(
            f"{base}/api/export", method="POST",
            body={"name": "bad", "files": {"spritesheet.png": 42}}, headers={"Origin": base},
        )
        assert code == 400 and "data URL" in err["error"]
    finally:
        srv.shutdown()
        srv.server_close()


def test_lesson_tab_lists_opens_validates_and_saves_a_story(tmp_path: Path, monkeypatch) -> None:
    """Studio's lesson tab: /api/stories, /api/story, /api/validate (scratch copy, nothing written), PUT /api/story."""
    import shutil

    real = Path(__file__).resolve().parents[2] / "web" / "public" / "stories"
    stories = tmp_path / "public" / "stories"
    shutil.copytree(real / "tsukimi", stories / "tsukimi")
    catalog = json.loads((real / "index.json").read_text(encoding="utf-8"))
    (stories / "index.json").write_text(json.dumps({"stories": [e for e in catalog["stories"] if e["id"] == "tsukimi"]}), encoding="utf-8")
    monkeypatch.setattr(studio_server, "STORIES_DIR", stories)
    original = (stories / "tsukimi" / "story.json").read_text(encoding="utf-8")

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{srv.server_port}"
        code, res = _http_json(f"{base}/api/stories")
        assert code == 200 and [s["id"] for s in res["stories"]] == ["tsukimi"]
        assert res["stories"][0]["generator"] == "art-src/tsukimi/build_story.py"
        code, res = _http_json(f"{base}/api/story?id=tsukimi")
        assert code == 200 and res["indent"] == 1 and res["story"]["id"] == "tsukimi"
        story = res["story"]
        assert _http_json(f"{base}/api/story?id=../etc")[0] == 400
        assert _http_json(f"{base}/api/story?id=nope")[0] == 404

        # a broken edit: a mascot action that does not exist; checked on a scratch copy, the file is untouched
        tanu = story["scenes"][1]["people"]["tanu"]
        tanu["onTap"]["over"] = "wavee"
        hdr = {"Origin": base}
        code, res = _http_json(f"{base}/api/validate", method="POST", body={"id": "tsukimi", "story": story}, headers=hdr)
        assert code == 200 and not res["ok"]
        assert any("[Mascot Action]" in m and "wavee" in m for m in res["issues"]), res["issues"]
        assert all("studio-lesson-" not in m for m in res["issues"] + res["warnings"])  # real paths, not the scratch copy
        assert (stories / "tsukimi" / "story.json").read_text(encoding="utf-8") == original

        # saving refuses while it has errors, force writes anyway; a fixed story saves with the file's own indent
        code, res = _http_json(f"{base}/api/story?id=tsukimi", method="PUT", body={"story": story}, headers=hdr)
        assert code == 200 and res["saved"] is False
        assert (stories / "tsukimi" / "story.json").read_text(encoding="utf-8") == original
        tanu["onTap"]["over"] = "wave"
        story["scenes"][0]["lines"][0]["vi"] = "Đêm nay là đêm rằm (sửa trong Studio)."
        code, res = _http_json(f"{base}/api/story?id=tsukimi", method="PUT", body={"story": story}, headers=hdr)
        assert code == 200 and res["saved"] and res["ok"], res
        text = (stories / "tsukimi" / "story.json").read_text(encoding="utf-8")
        assert text.startswith('{\n "id"') and "(sửa trong Studio)" in text
        assert text.count("\n") == original.count("\n")  # one value changed, same layout

        # conflicts: a save from the version the studio opened is refused once the file changed on disk (409 + the
        # disk version), written with overwrite; a save from the current version goes through
        code, res = _http_json(f"{base}/api/story?id=tsukimi")
        v1 = res["version"]
        assert v1 == studio_server.file_version(text)
        disk = json.loads(text)
        disk["scenes"][0]["lines"][0]["vi"] = "Sửa bằng build_story.py"
        (stories / "tsukimi" / "story.json").write_text(json.dumps(disk, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        story["scenes"][0]["lines"][0]["vi"] = "Sửa trong Studio lần hai"
        code, res = _http_json(f"{base}/api/story?id=tsukimi", method="PUT", body={"story": story, "baseVersion": v1}, headers=hdr)
        assert code == 409 and res["conflict"] and not res["saved"], res
        assert res["story"]["scenes"][0]["lines"][0]["vi"] == "Sửa bằng build_story.py" and res["version"] != v1
        assert "build_story.py" in (stories / "tsukimi" / "story.json").read_text(encoding="utf-8")  # untouched
        code, res = _http_json(f"{base}/api/story?id=tsukimi", method="PUT", body={"story": story, "baseVersion": v1, "overwrite": True}, headers=hdr)
        assert code == 200 and res["saved"], res
        v2 = res["version"]
        assert v2 == studio_server.file_version((stories / "tsukimi" / "story.json").read_text(encoding="utf-8"))
        story["scenes"][0]["lines"][0]["vi"] = "Sửa lần ba"
        code, res = _http_json(f"{base}/api/story?id=tsukimi", method="PUT", body={"story": story, "baseVersion": v2}, headers=hdr)
        assert code == 200 and res["saved"] and res["version"] != v2

        # another site cannot write
        code, _ = _http_json(f"{base}/api/story?id=tsukimi", method="PUT", body={"story": story}, headers={"Origin": "https://evil.example"})
        assert code == 403
        assert _http_json(f"{base}/api/validate", method="POST", body={"id": "tsukimi", "story": {"x": 1}}, headers=hdr)[0] == 400
    finally:
        srv.shutdown()
        srv.server_close()


def _lesson_template(story_id: str) -> tuple[dict, dict]:
    """the Studio's "+ Bài mới" template (labs/mascot-motion/lesson.js newStory + catalogEntry), made by node"""
    import shutil
    import subprocess

    import pytest

    node = shutil.which("node")
    if not node:
        pytest.skip("node is needed to build the Studio's lesson template")
    lesson_js = Path(__file__).resolve().parents[2] / "labs" / "mascot-motion" / "lesson.js"
    code = (  # lesson.js is an ES module (as the Studio imports it)
        "const { Lesson: L } = await import(process.argv[1]);"
        "const s = L.newStory({ id: process.argv[2], titleJa: 'はじめて', titleVi: 'Lần đầu' });"
        "console.log(JSON.stringify({ story: s, entry: L.catalogEntry(s) }));"
    )
    out = subprocess.run([node, "--input-type=module", "-e", code, lesson_js.as_uri(), story_id],
                         check=True, capture_output=True, text=True).stdout
    data = json.loads(out)
    return data["story"], data["entry"]


def test_new_lesson_from_the_template_then_voices_for_edited_lines(tmp_path: Path, monkeypatch) -> None:
    """S2: "+ Bài mới" makes the folder + catalog entry (never over an existing id); 🔊 makes a clip per wording
    (<line id>-<ttsHash>), reused while the words stay, never over the saved one; a save prunes what it no longer uses."""
    stories = tmp_path / "public" / "stories"
    stories.mkdir(parents=True)
    (stories / "index.json").write_text(json.dumps({"stories": [{"id": "old", "kind": "engine"}]}, indent=2) + "\n", encoding="utf-8")
    monkeypatch.setattr(studio_server, "STORIES_DIR", stories)
    rendered: list[str] = []

    def fake_render(spec, out_path: Path):
        rendered.append(spec.text)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(b"ID3 fake clip " + spec.text.encode("utf-8"))
        return 1.25, {"mouth": "0.10:a 0.30:i 0.50:n", "moras": "0.10:ア 0.30:イ"}

    monkeypatch.setattr(studio_server, "render_line_clip", fake_render)

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    story, entry = _lesson_template("hajimete")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{srv.server_port}"
        hdr = {"Origin": base}
        code, res = _http_json(f"{base}/api/story/new", method="POST", body={"story": story, "entry": entry}, headers=hdr)
        assert code == 200 and res["created"], res
        index_text = (stories / "index.json").read_text(encoding="utf-8")
        assert index_text.startswith('{\n  "stories"')  # the catalog keeps its indent
        catalog = json.loads(index_text)["stories"]
        assert [e["id"] for e in catalog] == ["old", "hajimete"]
        assert catalog[1]["kind"] == "engine" and catalog[1]["sceneCount"] == 2 and catalog[1]["titleJa"] == "はじめて"
        assert json.loads((stories / "hajimete" / "story.json").read_text(encoding="utf-8")) == story
        # an id that exists (folder or catalog) is never overwritten; broken ids / shapes are refused
        assert _http_json(f"{base}/api/story/new", method="POST", body={"story": story}, headers=hdr)[0] == 409
        assert _http_json(f"{base}/api/story/new", method="POST", body={"story": {**story, "id": "old"}}, headers=hdr)[0] == 409
        assert _http_json(f"{base}/api/story/new", method="POST", body={"story": {**story, "id": "../x"}}, headers=hdr)[0] == 400
        assert _http_json(f"{base}/api/story/new", method="POST", body={"story": {**story, "id": "fresh", "scenes": {}}}, headers=hdr)[0] == 400
        assert _http_json(f"{base}/api/story/new", method="POST", body={"story": story}, headers={"Origin": "https://evil.example"})[0] == 403
        # the template is a valid lesson: only its missing audio is reported
        code, res = _http_json(f"{base}/api/validate", method="POST", body={"id": "hajimete", "story": story}, headers=hdr)
        assert code == 200
        assert res["issues"] and all("audio" in m.lower() for m in res["issues"]), res["issues"]

        # 🔊 for an edited line: a clip named by its words' fingerprint, not written into story.json
        line = story["scenes"][1]["lines"][0]
        line["jaRuby"] = line["jaPlain"] = "やあ、ピヨ！"
        code, res = _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": story, "lines": [line["id"], "nope"]}, headers=hdr)
        assert code == 200, res
        v1 = res["voiced"][line["id"]]
        ext = res["format"]
        assert v1["audioUrl"] == f"/stories/hajimete/audio/{line['id']}-{v1['ttsHash']}.{ext}" and v1["durationSec"] == 1.25 and v1["mouth"] and v1["moras"] == "0.10:ア 0.30:イ"
        assert res["errors"] == {"nope": "không có câu này trong bài"}
        assert rendered == ["やあ、ピヨ！"]
        assert (stories / "hajimete" / "audio" / Path(v1["audioUrl"]).name).is_file()
        assert "audioUrl" not in json.loads((stories / "hajimete" / "story.json").read_text(encoding="utf-8"))["scenes"][1]["lines"][0]
        # the same words with their clip: nothing to make
        line.update(v1)
        code, res = _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": story, "lines": [line["id"]]}, headers=hdr)
        assert code == 200 and res["voiced"][line["id"]] == v1 and rendered == ["やあ、ピヨ！"]
        # saved with that clip, then edited again: a new clip; the saved one stays until a save drops it
        code, res = _http_json(f"{base}/api/story?id=hajimete", method="PUT", body={"story": story, "force": True}, headers=hdr)
        assert code == 200 and res["saved"] and res["pruned"] == [], res
        line["jaRuby"] = line["jaPlain"] = "こんばんは、ピヨ！"
        code, res = _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": story, "lines": [line["id"]]}, headers=hdr)
        v2 = res["voiced"][line["id"]]
        assert v2["audioUrl"] != v1["audioUrl"] and rendered[-1] == "こんばんは、ピヨ！"
        assert (stories / "hajimete" / "audio" / Path(v1["audioUrl"]).name).is_file()
        line.update(v2)
        # a clip of another tool (not <id>-<hash>) is never pruned
        (stories / "hajimete" / "audio" / "l01.mp3").write_bytes(b"batch")
        # another tab voiced its own unsaved edit of the lesson: a save from THIS tab must not delete that clip
        other = json.loads(json.dumps(story))
        other_line = other["scenes"][1]["lines"][1]
        other_line["jaRuby"] = other_line["jaPlain"] = "またね、タヌ！"
        code, res = _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": other, "lines": [other_line["id"]]}, headers=hdr)
        fresh = Path(res["voiced"][other_line["id"]]["audioUrl"]).name
        code, res = _http_json(f"{base}/api/story?id=hajimete", method="PUT", body={"story": story, "force": True}, headers=hdr)
        assert code == 200 and res["saved"] and res["pruned"] == [Path(v1["audioUrl"]).name], res
        assert sorted(f.name for f in (stories / "hajimete" / "audio").iterdir()) == sorted(["l01.mp3", Path(v2["audioUrl"]).name, fresh])
        # once the other tab saves with it, the clip is the lesson's; a later save without it prunes it
        other_line.update(res_v := _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": other, "lines": [other_line["id"]]}, headers=hdr)[1]["voiced"][other_line["id"]])
        assert Path(res_v["audioUrl"]).name == fresh
        other["scenes"][1]["lines"][0].update(v2)
        code, res = _http_json(f"{base}/api/story?id=hajimete", method="PUT", body={"story": other, "force": True}, headers=hdr)
        assert code == 200 and res["saved"] and res["pruned"] == [], res
        code, res = _http_json(f"{base}/api/story?id=hajimete", method="PUT", body={"story": story, "force": True}, headers=hdr)
        assert code == 200 and res["saved"] and res["pruned"] == [fresh], res

        # bad requests and VOICEVOX offline
        assert _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": story, "lines": ["../x"]}, headers=hdr)[0] == 400
        assert _http_json(f"{base}/api/story/voice", method="POST", body={"id": "nope", "story": story, "lines": ["l01"]}, headers=hdr)[0] == 404

        def offline(spec, out_path):
            raise studio_server.VoicevoxUnavailableError("VOICEVOX không chạy")

        monkeypatch.setattr(studio_server, "render_line_clip", offline)
        line["jaRuby"] = line["jaPlain"] = "またね！"
        code, res = _http_json(f"{base}/api/story/voice", method="POST", body={"id": "hajimete", "story": story, "lines": [line["id"]]}, headers=hdr)
        assert code == 503 and "VOICEVOX" in res["error"]
    finally:
        srv.shutdown()
        srv.server_close()


def test_lesson_package_of_the_unsaved_draft(tmp_path: Path, monkeypatch) -> None:
    """S4: 📦 Xuất gói packages the Studio's draft (not the saved file): its story.json, the clips it plays, credits;
    a draft content_validator rejects needs `force`, missing media is listed."""
    import io
    import zipfile

    import lesson_package

    stories = tmp_path / "public" / "stories"
    stories.mkdir(parents=True)
    (stories / "index.json").write_text(json.dumps({"stories": []}) + "\n", encoding="utf-8")
    monkeypatch.setattr(studio_server, "STORIES_DIR", stories)

    def fake_render(spec, out_path: Path):
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(b"ID3" + spec.text.encode("utf-8").ljust(700, b"\0"))
        return 1.25, {"mouth": "0.10:a 0.30:i 0.50:n", "moras": "0.10:ア 0.30:イ"}

    monkeypatch.setattr(studio_server, "render_line_clip", fake_render)

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    story, entry = _lesson_template("tsutsumu")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    def post_zip(body):
        req = urllib.request.Request(f"{base}/api/story/package", data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Origin": base})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read(), dict(r.headers)
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8")), {}

    try:
        base = f"http://127.0.0.1:{srv.server_port}"
        hdr = {"Origin": base}
        assert _http_json(f"{base}/api/story/new", method="POST", body={"story": story, "entry": entry}, headers=hdr)[0] == 200
        # no voices yet: content_validator says so, nothing is packaged unless forced
        code, res, _ = post_zip({"id": "tsutsumu", "story": story})
        assert code == 422 and res["issues"] and not res.get("packaged"), res
        # voiced and edited in the Studio, NOT saved
        ids = [ln["id"] for sc in story["scenes"] for ln in sc["lines"]]
        code, res = _http_json(f"{base}/api/story/voice", method="POST", body={"id": "tsutsumu", "story": story, "lines": ids}, headers=hdr)
        assert code == 200 and set(res["voiced"]) == set(ids), res
        for sc in story["scenes"]:
            for ln in sc["lines"]:
                ln.update(res["voiced"][ln["id"]])
        story["scenes"][1]["lines"][1]["vi"] = "Chào Tanu! (bản nháp)"
        code, blob, headers = post_zip({"id": "tsutsumu", "story": story})
        assert code == 200, blob
        assert headers["Content-Type"] == "application/zip" and "tsutsumu.lesson.zip" in headers["Content-Disposition"]
        summary = json.loads(headers["X-Lesson-Package"])
        assert summary["id"] == "tsutsumu" and summary["bytes"] == len(blob) and summary["issues"] == 0
        assert set(summary["credits"]) == {"VOICEVOX:青山龍星", "VOICEVOX:ずんだもん", "VOICEVOX:春日部つむぎ"}
        manifest, files = lesson_package.read_package(blob)
        packed = json.loads(files["stories/tsutsumu/story.json"])
        assert packed == story  # the draft, not the file on disk
        assert "bản nháp" not in (stories / "tsutsumu" / "story.json").read_text(encoding="utf-8")
        clips = sorted(ln["audioUrl"].lstrip("/") for sc in story["scenes"] for ln in sc["lines"])
        assert sorted(p for p in files if p.endswith((".mp3", ".wav"))) == clips
        assert zipfile.ZipFile(io.BytesIO(blob)).namelist()[0] == "manifest.json"
        # a clip deleted on disk: the package names it; another id's story is refused
        # a motion the lesson plays, as the Studio has it NOW (edited, not saved): inside the package (PR #12 review)
        motions = json.loads((Path(studio_server.HERE) / "motions.json").read_text(encoding="utf-8"))
        motions["weave_hat"]["dur"] = 3.25
        story["scenes"][1]["people"][next(iter(story["scenes"][1]["people"]))]["pose"] = "weave_hat"
        code, blob, headers = post_zip({"id": "tsutsumu", "story": story, "motions": motions, "characters": {"palette": {}, "guests": {}}})
        assert code == 200, blob
        assert json.loads(headers["X-Lesson-Package"])["motions"] == ["weave_hat"]
        packed = json.loads(lesson_package.read_package(blob)[1]["stories/tsutsumu/story.json"])
        assert packed["mascotMotions"] == {"weave_hat": motions["weave_hat"]}
        # a motion only the Studio has (new, unsaved) is checked as it will play: no [Mascot Action] refusal
        motions["kasa_twirl"] = {**motions["weave_hat"]}
        story["scenes"][1]["people"][next(iter(story["scenes"][1]["people"]))]["pose"] = "kasa_twirl"
        code, blob, _ = post_zip({"id": "tsutsumu", "story": story, "motions": motions})
        assert code == 200, blob
        assert "kasa_twirl" in json.loads(lesson_package.read_package(blob)[1]["stories/tsutsumu/story.json"])["mascotMotions"]
        assert post_zip({"id": "tsutsumu", "story": story})[0] == 422  # without it: an unknown action
        (tmp_path / "public" / clips[0]).unlink()
        code, res, _ = post_zip({"id": "tsutsumu", "story": story, "force": True})
        assert code == 400 and Path(clips[0]).name in res["error"], res
        assert post_zip({"id": "tsutsumu", "story": {**story, "id": "other"}})[0] == 400
        assert post_zip({"id": "nope", "story": {**story, "id": "nope"}})[0] == 404
    finally:
        srv.shutdown()
        srv.server_close()


def test_voice_of_a_reading_records_its_words_and_an_old_reading_is_refused(tmp_path: Path, monkeypatch) -> None:
    """ttsFor (PR #12 review): 🔊 on a line with a ttsText returns the words its clip was made for; a line whose
    reading is still the old words' (ttsFor) is never voiced — the clip would say the old sentence."""
    stories = tmp_path / "stories"
    (stories / "yomi").mkdir(parents=True)
    monkeypatch.setattr(studio_server, "STORIES_DIR", stories)
    spoken: list[str] = []

    def fake_render(spec, out_path: Path):
        spoken.append(spec.text)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(b"ID3 clip")
        return 1.0, None

    monkeypatch.setattr(studio_server, "render_line_clip", fake_render)
    line = {"id": "l01", "voice": "narr", "jaRuby": "{兵十|ひょうじゅう}は {川|かわ}へ。", "jaPlain": "兵十は川へ。", "ttsText": "ひょうじゅうは川へ。"}
    plain = {"id": "l02", "voice": "narr", "jaRuby": "はい。", "jaPlain": "はい。", "ttsFor": "stray"}
    story = {"id": "yomi", "voices": {"narr": {"speakerId": 13}}, "scenes": [{"id": "a", "lines": [line, plain]}]}
    (stories / "yomi" / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    res = studio_server.voice_lines("yomi", story, ["l01", "l02"])
    assert res["voiced"]["l01"]["ttsFor"] == "兵十は川へ。" and "ttsFor" not in res["voiced"]["l02"]
    line.update(res["voiced"]["l01"])
    assert studio_server.voice_lines("yomi", story, ["l01"])["voiced"]["l01"]["ttsFor"] == "兵十は川へ。"  # kept clip too
    # new words, the old reading: an error, nothing made
    line["jaRuby"] = line["jaPlain"] = "こんにちは。"
    n = len(spoken)
    res = studio_server.voice_lines("yomi", story, ["l01"])
    assert res["voiced"] == {} and "cách đọc" in res["errors"]["l01"] and len(spoken) == n
    # the reading confirmed for the new words: voiced
    line["ttsText"] = line["ttsFor"] = "こんにちは。"
    res = studio_server.voice_lines("yomi", story, ["l01"])
    assert res["voiced"]["l01"]["ttsFor"] == "こんにちは。" and spoken[-1] == "こんにちは。"


def test_usage_of_a_guest_character_finds_the_lessons_that_cast_it(tmp_path: Path) -> None:
    """Renaming / deleting a guest in the Studio asks first when a lesson casts it ("kind": "mascot:<key>")."""
    stories = tmp_path / "stories"
    for sid, kind, do in (("uses_mimi", "mascot:mimi", "idle"), ("uses_neko", "mascot:neko", "idle"), ("names_motion", "mascot:tanu", "mimi")):
        (stories / sid).mkdir(parents=True)
        story = {"scenes": [{"id": "s1", "people": {"p": {"kind": kind}}, "cues": [{"people": [{"who": "p", "do": do}]}]}]}
        (stories / sid / "story.json").write_text(json.dumps(story), encoding="utf-8")
    labs = tmp_path / "labs"
    labs.mkdir()
    find = studio_server.find_usages
    assert find("mimi", labs, stories, guest=True) == ["stories/uses_mimi"]
    # a motion called "mimi" is another thing: the lesson that plays it, not the one that casts the guest
    assert find("mimi", labs, stories) == ["stories/names_motion"]
    assert find("mimi_2", labs, stories, guest=True) == []
    assert find("bad name!", labs, stories, guest=True) == []


def test_save_refuses_a_file_of_the_wrong_shape_and_export_stays_in_export(tmp_path: Path) -> None:
    """PUT /api/save used to write any object over motions.json; POST /api/export took ".." for a name and wrote
    into the folder above export/."""

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    good = {"_doc": "kept", "nod": {"dur": 1, "keys": [{"t": 0}]}}
    (tmp_path / "motions.json").write_text(json.dumps(good), encoding="utf-8")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{srv.server_port}"
        h = {"Origin": base}
        for fname, bad in (
            ("motions.json", {"nod": [1, 2]}),
            ("motions.json", {"nod": {"dur": 1}}),
            ("motions.json", {"hug": {"dur": 1, "tracks": {"A": "x"}}}),
            ("characters.json", {"guests": []}),
            ("scenes.json", {"scenes": {"s1": {"set": "plain", "actors": {"who": "tanu"}}}}),
        ):
            code, err = _http_json(f"{base}/api/save/{fname}", method="PUT", body=bad, headers=h)
            assert code == 400, (fname, bad)
            assert err["issues"] and err["issues"][0].startswith("[Studio File]")
        assert json.loads((tmp_path / "motions.json").read_text(encoding="utf-8")) == good
        assert not (tmp_path / "characters.json").exists() and not (tmp_path / "scenes.json").exists()

        # work in progress with errors inside a motion is still saved (the Studio lists those itself)
        wip = {"nod": {"dur": 99, "keys": [{"t": 0, "armR": 40}]}}
        code, _ = _http_json(f"{base}/api/save/motions.json", method="PUT", body=wip, headers=h)
        assert code == 200

        png = "data:image/png;base64,iVBORw0KGgo="
        for name in (".", "..", ".hidden", "../x", "a/b", ""):
            code, _ = _http_json(f"{base}/api/export", method="POST", body={"name": name, "files": {"preview.gif": png}}, headers=h)
            assert code == 400, name
        assert not (tmp_path / "preview.gif").exists() and not (tmp_path / "export" / "preview.gif").exists()
        code, res = _http_json(f"{base}/api/export", method="POST", body={"name": "tanu_bust", "files": {"preview.gif": png}}, headers=h)
        assert code == 200 and res["written"] == ["export/tanu_bust/preview.gif"]
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=5)


def test_palettes_are_read_fresh_and_pure_modules_once() -> None:
    """palettes.py takes palettes_custom.json at import, which the MCP tools add to while the Studio runs."""
    a = studio_server._load_mcp_module("lipsync")
    assert studio_server._load_mcp_module("lipsync") is a
    p1 = studio_server._load_mcp_module("palettes", fresh=True)
    assert studio_server._load_mcp_module("palettes", fresh=True) is not p1


def _raw(base_port: int, method: str, path: str, host: str | None = None) -> tuple[int, dict[str, str], bytes]:
    """a request with the Host header we choose (urllib would send the URL's)"""
    import http.client

    conn = http.client.HTTPConnection("127.0.0.1", base_port, timeout=5)
    try:
        conn.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        conn.putheader("Host", host or f"127.0.0.1:{base_port}")
        conn.endheaders()
        resp = conn.getresponse()
        return resp.status, {k.lower(): v for k, v in resp.getheaders()}, resp.read()
    finally:
        conn.close()


def test_reads_too_must_name_this_machine_in_host(tmp_path: Path) -> None:
    """DNS rebinding: a page of evil.example whose name points at 127.0.0.1 sends `Host: evil.example` — it read the
    lessons (GET /api/story, the static files) before; only writes were checked"""
    (tmp_path / "motions.json").write_text('{"_doc": "x"}', encoding="utf-8")

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    port = srv.server_port
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        for path in ("/api/status", "/api/stories", "/motions.json", "/app/"):
            for method in ("GET", "HEAD"):
                code, _, body = _raw(port, method, path, host=f"evil.example:{port}")
                assert code == 403, (method, path, code)
                if method == "GET":
                    assert json.loads(body) == {"error": "forbidden host"}
        assert _raw(port, "GET", "/motions.json", host="evil.example")[0] == 403
        assert _raw(port, "GET", "/motions.json", host="[::1")[0] == 403, "a Host that does not parse is not local"
        for host in (f"127.0.0.1:{port}", f"localhost:{port}", "localhost", f"[::1]:{port}"):
            code, _, body = _raw(port, "GET", "/motions.json", host=host)
            assert code == 200 and json.loads(body) == {"_doc": "x"}, host
        assert _raw(port, "HEAD", "/motions.json")[0] == 200
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=5)


def test_the_built_app_is_served_at_app_with_the_lessons_on_disk(tmp_path: Path, monkeypatch) -> None:
    """/app/: web/dist with stories/ and shared/ from the lessons folder (a clip made a minute ago plays without a
    rebuild) — the lesson tab's preview needs no `npm run dev`; `app` in /api/status says whether there is a build"""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>app</title>", encoding="utf-8")
    (dist / "assets" / "index-abc.js").write_text("console.log(1)", encoding="utf-8")
    (dist / "stories").mkdir()
    (dist / "stories" / "index.json").write_text('{"stories": ["built"]}', encoding="utf-8")
    (dist / "stories" / "only-built.json").write_text('{"from": "dist"}', encoding="utf-8")
    stories = tmp_path / "public" / "stories"
    (stories / "demo" / "audio").mkdir(parents=True)
    (stories / "index.json").write_text('{"stories": ["on disk"]}', encoding="utf-8")
    (stories / "demo" / "audio" / "l01-abc.mp3").write_bytes(b"ID3fake")
    (tmp_path / "public" / "shared").mkdir()
    (tmp_path / "public" / "shared" / "bgm.json").write_text('{"shared": 1}', encoding="utf-8")
    (tmp_path / "secret.txt").write_text("secret", encoding="utf-8")
    monkeypatch.setattr(studio_server, "WEB_DIST", dist)
    monkeypatch.setattr(studio_server, "STORIES_DIR", stories)

    class TmpHandler(studio_server.Handler):
        root = tmp_path / "studio"

    (tmp_path / "studio").mkdir()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    port = srv.server_port
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        assert _http_json(f"http://127.0.0.1:{port}/api/status")[1]["app"] == "app/"
        code, headers, _ = _raw(port, "GET", "/app")
        assert (code, headers["location"]) == (301, "/app/")
        code, headers, body = _raw(port, "GET", "/app/?story=demo&scene=1&preview=studio")
        assert code == 200 and headers["content-type"].startswith("text/html") and b"<title>app</title>" in body
        code, headers, body = _raw(port, "GET", "/app/assets/index-abc.js")
        assert code == 200 and "javascript" in headers["content-type"] and body == b"console.log(1)"
        assert json.loads(_raw(port, "GET", "/app/stories/index.json")[2]) == {"stories": ["on disk"]}, "the lessons as they are now"
        assert json.loads(_raw(port, "GET", "/app/stories/only-built.json")[2]) == {"from": "dist"}
        assert _raw(port, "GET", "/app/stories/demo/audio/l01-abc.mp3")[2] == b"ID3fake"
        assert json.loads(_raw(port, "GET", "/app/shared/bgm.json")[2]) == {"shared": 1}
        code, headers, body = _raw(port, "HEAD", "/app/assets/index-abc.js")
        assert code == 200 and headers["content-length"] == "14" and body == b""
        real_motions = (Path(studio_server.HERE) / "motions.json").read_bytes()
        assert _raw(port, "GET", "/app/labs/mascot-motion/motions.json")[2] == real_motions, "the Studio's own motions"
        for bad in ("/app/..%2fsecret.txt", "/app/stories/..%2f..%2fsecret.txt", "/app/%2e%2e/%2e%2e/secret.txt"):
            assert _raw(port, "GET", bad)[0] == 404, bad
        assert _raw(port, "GET", "/app/nothing-here.js")[0] == 404
        (dist / "index.html").unlink()  # no build: no app, and the Studio says how to make one
        assert _http_json(f"http://127.0.0.1:{port}/api/status")[1]["app"] is None
        code, _, body = _raw(port, "GET", "/app/")
        assert code == 404 and "npm run build" in json.loads(body)["error"]
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=5)


def test_a_save_waits_for_another_process_holding_the_lesson(tmp_path: Path, monkeypatch) -> None:
    """save_lesson's version check and write are one step across processes: the MCP server's lesson_edit holds the
    same lock (safe_write), so a Studio save between its read and its write is refused as stale, never lost"""
    import subprocess
    import sys
    import textwrap

    stories = tmp_path / "stories"
    (stories / "demo").mkdir(parents=True)
    path = stories / "demo" / "story.json"
    path.write_text('{"id": "demo"}\n', encoding="utf-8")
    monkeypatch.setattr(studio_server, "STORIES_DIR", stories)
    monkeypatch.setattr(studio_server, "validate_lesson", lambda sid, story: {"issues": [], "warnings": []}, raising=False)
    held = tmp_path / "held"
    mcp_dir = Path(__file__).resolve().parents[1]
    child = subprocess.Popen([sys.executable, "-c", textwrap.dedent(f"""
        import sys, time
        sys.path.insert(0, {str(mcp_dir)!r})
        import safe_write
        with safe_write.locked({str(path)!r}):
            open({str(held)!r}, "w").close()
            time.sleep(0.6)
            safe_write.atomic_write_text({str(path)!r}, '{{"id": "demo", "by": "other"}}\\n')
    """)])
    try:
        for _ in range(400):
            if held.exists() or child.poll() is not None:
                break
            threading.Event().wait(0.025)
        assert held.exists()
        base = studio_server.file_version('{"id": "demo"}\n')
        res = studio_server.save_lesson("demo", {"id": "demo", "by": "studio"}, base_version=base)
    finally:
        assert child.wait(timeout=30) == 0
    assert res.get("saved") is not True and res.get("conflict"), res
    assert json.loads(path.read_text(encoding="utf-8")) == {"id": "demo", "by": "other"}, "the other process's save stays"


def test_scenes_json_keeps_its_one_line_actors(tmp_path: Path) -> None:
    # a scene added in the Studio rewrote scenes.json at indent 1 (every actor over 7 lines): it is written as it is
    # kept, a scene's params and each actor on one line, so the diff is the new scene
    real = Path(__file__).resolve().parents[2] / "labs" / "mascot-motion" / "scenes.json"
    text = real.read_text(encoding="utf-8")
    assert studio_server.leaf_compact_json(json.loads(text)) + "\n" == text
    data = json.loads(text)
    data["scenes"]["new_one"] = {"set": "plain", "params": {}, "actors": [{"who": "tanu", "action": "idle", "x": 1, "y": 2, "s": 1.4, "facing": 1}]}
    studio_server.write_json(tmp_path / "scenes.json", data)
    out = (tmp_path / "scenes.json").read_text(encoding="utf-8")
    assert '    {"who": "tanu", "action": "idle", "x": 1, "y": 2, "s": 1.4, "facing": 1}\n' in out and json.loads(out) == data
    studio_server.write_json(tmp_path / "motions.json", {"a": {"keys": [{"t": 0}]}})  # other files: indent 1 as before
    assert (tmp_path / "motions.json").read_text(encoding="utf-8") == '{\n "a": {\n  "keys": [\n   {\n    "t": 0\n   }\n  ]\n }\n}\n'
