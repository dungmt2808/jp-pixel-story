#!/usr/bin/env python3
"""Layout sketches of the seven gongitsune backgrounds, drawn from the draft's coordinates.

    python3 art-src/gongitsune/layout_guides.py      # layout_<bg>.png + grid_<bg>.png

- layout_<bg>.png (1280x800, flat shapes, no text): attach it to the background prompt as the COMPOSITION
  reference ("Repaint the attached picture in this style...", STYLE-v2 §5b), so the painting puts the den,
  the river, the window, the doorway... where the story's interactions expect them (AGENTS.md rule 5).
- grid_<bg>.png: the same sketch with a 20 px grid of the 320x200 frame and every person / tap spot / drag
  target / label of the scenes that use it, to check the painting against.
Reads story.json when the story is live, else story.draft.json. Standard library + Pillow only.
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
S = 4  # sketch scale: 320x200 frame -> 1280x800
OUT = (58, 36, 24)
GRASS, GRASS2, DIRT, WOOD, THATCH = (150, 196, 110), (122, 172, 92), (196, 160, 112), (150, 104, 66), (196, 170, 104)
RED = (214, 52, 40)  # higanbana


def P(pts):
    return [(x * S, y * S) for x, y in pts]


class Sketch:
    def __init__(self, sky):
        self.im = Image.new("RGB", (320 * S, 200 * S), sky)
        self.d = ImageDraw.Draw(self.im)

    def poly(self, pts, fill, w=1.5):
        self.d.polygon(P(pts), fill=fill, outline=OUT if w else None, width=int(w * S))

    def rect(self, x0, y0, x1, y1, fill, w=1.5):
        self.d.rectangle([x0 * S, y0 * S, x1 * S, y1 * S], fill=fill, outline=OUT if w else None, width=int(w * S))

    def oval(self, cx, cy, rx, ry, fill, w=1.5):
        self.d.ellipse([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], fill=fill,
                       outline=OUT if w else None, width=int(w * S))

    def line(self, pts, w=1.0, color=OUT):
        self.d.line(P(pts), fill=color, width=max(1, int(w * S)))

    def higanbana(self, x, y, n=5, spread=14):
        for i in range(n):
            fx, fy = x + (i * 37 % spread) - spread / 2, y + (i * 23 % 8)
            self.line([(fx, fy), (fx, fy + 9)], 0.6, (90, 140, 70))
            self.oval(fx, fy, 2.6, 2.2, RED, 0)

    def tree(self, x, ground, h, crown, color=(108, 156, 84)):
        self.rect(x - 4, ground - h, x + 4, ground, WOOD)
        self.oval(x, ground - h - crown * 0.4, crown, crown * 0.8, color)

    def house(self, x0, y0, x1, ground):
        """A thatched farmhouse front: roof, wall, nothing else (windows / doors added by the caller)."""
        mid = (x0 + x1) / 2
        self.poly([(x0 - 10, y0 + 40), (mid, y0), (x1 + 10, y0 + 40)], THATCH)
        self.rect(x0, y0 + 40, x1, ground, (222, 200, 160))


def fox_hole() -> Image.Image:
    k = Sketch((150, 170, 190))
    k.poly([(-10, 60), (120, 40), (330, 70), (330, 200), (-10, 200)], GRASS2, 0)
    k.poly([(-10, 110), (170, 96), (330, 120), (330, 200), (-10, 200)], GRASS, 0)
    for x in (24, 236, 292):
        k.tree(x, 110, 50, 26, (90, 130, 80))
    k.oval(90, 150, 52, 40, (176, 140, 96))            # the bank the den is dug into
    k.oval(90, 160, 22, 18, (44, 30, 22))               # the den opening
    for x, y in ((40, 176), (138, 176), (170, 130), (200, 182)):
        k.poly([(x - 10, y), (x, y - 16), (x + 10, y)], (82, 140, 76), 1)   # ferns (しだ)
    k.line([(-10, 188), (330, 188)], 0.6)
    return k.im


def village_field() -> Image.Image:
    k = Sketch((178, 214, 236))
    k.poly([(-10, 96), (330, 90), (330, 200), (-10, 200)], GRASS, 0)
    k.rect(8, 140, 140, 196, (150, 112, 74))            # potato field
    for y in range(148, 196, 9):
        k.line([(12, y), (136, y)], 0.8, (110, 80, 52))
    k.house(206, 26, 318, 150)                           # farmhouse with eaves (peppers hang under them)
    k.rect(230, 104, 262, 150, (120, 84, 56))
    for x in range(236, 268, 6):                         # red chili peppers drying on strings
        k.line([(x, 66), (x, 98)], 0.5)
        k.oval(x, 90, 2, 6, RED, 0)
    k.poly([(150, 200), (172, 96), (196, 96), (230, 200)], DIRT, 0)   # path
    return k.im


def riverside() -> Image.Image:
    k = Sketch((190, 208, 220))                          # after rain: soft grey-blue sky
    k.poly([(-10, 70), (330, 64), (330, 112), (-10, 116)], GRASS2, 0)   # far bank
    for x in range(20, 320, 46):
        k.higanbana(x, 100, 4, 12)
    k.poly([(-10, 112), (330, 108), (330, 166), (-10, 170)], (110, 150, 176), 1)   # the river
    k.poly([(-10, 166), (330, 162), (330, 200), (-10, 200)], GRASS, 0)  # near bank
    k.oval(206, 178, 14, 9, (196, 170, 104))             # the fish basket (びく) on the bank
    k.line([(70, 104), (70, 160)], 0.8)                  # net poles where Hyōjū stands in the water
    k.line([(102, 104), (102, 160)], 0.8)
    k.poly([(70, 120), (102, 120), (98, 150), (74, 150)], (200, 200, 190), 0.5)
    return k.im


def funeral_field() -> Image.Image:
    k = Sketch((186, 210, 226))
    k.poly([(-10, 92), (330, 88), (330, 200), (-10, 200)], GRASS, 0)
    k.poly([(-10, 124), (330, 104), (330, 118), (-10, 142)], DIRT, 0)  # the road the procession walks
    for x in range(128, 262, 14):                        # the procession, small and far, all in white
        k.rect(x, 96, x + 6, 114, (244, 244, 236), 0.5)
    k.rect(266, 84, 300, 110, (222, 200, 160))           # the temple gate in the distance
    for x in range(10, 110, 18):
        k.higanbana(x, 160, 5, 16)                       # higanbana in the foreground, Gon hides there
    for x in range(140, 320, 30):
        k.higanbana(x, 128, 3, 10)
    for x in (8, 22, 36):                                # roadside stone jizo
        k.oval(x, 176, 5, 8, (170, 170, 160))
    return k.im


def village_road() -> Image.Image:
    k = Sketch((180, 214, 236))
    k.poly([(-10, 100), (330, 96), (330, 200), (-10, 200)], GRASS, 0)
    k.poly([(-10, 172), (330, 164), (330, 200), (-10, 200)], DIRT, 0)  # the road along the front
    k.house(216, 24, 320, 184)                           # Hyōjū's house, right
    k.rect(240, 86, 266, 110, (120, 84, 56))             # its window (sardines fly in here)
    k.rect(276, 118, 300, 184, (70, 50, 36))             # its doorway (chestnuts are left here)
    k.oval(44, 170, 30, 22, (98, 150, 80))               # a bush on the left (Gon hides)
    k.tree(104, 110, 30, 18)
    return k.im


def forest() -> Image.Image:
    k = Sketch((170, 200, 170))
    k.poly([(-10, 120), (330, 116), (330, 200), (-10, 200)], (124, 150, 92), 0)
    for x, h in ((20, 90), (96, 104), (190, 96), (290, 110)):
        k.tree(x, 150, h, 30, (110, 150, 80))            # chestnut trees
    k.tree(246, 168, 80, 24, (70, 110, 70))              # a pine (matsutake grow under it)
    for x, y in ((66, 158), (124, 174)):
        for dx in (-6, 0, 6):
            k.oval(x + dx, y + 2, 3, 3, (130, 84, 50))   # chestnut burrs on the ground
    k.oval(246, 176, 5, 3, (190, 150, 110))              # matsutake
    return k.im


def hyoju_house() -> Image.Image:
    k = Sketch((120, 96, 76))                            # dim interior
    k.rect(0, 0, 320, 150, (176, 150, 116), 0)           # back wall
    k.rect(20, 40, 80, 190, (236, 226, 190))             # the open doorway, daylight outside (left)
    k.poly([(-10, 150), (230, 150), (230, 200), (-10, 200)], (150, 120, 86), 0)   # earthen floor (土間)
    k.rect(220, 128, 320, 200, (166, 116, 74))           # raised wooden floor (right)
    k.rect(290, 50, 316, 128, (90, 66, 46))              # back door (Hyōjū comes in here)
    k.rect(120, 60, 180, 100, (210, 196, 160))           # a small paper window
    k.line([(0, 150), (230, 150)], 0.8)
    return k.im


BACKGROUNDS = {"fox_hole": fox_hole, "village_field": village_field, "riverside": riverside,
               "funeral_field": funeral_field, "village_road": village_road, "forest": forest,
               "hyoju_house": hyoju_house}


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
        if sc.get("backdrop") != f"bg:{key}":
            continue
        for pid, p in (sc.get("people") or {}).items():
            if p["kind"] == "stackchan":
                continue
            x, y = p["x"], p["y"]
            d.polygon([(x * S, y * S), ((x - 3) * S, (y - 6) * S), ((x + 3) * S, (y - 6) * S)], fill=(0, 90, 200, 230))
            d.text(((x + 4) * S, (y - 10) * S), f"{sc['id']}:{pid} ({p.get('pose', '')})", fill=(0, 60, 160, 255), font=font)
        it = sc.get("interaction") or {}
        for sp in it.get("spots", []):
            dot(sp["x"], sp["y"], sp.get("r", 12), (200, 30, 30, 255), f"tap:{sp['id']}")
        for item in it.get("items", []):
            dot(*item["to"], 8, (200, 100, 0, 255), f"drop:{item['id']}")
            dot(*item["from"], 5, (200, 100, 0, 255), "")
        if it.get("pump"):
            dot(it["pump"]["x"], it["pump"]["y"], it["pump"]["r"], (140, 0, 160, 255), "pump")
        for m in sc.get("motion", []):
            for x, y in m.get("at", []):
                dot(x, y, 4, (255, 255, 255, 230), m["type"])
        for lb in sc.get("labels", []):
            if lb.get("to"):
                d.line([(lb["x"] * S, lb["y"] * S), (lb["to"][0] * S, lb["to"][1] * S)], fill=(0, 0, 0, 200), width=3)
            d.text((lb["x"] * S, lb["y"] * S - 24), "label", fill=(0, 0, 0, 255), font=font)
    return g


def main() -> None:
    live = HERE.parents[1] / "web" / "public" / "stories" / "gongitsune" / "story.json"
    story = json.loads((live if live.exists() else HERE / "story.draft.json").read_text(encoding="utf-8"))
    for key, draw in BACKGROUNDS.items():
        img = draw()
        img.save(HERE / f"layout_{key}.png")
        markers(img, key, story).save(HERE / f"grid_{key}.png")
        print(f"layout_{key}.png, grid_{key}.png")


if __name__ == "__main__":
    main()
