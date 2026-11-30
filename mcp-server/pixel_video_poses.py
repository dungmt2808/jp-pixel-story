"""Key poses from motion the image models act out themselves (ideas from agent-sprite-forge, MIT).

Two sources, both normalised to the character's REFERENCE scale (standing height ``ref_height`` raw px, feet on
one ground line, pure #00FF00 behind), so their output is a raw pose for ``kind: "poses"`` at the SAME
``pixel_pitch`` as the character's other raws:

* ``from_beside``: a picture in which the new pose is drawn BESIDE the master (the master is reproduced at the
  left and is the ruler). A figure drawn alone comes back 10-25% too tall or too short; one drawn beside the
  master cannot, and the master's height in the picture gives the scale.
* ``from_clip``: an image-to-video clip of the master with a locked camera. Every frame shares one scale and
  one ground line, measured once on the first frame (the master standing still), so a bow, a wave and every
  in-between come out at the character's size. Audio and watermarks are ignored: only the largest figure of a
  keyed frame is kept.

``contact_sheet`` shows a clip's frames with their times, for the agent to pick key poses from.
``prescale_for`` (CLI ``prescale``) measures art.json ``prescale`` factors for AI key-pose raws by head size.
"""

from __future__ import annotations

import json
import subprocess
import tempfile
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

from pixel_processor import remove_background

GREEN = (0, 255, 0)


def _components(mask: np.ndarray) -> list[tuple[int, int, int, int, int]]:
    """Connected components (8-neighbour) of a boolean mask: (x0, y0, x1, y1, area)."""
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    out = []
    ys, xs = np.nonzero(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if seen[sy, sx]:
            continue
        seen[sy, sx] = True
        q = deque([(sy, sx)])
        x0 = x1 = sx
        y0 = y1 = sy
        n = 0
        while q:
            y, x = q.popleft()
            n += 1
            x0, x1, y0, y1 = min(x0, x), max(x1, x), min(y0, y), max(y1, y)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
        out.append((x0, y0, x1 + 1, y1 + 1, n))
    return out


def key_figures(rgb: Image.Image | np.ndarray, *, tolerance: int = 70, count: int = 1,
                min_share: float = 0.02) -> list[np.ndarray]:
    """Chroma-key a frame (the backdrop colour is sampled at the corners) and return the `count` largest
    figures as full-frame RGBA arrays, left to right. Specks, a provider's watermark sparkle and detached
    bits far from a figure are dropped; bits inside a figure's box (a raised hand) stay with it."""
    img = rgb if isinstance(rgb, Image.Image) else Image.fromarray(rgb)
    rgba = np.array(remove_background(img.convert("RGB"), mode="auto", tolerance=tolerance))
    # backdrop enclosed by the figure (between the legs, a lantern's handle) is not reached from the border;
    # left in, the despill below turns it into a black blob
    src = np.asarray(img.convert("RGB")).astype(np.int16)
    h, w = src.shape[:2]
    key = np.median(np.array([src[0, 0], src[0, w - 1], src[h - 1, 0], src[h - 1, w - 1]]), axis=0)
    hole = (rgba[:, :, 3] > 0) & (np.sqrt(((src - key) ** 2).sum(axis=2)) < tolerance)
    for x0, y0, x1, y1, a in _components(hole):
        if a >= 16:
            rgba[y0:y1, x0:x1, 3][hole[y0:y1, x0:x1]] = 0
    r, g, b = (rgba[:, :, i].astype(np.int16) for i in range(3))
    cap = np.maximum(r, b)
    rgba[:, :, 1] = np.where((rgba[:, :, 3] > 0) & (g > cap), cap, g).astype(np.uint8)  # despill
    alpha = rgba[:, :, 3] > 0
    small = alpha[::2, ::2]
    comps = sorted(((x0 * 2, y0 * 2, x1 * 2, y1 * 2, a * 4) for x0, y0, x1, y1, a in _components(small)),
                   key=lambda c: -c[4])
    total = sum(c[4] for c in comps) or 1
    figures = [c for c in comps if c[4] >= min_share * total][:count]
    out = []
    for fx0, fy0, fx1, fy1, _ in sorted(figures, key=lambda c: c[0]):
        gx, gy = int(0.03 * (fx1 - fx0)) + 4, int(0.03 * (fy1 - fy0)) + 4
        keep = np.zeros_like(alpha)
        for x0, y0, x1, y1, _ in comps:
            if x0 >= fx0 - gx and x1 <= fx1 + gx and y0 >= fy0 - gy and y1 <= fy1 + gy:
                keep[y0:y1, x0:x1] = True
        fig = rgba.copy()
        fig[~(keep & alpha)] = 0
        out.append(fig)
    return out


def feet(fig: np.ndarray) -> tuple[float, int, int, int]:
    """(feet centre x, ground row, top row, height) of a figure: the x centre of the lowest 4% of its rows."""
    ys, xs = np.nonzero(fig[:, :, 3] > 0)
    y0, y1 = int(ys.min()), int(ys.max())
    low = ys >= y1 - max(2, (y1 - y0) // 25)
    return float(xs[low].mean()), y1, y0, y1 - y0 + 1


def colour_lock(fig: np.ndarray, master: np.ndarray, colours: int = 40) -> np.ndarray:
    """Video compression grain -> the master's own flat colours: learn `colours` colours from the master
    figure and give every figure pixel the nearest one (OKLab). Lines and faces keep their shape (no
    filter moves an edge); only the colour noise inside flat areas goes.

    Median cut splits by pixel count, so a small flat area (rosy cheeks, a mouth) is merged into the skin
    around it; every flat colour of the master covering >= 0.05% of it is added back when nothing in the
    palette is close to it."""
    from pixel_processor import srgb_to_oklab

    mm = master[:, :, 3] > 0
    px = master[:, :, :3][mm]
    pal_img = Image.fromarray(px.reshape(-1, 1, 3)).quantize(colours, method=Image.Quantize.MEDIANCUT)
    pal = np.array(pal_img.getpalette()[: colours * 3], dtype=np.float32).reshape(-1, 3)
    pal_lab = srgb_to_oklab(pal)
    bins, inv, counts = np.unique(px // 8, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    for b in np.argsort(-counts)[: int((counts >= 0.0005 * len(px)).sum())]:
        c = px[inv == b].mean(axis=0).astype(np.float32)  # a painting's flat colour carries a little noise
        c_lab = srgb_to_oklab(c[None, :])
        if np.sqrt(((pal_lab - c_lab) ** 2).sum(axis=1)).min() > 0.04:
            pal, pal_lab = np.vstack([pal, c[None, :]]), np.vstack([pal_lab, c_lab])
    m = fig[:, :, 3] > 0
    lab = srgb_to_oklab(fig[:, :, :3][m].astype(np.float32))
    idx = np.argmin(((lab[:, None, :] - pal_lab[None, :, :]) ** 2).sum(axis=2), axis=1)
    out = fig.copy()
    out[m, :3] = pal[idx].astype(np.uint8)
    return out


def place(fig: np.ndarray, scale: float, root: tuple[float, float], *, canvas: tuple[int, int] = (1254, 1254),
          dst_root: tuple[float, float] | None = None) -> Image.Image:
    """Scale a keyed figure about `root` (its feet) and put `root` at `dst_root` on a pure green canvas."""
    W, H = canvas
    dst_root = dst_root or (W / 2, H - 18)
    src = Image.fromarray(fig, "RGBA")
    big = src.resize((max(1, round(src.width * scale)), max(1, round(src.height * scale))), Image.Resampling.LANCZOS)
    out = Image.new("RGB", canvas, GREEN)
    out.paste(big, (round(dst_root[0] - root[0] * scale), round(dst_root[1] - root[1] * scale)), big)
    return out


def from_beside(image: str | Path, out_path: str | Path, *, ref_height: float, tolerance: int = 70,
                canvas: tuple[int, int] = (1254, 1254)) -> dict[str, Any]:
    """The pose drawn at the RIGHT of the reproduced master -> one raw pose at the reference scale."""
    figs = key_figures(Image.open(image), tolerance=tolerance, count=2)
    if len(figs) != 2:
        raise ValueError(f"{image}: expected the master and the new pose, found {len(figs)} figure(s)")
    master, pose = figs
    mx, mg, _, mh = feet(master)
    px, pg, _, _ = feet(pose)
    scale = ref_height / mh
    place(pose, scale, (px, pg), canvas=canvas).save(out_path)
    return {"out": str(out_path), "masterHeight": mh, "scale": round(scale, 4),
            "groundOffset": pg - mg,  # the pose's soles vs the master's, in picture px (should be ~0)
            "warning": "the pose does not stand on the master's ground line" if abs(pg - mg) > 0.02 * mh else None}


def _frames(clip: str | Path, times: list[float], tmp: Path) -> list[Image.Image]:
    out = []
    for i, t in enumerate(times):
        p = tmp / f"t{i:03d}.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", str(clip), "-an", "-frames:v", "1", str(p)],
                       check=True)
        out.append(Image.open(p).convert("RGB"))
    return out


def head_size(fig: np.ndarray, colour: str, *, tol: float = 0.09, top: float = 0.6) -> float | None:
    """Size of a character's head in a keyed frame: the square root of the area of the largest blob of
    `colour` (the face's skin, or a bald head's; OKLab distance < `tol`) in the top part of the figure.
    An area does not change when the head tilts or turns, a width does. A video model that pushes the
    camera in while a character kneels draws the head bigger; the ratio to the rest frame says by how much."""
    from pixel_processor import srgb_to_oklab

    a = fig[:, :, 3] > 0
    ys = np.nonzero(a.any(axis=1))[0]
    if not len(ys):
        return None
    y0, y1 = int(ys[0]), int(ys[0] + top * (ys[-1] - ys[0]))
    region = fig[y0:y1]
    ref = srgb_to_oklab(np.array([[int(colour[i : i + 2], 16) for i in (1, 3, 5)]], dtype=np.float64))[0]
    lab = srgb_to_oklab(region[:, :, :3].reshape(-1, 3).astype(np.float64)).reshape(region.shape[0], region.shape[1], 3)
    mask = (np.sqrt(((lab - ref) ** 2).sum(axis=2)) < tol) & (region[:, :, 3] > 0)
    comps = _components(mask)
    return float(np.sqrt(max(c[4] for c in comps))) if comps else None


def from_clip(clip: str | Path, out_dir: str | Path, picks: dict[str, list[float]], *,
              ref_height: float | None = None, rest_time: float = 0.0, prefix: str = "raw_vid_",
              tolerance: int = 70, master: str | Path | None = None, cast: list[dict[str, Any]] | None = None,
              zoom_tolerance: float = 0.03, canvas: tuple[int, int] = (1254, 1254)) -> dict[str, Any]:
    """Frames of a locked-camera clip at the picked times -> raw poses at the reference scale.

    One character: `ref_height` (+ `master` to lock the colours), `picks` {pose: [t_base, t_edit, ...]}
    seconds, files <prefix><pose>.png, <prefix><pose>_b.png, ...

    Several characters in one clip (they must stay apart: touching figures key as one): `cast`, left to right
    as they stand in the clip, [{"name", "ref_height", "master"?, "prefix"?}], and picks keyed
    "<name>:<pose>". Each character gets its OWN scale (its own reference), so its frames match the rest of
    its pose sheet; the clip keeps their heights relative to each other.

    The scale and the ground line come from the frame at `rest_time` (everyone standing still), and the SAME
    transform is used for every frame of a character, so the motion between frames is kept exactly.

    Video models push the camera in when a character kneels or crawls, whatever the prompt says. A cast member
    with a `head` colour ("#rrggbb": the face's skin) has its head measured (`head_size`) in each pose's
    base frame: when it is bigger than at rest by more than `zoom_tolerance`, that pose (base and edits, one
    transform) is scaled back and stood on its own feet, and `zoom` in the result says by how much."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    if cast is None:
        if ref_height is None:
            raise ValueError("give ref_height (one character) or cast (several)")
        cast = [{"name": "", "ref_height": ref_height, "master": master, "prefix": prefix}]
        picks = {f":{k}": v for k, v in picks.items()}
    n = len(cast)
    with tempfile.TemporaryDirectory(prefix="clip_") as td:
        rest = key_figures(_frames(clip, [rest_time], Path(td))[0], tolerance=tolerance, count=n)
        if len(rest) != n:
            raise ValueError(f"t={rest_time}: found {len(rest)} figure(s), the cast has {n}")
        slots = []
        for c, fig in zip(cast, rest):
            rx, rg, _, rh = feet(fig)
            lock = key_figures(Image.open(c["master"]), tolerance=tolerance)[0] if c.get("master") else None
            hw = head_size(fig, c["head"]) if c.get("head") else None
            slots.append({"root": (rx, rg), "height": rh, "scale": float(c["ref_height"]) / rh, "lock": lock,
                          "head": c.get("head"), "headWidth": hw,
                          "prefix": c.get("prefix") or (f"{prefix}{c['name']}_" if c["name"] else prefix)})
        index = {c["name"]: i for i, c in enumerate(cast)}
        written: dict[str, list[str]] = {}
        warnings: list[str] = []
        zooms: dict[str, float] = {}
        for key, times in picks.items():
            who, _, pose = key.partition(":")
            if who not in index:
                raise ValueError(f"pick '{key}': no cast member '{who}' (have {sorted(index)})")
            slot = slots[index[who]]
            written[key.lstrip(":")] = []
            scale, root, zoomed = slot["scale"], slot["root"], False
            for k, img in enumerate(_frames(clip, times, Path(td))):
                figs = key_figures(img, tolerance=tolerance, count=n)
                if len(figs) != n:
                    warnings.append(f"{key} t={times[k]}: {len(figs)} figure(s) instead of {n} (touching?) - skipped")
                    continue
                fig = figs[index[who]]
                if k == 0 and slot["headWidth"]:
                    hw = head_size(fig, slot["head"])
                    if hw:
                        zoom = hw / slot["headWidth"]
                        zooms[key.lstrip(":")] = round(zoom, 3)
                        if abs(zoom - 1) > zoom_tolerance:  # the camera moved: this pose on its own feet
                            fx, fg, _, _ = feet(fig)
                            scale, root, zoomed = slot["scale"] / zoom, (fx, fg), True
                if slot["lock"] is not None:
                    fig = colour_lock(fig, slot["lock"])
                _, g, _, _ = feet(fig)
                suffix = "" if k == 0 else "_" + chr(ord("a") + k)
                path = out / f"{slot['prefix']}{pose}{suffix}.png"
                place(fig, scale, root, canvas=canvas).save(path)
                written[key.lstrip(":")].append(str(path))
                if not zoomed and abs(g - slot["root"][1]) > 0.02 * slot["height"]:
                    warnings.append(f"{key} t={times[k]}: feet left the ground line by {g - slot['root'][1]}px")
    res: dict[str, Any] = {"cast": [{"name": c["name"], "restHeight": s["height"], "scale": round(s["scale"], 4)}
                                    for c, s in zip(cast, slots)], "files": written}
    if zooms:
        res["zoom"] = zooms
    if n == 1:
        res.update(scale=res["cast"][0]["scale"], restHeight=res["cast"][0]["restHeight"])
    if warnings:
        res["warnings"] = warnings
    return res


def stage(cast: list[dict[str, Any]], *, size: tuple[int, int] = (1280, 720), ground: int = 680,
          props: list[dict[str, Any]] | None = None, tolerance: int = 70) -> tuple[Image.Image, list[dict[str, Any]]]:
    """The first frame of a clip (or a 'beside' reference): every character keyed out of its reference
    painting and stood on ONE ground line on pure green. `cast`: [{"image", "height" (standing px in this
    frame), "x" (feet centre), "crop"? [x0,y0,x1,y1] (one figure of a turnaround sheet), "flip"?}]. Give
    each character a height in proportion to its reference scale so its frames come back at its sheet's size.
    `props`: [{"image", "height", "at": [x, y] centre}] pasted on top (a rice ball in a hand), keyed too.
    Returns the frame and, per character, its box in the frame."""
    frame = Image.new("RGB", size, GREEN)
    boxes = []
    for c in cast:
        src = Image.open(c["image"]).convert("RGB")
        if c.get("crop"):
            src = src.crop(tuple(c["crop"]))
        fig = key_figures(src, tolerance=tolerance)[0]
        fx, fg, top, fh = feet(fig)
        if c.get("clear_white_below"):
            # a white backdrop enclosed between the legs is not reached by the border flood fill; the
            # lower part of a figure (trousers, sandals) has no white of its own
            y = int(top + float(c["clear_white_below"]) * fh)
            low = fig[y:]
            low[(low[:, :, :3].min(axis=2) > 236) & (low[:, :, 3] > 0), 3] = 0
        s = float(c["height"]) / fh
        im = Image.fromarray(fig, "RGBA")
        if c.get("flip"):
            im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            fx = im.width - 1 - fx
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.Resampling.LANCZOS)
        x0, y0 = round(c["x"] - fx * s), round(ground - fg * s)
        frame.paste(im, (x0, y0), im)
        bb = im.getbbox()
        boxes.append({"box": [x0 + bb[0], y0 + bb[1], x0 + bb[2], y0 + bb[3]], "height": round(fh * s)})
    for p in props or []:
        fig = key_figures(Image.open(p["image"]).convert("RGB"), tolerance=tolerance)[0]
        im = Image.fromarray(fig, "RGBA")
        im = im.crop(im.getbbox())
        s = float(p["height"]) / im.height
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.Resampling.LANCZOS)
        frame.paste(im, (round(p["at"][0] - im.width / 2), round(p["at"][1] - im.height / 2)), im)
    return frame, boxes


def reference_head(image: str | Path, ref_height: float, colour: str, *, crop: list[int] | None = None,
                   tolerance: int = 70) -> float:
    """Head size (`head_size`) of a character's reference painting brought to its sheet scale, where the
    character stands `ref_height` raw px tall."""
    src = Image.open(image).convert("RGB")
    if crop:
        src = src.crop(tuple(crop))
    fig = key_figures(src, tolerance=tolerance)[0]
    hs = head_size(fig, colour)
    if not hs:
        raise ValueError(f"{image}: no head of colour {colour}")
    return hs * float(ref_height) / feet(fig)[3]


def rescale_to_head(raws: list[str | Path], out_paths: list[str | Path], *, ref_head: float, colour: str,
                    tolerance: int = 70, canvas: tuple[int, int] = (1254, 1254)) -> dict[str, Any]:
    """Raw poses an image model drew at the wrong size (a crouch that "fills 85% of the image") -> the same
    paintings at the character's sheet scale: the head of the BASE (raws[0]) is brought to `ref_head`, and
    its edits get the same transform, so they still splice onto it."""
    figs = [key_figures(Image.open(r).convert("RGB"), tolerance=tolerance)[0] for r in raws]
    hs = head_size(figs[0], colour)
    if not hs:
        raise ValueError(f"{raws[0]}: no head of colour {colour}")
    s = float(ref_head) / hs
    fx, fg, _, _ = feet(figs[0])
    for fig, out in zip(figs, out_paths):
        place(fig, s, (fx, fg), canvas=canvas).save(out)
    return {"scale": round(s, 4), "headSize": round(hs, 1), "out": [str(o) for o in out_paths]}


def prescale_for(raws: list[str | Path], ref_image: str | Path, colour: str, *, crop: list[int] | None = None,
                 tolerance: int = 70) -> dict[str, float]:
    """art.json `prescale` factors for key-pose raws: the reference's head (`head_size`, at the reference's
    own scale, the one `pixel_pitch` is measured on) over each raw's head. 1.0 = drawn at the right size;
    0.78 = a kneeling figure the image model drew 1.28x too big. Measure the BASE raw of each pose."""
    ref_head = reference_head(ref_image, 1.0, colour, crop=crop, tolerance=tolerance)
    src = Image.open(ref_image).convert("RGB")
    if crop:
        src = src.crop(tuple(crop))
    ref_head *= feet(key_figures(src, tolerance=tolerance)[0])[3]  # back to the reference's own scale
    out: dict[str, float] = {}
    for r in raws:
        hs = head_size(key_figures(Image.open(r).convert("RGB"), tolerance=tolerance)[0], colour)
        out[Path(r).name] = round(ref_head / hs, 2) if hs else float("nan")
    return out


def contact_sheet(clip: str | Path, out_path: str | Path, *, every: float = 0.25, cols: int = 8,
                  thumb: tuple[int, int] = (320, 180)) -> str:
    """Every `every` seconds of a clip, labelled with the time, in one picture."""
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(clip)],
                           capture_output=True, text=True, check=True)
    duration = float(json.loads(probe.stdout)["format"]["duration"])
    times = [round(t, 3) for t in np.arange(0, duration - 0.05, every)]
    with tempfile.TemporaryDirectory(prefix="sheet_") as td:
        frames = _frames(clip, times, Path(td))
    tw, th = thumb
    rows = (len(frames) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw, rows * (th + 14)), (255, 255, 255))
    d = ImageDraw.Draw(sheet)
    for i, (t, f) in enumerate(zip(times, frames)):
        x, y = (i % cols) * tw, (i // cols) * (th + 14)
        sheet.paste(f.resize(thumb), (x, y + 14))
        d.text((x + 3, y + 1), f"t={t:.2f}s", fill=(0, 0, 0))
    sheet.save(out_path)
    return str(out_path)


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sheet", help="contact sheet of a clip")
    s.add_argument("clip")
    s.add_argument("out")
    s.add_argument("--every", type=float, default=0.25)
    b = sub.add_parser("beside", help="the pose drawn beside the master -> one raw pose")
    b.add_argument("image")
    b.add_argument("out")
    b.add_argument("--ref-height", type=float, required=True)
    c = sub.add_parser("clip", help="picked frames of a clip -> raw poses")
    c.add_argument("clip")
    c.add_argument("out_dir")
    c.add_argument("--pick", action="append", required=True, help="pose=t0,t1,... or name:pose=t0,... (seconds)")
    c.add_argument("--ref-height", type=float, help="one character: its standing height at the reference scale")
    c.add_argument("--rest-time", type=float, default=0.0)
    c.add_argument("--master", help="the reference painting: lock every frame to its colours")
    c.add_argument("--cast", action="append", help="several characters, left to right: name=ref_height[,master[,#head]]")
    q = sub.add_parser("prescale", help="art.json prescale factors of key-pose raws, by head size")
    q.add_argument("raws", nargs="+")
    q.add_argument("--ref", required=True, help="the character reference the pixel_pitch is measured on")
    q.add_argument("--head", required=True, help="#rrggbb of the face skin (or a bald head)")
    q.add_argument("--crop", help="x0,y0,x1,y1: one figure of a turnaround sheet")
    a = ap.parse_args()
    if a.cmd == "prescale":
        crop = [int(v) for v in a.crop.split(",")] if a.crop else None
        print(json.dumps(prescale_for(a.raws, a.ref, a.head, crop=crop), indent=1))
    elif a.cmd == "sheet":
        print(contact_sheet(a.clip, a.out, every=a.every))
    elif a.cmd == "beside":
        print(json.dumps(from_beside(a.image, a.out, ref_height=a.ref_height), indent=1))
    else:
        picks = {p.split("=")[0]: [float(t) for t in p.split("=")[1].split(",")] for p in a.pick}
        cast = None
        if a.cast:
            cast = []
            for spec in a.cast:
                name, _, rest = spec.partition("=")
                h, _, more = rest.partition(",")
                m, _, head = more.partition(",")
                cast.append({"name": name, "ref_height": float(h), "master": m or None, "head": head or None})
        print(json.dumps(from_clip(a.clip, a.out_dir, picks, ref_height=a.ref_height, rest_time=a.rest_time,
                                   master=a.master, cast=cast), indent=1))
