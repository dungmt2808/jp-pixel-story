"""One schema for the procedural mascot cast, read from the TypeScript core.

`web/src/engine/mascot/schema.json` is GENERATED from web/src/engine/mascot/*.ts by
`cd web && node scripts/gen_mascot_schema.mjs` (`npm test` fails when it is stale), so the validator, the MCP mascot
tools and タヌ Studio no longer keep their own copies of the characters, costumes, actions, pose ranges, eyes and
mouths. The shared motion pack is タヌ Studio's `labs/mascot-motion/motions.json` (also bundled into the web app).
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = REPO_ROOT / "web" / "src" / "engine" / "mascot" / "schema.json"
SHARED_MOTIONS_PATH = REPO_ROOT / "labs" / "mascot-motion" / "motions.json"
SHARED_CHARACTERS_PATH = REPO_ROOT / "labs" / "mascot-motion" / "characters.json"


def _studio_file(env: str, default: Path) -> Path:
    """タヌ Studio's data, or the copy MOTIONS_JSON / CHARACTERS_JSON names (the Studio's CLIs read the same variables:
    a scratch copy is then checked against itself, e.g. a guest the MCP tools just imported into it)"""
    return Path(os.environ[env]).expanduser().resolve() if os.environ.get(env) else default

# generic people poses the stage maps onto mascot actions ("stand" -> idle; jump has no mascot action and idles)
PERSON_POSES = {"stand", "walk", "run", "sit", "wave", "jump"}


@lru_cache(maxsize=1)
def load_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def motion_pack_actions(pack: Any) -> set[str]:
    """Action names a motion pack registers: a solo motion by its name, a duet as <name>.A / <name>.B."""
    names: set[str] = set()
    for k, v in (pack or {}).items() if isinstance(pack, dict) else ():
        if k.startswith("_"):
            continue
        if isinstance(v, dict) and "tracks" in v:
            names.update(f"{k}.{role}" for role in (v.get("tracks") or {}))
        else:
            names.add(k)
    return names


def shared_motion_pack() -> dict[str, Any]:
    path = _studio_file("MOTIONS_JSON", SHARED_MOTIONS_PATH)
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def shared_guest_keys() -> set[str]:
    path = _studio_file("CHARACTERS_JSON", SHARED_CHARACTERS_PATH)
    if not path.exists():
        return set()
    guests = json.loads(path.read_text(encoding="utf-8")).get("guests") or {}
    return set(guests) if isinstance(guests, dict) else set()


def known_mascot_actions(story_motions: Any = None) -> set[str]:
    """Every action a `mascot:<key>` person / bust can play: code actions + the shared pack + the story's own pack."""
    return (
        set(load_schema()["actions"])
        | motion_pack_actions(shared_motion_pack())
        | motion_pack_actions(story_motions)
    )
