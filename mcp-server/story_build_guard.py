"""Where an author's edits live when a story.json is written by a script.

Some lessons are generated: `art-src/<id>/build_story.py` writes `web/public/stories/<id>/story.json` (お月見 is the
episode script ported to a lesson). The same file can be edited in タヌ Studio's lesson tab or by hand. The rule:

  * the SCRIPT is the source. An edit that must last goes into the script; story.json is its output.
  * the script never silently overwrites an edit: it records the hash of what it last wrote
    (`art-src/<id>/build_state.json`); when story.json on disk is no longer that output, it stops, lists what differs
    (by scene id) and writes nothing. Copy the edits into the script, then run it with `--force`.
  * `--force` overwrites (the edits are in git history if they were committed).

`write_built_story` is that check, for any build script.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import safe_write


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _key(item: Any, i: int) -> str:
    return str(item["id"]) if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"] else str(i)


def diff_paths(a: Any, b: Any, limit: int = 12, at: str = "") -> list[str]:
    """where two JSON values differ: list items with an `id` are matched by id (scenes[engawa_count].lines[l04].jaRuby)"""
    out: list[str] = []

    def walk(x: Any, y: Any, p: str) -> None:
        if len(out) >= limit or x == y:
            return
        if isinstance(x, dict) and isinstance(y, dict):
            for k in list(dict.fromkeys([*x.keys(), *y.keys()])):
                walk(x.get(k), y.get(k), f"{p}.{k}" if p else k)
            return
        if isinstance(x, list) and isinstance(y, list):
            xs = {_key(v, i): v for i, v in enumerate(x)}
            ys = {_key(v, i): v for i, v in enumerate(y)}
            if [*xs] != [*ys] and set(xs) == set(ys):
                out.append(f"{p} (order)")
            for k in dict.fromkeys([*xs, *ys]):
                walk(xs.get(k), ys.get(k), f"{p}[{k}]")
            return
        out.append(p or "(root)")

    walk(a, b, at)
    return out


def write_built_story(story_path: Path, text: str, state_path: Path, *, force: bool = False) -> dict[str, Any]:
    """Write a build script's story.json unless the file on disk was edited since the script last wrote it.

    Returns {"written": bool, "edited": [paths that differ between the disk and the new build]}; `edited` lists what
    an overwrite throws away (refused unless `force`)."""
    with safe_write.locked(story_path):  # the check and the write are one step against タヌ Studio's save
        return _write_built_story(story_path, text, state_path, force)


def _write_built_story(story_path: Path, text: str, state_path: Path, force: bool) -> dict[str, Any]:
    state: dict[str, Any] = {}
    if state_path.exists():
        try:
            state = json.loads(state_path.read_text(encoding="utf-8"))
        except ValueError:
            state = {}
    disk = story_path.read_text(encoding="utf-8") if story_path.exists() else None
    edited: list[str] = []
    if disk is not None and disk != text and state.get("story_sha256") != sha256(disk):
        try:
            edited = diff_paths(json.loads(text), json.loads(disk)) or ["(formatting)"]
        except ValueError:
            edited = ["(story.json is not valid JSON)"]
        if not force:
            return {"written": False, "edited": edited}
    if disk != text:
        safe_write.atomic_write_text(story_path, text)
    new_state = {"story_sha256": sha256(text), "story": str(story_path.name)}
    if state != new_state:
        safe_write.atomic_write_text(state_path, json.dumps(new_state, indent=2) + "\n")
    return {"written": True, "edited": edited}
