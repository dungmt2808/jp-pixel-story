"""story.json with a broken shape (a half-typed Studio edit): a list of `[Structure]` problems, never a KeyError."""
from __future__ import annotations

import json
from pathlib import Path

import content_validator
from content_validator import story_structure_issues, validate_story_folder


def _folder(tmp_path: Path, story) -> tuple[Path, Path]:
    pub = tmp_path / "public"
    sdir = pub / "stories" / "q"
    sdir.mkdir(parents=True)
    (pub / "stories" / "index.json").write_text(json.dumps({"stories": [{"id": "q", "category": "story"}]}), encoding="utf-8")
    (sdir / "story.json").write_text(story if isinstance(story, str) else json.dumps(story, ensure_ascii=False), encoding="utf-8")
    return pub, sdir


def test_broken_shapes_are_issues_with_their_path(tmp_path: Path) -> None:
    story = {"id": "q", "scenes": [
        {"id": "intro", "lines": [{"jaRuby": "こんにちは"}]},  # a line without id: was KeyError 'id'
        {"id": "talk", "lines": {"0": {"id": "x"}}},  # lines as an object: was AttributeError
        {"lines": [], "people": {"tanu": "mascot:tanu"}, "cues": [1]},
        {"id": "quiz", "minigame": {"choices": [{"labelRuby": "{一|いち}"}]}, "interaction": {"type": "tap", "spots": "here"}},
        "not a scene",
    ]}
    issues = story_structure_issues(story)
    for want in ("[Structure] intro/lines[0].id: missing", "[Structure] talk/lines: must be a list",
                 "[Structure] scenes[2].id: missing", "[Structure] scenes[2]/people.tanu: must be an object",
                 "[Structure] scenes[2]/cues[0]: must be an object", "[Structure] quiz/minigame.choices[0].id: missing",
                 "[Structure] quiz/interaction.spots: a list of objects", "[Structure] scenes[4]: a scene must be an object"):
        assert any(i.startswith(want) for i in issues), (want, issues)
    pub, sdir = _folder(tmp_path, story)
    res = validate_story_folder(sdir, web_public_dir=pub)
    assert not res["ok"] and all(i.startswith("[Structure]") for i in res["issues"]), res["issues"]
    assert res["registered_in_catalog"], "the rest of the folder is still checked"


def test_not_json_and_not_an_object(tmp_path: Path) -> None:
    pub, sdir = _folder(tmp_path, '{"id": "q", "scenes": [')
    res = validate_story_folder(sdir, web_public_dir=pub)
    assert not res["ok"] and res["issues"][0].startswith("[Bad JSON] story.json")
    assert story_structure_issues([1]) == ["[Structure] story.json: expected an object { ... }"]
    assert story_structure_issues({"scenes": {}}) == ["[Structure] story.json: `scenes` must be a list [ ... ]"]
    assert story_structure_issues({"scenes": []}) == []


def test_a_crash_the_structure_check_missed_is_an_issue(tmp_path: Path, monkeypatch) -> None:
    pub, sdir = _folder(tmp_path, {"id": "q", "scenes": []})

    def boom(*a, **kw):
        raise KeyError("id")

    monkeypatch.setattr(content_validator, "_check_story_assets", boom)
    res = validate_story_folder(sdir, web_public_dir=pub)
    assert not res["ok"] and len(res["issues"]) == 1
    assert res["issues"][0].startswith("[Validator Error] KeyError: 'id' (content_validator.py:")


def test_japlain_must_say_what_jaruby_shows(tmp_path: Path) -> None:
    story = {"id": "q", "scenes": [{"id": "a", "lines": [
        {"id": "l1", "jaRuby": "お{団子|だんご}を {並|なら}べよう", "jaPlain": "お団子を並べよう"},  # spaces only: fine
        {"id": "l2", "jaRuby": "お{団子|だんご}を{食|た}べよう", "jaPlain": "お団子を並べよう"},  # edited jaRuby alone
        # with a ttsText too: the dictation grades jaPlain, and a jaRuby edited alone in the Studio's JSON box passed
        # both checks while the clip said the old sentence (PR #12 review)
        {"id": "l3", "jaRuby": "{一|いち}", "jaPlain": "x", "ttsText": "いち"},
        {"id": "l4", "jaRuby": "{一|いち}つ", "jaPlain": "一つ", "ttsText": "ひとつ"},  # the reading differs: fine
    ]}]}
    pub, sdir = _folder(tmp_path, story)
    issues = validate_story_folder(sdir, web_public_dir=pub)["issues"]
    plain = [i for i in issues if i.startswith("[Plain Mismatch]")]
    assert [i.split(":")[0] for i in plain] == ["[Plain Mismatch] l2", "[Plain Mismatch] l3"], plain
    assert "dictation" in plain[1], plain
