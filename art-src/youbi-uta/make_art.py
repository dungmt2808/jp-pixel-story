#!/usr/bin/env python3
"""The raster props of 「ようびの うた」, drawn here pixel by pixel (no image model): seven day cards and the week board.

    cd mcp-server && uv run python ../art-src/youbi-uta/make_art.py

  * day cards (assets/items/card_<day>.png, 20x24): paper, an outline, a band in the colour of the day's element
    (月 moon, 火 fire, 水 water, 木 tree, 金 gold, 土 earth, 日 sun — what each kanji means, the lesson's reading
    tip) and the kanji in DotGothic16 (labs/mascot-motion/fonts, SIL OFL) drawn without anti-aliasing, so every
    stroke is whole pixels;
  * week board (assets/sprites/week_board/, one sheet, two frames): a wooden notice board on two posts with seven
    slots — frame 0 empty, frame 1 with the cards in. The drag targets of the game are the slot centres
    (`slot_centre`), so a card lands exactly in its slot.

Colours are the story palette (`youbi_uta` in mcp-server/palettes_custom.json): the mascot cast's own colours
(`mascot_cast`) + the few these props add. Run again after changing this file; it rewrites the PNGs and meta.json.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "mcp-server"))
import provenance  # noqa: E402
SID = "youbi-uta"
ASSETS = ROOT / "web" / "public" / "stories" / SID / "assets"
FONT = ROOT / "labs" / "mascot-motion" / "fonts" / "DotGothic16-Regular.ttf"

OUTLINE = "#2a1a14"
PAPER, PAPER_SH = "#fffaf4", "#e0dacb"
WOOD, WOOD_D, WOOD_L, WOOD_DD = "#a96d3e", "#7a4a2c", "#d9a066", "#5c3520"
PANEL, SLOT, SLOT_EDGE = "#fbe9c8", "#f4efe2", "#d9b56a"

# day: (kanji, reading, band colour, kanji colour)
DAYS = [
    ("mon", "月", "げつ", "#f2c14e", "#3d4a78"),
    ("tue", "火", "か", "#e2483d", "#a8323e"),
    ("wed", "水", "すい", "#3c8fe0", "#2c3660"),
    ("thu", "木", "もく", "#68c04c", "#3e8d3a"),
    ("fri", "金", "きん", "#f2b43c", "#7a4a2c"),
    ("sat", "土", "ど", "#a96d3e", "#5c3520"),
    ("sun", "日", "にち", "#f7943c", "#d63a52"),
]
CARD_W, CARD_H = 20, 24
# the board: 7 slots of a card's size, 2 px apart, in a panel on two posts (pivot: bottom centre)
SLOT_GAP, MARGIN = 2, 10
BOARD_W = MARGIN * 2 + 7 * CARD_W + 6 * SLOT_GAP  # 172
PANEL_H, POST_H = 36, 22
BOARD_H = PANEL_H + POST_H
SLOT_TOP = 8


def slot_centre(k: int, board_x: float, board_feet_y: float) -> tuple[float, float]:
    """centre of slot k (0 = 月) in the 320x200 frame for a board person at (board_x, board_feet_y)"""
    left = board_x - BOARD_W // 2
    top = board_feet_y - (BOARD_H - 1)
    return (left + MARGIN + k * (CARD_W + SLOT_GAP) + CARD_W / 2, top + SLOT_TOP + CARD_H / 2)


def hexrgb(h: str) -> tuple[int, int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


def glyph(ch: str, k: int = 8) -> Image.Image:
    """the kanji as 1-bit pixels on DotGothic16's own dot grid, cropped to its ink.

    The font draws its dots as vector squares: rasterized at 16 px they straddle pixel edges and strokes break. So it
    is drawn k times bigger, every phase of a k x k grid is tried, and the one whose cells are most clearly ink or
    paper gives one pixel per dot (each cell half inked or more)."""
    font = ImageFont.truetype(str(FONT), 16 * k)
    im = Image.new("L", (24 * k, 24 * k), 0)
    ImageDraw.Draw(im).text((2 * k, 0), ch, font=font, fill=255)
    w, h = im.size
    best: tuple[float, list[list[float]]] | None = None
    px_vals = list(im.getdata()) if not hasattr(im, "get_flattened_data") else list(im.get_flattened_data())
    for py in range(k):
        for px in range(k):
            rows = (h - py) // k
            cols = (w - px) // k
            cells = [[0.0] * cols for _ in range(rows)]
            for r in range(rows):
                for c in range(cols):
                    acc = 0
                    for yy in range(py + r * k, py + r * k + k):
                        base = yy * w + px + c * k
                        acc += sum(px_vals[base:base + k])
                    cells[r][c] = acc / (255 * k * k)
            fuzz = sum(min(v, 1 - v) for row in cells for v in row)
            if best is None or fuzz < best[0]:
                best = (fuzz, cells)
    assert best is not None
    cells = best[1]
    out = Image.new("1", (len(cells[0]), len(cells)), 0)
    for r, row in enumerate(cells):
        for c, v in enumerate(row):
            if v >= 0.5:
                out.putpixel((c, r), 1)
    return out.crop(out.getbbox())


def card(kanji: str, band: str, ink: str) -> Image.Image:
    im = Image.new("RGBA", (CARD_W, CARD_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, CARD_W - 1, CARD_H - 1], fill=hexrgb(PAPER), outline=hexrgb(OUTLINE))
    d.rectangle([1, 1, CARD_W - 2, 4], fill=hexrgb(band))  # the element's colour
    d.line([1, CARD_H - 2, CARD_W - 2, CARD_H - 2], fill=hexrgb(PAPER_SH))  # a little thickness at the foot
    g = glyph(kanji)
    gx = (CARD_W - g.width) // 2
    gy = 5 + (CARD_H - 2 - 5 - g.height) // 2
    ink_rgba = hexrgb(ink)
    for y in range(g.height):
        for x in range(g.width):
            if g.getpixel((x, y)):
                im.putpixel((gx + x, gy + y), ink_rgba)
    # round the corners (the outline steps in one pixel)
    for cx, cy in [(0, 0), (CARD_W - 1, 0), (0, CARD_H - 1), (CARD_W - 1, CARD_H - 1)]:
        im.putpixel((cx, cy), (0, 0, 0, 0))
    for cx, cy in [(1, 1), (CARD_W - 2, 1), (1, CARD_H - 2), (CARD_W - 2, CARD_H - 2)]:
        im.putpixel((cx, cy), hexrgb(OUTLINE))
    return im


def board(filled: bool, cards: list[Image.Image]) -> Image.Image:
    im = Image.new("RGBA", (BOARD_W, BOARD_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # posts (behind the panel's foot)
    for px in (24, BOARD_W - 30):
        d.rectangle([px, PANEL_H - 2, px + 5, BOARD_H - 1], fill=hexrgb(WOOD_D), outline=hexrgb(OUTLINE))
        d.line([px + 1, PANEL_H, px + 1, BOARD_H - 2], fill=hexrgb(WOOD))
    # the panel: an outline, a wooden frame, a cream board
    d.rectangle([0, 0, BOARD_W - 1, PANEL_H - 1], fill=hexrgb(WOOD), outline=hexrgb(OUTLINE))
    d.line([1, 1, BOARD_W - 2, 1], fill=hexrgb(WOOD_L))
    d.line([1, PANEL_H - 2, BOARD_W - 2, PANEL_H - 2], fill=hexrgb(WOOD_DD))
    d.rectangle([4, SLOT_TOP - 3, BOARD_W - 5, SLOT_TOP + CARD_H + 1], fill=hexrgb(PANEL), outline=hexrgb(WOOD_DD))
    # two nails at the top
    for nx in (6, BOARD_W - 8):
        d.rectangle([nx, 2, nx + 1, 3], fill=hexrgb(WOOD_DD))
    for k in range(7):
        x0 = MARGIN + k * (CARD_W + SLOT_GAP)
        if filled:
            im.alpha_composite(cards[k], (x0, SLOT_TOP))
            continue
        d.rectangle([x0, SLOT_TOP, x0 + CARD_W - 1, SLOT_TOP + CARD_H - 1], fill=hexrgb(SLOT))
        # a dashed edge: where a card goes
        for i in range(0, CARD_W, 2):
            d.point([(x0 + i, SLOT_TOP), (x0 + i, SLOT_TOP + CARD_H - 1)], fill=hexrgb(SLOT_EDGE))
        for i in range(0, CARD_H, 2):
            d.point([(x0, SLOT_TOP + i), (x0 + CARD_W - 1, SLOT_TOP + i)], fill=hexrgb(SLOT_EDGE))
    return im


def colours(ims: list[Image.Image]) -> set[str]:
    out = set()
    for im in ims:
        data = im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata()
        for r, g, b, a in data:
            if a:
                out.add(f"#{r:02x}{g:02x}{b:02x}")
    return out


def main() -> None:
    cards = [card(k, band, ink) for _, k, _, band, ink in DAYS]
    items = ASSETS / "items"
    items.mkdir(parents=True, exist_ok=True)
    for (day, *_), im in zip(DAYS, cards):
        im.save(items / f"card_{day}.png")
    frames = [board(False, cards), board(True, cards)]
    sdir = ASSETS / "sprites" / "week_board"
    sdir.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGBA", (BOARD_W * 2, BOARD_H), (0, 0, 0, 0))
    for i, fr in enumerate(frames):
        fr.save(sdir / f"frame_{i:02d}.png")
        sheet.alpha_composite(fr, (i * BOARD_W, 0))
    sheet.save(sdir / "spritesheet.png")
    meta = {
        "spritesheet": "spritesheet.png", "frameWidth": BOARD_W, "frameHeight": BOARD_H, "frameCount": 2,
        "palette": "youbi_uta", "frames": ["frame_00.png", "frame_01.png"],
        "pivot": {"x": BOARD_W // 2, "y": BOARD_H - 1}, "fps": 4.0,
        "clips": {"idle": {"frames": [0], "fps": 4.0, "loop": True}, "full": {"frames": [1], "fps": 4.0, "loop": True}},
        "facing": "right",
    }
    (sdir / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    # where each asset comes from (provenance.json, the validator's [No Provenance]): this script and the font;
    # recorded only when the picture changed, so a re-run with the same art leaves the records as they are
    outs = [items / f"card_{d}.png" for d, *_ in DAYS] + [sdir]
    for out in outs:
        rec = json.loads((out.parent / provenance.MANIFEST).read_text(encoding="utf-8")) if (out.parent / provenance.MANIFEST).exists() else {}
        if ((rec.get("assets") or {}).get(out.name) or {}).get("output", {}).get("sha") == provenance.path_sha(out):
            continue
        provenance.record("script", {"script": "art-src/youbi-uta/make_art.py", "asset": out.name}, output=out,
                          input_path=Path(__file__), extra_inputs={"font": FONT})
    used = colours(cards + frames)
    print(f"{len(cards)} cards, board {BOARD_W}x{BOARD_H}; colours: {' '.join(sorted(used))}")
    if "--palette" in sys.argv[1:]:
        print(json.dumps(sorted(used)))


if __name__ == "__main__":
    main()
