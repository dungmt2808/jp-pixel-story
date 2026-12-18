"""タヌ Studio's lesson tab as MCP tools: an AI makes, edits, checks, voices, previews, packages and films a lesson
with the same code as the Studio's buttons.

- Edits run labs/mascot-motion/lesson.js (MM.Lesson, the Studio's lesson tab) through lesson_cli.mjs: a command and a
  click make the same lesson.
- Reading, saving (with the version a lesson was read at: a lesson changed since is never overwritten), validating,
  voicing and packaging go through labs/mascot-motion/studio_server.py, the Studio's own server code.
- Pictures (lesson_preview) and videos (lesson_export_mp4) come from the built app (web/dist) on the exporter's virtual
  clock, played from the lesson's package: the motions and guest characters the Studio has now travel with it.
- Only web/public/stories/<id>/ (STUDIO_STORIES_DIR) is written; a lesson made by art-src/<id>/build_story.py is not
  edited here (AGENTS.md rule 14: change the script) unless allow_generated.

Environment: STUDIO_STORIES_DIR (another lessons folder), MOTIONS_JSON / CHARACTERS_JSON / SCENES_JSON (other copies of
the Studio's data), PW_EXECUTABLE (a Chromium for Playwright), VOICEVOX_URL.
"""

from __future__ import annotations

import functools
import hashlib
import http.server
import importlib.util
import itertools
import json
import os
import re
import shutil
import socketserver
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator

REPO_ROOT = Path(__file__).resolve().parents[1]
LABS = REPO_ROOT / "labs" / "mascot-motion"
EXPORTER = REPO_ROOT / "exporter"
WEB_DIST = REPO_ROOT / "web" / "dist"
OUT_DIR = EXPORTER / "out"  # git-ignored: packages, frames and videos made by the tools
# the validator's code of a line without a clip: lesson_voice makes it, so a lesson being written saves without it
VOICE_LATER = "missing-audio"


def _unbased(res: dict[str, Any], base_version: str, version_read: str) -> dict[str, Any]:
    """a save without base_version went onto the lesson as it was on disk — which the agent may never have read (the
    Studio, a script or git changed it): say so, with the version it went onto"""
    if base_version or not res.get("saved"):
        return res
    return {**res, "warning": f"saved without base_version: the change went onto version {version_read} as it was on "
                              "disk, which you may not have read (the Studio, a script or git may have changed it) — "
                              "pass the version lesson_get / the last edit returned as base_version"}


def _voice_later(out: dict[str, Any], diagnostics: list[dict[str, Any]]) -> dict[str, Any]:
    """the validator's diagnostics as `checks` (code, severity, message, path, fix: diagnostics.py), and the lines
    lesson_voice makes listed once (needs_voice), not once more per line: the lesson.js quick check leaves them out
    (audioLater) and content_validator's missing-audio issue of each becomes one count"""
    need = set(out.get("needs_voice") or [])
    later = [d for d in diagnostics if d.get("code") == VOICE_LATER and d.get("line") in need]
    checks = [d for d in diagnostics if d not in later]
    if later:
        checks.append({"code": VOICE_LATER, "severity": "error", "message": f"[Missing audioUrl] {len(later)} line(s) of "
                       "needs_voice: lesson_voice makes them", "fix": {"tool": "lesson_voice", "lines": sorted(need)}})
    out["issues"] = [d["message"] for d in checks if d.get("severity") == "error"]
    out["warnings"] = [d["message"] for d in checks if d.get("severity") != "error"]
    out["checks"] = checks
    return out


class LessonToolError(RuntimeError):
    """A request the tools cannot do (bad op, unknown lesson, no node / web/dist): the message says why."""


@functools.lru_cache(maxsize=1)
def studio():
    """labs/mascot-motion/studio_server.py as a module (its STORIES_DIR follows STUDIO_STORIES_DIR)."""
    path = LABS / "studio_server.py"
    spec = importlib.util.spec_from_file_location("studio_server_for_mcp", path)
    if not spec or not spec.loader:
        raise LessonToolError(f"cannot load {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def stories_dir() -> Path:
    return Path(studio().STORIES_DIR)


def _data_file(env: str, name: str) -> Path:
    return Path(os.environ[env]).expanduser().resolve() if os.environ.get(env) else LABS / name


def _node() -> str:
    node = shutil.which("node")
    if not node:
        raise LessonToolError("node is not installed (the lesson tools run the Studio's JavaScript)")
    return node


def _run_node(script: Path, args: list[str], stdin: str | None = None, timeout: int = 180) -> tuple[int, dict]:
    res = subprocess.run([_node(), str(script), *args], input=stdin, capture_output=True, text=True, timeout=timeout,
                         env=dict(os.environ), cwd=str(script.parent))
    try:
        out = json.loads(res.stdout.strip().splitlines()[-1]) if res.stdout.strip() else {}
    except ValueError:
        out = {}
    if not out and res.returncode:
        raise LessonToolError(f"{script.name} failed ({res.returncode}): {(res.stderr or res.stdout).strip()[-1500:]}")
    return res.returncode, out


def _run_node_multiline(script: Path, args: list[str], timeout: int) -> tuple[int, dict, str]:
    """a script that prints a pretty JSON object last (lesson_frames.mjs, character_card.mjs) or logs then exits"""
    # stdin is /dev/null: over stdio the server's own stdin is the MCP pipe, never a child's to read
    res = subprocess.run([_node(), str(script), *args], capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                         env=dict(os.environ), cwd=str(script.parent))
    text = res.stdout.strip()
    start = text.find("{")
    try:
        out = json.loads(text[start:]) if start >= 0 else {}
    except ValueError:
        out = {}
    return res.returncode, out, (res.stderr + res.stdout)[-3000:]


def cli(request: dict) -> dict:
    """labs/mascot-motion/lesson_cli.mjs: info / new / check / edit with the Studio's lesson.js"""
    code, out = _run_node(LABS / "lesson_cli.mjs", [], stdin=json.dumps(request, ensure_ascii=False))
    if code or "error" in out:
        raise LessonToolError(out.get("error") or f"lesson_cli.mjs exit {code}")
    return out


def _read(lesson_id: str) -> tuple[dict, str, str]:
    try:
        path = studio().story_folder(lesson_id) / "story.json"
    except (ValueError, FileNotFoundError) as exc:
        raise LessonToolError(f"lesson '{lesson_id}': {exc}") from exc
    text = path.read_text(encoding="utf-8")
    return json.loads(text), text, studio().file_version(text)


def _shown(path: Path) -> str:
    return str(path.relative_to(REPO_ROOT)) if path.is_relative_to(REPO_ROOT) else str(path)


def _rule14(lesson_id: str) -> str | None:
    gen = studio().story_generator(lesson_id)
    if not gen:
        return None
    return (f"{lesson_id} is written by {gen} (AGENTS.md rule 14): edits to story.json are overwritten by its next run "
            f"and pytest fails while the two differ. Change the script and run it (with --force after hand edits), or "
            f"pass allow_generated=True and copy the change into the script yourself.")


# ------------------------------------------------------------------ reading
def lesson_list() -> dict:
    """The cinema lessons (what the Studio's lesson tab opens) + what a lesson can use (voices, sets, characters,
    costumes, actions, staged scenes) + every lesson_edit op."""
    info = cli({"cmd": "info"})
    return {"stories_dir": _shown(stories_dir()), "lessons": studio().list_lessons(), "studio": info, "vibe": vibe_names()}


def vibe_names() -> dict[str, list[str]]:
    """the names a scene's / a line's vibe fields take (set_scene light / bgm / overlays, a line's emote / sfx): the
    validator's own lists, so an agent picks one instead of guessing ('village' is no bgm)"""
    import content_validator as cv

    return {"bgm": sorted(cv.VIBE_BGM), "light": sorted(cv.VIBE_LIGHTS), "overlays": sorted(cv.OVERLAY_NAMES),
            "emote": sorted(cv.VIBE_EMOTES), "sfx": sorted(cv.VIBE_SFX)}


def _game_summary(inter: dict) -> dict:
    """a scene's game in short: an item's / a spot's voiced line by its id (the scene's `lines` has it in full)"""
    out = {k: inter.get(k) for k in ("type", "hint", "mode") if inter.get(k) is not None}
    for k in ("items", "spots"):
        if isinstance(inter.get(k), list):
            out[k] = [{**x, "line": x["line"].get("id") or "(a line)"} if isinstance(x, dict) and isinstance(x.get("line"), dict) else x
                      for x in inter[k]]
    return out


def _set_args(story: dict) -> list:
    """each set scene's set_backdrop arguments in the knob names (engawa's dango is stored as set.tray, moon as
    set:moon_close, clear as true): what an agent passes back to set_backdrop"""
    scenes = story.get("scenes") or []
    if not any(isinstance(sc, dict) and str(sc.get("backdrop") or "").startswith("set:") for sc in scenes):
        return []
    return cli({"cmd": "backdrops", "story": story}).get("scenes") or []


def _summary(story: dict, set_args: list | None = None) -> list[dict]:
    out = []
    set_args = set_args or []
    for i, sc in enumerate(story.get("scenes") or []):
        if not isinstance(sc, dict):
            out.append({"index": i, "error": "not an object"})
            continue
        lines = []
        for where, ln in _spoken(sc):
            if isinstance(ln, dict):
                lines.append({"id": ln.get("id"), "where": where, "voice": ln.get("voice"), "ja": ln.get("jaRuby") or ln.get("ja"),
                              "vi": ln.get("vi"), **({"reading": ln["ttsText"]} if ln.get("ttsText") else {}),
                              "voiced": bool(ln.get("audioUrl"))})
        people = {pid: {k: p.get(k) for k in ("kind", "x", "y", "face", "pose", "scale", "costume") if p.get(k) is not None}
                  for pid, p in (sc.get("people") or {}).items() if isinstance(p, dict)}
        cues = [c for c in (sc.get("cues") or []) if isinstance(c, dict)]
        inter = sc.get("interaction") if isinstance(sc.get("interaction"), dict) else None
        knobs = set_args[i] if i < len(set_args) else None
        out.append({"index": i, "id": sc.get("id"), "type": sc.get("type"), "backdrop": sc.get("backdrop"), "set": sc.get("set"),
                    **({"set_backdrop": knobs} if knobs else {}), "people": people, "lines": lines, **({"cues": cues} if cues else {}),
                    **({"game": _game_summary(inter)} if inter else {}),
                    **({"holdSec": sc["holdSec"]} if "holdSec" in sc else {})})
    return out


def _spoken(sc: dict) -> Iterator[tuple[str, Any]]:
    """lesson.js spokenLines: lines, choice responses, done / step lines, tap-spot lines, onTap lines"""
    for i, ln in enumerate(sc.get("lines") or []):
        yield f"lines[{i}]", ln
    mg = sc.get("minigame") if isinstance(sc.get("minigame"), dict) else {}
    for i, ch in enumerate(mg.get("choices") or []):
        if isinstance(ch, dict) and ch.get("responseLine"):
            yield f"minigame.choices[{i}].responseLine", ch["responseLine"]
    inter = sc.get("interaction") if isinstance(sc.get("interaction"), dict) else {}
    if inter.get("doneLine"):
        yield "interaction.doneLine", inter["doneLine"]
    for key in ("doneLines", "stepLines"):
        for i, ln in enumerate(inter.get(key) or []):
            if ln:
                yield f"interaction.{key}[{i}]", ln
    for i, sp in enumerate(inter.get("spots") or []):
        if isinstance(sp, dict) and sp.get("line"):
            yield f"interaction.spots[{i}].line", sp["line"]
    for i, it in enumerate(inter.get("items") or []):
        if isinstance(it, dict) and it.get("line"):
            yield f"interaction.items[{i}].line", it["line"]
    for pid, p in (sc.get("people") or {}).items():
        if isinstance(p, dict) and isinstance(p.get("onTap"), dict) and p["onTap"].get("line"):
            yield f"{pid}.onTap.line", p["onTap"]["line"]


def lesson_get(lesson_id: str, full: bool = False, scene: str | int | None = None) -> dict:
    story, _, version = _read(lesson_id)
    out: dict[str, Any] = {"id": lesson_id, "version": version, "path": _shown(stories_dir() / lesson_id / "story.json"),
                           "generator": studio().story_generator(lesson_id),
                           "title": {"ja": story.get("titleJa"), "vi": story.get("titleVi")}, "level": story.get("level"),
                           "author": story.get("author"), "license": story.get("license"),
                           "voices": {k: (v or {}).get("speakerId") for k, v in (story.get("voices") or {}).items()},
                           "scenes": _summary(story, _set_args(story))}
    if scene is not None:
        scenes = story.get("scenes") or []
        idx = scene if isinstance(scene, int) else next((i for i, sc in enumerate(scenes) if isinstance(sc, dict) and sc.get("id") == scene), -1)
        if not 0 <= idx < len(scenes):
            raise LessonToolError(f"scene '{scene}': no such scene")
        out["scene_json"] = scenes[idx]
    if full:
        out["story"] = story
    return out


# ------------------------------------------------------------------ writing
def lesson_create(lesson_id: str, title_ja: str, title_vi: str = "", level: str = "JLPT N5", author: str = "",
                  license: str = "") -> dict:
    made = cli({"cmd": "new", "id": lesson_id, "titleJa": title_ja, "titleVi": title_vi, "level": level})
    story, entry = made["story"], made["entry"]
    fields = {k: v for k, v in (("author", author), ("license", license)) if v}
    if fields:
        story = cli({"cmd": "edit", "story": story, "ops": [{"op": "set_story", "fields": fields}]})["story"]
    try:
        res = studio().create_lesson(story, entry)
    except (ValueError, FileExistsError) as exc:
        raise LessonToolError(str(exc)) from exc
    checked = cli({"cmd": "check", "story": story})
    return {**res, "id": lesson_id, "scenes": _summary(story), "quick": checked["quick"], "needs_voice": checked["needsVoice"],
            "next": "lesson_edit to write the scenes (version above as base_version), then lesson_voice, lesson_check, lesson_preview"}


def lesson_edit(lesson_id: str, ops: list[dict], base_version: str = "", save: bool = True, force: bool = False,
                allow_generated: bool = False, full: bool = False) -> dict:
    res = _lesson_edit(lesson_id, ops, base_version, save, force, allow_generated, full)
    return _unbased(res, base_version, res.pop("_read_version", ""))


def _lesson_edit(lesson_id: str, ops: list[dict], base_version: str, save: bool, force: bool, allow_generated: bool,
                 full: bool = False) -> dict:
    story, _, version = _read(lesson_id)
    if base_version and base_version != version:
        return {"saved": False, "conflict": True, "version": version,
                "error": f"stories/{lesson_id}/story.json changed since version {base_version} (the Studio, a script, git): read it "
                         f"again with lesson_get and redo the edit on version {version}"}
    edited = cli({"cmd": "edit", "story": story, "ops": ops})
    out: dict[str, Any] = {"results": edited["results"], "changes": edited["changes"], "dropped_clips": edited["dropped"],
                           "quick": edited["quick"], "needs_voice": edited["needsVoice"]}
    if not save:
        # the whole story only when asked: a long lesson's is tens of KB, over what an MCP client takes in one answer
        return {**out, "saved": False, "version": version, **({"story": edited["story"]} if full else {
            "note": "a dry run: nothing saved; `changes` lists every path the ops change (full=True returns the edited story)"})}
    blocked = _rule14(lesson_id)
    if blocked and not allow_generated:
        return {**out, "saved": False, "version": version, "error": blocked}
    full = studio().validate_lesson(lesson_id, edited["story"])
    blocking = [d for d in full["diagnostics"] if d["severity"] == "error" and d["code"] != VOICE_LATER]
    _voice_later(out, full["diagnostics"])
    if blocking and not force:
        return {**out, "saved": False, "version": version,
                "error": f"content_validator: {len(blocking)} issue(s) — fix them with more ops — a check's `fix` is the op when one repairs it (or force=True); lines without a voice yet do not block a save"}
    res = studio().save_lesson(lesson_id, edited["story"], force=True, base_version=version)
    if res.get("conflict"):
        return {**out, "saved": False, "conflict": True, "version": res["version"], "error": res.get("error")}
    return {**out, "saved": True, "version": res["version"], "path": res["path"], "pruned": res.get("pruned", []),
            **({"catalog": res["catalog"]} if res.get("catalog") else {}), **({"note": blocked} if blocked else {}),
            "_read_version": version}


def lesson_check(lesson_id: str) -> dict:
    story, _, version = _read(lesson_id)
    quick = cli({"cmd": "check", "story": story})
    full = studio().validate_lesson(lesson_id, story)
    return _voice_later({"id": lesson_id, "version": version, "ok": quick["quick"]["ok"] and full["ok"], "quick": quick["quick"],
                         "stats": full.get("stats", {}), "needs_voice": quick["needsVoice"],
                         "generator": studio().story_generator(lesson_id)}, full["diagnostics"])


def lesson_voice(lesson_id: str, lines: list[str] | None = None, base_version: str = "", allow_generated: bool = False) -> dict:
    """VOICEVOX clips for the lines that have none of their words (or `lines`), merged into story.json and saved."""
    story, _, version = _read(lesson_id)
    if base_version and base_version != version:
        return {"saved": False, "conflict": True, "version": version, "error": "story.json changed since that version: lesson_get again"}
    blocked = _rule14(lesson_id)
    if blocked and not allow_generated:
        return {"saved": False, "version": version, "error": f"{blocked} (generated lessons: voicevox_generate_story_audio after the script)"}
    ids = list(dict.fromkeys(lines or cli({"cmd": "check", "story": story})["needsVoice"]))
    if not ids:
        return {"saved": False, "version": version, "voiced": [], "note": "every line already has the voice of its words"}
    try:
        res = studio().voice_lines(lesson_id, story, ids)
    except studio().VoicevoxUnavailableError as exc:
        raise LessonToolError(f"{exc} — start VOICEVOX (voicevox_health) and try again") from exc
    except ValueError as exc:
        raise LessonToolError(str(exc)) from exc
    voiced = res.get("voiced", {})
    for sc in story.get("scenes") or []:
        if not isinstance(sc, dict):
            continue
        for _, ln in _spoken(sc):
            v = voiced.get(ln.get("id")) if isinstance(ln, dict) else None
            if v:
                ln.update(v)  # as the Studio merges them (studio.js voiceLines)
                for k in ("mouth", "moras"):
                    if not v.get(k):
                        ln.pop(k, None)
                if not v.get("ttsFor"):
                    ln.pop("ttsFor", None)
    if not voiced:
        return {"saved": False, "version": version, "voiced": [], "errors": res.get("errors", {})}
    saved = studio().save_lesson(lesson_id, story, force=True, base_version=version)
    if saved.get("conflict"):
        return {"saved": False, "conflict": True, "version": saved["version"], "error": saved.get("error")}
    readings = res.get("readings") or {}
    return _unbased({"saved": True, "version": saved["version"], "voiced": sorted(voiced), "errors": res.get("errors", {}), "format": res.get("format"),
                     "durations": {k: v.get("durationSec") for k, v in voiced.items()}, "issues": saved.get("issues", []),
                     # furigana the clip does not say: listen, then set_line reading (kana) + lesson_voice that line again
                     **({"readings": readings} if readings else {})}, base_version, version)


# ------------------------------------------------------------------ songs (song_maker.py)
def song_check(score: dict | str, lesson_id: str = "", scene: str | int | None = None) -> dict:
    """a score's errors (it cannot be sung) and warnings without singing it; when it can be sung, its length, bars,
    singers and the captions' times (song_maker.py has the format). With lesson_id + scene, the singers are completed
    from the lesson as lesson_song does (the scene's mascots, the singing style of the voice each talks with)."""
    import song_maker

    if isinstance(score, str):
        try:
            score = json.loads(score)
        except ValueError as exc:
            return {"ok": False, "errors": [f"score: not JSON ({exc})"], "warnings": []}
    if lesson_id and scene is not None and isinstance(score, dict):
        story, _, _ = _read(lesson_id)
        return song_check_story(story, score, scene)
    return song_maker.check(score)


def song_check_story(story: dict, score: dict | str, scene: str | int) -> dict:
    """song_check against a story as it is (the Studio's unsaved draft): the singers completed from its scene"""
    import song_maker

    if isinstance(score, str):
        try:
            score = json.loads(score)
        except ValueError as exc:
            return {"ok": False, "errors": [f"score: not JSON ({exc})"], "warnings": []}
    if not isinstance(score, dict):
        return {"ok": False, "errors": ["score: a JSON object (song_maker.py)"], "warnings": []}
    try:
        sc = _scene_of(story, scene)
        styles, names = _singing_voices(story, sc, score)
    except LessonToolError as exc:
        return {"ok": False, "errors": [str(exc)], "warnings": []}
    return song_maker.check({**score, "singers": styles, "names": names})


def _song_ready(story: dict, score: dict | str, scene: str | int) -> tuple[dict | None, dict]:
    """the score checked against the story's scene: (norm, report) — norm None when it cannot be sung"""
    import song_maker

    rep = song_check_story(story, score, scene)
    if not rep["ok"]:
        return None, rep
    sc = _scene_of(story, scene)
    score = json.loads(score) if isinstance(score, str) else score
    styles, names = _singing_voices(story, sc, score)
    return song_maker.load({**score, "singers": styles, "names": names}), {**rep, "singers": styles}


SONG_DANCE = re.compile(r"^sing_sway(_waltz)?_\d+(_\d)?$")


def _clear_song_sway(sc: dict, i: int) -> None:
    """lesson.js clearSongSway: the plain sways (sing_sway…) cued on line i go before a song sung again cues its singers"""
    cues = sc.get("cues")
    if not isinstance(cues, list):
        return
    plain = lambda mv: isinstance(mv, dict) and str(mv.get("do", "")).startswith("sing_sway") and set(mv) <= {"who", "do"}  # noqa: E731
    for cue in cues:
        if isinstance(cue, dict) and cue.get("line") == i and isinstance(cue.get("people"), list):
            cue["people"] = [mv for mv in cue["people"] if not plain(mv)]
    sc["cues"] = [c for c in cues if not (isinstance(c, dict) and c.get("line") == i and c.get("people") == [] and set(c) <= {"line", "delay", "people"})]


def song_dance(norm: dict) -> dict:
    """the sway that keeps a song's time (labs/mascot-motion/dances.mjs songDance): {name, motion} — sing_sway (4/4) or
    sing_sway_waltz (3/4) as motions.json has them at 120 BPM (motion None), else re-timed to the song's tempo as
    `<dance>_<bpm>`, a motion the lesson carries in story.mascotMotions"""
    _, out = _run_node(LABS / "dances.mjs", ["--song", f"{float(norm['bpm']):g}/{int(norm.get('bpb', 4))}"], timeout=60)
    if not isinstance(out, dict) or not out.get("name"):
        raise LessonToolError("dances.mjs --song: no dance for this song")
    return {"name": out["name"], "motion": out.get("motion")}


def put_song_dance(story: dict, dance: dict) -> None:
    """the song's sway into the lesson's own motions; a re-timed sway no cue plays any more goes"""
    own = story.get("mascotMotions") if isinstance(story.get("mascotMotions"), dict) else {}
    if dance.get("motion"):
        own = {**own, dance["name"]: dance["motion"]}
    used = set()
    for sc in story.get("scenes") or []:
        for cue in (sc.get("cues") or []) if isinstance(sc, dict) else []:
            for mv in (cue.get("people") or []) if isinstance(cue, dict) else []:
                if isinstance(mv, dict):
                    used.update(str(mv.get(k)) for k in ("do", "over", "pose", "then") if mv.get(k))
        for p in ((sc.get("people") or {}) if isinstance(sc, dict) else {}).values():
            if isinstance(p, dict) and p.get("pose"):
                used.add(str(p["pose"]))
    own = {k: v for k, v in own.items() if not SONG_DANCE.match(k) or k in used or k == dance.get("name")}
    if own:
        story["mascotMotions"] = own
    else:
        story.pop("mascotMotions", None)


def sing_line(story_id: str, story: dict, score: dict | str, scene: str | int, line_id: str, voice: str = "", vi: str = "") -> dict:
    """The score sung as the clip of line `line_id` (the line need not exist yet: the Studio adds it after) of a story
    as it is — saved or the Studio's draft. The clip goes next to the lesson's audio (stories/<id>/audio/<line>-<hash>);
    the line's fields come back to set or merge: the lyrics, `voice`'s mouth (default: who sings most), the chorus,
    the singers, `songScore` (the score, to change the song later) and a ttsHash. Nothing is saved here."""
    import song_maker

    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", str(line_id or "")):
        raise LessonToolError(f"line '{line_id}': a line id (a-z 0-9 _ -)")
    norm, rep = _song_ready(story, score, scene)
    if norm is None:
        return {"ok": False, "errors": rep["errors"], "warnings": rep["warnings"]}
    sung = song_maker.singers_of(norm)
    if not voice:
        count = {s: sum(1 for p in norm["phrases"] if song_maker.sings(norm, p["who"], s)) for s in sung}
        voice = max(sung, key=lambda s: (count[s], -sung.index(s)))
    if voice not in sung:
        raise LessonToolError(f"voice '{voice}': sings no phrase of this song ({', '.join(sung)})")
    voices = story.get("voices") if isinstance(story.get("voices"), dict) else {}
    if voice not in voices:
        raise LessonToolError(f"voice '{voice}': the lesson has no voice of that name ({', '.join(voices)}): the singer of a "
                              f"line is a lesson voice and the scene's person of the same id")
    fp = song_maker.fingerprint(norm)
    ext = "mp3" if shutil.which("ffmpeg") else "wav"
    name = f"{line_id}-{fp}.{ext}"
    path = studio().story_folder(story_id) / "audio" / name
    url = f"/stories/{story_id}/audio/{name}"
    try:
        info = song_maker.render(norm, path)
    except song_maker.VoicevoxUnavailable as exc:
        raise LessonToolError(f"{exc} — start VOICEVOX (voicevox_health) and try again") from exc
    fields = song_maker.sung_line(norm, info, voice, url, vi=vi)
    fields["songScore"] = json.loads(score) if isinstance(score, str) else score
    tts, _ = studio()._speech_modules()
    spec = tts.story_line_spec({"id": line_id, **fields}, voices)
    if spec is not None:
        fields["ttsHash"] = spec.fingerprint()  # its words' clip: lesson_voice / voicevox_generate_story_audio keep it
    # who sings: the scene's other mascots have a singing style too (rep["singers"]) but sing nothing — a ネコ座長 who
    # only hosts the show was listed, and the Studio made it sway with the singers
    return {"ok": True, "fields": fields, "voice": voice, "singers": {k: v for k, v in rep["singers"].items() if k in sung},
            "audio": path, "durationSec": info["durationSec"], "dance": song_dance(norm),
            "pitch": info.get("pitch"), "warnings": rep["warnings"] + _pitch_warnings(info)}


def _pitch_warnings(info: dict) -> list[str]:
    """the notes VOICEVOX sang off the written pitch (song_maker.pitch_report), as warnings to look at"""
    off = (info.get("pitch") or {}).get("off") or []
    return [f"sung off pitch: {x}" for x in off[:6]] + ([f"… and {len(off) - 6} more notes off pitch"] if len(off) > 6 else [])


def _engine_tag() -> str:
    """8 hex of the VOICEVOX engine that sings (its URL and /version): a scratch clip is reused only from the same one"""
    import urllib.request

    import song_maker

    url = song_maker.engine_url()
    try:
        with urllib.request.urlopen(f"{url}/version", timeout=3) as r:
            ver = r.read(64).decode("utf-8", "replace")
    except Exception:  # noqa: BLE001 — no /version (a stand-in): the URL alone
        ver = "?"
    return hashlib.sha256(f"{url}|{ver}".encode()).hexdigest()[:8]


def song_preview(story: dict | None, score: dict | str, scene: str | int | None = None) -> dict:
    """The score sung into a scratch clip to listen to (exporter/out/song-preview/<fingerprint>.mp3, made once): nothing
    of the lesson changes. With a story + scene the singers come from it, as sing_line takes them."""
    import song_maker

    if isinstance(story, dict) and scene is not None:
        norm, rep = _song_ready(story, score, scene)
    else:
        rep = song_maker.check(score)
        norm = song_maker.load(score) if rep["ok"] else None
    if norm is None:
        return {"ok": False, "errors": rep["errors"], "warnings": rep["warnings"]}
    # the clip of this score sung by this engine: another VOICEVOX (a test's stand-in, a new version) sings it anew
    fp = song_maker.fingerprint(norm) + _engine_tag()
    ext = "mp3" if shutil.which("ffmpeg") else "wav"
    path = OUT_DIR / "song-preview" / f"{fp}.{ext}"
    path.parent.mkdir(parents=True, exist_ok=True)
    made = path.with_name(f"{fp}.json")  # the same score (the same fingerprint) was sung already: that clip
    info = json.loads(made.read_text(encoding="utf-8")) if path.is_file() and made.is_file() else None
    if info is None:
        try:
            info = song_maker.render(norm, path)
        except song_maker.VoicevoxUnavailable as exc:
            raise LessonToolError(f"{exc} — start VOICEVOX (voicevox_health) and try again") from exc
        made.write_text(json.dumps({"durationSec": info["durationSec"], "pitch": info.get("pitch")}), encoding="utf-8")
    return {"ok": True, "file": path, "name": path.name, "durationSec": info["durationSec"], "lyrics": song_maker.lyrics(norm),
            "singers": song_maker.singers_of(norm), "pitch": info.get("pitch"), "warnings": rep["warnings"] + _pitch_warnings(info)}


def _scene_of(story: dict, scene: str | int) -> dict:
    scenes = story.get("scenes") or []
    idx = scene if isinstance(scene, int) else next((i for i, s in enumerate(scenes) if isinstance(s, dict) and s.get("id") == scene), -1)
    if not (isinstance(idx, int) and 0 <= idx < len(scenes)) or not isinstance(scenes[idx], dict):
        known = ", ".join(f"{i}:{s.get('id')}" for i, s in enumerate(scenes) if isinstance(s, dict))
        raise LessonToolError(f"scene '{scene}': no such scene ({known})")
    return scenes[idx]


def _singing_voices(story: dict, sc: dict, score: dict) -> tuple[dict, dict]:
    """score.singers ({person: style} or [person, …]) completed from the lesson: each a mascot of the scene, its style
    3000 + the talk style its lesson voice speaks with (ずんだもん 3 → 3003), its caption name from that voice's label"""
    people = sc.get("people") if isinstance(sc.get("people"), dict) else {}
    voices = story.get("voices") if isinstance(story.get("voices"), dict) else {}
    table = json.loads((REPO_ROOT / "web" / "src" / "data" / "voicevox_characters.json").read_text(encoding="utf-8"))["styles"]
    want = score.get("singers") or [pid for pid, p in people.items() if str((p or {}).get("kind", "")).startswith("mascot:")]
    if isinstance(want, list):
        want = {str(w): None for w in want}
    if not isinstance(want, dict) or not want:
        raise LessonToolError("singers: the scene's mascots who sing ({person: style} or [person, …])")
    styles, names = {}, dict(score.get("names") or {})
    for who, style in want.items():
        p = people.get(who)
        if not isinstance(p, dict) or not str(p.get("kind", "")).startswith("mascot:"):
            raise LessonToolError(f"singer '{who}': not a mascot of scene '{sc.get('id')}' ({', '.join(people)}) — a mascot lip-syncs its part")
        voice = voices.get(who) or voices.get(str(p["kind"]).split(":", 1)[1])
        if style is None:
            if not isinstance(voice, dict) or not isinstance(voice.get("speakerId"), int):
                raise LessonToolError(f"singer '{who}': no lesson voice to take a singing style from — give singers: {{'{who}': 3003}}")
            style = 3000 + voice["speakerId"]
        if str(style) not in table or int(style) < 3000:
            raise LessonToolError(f"singer '{who}': VOICEVOX has no singing style {style} (singing styles: 3000 + a talk style "
                                  f"that sings — ずんだもん 3003, 春日部つむぎ 3008, もち子さん 3080, 青山龍星 3084, 四国めたん 3002…)")
        styles[who] = int(style)
        if who not in names and isinstance(voice, dict) and voice.get("label"):
            names[who] = re.sub(r"\s*\(.*\)\s*$", "", str(voice["label"])).strip()
    return styles, names


def lesson_song(lesson_id: str, score: dict | str, scene: str | int, voice: str = "", line: str = "", at: int | None = None,
                vi: str = "", base_version: str = "", allow_generated: bool = False, sway: bool = False) -> dict:
    """Sing a song in a scene: the score (song_maker.py) is checked, sung by VOICEVOX with its band into one clip next to
    the lesson's audio, and played as one line of `scene` — a new line (at index `at`, default the end) or `line`
    replaced. The line carries the lyrics (captions timed on the clip), `voice`'s mouth (default: the singer of the most
    phrases) and the others' (`chorus`), their singing styles (`singers`, credited VOICEVOX:<character>). `dance` is the
    sway that keeps the song's time (song_dance); sway=True cues it on every singer of the scene."""
    import song_maker

    story, _, version = _read(lesson_id)
    if base_version and base_version != version:
        return {"saved": False, "conflict": True, "version": version, "error": "story.json changed since that version: lesson_get again"}
    blocked = _rule14(lesson_id)
    if blocked and not allow_generated:
        return {"saved": False, "version": version,
                "error": f"{blocked} (a generated lesson sings from its script: song_maker.load / render / sung_line, as art-src/youbi-uta)"}
    if isinstance(score, str):
        try:
            score = json.loads(score)
        except ValueError as exc:
            raise LessonToolError(f"score: not JSON ({exc})") from exc
    if not isinstance(score, dict):
        raise LessonToolError("score: a JSON object (song_maker.py)")
    sc = _scene_of(story, scene)
    idx = story["scenes"].index(sc)
    rep = song_check_story(story, score, idx)
    if not rep["ok"]:
        return {"saved": False, "version": version, "errors": rep["errors"], "warnings": rep["warnings"]}
    norm, _ = _song_ready(story, score, idx)
    sung = song_maker.singers_of(norm)
    if not voice:
        count = {s: sum(1 for p in norm["phrases"] if song_maker.sings(norm, p["who"], s)) for s in sung}
        voice = max(sung, key=lambda s: (count[s], -sung.index(s)))
    voices = story.get("voices") if isinstance(story.get("voices"), dict) else {}
    if voice not in sung:
        raise LessonToolError(f"voice '{voice}': sings no phrase of this song ({', '.join(sung)})")
    if voice not in voices:
        raise LessonToolError(f"voice '{voice}': the lesson has no voice of that name ({', '.join(voices)}): the singer of a "
                              f"line is a lesson voice and the scene's person of the same id")
    # the line: an existing one replaced, or a new one (the Studio's add_line, then sung)
    if line:
        target = next((ln for ln in (sc.get("lines") or []) if isinstance(ln, dict) and ln.get("id") == line), None)
        if target is None:
            raise LessonToolError(f"line '{line}': not a line of scene '{sc.get('id')}'")
        work = story
    else:
        title = "　".join(p["jaRuby"] for p in norm["phrases"])
        edited = cli({"cmd": "edit", "story": story, "ops": [{"op": "add_line", "scene": idx, "ja": title, "vi": vi or "♪", "voice": voice,
                                                            **({"at": at} if at is not None else {})}]})
        work = edited["story"]
        lid = edited["results"][0]["line"]
        target = next(ln for ln in work["scenes"][idx]["lines"] if ln.get("id") == lid)
    made = sing_line(lesson_id, work, score, idx, target["id"], voice=voice, vi=vi)
    if not made["ok"]:
        return {"saved": False, "version": version, "errors": made["errors"], "warnings": made["warnings"]}
    fields = made["fields"]
    path, info, styles, dance = made["audio"], {"durationSec": made["durationSec"]}, made["singers"], made["dance"]
    for k in ("ttsText", "ttsFor", "ttsHash", "chorus", "singers", "mouth", "moras", "lyrics", "songScore", "songFingerprint", "speakerId"):
        target.pop(k, None)
    target.update(fields)
    put_song_dance(work, dance)
    swaying: list[str] = []
    if sway:
        _clear_song_sway(work["scenes"][idx], work["scenes"][idx]["lines"].index(target))  # who no longer sings stops
        swaying = [who for who in styles if who in (work["scenes"][idx].get("people") or {})]
        if swaying:
            work = cli({"cmd": "edit", "story": work, "ops": [{"op": "add_cue", "line": target["id"], "who": who, "action": dance["name"]}
                                                             for who in swaying]})["story"]
            target = next(ln for ln in work["scenes"][idx]["lines"] if ln.get("id") == target["id"])
    put_song_dance(work, dance)  # an older re-timed sway the new cues replaced goes
    full = studio().validate_lesson(lesson_id, work)
    res = studio().save_lesson(lesson_id, work, force=True, base_version=version)
    if res.get("conflict"):
        return {"saved": False, "conflict": True, "version": res["version"], "error": res.get("error")}
    return _unbased({"saved": True, "version": res["version"], "scene": sc.get("id"), "line": target["id"], "audio": _shown(path),
            "durationSec": info["durationSec"], "voice": voice, "singers": styles, "lyrics": [
                {"at": x["at"], "who": x.get("speakerLabel", ""), "jaRuby": x["jaRuby"]} for x in fields["lyrics"]],
            "dance": dance["name"], **({"swaying": swaying} if sway else {}),
            "pitch": made["pitch"], "warnings": made["warnings"], "issues": full["issues"],
            "look_at": "lesson_preview the scene while it sings (mouths, the caption)" + (
                "" if sway else f", then dance: add_cue {{line, who, action: '{dance['name']}'}} (the sway in the song's time)")},
        base_version, version)


# ------------------------------------------------------------------ packages, pictures, videos
def _studio_data() -> tuple[dict, dict]:
    motions = json.loads(_data_file("MOTIONS_JSON", "motions.json").read_text(encoding="utf-8"))
    chars_path = _data_file("CHARACTERS_JSON", "characters.json")
    characters = json.loads(chars_path.read_text(encoding="utf-8")) if chars_path.exists() else {"palette": {}, "guests": {}}
    return motions, characters


def _package_bytes(lesson_id: str, force: bool) -> dict:
    story, _, version = _read(lesson_id)
    motions, characters = _studio_data()
    try:
        res = studio().package_lesson(lesson_id, story, force=force, motions=motions, characters=characters)
    except ValueError as exc:
        raise LessonToolError(str(exc)) from exc
    return {**res, "version": version}


def lesson_package(lesson_id: str, out_path: str = "", force: bool = False) -> dict:
    res = _package_bytes(lesson_id, force)
    if not res.get("packaged"):
        return {"packaged": False, "issues": res["issues"], "warnings": res["warnings"],
                "error": "content_validator has issues: fix them (lesson_voice for missing voices) or force=True"}
    out = Path(out_path).expanduser().resolve() if out_path else OUT_DIR / f"{lesson_id}.lesson.zip"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(res["zip"])
    m = res["manifest"]
    return {"packaged": True, "path": str(out), "bytes": len(res["zip"]), "sha256": hashlib.sha256(res["zip"]).hexdigest(),
            "files": len(m.get("files", [])), "credits": m.get("credits", []), "license": m.get("license", {}),
            "motions": m.get("motions", []), "warnings": res["warnings"], "version": res["version"],
            "check": "cd mcp-server && uv run python lesson_package.py verify <path> --validate"}


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args: Any) -> None:  # noqa: D401 - silence
        pass


@contextmanager
def _serve_app() -> Iterator[str]:
    """web/dist (the built app) on a free local port"""
    if not (WEB_DIST / "index.html").is_file():
        raise LessonToolError("web/dist is missing: cd web && npm run build (lesson pictures and videos play the built app)")
    handler = functools.partial(_Quiet, directory=str(WEB_DIST))
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        yield f"http://127.0.0.1:{srv.server_address[1]}"
    finally:
        srv.shutdown()
        srv.server_close()


def stage_marks(sc: dict) -> list[dict]:
    """what a scene places on the 320×200 stage, as lesson_preview(grid=True) marks it: people's feet, drag cards
    (from → to), tap spots (with their radius), hold boxes"""
    marks: list[dict] = []
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)  # noqa: E731
    for pid, p in (sc.get("people") or {}).items():
        if isinstance(p, dict) and num(p.get("x")) and num(p.get("y")):
            marks.append({"label": pid, "x": p["x"], "y": p["y"]})
    inter = sc.get("interaction") if isinstance(sc.get("interaction"), dict) else {}
    items = inter.get("items")
    for it in (items if isinstance(items, list) else []):
        if not isinstance(it, dict):
            continue
        name = str(it.get("label") or it.get("id") or "")
        for key, tag in (("from", ""), ("to", "→")):
            xy = it.get(key)
            if isinstance(xy, list) and len(xy) == 2 and all(num(v) for v in xy):
                marks.append({"label": f"{tag}{name}", "x": xy[0], "y": xy[1]})
    spots = inter.get("spots")
    for sp in (spots if isinstance(spots, list) else []):
        if isinstance(sp, dict) and num(sp.get("x")) and num(sp.get("y")):
            marks.append({"label": str(sp.get("label") or sp.get("id") or ""), "x": sp["x"], "y": sp["y"], "r": sp.get("r") or 14})
    hold = inter.get("box") if inter.get("type") == "hold" else None
    if isinstance(hold, list) and len(hold) == 4 and all(num(v) for v in hold):
        marks.append({"label": "hold", "x": (hold[0] + hold[2]) / 2, "y": (hold[1] + hold[3]) / 2, "r": max(hold[2] - hold[0], hold[3] - hold[1]) / 2})
    return marks


ASPECTS = ("16:10", "9:16")


def _aspect_args(aspect: str, width: int) -> list[str]:
    """--aspect / --width of export_video.mjs and lesson_frames.mjs (width 0: theirs, 960 or 1080 for 9:16)"""
    a = "9:16" if aspect in ("9:16", "9x16", "portrait", "vertical") else aspect
    if a not in ASPECTS:
        raise LessonToolError(f"aspect '{aspect}': 16:10 (the player) or 9:16 (vertical, 1080×1920 for TikTok / Reels / Shorts)")
    return (["--aspect", a] if a != "16:10" else []) + (["--width", str(int(width))] if width else [])


def _page_job(lesson_id: str, kind: str, key: str, issues: list, work: Callable[[], dict]) -> tuple[dict, bool]:
    """a job of a browser on the lesson (lesson_preview's pictures, lesson_timeline's check run): started in a thread,
    or the same one (`key`) still running joined. (job, joined)"""
    with _JOBS_LOCK:
        busy = next((j for j in _PREVIEWS.values() if j["key"] == key and j["thread"].is_alive()), None)
        if busy is not None:
            return busy, True
        done = [k for k, j in _PREVIEWS.items() if not j["thread"].is_alive()]
        for k in done[:max(0, len(done) - 20)]:  # the answers of old jobs, kept for a late job= call
            del _PREVIEWS[k]
        job_id = f"{lesson_id}-{kind}-{int(time.time())}-{next(_PREVIEW_IDS)}"
        busy = {"id": job_id, "kind": kind, "lesson": lesson_id, "key": key, "t0": time.monotonic(), "result": None,
                "error": None, "issues": issues}

        def run(job=busy) -> None:
            try:
                job["result"] = work()
            except Exception as exc:  # noqa: BLE001 — the next call answers with it
                job["error"] = str(exc)[-2000:]

        busy["thread"] = threading.Thread(target=run, name=f"{kind}-{job_id}", daemon=True)
        _PREVIEWS[job_id] = busy
        busy["thread"].start()
        return busy, False


def _page_job_again(lesson_id: str, kind: str, job: str, wait_sec: float) -> dict:
    with _JOBS_LOCK:
        found = _PREVIEWS.get(job)
    if found is None or found["lesson"] != lesson_id or found.get("kind", "preview") != kind:
        mine = [k for k, j in _PREVIEWS.items() if j.get("kind", "preview") == kind]
        raise LessonToolError(f"no {kind} job '{job}' of '{lesson_id}' in this server (jobs: {', '.join(mine) or 'none'})"
                              f" — lesson_{kind} without job starts one")
    return _preview_wait(found, wait_sec)


def lesson_preview(lesson_id: str, scene: int = 0, at: list[float | str] | None = None, out_dir: str = "", width: int = 0,
                   grid: bool = False, aspect: str = "16:10", wait_sec: float = 40, job: str = "", line: str = "") -> dict:
    """PNG pictures of a scene at chosen seconds, played from the lesson's package (voices or not). grid: the stage's
    320×200 coordinates over each picture, with the scene's people, game cards and spots marked. aspect "9:16": the
    vertical player (the window of the stage a phone video shows).
    line: seek to that line (a scene's line, or a game's step / done line) instead: `at` from where it starts, in
    seconds or "start" / "mid" / "end" of its clip (default all three) — the moment a line names, without guessing
    seconds from the scene's start (lesson_timeline lists the lines and when they play).
    A job of this server like an MP4: the first browser of a fresh container took 66 s, over the minute an MCP client
    waits for a tool, and the answer was lost. It waits up to wait_sec, then answers {running, job};
    lesson_preview(lesson_id, job=…) waits for that job again, and the same preview asked again joins the one running."""
    if job:
        return _page_job_again(lesson_id, "preview", job, wait_sec)
    size = _aspect_args(aspect, width)
    res = _package_bytes(lesson_id, force=True)
    out = Path(out_dir).expanduser().resolve() if out_dir else OUT_DIR / "frames" / lesson_id
    marks = [str(t).strip().lower() for t in (at or [])] if line else []
    bad = [t for t in marks if t not in ("start", "mid", "end") and not re.fullmatch(r"\d+(\.\d+)?", t)]
    if bad:
        raise LessonToolError(f"at {bad}: with line, seconds from the line's start or start / mid / end")
    if not line and any(isinstance(t, str) for t in (at or [])):
        raise LessonToolError("at \"start\" / \"mid\" / \"end\" need line=…: without it, at is seconds from the scene's start")
    stories = (_read(lesson_id)[0].get("scenes") or []) if (grid or line) else []
    if line:
        found = next((i for i, sc in enumerate(stories) if isinstance(sc, dict) and line in _scene_line_ids(sc)), None)
        if found is None:
            raise LessonToolError(f"no line '{line}' in '{lesson_id}' (lesson_get lists them; lesson_timeline shows when each plays)")
        scene = found
    extra: list[str] = []
    if grid:
        sc = stories[int(scene)] if 0 <= int(scene) < len(stories) and isinstance(stories[int(scene)], dict) else {}
        extra = ["--grid", "--marks", json.dumps(stage_marks(sc), ensure_ascii=False)]
    when = ["--line", line, *(["--at", ",".join(marks)] if marks else [])] if line else \
        ["--scene", str(int(scene)), "--at", ",".join(str(float(t)) for t in (at or [0.5, 2, 4]))]
    args = [*when, "--out", str(out), *size, *extra]
    key = hashlib.sha256(res["zip"] + json.dumps(args).encode()).hexdigest()
    busy, joined = _page_job(lesson_id, "preview", key, res.get("issues", []),
                             lambda zip_bytes=res["zip"]: _preview_run(lesson_id, zip_bytes, out, args))
    view = _preview_wait(busy, wait_sec)
    return {**view, "note": "the same preview was being made already: this is that job"} if joined else view


def _scene_line_ids(sc: dict) -> list[str]:
    """the ids of every voiced line of a scene: its lines, its game's (a tap spot's, a drag card's, a step's, the done
    line) and a person's tap line — what the voices and the timeline count (tts_spec.iter_story_lines)"""
    from tts_spec import iter_story_lines

    return [str(ln.get("id")) for ln, _ in iter_story_lines({"scenes": [sc]}) if isinstance(ln, dict) and ln.get("id")]


def _preview_run(lesson_id: str, zip_bytes: bytes, out: Path, args: list[str]) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="lesson-preview-") as td:
        zpath = Path(td) / f"{lesson_id}.lesson.zip"
        zpath.write_bytes(zip_bytes)
        with _serve_app() as url:
            code, frames, log = _run_node_multiline(EXPORTER / "lesson_frames.mjs", ["--package", str(zpath), "--url", url, *args],
                                                    timeout=300)
    if "error" in frames or not frames.get("frames"):
        raise LessonToolError(f"lesson_frames.mjs: {frames.get('error') or log}")
    return {**frames, "ok": code == 0}


def lesson_timeline(lesson_id: str, wait_sec: float = 40, job: str = "") -> dict:
    """the lesson's timeline as the player plays it (export_video.mjs --check on its package, the virtual clock of the
    MP4): each scene's start and length, each line (when, its clip's length, who, its words), each game's span, the
    music, lines that never played; `text` is the same in lines to read. A job like lesson_preview's: {running, job}
    after wait_sec, lesson_timeline(lesson_id, job=…) waits again."""
    if job:
        return _page_job_again(lesson_id, "timeline", job, wait_sec)
    res = _package_bytes(lesson_id, force=True)
    busy, joined = start_timeline(lesson_id, res["zip"], OUT_DIR / "timeline" / lesson_id, res.get("issues", []))
    view = _preview_wait(busy, wait_sec, look_at=None)
    return {**view, "note": "the same timeline was being measured already: this is that job"} if joined else view


def start_timeline(lesson_id: str, zip_bytes: bytes, out: Path, issues: list | None = None) -> tuple[dict, bool]:
    """a timeline job of a package (lesson_timeline, the Studio's ⏱ on its draft): (job, joined)"""
    key = hashlib.sha256(zip_bytes + b"timeline").hexdigest()
    return _page_job(lesson_id, "timeline", key, issues or [], lambda: timeline_of_package(lesson_id, zip_bytes, out))


def page_job_view(job_id: str) -> dict:
    """where a preview / timeline job is now, without waiting (the Studio polls it)"""
    with _JOBS_LOCK:
        found = _PREVIEWS.get(job_id)
    if found is None:
        raise LessonToolError(f"no job '{job_id}' in this server")
    return _preview_wait(found, 0, look_at=None)


def timeline_of_package(lesson_id: str, zip_bytes: bytes, out: Path, max_sec: int = 900) -> dict:
    """export_video.mjs --check --timeline on a lesson package: {timeline, text, problems, report} (also the Studio's ⏱)"""
    out.mkdir(parents=True, exist_ok=True)
    report = out / f"{lesson_id}.check.json"
    text_file = out / f"{lesson_id}.timeline.txt"
    for f in (report, text_file):
        f.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(prefix="lesson-timeline-") as td:
        zpath = Path(td) / f"{lesson_id}.lesson.zip"
        zpath.write_bytes(zip_bytes)
        with _serve_app() as url:
            r = subprocess.run([_node(), str(EXPORTER / "export_video.mjs"), "--package", str(zpath), "--url", url, "--check",
                                "--timeline", "--out", str(out / f"{lesson_id}.mp4"), "--max-sec", str(int(max_sec))],
                               capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=max(600, int(max_sec) * 3),
                               env=dict(os.environ), cwd=str(EXPORTER))
    if not report.is_file():
        raise LessonToolError(f"export_video.mjs --check failed ({r.returncode}): {(r.stdout + r.stderr)[-1500:]}")
    rep = json.loads(report.read_text(encoding="utf-8"))
    problems = list(rep.get("errors", [])) + [f"missing audio: {u}" for u in rep.get("missingAudio", [])] + \
        [f"voices overlap: {o.get('a')} / {o.get('b')} by {o.get('overlapMs')} ms" for o in rep.get("overlaps", [])]
    tl = rep.get("timeline") or {}
    return {"timeline": tl, "text": text_file.read_text(encoding="utf-8") if text_file.is_file() else "",
            "problems": problems, "report": str(report),
            "next": "lesson_preview(lesson_id, line=\"<id>\") shows a line at its start / middle / end"}


def _preview_wait(job: dict[str, Any], wait_sec: float, look_at: str | None = "open each PNG: characters on their marks, "
                  "faces clear of game cards, costumes, captions") -> dict:
    job["thread"].join(max(0.0, min(float(wait_sec), MAX_WAIT_SEC)))
    if job["error"]:
        raise LessonToolError(job["error"])
    view = {"job": job["id"], "elapsed_sec": round(time.monotonic() - job["t0"], 1)}
    kind = job.get("kind", "preview")
    if job["result"] is None:
        return {**view, "done": False, "running": True,
                "next": f"lesson_{kind}(lesson_id=\"{job['lesson']}\", job=\"{job['id']}\") waits for it again (up to wait_sec "
                        "each call; a fresh container's first browser takes about a minute)"}
    return {**job["result"], **view, "done": True, "issues": job["issues"], **({"look_at": look_at} if look_at else {})}


def _frame_png(mp4: Path, sec: float, out: Path) -> bool:
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0.0, sec):.3f}", "-i", str(mp4), "-frames:v", "1", str(out)],
                       capture_output=True, text=True, timeout=60)
    return r.returncode == 0 and out.is_file()


def _export_mp4_run(lesson_id: str, zip_bytes: bytes, out: Path, fps: int, width: int, voice_only: bool, max_sec: int,
                    log_path: Path, aspect: str = "16:10") -> dict:
    """export_video.mjs on the package, then what to look at: frames of every scene, every line, the end"""
    with tempfile.TemporaryDirectory(prefix="lesson-mp4-") as td:
        zpath = Path(td) / f"{lesson_id}.lesson.zip"
        zpath.write_bytes(zip_bytes)
        with _serve_app() as url, log_path.open("w", encoding="utf-8") as log:
            args = ["--package", str(zpath), "--url", url, "--out", str(out), "--fps", str(int(fps)), *_aspect_args(aspect, width),
                    "--max-sec", str(int(max_sec)), "--workers", MP4_WORKERS] + (["--voice-only"] if voice_only else [])
            r = subprocess.run([_node(), str(EXPORTER / "export_video.mjs"), *args], stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                               text=True, timeout=max(600, int(max_sec) * 6), env=dict(os.environ), cwd=str(EXPORTER))
    tail = log_path.read_text(encoding="utf-8", errors="replace")[-1500:]
    tl_path = Path(f"{out}.timeline.json")
    if not tl_path.is_file():
        raise LessonToolError(f"export_video.mjs failed ({r.returncode}): {tail}")
    tl = json.loads(tl_path.read_text(encoding="utf-8"))
    desc = Path(f"{out}.description.txt")  # the text to post with the video: title, about, credits, hashtags
    frames_dir = Path(f"{out}.frames")
    frames_dir.mkdir(exist_ok=True)
    # what to look at: each scene once its dissolve is over (≈ 0.6 s), each line halfway through (a clip's length is
    # `durationMs`), the lesson's last frame and the end card (the voices, author and licence) after it
    total = float(tl.get("durationSec") or 0)
    lesson_end = float(tl.get("lessonSec") or total)
    starts = [s["atSec"] for s in tl.get("scenes", [])] + [lesson_end]
    picks = [(f"scene {s['sceneIdx']}", min(s["atSec"] + 1.0, (s["atSec"] + starts[i + 1]) / 2)) for i, s in enumerate(tl.get("scenes", []))]
    picks += [(f"line {c.get('lineId')}", c.get("offsetMs", 0) / 1000 + (c.get("durationMs") or 1000) / 2000)
              for c in tl.get("clips", []) if (c.get("kind") or "voice") == "voice"]
    picks.append(("the end", max(0.0, lesson_end - 0.2)))
    if total - lesson_end > 0.5:
        picks.append(("end credits", total - 0.2))
    picks.sort(key=lambda p: p[1])
    frames = []
    for label, sec in picks:
        f = frames_dir / f"{sec:07.2f}s-{re.sub(r'[^a-z0-9]+', '_', label)}.png"
        if _frame_png(out, sec, f):
            frames.append({"label": label, "at": round(sec, 2), "file": str(f)})
    voices = [{"line": c.get("lineId"), "at": round(c.get("offsetMs", 0) / 1000, 3), "sec": round((c.get("durationMs") or 0) / 1000, 3)}
              for c in tl.get("clips", []) if (c.get("kind") or "voice") == "voice"]
    problems = list(tl.get("errors", [])) + [f"missing audio: {u}" for u in tl.get("missingAudio", [])] + \
        [f"voices overlap: {o.get('a')} / {o.get('b')} by {o.get('overlapMs')} ms" for o in tl.get("overlaps", [])] + \
        [f"{tl.get('aspect', aspect)}: {c} — shorten the line (or split it) so its caption fits" for c in (tl.get("layout") or {}).get("cut", [])] + \
        [f"web font not loaded: {f} — its text shows in the fallback font (the network? --local-fonts)"
         for f in (tl.get("renderer") or {}).get("fontsMissing", [])]
    shrunk = (tl.get("layout") or {}).get("shrunk", [])
    return {"exported": r.returncode == 0 and out.is_file(), "mp4": str(out), "aspect": tl.get("aspect", aspect), "timeline": str(tl_path),
            "durationSec": tl.get("durationSec"), "lessonSec": tl.get("lessonSec"), "endCreditsSec": tl.get("endCreditsSec"),
            "scenes": tl.get("scenes", []), "voices": voices, "frames": frames,
            "credits": tl.get("credits", {}).get("lines", []), "problems": problems,
            # beside the MP4: Japanese, Japanese with readings (kana in SRT, <ruby> in VTT), Vietnamese
            "subtitles": tl.get("subtitles", []),
            # captions set smaller to fit their box (the smallest first): readable down to ×0.7 on a phone
            **({"captions_shrunk": shrunk[:8]} if shrunk else {}),
            **({"description": str(desc), "description_text": desc.read_text(encoding="utf-8")} if desc.is_file() else {}),
            **({"log": tail} if r.returncode else {})}


# An MP4 takes minutes (every frame is rendered on the virtual clock) and an MCP client gives a tool call about a
# minute: the export runs as a job of this server, and lesson_export_mp4 / lesson_export_status each wait for it at most
# `wait_sec` before they answer with where it is. Each job is also a file, exporter/out/jobs/<job>.json (its state,
# then its result), so a new server session — the MCP client restarted it — still answers for a finished job, and
# says so plainly of one whose server stopped before it finished.
_JOBS: dict[str, dict[str, Any]] = {}
JOBS_DIR = OUT_DIR / "jobs"
JOB_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,120}")
# export_video.mjs prints "PROGRESS <frames done>/<total or ?>" as it renders (a parallel render knows its total)
PROGRESS = re.compile(r"^PROGRESS (\d+)/(\d+|\?)\s*$")
MP4_WORKERS = os.environ.get("JP_STUDIO_MP4_WORKERS", "auto")  # export_video.mjs --workers: parts rendered at once
_JOBS_LOCK = threading.Lock()
MAX_WAIT_SEC = 50
_PREVIEWS: dict[str, dict[str, Any]] = {}  # lesson_preview's jobs (pictures: seconds, but a cold browser took 66 s)
_PREVIEW_IDS = itertools.count(1)


def _job_progress(log: Path) -> tuple[str, dict[str, Any] | None]:
    """the log's last words on the render ("…s rendered", "N frames in K part(s)") and its last PROGRESS line as
    {frames, total} (total None while a one-page render does not know where the lesson ends)"""
    try:
        lines = [ln for ln in log.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
    except OSError:
        return "", None
    counted = None
    for ln in reversed(lines):
        m = PROGRESS.match(ln.strip())
        if m:
            counted = {"frames": int(m.group(1)), "total": None if m.group(2) == "?" else int(m.group(2))}
            break
    said = [ln.strip() for ln in lines if not PROGRESS.match(ln.strip())]
    text = next((ln for ln in reversed(said) if "rendered" in ln or "Rendering" in ln or "part(s)" in ln), said[-1] if said else "")
    return text, counted


def _job_view(job: dict[str, Any]) -> dict:
    view: dict[str, Any] = {"job": job["id"], "lesson": job["lesson"], "elapsed_sec": round(time.monotonic() - job["t0"], 1)}
    if job.get("error"):
        return {**view, "done": True, "exported": False, "error": job["error"]}
    if job.get("result") is not None:
        return {**view, "done": True, **job["result"]}
    progress, counted = _job_progress(Path(job["log"]))
    return {**view, "done": False, "running": True, "mp4": job["out"], "progress": progress,
            **({"frames_done": counted["frames"], "frames_total": counted["total"]} if counted else {}),
            "next": f"lesson_export_status(job=\"{job['id']}\") waits for it again (up to wait_sec each call)"}


def _save_job(job: dict[str, Any]) -> None:
    """exporter/out/jobs/<job>.json: what a later server needs to answer for the job"""
    from safe_write import atomic_write_text

    state = "failed" if job.get("error") else "done" if job.get("result") is not None else "running"
    record = {"id": job["id"], "lesson": job["lesson"], "out": job["out"], "log": job["log"], "pid": os.getpid(),
              "started": job["started"], "state": state, "result": job.get("result"), "error": job.get("error")}
    try:
        JOBS_DIR.mkdir(parents=True, exist_ok=True)
        atomic_write_text(JOBS_DIR / f"{job['id']}.json", json.dumps(record, ensure_ascii=False, indent=1) + "\n")
    except OSError:
        pass  # the job still runs and answers in this server; only a later one would not find it


def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _job_on_disk(job_id: str = "", lesson_id: str = "") -> dict | None:
    """a job of an earlier server (exporter/out/jobs/): its result, or what became of it"""
    if job_id:
        if not JOB_ID.fullmatch(job_id):
            return None
        files = [JOBS_DIR / f"{job_id}.json"]
    else:
        files = sorted(JOBS_DIR.glob("*.json"), key=lambda f: f.stat().st_mtime, reverse=True) if JOBS_DIR.is_dir() else []
    for f in files:
        try:
            rec = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if lesson_id and rec.get("lesson") != lesson_id:
            continue
        view = {"job": rec["id"], "lesson": rec["lesson"], "from_disk": str(f),
                "elapsed_sec": round(time.time() - float(rec.get("started") or time.time()), 1)}
        if rec.get("state") == "done" and rec.get("result") is not None:
            return {**view, "done": True, **rec["result"]}
        if rec.get("state") == "failed":
            return {**view, "done": True, "exported": False, "error": rec.get("error")}
        if rec.get("pid") and rec["pid"] != os.getpid() and _pid_alive(int(rec["pid"])):
            progress, counted = _job_progress(Path(rec["log"]))
            return {**view, "done": False, "running": True, "mp4": rec["out"], "progress": progress,
                    **({"frames_done": counted["frames"], "frames_total": counted["total"]} if counted else {}),
                    "note": f"another server process (pid {rec['pid']}) is making it: ask again later"}
        return {**view, "done": True, "exported": False,
                "error": "the server that ran this job stopped before it finished (the MCP client restarted it?): "
                         "lesson_export_mp4 again"}
    return None


def _wait(job: dict[str, Any], wait_sec: float) -> dict:
    job["thread"].join(max(0.0, min(float(wait_sec), MAX_WAIT_SEC)))
    return _job_view(job)


def start_export(lesson_id: str, zip_bytes: bytes, out: Path, fps: int = 30, width: int = 0, voice_only: bool = False,
                 max_sec: int = 600, aspect: str = "16:10") -> tuple[dict[str, Any], bool]:
    """an MP4 of a lesson package as a job of this server (the MCP tool, the Studio's 🎬 button): (job, already) —
    `already`: that file was being made by a job that is still running, which is the one returned"""
    _aspect_args(aspect, width)  # a wrong aspect is refused now, not minutes later in the job
    out.parent.mkdir(parents=True, exist_ok=True)
    with _JOBS_LOCK:
        busy = next((j for j in _JOBS.values() if j["out"] == str(out) and j["thread"].is_alive()), None)
        if busy is not None:
            return busy, True
        job_id = f"{lesson_id}-{int(time.time())}-{len(_JOBS) + 1}"
        job: dict[str, Any] = {"id": job_id, "lesson": lesson_id, "out": str(out), "t0": time.monotonic(), "started": time.time(),
                               "log": str(out) + ".log", "result": None, "error": None}

        def run(job=job) -> None:
            try:
                job["result"] = _export_mp4_run(lesson_id, zip_bytes, out, fps, width, voice_only, max_sec, Path(job["log"]),
                                                aspect=aspect)
            except Exception as exc:  # noqa: BLE001 — the job answers with it instead of a lost traceback
                job["error"] = str(exc)[-2000:]
            finally:
                _save_job(job)

        job["thread"] = threading.Thread(target=run, name=f"mp4-{job_id}", daemon=True)
        _JOBS[job_id] = job
        _save_job(job)
        job["thread"].start()
    return job, False


def export_job(job_id: str) -> dict[str, Any] | None:
    with _JOBS_LOCK:
        return _JOBS.get(job_id)


def export_job_view(job_id: str, wait_sec: float = 0) -> dict:
    """where an MP4 job is (the Studio asks every few seconds): {running, progress} or its result"""
    job = export_job(job_id)
    if job is None:
        old = _job_on_disk(job_id)
        if old is not None:
            return old
        raise LessonToolError(f"no MP4 job '{job_id}' in this server")
    return _wait(job, wait_sec)


def lesson_export_mp4(lesson_id: str, out_path: str = "", fps: int = 30, width: int = 0, force: bool = False,
                      voice_only: bool = False, max_sec: int = 600, wait_sec: float = 40, aspect: str = "16:10") -> dict:
    portrait = "9:16" in _aspect_args(aspect, width)  # a wrong aspect is refused now, not minutes later in the job
    res = _package_bytes(lesson_id, force)
    if not res.get("packaged"):
        return {"exported": False, "issues": res["issues"], "error": "content_validator has issues (lesson_voice makes missing voices) — or force=True"}
    # named like the Studio's 🎬 (studio_server.py): a 9:16 or voice-only copy never overwrites the 16:10 one
    name = f"{lesson_id}{'-9x16' if portrait else ''}{'-voice' if voice_only else ''}.mp4"
    out = Path(out_path).expanduser().resolve() if out_path else OUT_DIR / name
    job, already = start_export(lesson_id, res["zip"], out, fps, width, voice_only, max_sec, aspect)
    if already:
        return {**_wait(job, wait_sec), "note": f"{out.name} is being made already: this is that job"}
    return _wait(job, wait_sec)


def lesson_export_status(job: str = "", lesson_id: str = "", wait_sec: float = 40) -> dict:
    """the MP4 job `job` (or the latest of `lesson_id`): waits up to wait_sec, then its result or where it is"""
    with _JOBS_LOCK:
        found = _JOBS.get(job) if job else None
        if found is None and lesson_id:
            mine = [j for j in _JOBS.values() if j["lesson"] == lesson_id]
            found = max(mine, key=lambda j: j["t0"]) if mine else None
    if found is None:
        old = _job_on_disk(job, "" if job else lesson_id)
        if old is not None:
            return old
        known = ", ".join(_JOBS) or "none"
        raise LessonToolError(f"no MP4 job '{job or lesson_id}' in this server or {_shown(JOBS_DIR)} (jobs here: {known}) — "
                              "lesson_export_mp4 starts one")
    return _wait(found, wait_sec)


# ------------------------------------------------------------------ character cards
def character_export_card(key: str, out_dir: str = "", request: str = "") -> dict:
    out = Path(out_dir).expanduser().resolve() if out_dir else OUT_DIR / "cards"
    args = ["export", key, "--out", str(out)] + (["--request", request] if request else [])
    code, res, log = _run_node_multiline(LABS / "character_card.mjs", args, timeout=120)
    if code or "error" in res:
        raise LessonToolError(res.get("error") or log)
    return {**res, "next": "edit <key>.character.json (or hand <key>.prompt.md + <key>.sheet.png to another AI), then character_import_card"}


def character_import_card(card_path: str, as_key: str = "", write: bool = True, force: bool = False) -> dict:
    card = Path(card_path).expanduser().resolve()
    args = ["import" if write else "check", str(card)] + (["--as", as_key] if as_key else []) + (["--force"] if force and write else [])
    if not write:
        args += ["--sheet", str(card.with_suffix("").with_suffix("")) + ".check.png"]
    code, res, log = _run_node_multiline(LABS / "character_card.mjs", args, timeout=120)
    if not res:
        raise LessonToolError(log)
    if res.get("written") and res.get("key"):
        res["lessons"] = [u for u in studio().find_usages(res["key"], stories_dir=stories_dir(), guest=True)]
    return res
