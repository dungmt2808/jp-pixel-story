"""A build script (art-src/<id>/build_story.py) never silently overwrites an edit made to the story.json it wrote."""

import json
from pathlib import Path

import pytest

from story_build_guard import diff_paths, write_built_story


def _story(ja: str = "おつきみ") -> str:
    st = {"id": "x", "scenes": [{"id": "a", "lines": [{"id": "l01", "ja": ja}]}, {"id": "b", "lines": []}]}
    return json.dumps(st, ensure_ascii=False, indent=1) + "\n"


def test_first_build_writes_and_records(tmp_path):
    story, state = tmp_path / "story.json", tmp_path / "build_state.json"
    res = write_built_story(story, _story(), state)
    assert res == {"written": True, "edited": []}
    assert story.read_text(encoding="utf-8") == _story()
    assert json.loads(state.read_text())["story_sha256"]
    # an unedited file is rebuilt freely, also with new content from the script
    assert write_built_story(story, _story("つき"), state)["written"]
    assert "つき" in story.read_text(encoding="utf-8")


def test_an_edit_in_the_studio_stops_the_build_and_says_where(tmp_path):
    story, state = tmp_path / "story.json", tmp_path / "build_state.json"
    write_built_story(story, _story(), state)
    edited = _story().replace("おつきみ", "おつきさま")  # the author changed the line in タヌ Studio
    story.write_text(edited, encoding="utf-8")
    res = write_built_story(story, _story(), state)
    assert res == {"written": False, "edited": ["scenes[a].lines[l01].ja"]}
    assert story.read_text(encoding="utf-8") == edited  # kept
    # again: still refused (the record did not move)
    assert not write_built_story(story, _story(), state)["written"]
    # once the script carries the edit, the build matches the disk and goes through
    assert write_built_story(story, edited, state) == {"written": True, "edited": []}
    assert write_built_story(story, _story("おつきさま"), state)["written"]


def test_force_overwrites_and_reports_what_it_threw_away(tmp_path):
    story, state = tmp_path / "story.json", tmp_path / "build_state.json"
    write_built_story(story, _story(), state)
    story.write_text(_story().replace('"b"', '"c"'), encoding="utf-8")
    res = write_built_story(story, _story(), state, force=True)
    assert res["written"] and res["edited"] == ["scenes[b]", "scenes[c]"]
    assert story.read_text(encoding="utf-8") == _story()


def test_a_story_json_without_a_record_counts_as_edited(tmp_path):
    story, state = tmp_path / "story.json", tmp_path / "build_state.json"
    story.write_text(_story("ちがう"), encoding="utf-8")
    assert not write_built_story(story, _story(), state)["written"]
    story.write_text(_story(), encoding="utf-8")  # identical: nothing to lose
    assert write_built_story(story, _story(), state)["written"] and state.exists()


def test_diff_paths_matches_list_items_by_id():
    a = {"scenes": [{"id": "a", "x": 1}, {"id": "b", "x": 2}]}
    assert diff_paths(a, {"scenes": [{"id": "b", "x": 2}, {"id": "a", "x": 1}]}) == ["scenes (order)"]
    assert diff_paths(a, {"scenes": [{"id": "a", "x": 1}, {"id": "b", "x": 3}]}) == ["scenes[b].x"]
    assert diff_paths([1, 2], [1, 3]) == ["[1]"]


def _guarded_lessons() -> list[str]:
    root = Path(__file__).resolve().parents[2]
    return sorted(p.parent.name for p in (root / "art-src").glob("*/build_state.json"))


def test_every_generated_lesson_is_guarded():
    # お月見 and ようびの うた at least: a lesson with a build_state.json is made by its script
    assert {"tsukimi", "youbi-uta"} <= set(_guarded_lessons())



@pytest.mark.parametrize("sid", _guarded_lessons())
def test_the_script_is_guarded(sid):
    root = Path(__file__).resolve().parents[2]
    src = (root / "art-src" / sid / "build_story.py").read_text(encoding="utf-8")
    assert "write_built_story(" in src and "--force" in src
    state = json.loads((root / "art-src" / sid / "build_state.json").read_text())
    from story_build_guard import sha256

    disk = (root / "web" / "public" / "stories" / sid / "story.json").read_text(encoding="utf-8")
    # the committed story.json is the script's output (an edit committed without the script would fail here)
    assert state["story_sha256"] == sha256(disk), (
        f"web/public/stories/{sid}/story.json is not what art-src/{sid}/build_story.py wrote: copy the edit into "
        "the script and run it (with --force once the script carries it)"
    )
