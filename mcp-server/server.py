"""jp-pixel-studio Local MCP Server.

Exposes two local toolkits to AI Coding Agents (Antigravity & Claude Code):
1. VOICEVOX Japanese TTS tools (powered by your local VOICEVOX engine on port 50021).
2. Mini-PixelLab tools (background removal, pixel-grid snapping, Lospec palette lock, spritesheet slicing,
   key poses from image-to-video clips and pose-size measuring).
3. タヌ Studio tools (lesson_* / character_*): make, edit, check, voice, preview, package and film a lesson with the
   Studio's own code (lesson_tools.py), and hand a guest character to another AI as a card.
"""

from __future__ import annotations

import asyncio
import base64
import functools
import inspect
import io
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Callable

from mcp.server.apps import Apps, ResourceCsp, client_supports_apps
from mcp.server.mcpserver import Context, MCPServer as FastMCP
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.mcpserver.prompts.base import UserMessage
from pydantic import BaseModel, Field, create_model
from mcp.types import CallToolResult, EmbeddedResource, ImageContent, TextContent, TextResourceContents, ToolAnnotations

try:
    from mcp.shared.exceptions import MCPError
except ImportError:  # pragma: no cover - a 2.x that moved it
    MCPError = ()  # type: ignore[assignment,misc]

import direction
import guides
import provenance
from paths import resolve_in_repo
from art_manifest import apply_art_manifest
from pixel_extract import extract_object
from content_validator import validate_catalog, validate_story_folder
from lipsync import fill_story_mouths, mouth_from_audio
import lesson_app
import lesson_tools
from mascot_tools import (
    export_motion_card,
    import_motion_card,
    export_mascot_to_story,
    register_mascot_guest,
    upsert_mascot_motion,
    validate_mascot_data,
)
from pixel_rig import add_expression, build_rig, lock_expressions
from pixel_video_poses import contact_sheet, from_beside, from_clip, prescale_for, stage
from pixel_tools import cleanup_sprite, depixelize, detect_grid, extract_palette_tool, sprite_quality
from pixel_processor import (
    clean_exam_image,
    list_palettes_info,
    process_pixel_background,
    relock_palette,
    process_pixel_sprite,
    process_sprite_sheet,
)
from voicevox_client import (
    DEFAULT_VOICEVOX_URL,
    check_voicevox_health,
    generate_dokkai_audio,
    generate_standalone_pack,
    generate_story_audio,
    list_speakers,
    synthesize_line,
)

INSTRUCTIONS = """Local tools for jp-pixel-story: Japanese lessons played on a 320×200 pixel stage (タヌ Studio), \
VOICEVOX voices, pixel art, JLPT packs, MP4 videos. Paths are relative to the repo root. Japanese text is written \
with furigana {漢字|かんじ}. The long documentation is in resources jp://guide/<topic> (index: jp://guides) or \
jp_guide("<topic>"); the workflows are prompts make_lesson, add_song and review_lesson. Look at the pictures \
lesson_preview answers with before calling a lesson done."""

# toolsets: JP_STUDIO_TOOLSETS="studio,voice" registers only those tools (an agent that makes lessons does not need 25
# pixel art tools in its context); unset, "" or "all" registers every tool — `paid` only when its key is set. A tool is
# in the set of its name's prefix (the first that matches: `paid` before `pixel`).
TOOLSETS: dict[str, tuple[str, tuple[str, ...]]] = {
    "studio": ("lessons in タヌ Studio: lesson_*, character_*, song_*, direction_*",
               ("lesson_", "character_", "song_", "direction_")),
    "voice": ("VOICEVOX voices and lip sync: voicevox_*, audio_*", ("voicevox_", "audio_")),
    "paid": ("PixelLab's paid API, images into art.json: pixellab_api_* (on with PIXELLAB_SECRET)", ("pixellab_api_",)),
    "pixel": ("pixel art, sprites, poses, palettes: pixellab_* (local, free)", ("pixellab_",)),
    "mascot": ("the mascot lab's motions and guests: mascot_*", ("mascot_",)),
    "qa": ("the content validator: story_validate_*", ("story_validate_",)),
    "jlpt": ("JLPT exam packs: jlpt_*", ("jlpt_",)),
}
ALWAYS_ON = {"jp_guide"}


def _enabled_toolsets(value: str | None) -> set[str]:
    names = {n.strip().lower() for n in (value or "").split(",") if n.strip()}
    if not names or "all" in names:
        # the paid API's tools only answer "no key" without one: not in every agent's context for nothing
        return set(TOOLSETS) - (set() if os.environ.get("PIXELLAB_SECRET", "").strip() or "paid" in names else {"paid"})
    unknown = names - set(TOOLSETS)
    if unknown:
        print(f"jp-pixel-studio: JP_STUDIO_TOOLSETS: no toolset {sorted(unknown)} — the toolsets: {', '.join(TOOLSETS)}",
              file=sys.stderr)
    return names & set(TOOLSETS)


ENABLED_TOOLSETS = _enabled_toolsets(os.environ.get("JP_STUDIO_TOOLSETS"))


def toolset_of(name: str) -> str | None:
    for ts, (_, prefixes) in TOOLSETS.items():
        if name.startswith(prefixes):
            return ts
    return None


def _toolsets_guide() -> str:
    rows = "\n".join(f"- `{n}`{' (on)' if n in ENABLED_TOOLSETS else ''}: {what}" for n, (what, _) in TOOLSETS.items())
    return ("# Toolsets\n\nSet `JP_STUDIO_TOOLSETS` in the server's environment to a comma list (e.g. `studio,voice`) "
            "to register only those tools; unset or `all` registers every tool (`paid` only when PIXELLAB_SECRET is "
            "set, or named: `all,paid`). `jp_guide` is always on.\n\n"
            f"{rows}\n\nAn agent that only makes lessons needs `studio` (+ `voice` to voice lines outside a lesson).\n")


guides.TOPICS["toolsets"] = ("the groups of tools and JP_STUDIO_TOOLSETS, which registers only some", _toolsets_guide)

def _hints(read_only: bool = False, destructive: bool = False, idempotent: bool = False, open_world: bool = False) -> Any:
    """MCP tool annotations: a client may run a read-only tool without asking and asks before one that can overwrite
    or remove what is there. The tools work on local files and the local VOICEVOX engine (no open world), except
    pixellab_api_*, which call PixelLab's paid API."""
    h: dict[str, Any] = {"readOnlyHint": read_only, "openWorldHint": open_world}
    if not read_only:
        h.update(destructiveHint=destructive, idempotentHint=idempotent)
    return ToolAnnotations.model_validate(h)


READS = _hints(read_only=True)  # looks and reports; writes nothing
MAKES = _hints(idempotent=True)  # new files, or fills in what is missing: the same call again changes nothing more
ADDS = _hints()  # adds something (a frame, a lesson, a job): the same call again adds again
OVERWRITES = _hints(destructive=True, idempotent=True)  # may overwrite or remove what is there (in-place edits)
# an outside service that charges per call: every call makes (and bills) a new image, and puts it into the story
# (art.json, story.json) as pixellab_apply_art_manifest does
PAID = _hints(destructive=True, open_world=True)


# ---------------------------------------------------------------- MCP Apps: lesson_play shows the lesson in the chat
def _supports_apps(ctx: Context | None) -> bool:
    """the client renders MCP Apps (outside a request — a direct call — it does not)"""
    try:
        return ctx is not None and client_supports_apps(ctx)
    except (LookupError, ValueError, AttributeError, RuntimeError):
        return False


def _lesson_apps() -> list[Apps]:
    """the View ui://jp-pixel-studio/lesson-player.html and the tool bound to it (lesson_app.py), with the studio
    toolset. Its CSP lets it frame the player's site only (JP_STUDIO_PLAYER_URL, default the published site)."""
    if "studio" not in ENABLED_TOOLSETS:
        return []
    try:
        origin = lesson_app.player_origin()
    except lesson_app.LessonAppError as exc:
        print(f"jp-pixel-studio: {exc} — lesson_play uses {lesson_app.DEFAULT_PLAYER}", file=sys.stderr)
        os.environ.pop("JP_STUDIO_PLAYER_URL", None)
        origin = lesson_app.player_origin()
    apps = Apps()
    apps.add_html_resource(lesson_app.VIEW_URI, lesson_app.view_html(), name="lesson-player", title="Lesson player",
                           description="lesson_play's View: the site's player with the lesson package, and its script",
                           csp=ResourceCsp(frame_domains=[origin]))

    @apps.tool(resource_uri=lesson_app.VIEW_URI, name="lesson_play", annotations=READS, structured_output=False,
               description="Play a lesson in the chat (MCP Apps clients): the site's player with the lesson as saved "
                           "now (its package), from `scene`, autoplay or by hand, 9:16 with aspect, and its script "
                           "(furigana, Vietnamese) under it. Other clients get the script and a link that plays it as "
                           "saved: the site's page, or タヌ Studio's server here for a lesson the site lacks. Player: "
                           "JP_STUDIO_PLAYER_URL (default the site).")
    async def lesson_play(lesson_id: str, scene: int = 0, aspect: str = "16:10", autoplay: bool = False,
                          ctx: Context | None = None) -> CallToolResult:
        try:
            for_model, for_view, package = await asyncio.to_thread(lesson_app.play, lesson_id, scene=scene,
                                                                   aspect=aspect, autoplay=autoplay)
        except (lesson_tools.LessonToolError, lesson_app.LessonAppError, ValueError) as exc:
            return CallToolResult(content=[TextContent(type="text", text=json.dumps({"error": str(exc)}, ensure_ascii=False))],
                                  is_error=True)
        if _supports_apps(ctx):  # the View shows the script (a 2026-07-28 client that said so)
            for_model["shown"] = "in the chat's lesson player"
        # the package in _meta: the View reads it, no client shows it to the model
        return CallToolResult(content=[TextContent(type="text", text=json.dumps(for_model, ensure_ascii=False, indent=2))],
                              structured_content=for_view, meta={lesson_app.PACKAGE_META: package} if package else None)

    return [apps]


mcp = FastMCP("jp-pixel-studio", instructions=INSTRUCTIONS, extensions=_lesson_apps())


R, W = "r", "w"  # a path parameter the tool reads / writes (paths.resolve_in_repo)
# a tool whose {"error"} is what it found, not a failed call: VOICEVOX not running is the health check's answer
ERROR_IS_THE_ANSWER = {"voicevox_health"}
PICTURES_MAX = 6  # frames on the contact sheet a preview / an export answers with
# pixellab_relock_palette / pixellab_cleanup_sprite: the input is overwritten when output_path is empty
_OVERWRITES_INPUT: Callable[[dict[str, Any]], bool] = lambda a: not a.get("output_path")  # noqa: E731
PICTURE_WIDTH = 320  # each, nearest-neighbour: a 960-wide frame of the 320×200 stage is one stage pixel per pixel


def tool(hints: Any, paths: dict[str, str | Callable[[dict[str, Any]], bool]] | None = None, *, pictures: bool = False):
    """@mcp.tool() with its annotations, and the same contract for every tool:

    - `paths`: {parameter: R | W | f(arguments) -> writes?}. A relative path is anchored at the repo root, and a tool
      never writes outside the repo, the system temp folder and the lessons folder (paths.py) — a list of paths is
      checked item by item;
    - a failure comes back as an MCP error result (isError) with its reason: an exception (the SDK alone answers a
      crash with "Error executing tool X", no reason) and an answer {"error": ...} (the JSON stays the text);
    - `pictures`: the answer's PNG frames (`frames[].file`) also come back as one small contact sheet image, so an
      agent sees them without opening files (the tool's `pictures=False` leaves it out).

    No outputSchema: every answer is a JSON text, and {"result": string} only told a client that much."""
    paths = paths or {}

    def decorate(fn: Callable[..., Any]) -> Callable[..., Any]:
        sig = inspect.signature(fn)
        name = fn.__name__
        unknown = set(paths) - set(sig.parameters)
        assert not unknown, f"{name}: no parameter {unknown}"

        def prepare(args: tuple, kwargs: dict) -> inspect.BoundArguments:
            bound = sig.bind(*args, **kwargs)
            bound.apply_defaults()
            for pname, mode in paths.items():
                value = bound.arguments.get(pname)
                if not value:
                    continue  # "" / None: the tool's own default (exporter/out/...)
                writes = mode(bound.arguments) if callable(mode) else mode == W
                one = lambda v: str(resolve_in_repo(v, write=writes, what=pname))  # noqa: E731
                bound.arguments[pname] = [one(v) for v in value] if isinstance(value, list) else one(value)
            return bound

        def finish(res: Any, bound: inspect.BoundArguments) -> Any:
            return _answer(name, res, pictures and bool(bound.arguments.get("pictures", True)))

        def failed(exc: Exception) -> ToolError:
            return ToolError(f"{type(exc).__name__}: {exc}" if not isinstance(exc, ValueError) else str(exc))

        if inspect.iscoroutinefunction(fn):
            @functools.wraps(fn)
            async def run_async(*args: Any, **kwargs: Any) -> Any:
                try:
                    bound = prepare(args, kwargs)
                    res = await fn(*bound.args, **bound.kwargs)
                except (ToolError, MCPError):
                    raise
                except Exception as exc:  # noqa: BLE001 — the agent reads why, instead of "Error executing tool"
                    raise failed(exc) from exc
                return finish(res, bound)
            wrapped: Callable[..., Any] = run_async
        else:
            @functools.wraps(fn)
            def run_sync(*args: Any, **kwargs: Any) -> Any:
                try:
                    bound = prepare(args, kwargs)
                    res = fn(*bound.args, **bound.kwargs)
                except (ToolError, MCPError):
                    raise
                except Exception as exc:  # noqa: BLE001
                    raise failed(exc) from exc
                return finish(res, bound)
            wrapped = run_sync
        ts = toolset_of(name)
        assert ts or name in ALWAYS_ON, f"{name}: in no toolset (TOOLSETS)"
        if ts and ts not in ENABLED_TOOLSETS:
            return fn  # not registered: JP_STUDIO_TOOLSETS leaves its toolset out
        # the docstring without its indentation, as Python 3.13 compiles it: 3.11 and 3.12 keep 4 spaces on every
        # line after the first, so a client saw another text (CI: three tools over 400 characters on 3.11 only)
        return mcp.tool(annotations=hints, structured_output=False,
                        description=inspect.cleandoc(fn.__doc__ or ""))(wrapped)

    return decorate


def _answer(name: str, res: Any, want_pictures: bool) -> Any:
    """a tool's JSON text as an MCP result: isError when it is {"error": ...}; the frames' contact sheet when asked"""
    if not isinstance(res, str):
        return res
    try:
        data = json.loads(res)
    except ValueError:
        return res
    if not isinstance(data, dict):
        return res
    if data.get("error") and name not in ERROR_IS_THE_ANSWER:
        return CallToolResult(content=[TextContent(type="text", text=res)], is_error=True)
    sheet = _contact_sheet(data) if want_pictures else None
    if sheet is None:
        return res
    return CallToolResult(content=[TextContent(type="text", text=res),
                                   ImageContent(type="image", mime_type="image/png", data=sheet)])


def _contact_sheet(data: dict[str, Any]) -> str | None:
    """the answer's PNG frames (frames[].file; at most PICTURES_MAX, spread over them) side by side, each
    PICTURE_WIDTH wide (nearest-neighbour), 3 a row, in the order of `frames` — base64 PNG, or None without frames"""
    from PIL import Image

    listed = data.get("frames")
    if not isinstance(listed, list):
        return None
    files = [Path(f["file"]) for f in listed if isinstance(f, dict) and isinstance(f.get("file"), str)]
    files = [f for f in files if f.suffix.lower() == ".png" and f.is_file()]
    if not files:
        return None
    if len(files) > PICTURES_MAX:  # first, last and evenly between
        step = (len(files) - 1) / (PICTURES_MAX - 1)
        files = [files[round(i * step)] for i in range(PICTURES_MAX)]
    thumbs = []
    for f in files:
        with Image.open(f) as im:
            im = im.convert("RGB")
            scale = PICTURE_WIDTH / im.width
            thumbs.append(im.resize((PICTURE_WIDTH, max(1, round(im.height * scale))), Image.Resampling.NEAREST))
    cols, gap = min(3, len(thumbs)), 4
    rows = -(-len(thumbs) // cols)
    cell_h = max(t.height for t in thumbs)
    sheet = Image.new("RGB", (cols * PICTURE_WIDTH + (cols - 1) * gap, rows * cell_h + (rows - 1) * gap), (18, 20, 28))
    for i, t in enumerate(thumbs):
        sheet.paste(t, ((i % cols) * (PICTURE_WIDTH + gap), (i // cols) * (cell_h + gap)))
    buf = io.BytesIO()
    sheet.save(buf, format="PNG", optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


# ---------------------------------------------------------------------------
# VOICEVOX Tools
# ---------------------------------------------------------------------------


@tool(READS)
async def voicevox_health(base_url: str = DEFAULT_VOICEVOX_URL) -> str:
    """Check if the local VOICEVOX engine is running and return its version."""
    result = await check_voicevox_health(base_url=base_url)
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(READS)
async def voicevox_list_speakers(base_url: str = DEFAULT_VOICEVOX_URL) -> str:
    """List available Japanese VOICEVOX characters and their numeric speaker style IDs."""
    speakers = await list_speakers(base_url=base_url)
    return json.dumps(speakers, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"output_path": W})
async def voicevox_synthesize_line(
    text: str,
    speaker_id: int,
    output_path: str,
    speed_scale: float = 0.94,
    pitch_scale: float = 0.0,
    intonation_scale: float = 1.05,
    base_url: str = DEFAULT_VOICEVOX_URL,
) -> str:
    """Synthesize a single Japanese sentence to a WAV file using local VOICEVOX and return exact duration_sec."""
    result = await synthesize_line(
        text=text,
        speaker_id=speaker_id,
        output_path=output_path,
        speed_scale=speed_scale,
        pitch_scale=pitch_scale,
        intonation_scale=intonation_scale,
        base_url=base_url,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"story_json_path": W})
async def voicevox_generate_story_audio(
    story_json_path: str,
    force: bool = False,
    audio_format: str = "mp3",
    base_url: str = DEFAULT_VOICEVOX_URL,
) -> str:
    """Batch-generate all Japanese VOICEVOX audio files (mp3 or wav) for a story.json file and automatically write durationSec back."""
    result = await generate_story_audio(
        story_json_path=story_json_path,
        force=force,
        audio_format=audio_format,
        base_url=base_url,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"html_path": W})
async def voicevox_generate_standalone_pack(
    html_path: str,
    story_id: str,
    title_ja: str,
    title_vi: str,
    level: str = "JLPT N4",
    speaker_id: int = 13,
    speed_scale: float = 0.91,
    force: bool = False,
    rebuild_dictation: bool = False,
    base_url: str = DEFAULT_VOICEVOX_URL,
) -> str:
    """Scan a standalone interactive HTML story (like Hachiko), synthesize VOICEVOX MP3 audio + audio/manifest.json, and auto-generate dictation.json for Daily Dictation mode.

    Hash-aware (only new/edited lines are synthesized) and merge-safe (hand-made manifest entries,
    per-entry speaker overrides and an existing dictation.json are preserved unless rebuild_dictation=True)."""
    result = await generate_standalone_pack(
        html_path=html_path,
        story_id=story_id,
        title_ja=title_ja,
        title_vi=title_vi,
        level=level,
        speaker_id=speaker_id,
        speed_scale=speed_scale,
        force=force,
        rebuild_dictation=rebuild_dictation,
        base_url=base_url,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"dokkai_json_path": W})
async def voicevox_generate_dokkai_audio(
    dokkai_json_path: str,
    force: bool = False,
    audio_format: str = "mp3",
    base_url: str = DEFAULT_VOICEVOX_URL,
) -> str:
    """Batch-generate Japanese VOICEVOX MP3/WAV audio for every sentence in a JLPT dokkai.json file and write audioUrl + durationSec back."""
    result = await generate_dokkai_audio(
        dokkai_json_path=dokkai_json_path,
        force=force,
        audio_format=audio_format,
        base_url=base_url,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------
# Content QA Tool
# ---------------------------------------------------------------------------


@tool(READS, paths={"story_dir": R, "web_public_dir": R})
def story_validate_content(
    story_dir: str,
    web_public_dir: str | None = None,
) -> str:
    """Validate a story folder for 100% Furigana coverage on Kanji, existing audio files, valid quiz/gengo answers, and catalog registration in stories/index.json."""
    result = validate_story_folder(story_dir=story_dir, web_public_dir=web_public_dir)
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(READS, paths={"stories_root": R, "web_public_dir": R})
def story_validate_catalog(
    stories_root: str,
    web_public_dir: str | None = None,
) -> str:
    """Validate EVERY lesson registered in stories/index.json and report any orphan folders, missing Furigana, missing audio, or invalid quiz indices."""
    result = validate_catalog(stories_root=stories_root, web_public_dir=web_public_dir)
    return json.dumps(result, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------
# Mini-PixelLab & JLPT Image Tools
# ---------------------------------------------------------------------------


@tool(MAKES, paths={"input_path": R, "output_path": W})
def jlpt_clean_exam_image(
    input_path: str,
    output_path: str,
    saturation_threshold: int = 18,
    min_brightness: int = 145,
) -> str:
    """Strip colored watermarks (e.g., green/blue/yellow academy overlays) from black-and-white JLPT exam illustration cards while preserving crisp black line art."""
    result = clean_exam_image(
        input_path=input_path,
        output_path=output_path,
        saturation_threshold=saturation_threshold,
        min_brightness=min_brightness,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(READS)
def pixellab_list_palettes() -> str:
    """List all built-in retro Japanese pixel-art color palettes."""
    return json.dumps(list_palettes_info(), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"input_path": _OVERWRITES_INPUT, "output_path": W})
def pixellab_relock_palette(
    input_path: str,
    output_path: str = "",
    palette_name: str = "jp_story_master",
) -> str:
    """Re-lock an existing pixel-art PNG (background, portrait, item or spritesheet) to a palette without resizing.

    Use it to fix '[Off-Palette Asset]' validator issues. Overwrites the input when output_path is empty."""
    result = relock_palette(input_path, output_path or None, palette_name=palette_name)
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"input_path": R, "output_path": W})
def pixellab_clean_background(
    input_path: str,
    output_path: str,
    target_width: int = 320,
    target_height: int = 200,
    palette_name: str = "jp_story_master",
    dither_strength: float = 18.0,
    grid: str = "auto",
    source: dict[str, Any] | None = None,
) -> str:
    """Convert an AI-generated scene illustration into a crisp 320x200 pixel-art background locked to a Master Palette with subtle retro Bayer ordered dithering."""
    result: dict[str, Any] = process_pixel_background(
        input_path=input_path,
        output_path=output_path,
        target_width=target_width,
        target_height=target_height,
        palette_name=palette_name,
        dither_strength=dither_strength,
        grid=grid,
        source=source,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"input_path": R, "output_path": W})
def pixellab_clean_sprite(
    input_path: str,
    output_path: str,
    target_width: int = 48,
    target_height: int = 64,
    palette_name: str = "jp_story_master",
    bg_mode: str = "auto",
    tolerance: int = 48,
    align_bottom: bool = True,
    fit_mode: str = "bbox",
    grid: str = "auto",
    cleanup: bool = True,
    outline_color: str = "#241712",
    source: dict[str, Any] | None = None,
) -> str:
    """AI character / prop image → a crisp, transparent, palette-locked pixel-art sprite PNG (proportions kept). fit_mode
    'bbox' fits the subject, 'frame' keeps the framing; grid='auto' rebuilds the true pixels of AI pixel art;
    cleanup=True despeckles and fixes the outline; `source` goes to provenance.json. Several poses of one character:
    pixellab_slice_spritesheet. More: jp://guide/pixel"""
    result: dict[str, Any] = process_pixel_sprite(
        input_path=input_path,
        output_path=output_path,
        target_width=target_width,
        target_height=target_height,
        palette_name=palette_name,
        bg_mode=bg_mode,
        tolerance=tolerance,
        align_bottom=align_bottom,
        fit_mode=fit_mode,
        grid=grid,
        cleanup=cleanup,
        outline_color=outline_color or None,
        source=source,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"input_path": R, "output_dir": W})
def pixellab_slice_spritesheet(
    input_path: str,
    output_dir: str,
    cols: int = 4,
    rows: int = 1,
    frame_width: int = 48,
    frame_height: int = 64,
    palette_name: str = "jp_story_master",
    bg_mode: str = "auto",
    tolerance: int = 48,
    align_bottom: bool = True,
    registration: str = "cell",
    fps: float = 8.0,
    clips: dict[str, Any] | None = None,
    grid: str = "auto",
    cleanup: bool = True,
    outline_color: str = "#241712",
    lock_expressions: bool = False,
    source: dict[str, Any] | None = None,
    facing: str = "",
    split: str = "grid",
    pixel_pitch: float = 0.0,
) -> str:
    """Raw AI spritesheet grid → registered, palette-locked frames + spritesheet.png + meta.json (one scale, one anchor).
    registration 'centroid' (full body) / 'bust' (portraits); clips {"idle": [0, 2], "talk": {"frames": [0, 1], "fps":
    10}}; lock_expressions for expression sheets; walkers: a walk clip with stridePx; split='gaps', pixel_pitch. More:
    jp://guide/pixel"""
    result = process_sprite_sheet(
        input_path=input_path,
        output_dir=output_dir,
        cols=cols,
        rows=rows,
        frame_width=frame_width,
        frame_height=frame_height,
        palette_name=palette_name,
        bg_mode=bg_mode,
        tolerance=tolerance,
        align_bottom=align_bottom,
        registration=registration,
        fps=fps,
        clips=clips,
        grid=grid,
        cleanup=cleanup,
        outline_color=outline_color or None,
        lock_expressions=lock_expressions,
        source=source,
        facing=facing,
        split=split,
        pixel_pitch=pixel_pitch,
    )
    return json.dumps(result, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------------------------
# Step 1: quality tools
# ---------------------------------------------------------------------------------------------


@tool(READS, paths={"input_path": R})
def pixellab_detect_grid(input_path: str) -> str:
    """Measure the fake-pixel grid (pitch + offset) of an AI pixel-art image and say whether it is real pixel art."""
    return json.dumps(detect_grid(input_path), ensure_ascii=False, indent=2)


@tool(MAKES, paths={"input_path": R, "output_path": W})
def pixellab_depixelize(
    input_path: str, output_path: str, palette_name: str = "none", source: dict[str, Any] | None = None
) -> str:
    """Rebuild the TRUE low-res image of an AI pixel-art picture: one output pixel per fake pixel (no broken lines)."""
    return json.dumps(depixelize(input_path, output_path, palette_name=palette_name, source=source), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"input_path": _OVERWRITES_INPUT, "output_path": W})
def pixellab_cleanup_sprite(
    input_path: str,
    output_path: str = "",
    despeckle: bool = True,
    outline_color: str = "#241712",
    pixel_perfect: bool = True,
    max_colors: int = 0,
) -> str:
    """Clean an existing sprite: remove noise specks, force the Art Bible outline colour, remove double outline corners, optionally cap the colour count. Reports before/after quality."""
    res = cleanup_sprite(
        input_path, output_path or None, despeckle=despeckle, outline_color=outline_color or None,
        pixel_perfect=pixel_perfect, max_colors=max_colors,
    )
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(READS, paths={"input_path": R})
def pixellab_sprite_quality(input_path: str, outline_color: str = "#241712") -> str:
    """Report orphan-pixel ratio, outline compliance and colour count of a sprite."""
    return json.dumps(sprite_quality(input_path, outline_color), ensure_ascii=False, indent=2)


@tool(MAKES, paths={"image_paths": R})
def pixellab_extract_palette(
    image_paths: list[str], n_colors: int = 16, base_palette: str = "", save_as: str = "", description: str = ""
) -> str:
    """Pick real representative colours from images (optionally extending a base palette) and save them as a new palette."""
    res = extract_palette_tool(image_paths, n_colors, base_palette=base_palette, save_as=save_as, description=description)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"input_path": R, "output_path": W})
def pixellab_extract_object(
    input_path: str,
    output_path: str,
    rect: list[int],
    part: str = "sprite",
    polygon: list[list[float]] | None = None,
    exclude: list[list[int]] | None = None,
    tolerance: float = 10.0,
    max_gap: int = 3,
    inpaint: str = "clone",
) -> str:
    """Cut an object out of a background so it can move (route C): part='sprite' the object on transparency, part='clean'
    the background with the hole filled. A magic wand from the rect border (flat pixel art), or `polygon` + `exclude`
    on full-resolution art. Usually via art.json `objects` (pixellab_apply_art_manifest). More: jp://guide/pixel"""
    res = extract_object(input_path, output_path, rect=rect, part=part, polygon=polygon, exclude=exclude,
                         tolerance=tolerance, max_gap=max_gap, inpaint=inpaint)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"manifest_path": W})
def pixellab_apply_art_manifest(
    manifest_path: str, dry_run: bool = False, only: list[str] | None = None, rebuild_palette: bool = False,
    keys: list[str] | None = None,
) -> str:
    """Process every raw image of art-src/<story>/art.json that exists (grid, 320x200, palette lock, provenance) and
    point scenes at the new bg:<key> backgrounds; also `objects` (movers), `characters` (bust sheets + rig, walk
    cycles, poses, frames), `items`, `palette_build`. Missing raws: `waiting_for_art`; `only` runs some sections,
    `keys` some entries. More: jp://guide/pixel"""
    res = apply_art_manifest(manifest_path, dry_run=dry_run, only=only, rebuild_palette=rebuild_palette, keys=keys)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"story_dir": W})
def pixellab_repalette_story(
    story_dir: str, palette_name: str, n_colors: int = 64, dither: float = 0.0, sprite_max_colors: int = 32,
    dry_run: bool = False,
) -> str:
    """Give a story (web/public/stories/<id>) or series pack (web/public/shared/<id>) its OWN palette: assets with a raw
    source are replayed from provenance.json with only the palette changed; legacy assets stay byte-identical, their
    colours kept in it. Saves palette_name, updates story.json / pack.json and provenance. More: jp://guide/pixel"""
    from repalette import repalette_story

    res = repalette_story(story_dir, palette_name, n_colors=n_colors, dither=dither,
                          sprite_max_colors=sprite_max_colors, dry_run=dry_run)
    return json.dumps(res, ensure_ascii=False, indent=2)


def _pixellab_opts(**kw: Any) -> dict[str, Any]:
    return {k: v for k, v in kw.items() if v not in ("", None)}


@tool(PAID, paths={"style_image": R, "out_path": W})
def pixellab_api_generate(description: str, story: str = "", key: str = "", width: int = 32, height: int = 32,
                          out_path: str = "", style_image: str = "", palette: str = "", no_background: bool = True,
                          view: str = "", direction: str = "", outline: str = "", shading: str = "", detail: str = "",
                          negative: str = "", seed: int = 0, replace: bool = False) -> str:
    """OPTIONAL, paid (PIXELLAB_SECRET): an image from PixelLab's API (English prompt; style_image → bitforge), the
    story palette forced. With story+key: raw + source in art-src/<story>/pixellab/, an art.json item, palette locked,
    provenance → assets.items[key]. Else out_path. More: jp://guide/pixel"""
    import pixellab_api as pl

    try:
        opts = _pixellab_opts(style_image=style_image, view=view, direction=direction, outline=outline,
                              shading=shading, detail=detail, negative=negative)
        if story or key:
            res = pl.generate_item(story, key, description, width, height, replace=replace, palette=palette,
                                   no_background=no_background, seed=seed, **opts)
        elif out_path:
            pl.loose_path(out_path, replace)  # before the paid call
            img, record = pl.generate_image(description, width, height, palette=palette, no_background=no_background,
                                            seed=seed, **opts)
            res = pl.save_loose(out_path, [img], record, replace=replace)
        else:
            raise pl.PixelLabError("story + key (into a lesson), or out_path (a loose raw)")
    except (pl.PixelLabError, ValueError) as exc:
        return json.dumps({"error": str(exc)}, ensure_ascii=False)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(PAID, paths={"reference_image": R, "out_path": W})
def pixellab_api_animate(reference_image: str, action: str, story: str = "", key: str = "", n_frames: int = 4,
                         width: int = 64, height: int = 64, description: str = "", direction: str = "east",
                         view: str = "side", clip: str = "", fps: float = 8, out_path: str = "", palette: str = "",
                         seed: int = 0, replace: bool = False) -> str:
    """OPTIONAL, paid (PIXELLAB_SECRET): n frames of `action` for a reference character from PixelLab's API. With
    story+key: strip raw + source, an art.json `frames` character, palette locked, provenance → assets.sprites[key]
    (clip + idle). Else out_path. More: jp://guide/pixel"""
    import pixellab_api as pl

    try:
        if story or key:
            res = pl.animate_sprite(story, key, reference_image, action, n_frames=n_frames, width=width, height=height,
                                    clip=clip, fps=fps, replace=replace, palette=palette, description=description,
                                    direction=direction, view=view, seed=seed)
        elif out_path:
            pl.loose_path(out_path, replace)  # before the paid call
            frames, record = pl.animate(reference_image, action, description=description, n_frames=n_frames,
                                        width=width, height=height, view=view, direction=direction, palette=palette,
                                        seed=seed)
            res = pl.save_loose(out_path, frames, record, replace=replace)
        else:
            raise pl.PixelLabError("story + key (into a lesson), or out_path (a loose strip)")
    except (pl.PixelLabError, ValueError) as exc:
        return json.dumps({"error": str(exc)}, ensure_ascii=False)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(READS, paths={"provenance_path": R})
def pixellab_reprocess(provenance_path: str, names: list[str] | None = None) -> str:
    """Replay the recorded processing of assets (provenance.json) and check the results are byte-identical."""
    return json.dumps(provenance.reprocess(provenance_path, names), ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------------------------
# Step 2: character tools
# ---------------------------------------------------------------------------------------------


@tool(OVERWRITES, paths={"sheet_dir": W})
def pixellab_lock_expressions(sheet_dir: str, region: list[int] | None = None, base_frame: int = 0) -> str:
    """Make every frame of an expression sheet identical to the base frame outside the face region (auto-detected or [x0, y0, x1, y1]) -> no body flicker."""
    res = lock_expressions(sheet_dir, region=region or "auto", base_frame=base_frame)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(ADDS, paths={"sheet_dir": W, "patch_path": R})
def pixellab_add_expression(sheet_dir: str, patch_path: str, x: int, y: int, clip: str = "") -> str:
    """Append a new expression frame = base frame + a small patch (e.g. sad mouth) at (x, y); optionally add it to a clip."""
    return json.dumps(add_expression(sheet_dir, patch_path, x=x, y=y, clip=clip), ensure_ascii=False, indent=2)


@tool(MAKES, paths={"sheet_dir": lambda a: not a.get("out_dir"), "out_dir": W})
def pixellab_build_rig(sheet_dir: str, out_dir: str = "", neck_row: int | None = None, neck_extension: int = 3) -> str:
    """Split a bust expression sheet at the neck into head frames + body + rig.json so the engine can breathe / nod / bob the head without new art."""
    res = build_rig(sheet_dir, out_dir or None, neck_row=neck_row, neck_extension=neck_extension)
    return json.dumps(res, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------
# Key poses from video / pose size (pixel_video_poses.py, art-src/STYLE-v2.md §4-4b)
# ---------------------------------------------------------------------------


@tool(READS, paths={"raws": R, "ref_path": R})
def pixellab_measure_prescale(raws: list[str], ref_path: str, head_colour: str, ref_crop: list[int] | None = None) -> str:
    """art.json `prescale` factors for key-pose raws: the reference's head over each raw's head (face-skin
    area; `head_colour` "#rrggbb" sampled from the reference). Image models draw kneeling / crouching poses
    1.2-1.4x too big; 0.95-1.05 needs nothing. Or put `ref` + `head` + `"prescale": "auto"` in art.json."""
    return json.dumps(prescale_for(raws, ref_path, head_colour, crop=ref_crop), ensure_ascii=False, indent=2)


@tool(MAKES, paths={"out_path": W})
def pixellab_stage_clip_input(cast: list[dict[str, Any]], out_path: str, size: list[int] | None = None,
                              ground: int = 680, props: list[dict[str, Any]] | None = None) -> str:
    """First frame for an image-to-video clip (or a 'beside the master' reference): characters keyed out of
    their reference paintings and stood on ONE ground line on pure green. cast: [{"image", "height"
    (standing px in this frame), "x" (feet centre), "crop"?, "flip"?, "clear_white_below"?}]; props:
    [{"image", "height", "at": [x, y]}] pasted into a hand (a video model cannot pick up what is not there)."""
    frame, boxes = stage(cast, size=tuple(size or (1280, 720)), ground=ground, props=props)
    frame.save(out_path)
    return json.dumps({"out": out_path, "boxes": boxes}, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"clip_path": R, "out_path": W})
def pixellab_clip_sheet(clip_path: str, out_path: str, every: float = 0.5) -> str:
    """Contact sheet of a clip: one frame every `every` seconds, labelled with its time, to pick key poses from."""
    return json.dumps({"out": contact_sheet(clip_path, out_path, every=every)})


@tool(MAKES, paths={"clip_path": R, "out_dir": W, "master": R})
def pixellab_poses_from_clip(clip_path: str, out_dir: str, picks: dict[str, list[float]],
                             cast: list[dict[str, Any]] | None = None, ref_height: float | None = None,
                             master: str = "", rest_time: float = 0.0) -> str:
    """Picked frames of a locked-camera clip → raw key poses at the reference scale (art.json kind 'poses'). One
    character: ref_height + master (colour lock), picks {pose: [t_base, t_edit…]}; several: cast left to right + picks
    {"name:pose": […]}; `head` undoes a kneeling push-in. More: jp://guide/pixel"""
    res = from_clip(clip_path, out_dir, picks, cast=cast, ref_height=ref_height, master=master or None,
                    rest_time=rest_time)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"image_path": R, "out_path": W})
def pixellab_pose_beside_master(image_path: str, out_path: str, ref_height: float) -> str:
    """A pose drawn BESIDE the reproduced master in one picture (the master is the ruler, so the pose cannot
    come back too big) -> the pose alone as a raw at the reference scale (`ref_height` = standing height)."""
    return json.dumps(from_beside(image_path, out_path, ref_height=ref_height), ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------
# Procedural Mascot Studio tools (mascot_tools.py)
# ---------------------------------------------------------------------------


@tool(READS, paths={"mascot_dir": R})
def mascot_validate_data(mascot_dir: str) -> str:
    """Validate motions.json, characters.json, and scenes.json inside a mascot studio folder (including P1 curves/ranges)."""
    return json.dumps(validate_mascot_data(mascot_dir), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"characters_json_path": W})
def mascot_register_guest(key: str, spec: dict[str, Any], characters_json_path: str) -> str:
    """Validate and atomically add/update a custom biped or bird guest character in characters.json."""
    return json.dumps(register_mascot_guest(key, spec, characters_json_path), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"motions_json_path": W})
def mascot_upsert_motion(name: str, motion: dict[str, Any], motions_json_path: str) -> str:
    """Validate and atomically insert/update a solo keyframe motion or duet in motions.json."""
    return json.dumps(upsert_mascot_motion(name, motion, motions_json_path), ensure_ascii=False, indent=2)


@tool(MAKES, paths={"out_dir": W})
def mascot_export_motion(name: str, out_dir: str, request: str = "", character: str = "tanu") -> str:
    """A motion of labs/mascot-motion/motions.json as a card for another AI or a person: <name>.motion.json
    (tanu-motion/1: keys in words, every field's range, the checks), <name>.frames.png and <name>.prompt.md (`request`
    = the change to ask for). Take it back with mascot_import_motion."""
    return json.dumps(export_motion_card(name, out_dir, request=request, character=character), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"card_path": R})
def mascot_import_motion(card_path: str, as_name: str = "", write: bool = True, force: bool = False) -> str:
    """Check an edited motion card (or a bare motion JSON) and write it into labs/mascot-motion/motions.json:
    structure and ranges, a loop that does not pop, every `motion.checks` predicate verified on the drawn character
    (e.g. "handR.y > top.y" at t=0.5), and the diff with the current motion. Refused while anything fails unless
    force=True; write=False only checks."""
    return json.dumps(import_motion_card(card_path, as_name=as_name, write=write, force=force), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"audio_path": R, "story_dir": W})
def audio_mouth_timeline(audio_path: str, text: str = "", story_dir: str = "", overwrite: bool = False) -> str:
    """Lip sync for audio not from VOICEVOX: the mouth timeline ("0.00:n 0.12:a …", a line's `mouth`) from Rhubarb Lip
    Sync ($RHUBARB_BIN; `text` as hint) or the voice's loudness. story_dir instead of audio_path: fills every line of
    that story.json with audio and no `mouth` (overwrite=True redoes all)."""
    if story_dir:
        return json.dumps(fill_story_mouths(story_dir, overwrite=overwrite), ensure_ascii=False, indent=2)
    return json.dumps(mouth_from_audio(audio_path, text=text or None), ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"export_dir": R, "story_dir": W})
def mascot_export_to_story(
    export_dir: str,
    story_dir: str,
    asset_key: str,
    palette_name: str = "",
    register_as: str = "sprite",
) -> str:
    """Palette-lock exported mascot spritesheet or rig (rig.json+body.png+head.png), copy into story assets, and register in story.json.
    palette_name "" locks to the story's own palette; the result lists `merged` colour groups (e.g. blush and
    strawberry painted the same). "mascot_cast" is lossless for the procedural cast."""
    return json.dumps(
        export_mascot_to_story(
            export_dir=export_dir,
            story_dir=story_dir,
            asset_key=asset_key,
            palette_name=palette_name,
            register_as=register_as,
        ),
        ensure_ascii=False,
        indent=2,
    )


# ---------------------------------------------------------------------------
# タヌ Studio: lessons by command (lesson_tools.py → labs/mascot-motion/lesson.js + studio_server.py)
# ---------------------------------------------------------------------------


def _studio_call(fn, *args: Any, **kw: Any) -> str:
    try:
        res = fn(*args, **kw)
    except lesson_tools.LessonToolError as exc:
        res = {"error": str(exc)}
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(READS)
def lesson_list() -> str:
    """タヌ Studio: the cinema lessons (id, titles, scene count, the build_story.py that writes it, if any) and what a
    lesson can use — voices (narr, tanu, piyo, daifuku), sets with their ground y and knobs, characters (cast +
    guests), costumes, every mascot action, the Scene tab's staged scenes, the vibe names (bgm, light, overlays,
    emote, sfx) — and every lesson_edit op with its fields. Start here."""
    return _studio_call(lesson_tools.lesson_list)


@tool(READS)
def lesson_get(lesson_id: str, full: bool = False, scene: str = "") -> str:
    """One lesson: its `version` (lesson_edit's base_version), its build script if any, and each scene in short — people,
    lines (id, voice, {漢字|かんじ}, vi, voiced), cues, the game, and the set_backdrop args that make a set scene again.
    scene="<id or index>" adds that scene's JSON; full=True the whole story.json (also jp://lesson/<id>)."""
    sc: str | int | None = int(scene) if scene.isdigit() else (scene or None)
    return _studio_call(lesson_tools.lesson_get, lesson_id, full=full, scene=sc)


@tool(ADDS)
def lesson_create(lesson_id: str, title_ja: str, title_vi: str = "", level: str = "JLPT N5", author: str = "",
                  license: str = "") -> str:
    """A new lesson from the Studio's template: web/public/stories/<id>/story.json + its catalog entry, scenes "intro"
    and "talk". id: 2-41 of a-z 0-9 -; title_ja with furigana ({一日|いちにち}のあいさつ; bare kanji refused); author / license =
    its credits. Refused when the id exists. Returns the version to edit from. Workflow: prompt make_lesson."""
    return _studio_call(lesson_tools.lesson_create, lesson_id, title_ja, title_vi, level, author, license)


@tool(OVERWRITES)
def lesson_edit(lesson_id: str, ops: list[dict[str, Any]], base_version: str = "", save: bool = True,
                force: bool = False, allow_generated: bool = False, full: bool = False) -> str:
    """Edit a lesson with the Studio's own ops, in order, all or none (each op's fields: lesson_list; guide:
    jp://guide/lessons). Japanese in furigana {漢字|かんじ}; stage 320×200, y = feet. Saved when content_validator passes,
    only onto base_version (else `conflict`; none given: a `warning`); save=False is a dry run. Returns each op's
    result, changed paths, checks (with `fix` ops), lines to voice."""
    return _studio_call(lesson_tools.lesson_edit, lesson_id, ops, base_version=base_version, save=save, force=force,
                        allow_generated=allow_generated, full=full)


@tool(READS)
def direction_list(preset: str = "") -> str:
    """The direction kit: presets (storybook, anime_comedy, documentary, quiet_drama, music_video), shot sizes, camera
    moves, transitions and the rules the validator lints; `preset` gives one in full. Use: lesson_edit set_direction /
    set_shot / set_transition. Guide: jp://guide/direction (data: jp://direction)."""
    try:
        return json.dumps(direction.describe(preset or None), ensure_ascii=False, indent=2)
    except ValueError as err:
        return json.dumps({"error": str(err)}, ensure_ascii=False)


@tool(READS)
def lesson_check(lesson_id: str) -> str:
    """The Studio's quick check (actions that exist, people in cues, furigana, drag cards > 18 px apart, unknown
    characters, stale voices) + the full content_validator (credits, media, overlaps with faces …) of a saved lesson,
    and the lines that still need a voice."""
    return _studio_call(lesson_tools.lesson_check, lesson_id)


@tool(MAKES)
async def lesson_voice(lesson_id: str, lines: list[str] | None = None, base_version: str = "",
                       allow_generated: bool = False, ask: bool = True, ctx: Context | None = None) -> str:
    """VOICEVOX voices + mouth shapes for every line without a clip of its words (or `lines`), as the Studio's 🔊, merged
    and saved onto base_version. `readings`: lines whose clip does not say their furigana — a client with elicitation
    is asked per line (ask=False: not) and a yes re-voices it from the furigana; else set_line reading, voice again."""
    out = await asyncio.to_thread(_studio_call, lesson_tools.lesson_voice, lesson_id, lines=lines,
                                  base_version=base_version, allow_generated=allow_generated)
    data = json.loads(out)
    if not (ask and data.get("readings") and data.get("saved") and ctx is not None and _can_elicit(ctx)):
        return out
    return json.dumps(await _ask_readings(ctx, lesson_id, data, allow_generated), ensure_ascii=False, indent=2)


ASK_READINGS_MAX = 6  # questions one lesson_voice call asks at most; the rest stay in `readings`


def _can_elicit(ctx: Context) -> bool:
    """the client takes form elicitations (an empty `elicitation: {}` means forms, as before modes existed)"""
    try:
        caps = ctx.client_capabilities
    except (LookupError, ValueError, AttributeError, RuntimeError):
        return False
    el = caps.elicitation if caps else None
    return el is not None and (el.form is not None or el.url is None)


def _reading_form(suggested: str) -> type[BaseModel]:
    return create_model(
        "FuriganaReading",
        use_furigana=(bool, Field(True, title="Đọc theo furigana",
                                  description="Tạo lại giọng câu này, VOICEVOX đọc theo cách đọc bên dưới")),
        reading=(str, Field(suggested, title="Cách đọc (kana)", description="VOICEVOX đọc đúng chuỗi kana này")),
    )


async def _ask_readings(ctx: Context, lesson_id: str, data: dict[str, Any], allow_generated: bool) -> dict[str, Any]:
    """each line VOICEVOX reads otherwise than its furigana: asked (the person hears the clip in the app and decides);
    a yes sets the line's reading (set_line reading) and voices it again, a no keeps the clip as it is"""
    story, _, _ = await asyncio.to_thread(lesson_tools._read, lesson_id)
    shown = {ln["id"]: ln.get("jaRuby") or ln.get("ja") or "" for sc in story.get("scenes") or [] if isinstance(sc, dict)
             for _, ln in lesson_tools._spoken(sc) if isinstance(ln, dict) and ln.get("id")}
    readings: dict[str, str] = dict(data["readings"])
    asked: dict[str, str] = {}
    fixes: dict[str, str] = {}
    for lid, note in list(readings.items())[:ASK_READINGS_MAX]:
        ja = shown.get(lid, "")
        suggested = lesson_app.RUBY.sub(r"\2", ja).strip()
        plain = lesson_app.RUBY.sub(r"\1", ja)
        try:
            answer = await ctx.elicit(f"{lid}「{plain}」\n{note}\nĐọc theo furigana: 「{suggested}」?", _reading_form(suggested))
        except Exception as exc:  # noqa: BLE001 — a client that cannot answer: the readings stay as they were
            data["ask_error"] = f"{type(exc).__name__}: {exc}"
            break
        if answer.action != "accept":
            asked[lid] = answer.action  # decline / cancel: nothing changes
            continue
        reading = str(answer.data.reading or "").strip()
        if answer.data.use_furigana and reading:
            fixes[lid] = reading
        else:
            asked[lid] = "kept"
    if fixes:
        edit = await asyncio.to_thread(lesson_tools.lesson_edit, lesson_id,
                                       [{"op": "set_line", "line": lid, "reading": r} for lid, r in fixes.items()],
                                       base_version=data.get("version", ""), allow_generated=allow_generated)
        if not edit.get("saved"):
            data["ask_error"] = f"set_line reading: {edit.get('error') or 'not saved'}"
        else:
            again = await asyncio.to_thread(_studio_call, lesson_tools.lesson_voice, lesson_id, lines=list(fixes),
                                            base_version=edit["version"], allow_generated=allow_generated)
            redo = json.loads(again)
            if redo.get("error"):
                data["ask_error"] = redo["error"]
            else:
                for lid in fixes:
                    readings.pop(lid, None)
                    asked[lid] = "fixed"
                readings.update(redo.get("readings") or {})  # still not what the furigana says
                data["version"] = redo.get("version", data.get("version"))
                data["durations"] = {**data.get("durations", {}), **redo.get("durations", {})}
                data["revoiced"] = sorted(fixes)
    data["asked"] = asked
    if readings:
        data["readings"] = readings
    else:
        data.pop("readings", None)
    return data


@tool(MAKES, paths={"out_dir": W}, pictures=True)
def lesson_preview(lesson_id: str, scene: int = 0, at: list[float | str] | None = None, out_dir: str = "",
                   width: int = 0, grid: bool = False, aspect: str = "16:10", wait_sec: float = 40, job: str = "",
                   pictures: bool = True, line: str = "") -> str:
    """PNGs of the player from `scene` at `at` s, or at a `line` (at: start/mid/end or s from it) + a contact sheet.
    LOOK at them before calling a lesson done. grid=True: 320×200 coordinates + feet, cards, spots. aspect="9:16"
    for phones. A job: waits wait_sec ≤ 50, else {running, job}: call again with job=. Needs web/dist. More:
    jp://guide/lessons"""
    return _studio_call(lesson_tools.lesson_preview, lesson_id, scene=scene, at=at, out_dir=out_dir, width=width,
                        grid=grid, aspect=aspect, wait_sec=wait_sec, job=job, line=line)


@tool(MAKES)
def lesson_timeline(lesson_id: str, wait_sec: float = 40, job: str = "") -> str:
    """When everything plays, measured by the player on the MP4's clock: scenes (start, length), lines (when, clip
    length, who, words), games, music, lines never played; `text` to read. Then lesson_preview(line=…) to look at
    one. A job: waits wait_sec ≤ 50, else {running, job}: call again with job=. Needs web/dist."""
    return _studio_call(lesson_tools.lesson_timeline, lesson_id, wait_sec=wait_sec, job=job)


@tool(MAKES, paths={"out_path": W})
def lesson_package(lesson_id: str, out_path: str = "", force: bool = False) -> str:
    """The lesson as <id>.lesson.zip (story.json, every clip and picture it plays, the motions and guest characters
    it uses, credits VOICEVOX:<character>, licence; format in story-schema.md), default exporter/out/. Refused
    while content_validator has issues unless force=True."""
    return _studio_call(lesson_tools.lesson_package, lesson_id, out_path=out_path, force=force)


JOB_POLL_SEC = 1.0  # how often a waiting export call looks at its job (and reports its progress)


async def _follow_job(first: dict[str, Any], wait_sec: float, ctx: Context | None) -> str:
    """wait for an MP4 job up to wait_sec (≤ lesson_tools.MAX_WAIT_SEC), reporting its frames as MCP progress
    (notifications/progress, when the client sent a progressToken), then answer where it is or its result"""
    view = first
    deadline = time.monotonic() + max(0.0, min(float(wait_sec), lesson_tools.MAX_WAIT_SEC))
    last = None
    while view.get("running") and not view.get("error"):
        if ctx is not None and view.get("frames_done") is not None and view.get("frames_done") != last:
            last = view["frames_done"]
            total = view.get("frames_total")
            try:
                await ctx.report_progress(float(last), float(total) if total else None,
                                          f"{last}/{total} frames" if total else f"{last} frames")
            except Exception:  # noqa: BLE001 — progress is a courtesy: the call goes on without it
                ctx = None
        left = deadline - time.monotonic()
        if left <= 0:
            break
        await asyncio.sleep(min(JOB_POLL_SEC, left))
        try:
            view = await asyncio.to_thread(lesson_tools.lesson_export_status, view["job"], "", 0)
        except lesson_tools.LessonToolError as exc:
            view = {"error": str(exc)}
    return json.dumps(view, ensure_ascii=False, indent=2)


@tool(MAKES, paths={"out_path": W}, pictures=True)
async def lesson_export_mp4(lesson_id: str, out_path: str = "", fps: int = 30, width: int = 0, force: bool = False,
                            voice_only: bool = False, max_sec: int = 600, wait_sec: float = 40, aspect: str = "16:10",
                            pictures: bool = True, ctx: Context | None = None) -> str:
    """An MP4 of the lesson played to the end from its package (voices and music at the exact times, a credits card,
    <mp4>.description.txt, SRT/VTT subtitles). A job: waits wait_sec ≤ 50, then lesson_export_status(job) until done;
    the result lists problems and frames to look at (+ a contact-sheet image). aspect="9:16" 1080×1920; voice_only
    drops the music. More: jp://guide/lessons"""
    try:
        first = await asyncio.to_thread(lesson_tools.lesson_export_mp4, lesson_id, out_path=out_path, fps=fps, width=width,
                                        force=force, voice_only=voice_only, max_sec=max_sec, wait_sec=0, aspect=aspect)
    except lesson_tools.LessonToolError as exc:
        first = {"error": str(exc)}
    return await _follow_job(first, wait_sec, ctx)


@tool(READS, pictures=True)
async def lesson_export_status(job: str = "", lesson_id: str = "", wait_sec: float = 40, pictures: bool = True,
                               ctx: Context | None = None) -> str:
    """The MP4 job lesson_export_mp4 started (`job`, or the latest of `lesson_id`): waits up to wait_sec (≤ 50), then
    its result (as lesson_export_mp4 gives it, frames as one image unless pictures=False) or {running, progress} —
    call again until done."""
    try:
        first = await asyncio.to_thread(lesson_tools.lesson_export_status, job, lesson_id, 0)
    except lesson_tools.LessonToolError as exc:
        first = {"error": str(exc)}
    return await _follow_job(first, wait_sec, ctx)


@tool(READS)
def song_check(score: dict[str, Any], lesson_id: str = "", scene: str = "") -> str:
    """Check a song's score before singing it (no VOICEVOX): errors, warnings (notes that do not sing the caption's
    words, は sung わ, leaps, range) and, when singable, its length, bars, singers and caption times. lesson_id + scene
    take the singers from the lesson. Score format and method: jp://guide/songs (prompt add_song)."""
    sc: str | int | None = (int(scene) if scene.isdigit() else scene) if scene else None
    return _studio_call(lesson_tools.song_check, score, lesson_id=lesson_id, scene=sc)


@tool(OVERWRITES)
def lesson_song(lesson_id: str, score: dict[str, Any], scene: str, voice: str = "", line: str = "", at: int = -1,
                vi: str = "", base_version: str = "", allow_generated: bool = False, sway: bool = False) -> str:
    """Sing a score (song_check) in a lesson: VOICEVOX sings each singer's part in its voice's singing style over a small
    band into ONE clip, played as a line of `scene` (new at `at`, or `line` replaced) with lyric captions, mouths,
    credits and the pitch sung measured. sway=True cues the sway in the song's time. Saved onto base_version. Needs
    VOICEVOX. More: jp://guide/songs"""
    sc: str | int = int(scene) if scene.isdigit() else scene
    return _studio_call(lesson_tools.lesson_song, lesson_id, score, sc, voice=voice, line=line,
                        at=None if at < 0 else at, vi=vi, base_version=base_version, allow_generated=allow_generated, sway=sway)


@tool(MAKES, paths={"out_dir": W})
def character_export_card(key: str, out_dir: str = "", request: str = "") -> str:
    """A guest character (or ネコ座長 / つる as a base for a new one) as a card for another AI or a person:
    <key>.character.json (format tanu-character/1: the spec, every field and colour, the rules), <key>.sheet.png
    (it idle / walking / waving / happy / sitting and in each costume) and <key>.prompt.md (`request` = the change
    to ask for). Take it back with character_import_card."""
    return _studio_call(lesson_tools.character_export_card, key, out_dir=out_dir, request=request)


@tool(OVERWRITES, paths={"card_path": lambda a: not a.get("write", True)})
def character_import_card(card_path: str, as_key: str = "", write: bool = True, force: bool = False) -> str:
    """Check an edited character card (or {key, spec}, or a bare spec) with the Studio's rules and write it into
    labs/mascot-motion/characters.json guests. Errors (a missing colour, a main-cast key …) always refuse; warnings
    (a shadow colour not darker than its base) refuse unless force=True. write=False only checks and draws
    <key>.check.png beside the card. Lists the lessons that already cast the key."""
    return _studio_call(lesson_tools.character_import_card, card_path, as_key=as_key, write=write, force=force)


# ---------------------------------------------------------------------------
# Guides, resources and prompts: the long documentation lives here, not in every tool's description
# ---------------------------------------------------------------------------

REPO_ROOT = Path(__file__).resolve().parent.parent
MASCOT_SCHEMA = REPO_ROOT / "web" / "src" / "engine" / "mascot" / "schema.json"
STORY_SCHEMA = REPO_ROOT / "web" / "src" / "types" / "story.schema.json"


@tool(READS)
def jp_guide(topic: str = "") -> str:
    """The long documentation of these tools, for clients that do not read MCP resources (the same text as
    jp://guide/<topic>): no topic lists the guides — lessons, songs, direction, pixel, story-schema, art-style, jlpt,
    skill, toolsets."""
    if not topic:
        return guides.index()
    try:
        return guides.topic_text(topic.strip().lower())
    except KeyError as exc:
        raise ToolError(str(exc.args[0])) from exc


@mcp.resource("jp://guides", name="guides", title="Guides", mime_type="text/markdown",
              description="the list of guides (jp://guide/<topic>)")
def _guides_index() -> str:
    return guides.index()


def _guide_resource(topic: str, what: str) -> None:
    def read() -> str:
        return guides.topic_text(topic)

    read.__name__ = f"guide_{topic.replace('-', '_')}"
    mcp.resource(f"jp://guide/{topic}", name=f"guide-{topic}", title=f"Guide: {topic}", mime_type="text/markdown",
                 description=what)(read)


for _topic, (_what, _) in guides.TOPICS.items():
    _guide_resource(_topic, _what)


@mcp.resource("jp://direction", name="direction", title="Direction kit", mime_type="application/json",
              description="presets, shot sizes, camera moves, transitions and the rules (directions.json, described)")
def _direction_resource() -> str:
    return json.dumps(direction.describe(None), ensure_ascii=False, indent=1)


@mcp.resource("jp://lessons", name="lessons", title="Lesson catalog", mime_type="application/json",
              description="the lessons' catalog (stories/index.json of the lessons folder)")
def _lessons_resource() -> str:
    return (lesson_tools.stories_dir() / "index.json").read_text(encoding="utf-8")


@mcp.resource("jp://lesson/{lesson_id}", name="lesson", title="Lesson story.json", mime_type="application/json",
              description="one lesson's story.json as saved (its version: lesson_get)")
def _lesson_resource(lesson_id: str) -> str:
    return lesson_tools._read(lesson_id)[1]


@mcp.resource("jp://schema/story", name="schema-story", title="story.json schema", mime_type="application/schema+json",
              description="JSON Schema of story.json, generated from the player's TypeScript types (web/src/types/story.ts)")
def _story_schema_resource() -> str:
    return STORY_SCHEMA.read_text(encoding="utf-8")


@mcp.resource("jp://schema/mascot", name="schema-mascot", title="Mascot vocabulary", mime_type="application/json",
              description="what a mascot lesson may name: characters, actions, colours (gen_mascot_schema.mjs, from the engine)")
def _mascot_schema_resource() -> str:
    return MASCOT_SCHEMA.read_text(encoding="utf-8")


def _rules() -> str:
    return """Rules every lesson keeps (AGENTS.md; the validator checks most of them — fix what lesson_check lists):
- Japanese is written with furigana {漢字|かんじ} (titles, lines, cards); each line has its Vietnamese `vi`.
- The stage is 320×200 and a person's y is their feet. A tap / drag / hold target is on the object the line names and
  never on a face; drag items stay > 18 px apart; a single-pick checklist is "mode": "one".
- Two or more lines between characters are a dialogue scene with their busts (`actors`), not walkers talking.
- Direction: a new place starts wide, eyes on the upper third, lead room, no new shot on a line shorter than 0.9 s,
  the 180° rule in one place, the mini-game wide (jp://guide/direction).
- Every scene moves: an atmosphere (`overlays`) and a living layer; a night on a day background is light "moonlit".
- Every voice is a VOICEVOX character the lesson credits; a lesson for others has its author and license.
- A lesson written by a script (art-src/<id>/build_story.py) is changed in the script (lesson_get says so).
- Look at lesson_preview's pictures (grid=True for coordinates) before calling anything done."""


@mcp.prompt("make_lesson", title="Make a lesson",
            description="the workflow of a new タヌ Studio lesson, from lesson_create to the MP4")
def make_lesson(topic: str, level: str = "JLPT N5", lesson_id: str = "") -> list[UserMessage]:
    ident = f" (id `{lesson_id}`)" if lesson_id else ""
    text = f"""Make a new タヌ Studio lesson{ident} that teaches {topic} to {level} learners whose language is Vietnamese.

1. lesson_list: the voices, sets, characters, props and ops a lesson can use; direction_list for the presets.
2. lesson_create (id: 2-41 of a-z 0-9 -, title_ja with furigana, author + license for its credits). Keep its version.
3. Plan 3-6 scenes: a wide shot of each new place, the talk as dialogue shots, a mini-game that makes the learner use
   the new words (tap / drag / hold / pick), and an ending that says them once more.
4. lesson_edit with base_version, the ops in order (save=False to try them first). Apply each check's `fix` op, or
   change what it names, before going on; pass the version each answer returns to the next edit.
5. lesson_voice (VOICEVOX), then lesson_check: no errors, and every warning read.
6. lesson_preview of every scene (grid=True to place targets): LOOK at the pictures — targets on their object, faces
   clear, captions inside the frame. Fix and look again.
7. lesson_package, then lesson_export_mp4 (and aspect "9:16" for phones) and lesson_export_status until it is done;
   look at the frames it lists.

{_rules()}

The tools in full: jp://guide/lessons (or jp_guide("lessons")); story.json: jp://guide/story-schema."""
    return [UserMessage(text)]


@mcp.prompt("add_song", title="Add a song to a lesson",
            description="write an original song for a scene, check it, sing it with VOICEVOX and look at it")
def add_song(lesson_id: str, scene: str, idea: str = "") -> list[UserMessage]:
    about = f" about {idea}" if idea else ""
    text = f"""Write an original song{about} for scene `{scene}` of lesson `{lesson_id}`, sung by its cast.

1. lesson_get `{lesson_id}` with scene="{scene}": who is on stage, their voices, the words the lesson teaches — the
   lyrics use them, in short phrases a learner can sing along with.
2. Write the score (the format and the method are below): a melody that sings each caption's words, one note per
   mora, a range the singers can sing, chords for the band.
3. song_check with lesson_id + scene until it has no errors; read every warning (a note that does not sing the
   caption's words, は sung わ, a big leap, a note out of range) and fix what is wrong.
4. lesson_song with base_version (VOICEVOX must be running); sway=True to have the cast sway in the song's time.
5. lesson_preview at the song's line: captions inside the frame, mouths moving; then lesson_check.

The format and method of a song: jp://guide/songs (or jp_guide("songs"))."""
    return [UserMessage(text), UserMessage(_embedded("songs"))]


@mcp.prompt("review_lesson", title="Review a lesson",
            description="check a lesson before it ships and list each problem with the edit that fixes it")
def review_lesson(lesson_id: str) -> list[UserMessage]:
    text = f"""Review lesson `{lesson_id}` before it ships. Change nothing yet: report each problem with the
lesson_edit op that fixes it, most serious first, then ask before applying them.

1. lesson_check: its errors and warnings (each check's `fix` is the op to propose).
2. lesson_get `{lesson_id}`: every kanji has its furigana, every line its `vi` and a voice that says its words
   (`voiced`), the right speaker on each line, credits (author, license, VOICEVOX characters).
3. lesson_preview of every scene at its start, its mini-game and its end, grid=True and also aspect "9:16": look at
   targets against the objects the lines name, faces, captions and labels inside the frame, nothing floating.
4. Direction: the framing rules below, cuts and shot lengths (jp://guide/direction).
5. If it has a package or an MP4 (exporter/out/), lesson_export_status or lesson_export_mp4 lists the problems found
   while playing it to the end.

{_rules()}"""
    return [UserMessage(text)]


def _embedded(topic: str) -> EmbeddedResource:
    return EmbeddedResource(type="resource", resource=TextResourceContents(
        uri=f"jp://guide/{topic}", mime_type="text/markdown", text=guides.topic_text(topic)))


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
