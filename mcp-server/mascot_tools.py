"""MCP tool helpers for タヌ Studio (`labs/mascot-motion/`) & procedural mascot integration."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image

from palettes import PALETTES
from pixel_processor import quantize_to_palette

BUILTIN_MASCOTS = {"tanu", "piyo", "daifuku", "neko", "tsuru"}
MASCOT_COSTUMES = {"ojiisan", "ojiisan+kasa", "obaasan", "musume"}
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
GUEST_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{1,23}$")
EASE_NAMES = {"linear", "in", "out", "inOut", "back", "bounce", "step"}
DUET_LAYERS = {"auto", "AB", "BA", "splitA", "splitB"}
VALID_EYES = {"dot", "blink", "happy", "closed", "wide", "squeeze", "sad", "spiral", "star", "teary"}
VALID_MOUTHS = {
    "smile", "w", "open", "a", "e", "i", "o", "u", "flat", "wavy", "frown", "grin", "chomp", "chew", "small", "wail",
}
BUILTIN_ACTIONS = {
    "idle", "walk", "run", "roll", "hop", "happy", "wave", "bow", "surprise", "cry", "laugh",
    "eat", "sleep", "think", "catch", "point", "nod", "yawn", "lookup", "talk", "fly",
    "trapped", "weave", "knock", "shiver", "peek", "sit",
}
SCENE_SETS = {"plain", "village", "snow", "house", "stage", "pond", "closeup", "engawa", "moon"}

POSE_RANGES: dict[str, tuple[float, float]] = {
    "armL": (-1.2, 3.2),
    "armR": (-1.2, 3.2),
    "armFront": (0.0, 1.0),
    "armMain": (0.0, 1.0),
    "armRLen": (0.6, 2.8),
    "armLLen": (0.6, 6.0),
    "reachR": (0.0, 1.0),
    "reachL": (0.0, 1.0),
    "armRX": (-3.0, 4.5),
    "armRY": (-3.0, 4.0),
    "armRBend": (-1.0, 1.0),
    "x": (-80.0, 80.0),
    "gait": (0.0, 1.0),
    "lean": (-0.8, 0.8),
    "sq": (-0.3, 0.3),
    "hop": (0.0, 30.0),
    "headTilt": (-0.5, 0.5),
    "headX": (-3.0, 3.0),
    "headY": (-4.0, 4.0),
    "legL": (-2.0, 5.0),
    "legR": (-2.0, 5.0),
    "footLx": (-5.0, 5.0),
    "footRx": (-5.0, 5.0),
    "tail": (-2.0, 2.0),
    "leaf": (-1.5, 1.5),
    "turn": (0.0, 1.0),
    "lookX": (-1.0, 1.0),
    "lookY": (-1.0, 1.0),
    "blush": (0.0, 2.0),
    "cheek": (0.0, 1.5),
    "rodA": (-3.2, 1.2),
    "rodBend": (0.0, 1.2),
    "tears": (0.0, 1.5),
    "worry": (0.0, 1.0),
}

GUEST_SCHEMA: dict[str, dict[str, Any]] = {
    "biped": {
        "ears": {"round", "pointy", "long", "eyes", "none"},
        "tail": {"bushy", "curl", "none"},
        "colors": ["fur", "furD", "furL", "belly", "bellyD", "dark", "darkD", "ear", "nose", "paw"],
        "optional": {"ear", "nose", "paw"},
    },
    "bird": {
        "colors": ["body", "bodyD", "tail", "tip", "neck", "crown", "beak", "beakD", "leg"],
        "optional": set(),
    },
}


def _atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(raw)
        os.replace(tmp_name, path)
    finally:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)


def _check_ease(spec: Any) -> bool:
    if isinstance(spec, str):
        return spec in EASE_NAMES
    if isinstance(spec, list) and len(spec) == 4 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in spec):
        x1, y1, x2, y2 = spec
        return 0 <= x1 <= 1 and 0 <= x2 <= 1 and -2 <= y1 <= 3 and -2 <= y2 <= 3
    return False


def validate_motion_spec(name: str, m: Any, known_actions: set[str] | None = None) -> list[str]:
    """Validate one solo motion dict against keyframes.js schema."""
    issues: list[str] = []
    if not isinstance(m, dict):
        return [f"[Motion] {name}: expected object"]
    dur = m.get("dur")
    if not isinstance(dur, (int, float)) or isinstance(dur, bool) or not (0 < dur <= 20):
        issues.append(f"[Motion] {name}: dur {dur!r} not in (0, 20]")
        dur_num = 20.0
    else:
        dur_num = float(dur)
    if m.get("interp") is not None and m["interp"] not in ("hold", "channel"):
        issues.append(f"[Motion] {name}: interp must be 'hold' or 'channel'")
    keys = m.get("keys")
    if not isinstance(keys, list) or len(keys) < 2:
        issues.append(f"[Motion] {name}: needs at least 2 keys")
        keys = []
    last_t = -1.0
    for idx, k in enumerate(keys):
        if not isinstance(k, dict):
            issues.append(f"[Motion] {name}/keys[{idx}]: expected object")
            continue
        kt = k.get("t")
        if not isinstance(kt, (int, float)) or isinstance(kt, bool) or not (0 <= kt <= dur_num + 1e-6) or kt < last_t:
            issues.append(f"[Motion] {name}: key t={kt!r} out of order / range")
        else:
            last_t = float(kt)
        for f, v in k.items():
            if f == "t":
                continue
            if f == "ease":
                if not _check_ease(v):
                    issues.append(f"[Motion] {name}: unknown ease {v!r}")
            elif f == "eases":
                if not isinstance(v, dict):
                    issues.append(f"[Motion] {name}: eases must be an object")
                else:
                    for ef, ev in v.items():
                        if ef not in POSE_RANGES and ef not in ("eyes", "mouth"):
                            issues.append(f"[Motion] {name}: eases.{ef} unknown field")
                        elif not _check_ease(ev):
                            issues.append(f"[Motion] {name}: eases.{ef} invalid ease {ev!r}")
            elif f == "eyes":
                if v not in VALID_EYES:
                    issues.append(f"[Motion] {name}: unknown eyes {v!r}")
            elif f == "mouth":
                if v not in VALID_MOUTHS:
                    issues.append(f"[Motion] {name}: unknown mouth {v!r}")
            elif f == "emit":
                continue
            else:
                r = POSE_RANGES.get(f)
                if r is None:
                    issues.append(f"[Motion] {name}: unknown field '{f}'")
                elif not isinstance(v, (int, float)) or isinstance(v, bool) or not (r[0] <= v <= r[1]):
                    issues.append(f"[Motion] {name}: {f}={v!r} outside {r}")
    base = m.get("base")
    if base is not None:
        allowed_bases = BUILTIN_ACTIONS | (known_actions or set())
        if base not in allowed_bases:
            issues.append(f"[Motion] {name}: unknown base '{base}'")
    main = m.get("main")
    if main is not None and main not in ("R", "L"):
        issues.append(f"[Motion] {name}: main must be 'R' or 'L'")
    return issues


def validate_duet_spec(name: str, d: Any, known_actions: set[str] | None = None) -> list[str]:
    """Validate one duet dict against keyframes.js checkDuet rules."""
    issues: list[str] = []
    if not isinstance(d, dict):
        return [f"[Duet] {name}: expected object"]
    tracks = d.get("tracks")
    if not isinstance(tracks, dict) or "A" not in tracks or "B" not in tracks:
        issues.append(f"[Duet] {name}: a duet needs tracks A and B")
        tracks = tracks if isinstance(tracks, dict) else {}
    sep = d.get("sep")
    if sep is not None and (not isinstance(sep, (int, float)) or isinstance(sep, bool) or not (5 <= sep <= 120)):
        issues.append(f"[Duet] {name}: sep {sep!r} not in [5, 120]")
    lo = d.get("layerOrder")
    if lo is not None and lo not in DUET_LAYERS:
        issues.append(f"[Duet] {name}: layerOrder {lo!r} not in {sorted(DUET_LAYERS)}")
    main_map = d.get("main") if isinstance(d.get("main"), dict) else {}
    for role in ("A", "B"):
        if role in tracks:
            issues.extend(
                validate_motion_spec(
                    f"{name}.{role}",
                    {
                        "dur": d.get("dur"),
                        "interp": d.get("interp"),
                        "base": d.get("base"),
                        "main": main_map.get(role),
                        "keys": tracks[role],
                    },
                    known_actions=known_actions,
                )
            )
    for role, c in (d.get("contact") or {}).items():
        if role not in ("A", "B"):
            issues.append(f"[Duet] {name}: contact role '{role}' (A or B)")
            continue
        if not isinstance(c, dict):
            issues.append(f"[Duet] {name}: contact.{role} must be object")
            continue
        for hand, v in c.items():
            if hand not in ("R", "L"):
                issues.append(f"[Duet] {name}: contact.{role}.{hand} (R or L)")
            elif (
                not isinstance(v, list)
                or not (2 <= len(v) <= 3)
                or not all(isinstance(n, (int, float)) and not isinstance(n, bool) and abs(n) <= 40 for n in v)
            ):
                issues.append(f"[Duet] {name}: contact.{role}.{hand} = [x, y, maxLen?] within +-40")
    return issues


def validate_guest_spec(key: str, spec: Any) -> list[str]:
    """Validate a custom biped/bird guest spec against mascots.js checkCharacter rules."""
    issues: list[str] = []
    if not GUEST_KEY_RE.match(key):
        issues.append(f"[Character] {key}: key must match ^[a-z][a-z0-9_]{{1,23}}$")
    if not isinstance(spec, dict):
        return issues + [f"[Character] {key}: spec must be an object"]
    kind = spec.get("kind")
    schema = GUEST_SCHEMA.get(str(kind))
    if not schema:
        return issues + [f"[Character] {key}: kind must be 'biped' or 'bird'"]
    if not spec.get("name") or not isinstance(spec["name"], str):
        issues.append(f"[Character] {key}: needs a name")
    colors = spec.get("colors") if isinstance(spec.get("colors"), dict) else {}
    for c in schema["colors"]:
        val = colors.get(c)
        if val is None:
            if c not in schema["optional"]:
                issues.append(f"[Character] {key}: colors.{c} missing")
        elif not isinstance(val, str) or not HEX_RE.match(val):
            issues.append(f"[Character] {key}: colors.{c} = {val!r} (expected #rrggbb)")
    if kind == "biped":
        if spec.get("ears") and spec["ears"] not in schema["ears"]:
            issues.append(f"[Character] {key}: ears {spec['ears']!r} not in {sorted(schema['ears'])}")
        if spec.get("tail") and spec["tail"] not in schema["tail"]:
            issues.append(f"[Character] {key}: tail {spec['tail']!r} not in {sorted(schema['tail'])}")
        if spec.get("bowtie") and (not isinstance(spec["bowtie"], str) or not HEX_RE.match(spec["bowtie"])):
            issues.append(f"[Character] {key}: bowtie must be #rrggbb")
        h = spec.get("height")
        if h is not None and (not isinstance(h, (int, float)) or isinstance(h, bool) or not (24 <= h <= 44)):
            issues.append(f"[Character] {key}: height {h!r} not in 24..44")
    return issues


def validate_mascot_data(mascot_dir: str | Path) -> dict[str, Any]:
    """Validate motions.json, characters.json, and scenes.json inside a mascot studio folder."""
    mdir = Path(mascot_dir).expanduser().resolve()
    issues: list[str] = []
    stats = {"motions": 0, "duets": 0, "guests": 0, "scenes": 0}

    chars_path = mdir / "characters.json"
    known_chars = set(BUILTIN_MASCOTS)
    if chars_path.exists():
        cdata = json.loads(chars_path.read_text(encoding="utf-8"))
        for k, v in (cdata.get("palette") or {}).items():
            if not isinstance(v, str) or not HEX_RE.match(v):
                issues.append(f"[Character] palette.{k} = {v!r} (expected #rrggbb)")
        for key, spec in (cdata.get("guests") or {}).items():
            stats["guests"] += 1
            known_chars.add(key)
            issues.extend(validate_guest_spec(key, spec))

    motions_path = mdir / "motions.json"
    known_motion_names: set[str] = set()
    if motions_path.exists():
        mdata = json.loads(motions_path.read_text(encoding="utf-8"))
        for k in mdata:
            if not k.startswith("_"):
                known_motion_names.add(k)
        for k, v in mdata.items():
            if k.startswith("_"):
                continue
            if isinstance(v, dict) and "tracks" in v:
                stats["duets"] += 1
                issues.extend(validate_duet_spec(k, v, known_actions=known_motion_names))
            else:
                stats["motions"] += 1
                issues.extend(validate_motion_spec(k, v, known_actions=known_motion_names))

    scenes_path = mdir / "scenes.json"
    if scenes_path.exists():
        sdata = json.loads(scenes_path.read_text(encoding="utf-8"))
        for sname, sc in (sdata.get("scenes") or {}).items():
            stats["scenes"] += 1
            if not isinstance(sc, dict):
                issues.append(f"[Scene] {sname}: expected object")
                continue
            bset = sc.get("set")
            if bset not in SCENE_SETS:
                issues.append(f"[Scene] {sname}: unknown set '{bset}' (use {sorted(SCENE_SETS)})")
            for idx, actor in enumerate(sc.get("actors") or []):
                who = actor.get("who")
                if who not in known_chars:
                    issues.append(f"[Scene] {sname}/actors[{idx}]: unknown who '{who}'")
                act = actor.get("action")
                if act and act not in BUILTIN_ACTIONS and act not in known_motion_names:
                    issues.append(f"[Scene] {sname}/actors[{idx}]: unknown action '{act}'")
                cos = actor.get("costume")
                if cos and cos not in MASCOT_COSTUMES:
                    issues.append(f"[Scene] {sname}/actors[{idx}]: unknown costume '{cos}'")

    return {"ok": len(issues) == 0, "mascot_dir": str(mdir), "issues": issues, "stats": stats}


def register_mascot_guest(key: str, spec: dict[str, Any], characters_json_path: str | Path) -> dict[str, Any]:
    """Validate and atomically add/update a custom guest character in characters.json."""
    if key in BUILTIN_MASCOTS:
        return {"ok": False, "issues": [f"[Character] {key}: cannot overwrite built-in mascot"]}
    issues = validate_guest_spec(key, spec)
    if issues:
        return {"ok": False, "issues": issues}
    cpath = Path(characters_json_path).expanduser().resolve()
    data = json.loads(cpath.read_text(encoding="utf-8")) if cpath.exists() else {"palette": {}, "guests": {}}
    guests = data.setdefault("guests", {})
    guests[key] = spec
    _atomic_write_json(cpath, data)
    return {"ok": True, "key": key, "path": str(cpath), "guest_count": len(guests)}


def upsert_mascot_motion(name: str, motion: dict[str, Any], motions_json_path: str | Path) -> dict[str, Any]:
    """Validate and atomically insert/update a solo motion or duet in motions.json."""
    if not name or name.startswith("_") or "." in name:
        return {"ok": False, "issues": [f"[Motion] invalid motion name {name!r}"]}
    mpath = Path(motions_json_path).expanduser().resolve()
    data = json.loads(mpath.read_text(encoding="utf-8")) if mpath.exists() else {"_doc": ""}
    known = {k for k in data if not k.startswith("_")}
    is_duet = isinstance(motion, dict) and "tracks" in motion
    issues = validate_duet_spec(name, motion, known_actions=known) if is_duet else validate_motion_spec(name, motion, known_actions=known)
    if issues:
        return {"ok": False, "issues": issues}
    data[name] = motion
    _atomic_write_json(mpath, data)
    return {"ok": True, "name": name, "kind": "duet" if is_duet else "motion", "path": str(mpath)}


def export_mascot_to_story(
    export_dir: str | Path,
    story_dir: str | Path,
    asset_key: str,
    palette_name: str = "jp_story_master",
    register_as: str = "sprite",
) -> dict[str, Any]:
    """Quantize exported mascot spritesheet or rig to story palette, copy into story assets, and register in story.json."""
    if palette_name not in PALETTES:
        raise ValueError(f"Unknown palette '{palette_name}'. Available: {sorted(PALETTES)}")
    if register_as not in ("sprite", "rig"):
        raise ValueError("register_as must be 'sprite' or 'rig'")
    edir = Path(export_dir).expanduser().resolve()
    sdir = Path(story_dir).expanduser().resolve()
    story_json = sdir / "story.json"
    if not story_json.exists():
        raise FileNotFoundError(f"story.json not found in {sdir}")
    story = json.loads(story_json.read_text(encoding="utf-8"))
    assets = story.setdefault("assets", {})
    written: list[str] = []

    if register_as == "sprite":
        meta_src = edir / "meta.json"
        if not meta_src.exists():
            raise FileNotFoundError(f"meta.json not found in {edir}")
        meta = json.loads(meta_src.read_text(encoding="utf-8"))
        sheet_name = meta.get("spritesheet", "spritesheet.png")
        sheet_src = edir / sheet_name
        if not sheet_src.exists():
            raise FileNotFoundError(f"{sheet_name} not found in {edir}")
        dest_dir = sdir / "assets" / "sprites" / asset_key
        dest_dir.mkdir(parents=True, exist_ok=True)
        with Image.open(sheet_src) as im:
            locked = quantize_to_palette(im, palette_name)
            sheet_dst = dest_dir / sheet_name
            locked.save(sheet_dst, format="PNG")
            written.append(str(sheet_dst))
        meta["palette"] = palette_name
        meta_dst = dest_dir / "meta.json"
        _atomic_write_json(meta_dst, meta)
        written.append(str(meta_dst))
        rel_url = f"/stories/{sdir.name}/assets/sprites/{asset_key}/meta.json"
        assets.setdefault("sprites", {})[asset_key] = rel_url
    else:
        rig_src = edir / "rig.json"
        if not rig_src.exists():
            raise FileNotFoundError(f"rig.json not found in {edir}")
        rig = json.loads(rig_src.read_text(encoding="utf-8"))
        body_name = (rig.get("body") or {}).get("image", "body.png")
        head_name = (rig.get("head") or {}).get("sheet", "head.png")
        body_src = edir / body_name
        head_src = edir / head_name
        if not body_src.exists() or not head_src.exists():
            raise FileNotFoundError(f"body/head images not found in {edir}")
        dest_dir = sdir / "assets" / "rigs" / asset_key
        dest_dir.mkdir(parents=True, exist_ok=True)
        for fname, src in ((body_name, body_src), (head_name, head_src)):
            with Image.open(src) as im:
                locked = quantize_to_palette(im, palette_name)
                dst = dest_dir / fname
                locked.save(dst, format="PNG")
                written.append(str(dst))
        rig["palette"] = palette_name
        rig_dst = dest_dir / "rig.json"
        _atomic_write_json(rig_dst, rig)
        written.append(str(rig_dst))
        rel_url = f"/stories/{sdir.name}/assets/rigs/{asset_key}/rig.json"
        assets.setdefault("rigs", {})[asset_key] = rel_url

    _atomic_write_json(story_json, story)
    return {
        "ok": True,
        "register_as": register_as,
        "asset_key": asset_key,
        "palette": palette_name,
        "asset_url": rel_url,
        "written": written,
    }
