#!/usr/bin/env python3
"""Animatic of omusubi-kororin: the whole script playing in the real stage with STAND-IN art, before the
real paintings and voices exist (timing, layout and interactions can be reviewed and exported to MP4).

    cd web && npm run build && cd ../mcp-server
    uv run python ../art-src/omusubi-kororin/animatic.py      # -> web/dist/stories/omusubi-kororin (not in git)
    cd ../web && npx vite preview                            # ?story=omusubi-kororin

It never touches web/public or the catalog in git. Every asset whose raw exists in this folder is the
REAL art (art.json, processed with the story palette into web/dist); the others are stand-ins, made with
the same pipeline (process_sprite_sheet bust / process_pose_sheet / process_pixel_sprite):

- ojiisan / obaasan: the two style-v2 samples (ref_*.png); mouth / blink frames painted onto the raw;
- tonari: ojiisan recoloured (mustard jacket, green kimono, grey hair, a moustache);
- mice, mortar, gift box, onigiri, koban: drawn with flat shapes.
Every pose sheet has ONE frame per character (the animatic shows placement and timing, not acting),
with every clip name the story uses pointing at it.
"""
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "mcp-server"))
from pixel_pose import process_pose_sheet
from pixel_processor import process_pixel_sprite, process_sprite_sheet
from pixel_rig import build_rig

HERE = Path(__file__).resolve().parent
DIST = REPO / "web" / "dist"
OUT = DIST / "stories" / "omusubi-kororin" / "assets"
RAW = Path(tempfile.mkdtemp(prefix="animatic_"))
GREEN = (0, 255, 0)
OL = (58, 36, 24)
PAL = "kasa_jizo"
BUST_CLIPS = {"idle": {"frames": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2], "fps": 4}, "talk": {"frames": [1, 3, 1, 0], "fps": 8},
              "happy": {"frames": [3], "fps": 4}}


def to_green(img: Image.Image) -> Image.Image:
    """White paper background -> chroma green (flood fill from the border, stops at the outline)."""
    im = img.convert("RGB").copy()
    w, h = im.size
    for seed in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1), (w // 2, 0), (w // 2, h - 1), (0, h // 2), (w - 1, h // 2)]:
        if min(im.getpixel(seed)) > 225:
            ImageDraw.floodfill(im, seed, GREEN, thresh=40)
    return im


def skin_at(im, x, y):
    a = np.asarray(im)[y - 3 : y + 4, x - 3 : x + 4].reshape(-1, 3)
    return tuple(int(v) for v in np.median(a, axis=0))


def face_frames(base: Image.Image, eyes, mouth, eye_r, skin) -> list[Image.Image]:
    """neutral, talk, blink, happy talk — painted on a copy of the raw."""
    out = [base]
    mx, my = mouth
    talk = base.copy()
    d = ImageDraw.Draw(talk)
    d.ellipse([mx - 19, my - 6, mx + 19, my + 18], fill=(130, 44, 34), outline=OL, width=6)
    out.append(talk)
    blink = base.copy()
    d = ImageDraw.Draw(blink)
    for ex, ey in eyes:
        d.ellipse([ex - eye_r[0], ey - eye_r[1], ex + eye_r[0], ey + eye_r[1]], fill=skin)
        d.arc([ex - 15, ey - 12, ex + 15, ey + 10], 20, 160, fill=OL, width=7)
    out.append(blink)
    happy = base.copy()
    d = ImageDraw.Draw(happy)
    d.chord([mx - 30, my - 14, mx + 30, my + 30], 0, 180, fill=(130, 44, 34), outline=OL, width=6)
    d.chord([mx - 16, my + 6, mx + 16, my + 28], 0, 180, fill=(226, 116, 110))
    out.append(happy)
    return out


def row(frames: list[Image.Image], gap=60) -> Image.Image:
    w = sum(f.width for f in frames) + gap * (len(frames) + 1)
    h = max(f.height for f in frames) + 2 * gap
    sheet = Image.new("RGB", (w, h), GREEN)
    x = gap
    for f in frames:
        sheet.paste(f, (x, gap))
        x += f.width + gap
    return sheet


def bust(key: str, frames: list[Image.Image], crop) -> None:
    raw = RAW / f"raw_sheet_{key}.png"
    row([f.crop(crop) for f in frames]).save(raw)
    out = OUT / "sprites" / key
    process_sprite_sheet(raw, out, cols=4, frame_width=96, frame_height=96, registration="bust", grid="none",
                         lock_expressions=False, padding=0, clips=BUST_CLIPS, fps=8, palette_name=PAL,
                         bg_mode="chroma_green", cleanup=True, split="gaps", max_colors=24, keep_lines=0.3,
                         record_provenance=False)
    try:
        build_rig(out, record_provenance=False)
    except ValueError as err:
        print(f"{key}: no rig ({err})")


def poses(key: str, raw_img: Image.Image, names: list[str], pitch: float, frames_per: dict | None = None) -> None:
    """A pose sheet whose poses are the given raws (one each); every clip name the story uses -> its frame."""
    frames_per = frames_per or {"stand": raw_img}
    paths = {}
    for name, im in frames_per.items():
        p = RAW / f"raw_pose_{key}_{name}.png"
        im.save(p)
        paths[name] = [str(p)]
    out = OUT / "sprites" / key
    process_pose_sheet(next(iter(paths.values()))[0], out, poses=paths, pixel_pitch=pitch, palette_name=PAL,
                       max_colors=24, record_provenance=False)
    meta = json.loads((out / "meta.json").read_text())
    clip_of = lambda n: frames_per and next((k for k in frames_per if n.startswith(k)), next(iter(frames_per)))
    for n in names:
        f = meta["poses"][clip_of(n)][0]
        meta["clips"][n] = {"frames": [f], "fps": 4.0, "loop": True}
        base = n.split("_")[0] if not n.endswith("_loop") else n[: -len("_loop")]
        meta["poses"].setdefault(base, [f])
    (out / "meta.json").write_text(json.dumps(meta, indent=2))


# ---------------------------------------------------------------- mice and props (flat shapes)
def thick(d, a, b, w, color):
    d.line([a, b], fill=OL, width=w + 12)
    d.line([a, b], fill=color, width=w)
    for p, c in ((a, color), (b, color)):
        d.ellipse([p[0] - w / 2 - 6, p[1] - w / 2 - 6, p[0] + w / 2 + 6, p[1] + w / 2 + 6], fill=OL)
        d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill=c)


def mouse(d, cx, by, H, coat, *, band=True, arms=(100, 80), head=(0, 0), eyes="dot", lean=0):
    grey, pink = (172, 172, 182), (240, 160, 170)
    R = 0.22 * H
    hx, hy = cx + 0.05 * H + head[0] * H + lean * H, by - 0.66 * H + head[1] * H
    # tail
    d.arc([cx - 0.62 * H, by - 0.42 * H, cx - 0.06 * H, by + 0.06 * H], 90, 220, fill=OL, width=int(0.05 * H))
    d.arc([cx - 0.6 * H, by - 0.4 * H, cx - 0.08 * H, by + 0.04 * H], 92, 218, fill=pink, width=int(0.03 * H))
    # feet
    for fx in (cx - 0.11 * H, cx + 0.13 * H):
        d.ellipse([fx - 0.08 * H, by - 0.05 * H, fx + 0.08 * H, by + 0.01 * H], fill=pink, outline=OL, width=8)
    # body and happi coat
    bx = cx + lean * H * 0.5
    d.ellipse([bx - 0.23 * H, by - 0.53 * H, bx + 0.23 * H, by - 0.02 * H], fill=grey, outline=OL, width=10)
    d.polygon([(bx - 0.21 * H, by - 0.42 * H), (bx + 0.21 * H, by - 0.42 * H), (bx + 0.24 * H, by - 0.12 * H),
               (bx - 0.24 * H, by - 0.12 * H)], fill=coat, outline=OL, width=10)
    d.polygon([(bx - 0.1 * H, by - 0.42 * H), (bx, by - 0.28 * H), (bx + 0.1 * H, by - 0.42 * H)], fill=(250, 248, 240),
              outline=OL, width=8)
    # arms (angles in degrees, 90 = straight down)
    for side, ang in zip((-1, 1), arms):
        sx, sy = bx + side * 0.19 * H, by - 0.38 * H
        ex, ey = sx + math.cos(math.radians(ang)) * 0.22 * H, sy + math.sin(math.radians(ang)) * 0.22 * H
        thick(d, (sx, sy), (ex, ey), int(0.07 * H), coat)
        d.ellipse([ex - 0.05 * H, ey - 0.05 * H, ex + 0.05 * H, ey + 0.05 * H], fill=pink, outline=OL, width=8)
    # head: ears, face
    for side in (-1, 1):
        ex, ey = hx + side * 0.17 * H, hy - 0.17 * H
        d.ellipse([ex - 0.12 * H, ey - 0.12 * H, ex + 0.12 * H, ey + 0.12 * H], fill=grey, outline=OL, width=10)
        d.ellipse([ex - 0.07 * H, ey - 0.07 * H, ex + 0.07 * H, ey + 0.07 * H], fill=pink)
    d.ellipse([hx - R, hy - R, hx + R, hy + R], fill=grey, outline=OL, width=10)
    if band:
        dy = -0.1 * H
        half = math.sqrt(R * R - dy * dy) - 4
        d.line([(hx - half, hy + dy), (hx + half, hy + dy)], fill=(250, 248, 240), width=int(0.05 * H))
    fx = hx + 0.04 * H  # three-quarter view to the right
    for ex in (fx - 0.08 * H, fx + 0.07 * H):
        if eyes == "closed":
            d.arc([ex - 0.035 * H, hy - 0.03 * H, ex + 0.035 * H, hy + 0.03 * H], 200, 340, fill=OL, width=8)
        else:
            k = 1.4 if eyes == "wide" else 1.0
            d.ellipse([ex - 0.022 * H * k, hy - 0.04 * H * k, ex + 0.022 * H * k, hy + 0.03 * H * k], fill=(20, 14, 10))
    for ex in (fx - 0.15 * H, fx + 0.14 * H):
        d.ellipse([ex - 0.035 * H, hy + 0.04 * H, ex + 0.035 * H, hy + 0.08 * H], fill=(246, 178, 182))
    d.ellipse([fx - 0.025 * H, hy + 0.03 * H, fx + 0.025 * H, hy + 0.075 * H], fill=pink, outline=OL, width=6)
    d.arc([fx - 0.04 * H, hy + 0.05 * H, fx + 0.04 * H, hy + 0.12 * H], 20, 160, fill=OL, width=6)
    for side in (-1, 1):
        for k in (-1, 0, 1):
            x0 = fx + side * 0.06 * H
            d.line([(x0, hy + 0.06 * H), (x0 + side * 0.13 * H, hy + 0.06 * H + k * 0.03 * H)], fill=OL, width=5)
    return (fx, hy)


def canvas(w, h):
    im = Image.new("RGB", (w, h), GREEN)
    return im, ImageDraw.Draw(im)


def usu(d, cx, by, s=1.0):
    d.polygon([(cx - 120 * s, by - 190 * s), (cx + 120 * s, by - 190 * s), (cx + 100 * s, by), (cx - 100 * s, by)],
              fill=(150, 98, 60), outline=OL, width=12)
    d.ellipse([cx - 120 * s, by - 225 * s, cx + 120 * s, by - 155 * s], fill=(176, 120, 76), outline=OL, width=12)
    d.ellipse([cx - 80 * s, by - 228 * s, cx + 80 * s, by - 180 * s], fill=(252, 250, 244), outline=OL, width=10)


def kine(d, grip, angle, s=1.0):
    """Mallet: handle from the grip at `angle` (deg), barrel head at the end."""
    gx, gy = grip
    hx, hy = gx + math.cos(math.radians(angle)) * 230 * s, gy + math.sin(math.radians(angle)) * 230 * s
    thick(d, (gx, gy), (hx, hy), int(22 * s), (196, 150, 96))
    a = math.radians(angle + 90)
    ux, uy = math.cos(a) * 80 * s, math.sin(a) * 80 * s
    vx, vy = math.cos(math.radians(angle)) * 50 * s, math.sin(math.radians(angle)) * 50 * s
    d.polygon([(hx - ux, hy - uy), (hx + ux, hy + uy), (hx + ux + vx, hy + uy + vy), (hx - ux + vx, hy - uy + vy)],
              fill=(176, 120, 76), outline=OL, width=12)


def build_assets() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "items").mkdir(parents=True)
    refs = REPO / "art-src" / "omusubi-kororin"

    # --- ojiisan / obaasan / tonari from the style-v2 samples
    oji = to_green(Image.open(refs / "ref_ojiisan.png"))
    oba = to_green(Image.open(refs / "ref_obaasan.png"))
    a = np.asarray(oji).astype(int)
    brown = (np.abs(a - np.array([112, 64, 46])).sum(2) < 90) & (a[:, :, 0] < 170)
    navy = (np.abs(a - np.array([44, 52, 82])).sum(2) < 80)
    hair = (a.min(2) > 205) & (np.ptp(a, axis=2) < 28)
    hair[300:, :] = False
    t = a.copy()
    t[brown] = (np.array([206, 160, 58]) * (a[brown].sum(1, keepdims=True) / np.array([222]))).clip(0, 255)
    t[navy] = [58, 92, 60]
    t[hair] = (a[hair] * 0.62).astype(int)
    ton = Image.fromarray(t.astype(np.uint8))
    d = ImageDraw.Draw(ton)
    d.chord([668, 300, 706, 330], 180, 360, fill=(30, 22, 18))
    d.chord([700, 300, 738, 330], 180, 360, fill=(30, 22, 18))

    oji_face = dict(eyes=[(671, 256), (714, 256)], mouth=(673, 374), eye_r=(14, 22))
    oba_face = dict(eyes=[(521, 262), (598, 262)], mouth=(568, 362), eye_r=(17, 25))
    bust("ojiisan", face_frames(oji, skin=skin_at(oji, 640, 330), **oji_face), (300, 0, 870, 620))
    bust("obaasan", face_frames(oba, skin=skin_at(oba, 560, 320), **oba_face), (390, 0, 880, 600))
    bust("tonari", face_frames(ton, skin=skin_at(ton, 640, 330), **oji_face), (300, 0, 870, 620))

    names = {
        "ojiisan_poses": ["wave", "wave_loop", "wave_b", "lunch", "lunch_b", "lunch_c", "listen", "listen_b",
                          "toss", "toss_b", "bow"],
        "obaasan_poses": ["nigiru", "nigiru_loop", "nigiru_b", "bow"],
        "tonari_poses": ["shove", "shove_b", "scheme", "meow", "crawl", "crawl_loop", "crawl_b"],
    }
    poses("ojiisan_poses", oji, names["ojiisan_poses"], 11.7)
    poses("obaasan_poses", oba, names["obaasan_poses"], 11.7)
    poses("tonari_poses", ton, names["tonari_poses"], 11.7)

    # --- mice
    H = 480
    frames = {}
    for name, kw in {"stand": {}, "bow": dict(head=(0.06, 0.1), arms=(60, 120), eyes="closed"),
                     "dance": dict(arms=(-40, 70)), "flee": dict(lean=0.08, arms=(-60, -120), eyes="wide")}.items():
        im, d = canvas(640, 640)
        mouse(d, 300, 600, H, (208, 64, 48), **kw)
        frames[name] = im
    poses("nezumi_poses", None, ["dance", "dance_b", "dance_loop", "bow", "flee"], 12.0,
          frames_per={"dance": frames["dance"], "bow": frames["bow"], "flee": frames["flee"]})
    nb = frames["stand"]
    fx, hy = 300 + 0.05 * H + 0.04 * H, 600 - 0.66 * H
    nez_face = dict(eyes=[(fx - 0.08 * H, hy), (fx + 0.07 * H, hy)], mouth=(fx, hy + 0.1 * H), eye_r=(14, 22))
    bust("nezumi", face_frames(nb, skin=(172, 172, 182), **nez_face), (120, 40, 560, 520))

    # --- mochi pounding: the blue mouse with the mallet, the yellow one turning the mochi
    pound = {}
    for name, (ang, grip) in {"pound": (-60, (330, 360)), "pound_b": (-100, (330, 300)), "pound_c": (-10, (350, 380))}.items():
        im, d = canvas(1000, 720)
        usu(d, 520, 690, 1.0)
        arms = {"pound": (-50, -70), "pound_b": (-95, -85), "pound_c": (-5, 10)}[name]
        kine(d, grip, ang if name != "pound_c" else 25)
        mouse(d, 300, 690, H, (64, 110, 200), band=False, arms=arms)
        mouse(d, 760, 690, H * 0.92, (226, 186, 60), band=False, arms=(150, 30 if name == "pound_c" else 160))
        pound[name] = im
    # the three states are real frames (base + two edits, spliced like an image-model edit)
    paths = {}
    for n, im in pound.items():
        p = RAW / f"raw_pose_mochi_{n}.png"
        im.save(p)
        paths[n] = str(p)
    out = OUT / "sprites" / "mochi_pound"
    process_pose_sheet(paths["pound"], out, poses={"pound": [paths["pound"], paths["pound_b"], paths["pound_c"]]},
                       pixel_pitch=12.0, palette_name=PAL, max_colors=24, splice_threshold=40, record_provenance=False)

    # --- gift box (closed, ajar, open with koban)
    box = []
    for state in range(3):
        im, d = canvas(640, 520)
        d.polygon([(150, 260), (470, 260), (470, 470), (150, 470)], fill=(140, 74, 44), outline=OL, width=12)
        if state == 2:
            for i in range(9):
                x, y = 190 + (i % 5) * 60 + (i // 5) * 30, 250 - (i // 5) * 26
                d.ellipse([x, y - 22, x + 70, y + 22], fill=(236, 196, 70), outline=OL, width=8)
                d.line([(x + 35, y - 14), (x + 35, y + 14)], fill=(176, 130, 40), width=5)
        dx = {0: 0, 1: 120, 2: 0}[state]
        if state < 2:
            if state == 1:
                d.polygon([(150, 262), (150 + dx, 262), (150 + dx, 300), (150, 300)], fill=(255, 226, 120))
            d.polygon([(130 + dx, 200), (490 + dx, 200), (490 + dx, 262), (130 + dx, 262)], fill=(166, 92, 56), outline=OL, width=12)
            d.line([(310 + dx, 200), (310 + dx, 262)], fill=(206, 50, 44), width=18)
        else:
            d.polygon([(476, 140), (536, 160), (536, 470), (476, 470)], fill=(166, 92, 56), outline=OL, width=12)
        d.line([(310, 262), (310, 470)], fill=(206, 50, 44), width=18)
        box.append(im)
    bpaths = []
    for i, im in enumerate(box):
        p = RAW / f"raw_pose_gift_box_{i}.png"
        im.save(p)
        bpaths.append(str(p))
    process_pose_sheet(bpaths[0], OUT / "sprites" / "gift_box", poses={"open": bpaths}, pixel_pitch=11.0,
                       palette_name=PAL, max_colors=24, splice_threshold=40, record_provenance=False)

    # --- items
    im, d = canvas(400, 360)
    d.rounded_rectangle([60, 40, 340, 320], radius=70, fill=(252, 250, 244), outline=OL, width=14)
    d.polygon([(40, 340), (200, 10), (360, 340)], fill=GREEN)
    d.polygon([(70, 320), (200, 50), (330, 320)], fill=(252, 250, 244), outline=OL, width=14)
    d.rectangle([140, 230, 260, 320], fill=(36, 44, 40), outline=OL, width=10)
    im.save(RAW / "raw_item_onigiri.png")
    process_pixel_sprite(RAW / "raw_item_onigiri.png", OUT / "items" / "onigiri.png", target_width=12, target_height=11,
                         palette_name=PAL, bg_mode="chroma_green", cleanup=True, record_provenance=False)
    im, d = canvas(520, 360)
    for i, (x, y) in enumerate([(60, 220), (180, 230), (300, 220), (120, 150), (240, 150), (180, 80)]):
        d.ellipse([x, y, x + 150, y + 90], fill=(236, 196, 70), outline=OL, width=12)
        d.line([(x + 75, y + 18), (x + 75, y + 72)], fill=(176, 130, 40), width=8)
    im.save(RAW / "raw_item_koban_pile.png")
    process_pixel_sprite(RAW / "raw_item_koban_pile.png", OUT / "items" / "koban_pile.png", target_width=24,
                         target_height=16, palette_name=PAL, bg_mode="chroma_green", cleanup=True, record_provenance=False)
    subprocess.run([sys.executable, str(HERE / "layout_guides.py"), "--small", str(OUT)], check=True,
                   stdout=subprocess.DEVNULL)
    shutil.rmtree(RAW, ignore_errors=True)


SEC_PER_CHAR = 0.227  # measured on kasa-jizo's VOICEVOX narration (speed 0.9)


def lines(story):
    for sc in story["scenes"]:
        yield from sc.get("lines", [])
        it = sc.get("interaction") or {}
        if it.get("doneLine"):
            yield it["doneLine"]
        yield from it.get("doneLines", [])
        for sp in it.get("spots", []):
            if sp.get("line"):
                yield sp["line"]


def main() -> None:
    story = json.loads((REPO / "art-src/omusubi-kororin/story.draft.json").read_text())
    entry = story.pop("_catalogEntry")
    story.pop("_draft")
    story.pop("artQuality", None)
    story["palette"] = "kasa_jizo"
    story["scenes"][0]["titleCard"]["credit"] = "ANIMATIC · tranh tạm · chưa có giọng đọc"
    for ln in lines(story):
        k = 0.9 if ln.get("speedScale", 0.9) >= 1.0 else 1.0
        ln["durationSec"] = round(max(1.8, len(ln["jaPlain"]) * SEC_PER_CHAR * k), 2)
    if not (DIST / "stories" / "index.json").exists():
        sys.exit("build the web app first: cd web && npm run build")
    build_assets()
    dst = OUT.parent
    (dst / "story.json").write_text(json.dumps(story, ensure_ascii=False, indent=1))
    idx_path = DIST / "stories" / "index.json"
    idx = json.loads(idx_path.read_text())
    idx["stories"] = [s for s in idx["stories"] if s["id"] != entry["id"]] + [entry]
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=1))
    # the real art that exists replaces its stand-in (art.json, into web/dist only); missing art keeps it
    from art_manifest import apply_art_manifest

    res = apply_art_manifest(HERE / "art.json", public_root=DIST)
    real = [e["key"] for e in res.get("characters", [])] + [e["key"] for e in res.get("applied", [])]
    total = sum(ln["durationSec"] for ln in lines(story))
    print(f"animatic in {dst} ({total:.0f} s of lines); real art: {', '.join(real) or 'none yet'}"
          f"{'; problems: ' + '; '.join(res['problems']) if res.get('problems') else ''}")


if __name__ == "__main__":
    main()
