"""Motion cards: export a motion for another AI, take the edited card back (checked) — on a copy of motions.json."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

import mascot_tools as mt

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is needed for the studio's checks")


def test_export_card_frames_and_prompt(tmp_path: Path) -> None:
    res = mt.export_motion_card("count_up", tmp_path, request="raise the paw higher")
    assert res["ok"], res["output"]
    card = json.loads((tmp_path / "count_up.motion.json").read_text(encoding="utf-8"))
    assert card["format"] == "tanu-motion/1" and card["name"] == "count_up" and card["kind"] == "motion"
    assert card["timeline"][0].startswith("t=0.00 · start")
    assert card["guide"]["fields"]["armR"]["range"] == [-1.2, 3.2]
    assert card["guide"]["body"]["tanu"]["standing"]["top"]["y"] > 30
    png = (tmp_path / "count_up.frames.png").read_bytes()
    assert png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) > 1000
    prompt = (tmp_path / "count_up.prompt.md").read_text(encoding="utf-8")
    assert "raise the paw higher" in prompt and '"format": "tanu-motion/1"' in prompt


def test_edited_card_round_trip_with_checks(tmp_path: Path) -> None:
    motions = tmp_path / "motions.json"
    shutil.copy(mt.LABS_DIR / "motions.json", motions)
    assert mt.export_motion_card("count_up", tmp_path)["ok"]
    card = json.loads((tmp_path / "count_up.motion.json").read_text(encoding="utf-8"))

    # the other AI raises the paw and states what the motion must do
    card["motion"]["keys"][1]["armR"] = 3.1
    card["motion"]["checks"] = [
        {"at": 0.18, "expect": "handR.y > mouth.y", "why": "the counting paw goes up past the mouth"},
        {"at": "all", "any": True, "expect": "eyes == happy"},
        {"at": "all", "expect": "hop == 0", "why": "stays seated"},
    ]
    good = tmp_path / "good.json"
    good.write_text(json.dumps(card), encoding="utf-8")
    res = mt.import_motion_card(good, motions_json_path=str(motions))
    assert res["ok"], res["output"]
    assert "armR 2.85 → 3.1" in res["output"] and "checks: 0 → 3" in res["output"]
    saved = json.loads(motions.read_text(encoding="utf-8"))["count_up"]
    assert saved["keys"][1]["armR"] == 3.1 and len(saved["checks"]) == 3

    # a check the drawing does not meet, and a number out of range: refused, motions.json untouched
    card["motion"]["checks"].append({"at": 0.18, "expect": "handR.y > top.y", "why": "above the head"})
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps(card), encoding="utf-8")
    before = motions.read_text(encoding="utf-8")
    res = mt.import_motion_card(bad, motions_json_path=str(motions))
    assert not res["ok"] and "✗ handR.y > top.y" in res["output"] and "not imported" in res["output"]
    card["motion"]["keys"][1]["armR"] = 4
    bad.write_text(json.dumps(card), encoding="utf-8")
    res = mt.import_motion_card(bad, motions_json_path=str(motions), write=False)
    assert not res["ok"] and "outside" in res["output"]
    assert motions.read_text(encoding="utf-8") == before

    # a loop that pops is caught
    loop = {"name": "pop_loop", "motion": {"dur": 1, "loop": True, "keys": [{"t": 0, "armR": 0}, {"t": 1, "armR": 1.5}]}}
    lp = tmp_path / "loop.json"
    lp.write_text(json.dumps(loop), encoding="utf-8")
    res = mt.import_motion_card(lp, motions_json_path=str(motions), write=False)
    assert not res["ok"] and "loop pops" in res["output"]
