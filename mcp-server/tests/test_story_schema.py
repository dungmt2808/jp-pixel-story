"""story.json follows the TypeScript types the player reads it with: web/src/types/story.schema.json is generated
from web/src/types/story.ts (web/scripts/gen_story_schema.mjs; `npm test` fails when it is stale), and every lesson
of the catalog passes it outright — a field the app does not read (a typo), a wrong type, a missing field."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import content_validator as cv

REPO = Path(__file__).resolve().parents[2]
STORIES = REPO / "web" / "public" / "stories"


def _lessons() -> list[str]:
    stories = json.loads((STORIES / "index.json").read_text(encoding="utf-8"))["stories"]
    return [s["id"] for s in stories if (STORIES / s["id"] / "story.json").is_file()]


@pytest.mark.parametrize("lesson_id", _lessons())
def test_every_lesson_of_the_catalog_passes_the_story_schema(lesson_id: str) -> None:
    found: list[str] = []
    cv._check_schema(json.loads((STORIES / lesson_id / "story.json").read_text(encoding="utf-8")), found)
    assert found == [], f"{lesson_id}: {found[:5]} — change story.json, or add the field to web/src/types/story.ts and run `cd web && npm run gen:story-schema`"


def test_a_typo_is_named_with_the_field_it_meant_and_its_path() -> None:
    story = json.loads((STORIES / "gongitsune" / "story.json").read_text(encoding="utf-8"))
    line = story["scenes"][1]["lines"][0]
    line["emoteWHo"] = line.pop("emoteWho", "gon")
    story["scenes"][1]["interaction"] = {"type": "tap", "hint": "x", "spots": [{"id": "a", "x": "40", "y": 20}]}
    found: list = []
    cv._check_schema(story, found)
    text = " | ".join(found)
    assert "scenes/1/lines/0: not a field the app reads: 'emoteWHo' (did you mean 'emoteWho'?)" in text
    assert "scenes/1/interaction/spots/0/x: '40' is not of type 'number'" in text
    assert all(d.code == "schema" for d in found) and found[0].path.startswith("scenes/1/")


def test_the_validator_lists_schema_problems_as_warnings_with_their_code(tmp_path: Path) -> None:
    """a lesson being written in the Studio is not whole yet: the schema warns, it does not block a save"""
    folder = tmp_path / "stories" / "mini"
    folder.mkdir(parents=True)
    (tmp_path / "stories" / "index.json").write_text('{"stories": []}', encoding="utf-8")
    (folder / "story.json").write_text(json.dumps({"id": "mini", "titleJa": "テスト", "titleVi": "x", "level": "N5", "voices": {},
                                                    "scenes": [{"id": "s1", "type": "dialogue", "lines": [], "colour": 1}],
                                                    "reading": {"sentences": [], "vocab": []}}), encoding="utf-8")
    res = cv.validate_story_folder(folder, web_public_dir=tmp_path)
    schema = [d for d in res["diagnostics"] if d["code"] == "schema"]
    assert schema and all(d["severity"] == "warning" for d in schema)
    assert any("'colour'" in d["message"] and d["path"] == "scenes/0" for d in schema)
    assert not any(i.startswith("[Schema]") for i in res["issues"])
