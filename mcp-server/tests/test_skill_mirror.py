"""The jp-pixel-story skill lives twice (AGENTS.md): the plugin's copy and the one Claude Code loads. An edit to one
alone left agents reading an older method; this fails until both say the same."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / ".agents" / "plugins" / "jp-pixel-studio" / "skills" / "jp-pixel-story"
CLAUDE = ROOT / ".claude" / "skills" / "jp-pixel-story"


def _files(root: Path) -> dict[str, bytes]:
    return {str(p.relative_to(root)): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def test_the_two_copies_of_the_skill_are_the_same() -> None:
    plugin, claude = _files(PLUGIN), _files(CLAUDE)
    assert plugin, f"no skill at {PLUGIN}"
    only = sorted(set(plugin) ^ set(claude))
    assert not only, f"in one copy only: {only} — copy {PLUGIN.relative_to(ROOT)} to {CLAUDE.relative_to(ROOT)}"
    differ = sorted(k for k in plugin if plugin[k] != claude[k])
    assert not differ, (f"the copies differ: {differ} — edit one, then copy it over the other "
                        f"(cp -r {PLUGIN.relative_to(ROOT)}/. {CLAUDE.relative_to(ROOT)}/)")
