"""Tests for mcp-server/mascot_tools.py (P2 MCP studio tools & palette-locked export)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from PIL import Image

from content_validator import validate_story_folder
from mascot_tools import (
    export_mascot_to_story,
    register_mascot_guest,
    upsert_mascot_motion,
    validate_mascot_data,
)


def _setup_story_catalog(tmp_path: Path, story_id: str = "demo") -> tuple[Path, Path]:
    pub = tmp_path / "public"
    sdir = pub / "stories" / story_id
    sdir.mkdir(parents=True)
    (pub / "stories" / "index.json").write_text(
        json.dumps({"stories": [{"id": story_id, "category": "story", "kind": "engine"}]}),
        encoding="utf-8",
    )
    story = {
        "id": story_id,
        "engine": "cinema",
        "palette": "jp_story_master",
        "series": "s",
        "titleJa": "てすと",
        "titleVi": "test",
        "level": "N5",
        "author": "a",
        "voices": {},
        "characterCard": {"nameJa": "てすと", "subtitle": "sub", "facts": []},
        "assets": {"backgrounds": {}, "portraits": {}},
        "scenes": [{"id": "s1", "type": "cinema_intro", "lines": []}],
        "reading": {"sectionTitle": "r", "subtitle": "s", "sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    return pub, sdir


def test_validate_mascot_data_on_real_studio_dir() -> None:
    real_dir = Path(__file__).resolve().parents[2] / "labs" / "mascot-motion"
    res = validate_mascot_data(real_dir)
    assert res["ok"] is True, f"Real mascot studio data had issues: {res['issues']}"
    assert res["stats"]["motions"] > 0
    assert res["stats"]["duets"] > 0
    assert res["stats"]["scenes"] > 0


def test_validate_mascot_data_flags_schema_and_curve_errors(tmp_path: Path) -> None:
    (tmp_path / "characters.json").write_text(
        json.dumps(
            {
                "palette": {"tan": "badhex"},
                "guests": {
                    "bad_fox": {
                        "kind": "biped",
                        "name": "キツネ",
                        "colors": {"fur": "#112233"},
                    }
                },
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "motions.json").write_text(
        json.dumps(
            {
                "bad_motion": {
                    "dur": 1.0,
                    "keys": [
                        {"t": 0, "hop": 0},
                        {"t": 1.0, "hop": 99, "ease": [1.5, 0, 0.5, 1]},
                    ],
                },
                "bad_duet": {
                    "dur": 1.0,
                    "layerOrder": "weird",
                    "tracks": {
                        "A": [{"t": 0, "lean": 0}, {"t": 1.0, "lean": 0.1}],
                        "B": [{"t": 0, "lean": 0}, {"t": 1.0, "lean": -0.1}],
                    },
                },
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "scenes.json").write_text(
        json.dumps(
            {
                "scenes": {
                    "sc1": {
                        "set": "mars",
                        "actors": [{"who": "unknown_who", "action": "missing_act", "costume": "ninja"}],
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    res = validate_mascot_data(tmp_path)
    assert res["ok"] is False
    joined = " | ".join(res["issues"])
    for needle in (
        "palette.tan",
        "bad_fox: colors.furD missing",
        "bad_motion: hop=99",
        "bad_motion: unknown ease [1.5, 0, 0.5, 1]",
        "bad_duet: layerOrder 'weird'",
        "sc1: unknown set 'mars'",
        "unknown who 'unknown_who'",
        "unknown action 'missing_act'",
        "unknown costume 'ninja'",
    ):
        assert needle in joined, f"Expected {needle!r} in {joined}"


def test_register_guest_and_upsert_motion_roundtrip(tmp_path: Path) -> None:
    cpath = tmp_path / "characters.json"
    cpath.write_text(json.dumps({"palette": {}, "guests": {}}), encoding="utf-8")

    bad_guest = register_mascot_guest("tanu", {"kind": "biped", "name": "x", "colors": {}}, cpath)
    assert bad_guest["ok"] is False

    valid_spec = {
        "kind": "biped",
        "name": "カエル",
        "ears": "eyes",
        "tail": "none",
        "colors": {
            "fur": "#78c870",
            "furD": "#509c48",
            "furL": "#a8e69a",
            "belly": "#f6f0c8",
            "bellyD": "#ded4a0",
            "dark": "#3b7c38",
            "darkD": "#2a5a28",
        },
    }
    ok_guest = register_mascot_guest("kaeru", valid_spec, cpath)
    assert ok_guest["ok"] is True
    assert json.loads(cpath.read_text(encoding="utf-8"))["guests"]["kaeru"]["name"] == "カエル"

    mpath = tmp_path / "motions.json"
    mpath.write_text(json.dumps({"_doc": "test"}), encoding="utf-8")
    bad_motion = upsert_mascot_motion("nope", {"dur": 1, "keys": [{"t": 0}]}, mpath)
    assert bad_motion["ok"] is False

    valid_motion = {
        "dur": 1.0,
        "loop": True,
        "interp": "channel",
        "keys": [
            {"t": 0, "armR": 0.1},
            {"t": 0.5, "armR": 1.8, "eases": {"armR": [0.42, 0, 0.58, 1]}},
            {"t": 1.0, "armR": 0.1},
        ],
    }
    ok_motion = upsert_mascot_motion("wave_hi", valid_motion, mpath)
    assert ok_motion["ok"] is True
    assert validate_mascot_data(tmp_path)["ok"] is True


def test_export_mascot_to_story_palette_locks_sprite_and_rig(tmp_path: Path) -> None:
    pub, sdir = _setup_story_catalog(tmp_path)

    # 1) Sprite export with off-palette magenta & electric cyan pixels
    sprite_exp = tmp_path / "exp_sprite"
    sprite_exp.mkdir()
    sheet = Image.new("RGBA", (32, 16), (0, 0, 0, 0))
    for y in range(16):
        for x in range(16):
            sheet.putpixel((x, y), (255, 0, 255, 255))
            sheet.putpixel((x + 16, y), (0, 255, 255, 255))
    sheet.save(sprite_exp / "spritesheet.png")
    (sprite_exp / "meta.json").write_text(
        json.dumps(
            {
                "spritesheet": "spritesheet.png",
                "frameWidth": 16,
                "frameHeight": 16,
                "frameCount": 2,
                "fps": 6,
                "clips": {"idle": {"frames": [0, 1], "fps": 6, "loop": True}},
            }
        ),
        encoding="utf-8",
    )
    res_sprite = export_mascot_to_story(sprite_exp, sdir, "tanu_walk", palette_name="jp_story_master", register_as="sprite")
    assert res_sprite["ok"] is True
    assert res_sprite["asset_url"] == "/stories/demo/assets/sprites/tanu_walk/meta.json"

    # 2) Bust+Rig export with off-palette pixels in body.png and head.png
    rig_exp = tmp_path / "exp_rig"
    rig_exp.mkdir()
    Image.new("RGBA", (16, 16), (255, 10, 220, 255)).save(rig_exp / "body.png")
    Image.new("RGBA", (64, 9), (10, 250, 200, 255)).save(rig_exp / "head.png")
    (rig_exp / "rig.json").write_text(
        json.dumps(
            {
                "version": 1,
                "frameWidth": 16,
                "frameHeight": 16,
                "neckRow": 9,
                "neckExtension": 3,
                "pivot": {"x": 8, "y": 16},
                "body": {"image": "body.png"},
                "head": {"sheet": "head.png", "frameHeight": 9, "frameCount": 4},
                "fps": 6,
                "clips": {"idle": {"frames": [0, 2], "fps": 3, "loop": True}, "talk": {"frames": [1, 0, 3, 0], "fps": 6, "loop": True}},
            }
        ),
        encoding="utf-8",
    )
    res_rig = export_mascot_to_story(rig_exp, sdir, "tanu_bust", palette_name="jp_story_master", register_as="rig")
    assert res_rig["ok"] is True
    assert res_rig["asset_url"] == "/stories/demo/assets/rigs/tanu_bust/rig.json"

    val = validate_story_folder(sdir, web_public_dir=pub)
    assert val["ok"] is True, f"Story validation failed after mascot export: {val['issues']}"
    assert not any("Off-Palette" in i for i in val["issues"])
    # both assets carry a provenance record, and replaying it from the export folder gives the same bytes
    assert not any("No Provenance" in w for w in val["warnings"]), val["warnings"]
    import provenance

    for group, key in (("sprites", "tanu_walk"), ("rigs", "tanu_bust")):
        rep = provenance.reprocess(sdir / "assets" / group / "provenance.json")
        assert rep["ok"] and rep["results"] == {key: "identical"}, rep


def test_export_mascot_to_story_keeps_every_file_inside_its_folders(tmp_path: Path) -> None:
    """asset_key and the file names inside meta.json / rig.json used to be joined to paths unchecked."""
    _pub, sdir = _setup_story_catalog(tmp_path)
    exp = tmp_path / "exp"
    exp.mkdir()
    Image.new("RGBA", (16, 16), (255, 0, 255, 255)).save(exp / "spritesheet.png")
    meta = {"spritesheet": "spritesheet.png", "frameWidth": 16, "frameHeight": 16, "frameCount": 1}
    (exp / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    before = (sdir / "story.json").read_text(encoding="utf-8")
    for key in ("../escape", "..", "a/b", "", "Tanu", "x" * 65):
        with pytest.raises(ValueError, match="asset_key"):
            export_mascot_to_story(exp, sdir, key, register_as="sprite")
    # a picture named outside the export folder (it exists there, so only the name check stops it)
    Image.new("RGBA", (16, 16), (255, 0, 255, 255)).save(tmp_path / "outside.png")
    for bad in ("../outside.png", "/etc/passwd", "sub/spritesheet.png", "spritesheet.gif"):
        (exp / "meta.json").write_text(json.dumps({**meta, "spritesheet": bad}), encoding="utf-8")
        with pytest.raises(ValueError, match="plain .png"):
            export_mascot_to_story(exp, sdir, "tanu", register_as="sprite")
    (exp / "rig.json").write_text(
        json.dumps({"frameWidth": 16, "frameHeight": 16, "neckRow": 8, "body": {"image": "../outside.png"}, "head": {"sheet": "spritesheet.png"}}),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="body.image"):
        export_mascot_to_story(exp, sdir, "tanu", register_as="rig")
    assert (sdir / "story.json").read_text(encoding="utf-8") == before
    assert not (sdir / "assets" / "sprites" / "tanu").exists() and not (sdir / "assets" / "rigs" / "tanu").exists()


def test_validate_mascot_data_reports_a_file_of_the_wrong_shape(tmp_path: Path) -> None:
    from mascot_tools import validate_mascot_data

    (tmp_path / "motions.json").write_text(json.dumps({"nod": [1, 2]}), encoding="utf-8")
    (tmp_path / "scenes.json").write_text("{not json", encoding="utf-8")
    res = validate_mascot_data(tmp_path)
    assert not res["ok"]
    assert any(i.startswith("[Studio File] motions.json/nod") for i in res["issues"]), res
    assert any(i.startswith("[Studio File] scenes.json: not JSON") for i in res["issues"]), res


def test_base_cycles_and_duet_track_bases(tmp_path) -> None:
    """The runtime defines bases first whatever the key order; a cycle can never load, so the tools refuse it."""
    from mascot_tools import base_cycles, upsert_mascot_motion, validate_mascot_data

    child = {"dur": 1, "keys": [{"t": 0, "hop": 1}, {"t": 1, "hop": 1}]}
    pack = {"a": {**child, "base": "b"}, "b": {**child, "base": "a"}, "c": {**child, "base": "a"}}
    issues = base_cycles(pack)
    assert len(issues) == 1 and "base cycle" in issues[0], issues
    (tmp_path / "motions.json").write_text(json.dumps({"_doc": "", **pack}), encoding="utf-8")
    assert any("base cycle" in i for i in validate_mascot_data(tmp_path)["issues"])

    # a child stored before its base is fine; a duet track can be a base
    mpath = tmp_path / "m2.json"
    mpath.write_text(json.dumps({"kid": {**child, "base": "parent"}, "parent": child}), encoding="utf-8")
    duet = {"dur": 1, "tracks": {"A": [{"t": 0, "armR": 0.5}, {"t": 1, "armR": 0.5}], "B": [{"t": 0, "armL": 0.5}, {"t": 1, "armL": 0.5}]}}
    assert upsert_mascot_motion("pair", duet, mpath)["ok"]
    assert upsert_mascot_motion("on_pair", {**child, "base": "pair.A"}, mpath)["ok"]
    res = upsert_mascot_motion("parent", {**child, "base": "kid"}, mpath)
    assert not res["ok"] and "base cycle" in res["issues"][0], res
