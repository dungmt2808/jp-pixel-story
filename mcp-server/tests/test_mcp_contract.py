"""The contract every MCP tool keeps (server.py `tool`): where its paths point and where it may write
(paths.py), a failure as an MCP error result with its reason, the frames of a preview as an image. Driven through the
SDK's own call_tool, as a client's tools/call is."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import os
from pathlib import Path

import pytest
from mcp.server.mcpserver.exceptions import ToolError, UnexpectedToolError
from mcp.types import CallToolResult, TextContent
from PIL import Image

import lesson_tools
import paths
import server


def _call(name: str, args: dict):
    """tools/call as the server answers it (MCPServer._handle_call_tool): a ToolError becomes an isError result with
    its text; an UnexpectedToolError (a crash: "Error executing tool X", no reason) must not happen"""
    try:
        return asyncio.run(server.mcp.call_tool(name, args))
    except ToolError as exc:
        assert not isinstance(exc, UnexpectedToolError), f"{name}: a crash without its reason ({exc.__cause__!r})"
        return CallToolResult(content=[TextContent(type="text", text=str(exc))], is_error=True)


def _text(res) -> str:
    return "".join(c.text for c in res.content if c.type == "text")


def test_a_relative_path_is_anchored_at_the_repo_root(monkeypatch: pytest.MonkeyPatch) -> None:
    """the server runs in mcp-server/ (.mcp.json): `web/public/...` from the repo root used to point into mcp-server/"""
    monkeypatch.chdir(paths.REPO_ROOT / "mcp-server")
    assert paths.resolve_in_repo("web/public/stories/index.json") == paths.REPO_ROOT / "web" / "public" / "stories" / "index.json"
    assert paths.resolve_in_repo("exporter/out/x.png", write=True) == paths.REPO_ROOT / "exporter" / "out" / "x.png"
    # a path that exists only from the working folder still works there (tests/ is mcp-server/tests)
    assert paths.resolve_in_repo("tests/test_mcp_contract.py") == Path(__file__).resolve()


def test_writes_stay_inside_the_repo_temp_and_the_allowed_roots(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("JP_STUDIO_ALLOWED_ROOTS", raising=False)
    home_file = Path.home() / ".jp-pixel-story-mcp-test.png"
    for bad in ("/etc/jp-pixel-story.png", str(home_file), "../../outside.png", "exporter/../../outside.png"):
        if Path(bad).is_absolute() and Path(bad).resolve().is_relative_to(Path(os.path.realpath("/tmp"))):
            continue
        with pytest.raises(paths.PathRefused, match="outside the folders"):
            paths.resolve_in_repo(bad, write=True, what="output_path")
        paths.resolve_in_repo(bad)  # reading is not limited
    assert paths.resolve_in_repo(tmp_path / "a.png", write=True) == (tmp_path / "a.png").resolve()  # the temp folder
    other = Path("/opt/jp-pixel-story-allowed")
    monkeypatch.setenv("JP_STUDIO_ALLOWED_ROOTS", str(other))
    assert paths.resolve_in_repo(other / "x.png", write=True) == other / "x.png"


def test_a_tool_refuses_to_write_outside_and_says_why() -> None:
    """an output_path outside the repo is an error result naming the parameter — nothing written"""
    src = paths.REPO_ROOT / "labs" / "mascot-motion" / "assets" / "screenshot.png"
    src = src if src.is_file() else next((paths.REPO_ROOT / "web" / "public").rglob("*.png"))
    target = Path.home() / ".jp-pixel-story-mcp-test.png"
    res = _call("pixellab_clean_background", {"input_path": str(src), "output_path": str(target)})
    assert res.is_error and "output_path" in _text(res) and "outside the folders" in _text(res)
    assert not target.exists()
    # relock without output_path overwrites its input: an input outside is refused too
    res = _call("pixellab_relock_palette", {"input_path": "/etc/hosts", "palette_name": "pico-8"})
    assert res.is_error and "input_path" in _text(res)


def test_an_exception_comes_back_with_its_reason_and_an_error_answer_is_is_error() -> None:
    """the SDK answers a crash with only "Error executing tool X": the agent never learnt the file was missing"""
    res = _call("pixellab_detect_grid", {"input_path": "no/such/picture.png"})
    assert res.is_error and ("No such file" in _text(res) or "FileNotFoundError" in _text(res)), _text(res)
    res = _call("direction_list", {"preset": "film_noir"})
    assert res.is_error and "film_noir" in json.loads(_text(res))["error"]
    res = _call("lesson_get", {"lesson_id": "no-such-lesson-here"})
    assert res.is_error and json.loads(_text(res))["error"]
    ok = _call("direction_list", {})
    assert not ok.is_error and json.loads(_text(ok))["presets"]


def test_the_health_check_reports_an_engine_down_as_its_answer() -> None:
    res = _call("voicevox_health", {"base_url": "http://127.0.0.1:9"})
    assert not res.is_error, "VOICEVOX not running is what the check found, not a failed call"


def test_no_tool_publishes_an_empty_output_schema() -> None:
    tools = asyncio.run(server.mcp.list_tools())
    assert [t.name for t in tools if t.output_schema] == []
    size = sum(len(t.model_dump_json(by_alias=True, exclude_none=True)) for t in tools)
    assert size < 56_000, f"tools/list is {size} characters: every tool's description is in each agent's context"


def test_a_preview_answers_with_its_frames_as_one_picture(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    frames = []
    for i, colour in enumerate([(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0), (0, 255, 255), (255, 0, 255), (9, 9, 9)]):
        f = tmp_path / f"f{i}.png"
        Image.new("RGB", (960, 600), colour).save(f)
        frames.append({"at": i, "file": str(f)})
    monkeypatch.setattr(lesson_tools, "lesson_preview", lambda *a, **kw: {"done": True, "frames": frames, "out_dir": kw.get("out_dir")})
    res = _call("lesson_preview", {"lesson_id": "x", "out_dir": str(tmp_path / "frames")})
    assert not res.is_error
    assert json.loads(_text(res))["out_dir"] == str((tmp_path / "frames").resolve())
    images = [c for c in res.content if c.type == "image"]
    assert len(images) == 1 and images[0].mime_type == "image/png"
    sheet = Image.open(io.BytesIO(base64.b64decode(images[0].data))).convert("RGB")
    assert sheet.size == (3 * 320 + 2 * 4, 2 * 200 + 4), "6 of the 7 frames, 320 px wide, 3 a row"
    assert sheet.getpixel((10, 10)) == (255, 0, 0) and sheet.getpixel((2 * 324 + 10, 204 + 10)) == (9, 9, 9), "first and last"
    plain = _call("lesson_preview", {"lesson_id": "x", "pictures": False})
    assert [c.type for c in plain.content] == ["text"]


def test_a_save_without_base_version_is_flagged(monkeypatch: pytest.MonkeyPatch) -> None:
    out = lesson_tools._unbased({"saved": True, "version": "b"}, "", "a")
    assert "without base_version" in out["warning"] and "version a" in out["warning"]
    assert "warning" not in lesson_tools._unbased({"saved": True, "version": "b"}, "a", "a")
    assert "warning" not in lesson_tools._unbased({"saved": False, "version": "a"}, "", "a")
