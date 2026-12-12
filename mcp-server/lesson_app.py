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
"""

from __future__ import annotations

import base64
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlsplit

import lesson_tools

VIEW_URI = "ui://jp-pixel-studio/lesson-player.html"
PACKAGE_META = "jp-pixel-studio/package"  # the result's _meta key of {name, bytes, base64}
VIEW_FILE = Path(__file__).resolve().parent / "apps" / "lesson_player.html"
DEFAULT_PLAYER = "https://dungmt2808.github.io/jp-pixel-story/"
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
    link = player + "?" + urlencode({"story": lesson_id, **({"scene": scene} if scene else {})})
    package = None
    note = ""
    if with_package:
        res = lesson_tools._package_bytes(lesson_id, True)
        data = res.get("zip") or b""
        if not data:
            note = "the lesson could not be packaged: the player opens the site's copy of it (if it is published)"
        elif len(data) > MAX_PACKAGE_BYTES:
            note = (f"the package is {len(data) / 1e6:.1f} MB, over the {MAX_PACKAGE_BYTES / 1e6:.0f} MB a chat app "
                    f"takes: the player opens the site's copy (lesson_export_mp4 makes a video of the draft)")
        else:
            package = {"name": f"{lesson_id}.lesson.zip", "bytes": len(data), "base64": base64.b64encode(data).decode("ascii")}
    lines = sum(len(s["lines"]) for s in scenes)
    title = story.get("titleJa") or lesson_id
    for_model = {
        "id": lesson_id, "version": version, "title": RUBY.sub(r"\1", title), "titleVi": story.get("titleVi", ""),
        "scenes": len(scenes), "lines": lines, "start_scene": scene, "aspect": aspect, "link": link,
        "shown": ("a client that renders MCP Apps plays it in the chat: the lesson as saved now, from its package "
                  if package else "a client that renders MCP Apps opens the site's copy of the lesson in the chat ") +
                 "— elsewhere give the person the link (lessons published on the site) or make a video with "
                 "lesson_export_mp4",
        **({"package_bytes": package["bytes"]} if package else {}),
        **({"note": note} if note else {}),
    }
    for_view = {
        "id": lesson_id, "title": title, "titleVi": story.get("titleVi", ""), "level": story.get("level", ""),
        "player": player, "link": link, "scene": scene, "aspect": aspect, "autoplay": bool(autoplay),
        "scenes": scenes, "package": ({"name": package["name"], "bytes": package["bytes"], "meta": PACKAGE_META}
                                       if package else None), **({"note": note} if note else {}),
    }
    return for_model, for_view, package
