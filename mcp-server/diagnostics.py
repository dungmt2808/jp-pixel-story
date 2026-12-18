"""Structured diagnostics of the content validator.

A validator message stays the text every caller reads (`issues` / `warnings` are lists of strings, and the tests,
the Studio and CI read them as such). A `Diag` is that text plus what a program needs: a stable `code`, the `path`
of what it is about, the `line` id it is about, and a `fix` when one change repairs it:

- {"op": "<lesson_edit op>", ...}: one op of `lesson_edit` (the Studio's own ops, labs/mascot-motion/lesson_cli.mjs);
- {"tool": "lesson_voice", "lines": [...]}: a tool call, when the repair is not an edit (a line has no voice yet).

`as_dicts(issues, warnings)` lists them as {code, severity, message, path?, line?, fix?} for an agent: the MCP tools
answer it as `checks`, so a program never parses the message text again.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any

_TAG = re.compile(r"^\[([^\]]+)\]")


def code_of(text: str) -> str:
    """the message's [Tag] as a code: "[Drag Clash] …" → "drag-clash"; no tag → "check" """
    m = _TAG.match(text)
    if not m:
        return "check"
    # Vietnamese tags keep their letters: "[No Hán Việt]" → "no-han-viet" (it was "no-h-n-vi-t")
    ascii_tag = unicodedata.normalize("NFKD", m.group(1).replace("đ", "d").replace("Đ", "D"))
    ascii_tag = "".join(c for c in ascii_tag if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", ascii_tag.lower()).strip("-") or "check"


class Diag(str):
    """a validator message that also knows its code, path, line and fix (see the module docstring)"""

    code: str
    path: str | None
    line: str | None
    fix: dict[str, Any] | None

    def __new__(cls, text: str, *, code: str | None = None, path: str | None = None, line: str | None = None,
                fix: dict[str, Any] | None = None) -> "Diag":
        obj = super().__new__(cls, text)
        obj.code = code or code_of(text)
        obj.path = path
        obj.line = line
        obj.fix = fix
        return obj

    def with_text(self, text: str) -> "Diag":
        """the same diagnostic with another text (a path in it rewritten)"""
        return Diag(text, code=self.code, path=self.path, line=self.line, fix=self.fix)


def retext(message: Any, text: str) -> Any:
    """`text` in place of `message`, keeping what a Diag knows"""
    return message.with_text(text) if isinstance(message, Diag) else text


def as_dict(message: Any, severity: str) -> dict[str, Any]:
    text = str(message)
    out: dict[str, Any] = {"code": getattr(message, "code", None) or code_of(text), "severity": severity, "message": text}
    for key in ("path", "line", "fix"):
        value = getattr(message, key, None)
        if value is not None:
            out[key] = value
    return out


def as_dicts(issues: list[Any], warnings: list[Any]) -> list[dict[str, Any]]:
    """the errors then the warnings, in order, as dicts (`issues[i]` is `as_dicts(...)[i]`)"""
    return [as_dict(m, "error") for m in issues] + [as_dict(m, "warning") for m in warnings]
