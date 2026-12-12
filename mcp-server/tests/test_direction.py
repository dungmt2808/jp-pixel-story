"""The direction kit's Python side (direction.py): the names the player knows, the cinematography lints and the
MCP tool direction_list — on the same directions.json the player reads."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

import direction
import server

STORIES = Path(__file__).resolve().parents[2] / "web" / "public" / "stories"


def _story(**kw):
    base = {
        "cast": {"left": {"voice": "minh"}, "right": {"voice": "yui"}},
        "scenes": [
            {"id": "intro", "type": "cinema_intro", "lines": []},
            {"id": "a", "type": "cinema_dialogue", "backdrop": "bg:park", "lines": [
                {"id": "l1", "voice": "minh", "durationSec": 2.0},
                {"id": "l2", "voice": "yui", "durationSec": 2.0},
            ]},
        ],
    }
    base.update(kw)
    return base


def _tags(msgs: list[str]) -> list[str]:
    return [m.split("]")[0] + "]" for m in msgs]


def test_every_lesson_is_clean() -> None:
    for f in sorted(STORIES.glob("*/story.json")):
        issues, warnings = direction.direction_issues(json.loads(f.read_text(encoding="utf-8")))
        assert not issues and not warnings, (f.parent.name, issues, warnings)


def test_shot_words_as_the_player_reads_them() -> None:
    assert direction.parse_shot("cu") == {"size": "cu", "move": "static"}
    assert direction.parse_shot("cu push_in") == {"size": "cu", "move": "push_in"}
    assert direction.parse_shot("zoom_in") == {"size": "mcu", "move": "zoom_in"}
    assert direction.parse_shot({"size": "two", "on": "both"}) == {"size": "two", "move": "static", "on": "both"}
    for bad in ["", "closeup", "cu cu", "cu push_in shake", {"size": "huge"}, {"to": "far"}, 3, None]:
        assert direction.parse_shot(bad) is None, bad
    assert direction.parse_transition("wipe")["dir"] == "right"
    assert direction.parse_transition({"type": "fade", "dur": 1.2})["dur"] == 1.2
    assert direction.parse_transition("nope") is None


def test_the_easings_are_timing_ts_own() -> None:
    names = direction._bezier_names()
    assert {"outCubic", "inOutSine", "outBack"} <= names
    for p in direction.load()["presets"].values():
        assert {p["motion"]["enter"], p["motion"]["exit"], p["motion"]["move"]} <= names


def test_names_the_player_does_not_know_are_errors() -> None:
    s = _story(direction="film_noir")
    s["scenes"][1]["transition"] = "spin"
    s["scenes"][1]["lines"][0]["shot"] = "closeup"
    s["scenes"][1]["lines"][1]["shot"] = {"size": "cu", "on": "ghost"}
    issues, _ = direction.direction_issues(s)
    assert _tags(issues) == ["[Unknown Direction]", "[Unknown Transition]", "[Unknown Shot]", "[Unknown Shot]"]
    issues, _ = direction.direction_issues(_story(direction={"preset": "storybook", "camera": {"dialogue": "huge"},
                                                             "edit": {"newPlace": "spin"}, "lens": 35}))
    assert _tags(issues) == ["[Unknown Direction]", "[Unknown Shot]", "[Unknown Transition]"]
    issues, _ = direction.direction_issues(_story(direction={"preset": "anime_comedy", "motion": {"enter": "wobbly"},
                                                             "visual": {"telopColor": "pink", "dimListener": 0.1}}))
    assert len(issues) == 3
    assert direction.direction_issues(_story(direction={"preset": "quiet_drama", "camera": {"dialogue": "cu"}}))[0] == []


def test_cinematography_lints() -> None:
    s = _story(direction="storybook")
    a = s["scenes"][1]
    a["lines"] = [
        {"id": "l1", "voice": "minh", "durationSec": 2.0, "shot": "ws"},
        {"id": "l2", "voice": "minh", "durationSec": 2.0, "shot": "ms"},
        {"id": "l3", "voice": "minh", "durationSec": 2.0, "shot": "mcu"},  # ms → mcu on minh: ×1.19
        {"id": "l4", "voice": "yui", "durationSec": 0.5, "shot": "cu"},  # a new shot on a 0.5 s line
        {"id": "l5", "voice": "yui", "durationSec": 2.0, "shot": {"size": "cu", "move": "push_in", "dur": 0.4}},
        {"id": "l6", "voice": "yui", "durationSec": 2.0, "shot": "cu", "camera": "punch"},
    ]
    _, warnings = direction.direction_issues(s)
    assert _tags(warnings) == ["[Jump Cut]", "[Shot Hold]", "[Camera Speed]", "[Shot And Camera]"], warnings
    assert "l3" in warnings[0] and "l4" in warnings[1] and "l5" in warnings[2]


def test_establishing_shot_and_the_180_degree_rule() -> None:
    s = _story(direction="storybook")
    s["scenes"][1]["lines"][0]["shot"] = "cu"
    b = copy.deepcopy(s["scenes"][1])
    b["id"] = "b"
    b["lines"][0]["shot"] = "ms"
    b["cast"] = {"left": {"voice": "yui"}, "right": {"voice": "minh"}}  # the two swap sides at the same park
    s["scenes"].append(b)
    _, warnings = direction.direction_issues(s)
    assert _tags(warnings) == ["[Establishing]", "[180 Rule]", "[180 Rule]"], warnings
    # at another place, swapping sides is a new set-up: no warning
    b["backdrop"] = "bg:station"
    _, warnings = direction.direction_issues(s)
    assert "[180 Rule]" not in " ".join(warnings)


def test_direction_list_tool() -> None:
    every = json.loads(server.direction_list())
    assert set(every["presets"]) == {"storybook", "anime_comedy", "documentary", "quiet_drama", "music_video"}
    assert every["ladder"] == ["ws", "fs", "ms", "mcu", "cu", "ecu"]
    assert {"cut", "dissolve", "fade", "wipe", "iris", "slide", "pixelate"} == set(every["transitions"])
    one = json.loads(server.direction_list("quiet_drama"))
    assert one["presets"]["quiet_drama"]["visual"]["artPrompt"]
    bad = server.direction_list("film_noir")  # an MCP error result (isError), its JSON as the text
    assert bad.is_error and "error" in json.loads(bad.content[0].text)
    with pytest.raises(ValueError):
        direction.describe("film_noir")
