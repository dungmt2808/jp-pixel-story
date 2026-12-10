"""The long documentation of the MCP tools, as MCP resources (jp://guide/<topic>) and through the `jp_guide` tool for
clients that do not read resources. A tool's own description stays short (≤ 400 characters: every description is in
every agent's context) and names the guide that has the rest.

Each topic is read from its file when asked, so the skill's references and these guides are never copied: the skill
(`.agents/plugins/jp-pixel-studio/skills/jp-pixel-story/`, mirrored to `.claude/skills/`) stays the one source of the
method, `mcp-server/guides/` of what each tool does with its parameters.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Callable

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parent
GUIDES = HERE / "guides"
SKILL = REPO_ROOT / ".agents" / "plugins" / "jp-pixel-studio" / "skills" / "jp-pixel-story"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def skill_section(title_start: str) -> str:
    """one `## ` section of SKILL.md, from its heading to the next `## `"""
    text = _read(SKILL / "SKILL.md")
    m = re.search(rf"^## {re.escape(title_start)}.*?(?=^## |\Z)", text, flags=re.M | re.S)
    if not m:
        raise KeyError(f"SKILL.md has no section '## {title_start}'")
    return m.group(0).rstrip() + "\n"


# topic -> (what it is, the text when asked)
TOPICS: dict[str, tuple[str, Callable[[], str]]] = {
    "lessons": ("every lesson_* tool in full: ops, saving, voices, pictures, packages, videos",
                lambda: _read(GUIDES / "lessons.md")),
    "songs": ("the score format, song_check and lesson_song, and the method of writing a song",
              lambda: _read(GUIDES / "songs.md") + "\n" + skill_section("Songs")),
    "direction": ("shots, camera moves, transitions and presets: how to use them and the method",
                  lambda: _read(GUIDES / "direction.md") + "\n" + _read(SKILL / "references" / "direction.md")),
    "pixel": ("the pixel art, pose and lip sync tools with their parameters",
              lambda: _read(GUIDES / "pixel.md")),
    "story-schema": ("story.json field by field (the skill's references/story-schema.md)",
                     lambda: _read(SKILL / "references" / "story-schema.md")),
    "art-style": ("the art bible: styles, palettes, routes A/B/C (the skill's references/art-style.md)",
                  lambda: _read(SKILL / "references" / "art-style.md")),
    "jlpt": ("JLPT exam pack formats: choukai, dokkai, gengo (the skill's references/jlpt-schemas.md)",
             lambda: _read(SKILL / "references" / "jlpt-schemas.md")),
    "skill": ("the whole jp-pixel-story skill: rules, engines, workflow (SKILL.md)",
              lambda: _read(SKILL / "SKILL.md")),
}


def topic_text(topic: str) -> str:
    if topic not in TOPICS:
        raise KeyError(f"no guide '{topic}' — the guides: {', '.join(TOPICS)}")
    return TOPICS[topic][1]()


def index() -> str:
    rows = "\n".join(f"- `{name}` (jp://guide/{name}): {what}" for name, (what, _) in TOPICS.items())
    return f"# Guides of the jp-pixel-studio MCP server\n\n{rows}\n"
