"""MCP tool helpers for タヌ Studio (`labs/mascot-motion/`) & procedural mascot integration."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image

import numpy as np

from palettes import PALETTES, get_palette_rgb
from pixel_processor import nearest_palette_indices, quantize_to_palette

from mascot_schema import STUDIO_FILES, load_schema, studio_file_issues

# all of these come from the TypeScript core (web/src/engine/mascot/schema.json): one schema for TS, Studio and Python
_SCHEMA = load_schema()
BUILTIN_MASCOTS = set(_SCHEMA["characters"])
MASCOT_COSTUMES = set(_SCHEMA["costumes"])
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
GUEST_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{1,23}$")
EASE_NAMES = set(_SCHEMA["eases"])
DUET_LAYERS = set(_SCHEMA["duetLayers"])
VALID_EYES = set(_SCHEMA["eyes"])
VALID_MOUTHS = set(_SCHEMA["mouths"])
BUILTIN_ACTIONS = set(_SCHEMA["actions"])
SCENE_SETS = {"plain", "village", "snow", "house", "stage", "pond", "closeup", "engawa", "moon"}  # studio.js BACKDROPS

POSE_RANGES: dict[str, tuple[float, float]] = {k: (float(v[0]), float(v[1])) for k, v in _SCHEMA["ranges"].items()}

GUEST_SCHEMA: dict[str, dict[str, Any]] = {
    "biped": {
        "ears": set(_SCHEMA["guest"]["biped"]["ears"]),
        "tail": set(_SCHEMA["guest"]["biped"]["tail"]),
        "colors": list(_SCHEMA["guest"]["biped"]["colors"]),
        "optional": set(_SCHEMA["guest"]["biped"]["optional"]),
    },
    "bird": {
        "colors": list(_SCHEMA["guest"]["bird"]["colors"]),
        "optional": set(_SCHEMA["guest"]["bird"]["optional"]),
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
    """Validate one solo motion dict against the mascot core's checkMotion rules (web/src/engine/mascot/keyframes.ts)."""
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
    """Validate one duet dict against the mascot core's checkDuet rules (web/src/engine/mascot/keyframes.ts)."""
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
    """Validate a custom biped/bird guest spec against the mascot core's checkCharacter rules (web/src/engine/mascot/cast.ts)."""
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


def pack_action_names(pack: dict[str, Any]) -> set[str]:
    """Actions a motions.json registers: solo motions by name, duets also as <name>.A / <name>.B."""
    names: set[str] = set()
    for k, v in pack.items():
        if k.startswith("_"):
            continue
        names.add(k)
        if isinstance(v, dict) and isinstance(v.get("tracks"), dict):
            names.update(f"{k}.{role}" for role in v["tracks"])
    return names


def base_cycles(pack: dict[str, Any]) -> list[str]:
    """`base` chains that loop (a -> b -> a): the runtime cannot define them in any order (packOrder leaves them out)."""
    issues: list[str] = []
    seen_cycles: set[frozenset[str]] = set()
    entry = lambda b: b.rsplit(".", 1)[0] if "." in b and b.rsplit(".", 1)[0] in pack else b  # noqa: E731
    for start in (k for k in pack if not k.startswith("_")):
        path: list[str] = []
        cur: str | None = start
        while cur is not None and cur in pack and isinstance(pack[cur], dict):
            if cur in path:
                cyc = path[path.index(cur):]
                if frozenset(cyc) not in seen_cycles:
                    seen_cycles.add(frozenset(cyc))
                    issues.append(f"[Motion] {cyc[0]}: base cycle {' → '.join([*cyc, cyc[0]])}")
                break
            path.append(cur)
            b = pack[cur].get("base")
            cur = entry(b) if isinstance(b, str) and b else None
    return issues


def story_mascot_pack_issues(cast: Any, motions: Any, known_actions: set[str]) -> list[str]:
    """The guest characters and motions a lesson carries (story.mascotCast / mascotMotions; a package copies the ones it
    plays in), checked as タヌ Studio's own: a broken one plays wrong — or idles — in every copy of the lesson.
    known_actions: what a `base` may name (code actions, the shared pack, the story's own motions)."""
    issues: list[str] = []
    if isinstance(cast, dict):
        palette = cast.get("palette")
        if palette is not None and not isinstance(palette, dict):
            issues.append("[Mascot Cast] story.mascotCast.palette: expected an object")
        for k, v in (palette if isinstance(palette, dict) else {}).items():
            if not isinstance(v, str) or not HEX_RE.match(v):
                issues.append(f"[Mascot Cast] story.mascotCast.palette.{k} = {v!r} (expected #rrggbb)")
        guests = cast.get("guests")
        if guests is not None and not isinstance(guests, dict):
            issues.append("[Mascot Cast] story.mascotCast.guests: expected an object")
        for key, spec in (guests if isinstance(guests, dict) else {}).items():
            issues.extend(f"[Mascot Cast] story.mascotCast: {i}" for i in validate_guest_spec(key, spec))
    if isinstance(motions, dict):
        for k, v in motions.items():
            if k.startswith("_"):
                continue
            is_duet = isinstance(v, dict) and "tracks" in v
            found = validate_duet_spec(k, v, known_actions=known_actions) if is_duet else validate_motion_spec(k, v, known_actions=known_actions)
            issues.extend(f"[Mascot Motion] story.mascotMotions: {i}" for i in found)
        # the player merges the shared pack and the story's own motions: a base loop can run through both
        from mascot_schema import shared_motion_pack

        shared = shared_motion_pack()
        known_loops = set(base_cycles(shared))
        issues.extend(f"[Mascot Motion] story.mascotMotions: {i}" for i in base_cycles({**shared, **motions}) if i not in known_loops)
    return issues


def validate_mascot_data(mascot_dir: str | Path) -> dict[str, Any]:
    """Validate motions.json, characters.json, and scenes.json inside a mascot studio folder."""
    mdir = Path(mascot_dir).expanduser().resolve()
    issues: list[str] = []
    stats = {"motions": 0, "duets": 0, "guests": 0, "scenes": 0}
    # a file of the wrong shape is reported, and its contents are not read further (they would crash the checks)
    data: dict[str, Any] = {}
    for fname in STUDIO_FILES:
        fp = mdir / fname
        if not fp.exists():
            continue
        try:
            obj = json.loads(fp.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            issues.append(f"[Studio File] {fname}: not JSON ({exc})")
            continue
        shape = studio_file_issues(fname, obj)
        issues.extend(shape)
        if not shape:
            data[fname] = obj

    known_chars = set(BUILTIN_MASCOTS)
    if "characters.json" in data:
        cdata = data["characters.json"]
        for k, v in (cdata.get("palette") or {}).items():
            if not isinstance(v, str) or not HEX_RE.match(v):
                issues.append(f"[Character] palette.{k} = {v!r} (expected #rrggbb)")
        for key, spec in (cdata.get("guests") or {}).items():
            stats["guests"] += 1
            known_chars.add(key)
            issues.extend(validate_guest_spec(key, spec))

    known_motion_names: set[str] = set()
    if "motions.json" in data:
        mdata = data["motions.json"]
        known_motion_names |= pack_action_names(mdata)
        issues.extend(base_cycles(mdata))
        for k, v in mdata.items():
            if k.startswith("_"):
                continue
            if isinstance(v, dict) and "tracks" in v:
                stats["duets"] += 1
                issues.extend(validate_duet_spec(k, v, known_actions=known_motion_names))
            else:
                stats["motions"] += 1
                issues.extend(validate_motion_spec(k, v, known_actions=known_motion_names))

    if "scenes.json" in data:
        sdata = data["scenes.json"]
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
    known = pack_action_names(data)
    is_duet = isinstance(motion, dict) and "tracks" in motion
    issues = validate_duet_spec(name, motion, known_actions=known) if is_duet else validate_motion_spec(name, motion, known_actions=known)
    if not issues:
        issues = base_cycles({**data, name: motion})
    if issues:
        return {"ok": False, "issues": issues}
    data[name] = motion
    _atomic_write_json(mpath, data)
    return {"ok": True, "name": name, "kind": "duet" if is_duet else "motion", "path": str(mpath)}


def palette_merges(images: list[Image.Image], palette_name: str) -> list[dict[str, Any]]:
    """Colours that a palette lock would paint the same (OKLab nearest, as quantize_to_palette): each group is one
    palette colour reached from 2+ distinct source colours, e.g. blush + strawberry + tongue -> one pink."""
    srcs: set[tuple[int, int, int]] = set()
    for im in images:
        arr = np.asarray(im.convert("RGBA"))
        vis = arr[..., 3] > 0
        srcs.update(map(tuple, np.unique(arr[..., :3][vis].reshape(-1, 3), axis=0).tolist()))
    if not srcs:
        return []
    src = np.array(sorted(srcs), dtype=np.uint8)
    pal = np.array(get_palette_rgb(palette_name), dtype=np.uint8)
    idx = nearest_palette_indices(src, pal)
    hexs = lambda c: "#%02x%02x%02x" % tuple(int(v) for v in c)  # noqa: E731
    groups: dict[int, list[str]] = {}
    for c, i in zip(src, idx):
        groups.setdefault(int(i), []).append(hexs(c))
    return [{"to": hexs(pal[i]), "from": sorted(v)} for i, v in sorted(groups.items()) if len(v) > 1]


ASSET_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
EXPORT_FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}\.png$")


def _export_file(edir: Path, name: Any, what: str) -> Path:
    """A picture the export's JSON names: a plain .png file name inside the export folder, never a path."""
    if not isinstance(name, str) or not EXPORT_FILE_RE.fullmatch(name) or ".." in name:
        raise ValueError(f"{what}: {name!r} is not a plain .png file name")
    src = edir / name
    if not src.exists():
        raise FileNotFoundError(f"{name} not found in {edir}")
    return src


def lock_mascot_export(
    export_dir: str | Path, dest_dir: str | Path, palette_name: str, register_as: str = "sprite", record_provenance: bool = True
) -> dict[str, Any]:
    """Palette-lock a タヌ Studio export (meta.json + sheet, or rig.json + body + head) into dest_dir: the asset folder,
    and what provenance replays (op "mascot_export") to rebuild it byte for byte."""
    if palette_name not in PALETTES:
        raise ValueError(f"Unknown palette '{palette_name}'. Available: {sorted(PALETTES)}")
    if register_as not in ("sprite", "rig"):
        raise ValueError("register_as must be 'sprite' or 'rig'")
    edir = Path(export_dir).expanduser().resolve()
    dest = Path(dest_dir).expanduser().resolve()
    written: list[str] = []
    if register_as == "sprite":
        meta_src = edir / "meta.json"
        if not meta_src.exists():
            raise FileNotFoundError(f"meta.json not found in {edir}")
        doc = json.loads(meta_src.read_text(encoding="utf-8"))
        pictures = [_export_file(edir, doc.get("spritesheet", "spritesheet.png"), "meta.json spritesheet")]
        doc_name = "meta.json"
    else:
        rig_src = edir / "rig.json"
        if not rig_src.exists():
            raise FileNotFoundError(f"rig.json not found in {edir}")
        doc = json.loads(rig_src.read_text(encoding="utf-8"))
        pictures = [
            _export_file(edir, (doc.get("body") or {}).get("image", "body.png"), "rig.json body.image"),
            _export_file(edir, (doc.get("head") or {}).get("sheet", "head.png"), "rig.json head.sheet"),
        ]
        doc_name = "rig.json"
    dest.mkdir(parents=True, exist_ok=True)
    opened = [Image.open(src) for src in pictures]
    try:
        merges = palette_merges(opened, palette_name)
        for src, im in zip(pictures, opened):
            dst = dest / src.name
            quantize_to_palette(im, palette_name).save(dst, format="PNG")
            written.append(str(dst))
    finally:
        for im in opened:
            im.close()
    doc["palette"] = palette_name
    _atomic_write_json(dest / doc_name, doc)
    written.append(str(dest / doc_name))
    if record_provenance:
        import provenance

        provenance.record(
            "mascot_export", {"palette_name": palette_name, "register_as": register_as}, output=dest, input_path=edir
        )
    return {"written": written, "merged": merges}


def export_mascot_to_story(
    export_dir: str | Path,
    story_dir: str | Path,
    asset_key: str,
    palette_name: str = "",
    register_as: str = "sprite",
) -> dict[str, Any]:
    """Quantize exported mascot spritesheet or rig to story palette, copy into story assets, and register in story.json.
    palette_name "" = the story's own `palette` (what the validator checks), else jp_story_master.
    asset_key names one folder (a-z 0-9 _ -); the pictures the export's JSON names must be plain file names in it.
    The asset gets a provenance.json record (pixellab_reprocess rebuilds it from the export folder)."""
    if not isinstance(asset_key, str) or not ASSET_KEY_RE.fullmatch(asset_key):
        raise ValueError(f"asset_key {asset_key!r}: use a-z 0-9 _ - (starting with a letter or digit), at most 64")
    if register_as not in ("sprite", "rig"):
        raise ValueError("register_as must be 'sprite' or 'rig'")
    sdir = Path(story_dir).expanduser().resolve()
    story_json = sdir / "story.json"
    if not palette_name:
        declared = json.loads(story_json.read_text(encoding="utf-8")).get("palette") if story_json.exists() else None
        palette_name = declared if declared and declared != "none" else "jp_story_master"
    if palette_name not in PALETTES:
        raise ValueError(f"Unknown palette '{palette_name}'. Available: {sorted(PALETTES)}")
    if not story_json.exists():
        raise FileNotFoundError(f"story.json not found in {sdir}")
    story = json.loads(story_json.read_text(encoding="utf-8"))
    assets = story.setdefault("assets", {})
    group = "sprites" if register_as == "sprite" else "rigs"
    doc_name = "meta.json" if register_as == "sprite" else "rig.json"
    res = lock_mascot_export(export_dir, sdir / "assets" / group / asset_key, palette_name, register_as)
    rel_url = f"/stories/{sdir.name}/assets/{group}/{asset_key}/{doc_name}"
    assets.setdefault(group, {})[asset_key] = rel_url
    _atomic_write_json(story_json, story)
    return {
        "ok": True,
        "register_as": register_as,
        "asset_key": asset_key,
        "palette": palette_name,
        "asset_url": rel_url,
        "written": res["written"],
        # colours the lock made identical; use palette "mascot_cast" in the story to keep them all
        "merged": res["merged"],
    }


LABS_DIR = Path(__file__).resolve().parents[1] / "labs" / "mascot-motion"


def _motion_card_cli(args: list[str], motions_json_path: str | None = None) -> dict[str, Any]:
    """Run the motion-card CLI (the same code as タヌ Studio's motioncard.js) and return its exit code and output."""
    import os
    import shutil
    import subprocess

    node = shutil.which("node")
    if not node:
        raise RuntimeError("node is not installed (the motion-card checks run the studio's JavaScript)")
    env = dict(os.environ)
    if motions_json_path:
        env["MOTIONS_JSON"] = str(Path(motions_json_path).expanduser().resolve())
    res = subprocess.run([node, str(LABS_DIR / "motion_card.mjs"), *args], capture_output=True, text=True, env=env, timeout=180)
    return {"ok": res.returncode == 0, "exit_code": res.returncode, "output": (res.stdout + res.stderr).strip()}


def export_motion_card(name: str, out_dir: str | Path, request: str = "", character: str = "tanu") -> dict[str, Any]:
    """Pack one motion for another AI: <name>.motion.json (card), <name>.frames.png (drawn frames), <name>.prompt.md."""
    out = Path(out_dir).expanduser().resolve()
    args = ["export", name, "--out", str(out), "--char", character]
    if request:
        args += ["--request", request]
    res = _motion_card_cli(args)
    res["files"] = [str(out / f"{name}.{ext}") for ext in ("motion.json", "frames.png", "prompt.md")] if res["ok"] else []
    return res


def import_motion_card(card_path: str | Path, as_name: str = "", write: bool = True, force: bool = False,
                       motions_json_path: str | None = None) -> dict[str, Any]:
    """Check an edited card (structure, loop, motion.checks on the drawn character, diff) and write it into motions.json."""
    args = ["import" if write else "check", str(Path(card_path).expanduser().resolve())]
    if as_name:
        args += ["--as", as_name]
    if force:
        args.append("--force")
    return _motion_card_cli(args, motions_json_path)
