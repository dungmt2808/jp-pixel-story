"""lesson_play: a lesson played inside the chat, for MCP clients that render MCP Apps (`io.modelcontextprotocol/ui`).

The tool is bound to the View `ui://jp-pixel-studio/lesson-player.html` (apps/lesson_player.html): the host shows it in
a sandboxed frame and hands it the tool's result. The View then frames the site's player (web/, the same as
`<jp-lesson>` on a blog: `?embed=1&package=message`) and sends it the lesson package from the result, so a draft that
is not on the website plays with its own voices and pictures; under the player it shows the lesson's script (furigana
and Vietnamese) and follows the scene being played.

The package travels in the result's `_meta` (PACKAGE_META), which no client puts in the model's context, while the
View gets the whole result; `structuredContent` is the script (small). Whether a client renders Apps cannot be told on
the handshake protocols hosts speak today (the Python SDK keeps `capabilities.extensions` for 2026-07-28 only), so
every client gets the same result — one without Apps shows the text: the lesson, its script, a link. The player is
`JP_STUDIO_PLAYER_URL` (default: the published site); the View's CSP allows frames from it only.

The link plays the lesson as saved: the published site's page when the site has it so (the site is built from
PUBLISHED_REF: its web/public/stories as this checkout last fetched it), else タヌ Studio's server on this machine
(labs/mascot-motion/studio_server.py serves the built app with the lessons on disk at /app/; JP_STUDIO_SERVER_URL,
default http://127.0.0.1:8765/) — and how to open the lesson's package on the site (📦 Mở gói bài) from anywhere.
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlsplit

import lesson_tools

VIEW_URI = "ui://jp-pixel-studio/lesson-player.html"
PACKAGE_META = "jp-pixel-studio/package"  # the result's _meta key of {name, bytes, base64}
VIEW_FILE = Path(__file__).resolve().parent / "apps" / "lesson_player.html"
DEFAULT_PLAYER = "https://dungmt2808.github.io/jp-pixel-story/"
# the published site is built from this branch (.github/workflows/deploy-pages.yml)
PUBLISHED_REF = "origin/main"
# タヌ Studio's server (labs/mascot-motion/studio_server.py --port): the built app with the lessons on disk at /app/
DEFAULT_STUDIO = "http://127.0.0.1:8765/"
# a package over this is not sent (MCP Apps hosts take results up to ~10 MB; base64 adds a third)
MAX_PACKAGE_BYTES = 6 * 1024 * 1024
RUBY = re.compile(r"\{([^{}|]+)\|([^{}|]+)\}")


class LessonAppError(ValueError):
    pass


def player_url() -> str:
    """the site whose player the View frames: JP_STUDIO_PLAYER_URL (a local `vite preview`, a fork's Pages), else the
    published site; always ends with /"""
    url = (os.environ.get("JP_STUDIO_PLAYER_URL") or DEFAULT_PLAYER).strip()
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise LessonAppError(f"JP_STUDIO_PLAYER_URL: an http(s) address of the site, not {url!r}")
    return url if url.endswith("/") else url + "/"


def studio_url() -> str:
    """タヌ Studio's server on this machine: JP_STUDIO_SERVER_URL, else the port it starts on; always ends with /"""
    url = (os.environ.get("JP_STUDIO_SERVER_URL") or DEFAULT_STUDIO).strip()
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise LessonAppError(f"JP_STUDIO_SERVER_URL: an http(s) address of タヌ Studio's server, not {url!r}")
    return url if url.endswith("/") else url + "/"


def studio_status() -> str:
    """whether タヌ Studio's server answers here and serves the app: "running" / "no app" (web/dist not built) /
    "not running" (a quick local request, nothing else)"""
    try:
        with urllib.request.urlopen(studio_url() + "api/status", timeout=0.5) as res:
            status = json.loads(res.read() or b"{}")
    except (OSError, ValueError, urllib.error.URLError):
        return "not running"
    return "running" if isinstance(status, dict) and status.get("app") else "no app"


def published_story(lesson_id: str) -> tuple[str, dict[str, Any] | None]:
    """the lesson as the published site serves it, as far as this checkout knows: ("yes", its story.json) when
    PUBLISHED_REF has web/public/stories/<id>/story.json, ("no", None) when it has not, ("unknown", None) without git
    or that branch"""
    root = str(lesson_tools.REPO_ROOT)
    try:
        ref = subprocess.run(["git", "-C", root, "rev-parse", "--verify", "--quiet", f"{PUBLISHED_REF}^{{commit}}"],
                             capture_output=True, timeout=5, check=False)
        if ref.returncode != 0:
            return "unknown", None
        shown = subprocess.run(["git", "-C", root, "show", f"{PUBLISHED_REF}:web/public/stories/{lesson_id}/story.json"],
                               capture_output=True, timeout=10, check=False)
    except (OSError, subprocess.SubprocessError):
        return "unknown", None
    if shown.returncode != 0:
        return "no", None
    try:
        story = json.loads(shown.stdout.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return "unknown", None
    return ("yes", story) if isinstance(story, dict) else ("unknown", None)


def site_state(lesson_id: str, story: dict[str, Any]) -> str:
    """what the player's site plays for the lesson: "published" (the lesson as saved), "older version", "not
    published", or "not checked" (another site — JP_STUDIO_PLAYER_URL — or no git to tell)"""
    if os.environ.get("JP_STUDIO_PLAYER_URL"):
        return "not checked"
    found, published = published_story(lesson_id)
    if found == "unknown":
        return "not checked"
    if found == "no":
        return "not published"
    return "published" if published == story else "older version"


def player_origin() -> str:
    parts = urlsplit(player_url())
    return f"{parts.scheme}://{parts.netloc}"


def view_html() -> str:
    return VIEW_FILE.read_text(encoding="utf-8")


def _line(ln: dict[str, Any], kind: str = "line") -> dict[str, Any] | None:
    if not isinstance(ln, dict) or not ln.get("id"):
        return None
    ja = ln.get("jaRuby") if isinstance(ln.get("jaRuby"), str) else ln.get("ja")
    if not isinstance(ja, str) or not ja.strip():
        return None
    out = {"id": ln["id"], "voice": ln.get("voice") or ln.get("speaker") or "", "ja": ja}
    if isinstance(ln.get("vi"), str) and ln["vi"].strip():
        out["vi"] = ln["vi"]
    if kind != "line":
        out["kind"] = kind
    return out


def script_of(story: dict[str, Any]) -> list[dict[str, Any]]:
    """each scene's spoken words in order: its lines, then its game's — what a tap spot, a drag card or a step says
    while the learner plays (ひとつ, ふたつ … were left out), its done line — and what a person says when tapped"""
    scenes = []
    for i, sc in enumerate(story.get("scenes") or []):
        if not isinstance(sc, dict):
            continue
        lines = [x for x in (_line(ln) for ln in sc.get("lines") or []) if x]
        game = sc.get("interaction") if isinstance(sc.get("interaction"), dict) else None
        if game:
            during = [part.get("line") for key in ("spots", "items") for part in game.get(key) or [] if isinstance(part, dict)]
            for step in during + list(game.get("stepLines") or []):
                x = _line(step, "game")
                if x:
                    lines.append(x)
            for done in ([game.get("doneLine")] if isinstance(game.get("doneLine"), dict) else []) + list(game.get("doneLines") or []):
                x = _line(done, "game")
                if x:
                    lines.append(x)
        for person in (sc.get("people") or {}).values():
            tap = person.get("onTap") if isinstance(person, dict) else None
            x = _line(tap.get("line"), "tap") if isinstance(tap, dict) else None
            if x:
                lines.append(x)
        card = sc.get("titleCard") if isinstance(sc.get("titleCard"), dict) else {}
        title = sc.get("bannerTitle") or card.get("title")
        scenes.append({"idx": i, "id": sc.get("id") or f"scene{i}", "title": title or f"Cảnh {i + 1}", "lines": lines,
                       **({"game": game.get("type")} if game and game.get("type") else {})})
    return scenes


def play(lesson_id: str, scene: int = 0, aspect: str = "16:10", autoplay: bool = False,
         with_package: bool = True) -> tuple[dict, dict, dict | None]:
    """(the text the model reads, structuredContent: the script for the View, the package for the result's _meta)"""
    story, _, version = lesson_tools._read(lesson_id)
    scenes = script_of(story)
    if not scenes:
        raise LessonAppError(f"{lesson_id}: no scene to play")
    scene = max(0, min(int(scene or 0), len(scenes) - 1))
    aspect = "9:16" if str(aspect) in ("9:16", "9x16") else "16:10"
    player = player_url()
    query = urlencode({"story": lesson_id, **({"scene": scene} if scene else {})})
    site_link = player + "?" + query
    # the link plays the lesson as saved: the site's page when the site has it so, else タヌ Studio's server here
    site = site_state(lesson_id, story)
    local = site in ("not published", "older version")
    link = studio_url() + "app/?" + query if local else site_link
    package = None
    note = ""
    if with_package:
        res = lesson_tools._package_bytes(lesson_id, True)
        data = res.get("zip") or b""
        if not data:
            note = "the lesson could not be packaged: the player opens the site's copy of it" + (
                " — the site has none (it is not published)" if site == "not published" else
                ", an older version" if site == "older version" else " (if it is published)")
        elif len(data) > MAX_PACKAGE_BYTES:
            note = (f"the package is {len(data) / 1e6:.1f} MB, over the {MAX_PACKAGE_BYTES / 1e6:.0f} MB a chat app "
                    f"takes: the player opens the site's copy (lesson_export_mp4 makes a video of the draft)")
        else:
            package = {"name": f"{lesson_id}.lesson.zip", "bytes": len(data), "base64": base64.b64encode(data).decode("ascii")}
    lines = sum(len(s["lines"]) for s in scenes)
    title = story.get("titleJa") or lesson_id
    if site == "published":
        how = "the link opens the lesson on the site, as saved"
    elif site == "not checked":
        how = (f"the link opens the lesson on {player} — not checked that the site has it as saved" +
               ("" if os.environ.get("JP_STUDIO_PLAYER_URL") else f" (no git branch {PUBLISHED_REF} here to tell)"))
    else:
        studio = studio_status()
        how = ("the site has " + ("no page for this lesson yet" if site == "not published" else "an older version") +
               ": the link plays it as saved through タヌ Studio's server on this machine (" +
               {"running": "running now",
                "no app": "running, but it serves no app until `cd web && npm run build`",
                "not running": "start it: `python3 labs/mascot-motion/studio_server.py`"}[studio] +
               f"). Anywhere else: lesson_package makes {lesson_id}.lesson.zip — open {player}, 📦 Mở gói bài, "
               "choose that file")
    for_model = {
        "id": lesson_id, "version": version, "title": RUBY.sub(r"\1", title), "titleVi": story.get("titleVi", ""),
        "scenes": len(scenes), "lines": lines, "start_scene": scene, "aspect": aspect, "link": link, "site": site,
        **({"site_link": site_link} if link != site_link else {}), "how": how,
        "shown": ("a client that renders MCP Apps plays it in the chat: the lesson as saved now, from its package "
                  if package else "a client that renders MCP Apps opens the site's copy of the lesson in the chat ") +
                 "— elsewhere give the person the link (see how) or make a video with lesson_export_mp4",
        **({"package_bytes": package["bytes"]} if package else {}),
        **({"note": note} if note else {}),
    }
    for_view = {
        "id": lesson_id, "title": title, "titleVi": story.get("titleVi", ""), "level": story.get("level", ""),
        "player": player, "link": link, "site": site, "scene": scene, "aspect": aspect, "autoplay": bool(autoplay),
        "scenes": scenes, "package": ({"name": package["name"], "bytes": package["bytes"], "meta": PACKAGE_META}
                                       if package else None), **({"note": note} if note else {}),
    }
    return for_model, for_view, package
