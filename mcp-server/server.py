"""jp-pixel-studio Local MCP Server.

Exposes two local toolkits to AI Coding Agents (Antigravity & Claude Code):
1. VOICEVOX Japanese TTS tools (powered by your local VOICEVOX engine on port 50021).
2. Mini-PixelLab tools (background removal, pixel-grid snapping, Lospec palette lock, spritesheet slicing,
   key poses from image-to-video clips and pose-size measuring).
3. タヌ Studio tools (lesson_* / character_*): make, edit, check, voice, preview, package and film a lesson with the
   Studio's own code (lesson_tools.py), and hand a guest character to another AI as a card.
"""

from __future__ import annotations

import base64
import functools
import inspect
import io
import json
from pathlib import Path
from typing import Any, Callable

from mcp.server.mcpserver import MCPServer as FastMCP
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import CallToolResult, ImageContent, TextContent, ToolAnnotations

try:
    from mcp.shared.exceptions import MCPError
except ImportError:  # pragma: no cover - a 2.x that moved it
    MCPError = ()  # type: ignore[assignment,misc]

import direction
import provenance
from paths import resolve_in_repo
from art_manifest import apply_art_manifest
from pixel_extract import extract_object
from content_validator import validate_catalog, validate_story_folder
from lipsync import fill_story_mouths, mouth_from_audio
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

mcp = FastMCP("jp-pixel-studio")

def _hints(read_only: bool = False, destructive: bool = False, idempotent: bool = False) -> Any:
    """MCP tool annotations: a client may run a read-only tool without asking and asks before one that can overwrite
    or remove what is there. Every tool here works on local files and the local VOICEVOX engine (no open world)."""
    h: dict[str, Any] = {"readOnlyHint": read_only, "openWorldHint": False}
    if not read_only:
        h.update(destructiveHint=destructive, idempotentHint=idempotent)
    return ToolAnnotations.model_validate(h)


READS = _hints(read_only=True)  # looks and reports; writes nothing
MAKES = _hints(idempotent=True)  # new files, or fills in what is missing: the same call again changes nothing more
ADDS = _hints()  # adds something (a frame, a lesson, a job): the same call again adds again
OVERWRITES = _hints(destructive=True, idempotent=True)  # may overwrite or remove what is there (in-place edits)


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
        return mcp.tool(annotations=hints, structured_output=False)(wrapped)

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

    files = [Path(f["file"]) for f in data.get("frames") or [] if isinstance(f, dict) and isinstance(f.get("file"), str)]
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
    """Convert an AI-generated character or prop image into a crisp, transparent, palette-locked pixel-art sprite PNG.

    Proportions are always preserved. fit_mode='bbox' fits the visible subject into the cell;
    fit_mode='frame' keeps the source framing. grid='auto' rebuilds the true pixels of AI
    pixel-art inputs first (skipped automatically for non-pixel-art images). cleanup=True
    despeckles, enforces the Art Bible outline colour and removes double outline corners.
    `source` (prompt / model / seed) is stored in provenance.json next to the output.
    For several expressions/poses of ONE character use pixellab_slice_spritesheet instead.
    """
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
    """Slice a raw AI spritesheet grid into registered, palette-locked animation frames + spritesheet.png + meta.json.

    All frames share one scale and one anchor (no stretching or jitter). registration='centroid'
    corrects AI sheets whose character drifts between cells (full body); registration='bust' does the
    same for portrait/expression sheets cut off at the cell edge (anchors on the head).
    clips maps a name to frame indices, e.g. {"idle": [0, 2], "talk": {"frames": [0, 1], "fps": 10}}.
    lock_expressions=True (expression sheets) copies the base frame everywhere except the face
    region, so clothes/hair never flicker when frames swap. grid/cleanup as in pixellab_clean_sprite.
    Full-body walkers (route B `sprite:<key>` people): registration='centroid', facing='right' (the way the
    sheet looks) and a walk clip with stridePx, e.g. {"walk": {"frames": [0,1,2,3,4,5,6,7], "fps": 10,
    "stridePx": 24}}: the player then picks walk frames by distance travelled, so feet never slide.
    split='gaps' finds unevenly spaced figures in one row by the empty columns between them (cols = how
    many); pixel_pitch (source px per drawn pixel) fixes the scale so all sheets of a story match.
    """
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
    """Cut an object out of a background so it can move (route C). part="sprite" writes the object on
    transparency (thin occluders like window mullions healed); part="clean" writes the background
    with the hole filled. Without `polygon` a magic wand from the rect border is used (flat pixel
    art); with `polygon` (lasso) + `exclude` rects it works on full-resolution AI source art.
    Usually driven by the `objects` section of art.json (pixellab_apply_art_manifest)."""
    res = extract_object(input_path, output_path, rect=rect, part=part, polygon=polygon, exclude=exclude,
                         tolerance=tolerance, max_gap=max_gap, inpaint=inpaint)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"manifest_path": W})
def pixellab_apply_art_manifest(
    manifest_path: str, dry_run: bool = False, only: list[str] | None = None, rebuild_palette: bool = False
) -> str:
    """Process every raw image listed in `art-src/<story>/art.json` that exists (grid detection,
    320x200, palette lock, provenance) and point the listed scenes/choices at the new `bg:<key>`
    backgrounds in story.json. `objects` are cut out of a background as mover sprites.
    `characters`: `bust` expression sheets (key = a portrait key: sliced at the portrait's size,
    expressions locked, rig built, registered under the same key so the portrait talks and
    blinks), `walk` cycles (route B people sprites) and `poses` (key poses + state edits of one
character in one sheet, for acting and `interaction.drive`). `items`: hand-made pixel props.
    `palette_build` + a new `palette` name: the story's own palette is built from its art first
    (once; `rebuild_palette=True` after new art). Missing raw files are listed under
    `waiting_for_art`. `only` (e.g. ["characters"]) runs just those sections."""
    res = apply_art_manifest(manifest_path, dry_run=dry_run, only=only, rebuild_palette=rebuild_palette)
    return json.dumps(res, ensure_ascii=False, indent=2)


@tool(OVERWRITES, paths={"story_dir": W})
def pixellab_repalette_story(
    story_dir: str, palette_name: str, n_colors: int = 64, dither: float = 0.0, sprite_max_colors: int = 32,
    dry_run: bool = False,
) -> str:
    """Give an existing story (web/public/stories/<id>) or series pack (web/public/shared/<id>) its OWN
    palette: every asset with a raw source is replayed from provenance.json with the same steps, only
    the palette changes (backgrounds without dither, sheets with one colour budget); assets without a
    raw source (legacy masters) stay byte-identical and their colours are kept in the palette. The
    palette is saved as `palette_name`, story.json / pack.json and the provenance records are updated."""
    from repalette import repalette_story

    res = repalette_story(story_dir, palette_name, n_colors=n_colors, dither=dither,
                          sprite_max_colors=sprite_max_colors, dry_run=dry_run)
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
    """Picked frames of a locked-camera clip -> raw key poses at the reference scale, for art.json
    `kind: "poses"` (or put `{"clip": ..., "t": [...]}` straight into art.json). One character: `ref_height`
    (its standing height at the reference scale) + `master` (colour lock), picks {pose: [t_base, t_edit...]}.
    Several (they must never touch): cast left to right [{"name", "ref_height", "master"?, "head"? "#rrggbb"}],
    picks {"name:pose": [...]}. With `head`, the camera push-in a video model adds when a character kneels is
    measured and undone (`zoom` in the result)."""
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
    """Pack a motion of labs/mascot-motion/motions.json as a motion card for another AI (or a person) to edit:
    <name>.motion.json (format tanu-motion/1: the motion, its keys in words, every field's range and meaning, the
    checks it must pass), <name>.frames.png (the character drawn at the key times) and <name>.prompt.md (the card
    with instructions; `request` = the change to ask for). Take the edited card back with mascot_import_motion."""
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
    """Lip sync for audio that is not from VOICEVOX (a recorded voice, another TTS): the mouth timeline
    ("0.00:n 0.12:a …", the format of story lines' `mouth`) from Rhubarb Lip Sync when $RHUBARB_BIN points to it
    (phonetic recognizer, `text` as the dialog hint), else from the loudness of the voice. With story_dir instead of
    audio_path: fills every line of that story.json that has audio but no `mouth` (overwrite=True redoes all)."""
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
    guests), costumes, every mascot action, the Scene tab's staged scenes — and every lesson_edit op with its fields.
    Start here."""
    return _studio_call(lesson_tools.lesson_list)


@tool(READS)
def lesson_get(lesson_id: str, full: bool = False, scene: str = "") -> str:
    """One lesson: its `version` (pass it to lesson_edit as base_version), the script that writes it (if any), and
    each scene in short — people (where they stand, pose, costume), every line (id, voice, {漢字|かんじ} text,
    translation, voiced or not), cues, the game; a set scene's `set_backdrop` is the {set, params} that makes it again
    (the knob names: engawa's dango is stored as set.tray, moon as set:moon_close). scene="<id or index>" adds that scene's whole JSON; full=True the
    whole story.json."""
    sc: str | int | None = int(scene) if scene.isdigit() else (scene or None)
    return _studio_call(lesson_tools.lesson_get, lesson_id, full=full, scene=sc)


@tool(ADDS)
def lesson_create(lesson_id: str, title_ja: str, title_vi: str = "", level: str = "JLPT N5", author: str = "",
                  license: str = "") -> str:
    """A new lesson from the Studio's template (+ Bài mới): web/public/stories/<id>/story.json + its catalog entry.
    Two scenes to start from: "intro" (a title card over ころころ村, one narrator line) and "talk" (タヌ and ピヨ greet).
    id: 2-41 of a-z 0-9 -. title_ja with furigana: {一日|いちにち}のあいさつ (the title card shows it; bare kanji are
    refused). author / license: the credits a lesson for others carries (Studio's Ghi công). Refused when the id
    exists. Returns the version to edit from."""
    return _studio_call(lesson_tools.lesson_create, lesson_id, title_ja, title_vi, level, author, license)


@tool(OVERWRITES)
def lesson_edit(lesson_id: str, ops: list[dict[str, Any]], base_version: str = "", save: bool = True,
                force: bool = False, allow_generated: bool = False, full: bool = False) -> str:
    """Edit a lesson with the Studio's own operations (labs/mascot-motion/lesson.js), applied in order — all or none.
    Scenes are named by id or index, lines by id (l01…), people by their id in the scene. Ops (fields: lesson_list):
      set_story, add_scene, insert_staged_scene, put_scene, set_scene, remove_scene, move_scene, set_backdrop,
      add_person, set_person (move_person), remove_person, add_line, set_line (set_text, set_reading, set_voice),
      add_ruby, remove_line, move_line, add_cue, remove_cue, add_drag_game, add_tap_game, remove_game,
      set_direction, set_shot, set_transition (the direction kit: direction_list).
    Japanese is written with furigana: {漢字|かんじ} (add_line refuses bare kanji). The stage is 320×200, y = feet.
    Example: [{"op": "add_line", "scene": "talk", "voice": "tanu", "ja": "お{月|つき}さまだ！", "vi": "Trăng kìa!"},
              {"op": "add_cue", "line": "l04", "who": "tanu", "action": "wave"}]
    Returns what each op did, the changed JSON paths with their values before / after, the quick check, and the lines
    that need a voice (lesson_voice). Saved when content_validator passes (lines without a voice yet do not block;
    force=True saves anyway) and only onto base_version (the version lesson_get / lesson_create / the last edit
    returned): a lesson changed since is never overwritten — read it again. save=False: a dry run (the changes and
    checks; full=True adds the whole edited story). A lesson written by art-src/<id>/build_story.py is not saved (AGENTS.md rule 14) unless allow_generated."""
    return _studio_call(lesson_tools.lesson_edit, lesson_id, ops, base_version=base_version, save=save, force=force,
                        allow_generated=allow_generated, full=full)


@tool(READS)
def direction_list(preset: str = "") -> str:
    """The direction kit a lesson can opt into (web/src/engine/direction/): how a lesson LOOKS, MOVES, is SHOT and CUT.
    Returns the presets (storybook, anime_comedy, documentary, quiet_drama, music_video: each a camera grammar, an
    edit grammar, a motion tempo and an art prompt; `preset` gives one in full with its visual direction — palette,
    light, texture, typography, character design, hierarchy — and motion tokens), the shot sizes (ws fs ms mcu cu ecu
    two: when to use each), the camera moves (static push_in pull_out zoom_in zoom_out pan shake handheld), the scene
    transitions (cut dissolve fade wipe iris slide pixelate) and the rules the validator lints ([Jump Cut], [Shot
    Hold], [Camera Speed], [180 Rule], [Establishing]).
    Use: lesson_edit [{"op": "set_direction", "direction": "quiet_drama"}] — every line then gets a shot (establish a
    new place wide, shot / reverse shot on the speakers, a push-in on a feeling, a snap zoom on a shock, a pull-out to
    close) and every scene change a transition (same place: cut, new place: dissolve, time passing: fade). Override one
    line: {"op": "set_shot", "line": "l04", "shot": "cu push_in"}; one scene: {"op": "set_transition", "scene":
    "night", "transition": "fade"}."""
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
def lesson_voice(lesson_id: str, lines: list[str] | None = None, base_version: str = "",
                 allow_generated: bool = False) -> str:
    """VOICEVOX voices (+ mouth shapes) for every line that has no clip of its words — or only `lines` — as the
    Studio's 🔊 makes them (stories/<id>/audio/<line>-<hash>.mp3), merged into story.json and saved. A line whose
    reading (ttsText) still belongs to its old words is an error: set_line reading first. `readings` lists lines whose
    clip does not say their furigana ({日本|にほん} heard ニッポン): if VOICEVOX is wrong, set_line reading (kana) and
    voice that line again. Needs VOICEVOX running."""
    return _studio_call(lesson_tools.lesson_voice, lesson_id, lines=lines, base_version=base_version,
                        allow_generated=allow_generated)


@tool(MAKES, paths={"out_dir": W}, pictures=True)
def lesson_preview(lesson_id: str, scene: int = 0, at: list[float] | None = None, out_dir: str = "",
                   width: int = 0, grid: bool = False, aspect: str = "16:10", wait_sec: float = 40, job: str = "",
                   pictures: bool = True) -> str:
    """Look at a lesson: PNG pictures of the player from `scene` (index) at `at` seconds (default 0.5, 2, 4), on the
    exporter's virtual clock (games play themselves), from the lesson's package (the Studio's motions and guests
    included). Open the PNGs and check the characters, costumes, game cards, captions before saying a lesson is
    done. grid=True draws the 320×200 stage coordinates over them (numbers every 40 px) and marks the scene's
    people (feet), drag cards (from, →to) and tap spots: read where an object of the set is before putting a game
    on it. aspect="9:16": the vertical player of a TikTok / Reels / Shorts video (each scene framed round its people,
    the caption under it). width 0 = 960 (1080 for 9:16). Needs web/dist (cd web && npm run build).
    Runs as a job of this server: it waits up to wait_sec (≤ 50), then answers done with the PNGs, or
    {running, job} — the first browser of a fresh container takes about a minute; lesson_preview(lesson_id,
    job=<that job>) waits for it again, and the same preview asked again joins the job already running.
    Done, the answer also carries the frames as one image (a contact sheet, 320 px each, in the order of `frames`);
    pictures=False: the PNG paths only."""
    return _studio_call(lesson_tools.lesson_preview, lesson_id, scene=scene, at=at, out_dir=out_dir, width=width,
                        grid=grid, aspect=aspect, wait_sec=wait_sec, job=job)


@tool(MAKES, paths={"out_path": W})
def lesson_package(lesson_id: str, out_path: str = "", force: bool = False) -> str:
    """The lesson as <id>.lesson.zip (story.json, every clip and picture it plays, the motions and guest characters
    it uses, credits VOICEVOX:<character>, licence; format in story-schema.md), default exporter/out/. Refused
    while content_validator has issues unless force=True."""
    return _studio_call(lesson_tools.lesson_package, lesson_id, out_path=out_path, force=force)


@tool(MAKES, paths={"out_path": W}, pictures=True)
def lesson_export_mp4(lesson_id: str, out_path: str = "", fps: int = 30, width: int = 0, force: bool = False,
                      voice_only: bool = False, max_sec: int = 600, wait_sec: float = 40, aspect: str = "16:10",
                      pictures: bool = True) -> str:
    """An MP4 of the lesson played to the end from its package (virtual clock, voices and music mixed at the exact
    times, credits in the metadata), default exporter/out/<id>.mp4 (<id>-9x16.mp4, <id>-voice.mp4). It takes minutes (every frame is rendered), so it
    runs as a job: this call waits up to wait_sec (≤ 50) and answers either the result or {running, job, progress} —
    then call lesson_export_status(job) until done. The result: the scene starts, when each line is heard, PNG frames
    of every scene, every line (halfway through), the lesson's end and the end card — look at them — and problems
    (page errors, missing audio, voices overlapping, a caption cut or a button outside the picture). The video ends
    with a card crediting the voices (VOICEVOX:<character>), the author and the licence; `description` is
    <mp4>.description.txt, the text to post with it (title, what it teaches, the credits, hashtags). aspect="9:16": a
    vertical 1080×1920 video for TikTok / Reels / Shorts (each scene framed round its people, the caption under it);
    voice_only=True leaves the music out (to add a sound in the app). width 0 = 960 (1080 for 9:16). Needs web/dist; refused while content_validator has issues
    unless force=True. Done, the answer also carries up to 6 of the frames as one image (first, last and between);
    pictures=False: the PNG paths only."""
    return _studio_call(lesson_tools.lesson_export_mp4, lesson_id, out_path=out_path, fps=fps, width=width,
                        force=force, voice_only=voice_only, max_sec=max_sec, wait_sec=wait_sec, aspect=aspect)


@tool(READS, pictures=True)
def lesson_export_status(job: str = "", lesson_id: str = "", wait_sec: float = 40, pictures: bool = True) -> str:
    """The MP4 job lesson_export_mp4 started (`job`, or the latest of `lesson_id`): waits up to wait_sec (≤ 50), then
    its result (as lesson_export_mp4 gives it, frames as one image unless pictures=False) or {running, progress} —
    call again until done."""
    return _studio_call(lesson_tools.lesson_export_status, job=job, lesson_id=lesson_id, wait_sec=wait_sec)


@tool(READS)
def song_check(score: dict[str, Any], lesson_id: str = "", scene: str = "") -> str:
    """Check a song's score before singing it (no VOICEVOX needed): errors (it cannot be sung) and warnings (a note
    that does not sing the caption's words, the particle は sung わ, a leap, a note out of range), and when it can be
    sung its length, bars, singers and when each caption shows. The score (mcp-server/song_maker.py):
      {"id": "days", "bpm": 120, "key": "C" (or a minor key: "Am"), "time": "4/4" | "3/4",
       "band": "ukulele" | "lullaby" | "piano" | "brass",
       "title": {"jaRuby": "♪ {曜日|ようび}の うた ♪", "vi": "♪ …"}, "singers": ["piyo", "tanu"],
       "everyone": ["piyo", "tanu"], "intro": 4, "outro": 4, "introChords": "C G7", "outroChord": "C",
       "phrases": [{"who": "all" | "<singer>", "jaRuby": "{月曜日|げつようび}　{火曜日|かようび}", "vi": "Thứ Hai, thứ Ba",
                    "telop": {"text": "{月|げつ}・{火|か}", "sub": "Thứ Hai · Thứ Ba"},
                    "notes": "げ:E4:.5 つ:E4:.5 よ:G4 び:E4 _ か:F4 よ:A4 び:G4 _", "chords": "C | F G",
                    "harmony": {"who": "<another singer>", "third": "below" | "above"} (or its "notes")}]}
    notes: lyric:pitch:beats (beats default 1), _ or _:2 a rest; ONE mora per note, a long vowel is a held note (never
    ー), the particle は is sung わ. A phrase is whole bars (4 beats, 3 in "3/4"); chords: its bars split by |, 1-4
    chords a bar (1-3 in 3/4). A harmony is a second singer on the same words, a third below / above in the key.
    Write it like a children's song: 2-bar phrases, the tune mostly in steps within C4…C5, each phrase ending on a
    long note or a rest, the words' accent on the strong beats; the skill's "Songs" section has the method.
    lesson_id + scene: the singers come from the lesson as lesson_song takes them (the scene's mascots, each with the
    singing style of its voice) — "singers" may then be left out."""
    sc: str | int | None = (int(scene) if scene.isdigit() else scene) if scene else None
    return _studio_call(lesson_tools.song_check, score, lesson_id=lesson_id, scene=sc)


@tool(OVERWRITES)
def lesson_song(lesson_id: str, score: dict[str, Any], scene: str, voice: str = "", line: str = "", at: int = -1,
                vi: str = "", base_version: str = "", allow_generated: bool = False, sway: bool = False) -> str:
    """Sing a song in a lesson: the score (song_check) is sung by VOICEVOX — each singer its parts, with the singing
    style of the voice it talks with (ずんだもん 3 → 3003; or singers: {who: style}) — over a small band, into ONE clip
    (stories/<id>/audio/<line>-<hash>.mp3), played as a line of `scene` (id or index): a new line at index `at`
    (default the end) or `line` replaced. The singers are the scene's mascots (person ids that are also lesson voices);
    the line's voice (default: who sings most) moves its mouth with `mouth`, the others with `chorus`; their voices are
    credited (`singers`). While it plays the caption follows the lyrics, each phrase with its telop. What each singer
    sang is measured against the notes: `pitch` (each phrase's median cents, the notes more than 50 cents off, also in
    warnings). `dance` is the sway that keeps the song's time (sing_sway in 4/4, sing_sway_waltz in 3/4, re-timed to its
    BPM as e.g. sing_sway_waltz_132, a motion the lesson carries): sway=True cues it on every singer, else
    lesson_edit add_cue {line, who, action: <dance>}. Then lesson_preview the scene. Needs VOICEVOX."""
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


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
