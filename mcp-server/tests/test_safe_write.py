"""mcp-server/safe_write.py: the lock taken by every process that writes a lesson or the catalog (タヌ Studio's
server, the MCP server, the scripts), and the atomic write with a temp file of its own."""

from __future__ import annotations

import json
import os
import stat
import subprocess
import sys
import textwrap
import threading
from pathlib import Path

import safe_write

MCP_DIR = Path(__file__).resolve().parents[1]

# a process that adds 1 to the counter in a file N times, each a read-modify-write under the lock
_BUMP = textwrap.dedent(
    """
    import json, sys, time
    sys.path.insert(0, sys.argv[1])
    import safe_write
    path, n = sys.argv[2], int(sys.argv[3])
    for _ in range(n):
        with safe_write.locked(path):
            with open(path, encoding="utf-8") as f:
                count = json.load(f)["count"]
            time.sleep(0.001)  # widen the window between the read and the write
            safe_write.atomic_write_text(path, json.dumps({"count": count + 1}))
    """
)


def test_read_modify_write_across_processes_loses_no_update(tmp_path: Path) -> None:
    """four processes save the same file: the lock of one process only (the old threading.Lock) lost updates here"""
    target = tmp_path / "story.json"
    target.write_text(json.dumps({"count": 0}), encoding="utf-8")
    procs = [subprocess.Popen([sys.executable, "-c", _BUMP, str(MCP_DIR), str(target), "25"]) for _ in range(4)]
    for p in procs:
        assert p.wait(timeout=120) == 0
    assert json.loads(target.read_text(encoding="utf-8")) == {"count": 100}
    assert [p.name for p in tmp_path.iterdir()] == ["story.json"], "no temp file left, nothing made beside the lesson"


def test_lock_is_held_against_another_process(tmp_path: Path) -> None:
    target = tmp_path / "index.json"
    target.write_text("{}", encoding="utf-8")
    held = tmp_path.parent / f"{tmp_path.name}.held"
    log = tmp_path.parent / f"{tmp_path.name}.log"
    child = subprocess.Popen([sys.executable, "-c", textwrap.dedent(f"""
        import sys, time
        sys.path.insert(0, {str(MCP_DIR)!r})
        import safe_write
        with safe_write.locked({str(target)!r}):
            open({str(held)!r}, "w").close()
            time.sleep(0.5)
            open({str(log)!r}, "a").write("child\\n")
    """)])
    try:
        for _ in range(400):
            if held.exists() or child.poll() is not None:
                break
            threading.Event().wait(0.025)
        assert held.exists(), "the child took the lock"
        with safe_write.locked(target):
            with log.open("a") as f:
                f.write("parent\n")
    finally:
        assert child.wait(timeout=30) == 0
    assert log.read_text().split() == ["child", "parent"], "the parent waited for the child's lock"


def test_lock_is_reentrant_in_a_thread_and_excludes_other_threads(tmp_path: Path) -> None:
    target = tmp_path / "story.json"
    target.write_text(json.dumps({"count": 0}), encoding="utf-8")
    with safe_write.locked(target):
        with safe_write.locked(tmp_path / "other-file-same-folder.json"):  # the same folder's lock again: no deadlock
            pass

    def bump() -> None:
        for _ in range(50):
            with safe_write.locked(target):
                count = json.loads(target.read_text(encoding="utf-8"))["count"]
                safe_write.atomic_write_text(target, json.dumps({"count": count + 1}))

    threads = [threading.Thread(target=bump) for _ in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert json.loads(target.read_text(encoding="utf-8")) == {"count": 300}


def test_atomic_write_keeps_the_mode_and_leaves_nothing_on_failure(tmp_path: Path) -> None:
    target = tmp_path / "story.json"
    safe_write.atomic_write_text(target, "{}\n")
    if os.name == "posix":
        assert stat.S_IMODE(target.stat().st_mode) == 0o644, "a new file is 0644, not mkstemp's 0600"
        target.chmod(0o664)
        safe_write.atomic_write_text(target, '{"a": 1}\n')
        assert stat.S_IMODE(target.stat().st_mode) == 0o664
        assert target.read_bytes() == b'{"a": 1}\n'
    try:
        safe_write.atomic_write_text(target, 12345)  # type: ignore[arg-type]  # not text: the write fails
    except TypeError:
        pass
    else:  # pragma: no cover
        raise AssertionError("writing a non-str should fail")
    assert sorted(p.name for p in tmp_path.iterdir()) == ["story.json"], "the temp file of the failed write is gone"
