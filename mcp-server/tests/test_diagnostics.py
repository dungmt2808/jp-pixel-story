"""The validator's messages carry a code, a path and — when one change repairs them — a fix (diagnostics.py): a
lesson_edit op, or the tool that makes what is missing. The MCP tools answer them as `checks`, so an agent applies
a fix as it is, and no program parses the message text."""

from __future__ import annotations

import json
from pathlib import Path

import diagnostics as dg
import lesson_tools as lt

REPO = Path(__file__).resolve().parents[2]
LESSON = "aisatsu-ichinichi"


def test_a_diag_is_still_the_message_and_knows_more() -> None:
    d = dg.Diag("[Drag Clash] s: 'a' under 'b'", path="s/interaction/items/b", fix={"op": "set_game_item"})
    assert d == "[Drag Clash] s: 'a' under 'b'" and json.dumps([d]) == '["[Drag Clash] s: \'a\' under \'b\'"]'
    assert d.code == "drag-clash" and dg.code_of("[Missing audioUrl] x") == "missing-audiourl" and dg.code_of("plain") == "check"
    assert dg.code_of("[No Hán Việt] v03: x") == "no-han-viet" and dg.code_of("[Đọc sai] l01") == "doc-sai"
    moved = dg.retext(d, "[Drag Clash] elsewhere")
    assert moved.fix == d.fix and moved.path == d.path and dg.retext("text", "other") == "other"
    rows = dg.as_dicts([d], ["[Furigana] w"])
    assert rows[0] == {"code": "drag-clash", "severity": "error", "message": d, "path": "s/interaction/items/b", "fix": {"op": "set_game_item"}}
    assert rows[1] == {"code": "furigana", "severity": "warning", "message": "[Furigana] w"}


def test_each_fix_is_one_change_that_repairs_its_check() -> None:
    story = json.loads((REPO / "web" / "public" / "stories" / LESSON / "story.json").read_text(encoding="utf-8"))
    game = next(sc for sc in story["scenes"] if sc["id"] == "fukushuu")
    items = {it["id"]: it for it in game["interaction"]["items"]}
    items["w2"]["from"] = [items["w1"]["from"][0] + 6, items["w1"]["from"][1] - 2]  # under w1: a press picks the wrong card
    first = story["scenes"][0]
    first["stamp"] = "{一日|いちにち}のはじまり"  # a plain-text field: the braces would show
    first["titleCard"] = {**(first.get("titleCard") or {}), "subtitle": "{朝|あさ}"}
    silent = first["lines"][0]
    silent.pop("audioUrl")

    res = lt.studio().validate_lesson(LESSON, story)
    by_code: dict[str, list[dict]] = {}
    for d in res["diagnostics"]:
        by_code.setdefault(d["code"], []).append(d)
    [clash] = by_code["drag-clash"]
    assert clash["fix"]["op"] == "set_game_item" and clash["fix"]["item"] == "w2" and clash["path"] == "fukushuu/interaction/items/w2"
    raw = {d["path"]: d["fix"] for d in by_code["raw-ruby"]}
    assert raw[f"{first['id']}/stamp"] == {"op": "set_scene", "scene": first["id"], "fields": {"stamp": "一日のはじまり"}}
    assert raw[f"{first['id']}/titleCard.subtitle"]["fields"]["titleCard"]["subtitle"] == "朝"
    [missing] = by_code["missing-audio"]
    assert missing["line"] == silent["id"] and missing["fix"] == {"tool": "lesson_voice", "lines": [silent["id"]]}

    # the ops, applied as they are, repair what they were for
    ops = [d["fix"] for d in res["diagnostics"] if isinstance(d.get("fix"), dict) and "op" in d["fix"]]
    assert len(ops) == 3
    fixed = lt.cli({"cmd": "edit", "story": story, "ops": ops})["story"]
    again = lt.studio().validate_lesson(LESSON, fixed)
    left = {d["code"] for d in again["diagnostics"]}
    assert not left & {"drag-clash", "raw-ruby"}, again["issues"]


def test_lesson_tools_read_codes_not_message_text() -> None:
    src = (REPO / "mcp-server" / "lesson_tools.py").read_text(encoding="utf-8")
    assert "AUDIO_LATER" not in src and "re.compile(r\"^\\[" not in src
    out = lt._voice_later({"needs_voice": ["l1", "l2"]}, [
        {"code": "missing-audio", "severity": "error", "message": "[Missing audioUrl] s/l1", "line": "l1"},
        {"code": "missing-audio", "severity": "error", "message": "[Missing audioUrl] s/l2", "line": "l2"},
        {"code": "drag-clash", "severity": "error", "message": "[Drag Clash] s", "fix": {"op": "set_game_item"}},
        {"code": "schema", "severity": "warning", "message": "[Schema] scenes/0: x"},
    ])
    assert out["issues"] == ["[Drag Clash] s", "[Missing audioUrl] 2 line(s) of needs_voice: lesson_voice makes them"]
    assert out["warnings"] == ["[Schema] scenes/0: x"]
    assert out["checks"][-1]["fix"] == {"tool": "lesson_voice", "lines": ["l1", "l2"]}
