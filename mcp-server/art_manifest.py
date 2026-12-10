"""Art manifests: drop raw images into art-src/<story>/, run one command, get a consistent story.

`art-src/<story>/art.json`:
{
  "story": "jlpt-n4-2025-12-japan-life",
  "palette": "jp_story_master",
  "backgrounds": [
    { "key": "train", "raw": "raw_bg_train.png", "use": ["airport_train_twist", "warm_ending"] },
    { "key": "dining", "raw": "raw_bg_dining.png", "use": ["dream_anime", "haruko_home_experience/exp_washoku"] }
  ]
}

For every background whose raw file exists, `apply_art_manifest` runs the Mini-PixelLab background
pipeline (grid detection, 320x200, palette lock, dithering, provenance) into
`web/public/stories/<story>/assets/bg_<key>.png`, registers it in `assets.backgrounds` and points
each listed scene (or `scene/choice`) at `bg:<key>`. Missing raw files are reported, not fatal, so
art can arrive one image at a time.

Route C — moving objects cut out of a background (`objects`):
  { "key": "plane", "from": "airport", "rect": [x, y, w, h], "polygon": [[x, y], ...],
    "exclude": [[x, y, w, h]], "clean": "airport_empty", "use": ["warm_ending"] }
Coordinates are in the RAW image. The object is cut with `pixel_extract` (lasso polygon, or the
border magic wand without one), the hole is filled, and BOTH the sprite and the emptied background
go through the same pixelize + palette lock as every other asset, at the same scale. The sprite
lands in `assets.items[key]`, the emptied background in `assets.backgrounds[clean]`, the listed
scenes switch to it, and the report gives the object's virtual position (`origin`) for a mover.

Characters that move (`characters`):
  { "key": "lisa", "raw": "raw_sheet_lisa.png", "kind": "bust" }
  { "key": "lisa_walk", "raw": "raw_walk_lisa.png", "kind": "walk", "pixel_pitch": 5.5, "stride": 28 }
`bust`: an expression sheet of one portrait (4 figures in a row: neutral, mouth open, eyes
closed, mouth half open). `key` must be a key of `assets.portraits`: the sheet is sliced at the
portrait's size, the expressions are locked (hair and clothes never flicker), a head/body rig is
built, and both are registered under the SAME key, so the player animates that portrait (talks,
blinks, nods) wherever it appears, `castPortrait` switches included. `walk`: a full-body walk
cycle (8 walk + idle + blink, side view facing right) registered as `assets.sprites[key]` for
route B `people` (`kind: "sprite:<key>"`). Figures are found by the gaps between them, so the
generator does not have to space them evenly.
`frames`: N equal frames in a row that are already pixel art at their size (an animation a pixel-art generator
made, `pixellab_api_animate`), e.g. { "key": "lantern_sway", "raw": "pixellab/lantern_sway.png", "kind": "frames",
"frames": 4, "frame": [32, 48], "clip": "sway", "fps": 8 }: one drawn pixel stays one pixel (`pixel_pitch` 1), no
cleanup, the palette locked; `assets.sprites[key]` with clips `<clip>` (every frame, looping) and `idle` (frame 0).
`poses`: key poses of a character for acting (`pixel_pose.py`), e.g.
  { "key": "ojiisan_poses", "kind": "poses", "pixel_pitch": 11,
    "poses": { "weave": ["raw_pose_weave.png", "raw_pose_weave_b.png"], "bow": ["raw_pose_bow.png"] } }
Each pose is a base painting plus optional EDITS of it ("change only the hands"); edits are spliced
into the base at raw size, every pose shares one pitch, one pivot and one colour budget, and the
sheet is registered as `assets.sprites[key]` with clips `<pose>` / `<pose>_loop` and `poses` frame
groups, for `people` (`kind: "sprite:<key>"`, `pose: "<pose>"`) and `interaction.drive`.
`"prescale": {"listen": 0.78}` shrinks a pose the image model drew bigger (a kneeling figure filling the
frame): measure the head in each base raw and divide by the head of the reference pose.
`"ref": "ref_ojiisan.png", "head": "#facda6"` (the reference painting the `pixel_pitch` is measured on, and
its face-skin colour; `"ref_crop": [x0, y0, x1, y1]` for one figure of a turnaround sheet) turn on:
- `"prescale": "auto"` (or `{"auto": true, "bow": 1.0}` with manual overrides): every image pose is measured
  by head size against the reference (`pixel_video_poses.prescale_for`) and scaled; ±3% is left alone;
- a size check after processing: a pose whose head is >10% off the reference is reported in `problems`,
  `meta.json` gets `headScale` (the validator warns on it), and `art-src/<story>/qa/<key>_lineup.png` puts
  every pose on one ground line for review;
- poses from an image-to-video clip instead of paintings:
  `"listen": {"clip": "clips/clip2_listen.mp4", "t": [4.0, 6.5]}` (base, edits...; seconds), and in a clip
  with several characters `"figures": 2, "slot": 0` (left to right). Frames are read with
  `pixel_video_poses.from_clip` at the reference scale (the camera push-in Veo adds is undone with `head`)
  into `clips/derived/` (not in git), so they need no `prescale`. A clip that starts mid-stride or
  crouched is scaled by its head (with `head`) instead of its height. A walk or run loop:
  `"walk": {"clip": ..., "t": [1.63, 1.96, 2.30, 2.63], "cycle": true, "fps": 8, "stride": 62}` plays every
  picked frame under the pose's name, `stride` px per cycle (no foot slide).

Hand-made pixel items (`items`):
  { "key": "straw_hat", "raw": "raw_item_straw_hat.png", "size": [26, 16] }
A raw that is already pixel art (no bigger than twice `size`) is only re-locked to the palette at its
own size, keeping every hand-placed pixel; a bigger raw (an AI image) is fitted to `size` with the
sprite pipeline (background removal, cleanup; `"max_colors": 6` merges the shades a tiny item cannot
show, which would only be noise). Registered as `assets.items[key]`.

Story / series palette (`palette_build`):
  "palette": "kasa_jizo", "palette_build": { "n_colors": 64, "chroma_boost": 4.0 }
The palette is built from the story's OWN art (every background, character sheet and item is first
processed without a palette, then `pixel_quality.build_story_palette` picks real colours, the
`#241712` outline always included, plus any `"keep": ["#fbaa8c"]` colours a small but vital feature
needs, e.g. rosy cheeks that would otherwise snap to beige), saved in `palettes_custom.json`, and every
asset is locked to it. Built once (or again with `rebuild_palette=True` / `--rebuild-palette` after new art), so the
saved palette keeps `pixellab_reprocess` byte-identical. `"sprite_max_colors": 32` gives every
character sheet one colour budget (like hand-made sprite ramps: clean clusters, no 1px noise from
near-identical shades); a character's own `max_colors` overrides it. Use `"dither": 0` for its backgrounds:
the palette already has the scene's shades, Bayer dots only add noise.
"""

from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image

import safe_write
from palettes import PALETTES, _custom_names, save_custom_palette
from pixel_extract import extract_object
from pixel_processor import process_pixel_background, process_pixel_sprite, process_sprite_sheet, relock_palette
from provenance import raw_source

SECTIONS = ("backgrounds", "objects", "characters", "items")

BUST_CLIPS = {
    "idle": {"frames": [0] * 11 + [2], "fps": 4},  # a blink every 3 s
    "talk": {"frames": [1, 3, 1, 0], "fps": 8},
}
WALK_CLIPS = {"idle": {"frames": [8] * 11 + [9], "fps": 4}}

REPO_ROOT = Path(__file__).resolve().parent.parent


def _source(manifest_path: Path, raw: Path, **what: Any) -> dict[str, Any]:
    """the provenance source of an asset made from `raw`: this manifest's entry, and how the raw itself was made
    when a generator left a `<raw>.source.json` beside it (pixellab_api)"""
    made = raw_source(raw)
    return {"kind": "art-manifest", "manifest": manifest_path.name, **what, **({"raw_source": made} if made else {})}


def _set_backdrop(story: dict[str, Any], target: str, ref: str) -> bool:
    scene_id, _, choice_id = target.partition("/")
    for sc in story.get("scenes", []):
        if sc.get("id") != scene_id:
            continue
        if not choice_id:
            sc["backdrop"] = ref
            return True
        for ch in (sc.get("minigame") or {}).get("choices", []) or []:
            if ch.get("id") == choice_id:
                ch["backdrop"] = ref
                return True
    return False


def apply_art_manifest(
    manifest_path: str | Path,
    *,
    public_root: str | Path | None = None,
    dry_run: bool = False,
    only: list[str] | None = None,
    rebuild_palette: bool = False,
    palette_override: str | None = None,
    keys: list[str] | None = None,
) -> dict[str, Any]:
    """`only`: sections to run ("backgrounds", "objects", "characters", "items"); default all. Lets
    new character sheets be added without re-running the backgrounds already in the story.
    `keys`: only the entries with these keys (in any section), e.g. the one image a generator just brought.

    `palette_build` in the manifest: the story palette is built first when it does not exist yet
    (or `rebuild_palette=True`). `palette_override` is internal (palette "none" while building).

    Supports both per-story manifests (`"story": "<id>"`) and reusable shared-universe packs
    (`"shared": "<pack-id>"`, written to `web/public/shared/<pack-id>/` with `pack.json`).
    """
    manifest_path = Path(manifest_path).resolve()
    raw_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest = dict(raw_manifest)
    if only:
        unknown = set(only) - set(SECTIONS)
        if unknown:
            raise ValueError(f"only: unknown sections {sorted(unknown)}")
        # objects are cut from the raw backgrounds, so they keep their `backgrounds` specs to read
        manifest = {**manifest, **{sec: [] for sec in SECTIONS if sec not in only}}
        if "objects" in only:
            manifest["_object_sources"] = raw_manifest.get("backgrounds", [])
    if keys:
        known = {e.get("key") for sec in SECTIONS for e in raw_manifest.get(sec, []) or [] if isinstance(e, dict)}
        if set(keys) - known:
            raise ValueError(f"keys: not in the manifest: {sorted(set(keys) - known)}")
        manifest = {**manifest, **{sec: [e for e in manifest.get(sec, []) or [] if e.get("key") in keys] for sec in SECTIONS},
                    "_object_sources": raw_manifest.get("backgrounds", [])}
    shared_id = manifest.get("shared")
    story_id = manifest.get("story") or shared_id
    if not story_id:
        raise ValueError("manifest must declare either 'story' or 'shared'")
    public = Path(public_root) if public_root else REPO_ROOT / "web" / "public"
    if shared_id:
        assets_dir = public / "shared" / shared_id
        url_base = f"/shared/{shared_id}"
        target_json = assets_dir / "pack.json"
        if target_json.exists():
            story = json.loads(target_json.read_text(encoding="utf-8"))
        else:
            story = {"id": shared_id, "assets": {"backgrounds": {}, "sprites": {}, "rigs": {}}}
        for meta_key in ("name", "palette", "voices", "cast"):
            if meta_key in raw_manifest:
                story[meta_key] = raw_manifest[meta_key]
    else:
        story_dir = public / "stories" / story_id
        assets_dir = story_dir / "assets"
        url_base = f"/stories/{story_id}/assets"
        target_json = story_dir / "story.json"
        story = json.loads(target_json.read_text(encoding="utf-8"))
    palette = manifest.get("palette") or story.get("palette") or "jp_story_master"
    problems: list[str] = []
    palette_report = None
    if palette_override:
        palette = palette_override
    elif manifest.get("palette_build") and not dry_run and (rebuild_palette or palette not in PALETTES):
        palette_report = build_manifest_palette(manifest_path, public_root=public)
    elif manifest.get("palette_build") and palette not in PALETTES:
        problems.append(f"palette '{palette}' is not built yet (run without dry_run)")
    if (shared_id or raw_manifest.get("palette")) and not palette_override:
        story["palette"] = palette

    applied: list[dict[str, Any]] = []
    waiting: list[dict[str, str]] = []
    for bg in manifest.get("backgrounds", []):
        key = bg["key"]
        raw = manifest_path.parent / bg["raw"]
        if not raw.exists():
            waiting.append({"key": key, "raw": str(raw.relative_to(REPO_ROOT)) if raw.is_relative_to(REPO_ROOT) else str(raw)})
            continue
        out = assets_dir / f"bg_{key}.png"
        url = f"{url_base}/bg_{key}.png"
        entry: dict[str, Any] = {"key": key, "output": url, "scenes": []}
        if not dry_run:
            out.parent.mkdir(parents=True, exist_ok=True)
            res = process_pixel_background(
                raw,
                out,
                palette_name=palette,
                grid=bg.get("grid", "auto"),
                dither_strength=float(bg.get("dither", 18.0)),
                source=_source(manifest_path, raw, key=key),
            )
            entry["colors"] = res.get("unique_colors") or res.get("colors")
        story.setdefault("assets", {}).setdefault("backgrounds", {})[key] = url
        for target in bg.get("use", []):
            if _set_backdrop(story, target, f"bg:{key}"):
                entry["scenes"].append(target)
            else:
                problems.append(f"{key}: no scene/choice '{target}' in {story_id}")
        applied.append(entry)

    bg_specs = manifest.get("backgrounds", []) or manifest.get("_object_sources", [])
    raw_of = {bg["key"]: manifest_path.parent / bg["raw"] for bg in bg_specs}
    objects: list[dict[str, Any]] = []
    for ob in manifest.get("objects", []):
        key = ob["key"]
        raw = raw_of.get(ob["from"])
        if raw is None or not raw.exists():
            waiting.append({"key": key, "raw": f"(background '{ob['from']}' not available yet)"})
            continue
        raw_w, raw_h = Image.open(raw).size
        sx, sy = 320 / raw_w, 200 / raw_h
        cut = {k: ob[k] for k in ("rect", "polygon", "exclude", "tolerance", "max_gap") if k in ob}
        sprite_raw = manifest_path.parent / f"raw_item_{key}.png"
        clean_key = ob.get("clean", f"{ob['from']}_without_{key}")
        clean_raw = manifest_path.parent / f"raw_bg_{clean_key}.png"
        entry = {"key": key, "item": f"{url_base}/items/{key}.png", "clean": f"bg:{clean_key}", "scenes": []}
        if not dry_run:
            info = extract_object(raw, sprite_raw, part="sprite", record_provenance=False, **cut)
            extract_object(raw, clean_raw, part="clean", inpaint="median", dilate=int(ob.get("dilate", 2)),
                           record_provenance=False, **cut)
            w, h = info["size"]
            tw, th = max(1, round(w * sx)), max(1, round(h * sy))
            item_out = assets_dir / "items" / f"{key}.png"
            item_out.parent.mkdir(parents=True, exist_ok=True)
            process_pixel_sprite(sprite_raw, item_out, target_width=tw, target_height=th, palette_name=palette,
                                 bg_mode="none", align_bottom=False, fit_mode="bbox", grid="none",
                                 cleanup=bool(ob.get("cleanup", False)),
                                 source={"kind": "art-manifest", "manifest": manifest_path.name, "object": key})
            bg_spec = next(b for b in bg_specs if b["key"] == ob["from"])
            process_pixel_background(clean_raw, assets_dir / f"bg_{clean_key}.png", palette_name=palette,
                                     grid=bg_spec.get("grid", "auto"), dither_strength=float(bg_spec.get("dither", 18.0)),
                                     source={"kind": "art-manifest", "manifest": manifest_path.name, "cleaned": key})
            entry["size"] = [tw, th]
            entry["origin"] = [round(info["origin"][0] * sx), round(info["origin"][1] * sy)]
        story.setdefault("assets", {}).setdefault("items", {})[key] = entry["item"]
        story["assets"].setdefault("backgrounds", {})[clean_key] = f"{url_base}/bg_{clean_key}.png"
        for target in ob.get("use", []):
            if _set_backdrop(story, target, f"bg:{clean_key}"):
                entry["scenes"].append(target)
            else:
                problems.append(f"{key}: no scene/choice '{target}' in {story_id}")
        objects.append(entry)

    characters = _apply_characters(
        manifest, manifest_path, story, assets_dir, url_base, public, palette, waiting, problems, dry_run,
        is_shared=bool(shared_id),
    )
    items = _apply_items(manifest, manifest_path, story, assets_dir, url_base, palette, waiting, dry_run)

    if (applied or objects or characters or items or (shared_id and not target_json.exists())) and not dry_run:
        target_json.parent.mkdir(parents=True, exist_ok=True)
        with safe_write.locked(target_json):  # never half a file, never a temp file shared with タヌ Studio's save
            safe_write.atomic_write_text(target_json, json.dumps(story, ensure_ascii=False, indent=2) + "\n")
    out_key = "shared" if shared_id else "story"
    result = {out_key: story_id, "palette": palette, "applied": applied, "objects": objects, "characters": characters,
              "items": items, "waiting_for_art": waiting, "problems": problems, "dry_run": dry_run}
    if palette_report:
        result["palette_built"] = palette_report
    return result


def _apply_pose_sheet(
    ch: dict[str, Any],
    manifest: dict[str, Any],
    manifest_path: Path,
    assets: dict[str, Any],
    assets_dir: Path,
    url_base: str,
    palette: str,
    waiting: list[dict[str, str]],
    problems: list[str],
    dry_run: bool,
) -> dict[str, Any] | None:
    """Key poses of one character: `poses: {name: [base raw, edit raws...]}` -> one sprite sheet."""
    from pixel_pose import process_pose_sheet

    key = ch["key"]
    base_dir = manifest_path.parent
    spec = ch.get("poses") or {}
    clip_specs = {n: v for n, v in spec.items() if isinstance(v, dict)}
    poses: dict[str, list[Path]] = {name: [base_dir / r for r in (raws if isinstance(raws, list) else [raws])]
                                    for name, raws in spec.items() if name not in clip_specs}
    if not spec or not ch.get("pixel_pitch"):
        problems.append(f"{key}: a 'poses' sheet needs `poses` {{name: [base, edits...]}} and one `pixel_pitch`")
        return None
    ref = base_dir / ch["ref"] if ch.get("ref") else None
    wants_auto = ch.get("prescale") == "auto" or (isinstance(ch.get("prescale"), dict) and ch["prescale"].get("auto") is True)
    if (clip_specs or wants_auto) and not ref:
        problems.append(f"{key}: clip poses and `prescale: auto` need `ref` (the reference painting) and `head`")
        return None
    missing = [p for ps in poses.values() for p in ps if not p.exists()]
    missing += [base_dir / c["clip"] for c in clip_specs.values() if not (base_dir / c["clip"]).exists()]
    if ref and not ref.exists():
        missing.append(ref)
    if missing:
        for p in missing:
            waiting.append({"key": key, "raw": str(p.relative_to(REPO_ROOT)) if p.is_relative_to(REPO_ROOT) else str(p)})
        return None
    url = f"{url_base}/sprites/{key}/meta.json"
    entry: dict[str, Any] = {"key": key, "kind": "poses", "sprite": url, "poses": list(spec)}
    if not dry_run:
        budget = ch.get("max_colors", (manifest.get("palette_build") or {}).get(
            "sprite_max_colors", manifest.get("sprite_max_colors", 0)))
        try:
            clip_raws = _poses_from_clips(ch, clip_specs, base_dir, ref) if clip_specs else {}
            poses = {n: clip_raws[n] if n in clip_raws else poses[n] for n in spec}  # the order of art.json
            prescale = _resolve_prescale(ch, poses, set(clip_raws), ref, entry)
            res = process_pose_sheet(
                next(iter(poses.values()))[0], assets_dir / "sprites" / key,
                poses={n: [str(p) for p in ps] for n, ps in poses.items()},
                pixel_pitch=float(ch["pixel_pitch"]), palette_name=palette,
                bg_mode=ch.get("bg_mode", "chroma_green"), max_colors=int(budget), fps=float(ch.get("fps", 4)),
                facing=ch.get("facing", "right"), keep_lines=float(ch.get("keep_lines", 0.3)),
                prescale=prescale,
                source={"kind": "art-manifest", "manifest": manifest_path.name, "character": key,
                        **({"clips": {n: clip_specs[n] for n in clip_raws}} if clip_raws else {})},
            )
        except ValueError as err:
            problems.append(f"{key}: {err}")
            return None
        entry["frame"] = res["frame"]
        _cycle_clips(assets_dir / "sprites" / key / "meta.json", clip_specs)
        if ref and ch.get("head"):
            _size_check(ch, poses, prescale, ref, assets_dir / "sprites" / key, base_dir, entry, problems)
    assets.setdefault("sprites", {})[key] = url
    return entry


def _poses_from_clips(ch: dict[str, Any], clip_specs: dict[str, dict[str, Any]], base_dir: Path,
                      ref: Path) -> dict[str, list[Path]]:
    """Clip poses -> raws at the reference scale in `clips/derived/` (one from_clip call per clip)."""
    from PIL import Image as _Image

    from pixel_video_poses import feet, from_clip, key_figures

    src = _Image.open(ref).convert("RGB")
    if ch.get("ref_crop"):
        src = src.crop(tuple(ch["ref_crop"]))
    ref_height = feet(key_figures(src)[0])[3]  # the scale pixel_pitch is measured on
    out_dir = base_dir / "clips" / "derived"
    by_clip: dict[tuple[str, int, int], dict[str, list[float]]] = {}
    for name, c in clip_specs.items():
        k = (c["clip"], int(c.get("figures", 1)), int(c.get("slot", 0)))
        by_clip.setdefault(k, {})[f"s{k[2]}:{name}"] = [float(t) for t in c["t"]]
    raws: dict[str, list[Path]] = {}
    for (clip, n, slot), picks in by_clip.items():
        height = _clip_rest_height(base_dir / clip, n, slot, ch, ref, ref_height)
        cast = [{"name": f"s{i}", "ref_height": height if i == slot else 1.0,
                 "master": str(ref) if i == slot else None, "head": ch.get("head") if i == slot else None,
                 "prefix": f"{ch['key']}_"} for i in range(n)]
        res = from_clip(base_dir / clip, out_dir, picks, cast=cast)
        if res.get("warnings"):
            raise ValueError(f"clip {clip}: {'; '.join(res['warnings'])}")
        for pick, files in res["files"].items():
            raws[pick.split(":", 1)[1]] = [Path(f) for f in files]
    return raws


def _clip_rest_height(clip: Path, n: int, slot: int, ch: dict[str, Any], ref: Path, ref_height: float) -> float:
    """How tall the clip's first frame (the rest the clip is scaled on) stands at the reference scale.

    A clip that starts standing as in the reference: `ref_height`. One that starts mid-stride, crouched or
    holding a prop (its input was a pose, not the reference) is not as tall as the reference; with a `head`
    colour, its head is matched to the reference's instead when the two scales disagree by more than 5%."""
    if not ch.get("head"):
        return ref_height
    import tempfile

    from pixel_video_poses import _frames, feet, head_size, key_figures, reference_head

    with tempfile.TemporaryDirectory(prefix="rest_") as td:
        figs = key_figures(_frames(clip, [0.0], Path(td))[0], count=n)
    if len(figs) <= slot:
        return ref_height
    fig = figs[slot]
    rest_h, hs = feet(fig)[3], head_size(fig, ch["head"])
    if not hs:
        return ref_height
    by_head = rest_h * reference_head(ref, ref_height, ch["head"], crop=ch.get("ref_crop")) / hs
    return by_head if abs(by_head / ref_height - 1.0) > 0.05 else ref_height


def _cycle_clips(meta_path: Path, clip_specs: dict[str, dict[str, Any]]) -> None:
    """A clip pose with `"cycle": true` (a walk, a run: every picked frame is one step of a loop) plays all
    its frames under its own name, at `fps` (default 8), with `stride` px per cycle so the feet stay
    planted while the person moves (`stridePx`, web/src/engine/spriteAnimator.ts)."""
    cyc = {n: c for n, c in clip_specs.items() if c.get("cycle")}
    if not cyc or not meta_path.exists():
        return
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    for name, c in cyc.items():
        frames = (meta.get("poses") or {}).get(name)
        if not frames:
            continue
        clip = {"frames": list(frames), "fps": float(c.get("fps", 8)), "loop": True}
        if c.get("stride"):
            clip["stridePx"] = float(c["stride"])
        meta["clips"][name] = clip
    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


def _resolve_prescale(ch: dict[str, Any], poses: dict[str, list[Path]], from_clips: set[str], ref: Path | None,
                      entry: dict[str, Any]) -> dict[str, float]:
    """art.json `prescale`: a dict of factors, or "auto" / {"auto": true, ...overrides} measured by head size."""
    spec = ch.get("prescale") or {}
    auto = spec == "auto" or (isinstance(spec, dict) and spec.get("auto") is True)
    manual = {k: float(v) for k, v in spec.items() if k != "auto"} if isinstance(spec, dict) else {}
    if not auto:
        return manual
    from pixel_video_poses import prescale_for

    if not ch.get("head"):
        raise ValueError("`prescale: auto` needs `head` (the face-skin colour of the reference)")
    painted = [n for n in poses if n not in from_clips and n not in manual]
    factors = prescale_for([poses[n][0] for n in painted], ref, ch["head"], crop=ch.get("ref_crop"))
    measured = {n: f for n, f in zip(painted, factors.values()) if f == f and abs(f - 1.0) > 0.03}
    entry["prescale"] = {**measured, **manual}
    return entry["prescale"]


def _size_check(ch: dict[str, Any], poses: dict[str, list[Path]], prescale: dict[str, float], ref: Path,
                sheet_dir: Path, base_dir: Path, entry: dict[str, Any], problems: list[str]) -> None:
    """Head of every pose (after prescale) against the reference: `headScale` in meta.json, a problem
    above 10%, and a lineup picture of every pose on one ground line in `art-src/<story>/qa/`."""
    from PIL import Image as _Image
    from PIL import ImageDraw

    from pixel_video_poses import head_size, key_figures, reference_head

    ref_head = reference_head(ref, 1.0, ch["head"], crop=ch.get("ref_crop"))
    src = _Image.open(ref).convert("RGB")
    if ch.get("ref_crop"):
        src = src.crop(tuple(ch["ref_crop"]))
    from pixel_video_poses import feet

    ref_head *= feet(key_figures(src)[0])[3]
    scales: dict[str, float] = {}
    for name, raws in poses.items():
        hs = head_size(key_figures(_Image.open(raws[0]).convert("RGB"))[0], ch["head"])
        if hs:
            scales[name] = round(hs * float(prescale.get(name, 1.0)) / ref_head, 3)
    entry["headScale"] = scales
    for name, r in scales.items():
        if abs(r - 1.0) > 0.10:
            problems.append(f"{ch['key']}: pose '{name}' has a head {r:.2f}x the reference "
                            "(prescale it, or use prescale: auto)")
    meta_path = sheet_dir / "meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    meta["headScale"] = scales
    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    # lineup: the base frame of every pose on one ground line, 3x, labelled with its head scale
    cells = [(n, _Image.open(sheet_dir / meta["frames"][idx[0]]).convert("RGBA")) for n, idx in meta["poses"].items()]
    cells = [(n, im.crop(im.getbbox())) for n, im in cells if im.getbbox()]
    if not cells:
        return
    k = 3
    w = sum(im.width * k + 8 for _, im in cells) + 8
    h = max(im.height for _, im in cells) * k + 34
    sheet = _Image.new("RGB", (w, h), (250, 246, 238))
    d = ImageDraw.Draw(sheet)
    x = 8
    for n, im in cells:
        big = im.resize((im.width * k, im.height * k), _Image.NEAREST)
        sheet.paste(big, (x, h - 6 - big.height), big)
        d.text((x, 4), f"{n} {scales.get(n, 0):.2f}", fill=(200, 0, 0) if abs(scales.get(n, 1) - 1) > 0.1 else (0, 0, 0))
        x += big.width + 8
    d.line([(0, h - 6), (w, h - 6)], fill=(200, 0, 0))
    qa = base_dir / "qa"
    qa.mkdir(exist_ok=True)
    sheet.save(qa / f"{ch['key']}_lineup.png")
    entry["lineup"] = str((qa / f"{ch['key']}_lineup.png").relative_to(REPO_ROOT)) if qa.is_relative_to(REPO_ROOT) else str(qa)


def _apply_items(
    manifest: dict[str, Any],
    manifest_path: Path,
    story: dict[str, Any],
    assets_dir: Path,
    url_base: str,
    palette: str,
    waiting: list[dict[str, str]],
    dry_run: bool,
) -> list[dict[str, Any]]:
    """Hand-made pixel items: re-lock at native size, or fit a bigger raw to `size`."""
    done: list[dict[str, Any]] = []
    for it in manifest.get("items", []):
        key = it["key"]
        raw = manifest_path.parent / it["raw"]
        if not raw.exists():
            waiting.append({"key": key, "raw": str(raw.relative_to(REPO_ROOT)) if raw.is_relative_to(REPO_ROOT) else str(raw)})
            continue
        out = assets_dir / "items" / f"{key}.png"
        url = f"{url_base}/items/{key}.png"
        if not dry_run:
            out.parent.mkdir(parents=True, exist_ok=True)
            size = it.get("size")
            with Image.open(raw) as im:
                native = im.size
            # already pixel art (no bigger than twice the nominal size): keep every hand-placed pixel
            if not size or (native[0] <= 2 * int(size[0]) and native[1] <= 2 * int(size[1])):
                relock_palette(raw, out, palette_name=palette, source=_source(manifest_path, raw, item=key))
            else:
                process_pixel_sprite(raw, out, target_width=int(size[0]), target_height=int(size[1]),
                                     palette_name=palette, bg_mode=it.get("bg_mode", "auto"),
                                     grid=it.get("grid", "auto"), cleanup=bool(it.get("cleanup", True)),
                                     max_colors=int(it.get("max_colors", 0)),
                                     source=_source(manifest_path, raw, item=key))
        story.setdefault("assets", {}).setdefault("items", {})[key] = url
        done.append({"key": key, "item": url})
    return done


def build_manifest_palette(manifest_path: str | Path, *, public_root: str | Path | None = None) -> dict[str, Any]:
    """Build and save the story/series palette declared by `palette` + `palette_build`.

    Every asset of the manifest is processed WITHOUT a palette into a temporary copy of the story,
    exactly as it will be processed for real (crop, 320x200, depixelize, fit, cleanup), and the
    palette is picked from those true-colour results, so it holds the colours that matter at the
    final size (not the millions of anti-aliased colours of the raw images).
    """
    from pixel_quality import build_story_palette

    manifest_path = Path(manifest_path).resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    spec = manifest.get("palette_build") or {}
    name = manifest.get("palette")
    if not name or (name in PALETTES and name not in _custom_names()):
        raise ValueError("palette_build needs a NEW palette name in 'palette' (not a built-in palette)")
    public = Path(public_root) if public_root else REPO_ROOT / "web" / "public"
    shared_id = manifest.get("shared")
    story_id = manifest.get("story") or shared_id
    rel = Path("shared") / shared_id if shared_id else Path("stories") / story_id
    with tempfile.TemporaryDirectory(prefix="palette_build_") as tmp:
        tmp_public = Path(tmp)
        if (public / rel).is_dir():
            shutil.copytree(public / rel, tmp_public / rel, ignore=shutil.ignore_patterns("audio", "*.mp3", "*.wav"))
        apply_art_manifest(manifest_path, public_root=tmp_public, palette_override="none")
        assets_dir = tmp_public / rel if shared_id else tmp_public / rel / "assets"
        bg_keys = [b["key"] for b in manifest.get("backgrounds", [])]
        bg_keys += [o.get("clean", f"{o['from']}_without_{o['key']}") for o in manifest.get("objects", [])]
        groups = {
            "backgrounds": [assets_dir / f"bg_{k}.png" for k in bg_keys],
            "characters": [assets_dir / "sprites" / c["key"] / "spritesheet.png" for c in manifest.get("characters", [])],
            "items": [assets_dir / "items" / f"{i['key']}.png" for i in manifest.get("items", []) + manifest.get("objects", [])],
        }
        groups = {g: [p for p in ps if p.exists()] for g, ps in groups.items()}
        colors = build_story_palette(
            groups,
            int(spec.get("n_colors", 64)),
            keep=[spec.get("outline", "#241712"), *spec.get("keep", [])],
            group_weights=spec.get("group_weights"),
            chroma_boost=float(spec.get("chroma_boost", 4.0)),
        )
    save_custom_palette(
        name,
        colors,
        f"Palette of '{story_id}': {len(colors)} real colours picked from its own processed art "
        "(art_manifest palette_build; rebuild with --rebuild-palette after new art).",
    )
    return {"palette": name, "colors": len(colors), "sources": {g: len(ps) for g, ps in groups.items()}}


def _apply_characters(
    manifest: dict[str, Any],
    manifest_path: Path,
    story: dict[str, Any],
    assets_dir: Path,
    url_base: str,
    public: Path,
    palette: str,
    waiting: list[dict[str, str]],
    problems: list[str],
    dry_run: bool,
    *,
    is_shared: bool = False,
) -> list[dict[str, Any]]:
    from pixel_rig import build_rig

    assets = story.setdefault("assets", {})
    done: list[dict[str, Any]] = []
    for ch in manifest.get("characters", []):
        key, kind = ch["key"], ch.get("kind", "bust")
        if kind not in ("bust", "walk", "poses", "frames"):
            problems.append(f"{key}: kind must be 'bust', 'walk', 'poses' or 'frames'")
            continue
        if kind == "poses":
            pose_entry = _apply_pose_sheet(ch, manifest, manifest_path, assets, assets_dir, url_base, palette,
                                           waiting, problems, dry_run)
            if pose_entry:
                done.append(pose_entry)
            continue
        raw = manifest_path.parent / ch["raw"]
        portrait_url = (assets.get("portraits") or {}).get(key)
        if kind == "bust" and not portrait_url and not is_shared and not ch.get("frame"):
            problems.append(f"{key}: a bust sheet animates a portrait; '{key}' is not in assets.portraits")
            continue
        if not raw.exists():
            waiting.append({"key": key, "raw": str(raw.relative_to(REPO_ROOT)) if raw.is_relative_to(REPO_ROOT) else str(raw)})
            continue
        out = assets_dir / "sprites" / key
        url = f"{url_base}/sprites/{key}/meta.json"
        entry: dict[str, Any] = {"key": key, "kind": kind, "sprite": url}
        source = _source(manifest_path, raw, character=key)
        common = dict(palette_name=palette, bg_mode=ch.get("bg_mode", "chroma_green"), cleanup=True,
                      split="gaps", source=source,
                      max_colors=int(ch.get("max_colors", (manifest.get("palette_build") or {}).get(
                          "sprite_max_colors", manifest.get("sprite_max_colors", 0)))))
        try:
            if kind == "bust":
                if ch.get("frame"):
                    pw, ph = int(ch["frame"][0]), int(ch["frame"][1])
                elif portrait_url:
                    pw, ph = Image.open(public / portrait_url.lstrip("/")).size
                else:
                    pw, ph = 96, 96
                if not dry_run:
                    process_sprite_sheet(raw, out, cols=int(ch.get("frames", 4)), frame_width=pw, frame_height=ph,
                                         registration=ch.get("registration", "bust"), grid=ch.get("grid", "auto"),
                                         lock_expressions=bool(ch.get("lock_expressions", True)),
                                         expression_region=ch.get("expression_region"),
                                         frame_regions=ch.get("frame_regions"),
                                         padding=int(ch.get("padding", 0)),
                                         clips=ch.get("clips", BUST_CLIPS), fps=8, **common)
                assets.setdefault("sprites", {})[key] = url
                if ch.get("rig", True) is False:
                    if key in (assets.get("rigs") or {}):
                        del assets["rigs"][key]
                else:
                    try:
                        if not dry_run:
                            build_rig(out, neck_row=ch.get("neck_row"))
                        assets.setdefault("rigs", {})[key] = f"{url_base}/sprites/{key}/rig/rig.json"
                        entry["rig"] = assets["rigs"][key]
                    except ValueError as err:  # no clear neck: the sprite still talks and blinks
                        problems.append(f"{key}: no rig ({err}); the sheet animates without nodding")
            elif kind == "frames":
                n, (fw, fh) = int(ch.get("frames", 4)), ch.get("frame", [64, 64])
                clip, fps = str(ch.get("clip", "loop")), float(ch.get("fps", 8))
                clips = ch.get("clips") or {clip: {"frames": list(range(n)), "fps": fps}, "idle": {"frames": [0], "fps": 1}}
                if not dry_run:
                    process_sprite_sheet(raw, out, cols=n, frame_width=int(fw), frame_height=int(fh),
                                         registration=ch.get("registration", "cell"), grid="none",
                                         pixel_pitch=float(ch.get("pixel_pitch", 1)), clips=clips, fps=fps,
                                         **{**common, "bg_mode": ch.get("bg_mode", "auto"),
                                            "cleanup": bool(ch.get("cleanup", False)), "split": "grid"})
                assets.setdefault("sprites", {})[key] = url
            else:
                fw, fh = ch.get("frame", [40, 64])
                clips = {"walk": {"frames": list(range(8)), "fps": 10, "stridePx": float(ch.get("stride", 28))}, **WALK_CLIPS}
                if not dry_run:
                    process_sprite_sheet(raw, out, cols=int(ch.get("frames", 10)), frame_width=int(fw), frame_height=int(fh),
                                         registration="centroid", facing=ch.get("facing", "right"),
                                         pixel_pitch=float(ch.get("pixel_pitch", 0)), grid="none",
                                         clips=ch.get("clips", clips), fps=10, **common)
                assets.setdefault("sprites", {})[key] = url
        except ValueError as err:
            problems.append(f"{key}: {err}")
            continue
        done.append(entry)
    return done


if __name__ == "__main__":
    # uv run python art_manifest.py ../art-src/<story>/art.json [--only characters] [--keys a,b] [--dry-run] [--rebuild-palette]
    import sys

    sections = sys.argv[sys.argv.index("--only") + 1].split(",") if "--only" in sys.argv else None
    picked = sys.argv[sys.argv.index("--keys") + 1].split(",") if "--keys" in sys.argv else None
    print(json.dumps(apply_art_manifest(sys.argv[1], dry_run="--dry-run" in sys.argv, only=sections,
                                        rebuild_palette="--rebuild-palette" in sys.argv, keys=picked),
                     ensure_ascii=False, indent=2))
