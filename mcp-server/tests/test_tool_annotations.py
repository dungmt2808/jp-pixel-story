"""Every MCP tool says what it does to the files (MCP ToolAnnotations): a client may run the checks without asking and
asks before a tool that can overwrite or remove what is there."""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path

import server


def _tools() -> dict:
    return {t.name: t for t in asyncio.run(server.mcp.list_tools())}


PAID_TOOLS = {"pixellab_api_generate", "pixellab_api_animate"}  # PixelLab's API: an outside service, billed per call


def _paid_annotations() -> dict[str, dict]:
    """the paid toolset's tools, registered in a server of their own (JP_STUDIO_TOOLSETS=paid)"""
    code = ("import asyncio, json, server; print(json.dumps({t.name: t.annotations.model_dump(by_alias=True) "
            "for t in asyncio.run(server.mcp.list_tools())}))")
    env = {**{k: v for k, v in os.environ.items() if k != "PIXELLAB_SECRET"}, "JP_STUDIO_TOOLSETS": "paid"}
    res = subprocess.run([sys.executable, "-c", code], cwd=Path(server.__file__).parent, env=env, capture_output=True,
                         text=True, timeout=120)
    assert res.returncode == 0, res.stderr
    return json.loads(res.stdout.strip().splitlines()[-1])


def test_every_tool_is_annotated_and_only_the_paid_api_reaches_the_open_world() -> None:
    tools = _tools()
    assert len(tools) == 56 + (len(PAID_TOOLS) if "paid" in server.ENABLED_TOOLSETS else 0)
    for name, t in tools.items():
        a = t.annotations
        assert a is not None, f"{name}: no annotations"
        assert a.read_only_hint is not None and a.open_world_hint is (name in PAID_TOOLS), name
        if not a.read_only_hint:
            assert a.destructive_hint is not None and a.idempotent_hint is not None, name
    paid = _paid_annotations()
    assert set(paid) == PAID_TOOLS | {"jp_guide"}
    for name in PAID_TOOLS:  # an outside service; each call makes (and bills) a new image and edits the story
        a = paid[name]
        assert a["openWorldHint"] is True and a["readOnlyHint"] is False, name
        assert a["destructiveHint"] is True and a["idempotentHint"] is False, name


def test_checks_are_read_only_and_in_place_edits_are_destructive() -> None:
    tools = _tools()
    read_only = {n for n, t in tools.items() if t.annotations.read_only_hint}
    destructive = {n for n, t in tools.items() if not t.annotations.read_only_hint and t.annotations.destructive_hint}
    assert {
        "voicevox_health", "voicevox_list_speakers", "story_validate_content", "story_validate_catalog",
        "pixellab_list_palettes", "pixellab_sprite_quality", "mascot_validate_data", "lesson_list", "lesson_get",
        "lesson_check", "lesson_export_status", "song_check", "direction_list", "jp_guide",
    } <= read_only
    # what edits a lesson, the Studio's data or an asset in place
    assert {
        "lesson_edit", "lesson_song", "mascot_upsert_motion", "mascot_register_guest", "mascot_import_motion",
        "character_import_card", "pixellab_relock_palette", "pixellab_repalette_story", "pixellab_apply_art_manifest",
        "mascot_export_to_story",
    } <= destructive
    # nothing that writes is called read-only
    assert not read_only & {"voicevox_synthesize_line", "voicevox_generate_story_audio", "lesson_create", "lesson_voice",
                            "lesson_package", "lesson_export_mp4", "audio_mouth_timeline"}
