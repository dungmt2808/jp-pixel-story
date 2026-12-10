"""One mascot schema (generated from the TS core) and the validator's check of every mascot action."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import content_validator as cv
import mascot_tools
from mascot_schema import SCHEMA_PATH, known_mascot_actions, load_schema, motion_pack_actions, shared_motion_pack

STORIES = Path(__file__).resolve().parents[2] / "web" / "public" / "stories"


def test_python_reads_the_ts_schema() -> None:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    assert mascot_tools.BUILTIN_MASCOTS == set(schema["characters"])
    assert mascot_tools.BUILTIN_ACTIONS == set(schema["actions"])
    assert mascot_tools.VALID_EYES == set(schema["eyes"]) and mascot_tools.VALID_MOUTHS == set(schema["mouths"])
    assert {k: list(v) for k, v in mascot_tools.POSE_RANGES.items()} == schema["ranges"]
    assert cv.PROCEDURAL_MASCOTS == set(schema["characters"]) and cv.MASCOT_COSTUMES == set(schema["costumes"])


def test_shared_pack_actions_include_duet_roles() -> None:
    pack = shared_motion_pack()
    names = motion_pack_actions(pack)
    assert "count_up" in names and "sob" in names
    assert "hug_duet.A" in names and "hug_duet.B" in names and "hug_duet" not in names
    assert {"bow", "idle", "walk"} <= known_mascot_actions()
    assert "story_only" in known_mascot_actions({"story_only": {"dur": 1, "keys": []}})
    assert set(load_schema()["actions"]) <= known_mascot_actions()


def _story_with_mascots(tmp_path: Path, moves: list[dict], cast_action: str | None = None, story_motions: dict | None = None) -> dict:
    dst = tmp_path / "hanami-first"
    shutil.copytree(STORIES / "hanami-first", dst)
    data = json.loads((dst / "story.json").read_text(encoding="utf-8"))
    sc = data["scenes"][0]
    sc.setdefault("people", {})["tanu"] = {"kind": "mascot:tanu", "x": 40, "y": 190, "pose": "stand"}
    sc.setdefault("cues", []).append({"line": 0, "people": moves})
    if cast_action:
        data.setdefault("cast", {})["right"] = {"mascot": "piyo", "mascotAction": cast_action, "name": "ピヨ"}
    if story_motions:
        data["mascotMotions"] = story_motions
    (dst / "story.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return cv.validate_story_folder(str(dst))


def _action_issues(res: dict) -> list[str]:
    return [i for i in res["issues"] if i.startswith("[Mascot Action]")]


def test_unknown_mascot_action_is_an_error(tmp_path: Path) -> None:
    res = _story_with_mascots(tmp_path, [{"who": "tanu", "do": "dance_that_does_not_exist"}], cast_action="hapy")
    bad = _action_issues(res)
    assert any("dance_that_does_not_exist" in i for i in bad), res["issues"]
    assert any("'hapy'" in i and "close: happy" in i for i in bad), bad


def test_code_shared_and_story_actions_pass(tmp_path: Path) -> None:
    story_motions = {"my_jump": {"dur": 1, "keys": [{"t": 0, "hop": 0}, {"t": 1, "hop": 0}]}}
    res = _story_with_mascots(
        tmp_path,
        [{"who": "tanu", "do": "bow"}, {"who": "tanu", "do": "count_up"}, {"who": "tanu", "do": "my_jump"},
         {"who": "tanu", "walkTo": 120, "then": "sit"}, {"who": "tanu", "walkTo": 300, "then": "exit"}],
        cast_action="sob",
        story_motions=story_motions,
    )
    assert _action_issues(res) == [], _action_issues(res)


def test_story_guests_and_motions_are_checked_like_the_studios(tmp_path: Path) -> None:
    """story.mascotCast / mascotMotions used to be checked for names only: a broken guest or motion shipped."""
    good = {"my_jump": {"dur": 1, "keys": [{"t": 0, "hop": 0}, {"t": 1, "hop": 0}]}}
    res = _story_with_mascots(tmp_path / "ok", [{"who": "tanu", "do": "my_jump"}], story_motions=good)
    assert not [i for i in res["issues"] if i.startswith(("[Mascot Motion]", "[Mascot Cast]"))], res["issues"]

    bad = {
        "my_jump": {"dur": 99, "keys": [{"t": 0, "hop": 0}]},  # dur out of (0, 20]
        "loop_a": {"dur": 1, "base": "loop_b", "keys": [{"t": 0}]},
        "loop_b": {"dur": 1, "base": "loop_a", "keys": [{"t": 0}]},
    }
    res = _story_with_mascots(tmp_path / "bad", [{"who": "tanu", "do": "my_jump"}], story_motions=bad)
    motion = [i for i in res["issues"] if i.startswith("[Mascot Motion]")]
    assert any("my_jump: dur 99" in i for i in motion), motion
    assert any("base cycle" in i for i in motion), motion
    assert not res["ok"]

    dst = tmp_path / "cast" / "hanami-first"
    shutil.copytree(STORIES / "hanami-first", dst)
    data = json.loads((dst / "story.json").read_text(encoding="utf-8"))
    data["mascotCast"] = {"palette": {"tanuFur": "brown"}, "guests": {"kappa": {"kind": "biped", "name": "カッパ", "colors": {"fur": "green"}}}}
    (dst / "story.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    cast = [i for i in cv.validate_story_folder(str(dst))["issues"] if i.startswith("[Mascot Cast]")]
    assert any("palette.tanuFur" in i for i in cast), cast
    assert any("kappa: colors.fur = 'green'" in i for i in cast), cast


def test_mascot_cast_palette_is_lossless_and_merges_are_reported() -> None:
    from PIL import Image

    from palettes import PALETTES

    cast = PALETTES["mascot_cast"]["colors"]
    assert cast == load_schema()["colors"] and len(cast) >= 26
    # blush, strawberry red and tongue of the cast: three colours that must stay apart
    face = ["#f59aa5", "#ff5a6e", "#f07c8c", "#d9a066", "#ffffff"]
    im = Image.new("RGBA", (len(face), 1))
    for i, hx in enumerate(face):
        im.putpixel((i, 0), (int(hx[1:3], 16), int(hx[3:5], 16), int(hx[5:7], 16), 255))
    assert mascot_tools.palette_merges([im], "mascot_cast") == []
    merged = mascot_tools.palette_merges([im], "jp_story_master")
    assert any({"#f59aa5", "#ff5a6e"} <= set(g["from"]) for g in merged), merged


def test_step_lines_are_voiced_and_a_pool_is_no_drag_clash(tmp_path: Path) -> None:
    from tts_spec import iter_story_lines

    story = {"scenes": [{"id": "s", "lines": [], "interaction": {"type": "drag", "stepLines": [{"id": "a"}, {"id": "b"}], "doneLine": {"id": "d"}}}]}
    assert [i for _, i in iter_story_lines(story)] == ["s01_done", "s01_k01", "s01_k02"]

    def clash(items: list[dict]) -> list[str]:
        dst = tmp_path / f"case{len(list(tmp_path.iterdir()))}" / "hanami-first"
        shutil.copytree(STORIES / "hanami-first", dst)
        data = json.loads((dst / "story.json").read_text(encoding="utf-8"))
        data["scenes"][1]["interaction"] = {"type": "drag", "hint": "x", "items": items}
        (dst / "story.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return [i for i in cv.validate_story_folder(str(dst))["issues"] if i.startswith("[Drag Clash]")]

    pile = [{"id": f"d{i}", "item": "bento", "from": [120 + 7 * i, 184], "to": [160 + 9 * i, 168], "pool": "dango"} for i in range(3)]
    assert clash(pile) == []
    mixed = [dict(pile[0], pool="a"), dict(pile[1], pool="b")]
    assert len(clash(mixed)) == 1
