"""MP4 jobs outlive their server (exporter/out/jobs/<job>.json) and report their frames as MCP progress."""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

import pytest

import lesson_tools as lt
import server


@pytest.fixture()
def jobs_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(lt, "JOBS_DIR", tmp_path / "jobs")
    monkeypatch.setattr(lt, "_JOBS", {})
    return tmp_path / "jobs"


def _record(jobs: Path, job_id: str, **kw) -> None:
    jobs.mkdir(parents=True, exist_ok=True)
    rec = {"id": job_id, "lesson": "tsuki", "out": str(jobs / "x.mp4"), "log": str(jobs / "x.mp4.log"), "pid": os.getpid(),
           "started": 0, "state": "running", "result": None, "error": None, **kw}
    (jobs / f"{job_id}.json").write_text(json.dumps(rec), encoding="utf-8")


def test_a_finished_job_is_answered_by_a_new_server(jobs_dir: Path) -> None:
    _record(jobs_dir, "tsuki-1-1", state="done", result={"exported": True, "mp4": "/x/tsuki.mp4", "frames": []})
    view = lt.lesson_export_status("tsuki-1-1", wait_sec=0)
    assert view["done"] and view["exported"] and view["mp4"] == "/x/tsuki.mp4" and view["from_disk"].endswith("tsuki-1-1.json")
    assert lt.lesson_export_status(lesson_id="tsuki", wait_sec=0)["job"] == "tsuki-1-1"  # the latest of the lesson
    _record(jobs_dir, "tsuki-2-1", state="failed", error="ffmpeg exited 1")
    assert lt.export_job_view("tsuki-2-1")["error"] == "ffmpeg exited 1"


def test_a_job_whose_server_stopped_says_so(jobs_dir: Path) -> None:
    _record(jobs_dir, "tsuki-3-1", pid=2 ** 22 + 12345)  # no such process
    view = lt.lesson_export_status("tsuki-3-1", wait_sec=0)
    assert view["done"] and not view["exported"] and "stopped before it finished" in view["error"]
    with pytest.raises(lt.LessonToolError, match="no MP4 job"):
        lt.lesson_export_status("../../etc/passwd", wait_sec=0)


def test_a_job_is_written_when_it_starts_and_when_it_ends(jobs_dir: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    gate = __import__("threading").Event()

    def fake_run(*a, **kw):
        gate.wait(5)
        return {"exported": True, "mp4": str(tmp_path / "t.mp4")}

    monkeypatch.setattr(lt, "_export_mp4_run", fake_run)
    job, already = lt.start_export("tsuki", b"zip", tmp_path / "t.mp4")
    assert not already
    rec = json.loads((jobs_dir / f"{job['id']}.json").read_text(encoding="utf-8"))
    assert rec["state"] == "running" and rec["pid"] == os.getpid()
    gate.set()
    job["thread"].join(5)
    rec = json.loads((jobs_dir / f"{job['id']}.json").read_text(encoding="utf-8"))
    assert rec["state"] == "done" and rec["result"]["exported"]


def test_progress_is_read_from_the_render_log(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("Rendering http://x (30 fps, up to 3 parts at once)\n  900 frames (+120 end card) in 3 part(s), scanned in 9s\n"
                   "PROGRESS 150/1020\nPROGRESS 300/1020\n", encoding="utf-8")
    text, counted = lt._job_progress(log)
    assert counted == {"frames": 300, "total": 1020} and "3 part(s)" in text
    log.write_text("  5s rendered (12s wall)\nPROGRESS 150/?\n", encoding="utf-8")
    assert lt._job_progress(log) == ("5s rendered (12s wall)", {"frames": 150, "total": None})


def test_a_waiting_export_call_reports_its_frames_as_mcp_progress(monkeypatch: pytest.MonkeyPatch) -> None:
    views = iter([
        {"job": "j", "running": True, "frames_done": 300, "frames_total": 900},
        {"job": "j", "done": True, "exported": True, "mp4": "/x.mp4"},
    ])
    monkeypatch.setattr(lt, "lesson_export_status", lambda job, lesson_id="", wait_sec=0: next(views))
    monkeypatch.setattr(server, "JOB_POLL_SEC", 0.01)
    sent: list = []

    class Ctx:
        async def report_progress(self, progress, total=None, message=None):
            sent.append((progress, total, message))

    out = json.loads(asyncio.run(server._follow_job({"job": "j", "running": True, "frames_done": 150, "frames_total": 900}, 5, Ctx())))
    assert out["done"] and out["mp4"] == "/x.mp4"
    assert sent == [(150.0, 900.0, "150/900 frames"), (300.0, 900.0, "300/900 frames")]


def test_a_running_answer_never_reaches_the_contact_sheet_as_pictures() -> None:
    """a running job's frame count is `frames_done`, not `frames` (the pictures of a result): the sheet of a running
    answer is none, never a crash"""
    assert server._contact_sheet({"running": True, "frames_done": 120, "frames_total": 900}) is None
    assert server._contact_sheet({"frames": 120}) is None
