"""Where an MCP tool's path parameters point, and where a tool may write.

The server runs with its working folder in mcp-server/ (.mcp.json: `uv --directory mcp-server`), so a relative path
an agent wrote from the repo root (`web/public/stories/x/story.json`) used to land in mcp-server/web/... and a typo
could write anywhere the user can. Now:

- a relative path is anchored at the repo root (a path that exists only from the working folder still works there);
- a tool WRITES only inside the repo (exporter/out included), the system temp folder, the lessons folder and the
  Studio data files the server was started with (STUDIO_STORIES_DIR, CHARACTERS_JSON, MOTIONS_JSON, SCENES_JSON),
  and the folders listed in JP_STUDIO_ALLOWED_ROOTS (os.pathsep-separated);
- reading is not limited (a reference picture, a clip from Downloads).
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


class PathRefused(ValueError):
    """a tool was asked to write outside the folders it may write in"""


def _inside(path: Path, root: Path) -> bool:
    return path == root or path.is_relative_to(root)


def write_roots() -> list[Path]:
    """the folders a tool may write in (resolved), as the environment is now"""
    roots = [REPO_ROOT, Path(tempfile.gettempdir())]
    stories = os.environ.get("STUDIO_STORIES_DIR")
    if stories:
        roots += [Path(stories), Path(stories).parent]  # stories/ and the public folder beside it (shared/)
    for env in ("CHARACTERS_JSON", "MOTIONS_JSON", "SCENES_JSON"):
        if os.environ.get(env):
            roots.append(Path(os.environ[env]).parent)
    roots += [Path(p) for p in os.environ.get("JP_STUDIO_ALLOWED_ROOTS", "").split(os.pathsep) if p.strip()]
    return list(dict.fromkeys(r.expanduser().resolve() for r in roots))


def resolve_in_repo(value: str | os.PathLike[str], *, write: bool = False, what: str = "path") -> Path:
    """`value` as an absolute path: relative to the repo root (or, for a path that exists only there, to the working
    folder); `write`: refused (PathRefused) outside write_roots()"""
    raw = Path(value).expanduser()
    if raw.is_absolute():
        path = raw
    else:
        at_root, at_cwd = REPO_ROOT / raw, Path.cwd() / raw
        # what decides: the file itself when reading, its folder when writing a new one
        exists = (lambda p: p.exists() or p.parent.is_dir()) if write else (lambda p: p.exists())
        path = at_cwd if (not exists(at_root) and exists(at_cwd)) else at_root
    path = path.resolve()
    if write and not any(_inside(path, root) for root in write_roots()):
        raise PathRefused(
            f"{what}: {path} is outside the folders this server writes in ({REPO_ROOT}, the system temp folder, the "
            "lessons folder) — write inside the repo (exporter/out/ for outputs), or add the folder to "
            "JP_STUDIO_ALLOWED_ROOTS in the server's environment")
    return path
