"""The long documentation is not in every tool's description: each description is short and names its guide, and the
guides, the lessons and the schemas are MCP resources (jp://...), the workflows MCP prompts. JP_STUDIO_TOOLSETS
registers only some of the tools."""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

import guides
import server

HERE = Path(__file__).resolve().parent.parent
DESCRIPTION_MAX = 400


def _run(coro):
    return asyncio.run(coro)


def test_every_tool_description_is_short_and_its_guide_exists() -> None:
    tools = _run(server.mcp.list_tools())
    long = {t.name: len(t.description or "") for t in tools if len(t.description or "") > DESCRIPTION_MAX}
    assert long == {}, f"descriptions over {DESCRIPTION_MAX} characters (move the rest to mcp-server/guides/): {long}"
    for t in tools:
        assert t.description, t.name
        for topic in re.findall(r"jp://guide/([a-z-]+)", t.description):
            assert topic in guides.TOPICS, f"{t.name} names jp://guide/{topic}, which does not exist"
        for name in re.findall(r"\bprompt (\w+)", t.description):
            assert name in {p.name for p in _run(server.mcp.list_prompts())}, f"{t.name} names prompt {name}"


def test_a_description_is_the_same_text_on_every_python(monkeypatch: pytest.MonkeyPatch) -> None:
    """Python 3.11 / 3.12 keep a docstring's indentation, 3.13 strips it: the text a client reads (and the length the
    test above measures) must not depend on the Python that runs the server — CI on 3.11 found three tools over 400."""
    probe = server.FastMCP("probe")
    monkeypatch.setattr(server, "mcp", probe)

    def lesson_list() -> str:
        return "{}"

    lesson_list.__doc__ = "First line of the tool.\n    The next line, indented as Python 3.11 keeps it.\n    The last."
    server.tool(server.READS)(lesson_list)
    (t,) = _run(probe.list_tools())
    assert t.description == "First line of the tool.\nThe next line, indented as Python 3.11 keeps it.\nThe last."


def test_every_guide_reads_and_the_guides_name_only_tools_that_exist() -> None:
    names = {t.name for t in _run(server.mcp.list_tools())} | set(_tool_names("paid")[0])  # the paid ones too
    for topic in guides.TOPICS:
        text = guides.topic_text(topic)
        assert len(text) > 300, topic
    # the lesson / song / pixel guides document real tools: a renamed tool leaves no stale guide behind
    for topic in ("lessons", "songs", "pixel"):
        text = (HERE / "guides" / f"{'lessons' if topic == 'lessons' else topic}.md").read_text(encoding="utf-8")
        for m in re.findall(r"^#+ `?((?:lesson|song|character|pixellab|mascot|audio|direction)_\w+)", text, flags=re.M):
            assert m in names, f"guides/{topic}.md documents {m}, which is not a tool"
    with pytest.raises(KeyError, match="no guide"):
        guides.topic_text("nope")


def test_jp_guide_lists_and_reads_the_guides() -> None:
    from mcp.server.mcpserver.exceptions import ToolError

    index = _run(server.mcp.call_tool("jp_guide", {}))
    assert "jp://guide/lessons" in str(index)
    lessons = _run(server.mcp.call_tool("jp_guide", {"topic": "lessons"}))
    assert "base_version" in str(lessons)
    with pytest.raises(ToolError, match="the guides"):
        _run(server.mcp.call_tool("jp_guide", {"topic": "nope"}))


def test_resources_read_the_guides_lessons_direction_and_schemas() -> None:
    uris = {str(r.uri) for r in _run(server.mcp.list_resources())}
    assert {"jp://guides", "jp://direction", "jp://lessons", "jp://schema/mascot", "jp://schema/story"} <= uris
    assert {f"jp://guide/{t}" for t in guides.TOPICS} <= uris
    assert [t.uri_template for t in _run(server.mcp.list_resource_templates())] == ["jp://lesson/{lesson_id}"]

    def read(uri: str) -> str:
        return _run(server.mcp.read_resource(uri))[0].content

    assert "## " in read("jp://guide/songs")  # the skill's "## Songs" section is part of it
    assert set(json.loads(read("jp://direction"))["presets"]) >= {"storybook", "documentary"}
    stories = json.loads(read("jp://lessons"))["stories"]
    cinema = next(s["id"] for s in stories if (server.lesson_tools.stories_dir() / s["id"] / "story.json").is_file())
    story = json.loads(read(f"jp://lesson/{cinema}"))
    assert story.get("scenes") or story.get("id")
    assert "actions" in json.loads(read("jp://schema/mascot"))
    schema = json.loads(read("jp://schema/story"))
    assert schema["$ref"] == "#/definitions/StoryData" and "DialogueLine" in schema["definitions"]
    with pytest.raises(Exception):
        read("jp://lesson/no-such-lesson")


def test_prompts_carry_the_workflow_and_the_rules() -> None:
    prompts = {p.name: p for p in _run(server.mcp.list_prompts())}
    assert set(prompts) == {"make_lesson", "add_song", "review_lesson"}
    assert [a.name for a in prompts["make_lesson"].arguments if a.required] == ["topic"]
    made = _run(server.mcp.get_prompt("make_lesson", {"topic": "あいさつ", "lesson_id": "aisatsu-2"}))
    text = made.messages[0].content.text
    for must in ("lesson_create", "lesson_edit", "base_version", "lesson_voice", "lesson_preview", "lesson_export_mp4",
                 "{漢字|かんじ}", "18 px", "0.9 s", "aisatsu-2"):
        assert must in text, must
    song = _run(server.mcp.get_prompt("add_song", {"lesson_id": "x", "scene": "talk"}))
    assert [m.content.type for m in song.messages] == ["text", "resource"]
    assert str(song.messages[1].content.resource.uri) == "jp://guide/songs"
    review = _run(server.mcp.get_prompt("review_lesson", {"lesson_id": "x"}))
    assert "lesson_check" in review.messages[0].content.text


def _tool_names(env_value: str | None) -> tuple[list[str], str]:
    env = {k: v for k, v in os.environ.items() if k not in ("JP_STUDIO_TOOLSETS", "PIXELLAB_SECRET")}
    if env_value is not None:
        env["JP_STUDIO_TOOLSETS"] = env_value
    code = "import asyncio, json, server; print(json.dumps(sorted(t.name for t in asyncio.run(server.mcp.list_tools()))))"
    res = subprocess.run([sys.executable, "-c", code], cwd=HERE, env=env, capture_output=True, text=True, timeout=120)
    assert res.returncode == 0, res.stderr
    return json.loads(res.stdout.strip().splitlines()[-1]), res.stderr


def test_toolsets_register_only_the_tools_asked_for() -> None:
    every = {t.name for t in _run(server.mcp.list_tools())}
    assert all(server.toolset_of(n) or n in server.ALWAYS_ON for n in every)
    studio, _ = _tool_names("studio")
    assert "lesson_edit" in studio and "song_check" in studio and "jp_guide" in studio
    assert not any(n.startswith(("pixellab_", "voicevox_", "mascot_")) for n in studio)
    both, _ = _tool_names("studio, voice")
    assert set(both) == set(studio) | {n for n in every if n.startswith(("voicevox_", "audio_"))}
    assert set(_tool_names("all")[0]) == every
    only_guide, warned = _tool_names("pixels")
    assert only_guide == ["jp_guide"] and "no toolset ['pixels']" in warned
    # PixelLab's paid API: not in an agent's context without its key (it could only answer "no key"); named, it is
    default, _ = _tool_names(None)
    assert not any(n.startswith("pixellab_api_") for n in default) and "pixellab_clean_sprite" in default
    assert _tool_names("paid")[0] == ["jp_guide", "pixellab_api_animate", "pixellab_api_generate"]
    assert set(_tool_names("all,paid")[0]) == set(default) | {"pixellab_api_animate", "pixellab_api_generate"}
