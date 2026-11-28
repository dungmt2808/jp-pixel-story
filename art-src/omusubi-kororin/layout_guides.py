#!/usr/bin/env python3
"""Layout sketches of the three omusubi-kororin backgrounds, drawn from the story's coordinates.

    python3 art-src/omusubi-kororin/layout_guides.py            # layout_<bg>.png + grid_<bg>.png
    python3 art-src/omusubi-kororin/layout_guides.py --small DIR # also 320x200 copies (animatic stand-ins)

- layout_<bg>.png (1280x800, flat shapes, no text): attach it to the image prompt as the COMPOSITION reference,
  so the painted background puts the stump, the slope, the mouse hole, the mortar... where the story's
  interactions expect them (AGENTS.md rule 5).
- grid_<bg>.png: the same sketch with a 20 px grid of the 320x200 frame and every person / tap spot / drag
  target / label of the story that uses this background, to check the painting against.
Standard library + Pillow only.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
S = 4  # sketch scale: 320x200 frame -> 1280x800
OUT = (58, 36, 24)


def P(pts):
    return [(x * S, y * S) for x, y in pts]


class Sketch:
    def __init__(self, sky):
        self.im = Image.new("RGB", (320 * S, 200 * S), sky)
        self.d = ImageDraw.Draw(self.im)

    def poly(self, pts, fill, w=1.5):
        self.d.polygon(P(pts), fill=fill, outline=OUT, width=int(w * S))

    def rect(self, x0, y0, x1, y1, fill, w=1.5):
        self.d.rectangle([x0 * S, y0 * S, x1 * S, y1 * S], fill=fill, outline=OUT, width=int(w * S))

    def oval(self, cx, cy, rx, ry, fill, w=1.5):
        self.d.ellipse([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], fill=fill,
                       outline=OUT if w else None, width=int(w * S))

    def line(self, pts, w=1.0, color=OUT):
        self.d.line(P(pts), fill=color, width=max(1, int(w * S)))


def mountain_slope() -> Image.Image:
    k = Sketch((178, 222, 236))
    k.oval(60, 26, 22, 7, (250, 250, 244), 0)
    k.oval(196, 18, 28, 8, (250, 250, 244), 0)
    k.poly([(-10, 104), (58, 44), (132, 104)], (132, 182, 168))
    k.poly([(88, 104), (178, 32), (270, 104)], (118, 168, 156))
    k.poly([(226, 104), (292, 58), (330, 82), (330, 104)], (132, 182, 168))
    k.poly([(-10, 100), (330, 100), (330, 200), (-10, 200)], (168, 210, 122), 0)
    k.poly([(150, 158), (330, 128), (330, 200), (150, 200)], (126, 180, 96), 0)  # forest below the slope
    # the ledge (left, ground y=150), the slope (down to the right), the flat foot of the slope (y=186)
    k.poly([(-10, 150), (118, 150), (150, 158), (192, 170), (236, 186), (330, 186), (330, 210), (-10, 210)],
           (150, 200, 100))
    k.line([(118, 150), (150, 158), (192, 170), (236, 186)], 1.5)
    for x, y in [(130, 162), (170, 174), (206, 184), (40, 162), (90, 170)]:
        k.line([(x, y), (x + 2, y - 4)], 0.8)
        k.line([(x + 4, y), (x + 5, y - 4)], 0.8)
    # big tree on the right, the root bank and the mouse hole at (264, 176)
    k.rect(282, 60, 306, 186, (138, 92, 58))
    k.oval(286, 40, 46, 34, (96, 160, 84))
    k.oval(246, 54, 24, 18, (96, 160, 84))
    k.poly([(238, 186), (246, 166), (262, 158), (282, 156), (300, 164), (310, 186)], (162, 116, 74))
    k.oval(264, 177, 11, 8, (40, 28, 20))
    # the stump ojiisan sits on (seat top y~132, his feet on the ledge y=150) and a bundle of firewood
    k.rect(60, 134, 84, 150, (160, 110, 70))
    k.oval(72, 134, 12, 4, (214, 172, 120))
    for cx in (22, 32, 42):
        k.oval(cx, 144, 6, 6, (176, 124, 76))
    k.line([(14, 140), (50, 140)], 1.2)
    return k.im


def hut_kitchen() -> Image.Image:
    k = Sketch((226, 205, 160))
    k.rect(-2, -2, 322, 14, (96, 66, 44))
    for x in (8, 148, 262):
        k.rect(x, 14, x + 8, 150, (124, 84, 54))
    k.rect(-2, 18, 322, 24, (124, 84, 54))
    # shoji window on the back wall
    k.rect(168, 40, 240, 92, (246, 238, 214))
    for x in (186, 204, 222):
        k.line([(x, 40), (x, 92)], 0.8)
    for y in (57, 74):
        k.line([(168, y), (240, y)], 0.8)
    # open door on the right (daylight, the mountain far away)
    k.rect(266, 36, 314, 150, (178, 222, 236))
    k.poly([(266, 150), (266, 116), (290, 96), (314, 112), (314, 150)], (132, 182, 168))
    k.rect(262, 32, 318, 36, (124, 84, 54))
    # earthen floor (doma, left) and raised wooden floor (right); people stand on y~184
    k.rect(-2, 150, 136, 202, (176, 134, 92))
    k.rect(136, 150, 322, 202, (196, 146, 96))
    for x in (168, 200, 232, 264, 296):
        k.line([(x, 152), (x, 200)], 0.6)
    k.line([(136, 150), (136, 202)], 1.5)
    # kamado stove with the rice pot (o-kama) at (58, 100)
    k.rect(20, 110, 96, 152, (206, 124, 74))
    k.oval(40, 136, 9, 7, (60, 36, 26))
    k.oval(76, 136, 9, 7, (60, 36, 26))
    k.oval(58, 104, 18, 8, (64, 52, 46))
    k.oval(58, 98, 14, 4, (150, 116, 80))
    # irori hearth with a kettle on the hook
    k.rect(206, 160, 254, 176, (150, 146, 140))
    k.oval(230, 168, 10, 4, (220, 96, 52), 0)
    k.line([(230, 14), (230, 140)], 1.0)
    k.oval(230, 146, 9, 7, (52, 44, 40))
    return k.im


def mouse_house() -> Image.Image:
    k = Sketch((150, 100, 66))
    k.oval(160, 96, 190, 118, (204, 152, 100), 2)
    # tunnel to the outside (top left) with daylight at (42, 50)
    k.oval(42, 50, 20, 18, (70, 46, 30))
    k.oval(42, 50, 13, 12, (255, 240, 180), 0)
    # lanterns
    for x in (92, 232):
        k.line([(x, 0), (x, 26)], 0.8)
        k.oval(x, 34, 8, 9, (232, 104, 64))
    # tatami floor, people stand on y~188
    k.rect(-2, 168, 322, 202, (206, 200, 124))
    for x in (60, 160, 260):
        k.line([(x, 168), (x, 202)], 1.0)
    # mortar (usu) in the middle at (164, 172), white mochi on top
    k.poly([(148, 160), (180, 160), (176, 188), (152, 188)], (150, 98, 60))
    k.oval(164, 160, 16, 5, (150, 98, 60))
    k.oval(164, 158, 11, 4, (250, 248, 240))
    # treasure chest (koban box) at (255, 148) and a low shelf
    k.rect(236, 132, 274, 166, (182, 64, 52))
    k.rect(236, 132, 274, 140, (220, 176, 70))
    k.rect(280, 110, 316, 168, (150, 98, 60))
    k.line([(280, 138), (316, 138)], 1.0)
    # low table with dishes (left)
    k.rect(64, 160, 118, 168, (150, 98, 60))
    k.oval(80, 157, 7, 3, (246, 242, 232))
    k.oval(100, 157, 7, 3, (246, 242, 232))
    return k.im


BACKGROUNDS = {"mountain_slope": mountain_slope, "hut_kitchen": hut_kitchen, "mouse_house": mouse_house}


def markers(img: Image.Image, key: str, story: dict) -> Image.Image:
    """Grid + the story's coordinates on this background."""
    g = img.copy()
    d = ImageDraw.Draw(g, "RGBA")
    try:
        font = ImageFont.truetype("DejaVuSans.ttf", 22)
    except OSError:
        font = ImageFont.load_default()
    for x in range(0, 321, 20):
        d.line([(x * S, 0), (x * S, 200 * S)], fill=(0, 0, 0, 60 if x % 100 else 130), width=1)
        d.text((x * S + 2, 2), str(x), fill=(0, 0, 0, 200), font=font)
    for y in range(0, 201, 20):
        d.line([(0, y * S), (320 * S, y * S)], fill=(0, 0, 0, 60 if y % 100 else 130), width=1)
        d.text((2, y * S + 2), str(y), fill=(0, 0, 0, 200), font=font)

    def dot(x, y, r, color, text):
        d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], outline=color, width=4)
        d.text(((x + r) * S + 4, (y - 4) * S), text, fill=color, font=font)

    for sc in story["scenes"]:
        bgs = {sc.get("backdrop")} | {c.get("backdrop") for c in sc.get("cues", []) if c.get("backdrop")}
        if f"bg:{key}" not in bgs:
            continue
        # a person shown by a cue that cuts to another backdrop stands on that backdrop
        on_bg = {p["who"]: c["backdrop"] for c in sc.get("cues", []) if c.get("backdrop")
                 for p in c.get("people", []) if p.get("show")}
        for pid, p in (sc.get("people") or {}).items():
            if p["kind"] == "stackchan" or on_bg.get(pid, sc.get("backdrop")) != f"bg:{key}":
                continue
            x, y = p["x"], p["y"]
            d.polygon([(x * S, y * S), ((x - 3) * S, (y - 6) * S), ((x + 3) * S, (y - 6) * S)], fill=(0, 90, 200, 230))
            d.text(((x + 4) * S, (y - 10) * S), f"{pid} ({p.get('pose', '')})", fill=(0, 60, 160, 255), font=font)
        it = sc.get("interaction") or {}
        for sp in it.get("spots", []):
            dot(sp["x"], sp["y"], sp.get("r", 12), (200, 30, 30, 255), f"tap:{sp['id']}")
        for item in it.get("items", []):
            dot(*item["to"], 8, (200, 100, 0, 255), f"drop:{item['id']}")
            dot(*item["from"], 5, (200, 100, 0, 255), "")
        for kind in ("pump",):
            if it.get(kind):
                dot(it[kind]["x"], it[kind]["y"], it[kind]["r"], (140, 0, 160, 255), kind)
        if it.get("slide"):
            (x0, y0), (x1, y1) = it["slide"]["from"], it["slide"]["to"]
            d.line([(x0 * S, y0 * S), (x1 * S, y1 * S)], fill=(140, 0, 160, 255), width=6)
            d.text((x1 * S + 6, y1 * S - 10), "slide", fill=(140, 0, 160, 255), font=font)
        if it.get("hold"):
            dot(it["hold"]["x"], it["hold"]["y"], 6, (140, 0, 160, 255), "hold")
        for m in sc.get("motion", []):
            if m.get("path"):
                d.line([(x * S + 24, y * S + 20) for x, y in m["path"]], fill=(255, 255, 255, 230), width=5)
        for lb in sc.get("labels", []):
            if lb.get("to"):
                d.line([(lb["x"] * S, lb["y"] * S), (lb["to"][0] * S, lb["to"][1] * S)], fill=(0, 0, 0, 200), width=3)
            d.text((lb["x"] * S, lb["y"] * S - 24), f"label {lb['text']}", fill=(0, 0, 0, 255), font=font)
    return g


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--small", help="also write 320x200 copies (bg_<key>.png) into this folder")
    args = ap.parse_args()
    story = json.loads((HERE.parents[1] / "web" / "public" / "stories" / "omusubi-kororin" / "story.json").read_text(encoding="utf-8"))
    for key, draw in BACKGROUNDS.items():
        img = draw()
        img.save(HERE / f"layout_{key}.png")
        markers(img, key, story).save(HERE / f"grid_{key}.png")
        if args.small:
            Path(args.small).mkdir(parents=True, exist_ok=True)
            img.resize((320, 200), Image.BOX).save(Path(args.small) / f"bg_{key}.png")
        print(f"layout_{key}.png, grid_{key}.png")


if __name__ == "__main__":
    main()
