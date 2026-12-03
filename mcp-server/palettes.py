"""Curated retro pixel-art color palettes inspired by classic JRPGs and Japanese night scenes."""

from __future__ import annotations

import json
from pathlib import Path

PALETTES: dict[str, dict[str, object]] = {
    "ramen_midnight": {
        "description": "Master 24-color cozy Japanese retro adventure palette: midnight indigo, espresso outlines, warm cedar wood, lantern amber, vermilion noren, soft cream & fresh scallion green.",
        "colors": [
            "#101322",  # deep midnight ink
            "#1b223b",  # midnight navy
            "#2a3559",  # indigo mid
            "#41527d",  # slate twilight
            "#6c80ad",  # moonlight mist
            "#a7bad9",  # cool highlight
            "#241712",  # warm espresso outline (master outline!)
            "#45281c",  # dark cedar wood
            "#6e3f27",  # medium cedar wood
            "#995f39",  # warm counter oak
            "#c78b56",  # golden wood / broth light
            "#e8bc7d",  # pale noodle gold
            "#f6eed8",  # warm cream white
            "#ffe38c",  # lantern glow highlight
            "#f4a442",  # lantern amber orange
            "#d96934",  # warm burnt orange
            "#b8382c",  # vermilion noren red
            "#7a2024",  # deep crimson shadow
            "#f2c6a0",  # warm light skin
            "#d4956a",  # shaded skin
            "#a66848",  # deep skin shadow
            "#5a8c4e",  # fresh negi scallion green
            "#2f5c3a",  # deep seaweed / green shadow
            "#8f56b8",  # accent retro violet
        ],
    },
    "jp_story_master": {
        "description": "MASTER 40-color palette for all new art: the 24 ramen_midnight colors + 12 neutral greys, slate blues and earth browns (tiles, stone, wood grain, hair) extracted from the Tsuru / JLPT story art + 4 seasonal accents (sakura pinks, spring green). ramen_midnight is an exact subset, so ramen-era assets stay compliant.",
        "colors": [
            "#101322", "#1b223b", "#2a3559", "#41527d", "#6c80ad", "#a7bad9",
            "#241712", "#45281c", "#6e3f27", "#995f39", "#c78b56", "#e8bc7d",
            "#f6eed8", "#ffe38c", "#f4a442", "#d96934", "#b8382c", "#7a2024",
            "#f2c6a0", "#d4956a", "#a66848", "#5a8c4e", "#2f5c3a", "#8f56b8",
            "#100807",  # near-black warm ink
            "#595d69",  # neutral tile grey
            "#593829",  # walnut brown
            "#3a485e",  # slate shadow
            "#3a1a12",  # deep cedar
            "#a09ca6",  # pale stone grey
            "#845131",  # chestnut
            "#af7e57",  # tan wood
            "#62708a",  # rain-slate blue
            "#cda876",  # straw / tatami
            "#39373c",  # charcoal
            "#76cdd6",  # clear sky cyan
            # seasonal accents (spring / hanami scenes)
            "#fbe3e6",  # pale blossom
            "#f4b6c2",  # sakura pink
            "#e48aa0",  # deep sakura
            "#93b85a",  # spring leaf green
        ],
    },
    "midnight_tokyo": {
        "description": "Deep indigo Tokyo night sky, warm konbini amber, soft sakura pink & cream highlights.",
        "colors": [
            "#0b0e1a",  # deep night ink
            "#151b30",  # midnight navy
            "#222c4a",  # urban slate blue
            "#37476e",  # skyline mid blue
            "#5a6f9c",  # misty blue highlight
            "#9ab0d6",  # moonlight blue
            "#f5f1e6",  # warm cream white
            "#ffd875",  # warm streetlight gold
            "#f29f3d",  # konbini amber orange
            "#c95c2e",  # brick/terracotta
            "#6e2d24",  # dark wood shadow
            "#3b2421",  # deep espresso outline
            "#e86a82",  # neon sakura coral
            "#9b4dca",  # retro accent purple
            "#46b89d",  # konbini mint green
            "#226e68",  # deep teal shadow
            "#f5cba7",  # light skin tone
            "#d99b72",  # shaded skin tone
            "#8c5a3c",  # brown hair / counter wood
            "#4d3326",  # dark hair / shadow
        ],
    },
    "konbini_warm": {
        "description": "Cozy late-night convenience store interior: warm wood, fluorescent white, mint & salmon tones.",
        "colors": [
            "#12131c",
            "#24283b",
            "#3c4563",
            "#6a7799",
            "#b8c2d9",
            "#faf6eb",
            "#ffe699",
            "#f4a261",
            "#e76f51",
            "#a83c32",
            "#5e2c25",
            "#2a9d8f",
            "#70d6b8",
            "#1d5c57",
            "#f2c6a0",
            "#d4956a",
            "#7a4b32",
            "#3d251b",
            "#8f5be8",
            "#e87ea1",
        ],
    },
    "kyoto_autumn": {
        "description": "Traditional Kyoto wooden streets, vermilion torii gates, maple red and twilight blue.",
        "colors": [
            "#141019",
            "#291f33",
            "#483a59",
            "#7a6b8c",
            "#c7bdd4",
            "#f7f2e7",
            "#f2d08a",
            "#e69138",
            "#c9452c",
            "#8a2420",
            "#4a1619",
            "#7d5a3c",
            "#4f3524",
            "#2b1b14",
            "#698c4f",
            "#3a5732",
            "#f0c29e",
            "#cf9069",
        ],
    },
    "snes_rpg": {
        "description": "Classic 16-bit Japanese RPG balanced 24-color palette.",
        "colors": [
            "#0f0f1b",
            "#262b44",
            "#3a4466",
            "#5a6988",
            "#8b9bb4",
            "#c0cbdc",
            "#ffffff",
            "#ff0044",
            "#a22633",
            "#e43b44",
            "#f77622",
            "#feae34",
            "#fee761",
            "#63c74d",
            "#3e8948",
            "#265c42",
            "#193c3e",
            "#0099db",
            "#124e89",
            "#68386c",
            "#b55088",
            "#f6757a",
            "#e8b796",
            "#c28569",
        ],
    },
}


CUSTOM_PALETTES_FILE = Path(__file__).with_name("palettes_custom.json")
MASCOT_SCHEMA_FILE = Path(__file__).resolve().parents[1] / "web" / "src" / "engine" / "mascot" / "schema.json"


def _load_mascot_cast() -> None:
    """`mascot_cast`: every colour the procedural mascot renderer paints (generated into the TS core's schema.json),
    so a タヌ Studio export locked to it is lossless — blush, strawberry, tongue and eye highlights stay apart."""
    if MASCOT_SCHEMA_FILE.exists():
        colors = json.loads(MASCOT_SCHEMA_FILE.read_text(encoding="utf-8")).get("colors") or []
        if colors:
            PALETTES["mascot_cast"] = {
                "description": f"The {len(colors)} colours of the procedural mascot cast (タヌ / ピヨ / ダイフク, guests, "
                "costumes), most used first. Lossless lock for タヌ Studio exports.",
                "colors": list(colors),
            }


def _load_custom() -> None:
    """Palettes created with pixellab_extract_palette(save_as=...) live in palettes_custom.json."""
    if CUSTOM_PALETTES_FILE.exists():
        for name, info in json.loads(CUSTOM_PALETTES_FILE.read_text(encoding="utf-8")).items():
            PALETTES.setdefault(name, info)


def save_custom_palette(name: str, colors: list[str], description: str) -> None:
    if name in PALETTES and name not in _custom_names():
        raise ValueError(f"'{name}' is a built-in palette; choose another name.")
    data = json.loads(CUSTOM_PALETTES_FILE.read_text(encoding="utf-8")) if CUSTOM_PALETTES_FILE.exists() else {}
    data[name] = {"description": description, "colors": colors}
    CUSTOM_PALETTES_FILE.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    PALETTES[name] = data[name]


def _custom_names() -> set[str]:
    if not CUSTOM_PALETTES_FILE.exists():
        return set()
    return set(json.loads(CUSTOM_PALETTES_FILE.read_text(encoding="utf-8")).keys())


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    """Convert a #RRGGBB hex string into an (R, G, B) tuple."""
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def get_palette_rgb(name: str) -> list[tuple[int, int, int]]:
    """Return a list of (R, G, B) tuples for a named palette."""
    if name not in PALETTES:
        available = ", ".join(sorted(PALETTES.keys()))
        raise ValueError(f"Unknown palette '{name}'. Available: {available}")
    colors = PALETTES[name]["colors"]
    assert isinstance(colors, list)
    return [hex_to_rgb(c) for c in colors]


_load_mascot_cast()
_load_custom()
