"""PixelLab (pixellab.ai) as an OPTIONAL source of raw pixel art — the free route stays the default.

The Mini-PixelLab tools of this server clean up images made elsewhere; this module asks PixelLab's API for the image
itself, then hands it to the same pipeline as any raw:

    PixelLab API ──▶ art-src/<story>/pixellab/<key>.png   (the raw, as PixelLab sent it)
                     art-src/<story>/pixellab/<key>.source.json   (what made it: endpoint, prompt, seed, cost, sha
                                                                   of every image sent — never the images)
                 ──▶ art-src/<story>/art.json  (an `items` entry, or `characters` kind `frames` for an animation)
                 ──▶ apply_art_manifest(keys=[key])  → palette locked to the story's palette, provenance.json with
                     the raw's sha AND its source record (`raw_source`), `assets.items` / `assets.sprites` of the story

so `pixellab_reprocess` rebuilds the asset byte for byte from the raw (no second paid call), and the asset's record
says it came from PixelLab with which prompt and seed.

The story's palette goes to PixelLab as `color_image` (a swatch of its colours: "forced color palette"), so the image
arrives in the story's colours and the lock only snaps them exactly.

API: v1, as the official Python SDK `pixellab` 1.0.5 sends it (https://pypi.org/project/pixellab/): POST
{base}/generate-image-pixflux (text → image), /generate-image-bitforge (the same with a style image), /animate-with-text
(frames from a reference image + an action), /rotate (a turned view), GET /balance; `Authorization: Bearer <secret>`;
images as {"type": "base64", "base64": …, "format": "png"}; answers {"image" | "images", "usage": {"usd"}}; 401 / 422 /
400 carry {"detail"}. Environment: PIXELLAB_SECRET (the SDK's name), PIXELLAB_BASE_URL, PIXELLAB_TIMEOUT (s).
Tested against a stand-in server with that contract (tests/test_pixellab_api.py), not against the paid API.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import secrets
import socket
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image

import safe_write
from palettes import PALETTES

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASE_URL = "https://api.pixellab.ai/v1"
SDK_SHAPE = "pixellab-python 1.0.5"  # the request shapes this client sends
KEY_RE = re.compile(r"^[a-z0-9][a-z0-9_]{0,47}$")
SOURCE_SIDECAR = ".source.json"  # provenance.raw_source reads it

VIEWS = ("side", "low top-down", "high top-down")
DIRECTIONS = ("south", "south-east", "east", "north-east", "north", "north-west", "west", "south-west")
OUTLINES = ("single color black outline", "single color outline", "selective outline", "lineless")
SHADINGS = ("flat shading", "basic shading", "medium shading", "detailed shading", "highly detailed shading")
DETAILS = ("low detail", "medium detail", "highly detailed")


class PixelLabError(Exception):
    """a request PixelLab refused or could not answer, a missing key, a bad argument: the message says which"""


# ------------------------------------------------------------------------------------------------- the HTTP client
def _config() -> tuple[str, str, float]:
    secret = os.environ.get("PIXELLAB_SECRET", "").strip()
    if not secret:
        raise PixelLabError(
            "PIXELLAB_SECRET is not set. PixelLab is optional and paid (pixellab.ai → API key): put the key in the "
            "server's env (.mcp.json). The free route: make the image anywhere, drop it in art-src/<story>/ and run "
            "pixellab_apply_art_manifest.")
    base = (os.environ.get("PIXELLAB_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
    if not base.startswith(("https://", "http://")):
        raise PixelLabError(f"PIXELLAB_BASE_URL must be http(s): {base!r}")
    try:
        timeout = float(os.environ.get("PIXELLAB_TIMEOUT", "180"))
    except ValueError:
        timeout = 180.0
    return secret, base, timeout


def _call(method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
    secret, base, timeout = _config()
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(f"{base}/{path}", data=data, method=method,
                                 headers={"Authorization": f"Bearer {secret}", "Accept": "application/json",
                                          **({"Content-Type": "application/json"} if data else {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as err:
        text = err.read().decode("utf-8", "replace")
        try:
            detail = json.loads(text).get("detail", text)
        except (ValueError, AttributeError):
            detail = text
        if not isinstance(detail, str):
            detail = json.dumps(detail, ensure_ascii=False)
        hint = {401: " (the key: PIXELLAB_SECRET)", 402: " (credits: pixellab.ai)", 429: " (too many requests: wait)"}
        raise PixelLabError(f"PixelLab {path}: HTTP {err.code}{hint.get(err.code, '')}: {detail[:600]}") from None
    except (urllib.error.URLError, socket.timeout, TimeoutError, ConnectionError) as err:
        reason = getattr(err, "reason", err)
        raise PixelLabError(f"PixelLab {path}: no answer from {base} ({reason})") from None
    try:
        return json.loads(raw)
    except ValueError:
        raise PixelLabError(f"PixelLab {path}: the answer is not JSON ({raw[:120]!r})") from None


def balance() -> dict[str, Any]:
    """the account's credit (USD) — a cheap check that the key works"""
    res = _call("GET", "balance")
    return {"usd": res.get("usd"), "type": res.get("type", "usd")}


# ------------------------------------------------------------------------------------------------------- images
def _b64(img: Image.Image) -> dict[str, str]:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return {"type": "base64", "base64": base64.b64encode(buf.getvalue()).decode("ascii"), "format": "png"}


def _sha(img_json: dict[str, str] | None) -> str | None:
    return hashlib.sha256(base64.b64decode(img_json["base64"])).hexdigest()[:16] if img_json else None


def _decode(img_json: Any, what: str) -> Image.Image:
    if not isinstance(img_json, dict) or not isinstance(img_json.get("base64"), str):
        raise PixelLabError(f"PixelLab {what}: no image in the answer")
    try:
        im = Image.open(io.BytesIO(base64.b64decode(img_json["base64"])))
        im.load()
    except (ValueError, OSError) as err:
        raise PixelLabError(f"PixelLab {what}: the image does not decode ({err})") from None
    return im.convert("RGBA")


def palette_swatch(palette: str) -> Image.Image:
    """the palette as an image for `color_image` (PixelLab: "forced color palette"): every colour a 4×4 block, 8 a row"""
    info = PALETTES.get(palette)
    if not info:
        raise PixelLabError(f"no palette {palette!r} (pixellab_list_palettes)")
    colours = list(info["colors"])  # type: ignore[arg-type]
    cols = min(8, len(colours))
    rows = -(-len(colours) // cols)
    img = Image.new("RGB", (cols * 4, rows * 4), colours[0])
    for i, hex_ in enumerate(colours):
        x, y = (i % cols) * 4, (i // cols) * 4
        img.paste(Image.new("RGB", (4, 4), hex_), (x, y))
    return img


def _choice(name: str, value: str, allowed: tuple[str, ...]) -> str | None:
    if not value:
        return None
    if value not in allowed:
        raise PixelLabError(f"{name} {value!r}: one of {', '.join(allowed)}")
    return value


def _size(width: int, height: int) -> dict[str, int]:
    w, h = int(width), int(height)
    if w < 8 or h < 8 or w > 512 or h > 512:
        raise PixelLabError(f"size {w}×{h}: 8…512 a side (PixelLab answers with its own limits per endpoint)")
    return {"width": w, "height": h}


def _seed(seed: int) -> int:
    # 0 asks PixelLab for a random one; a seed picked here is written down, so the request can be sent again
    return int(seed) if int(seed) > 0 else secrets.randbelow(2**31 - 2) + 1


def _open(path: str | Path, what: str) -> Image.Image:
    p = Path(path)
    p = p if p.is_absolute() else REPO_ROOT / p
    if not p.is_file():
        raise PixelLabError(f"{what}: no file {path}")
    with Image.open(p) as im:
        return im.convert("RGBA")


def generate_image(description: str, width: int, height: int, *, style_image: str = "", palette: str = "",
                   no_background: bool = True, view: str = "", direction: str = "", outline: str = "",
                   shading: str = "", detail: str = "", negative: str = "", seed: int = 0,
                   text_guidance_scale: float = 0.0, style_strength: float = 0.0) -> tuple[Image.Image, dict[str, Any]]:
    """text → one image: pixflux, or bitforge when a `style_image` (an existing sprite of the story) sets the style.
    Returns the image and the request record (no image data: shas)."""
    if not description.strip():
        raise PixelLabError("description: what to draw, in English (PixelLab's prompts are English)")
    color = _b64(palette_swatch(palette)) if palette else None
    style = _b64(_open(style_image, "style_image")) if style_image else None
    endpoint = "generate-image-bitforge" if style else "generate-image-pixflux"
    body: dict[str, Any] = {
        "description": description.strip(),
        "image_size": _size(width, height),
        "negative_description": negative,
        "text_guidance_scale": float(text_guidance_scale or (3.0 if style else 8.0)),
        "outline": _choice("outline", outline, OUTLINES),
        "shading": _choice("shading", shading, SHADINGS),
        "detail": _choice("detail", detail, DETAILS),
        "view": _choice("view", view, VIEWS),
        "direction": _choice("direction", direction, DIRECTIONS),
        "isometric": False,
        "no_background": bool(no_background),
        "coverage_percentage": None,
        "init_image": None,
        "init_image_strength": 300,
        "color_image": color,
        "seed": _seed(seed),
    }
    if style:
        body.update({"extra_guidance_scale": 3.0, "skeleton_guidance_scale": 1.0, "style_strength": float(style_strength),
                     "oblique_projection": False, "style_image": style, "inpainting_image": None, "mask_image": None,
                     "skeleton_keypoints": None})
    res = _call("POST", endpoint, body)
    img = _decode(res.get("image"), endpoint)
    return img, _record(endpoint, body, res, {"color_image": f"palette:{palette}" if palette else None,
                                              "style_image": style_image or None})


def animate(reference_image: str, action: str, *, description: str = "", n_frames: int = 4, width: int = 64,
            height: int = 64, view: str = "side", direction: str = "east", palette: str = "", negative: str = "",
            seed: int = 0) -> tuple[list[Image.Image], dict[str, Any]]:
    """a reference image (the character) + an action ("walk", "wave") → n frames (animate-with-text)"""
    if not action.strip():
        raise PixelLabError("action: what the character does, e.g. 'walk' or 'wave'")
    n = int(n_frames)
    if not 1 <= n <= 20:
        raise PixelLabError("n_frames: 1…20")
    ref = _b64(_open(reference_image, "reference_image"))
    body: dict[str, Any] = {
        "image_size": _size(width, height),
        "description": description.strip() or action.strip(),
        "action": action.strip(),
        "negative_description": negative or None,
        "text_guidance_scale": 7.5,
        "image_guidance_scale": 1.5,
        "n_frames": n,
        "start_frame_index": 0,
        "view": _choice("view", view, VIEWS) or "side",
        "direction": _choice("direction", direction, DIRECTIONS) or "east",
        "reference_image": ref,
        "init_images": None,
        "init_image_strength": 300,
        "inpainting_images": [None] * 4,  # as the SDK sends it
        "mask_images": None,
        "color_image": _b64(palette_swatch(palette)) if palette else None,
        "seed": _seed(seed),
    }
    res = _call("POST", "animate-with-text", body)
    frames = res.get("images")
    if not isinstance(frames, list) or not frames:
        raise PixelLabError("PixelLab animate-with-text: no frames in the answer")
    imgs = [_decode(f, "animate-with-text") for f in frames]
    return imgs, _record("animate-with-text", body, res, {"reference_image": reference_image,
                                                          "color_image": f"palette:{palette}" if palette else None})


def _record(endpoint: str, body: dict[str, Any], res: dict[str, Any], sources: dict[str, Any]) -> dict[str, Any]:
    """the request as sent, images replaced by their sha (and where they came from), + the answer's cost"""
    request: dict[str, Any] = {}
    for k, v in body.items():
        if isinstance(v, dict) and v.get("type") == "base64":
            request[k] = {"sha": _sha(v), "from": sources.get(k)}
        elif isinstance(v, list) and any(isinstance(x, dict) and x.get("type") == "base64" for x in v):
            request[k] = [{"sha": _sha(x)} if isinstance(x, dict) else x for x in v]
        else:
            request[k] = v
    usage = res.get("usage") if isinstance(res.get("usage"), dict) else {}
    return {"generator": "pixellab", "api": "v1", "endpoint": endpoint, "client": SDK_SHAPE,
            "description": body.get("description"), **({"action": body["action"]} if "action" in body else {}),
            "seed": body.get("seed"), "request": request, "usage": {"usd": usage.get("usd")},
            "at": datetime.now(timezone.utc).replace(microsecond=0).isoformat()}


# --------------------------------------------------------------------------- into the story, through art.json
def _art_paths(story: str, key: str, art_root: Path | None) -> tuple[Path, Path, Path]:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", story or ""):
        raise PixelLabError(f"story {story!r}: a lesson id (web/public/stories/<id>)")
    if not KEY_RE.fullmatch(key or ""):
        raise PixelLabError(f"key {key!r}: lowercase letters, digits, _ (the asset's name in the story)")
    base = (art_root or REPO_ROOT / "art-src") / story
    raw = base / "pixellab" / f"{key}.png"
    return base / "art.json", raw, raw.with_suffix(SOURCE_SIDECAR)


def _story_palette(story: str, art_json: Path, public_root: Path | None) -> str:
    if art_json.is_file():
        pal = json.loads(art_json.read_text(encoding="utf-8")).get("palette")
        if pal:
            return str(pal)
    sj = (public_root or REPO_ROOT / "web" / "public") / "stories" / story / "story.json"
    if not sj.is_file():
        raise PixelLabError(f"story {story!r}: no {sj}")
    return str(json.loads(sj.read_text(encoding="utf-8")).get("palette") or "jp_story_master")


def _free(raw: Path, replace: bool) -> None:
    """BEFORE the paid call: a raw is never overwritten by accident (it may be in git)"""
    if raw.exists() and not replace:
        raise PixelLabError(f"{raw.relative_to(REPO_ROOT) if raw.is_relative_to(REPO_ROOT) else raw} exists "
                            "(a raw may be in git): another key, or replace=True")


def _save_raw(raw: Path, side: Path, images: list[Image.Image], record: dict[str, Any], replace: bool) -> list[int]:
    _free(raw, replace)
    w, h = images[0].size
    strip = Image.new("RGBA", (w * len(images), h), (0, 0, 0, 0))
    for i, im in enumerate(images):
        strip.paste(im.resize((w, h), Image.Resampling.NEAREST) if im.size != (w, h) else im, (i * w, 0))
    raw.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    strip.save(buf, format="PNG")
    tmp = raw.with_name(f".{raw.name}.{os.getpid()}.tmp")
    tmp.write_bytes(buf.getvalue())
    os.replace(tmp, raw)
    record = {**record, "raw": raw.name, "raw_sha": hashlib.sha256(buf.getvalue()).hexdigest()[:16],
              "frames": len(images), "frame": [w, h]}
    safe_write.atomic_write_text(side, json.dumps(record, ensure_ascii=False, indent=2) + "\n")
    return [w, h]


def _register(art_json: Path, story: str, section: str, entry: dict[str, Any]) -> None:
    with safe_write.locked(art_json):
        text = art_json.read_text(encoding="utf-8") if art_json.is_file() else ""
        data = json.loads(text) if text else {"story": story}
        if data.get("story") not in (None, story):
            raise PixelLabError(f"{art_json}: is the manifest of {data.get('story')!r}, not {story!r}")
        taken = {e.get("key") for sec in ("backgrounds", "objects", "characters", "items") if sec != section
                 for e in data.get(sec, []) or []}
        if entry["key"] in taken:
            raise PixelLabError(f"key {entry['key']!r} is already another kind of art in {art_json.name}")
        rows = [e for e in data.get(section, []) or [] if e.get("key") != entry["key"]]
        data[section] = [*rows, entry]
        indent = safe_write.json_indent(text) if text else 2
        safe_write.atomic_write_text(art_json, json.dumps(data, ensure_ascii=False, indent=indent) + "\n")


def generate_item(story: str, key: str, description: str, width: int = 32, height: int = 32, *,
                  art_root: Path | None = None, public_root: Path | None = None, replace: bool = False,
                  **opts: Any) -> dict[str, Any]:
    """one image into a story: the raw + its source record, an `items` entry of art-src/<story>/art.json, and the
    item processed (palette, provenance) into `assets.items[key]`"""
    from art_manifest import apply_art_manifest

    art_json, raw, side = _art_paths(story, key, art_root)
    palette = opts.pop("palette", "") or _story_palette(story, art_json, public_root)
    _free(raw, replace)
    img, record = generate_image(description, width, height, palette=palette, **opts)
    size = _save_raw(raw, side, [img], record, replace)
    _register(art_json, story, "items", {"key": key, "raw": f"pixellab/{key}.png", "size": size})
    applied = apply_art_manifest(art_json, public_root=public_root, only=["items"], keys=[key])
    return _done(applied, raw, side, record, palette)


def animate_sprite(story: str, key: str, reference_image: str, action: str, *, n_frames: int = 4, width: int = 64,
                   height: int = 64, clip: str = "", fps: float = 8, art_root: Path | None = None,
                   public_root: Path | None = None, replace: bool = False, **opts: Any) -> dict[str, Any]:
    """frames of an action into a story: the strip raw + its source record, a `characters` entry (kind `frames`) of
    art.json, and the sprite processed (palette, provenance) into `assets.sprites[key]` with clip `clip` + `idle`"""
    from art_manifest import apply_art_manifest

    art_json, raw, side = _art_paths(story, key, art_root)
    palette = opts.pop("palette", "") or _story_palette(story, art_json, public_root)
    _free(raw, replace)
    frames, record = animate(reference_image, action, n_frames=n_frames, width=width, height=height, palette=palette,
                             **opts)
    fw, fh = _save_raw(raw, side, frames, record, replace)
    clip_name = re.sub(r"[^a-z0-9_]+", "_", (clip or action).lower()).strip("_") or "loop"
    _register(art_json, story, "characters", {"key": key, "raw": f"pixellab/{key}.png", "kind": "frames",
                                              "frames": len(frames), "frame": [fw, fh], "clip": clip_name,
                                              "fps": float(fps)})
    applied = apply_art_manifest(art_json, public_root=public_root, only=["characters"], keys=[key])
    return _done(applied, raw, side, record, palette)


def _done(applied: dict[str, Any], raw: Path, side: Path, record: dict[str, Any], palette: str) -> dict[str, Any]:
    def rel(p: Path) -> str:
        return str(p.relative_to(REPO_ROOT)) if p.is_relative_to(REPO_ROOT) else str(p)

    out: dict[str, Any] = {"raw": rel(raw), "source": rel(side), "palette": palette, "seed": record["seed"],
                           "endpoint": record["endpoint"], "usd": record["usage"].get("usd"),
                           "applied": applied.get("applied"), "problems": applied.get("problems") or []}
    return out


def loose_path(out_path: str | Path, replace: bool = False) -> Path:
    """the raw's path without a story — checked BEFORE the paid call"""
    p = Path(out_path)
    p = p if p.is_absolute() else REPO_ROOT / p
    if p.suffix.lower() != ".png":
        raise PixelLabError("out_path: a .png")
    _free(p, replace)
    return p


def save_loose(out_path: str | Path, images: list[Image.Image], record: dict[str, Any], replace: bool = False) -> dict[str, Any]:
    """no story: the raw (a strip for frames) + its source record at `out_path`, for the cleaning tools by hand"""
    p = loose_path(out_path, replace)
    side = p.with_suffix(SOURCE_SIDECAR)
    size = _save_raw(p, side, images, record, replace)
    return {"raw": str(p), "source": str(side), "frames": len(images), "frame": size, "seed": record["seed"],
            "endpoint": record["endpoint"], "usd": record["usage"].get("usd")}


if __name__ == "__main__":
    # uv run python pixellab_api.py balance
    import sys

    if sys.argv[1:] == ["balance"]:
        try:
            print(json.dumps(balance()))
        except PixelLabError as e:
            sys.exit(str(e))
    else:
        sys.exit("usage: pixellab_api.py balance   (generating: the MCP tools pixellab_api_generate / _animate)")
