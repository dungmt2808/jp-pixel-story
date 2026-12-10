"""The direction kit, Python side: the same data as the player (web/src/engine/direction/directions.json).

A lesson opts in with `story.direction` (a preset, or `{preset, autoShots, visual, motion, camera, edit}`); a line may
carry a `shot` ("cu", "cu push_in", `{size, move, on, to, dur}`) and a scene a `transition` ("wipe",
`{type, dur, dir, color}`). This module:

- checks those names (`[Unknown Direction]`, `[Unknown Shot]`, `[Unknown Transition]` are errors: the player would
  ignore them silently);
- lints the cinematography an author writes by hand (warnings, the rules a camera operator / editor learns first):
  `[Jump Cut]` two still shots of one face too close in size, `[Shot Hold]` a new shot on a line too short to read,
  `[Camera Speed]` a push / pull too fast to feel, `[Shot And Camera]` both on a line, `[180 Rule]` a speaker who
  changes side between two scenes at one place, `[Establishing]` a new place opened on a close shot;
- describes the kit for agents (`describe`, the MCP tool `direction_list`).

The player's planner (shots.ts `planShots`) follows these rules by construction; the lints are for explicit shots.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
DIRECTIONS_PATH = REPO_ROOT / "web" / "src" / "engine" / "direction" / "directions.json"

DIRECTION_KEYS = {"preset", "autoShots", "visual", "motion", "camera", "edit"}
TELOP_COLORS = {"shu", "gold", "ai", "white"}
DIRS = {"left", "right", "up", "down"}


@lru_cache(maxsize=1)
def load() -> dict[str, Any]:
    return json.loads(DIRECTIONS_PATH.read_text(encoding="utf-8"))


def presets() -> list[str]:
    return list(load()["presets"].keys())


def parse_shot(v: Any) -> dict[str, Any] | None:
    """A line's `shot` as {size, move, ...}, or None when it names something the player does not know."""
    d = load()
    sizes, moves = d["shots"], d["moves"]
    if isinstance(v, str):
        words = v.split()
        if not words or len(words) > 2:
            return None
        size = move = None
        for w in words:
            if w in sizes and size is None:
                size = w
            elif w in moves and move is None:
                move = w
            else:
                return None
        return {"size": size or "mcu", "move": move or "static"}
    if isinstance(v, dict):
        if v.get("size") is not None and v["size"] not in sizes:
            return None
        if v.get("move") is not None and v["move"] not in moves:
            return None
        if v.get("to") is not None and v["to"] not in sizes:
            return None
        out = {"size": v.get("size") or "mcu", "move": v.get("move") or "static"}
        for k in ("on", "to", "dur", "handheld"):
            if v.get(k) is not None:
                out[k] = v[k]
        return out
    return None


def parse_transition(v: Any) -> dict[str, Any] | None:
    d = load()["transitions"]
    o = {"type": v} if isinstance(v, str) else v if isinstance(v, dict) else None
    if not o or o.get("type") not in d:
        return None
    return {**d[o["type"]], **{k: o[k] for k in ("dur", "dir", "color") if k in o}, "type": o["type"]}


def _transition_spec_issue(where: str, v: Any) -> str | None:
    names = sorted(load()["transitions"])
    spec = parse_transition(v)
    if spec is None:
        return f"[Unknown Transition] {where}: {json.dumps(v, ensure_ascii=False)} (use one of {names}, or {{type, dur, dir, color}})"
    if isinstance(v, dict):
        extra = set(v) - {"type", "dur", "dir", "color"}
        if extra:
            return f"[Unknown Transition] {where}: unknown keys {sorted(extra)} (type, dur, dir, color)"
        if "dur" in v and not (isinstance(v["dur"], (int, float)) and 0 <= v["dur"] <= 3):
            return f"[Unknown Transition] {where}: dur {v['dur']!r} (0-3 s)"
        if "dir" in v and v["dir"] not in DIRS:
            return f"[Unknown Transition] {where}: dir {v['dir']!r} ({sorted(DIRS)})"
        if "color" in v and not (isinstance(v["color"], str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v["color"])):
            return f"[Unknown Transition] {where}: color {v['color']!r} (#rrggbb)"
    return None


def _direction_issues(direction: Any) -> list[str]:
    d = load()
    out: list[str] = []
    names = presets()
    if isinstance(direction, str):
        if direction not in d["presets"]:
            out.append(f"[Unknown Direction] story.direction: '{direction}' (use one of {names})")
        return out
    if not isinstance(direction, dict):
        return [f"[Unknown Direction] story.direction: a preset name or {{preset, autoShots, visual, motion, camera, edit}}"]
    extra = set(direction) - DIRECTION_KEYS
    if extra:
        out.append(f"[Unknown Direction] story.direction: unknown keys {sorted(extra)} ({sorted(DIRECTION_KEYS)})")
    preset = direction.get("preset", "storybook")
    if preset not in d["presets"]:
        out.append(f"[Unknown Direction] story.direction.preset: '{preset}' (use one of {names})")
        preset = "storybook"
    p = d["presets"][preset]
    if "autoShots" in direction and not isinstance(direction["autoShots"], bool):
        out.append("[Unknown Direction] story.direction.autoShots: true or false")
    for part in ("visual", "motion", "camera", "edit"):
        val = direction.get(part)
        if val is None:
            continue
        if not isinstance(val, dict):
            out.append(f"[Unknown Direction] story.direction.{part}: an object of the preset's keys")
            continue
        unknown = set(val) - set(p[part])
        if unknown:
            out.append(f"[Unknown Direction] story.direction.{part}: unknown keys {sorted(unknown)} ({sorted(p[part])})")
    for k, v in (direction.get("camera") or {}).items() if isinstance(direction.get("camera"), dict) else []:
        if k == "handheld":
            if not isinstance(v, bool):
                out.append("[Unknown Direction] story.direction.camera.handheld: true or false")
        elif parse_shot(v) is None:
            out.append(f"[Unknown Shot] story.direction.camera.{k}: '{v}' (a size, a move or both: 'cu push_in')")
    for k, v in (direction.get("edit") or {}).items() if isinstance(direction.get("edit"), dict) else []:
        if parse_transition(v) is None:
            out.append(f"[Unknown Transition] story.direction.edit.{k}: '{v}' (use one of {sorted(d['transitions'])})")
    motion = direction.get("motion") if isinstance(direction.get("motion"), dict) else {}
    eases = {"linear"} | _bezier_names()
    for k in ("enter", "exit", "move"):
        if k in motion and motion[k] not in eases:
            out.append(f"[Unknown Direction] story.direction.motion.{k}: '{motion[k]}' (use one of {sorted(eases)})")
    for k in ("fast", "base", "slow", "stagger"):
        if k in motion and not (isinstance(motion[k], (int, float)) and 0 <= motion[k] <= 5):
            out.append(f"[Unknown Direction] story.direction.motion.{k}: {motion[k]!r} (seconds, 0-5)")
    visual = direction.get("visual") if isinstance(direction.get("visual"), dict) else {}
    if "telopColor" in visual and visual["telopColor"] not in TELOP_COLORS:
        out.append(f"[Unknown Direction] story.direction.visual.telopColor: '{visual['telopColor']}' ({sorted(TELOP_COLORS)})")
    if "telopPop" in visual and visual["telopPop"] not in ("steps", "spring"):
        out.append("[Unknown Direction] story.direction.visual.telopPop: 'steps' or 'spring'")
    if "dimListener" in visual and not (isinstance(visual["dimListener"], (int, float)) and 0.3 <= visual["dimListener"] <= 1):
        out.append("[Unknown Direction] story.direction.visual.dimListener: a brightness 0.3-1")
    return out


@lru_cache(maxsize=1)
def _bezier_names() -> frozenset[str]:
    # timing.ts BEZIERS (kept in step by tests/test_direction.py)
    src = (REPO_ROOT / "web" / "src" / "engine" / "direction" / "timing.ts").read_text(encoding="utf-8")
    block = src[src.index("export const BEZIERS"):]
    block = block[: block.index("};")]
    return frozenset(re.findall(r"^\s*(\w+):\s*\[", block, re.M))


def _scene_cast(story: dict[str, Any], scene: dict[str, Any]) -> dict[str, str]:
    """side → voice of the busts on stage in a scene (story cast + the scene's own)."""
    cast = {**(story.get("cast") or {}), **(scene.get("cast") or {})}
    sides = scene.get("actors") or (["left"] if scene.get("type") == "cinema_outro" else ["left", "right"])
    return {s: (cast.get(s) or {}).get("voice") for s in sides if isinstance(cast.get(s), dict) and (cast.get(s) or {}).get("voice")}


def _backdrop(scene: dict[str, Any]) -> str:
    return scene.get("backdrop") or scene.get("locationBadge") or ""


def _subject(line: dict[str, Any], shot: dict[str, Any], cast: dict[str, str], people: set[str]) -> str | None:
    if shot.get("on"):
        return shot["on"]
    if line.get("emoteWho") in people:
        return line["emoteWho"]
    if line.get("voice") in people:
        return line["voice"]
    return next((s for s, v in cast.items() if v == line.get("voice")), None)


def direction_issues(story: dict[str, Any]) -> tuple[list[str], list[str]]:
    """(errors, warnings) of a story's direction, shots and transitions."""
    d = load()
    rules = d["rules"]
    zoom = {k: v["zoom"] for k, v in d["shots"].items()}
    ladder = d["ladder"]
    issues: list[str] = []
    warnings: list[str] = []
    if story.get("direction") is not None:
        issues += _direction_issues(story["direction"])
    scenes = [s for s in story.get("scenes") or [] if isinstance(s, dict)]
    prev_scene: dict[str, Any] | None = None
    for sc in scenes:
        sid = sc.get("id", "?")
        if sc.get("transition") is not None:
            err = _transition_spec_issue(f"{sid}/transition", sc["transition"])
            if err:
                issues.append(err)
        people = set((sc.get("people") or {}).keys())
        cast = _scene_cast(story, sc)
        lines = [ln for ln in sc.get("lines") or [] if isinstance(ln, dict)]
        extra = []
        for ch in ((sc.get("minigame") or {}).get("choices") or []):
            if isinstance(ch, dict) and isinstance(ch.get("responseLine"), dict):
                extra.append(ch["responseLine"])
        prev: tuple[dict[str, Any], str | None] | None = None
        for i, ln in enumerate(lines + extra):
            lid = ln.get("id", f"{sid}[{i}]")
            if "shot" not in ln:
                prev = None if i < len(lines) else prev
                continue
            shot = parse_shot(ln["shot"])
            if shot is None:
                issues.append(
                    f"[Unknown Shot] {lid}: {json.dumps(ln['shot'], ensure_ascii=False)} (a size {sorted(d['shots'])}, "
                    f"a move {sorted(d['moves'])}, both like 'cu push_in', or {{size, move, on, to, dur}})"
                )
                prev = None
                continue
            on = shot.get("on")
            if on is not None and on not in ("left", "right", "both") and on not in people:
                issues.append(f"[Unknown Shot] {lid}: on '{on}' is not 'left', 'right', 'both' or a person of the scene")
            if "dur" in shot and not (isinstance(shot["dur"], (int, float)) and 0 < shot["dur"] <= 10):
                issues.append(f"[Unknown Shot] {lid}: dur {shot['dur']!r} (seconds, 0-10)")
            if ln.get("camera"):
                warnings.append(f"[Shot And Camera] {lid}: both `shot` and `camera`; the shot wins (drop `camera`)")
            if shot["move"] in ("push_in", "pull_out"):
                dur = shot.get("dur", d["moves"][shot["move"]]["dur"])
                if isinstance(dur, (int, float)) and dur < rules["minPushSec"]:
                    warnings.append(
                        f"[Camera Speed] {lid}: a {shot['move']} over {dur} s reads as a jolt, not a move "
                        f"(≥ {rules['minPushSec']} s, or a snap: {shot['move'].replace('push_in', 'zoom_in').replace('pull_out', 'zoom_out')})"
                    )
            subject = _subject(ln, shot, cast, people)
            if prev is not None and i < len(lines):
                p_shot, p_subject = prev
                if p_shot != shot:
                    dur = ln.get("durationSec")
                    if isinstance(dur, (int, float)) and dur < rules["minHoldSec"] and shot["move"] == "static":
                        warnings.append(
                            f"[Shot Hold] {lid}: a new shot on a {dur:.2f} s line cannot be read (≥ {rules['minHoldSec']} s; "
                            "keep the shot before, or make it the reaction: 'cu zoom_in')"
                        )
                    if (p_subject == subject and p_shot["move"] == "static" and shot["move"] == "static"
                            and p_shot["size"] != shot["size"]):
                        a, b = zoom[p_shot["size"]], zoom[shot["size"]]
                        if max(a, b) / min(a, b) < rules["jumpCutRatio"]:
                            warnings.append(
                                f"[Jump Cut] {lid}: {p_shot['size']} → {shot['size']} on the same subject is too small a change "
                                f"(×{max(a, b) / min(a, b):.2f} < ×{rules['jumpCutRatio']}): keep one size, or skip a step on the ladder {ladder}"
                            )
            if i < len(lines):
                prev = (shot, subject)
        # a new place opened on a close shot: the viewer does not know where they are yet
        if story.get("direction") is not None and lines and "shot" in lines[0]:
            first = parse_shot(lines[0]["shot"])
            new_place = prev_scene is None or _backdrop(prev_scene) != _backdrop(sc)
            if (first and new_place and sc.get("type") not in ("cinema_intro", "cinema_outro")
                    and first["size"] in ladder and ladder.index(first["size"]) >= ladder.index("mcu")
                    and first["move"] not in ("pull_out", "zoom_out")):
                warnings.append(
                    f"[Establishing] {sid}: a new place opens on '{lines[0]['shot']}' — show where we are first "
                    "(ws on the first line, or a pull_out from the face)"
                )
        # the 180-degree rule: at one place, a speaker keeps their side of the frame from scene to scene
        if prev_scene is not None and sc.get("type") != "cinema_intro" and prev_scene.get("type") != "cinema_intro":
            if _backdrop(prev_scene) == _backdrop(sc):
                before = {v: s for s, v in _scene_cast(story, prev_scene).items()}
                for side, voice in cast.items():
                    if before.get(voice) and before[voice] != side:
                        warnings.append(
                            f"[180 Rule] {sid}: '{voice}' was on the {before[voice]} in {prev_scene.get('id')} at the same place "
                            f"and is on the {side} now — the viewer reads it as a turn-around (keep sides, or change place / cut wide first)"
                        )
        if sc.get("type") != "cinema_intro":
            prev_scene = sc
    return issues, warnings


def describe(preset: str | None = None) -> dict[str, Any]:
    """The kit for an agent: presets (or one), shot sizes, moves, transitions, rules and how to use them."""
    d = load()
    out: dict[str, Any] = {
        "how": (
            "Set story.direction to a preset (or {preset, autoShots, visual, motion, camera, edit} to change parts of it): "
            "the player then picks a shot for every line (camera grammar), a transition for every scene change (edit "
            "grammar), times the HTML layer to the preset's motion and dims listeners by its visual hierarchy. Override "
            "one line with `shot` ('cu', 'cu push_in', {size, move, on, to, dur}) and one scene with `transition` "
            "('wipe', {type, dur, dir, color}). lesson_edit ops: set_direction, set_shot, set_transition."
        ),
        "shots": {k: {"zoom": v["zoom"], "name": v["name"], "use": v["use"]} for k, v in d["shots"].items()},
        "ladder": d["ladder"],
        "framing": {k: v for k, v in d["framing"].items() if not k.startswith("$")},
        "moves": {k: {kk: vv for kk, vv in v.items()} for k, v in d["moves"].items()},
        "transitions": d["transitions"],
        "rules": {k: v for k, v in d["rules"].items() if not k.startswith("$")},
    }
    if preset:
        if preset not in d["presets"]:
            raise ValueError(f"unknown preset '{preset}' (use one of {presets()})")
        out["presets"] = {preset: d["presets"][preset]}
    else:
        out["presets"] = {k: {"name": v["name"], "use": v["use"], "camera": v["camera"], "edit": v["edit"],
                              "tempo": v["motion"]["tempo"], "artPrompt": v["visual"]["artPrompt"]}
                          for k, v in d["presets"].items()}
    return out
