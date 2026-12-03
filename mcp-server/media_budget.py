#!/usr/bin/env python3
"""Media size budget for the published site and the repository (CI: after the site is assembled).

    python3 mcp-server/media_budget.py --site web/dist --repo           # report + exit 1 when a budget fails
    python3 mcp-server/media_budget.py --site web/dist --since origin/main  # + what this branch adds

GitHub Pages publishes at most 1 GB per site, git refuses files over 100 MB (warns at 50 MB), and every clone and
CI run downloads the whole history, so heavy media is checked before it lands. Budgets live in media-budget.json at
the repository root (MB): `site` (the whole published folder), `lesson` (one folder of stories/), `file` (any one
file of the site) and `repoFile` (any one tracked file). Over `warnMB` is reported, over `failMB` fails the run.
The report (largest lessons, largest files, MB per file type, WAV that should be MP3) goes to stdout and, in GitHub
Actions, to the job summary. Moving media out of the repository is an owner decision: see README "Dung lượng media"
(VITE_MEDIA_BASE_URL for a CDN, Git LFS and its CI bandwidth cost).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
BUDGET_PATH = REPO_ROOT / "media-budget.json"
MB = 1024 * 1024
DEFAULT_BUDGET: dict[str, dict[str, float]] = {
    "site": {"warnMB": 700, "failMB": 950},
    "lesson": {"warnMB": 20, "failMB": 40},
    "file": {"warnMB": 10, "failMB": 45},
    "repoFile": {"warnMB": 10, "failMB": 45},
}


def load_budget(path: Path | None = None) -> dict[str, dict[str, float]]:
    budget = {k: dict(v) for k, v in DEFAULT_BUDGET.items()}
    p = path or BUDGET_PATH
    if p.exists():
        for k, v in json.loads(p.read_text(encoding="utf-8")).items():
            if k in budget and isinstance(v, dict):
                budget[k].update({kk: float(vv) for kk, vv in v.items() if kk in ("warnMB", "failMB")})
    return budget


def _level(size: int, rule: dict[str, float]) -> str:
    if size > rule["failMB"] * MB:
        return "fail"
    if size > rule["warnMB"] * MB:
        return "warn"
    return "ok"


def _mb(n: int) -> str:
    return f"{n / MB:.1f} MB"


def scan_site(site: Path, budget: dict[str, dict[str, float]], top: int = 12) -> dict[str, Any]:
    files = [(p, p.stat().st_size) for p in site.rglob("*") if p.is_file()]
    total = sum(s for _, s in files)
    lessons: dict[str, int] = {}
    by_ext: dict[str, int] = {}
    wav = 0
    for p, s in files:
        rel = p.relative_to(site).parts
        if len(rel) > 2 and rel[0] == "stories":
            lessons[rel[1]] = lessons.get(rel[1], 0) + s
        ext = p.suffix.lower().lstrip(".") or "(none)"
        by_ext[ext] = by_ext.get(ext, 0) + s
        if ext == "wav" and rel[0] == "stories":
            wav += s
    findings: list[dict[str, Any]] = []
    lvl = _level(total, budget["site"])
    if lvl != "ok":
        findings.append({"level": lvl, "what": "site", "size": total,
                         "msg": f"site {_mb(total)} > {budget['site'][lvl + 'MB']:.0f} MB (GitHub Pages: 1 GB max)"})
    for name, s in lessons.items():
        lvl = _level(s, budget["lesson"])
        if lvl != "ok":
            findings.append({"level": lvl, "what": f"stories/{name}", "size": s,
                             "msg": f"lesson stories/{name} {_mb(s)} > {budget['lesson'][lvl + 'MB']:.0f} MB"})
    for p, s in files:
        lvl = _level(s, budget["file"])
        if lvl != "ok":
            rel = p.relative_to(site).as_posix()
            findings.append({"level": lvl, "what": rel, "size": s, "msg": f"file {rel} {_mb(s)} > {budget['file'][lvl + 'MB']:.0f} MB"})
    if wav:
        findings.append({"level": "info", "what": "wav", "size": wav,
                         "msg": f"{_mb(wav)} of WAV in stories/ (an MP3 of speech is ~10x smaller: web_audio.sh / ffmpeg -b:a 48k)"})
    return {
        "total": total,
        "files": len(files),
        "lessons": sorted(lessons.items(), key=lambda kv: -kv[1])[:top],
        "largest": sorted(((p.relative_to(site).as_posix(), s) for p, s in files), key=lambda kv: -kv[1])[:top],
        "byExt": sorted(by_ext.items(), key=lambda kv: -kv[1]),
        "findings": findings,
    }


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=REPO_ROOT, capture_output=True, text=True, check=True).stdout


def scan_repo(budget: dict[str, dict[str, float]], since: str | None = None, top: int = 12) -> dict[str, Any]:
    tracked = [f for f in _git("ls-files", "-z").split("\0") if f]
    sizes = []
    for f in tracked:
        p = REPO_ROOT / f
        if p.is_file() and not p.is_symlink():
            sizes.append((f, p.stat().st_size))
    findings = []
    for f, s in sizes:
        lvl = _level(s, budget["repoFile"])
        if lvl != "ok":
            findings.append({"level": lvl, "what": f, "size": s, "msg": f"tracked file {f} {_mb(s)} > {budget['repoFile'][lvl + 'MB']:.0f} MB"})
    added: list[tuple[str, int]] = []
    if since:
        # files this branch adds or changes, with their size now (each version stays in the history for good)
        changed = [f for f in _git("diff", "--name-only", "--diff-filter=AM", "-z", f"{since}...HEAD").split("\0") if f]
        added = sorted(((f, (REPO_ROOT / f).stat().st_size) for f in changed if (REPO_ROOT / f).is_file()), key=lambda kv: -kv[1])
        heavy = sum(s for _, s in added)
        if heavy > budget["repoFile"]["warnMB"] * MB:
            findings.append({"level": "warn", "what": "branch", "size": heavy,
                             "msg": f"this branch adds/changes {_mb(heavy)} of files since {since} (they stay in the history)"})
    return {
        "tracked": len(sizes),
        "total": sum(s for _, s in sizes),
        "largest": sorted(sizes, key=lambda kv: -kv[1])[:top],
        "added": added[:top],
        "findings": findings,
    }


def markdown(site: dict[str, Any] | None, repo: dict[str, Any] | None, budget: dict[str, dict[str, float]]) -> str:
    out = ["## Media budget", ""]
    findings = (site or {}).get("findings", []) + (repo or {}).get("findings", [])
    icon = {"fail": "❌", "warn": "⚠️", "info": "ℹ️"}
    if findings:
        out += [f"- {icon[f['level']]} {f['msg']}" for f in sorted(findings, key=lambda f: ("fail", "warn", "info").index(f["level"]))]
    else:
        out.append("✅ every budget holds")
    if site:
        b = budget["site"]
        out += ["", f"**Site** {_mb(site['total'])} in {site['files']} files (warn {b['warnMB']:.0f} MB, fail {b['failMB']:.0f} MB, Pages max 1 GB)", "",
                "| largest lessons | size |", "|---|---:|"]
        out += [f"| `stories/{n}` | {_mb(s)} |" for n, s in site["lessons"]]
        out += ["", "| largest files | size |", "|---|---:|"]
        out += [f"| `{n}` | {_mb(s)} |" for n, s in site["largest"]]
        out += ["", "By type: " + ", ".join(f"{e} {_mb(s)}" for e, s in site["byExt"][:8])]
    if repo:
        out += ["", f"**Repository** {repo['tracked']} tracked files, {_mb(repo['total'])} in the working tree "
                    f"(one file: warn {budget['repoFile']['warnMB']:.0f} MB, fail {budget['repoFile']['failMB']:.0f} MB)", "",
                "| largest tracked files | size |", "|---|---:|"]
        out += [f"| `{n}` | {_mb(s)} |" for n, s in repo["largest"]]
        if repo["added"]:
            out += ["", "| added / changed on this branch | size |", "|---|---:|"]
            out += [f"| `{n}` | {_mb(s)} |" for n, s in repo["added"]]
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", type=Path, help="the published folder (web/dist after the site is assembled)")
    ap.add_argument("--repo", action="store_true", help="also check the tracked files")
    ap.add_argument("--since", help="git ref: also list what this branch adds (e.g. origin/main)")
    ap.add_argument("--budget", type=Path, default=None, help="budget JSON (default: media-budget.json)")
    ap.add_argument("--json", action="store_true", help="print the raw report as JSON")
    args = ap.parse_args(argv)
    budget = load_budget(args.budget)
    site = scan_site(args.site, budget) if args.site else None
    repo = scan_repo(budget, since=args.since) if (args.repo or args.since) else None
    if args.json:
        print(json.dumps({"site": site, "repo": repo, "budget": budget}, ensure_ascii=False, indent=1))
    else:
        md = markdown(site, repo, budget)
        print(md)
        summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary:
            with open(summary, "a", encoding="utf-8") as fh:
                fh.write(md)
    failed = [f for f in (site or {}).get("findings", []) + (repo or {}).get("findings", []) if f["level"] == "fail"]
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
