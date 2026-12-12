"""Writing the files several processes share: a lesson's story.json and stories/index.json.

タヌ Studio's server (labs/mascot-motion/studio_server.py), this MCP server and the scripts each run in their own
process. A threading.Lock kept two saves of ONE process apart, not a Studio save and an MCP edit, and every writer used
the same `<name>.json.tmp`, so two of them could write into one temp file at once.

- `locked(path)`: an exclusive lock, across processes, on the FOLDER of `path` (flock on the folder itself on POSIX, a
  lock file in the system temp folder on Windows): nothing is created next to a lesson, so nothing extra reaches the
  site. Re-entrant in a thread (a save that also updates the catalog may take the lock of its own folder again).
  Take the lock before READING the file a write is based on: read, check, write is then one step.
- `atomic_write_text(path, text)`: a temp file of its own beside `path` (mkstemp), then os.replace — a reader never
  sees half a file and two writers never share a temp file.

Lock order, to never deadlock: a lesson's folder (stories/<id>/) before the catalog's (stories/).
"""

from __future__ import annotations

import hashlib
import os
import stat
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

try:  # POSIX
    import fcntl
except ImportError:  # pragma: no cover - Windows
    fcntl = None  # type: ignore[assignment]

_GUARD = threading.Lock()
_THREAD_LOCKS: dict[str, threading.RLock] = {}
_HELD = threading.local()  # {folder: depth} of the locks this thread holds


def lock_key(path: str | Path) -> str:
    """the folder whose lock guards `path`"""
    return str(Path(path).expanduser().resolve().parent)


def _os_lock(folder: str) -> int:
    if fcntl is not None:
        fd = os.open(folder, os.O_RDONLY)
        fcntl.flock(fd, fcntl.LOCK_EX)
        return fd
    import msvcrt  # pragma: no cover - Windows

    lock_dir = Path(tempfile.gettempdir()) / "jp-pixel-story-locks"
    lock_dir.mkdir(exist_ok=True)
    fd = os.open(lock_dir / (hashlib.sha256(folder.encode("utf-8")).hexdigest()[:24] + ".lock"), os.O_RDWR | os.O_CREAT)
    while True:
        try:
            msvcrt.locking(fd, msvcrt.LK_LOCK, 1)  # retries for 10 s, then raises
            return fd
        except OSError:
            time.sleep(0.05)


def _os_unlock(fd: int) -> None:
    try:
        if fcntl is not None:
            fcntl.flock(fd, fcntl.LOCK_UN)
        else:  # pragma: no cover - Windows
            import msvcrt

            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
    finally:
        os.close(fd)


@contextmanager
def locked(path: str | Path) -> Iterator[None]:
    """hold the cross-process lock of `path`'s folder (re-entrant in this thread)"""
    key = lock_key(path)
    with _GUARD:
        rlock = _THREAD_LOCKS.setdefault(key, threading.RLock())
    with rlock:
        held: dict[str, int] = getattr(_HELD, "depth", None) or {}
        _HELD.depth = held
        if held.get(key):
            held[key] += 1
            try:
                yield
            finally:
                held[key] -= 1
            return
        fd = _os_lock(key)
        held[key] = 1
        try:
            yield
        finally:
            held.pop(key, None)
            _os_unlock(fd)


def json_indent(text: str, default: int = 2) -> int:
    """the indent a JSON file was written with (its second line's), so a rewrite keeps it: タヌ Studio writes 1"""
    lines = text.split("\n", 2)
    if len(lines) > 1:
        n = len(lines[1]) - len(lines[1].lstrip(" "))
        if n:
            return n
    return default


def atomic_write_text(path: str | Path, text: str) -> None:
    """`text` into `path` through a temp file of its own beside it (never a shared `<name>.tmp`)"""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=target.parent, prefix=f".{target.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        # mkstemp makes the file 0600: keep the mode the file had (a new one gets the usual 0644)
        try:
            mode = stat.S_IMODE(target.stat().st_mode)
        except OSError:
            mode = 0o644
        os.chmod(tmp_name, mode)
        os.replace(tmp_name, target)
    except BaseException:
        Path(tmp_name).unlink(missing_ok=True)
        raise
