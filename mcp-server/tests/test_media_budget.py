"""Media size budget (media_budget.py): site / lesson / file limits, WAV hint, exit code, job summary."""

from __future__ import annotations

import json
from pathlib import Path

import media_budget

MB = 1024 * 1024


def _site(tmp: Path) -> Path:
    site = tmp / "dist"
    (site / "stories" / "big" / "audio").mkdir(parents=True)
    (site / "stories" / "small").mkdir(parents=True)
    (site / "stories" / "big" / "audio" / "a.mp3").write_bytes(b"x" * (3 * MB))
    (site / "stories" / "big" / "audio" / "b.wav").write_bytes(b"x" * MB)
    (site / "stories" / "small" / "story.json").write_text("{}")
    (site / "index.html").write_text("<!doctype html>")
    return site


def _budget(tmp: Path, **over) -> Path:
    b = {"site": {"warnMB": 3, "failMB": 100}, "lesson": {"warnMB": 2, "failMB": 3.5}, "file": {"warnMB": 2.5, "failMB": 50},
         "repoFile": {"warnMB": 100, "failMB": 200}}
    b.update(over)
    p = tmp / "budget.json"
    p.write_text(json.dumps(b))
    return p


def test_report_levels_and_the_wav_hint(tmp_path: Path) -> None:
    budget = media_budget.load_budget(_budget(tmp_path))
    rep = media_budget.scan_site(_site(tmp_path), budget)
    assert rep["files"] == 4 and rep["lessons"][0] == ("big", 4 * MB)
    levels = {f["what"]: f["level"] for f in rep["findings"]}
    assert levels["site"] == "warn"                       # 4 MB > 3
    assert levels["stories/big"] == "fail"                # 4 MB > 3.5
    assert levels["stories/big/audio/a.mp3"] == "warn"    # 3 MB > 2.5
    assert levels["wav"] == "info"
    assert "stories/small" not in levels
    md = media_budget.markdown(rep, None, budget)
    assert "❌ lesson stories/big" in md and "| `stories/big` | 4.0 MB |" in md


def test_exit_code_and_job_summary(tmp_path: Path, monkeypatch) -> None:
    site = _site(tmp_path)
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    assert media_budget.main(["--site", str(site), "--budget", str(_budget(tmp_path))]) == 1
    assert "## Media budget" in summary.read_text(encoding="utf-8")
    roomy = _budget(tmp_path, lesson={"warnMB": 10, "failMB": 20})
    assert media_budget.main(["--site", str(site), "--budget", str(roomy)]) == 0


def test_defaults_and_the_repository_config_hold_today() -> None:
    budget = media_budget.load_budget()
    assert budget["site"]["failMB"] < 1024 and budget["repoFile"]["failMB"] < 50  # under Pages / git limits
    repo = media_budget.scan_repo(budget)
    assert repo["tracked"] > 100
    assert not [f for f in repo["findings"] if f["level"] == "fail"], repo["findings"]
