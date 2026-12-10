"""Every MCP tool says what it does to the files (MCP ToolAnnotations): a client may run the checks without asking and
asks before a tool that can overwrite or remove what is there."""

from __future__ import annotations

import asyncio

import server


def _tools() -> dict:
    return {t.name: t for t in asyncio.run(server.mcp.list_tools())}


def test_every_tool_is_annotated_and_none_reaches_the_open_world() -> None:
    tools = _tools()
    assert len(tools) == 54
    for name, t in tools.items():
        a = t.annotations
        assert a is not None, f"{name}: no annotations"
        assert a.read_only_hint is not None and a.open_world_hint is False, name
        if not a.read_only_hint:
            assert a.destructive_hint is not None and a.idempotent_hint is not None, name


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
