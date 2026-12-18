#!/usr/bin/env python3
"""Local server for the Mascot Studio (studio.html).

    python3 studio_server.py            # http://127.0.0.1:8765/studio.html
    python3 studio_server.py --port 9000

Serves this folder and adds three endpoints, all bound to 127.0.0.1:
  PUT  /api/save/<motions.json | characters.json | scenes.json>   write the studio's data (its shape checked first)
  POST /api/export   {"name", "files": {"spritesheet.png": dataURL, "meta.json": obj, "preview.gif": dataURL}}
                     -> export/<name>/ (sprite sheet + meta.json in the main engine's format, GIF preview)
  POST /api/ai       {"prompt", "n"} -> {"texts": [...], "model"}: Gemini writes motion / character JSON.
                     The studio builds the prompt (schema, ranges, examples) and checks the answer itself.
                     Key: GEMINI_API_KEY (or GOOGLE_API_KEY); without one the request goes out unauthenticated,
                     which works where a proxy adds the key.
  GET  /api/stories                 the cinema lessons of web/public/stories (Studio's lesson tab)
  GET  /api/story?id=<id>           {story, indent, generator, version}
  POST /api/validate  {"id", "story"}          content_validator on a scratch copy (nothing written)
  POST /api/story/new  {"story", "entry"}   a new lesson: web/public/stories/<id>/story.json + its stories/index.json
                     entry (refused when the id exists or the story's shape is broken) -> {path, version}
  POST /api/story/voice  {"id", "story", "lines": [line ids]}   VOICEVOX clips for the lines the author changed:
                     stories/<id>/audio/<line id>-<ttsHash>.<mp3|wav> -> {voiced: {line id: {audioUrl, durationSec,
                     ttsHash, mouth, ttsFor (a line with a ttsText: the words the clip was made for)}}, errors}; a line
                     whose ttsText is still the reading of other words (ttsFor) is an error, never voiced. story.json
                     is not written (the Studio merges them into its edit).
  PUT  /api/story?id=<id>  {"story", "force", "baseVersion", "overwrite"}
                     validated, then written (refused while it has errors unless force). With baseVersion (the
                     `version` it was opened at) a file changed on disk since is not overwritten: 409
                     {conflict, version, story} unless overwrite. Studio clips the saved story no longer uses are
                     deleted (`pruned`).
  POST /api/story/package  {"id", "story", "force", "motions", "characters"}   a lesson package of the (unsaved)
                     draft: story.json (+ the Studio's motions / guests it plays, unsaved edits too) + every clip /
                     picture it plays + credits (mcp-server/lesson_package.py) -> application/zip, summary in the
                     X-Lesson-Package header; 422 {issues} when content_validator finds errors (unless force), 400 {error}
                     with the missing media
  POST /api/story/video  {"id", "story", "force", "motions", "characters", "aspect": "16:10" | "9:16", "voiceOnly"}
                     🎬 an MP4 of the (unsaved) draft, made from its package as a job (mcp-server/lesson_tools.py, the
                     same as the MCP tool lesson_export_mp4) -> {job, running, progress} | 422 {issues}
  GET  /api/story/video?job=<job>           where it is: {running, progress} or its result (scenes, problems,
                     description_text, …) + files {mp4, description}
  GET  /api/story/video/file?job=<job>&kind=mp4|description   the video / the text to post with it
  POST /api/story/timeline  {"id", "story", "motions", "characters"}   ⏱ when everything of the (unsaved) draft plays,
                     measured by the player on the MP4's clock from its package (lesson_tools.timeline_of_package, the
                     MCP tool lesson_timeline) as a job -> {job, running} | {done, timeline, text, problems}
  GET  /api/story/timeline?job=<job>        where it is, or its result
  POST /api/story/ops  {"story", "ops"}   lesson_cli.mjs edit on the draft (nothing written): 📚 insert_block and any
                     other op of lesson_edit -> {story, results, changes, quick, needsVoice} | 400 {error}
  POST /api/song/check    {"story", "score", "scene"}   ♪ song_check against the draft's scene (no VOICEVOX)
  POST /api/song/preview  {"story", "score", "scene"}   the song sung into a scratch clip to listen to: {url, durationSec,
                     lyrics} (exporter/out/song-preview/, nothing of the lesson changes; needs VOICEVOX)
  GET  /api/song/audio?f=<fingerprint>.mp3
  POST /api/song/sing     {"id", "story", "score", "scene", "line", "voice"}   the song sung as the clip of line `line`
                     (stories/<id>/audio/<line>-<hash>): the line's fields come back for the Studio to merge
  GET  /app/…        the built app (web/dist; cd web && npm run build) with the lessons as they are on disk now: the lesson
                     tab plays its preview here (`app` in /api/status), no `npm run dev` needed
Every request must name this machine in its Host header (reads too: DNS rebinding); a request that changes something
must also not come from a page of another site (Origin, Sec-Fetch-Site). story.json and stories/index.json are written
under a lock shared with the MCP server's process (mcp-server/safe_write.py).
Without this server the studio still runs from any static server (edit, preview, download files, copy the AI prompt).
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import io
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
SAVABLE = {"motions.json", "characters.json", "scenes.json"}
EXPORT_FILES = {"spritesheet.png", "meta.json", "aseprite.json", "preview.gif", "rig.json", "body.png", "head.png"}
MODELS = [m for m in os.environ.get("STUDIO_MODELS", "gemini-flash-latest,gemini-3.8-flash,gemini-3-flash-preview,gemini-3.5-flash,gemini-3.1-flash-lite,gemini-pro-latest").split(",") if m]
API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
# where a motion name can be used: the episode scripts here and the lessons of the web app
EPISODE_SOURCES = ("demo.js", "theater_src.js", "crafts_src.js", "hug_src.js", "tsukimi_src.js", "matane_src.js")
# the lessons (STUDIO_STORIES_DIR: another copy, e.g. the authoring E2E's scratch folder)
STORIES_DIR = Path(os.environ["STUDIO_STORIES_DIR"]).resolve() if os.environ.get("STUDIO_STORIES_DIR") else REPO_ROOT / "web" / "public" / "stories"
# the built app (cd web && npm run build): served at /app/ so the lesson tab's preview needs no second server
WEB_DIST = REPO_ROOT / "web" / "dist"

# mcp-server/safe_write.py: the cross-process lock and the atomic write the MCP server takes too. Imported by its name
# (not _load_mcp_module) so that in the MCP server's process — lesson_tools loads this file — both share one module
# and one table of held locks.
if str(REPO_ROOT / "mcp-server") not in sys.path:
    sys.path.append(str(REPO_ROOT / "mcp-server"))
import safe_write  # noqa: E402


class VoicevoxUnavailableError(RuntimeError):
    """Raised when the local VOICEVOX engine is not reachable."""


_MCP_MODULES: dict[str, object] = {}


def _load_mcp_module(name: str, fresh: bool = False):
    """An mcp-server module, loaded once. fresh=True reads it again: palettes.py takes palettes_custom.json at import,
    and the MCP tools add to that file while the Studio runs (pixellab_extract_palette save_as)."""
    if not fresh and name in _MCP_MODULES:
        return _MCP_MODULES[name]
    path = REPO_ROOT / "mcp-server" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"studio_{name}", path)
    if not spec or not spec.loader:
        raise RuntimeError(f"cannot load {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    _MCP_MODULES[name] = mod
    return mod


def load_palettes() -> dict:
    mod = _load_mcp_module("palettes", fresh=True)
    return {
        k: {"description": str(v.get("description", "")), "colors": list(v.get("colors", []))}
        for k, v in mod.PALETTES.items()
    }


def talk_styles() -> dict:
    """VOICEVOX talk styles a lesson voice can take ({id: [character, style]}, ids < 3000): the credited table
    (web/src/data/voicevox_characters.json) — a voice outside it would fail the validator's [Credit]"""
    try:
        table = json.loads((REPO_ROOT / "web/src/data/voicevox_characters.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    styles = table.get("styles") if isinstance(table, dict) else None
    return {k: v for k, v in (styles or {}).items() if str(k).isdigit() and int(k) < 3000}


def strip_ruby(text: str) -> str:
    return re.sub(r"\{([^|{}]+)\|[^|{}]+\}", r"\1", text or "").strip()


def wav_duration_and_peaks(wav_bytes: bytes, n_peaks: int = 60) -> tuple[float, list[float]]:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        rate = wf.getframerate() or 24000
        nframes = wf.getnframes()
        sampwidth = wf.getsampwidth()
        nchan = wf.getnchannels() or 1
        raw = wf.readframes(nframes)
    dur = nframes / float(rate) if rate > 0 else 0.0
    if sampwidth != 2 or nframes == 0:
        return round(dur, 3), [0.0] * n_peaks
    total_samples = len(raw) // 2
    samples = struct.unpack(f"<{total_samples}h", raw[: total_samples * 2])
    mono = samples[::nchan] if nchan > 1 else samples
    if not mono:
        return round(dur, 3), [0.0] * n_peaks
    bucket = max(1, len(mono) // n_peaks)
    rms_list: list[float] = []
    for i in range(n_peaks):
        start = min(len(mono), i * bucket)
        end = len(mono) if i == n_peaks - 1 else min(len(mono), (i + 1) * bucket)
        if end <= start:
            rms_list.append(0.0)
            continue
        acc = sum(s * s for s in mono[start:end])
        rms_list.append(math.sqrt(acc / (end - start)) / 32768.0)
    peak_max = max(rms_list) or 1.0
    peaks = [round(min(1.0, v / peak_max), 3) for v in rms_list]
    return round(dur, 3), peaks


def synthesize_voicevox(text: str, speaker_id: int = 3, speed_scale: float = 1.0) -> dict:
    plain = strip_ruby(text)
    if not plain:
        raise ValueError("empty text")
    vv_url = os.environ.get("VOICEVOX_URL", "http://127.0.0.1:50021").rstrip("/")
    q_url = f"{vv_url}/audio_query?{urllib.parse.urlencode({'text': plain, 'speaker': speaker_id})}"
    try:
        with urllib.request.urlopen(urllib.request.Request(q_url, data=b"", method="POST"), timeout=15) as r:
            query = json.load(r)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise VoicevoxUnavailableError(f"VOICEVOX không chạy tại {vv_url}: {exc}") from exc
    query["speedScale"] = float(speed_scale)
    s_url = f"{vv_url}/synthesis?{urllib.parse.urlencode({'speaker': speaker_id})}"
    try:
        req = urllib.request.Request(
            s_url,
            data=json.dumps(query).encode("utf-8"),
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=30) as r:
            wav_bytes = r.read()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise VoicevoxUnavailableError(f"VOICEVOX synthesis lỗi tại {vv_url}: {exc}") from exc
    dur, peaks = wav_duration_and_peaks(wav_bytes)
    lipsync_mod = _load_mcp_module("lipsync")
    lip = lipsync_mod.lip_timing(query, duration=dur if dur > 0 else None)
    data_url = "data:audio/wav;base64," + base64.b64encode(wav_bytes).decode("ascii")
    return {"audioDataUrl": data_url, "durationSec": dur, **lip, "peaks": peaks}


def find_usages(name: str, root: Path = HERE, stories_dir: Path = STORIES_DIR, guest: bool = False) -> list[str]:
    """Files that name this motion as a quoted string: the episode scripts and every lesson's story.json.
    With guest=True: the lessons that cast this guest character ("kind": "mascot:<name>").
    (motions.json `base` and scenes.json actors are checked by the studio itself, on the unsaved data.)"""
    if not re.fullmatch(r"[A-Za-z_][\w.]{0,63}", name or ""):
        return []
    if guest:
        pat = re.compile(r"""["']mascot:""" + re.escape(name) + r"""["']""")
    else:
        pat = re.compile(r"""["']""" + re.escape(name) + r"""(?:\.[AB])?["']""")
    hits: list[str] = []
    for fname in [] if guest else EPISODE_SOURCES:
        f = root / fname
        if f.exists() and pat.search(f.read_text(encoding="utf-8")):
            hits.append(fname)
    if stories_dir.is_dir():
        for f in sorted(stories_dir.glob("*/story.json")):
            if pat.search(f.read_text(encoding="utf-8")):
                hits.append(f"stories/{f.parent.name}")
    return hits


def has_ai_credentials() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or os.environ.get("STUDIO_AI_PROXY"))


def is_local_host(headers) -> bool:
    """the request names this machine in its Host header. Every request is checked, reads too: a page of another site
    whose name is pointed at 127.0.0.1 (DNS rebinding) sends its own name as Host, and would otherwise read the
    lessons and videos as if it were this origin."""
    host = headers.get("Host")
    if host:
        try:
            name = urllib.parse.urlsplit(f"//{host}").hostname
        except ValueError:
            return False
        if (name or "").lower() not in LOCAL_HOSTS:
            return False
    return True


def is_local_request(headers, server_port: int) -> bool:
    """a request that may change something: a local Host, and not sent by a page of another site"""
    if not is_local_host(headers):
        return False
    fetch_site = (headers.get("Sec-Fetch-Site") or "").lower()
    if fetch_site == "cross-site":
        return False
    origin = headers.get("Origin")
    if origin:
        parsed_origin = urllib.parse.urlparse(origin)
        if parsed_origin.scheme != "http" or (parsed_origin.hostname or "").lower() not in {"127.0.0.1", "localhost"}:
            return False
        if parsed_origin.port != server_port:
            return False
    return True


def write_json(path: Path, obj) -> None:
    text = leaf_compact_json(obj) if path.name == "scenes.json" else json.dumps(obj, ensure_ascii=False, indent=1)
    safe_write.atomic_write_text(path, text + "\n")


def leaf_compact_json(obj, depth: int = 0) -> str:
    """JSON at indent 1 with each object / list that holds no object or list on one line — scenes.json as it is kept:
    a scene's params and each actor one line. Written at indent 1, a scene added in the Studio rewrote the file (every
    actor over 7 lines, a 130-line diff for one new scene)."""
    leaf = lambda v: not any(isinstance(x, (dict, list)) for x in (v.values() if isinstance(v, dict) else v))  # noqa: E731
    if not isinstance(obj, (dict, list)) or not obj or leaf(obj):
        return json.dumps(obj, ensure_ascii=False, separators=(", ", ": "))
    pad, inner = " " * depth, " " * (depth + 1)
    if isinstance(obj, dict):
        body = ",\n".join(f"{inner}{json.dumps(k, ensure_ascii=False)}: {leaf_compact_json(v, depth + 1)}" for k, v in obj.items())
        return "{\n" + body + "\n" + pad + "}"
    body = ",\n".join(inner + leaf_compact_json(v, depth + 1) for v in obj)
    return "[\n" + body + "\n" + pad + "]"


def data_url_bytes(url: str) -> bytes:
    m = re.match(r"^data:[\w/+.-]+;base64,(.*)$", url, re.S)
    if not m:
        raise ValueError("expected a base64 data URL")
    return base64.b64decode(m.group(1))


def gemini(prompt: str, temperature: float) -> tuple[str, str]:
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "proxy"
    body = json.dumps({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": temperature},
    }).encode()
    last = "no model"
    for attempt in range(2):  # 503 "high demand" / 429 come and go: every model, then once more after a pause
        for model in MODELS:
            req = urllib.request.Request(API.format(model=model), data=body, method="POST",
                                         headers={"Content-Type": "application/json", "x-goog-api-key": key})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    js = json.load(r)
                parts = js["candidates"][0]["content"]["parts"]
                return "".join(p.get("text", "") for p in parts if not p.get("thought")), model
            except urllib.error.HTTPError as e:  # busy / quota / model gone: next model
                last = f"{model}: HTTP {e.code} {e.read()[:200].decode('utf-8', 'replace')}"
            except (urllib.error.URLError, KeyError, IndexError, TimeoutError) as e:
                last = f"{model}: {e}"
        if attempt == 0:
            time.sleep(4)
    raise RuntimeError(last)


# ---------------------------------------------------------------------------------- lessons (story.json)
STORY_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,79}")
_validator = None


def _load_validator() -> None:
    global _validator
    if _validator is None:
        import sys
        sys.path.insert(0, str(REPO_ROOT / "mcp-server"))  # the validator imports its sibling modules
        _validator = _load_mcp_module("content_validator")


def story_folder(story_id: str) -> Path:
    if not isinstance(story_id, str) or not STORY_ID.fullmatch(story_id):
        raise ValueError("id: a-z 0-9 _ -")
    folder = STORIES_DIR / story_id
    if not (folder / "story.json").is_file():
        raise FileNotFoundError(f"no story.json for '{story_id}'")
    return folder


def list_lessons() -> list[dict]:
    """The lessons the lesson tab can open: catalog entries whose story.json runs on the cinema engine."""
    try:
        catalog = json.loads((STORIES_DIR / "index.json").read_text(encoding="utf-8")).get("stories", [])
    except (OSError, ValueError):
        catalog = []
    out = []
    for entry in catalog:
        sid = entry.get("id", "")
        path = STORIES_DIR / sid / "story.json"
        if not STORY_ID.fullmatch(sid or "") or not path.is_file():
            continue
        try:
            story = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            story = {}
        if story.get("engine") != "cinema":
            continue
        out.append({"id": sid, "titleJa": entry.get("titleJa", ""), "titleVi": entry.get("titleVi", ""),
                    "scenes": len(story.get("scenes") or []), "generator": story_generator(sid)})
    return out


def story_generator(story_id: str) -> str | None:
    """A script that writes this story.json (edits there survive; edits to the JSON are overwritten by its next run)."""
    gen = REPO_ROOT / "art-src" / story_id / "build_story.py"
    return str(gen.relative_to(REPO_ROOT)) if gen.is_file() else None


def json_indent(text: str) -> int:
    lines = text.split("\n", 2)
    if len(lines) > 1:
        n = len(lines[1]) - len(lines[1].lstrip(" "))
        if n:
            return n
    return 2


def validate_lesson(story_id: str, story: dict) -> dict:
    """content_validator.validate_story_folder on a scratch copy: story.json is the edited one, every other entry of
    the lesson folder (audio, assets, …) a symlink to the real one. Paths in the messages point at the real folder."""
    global _validator
    if not isinstance(story, dict) or not isinstance(story.get("scenes"), list):
        raise ValueError("story: expected an object with a `scenes` list")
    folder = story_folder(story_id)
    _load_validator()
    with tempfile.TemporaryDirectory(prefix="studio-lesson-") as td:
        mirror = Path(td) / "stories" / story_id
        mirror.mkdir(parents=True)
        for child in folder.iterdir():
            if child.name != "story.json":
                os.symlink(child, mirror / child.name)
        (mirror / "story.json").write_text(json.dumps(story, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        res = _validator.validate_story_folder(mirror, web_public_dir=STORIES_DIR.parent)
        fix = lambda m: str(m).replace(str(mirror.resolve()), str(folder)).replace(str(mirror), str(folder))
    issues = [fix(m) for m in res.get("issues", [])]
    warnings = [fix(m) for m in res.get("warnings", [])]
    # each with its code, path and fix (mcp-server/diagnostics.py): what a program reads instead of the message
    diagnostics = [{**d, "message": fix(d.get("message", ""))} for d in res.get("diagnostics", [])]
    return {"ok": not issues, "issues": issues, "warnings": warnings, "diagnostics": diagnostics, "stats": res.get("stats", {})}


LESSON_ID = re.compile(r"[a-z0-9][a-z0-9-]{1,40}")
CATALOG_FIELDS = ("id", "category", "kind", "artBadge", "titleJa", "titleVi", "level", "description", "sceneCount", "vocabCount")


def create_lesson(story: dict, entry: dict | None = None) -> dict:
    """A lesson made in the Studio's lesson tab ("+ Bài mới"): its folder, story.json and catalog entry. Never
    overwrites: an id that exists (folder or catalog) is refused."""
    if not isinstance(story, dict):
        raise ValueError("story: expected an object")
    sid = story.get("id")
    if not isinstance(sid, str) or not LESSON_ID.fullmatch(sid):
        raise ValueError("id: 2-41 characters a-z 0-9 -")
    _load_validator()
    problems = _validator.story_structure_issues(story)
    if problems:
        raise ValueError("; ".join(problems[:5]))
    if story.get("engine") != "cinema":
        raise ValueError("engine: a Studio lesson runs on the cinema engine")
    index_path = STORIES_DIR / "index.json"
    with safe_write.locked(index_path):  # the catalog, across processes (the MCP server's lesson_create too)
        index_text = index_path.read_text(encoding="utf-8") if index_path.exists() else '{\n  "stories": []\n}\n'
        catalog = json.loads(index_text)
        folder = STORIES_DIR / sid
        if folder.exists() or any(e.get("id") == sid for e in catalog.get("stories", [])):
            raise FileExistsError(f"a lesson '{sid}' already exists")
        fields = {k: v for k, v in (entry or {}).items() if k in CATALOG_FIELDS}
        fields.update({"id": sid, "kind": "engine", "sceneCount": len(story.get("scenes") or [])})
        fields.setdefault("category", "story")
        fields.setdefault("titleJa", story.get("titleJa", sid))
        fields.setdefault("titleVi", story.get("titleVi", ""))
        fields.setdefault("level", story.get("level", ""))
        folder.mkdir(parents=True)
        out = json.dumps(story, ensure_ascii=False, indent=1) + "\n"
        safe_write.atomic_write_text(folder / "story.json", out)
        catalog.setdefault("stories", []).append(fields)
        safe_write.atomic_write_text(index_path, json.dumps(catalog, ensure_ascii=False, indent=json_indent(index_text)) + "\n")
    path = folder / "story.json"
    shown = path.relative_to(REPO_ROOT) if path.is_relative_to(REPO_ROOT) else path
    return {"created": True, "path": str(shown), "version": file_version(out), "entry": fields}


# ---- voices for edited lines (the lesson tab's 🔊): one clip per wording, named by its ttsHash, so a clip the saved
# story.json still plays is never overwritten by an unsaved edit, and the batch tool (voicevox_generate_story_audio)
# keeps them (same fingerprint)
STUDIO_CLIP = re.compile(r"([\w-]{1,60})-([0-9a-f]{12})\.(mp3|wav)")
LINE_ID = re.compile(r"[\w-]{1,60}")
_tts = None
_lipsync = None


def _reading_check():
    _speech_modules()  # mcp-server on sys.path
    return importlib.import_module("reading_check")


def _speech_modules():
    global _tts, _lipsync
    if _tts is None:
        import sys
        mcp = str(REPO_ROOT / "mcp-server")
        if mcp not in sys.path:
            sys.path.insert(0, mcp)  # tts_spec's dataclass needs a real module (sys.modules), so a plain import
        _tts = importlib.import_module("tts_spec")
        _lipsync = importlib.import_module("lipsync")
    return _tts, _lipsync


# what VOICEVOX said in the clip last rendered to a path (audio_query moras): voice_lines checks it against the furigana
_HEARD: dict[str, str] = {}


def render_line_clip(spec, out_path: Path) -> tuple[float, dict]:
    """The same synthesis as voicevox_client.synthesize_line (the spec's prosody, 0.1 s / 0.18 s padding), WAV or
    MP3 (ffmpeg) by the file's suffix. Returns (duration s, {"mouth", "moras"}: lip sync and mora onsets); what it
    says goes to _HEARD[out_path]."""
    _, lipsync = _speech_modules()
    kw = spec.synth_kwargs()
    vv_url = os.environ.get("VOICEVOX_URL", "http://127.0.0.1:50021").rstrip("/")
    q_url = f"{vv_url}/audio_query?{urllib.parse.urlencode({'text': kw['text'], 'speaker': kw['speaker_id']})}"
    try:
        with urllib.request.urlopen(urllib.request.Request(q_url, data=b"", method="POST"), timeout=15) as r:
            query = json.load(r)
        query.update(speedScale=kw["speed_scale"], pitchScale=kw["pitch_scale"], intonationScale=kw["intonation_scale"],
                     pauseLengthScale=kw["pause_length_scale"], volumeScale=1.0, prePhonemeLength=0.1, postPhonemeLength=0.18)
        req = urllib.request.Request(f"{vv_url}/synthesis?{urllib.parse.urlencode({'speaker': kw['speaker_id']})}",
                                     data=json.dumps(query).encode("utf-8"), method="POST",
                                     headers={"Content-Type": "application/json", "Accept": "audio/wav"})
        with urllib.request.urlopen(req, timeout=60) as r:
            wav_bytes = r.read()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise VoicevoxUnavailableError(f"VOICEVOX không chạy tại {vv_url}: {exc}") from exc
    dur, _ = wav_duration_and_peaks(wav_bytes)
    _HEARD[str(out_path)] = _reading_check().heard_kana(query)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if out_path.suffix == ".mp3":
        with tempfile.TemporaryDirectory() as td:
            wav = Path(td) / "clip.wav"
            wav.write_bytes(wav_bytes)
            subprocess.run([shutil.which("ffmpeg") or "ffmpeg", "-v", "error", "-y", "-i", str(wav), "-ac", "1",
                            "-codec:a", "libmp3lame", "-b:a", os.environ.get("VOICEVOX_MP3_BITRATE", "48k"), str(out_path)], check=True)
    else:
        out_path.write_bytes(wav_bytes)
    return dur, lipsync.lip_timing(query, dur)


def _story_lines(story: dict):
    tts, _ = _speech_modules()
    for line, default_id in tts.iter_story_lines(story):
        if isinstance(line, dict):
            yield line, line.get("id") or default_id


def voice_lines(story_id: str, story: dict, line_ids: list) -> dict:
    """VOICEVOX clips for the given lines of the (unsaved) story: written next to the lesson's other audio, returned
    for the Studio to merge into its edit. A line that already has the clip of its words is returned as it is."""
    folder = story_folder(story_id)
    if not isinstance(story, dict) or not isinstance(story.get("scenes"), list):
        raise ValueError("story: expected an object with a `scenes` list")
    if not isinstance(line_ids, list) or not line_ids or not all(isinstance(x, str) and LINE_ID.fullmatch(x) for x in line_ids):
        raise ValueError("lines: a list of line ids (a-z 0-9 _ -)")
    tts, _ = _speech_modules()
    voices = story.get("voices") if isinstance(story.get("voices"), dict) else {}
    ext = "mp3" if shutil.which("ffmpeg") else "wav"
    by_id = {lid: line for line, lid in _story_lines(story)}
    voiced, errors, readings = {}, {}, {}
    for lid in dict.fromkeys(line_ids):
        line = by_id.get(lid)
        if line is None:
            errors[lid] = "không có câu này trong bài"
            continue
        if line.get("lyrics"):
            # a song is its own clip (♪ Bài hát sings it again): a spoken clip would replace the singing
            errors[lid] = "câu hát: sửa và hát lại bằng ♪ Bài hát, không đọc bằng giọng nói"
            continue
        spec = tts.story_line_spec(line, voices)
        if spec is None:
            errors[lid] = "câu chưa có chữ tiếng Nhật"
            continue
        if tts.old_reading(line):
            # ttsText is the reading of the words in ttsFor: a clip of it would say the old sentence
            errors[lid] = f"cách đọc (ttsText) là của câu cũ 「{line.get('ttsFor')}」 — sửa cách đọc hoặc bỏ trống trước"
            continue
        # a reading's clip records the words it was made for (ttsFor): a later edit of the words shows as an old clip
        made_for = {"ttsFor": tts.shown_words(line)} if line.get("ttsText") else {}
        tts_hash = spec.fingerprint()
        name = f"{lid}-{tts_hash}.{ext}"
        url = f"/stories/{story_id}/audio/{name}"
        path = folder / "audio" / name
        if line.get("audioUrl") == url and line.get("ttsHash") == tts_hash and line.get("durationSec") and path.is_file():
            voiced[lid] = {**{k: line[k] for k in ("audioUrl", "durationSec", "ttsHash", "mouth", "moras") if line.get(k) is not None}, **made_for}
            continue
        try:
            dur, lip = render_line_clip(spec, path)
        except VoicevoxUnavailableError:
            raise
        except (OSError, subprocess.CalledProcessError, ValueError) as exc:
            errors[lid] = str(exc)
            continue
        # the clip's lip sync and mora onsets (karaoke); none from a clip that has no query behind it
        lip = {k: v for k, v in (lip or {}).items() if k in ("mouth", "moras") and v}
        voiced[lid] = {"audioUrl": url, "durationSec": round(float(dur), 3), "ttsHash": tts_hash, **lip, **made_for}
        heard = _HEARD.pop(str(path), None)
        shown = line.get("jaRuby") if isinstance(line.get("jaRuby"), str) else line.get("ja")
        if heard and isinstance(shown, str):
            rc = _reading_check()
            misses = rc.reading_mismatches(shown, heard)
            if misses:  # furigana the clip does not say: {日本|にほん} heard ニッポン
                readings[lid] = rc.mismatch_note(misses, heard)
    return {"voiced": voiced, "errors": errors, "format": ext, "readings": readings}


def prune_studio_clips(story_id: str, story: dict, previous: dict | None = None) -> list[str]:
    """after a save: delete the Studio's clips (<line id>-<ttsHash>.<ext>) that the story saved BEFORE played and the
    one saved now no longer does. A clip no saved story ever played is left alone: it may be another tab's (or
    window's) fresh voice for a draft not saved yet — deleting it broke that draft (Missing/Empty Audio)."""
    audio = STORIES_DIR / story_id / "audio"
    if not audio.is_dir() or not isinstance(previous, dict):
        return []
    clip_names = lambda st: {Path(str(line.get("audioUrl") or "")).name for line, _ in _story_lines(st)}  # noqa: E731
    used, before = clip_names(story), clip_names(previous)
    gone = []
    for name in sorted(before - used):
        f = audio / name
        if STUDIO_CLIP.fullmatch(name) and f.is_file():
            f.unlink()
            gone.append(name)
    return gone


def file_version(text: str) -> str:
    """the version of a story.json the studio opened: a save from another version is a conflict"""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def save_lesson(story_id: str, story: dict, force: bool = False, base_version: str | None = None,
                overwrite: bool = False) -> dict:
    path = story_folder(story_id) / "story.json"
    # the version check and the write are one step — across processes: the Studio's server and the MCP server's
    # lesson_edit / lesson_voice save the same file (safe_write.locked, not a lock of this process only)
    with safe_write.locked(path):
        text = path.read_text(encoding="utf-8")
        current = file_version(text)
        if base_version and base_version != current and not overwrite:
            return {"conflict": True, "saved": False, "version": current, "story": json.loads(text),
                    "error": f"stories/{story_id}/story.json changed on disk since the studio opened it"}
        res = validate_lesson(story_id, story)
        if res["issues"] and not force:
            return {**res, "saved": False, "version": current}
        out = json.dumps(story, ensure_ascii=False, indent=json_indent(text)) + "\n"
        safe_write.atomic_write_text(path, out)
        try:
            previous = json.loads(text)
        except ValueError:
            previous = None
        pruned = prune_studio_clips(story_id, story, previous)
        catalog = sync_catalog_entry(story_id, story, previous)
    shown = path.relative_to(REPO_ROOT) if path.is_relative_to(REPO_ROOT) else path
    return {**res, "saved": True, "path": str(shown), "generator": story_generator(story_id), "version": file_version(out), "pruned": pruned,
            **({"catalog": catalog} if catalog else {})}


STUDIO_BADGE = "🐾 TẠO TRONG STUDIO"


def sync_catalog_entry(story_id: str, story: dict, previous: dict | None = None) -> dict:
    """the lesson's stories/index.json entry after a save: its scene count always (a Studio lesson made from the 2-scene
    template kept "2 cảnh" for good); a lesson made in the Studio (its badge) also its titles, level, word count and the
    description the Studio wrote. A hand-written entry's own words (a longer titleVi, a description) stay. What changed
    ({field: [before, after]}), nothing written when nothing did."""
    index_path = STORIES_DIR / "index.json"
    with safe_write.locked(index_path):  # read, change, write the catalog as one step (another process saves too)
        return _sync_catalog_entry(index_path, story_id, story, previous)


def _sync_catalog_entry(index_path: Path, story_id: str, story: dict, previous: dict | None) -> dict:
    try:
        index_text = index_path.read_text(encoding="utf-8")
        catalog = json.loads(index_text)
    except (OSError, ValueError):
        return {}
    entry = next((e for e in catalog.get("stories", []) if isinstance(e, dict) and e.get("id") == story_id), None)
    if entry is None or not isinstance(story, dict):
        return {}
    want: dict = {"sceneCount": len(story.get("scenes") or [])}
    if entry.get("artBadge") == STUDIO_BADGE:
        old_vi = (previous or {}).get("titleVi") if isinstance(previous, dict) else None
        for k in ("titleJa", "titleVi", "level"):
            if isinstance(story.get(k), str) and story[k]:
                want[k] = story[k]
        reading = story.get("reading") if isinstance(story.get("reading"), dict) else {}
        # the reader's counts the library card shows (a Studio entry had only vocabCount: grammar / quiz read 0)
        for k, part in (("vocabCount", "vocab"), ("grammarCount", "grammar"), ("quizCount", "quiz")):
            want[k] = len(reading.get(part) or [])
        if old_vi is not None and entry.get("description") == f"Bài soạn trong タヌ Studio: {old_vi}." and story.get("titleVi"):
            want["description"] = f"Bài soạn trong タヌ Studio: {story['titleVi']}."
    changed = {k: [entry.get(k), v] for k, v in want.items()
               if entry.get(k) != v and (k in entry or k == "sceneCount" or (k in ("grammarCount", "quizCount") and v))}
    if not changed:
        return {}
    for k, (_, v) in changed.items():
        entry[k] = v
    safe_write.atomic_write_text(index_path, json.dumps(catalog, ensure_ascii=False, indent=json_indent(index_text)) + "\n")
    return changed


_tools = None


def _lesson_tools():
    """mcp-server/lesson_tools.py, working on THIS server's lessons (its `studio()` is this module, not a second copy)"""
    global _tools
    if _tools is None:
        import sys
        mcp = str(REPO_ROOT / "mcp-server")
        if mcp not in sys.path:
            sys.path.insert(0, mcp)
        _tools = importlib.import_module("lesson_tools")
        this = sys.modules[__name__]
        _tools.studio = lambda: this
    return _tools


SONG_AUDIO = re.compile(r"[0-9a-f]{6,64}\.(mp3|wav)")


def _jsonable(obj):
    """a tool's answer as JSON (paths as text)"""
    if isinstance(obj, dict):
        return {k: _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonable(v) for v in obj]
    return str(obj) if isinstance(obj, Path) else obj


def video_view(job_id: str) -> dict:
    """an MP4 job as the Studio shows it: where it is, then its result and the links to its files"""
    lt = _lesson_tools()
    view = _jsonable(lt.export_job_view(job_id, 0))
    if view.get("done") and view.get("exported"):
        q = urllib.parse.quote(job_id)
        view["files"] = {"mp4": f"api/story/video/file?job={q}&kind=mp4",
                         **({"description": f"api/story/video/file?job={q}&kind=description"} if view.get("description") else {})}
    return view


_packager = None


def _lesson_package():
    global _packager
    if _packager is None:
        import sys
        mcp = str(REPO_ROOT / "mcp-server")
        if mcp not in sys.path:
            sys.path.insert(0, mcp)
        _packager = importlib.import_module("lesson_package")
    return _packager


def package_lesson(story_id: str, story: dict, force: bool = False, motions: dict | None = None,
                   characters: dict | None = None) -> dict:
    """the draft as a lesson package (zip bytes + manifest), checked by content_validator first. `motions` /
    `characters`: the Studio's motions.json / characters.json as they are now (unsaved edits too) — the motions and
    guests the lesson plays go INTO the package (lesson_package.with_mascot_packs), checked as they will play."""
    if not isinstance(story, dict) or story.get("id") != story_id:
        raise ValueError("story.id must be the lesson's id")
    lp = _lesson_package()
    story, _ = lp.with_mascot_packs(story, motions if isinstance(motions, dict) else None,
                                    characters if isinstance(characters, dict) else None)
    res = validate_lesson(story_id, story)
    if res["issues"] and not force:
        return {**res, "packaged": False}
    entry = None
    try:
        catalog = json.loads((STORIES_DIR / "index.json").read_text(encoding="utf-8")).get("stories", [])
        entry = next((e for e in catalog if e.get("id") == story_id), None)
    except (OSError, ValueError):
        pass
    try:
        data, manifest = lp.build_package(story, STORIES_DIR.parent, entry)
    except lp.PackageError as exc:
        raise ValueError(str(exc)) from exc
    return {**res, "packaged": True, "zip": data, "manifest": manifest}


def app_url() -> str | None:
    """where this server serves the app (relative to the Studio), or None without a build (web/dist/index.html)"""
    return "app/" if (WEB_DIST / "index.html").is_file() else None


def app_file(rel: str) -> Path | None:
    """the file of /app/<rel>: stories/ and shared/ from the lessons folder first (STORIES_DIR and the folder it is
    in: what the Studio and the MCP tools write), labs/mascot-motion/ from this folder, the rest from web/dist"""
    rel = rel.split("#")[0]
    if not rel or rel.endswith("/"):
        rel += "index.html"
    if not (WEB_DIST / "index.html").is_file():
        return None
    roots: list[tuple[Path, str]] = []
    if rel.startswith(("stories/", "shared/")):
        roots.append((STORIES_DIR.parent, rel))
    if rel.startswith("labs/mascot-motion/"):
        roots.append((HERE, rel[len("labs/mascot-motion/"):]))
    roots.append((WEB_DIST, rel))
    for root, sub in roots:
        base = root.resolve()
        path = (base / sub).resolve()
        if path != base and not path.is_relative_to(base):  # ../ out of the folder
            return None
        if path.is_file():
            return path
    return None


class Handler(SimpleHTTPRequestHandler):
    root: Path = HERE

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(self.root), **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):  # quieter: API calls and errors only
        # log_request passes the request line (a str); log_error passes ("code %d, message %s", HTTPStatus, msg),
        # so args[0] is not always a string: a 404 used to raise here and the browser got an empty response
        first = args[0] if args else ""
        if not isinstance(first, str) or "/api/" in first:
            super().log_message(fmt, *args)

    def reply(self, code: int, obj) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def send_file(self, path: Path, ctype: str, attachment: str | None = None) -> None:
        if not path.is_file():
            return self.reply(404, {"error": f"{path.name}: not made (yet)"})
        size = path.stat().st_size
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        if attachment:
            self.send_header("Content-Disposition", f'inline; filename="{attachment}"')
        self.end_headers()
        with path.open("rb") as f:
            shutil.copyfileobj(f, self.wfile)
        return None

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 64 * 1024 * 1024:
            raise ValueError("body too large")
        return json.loads(self.rfile.read(n) or b"null")

    def do_HEAD(self):
        if not is_local_host(self.headers):
            return self.reply(403, {"error": "forbidden host"})
        route = self.path.split("?")[0]
        if route == "/app" or route.startswith("/app/"):
            return self.send_app(route, head=True)
        return super().do_HEAD()

    def send_app(self, route: str, head: bool = False):
        """/app/…: the built app (web/dist) with the lessons as they are now (web/public/stories and shared, so a voice
        made a minute ago plays without a rebuild): the lesson tab's preview on this server, no `npm run dev` needed"""
        if route == "/app":
            self.send_response(301)
            self.send_header("Location", "/app/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        path = app_file(urllib.parse.unquote(route[len("/app/"):]))
        if path is None:
            return self.reply(404, {"error": f"{route}: not in the app (web/dist: cd web && npm run build)"})
        ctype = self.guess_type(str(path))
        if head:
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(path.stat().st_size))
            self.end_headers()
            return None
        return self.send_file(path, ctype)

    def do_GET(self):
        if not is_local_host(self.headers):
            return self.reply(403, {"error": "forbidden host"})
        route = self.path.split("?")[0]
        if route == "/app" or route.startswith("/app/"):
            return self.send_app(route)
        if route == "/api/status":
            return self.reply(200, {"ok": True, "ai": has_ai_credentials(), "models": MODELS, "app": app_url()})
        if route == "/api/palettes":
            return self.reply(200, {"palettes": load_palettes()})
        if route == "/api/voices":
            return self.reply(200, {"styles": talk_styles()})
        if route == "/api/stories":
            return self.reply(200, {"stories": list_lessons()})
        if route == "/api/story":
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                path = story_folder((q.get("id") or [""])[0]) / "story.json"
                text = path.read_text(encoding="utf-8")
                return self.reply(200, {"story": json.loads(text), "indent": json_indent(text),
                                        "generator": story_generator(path.parent.name), "version": file_version(text)})
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
        if route in ("/api/story/video", "/api/story/video/file", "/api/song/audio", "/api/story/timeline"):
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                if route == "/api/story/video":
                    return self.reply(200, video_view((q.get("job") or [""])[0]))
                if route == "/api/story/timeline":
                    return self.reply(200, _jsonable(_lesson_tools().page_job_view((q.get("job") or [""])[0])))
                if route == "/api/song/audio":
                    name = (q.get("f") or [""])[0]
                    if not SONG_AUDIO.fullmatch(name):
                        return self.reply(400, {"error": "f: <fingerprint>.mp3"})
                    path = _lesson_tools().OUT_DIR / "song-preview" / name
                    ctype = "audio/mpeg" if name.endswith(".mp3") else "audio/wav"
                    return self.send_file(path, ctype)
                job = _lesson_tools().export_job((q.get("job") or [""])[0])
                if job is None or not (job.get("result") or {}).get("exported"):
                    return self.reply(404, {"error": "no finished video of that job"})
                kind = (q.get("kind") or ["mp4"])[0]
                if kind == "description":
                    return self.send_file(Path(f"{job['out']}.description.txt"), "text/plain; charset=utf-8")
                return self.send_file(Path(job["out"]), "video/mp4", attachment=Path(job["out"]).name)
            except _lesson_tools().LessonToolError as e:
                return self.reply(404, {"error": str(e)})
        if route == "/api/usage":
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            guest = (q.get("kind") or [""])[0] == "guest"
            return self.reply(200, {"usedBy": find_usages((q.get("name") or [""])[0], self.root, guest=guest)})
        return super().do_GET()

    def do_PUT(self):
        if not is_local_request(self.headers, self.server.server_port):
            return self.reply(403, {"error": "forbidden origin"})
        if self.path.split("?")[0] == "/api/story":
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                req = self.body() or {}
                if not isinstance(req, dict):
                    raise ValueError("expected a JSON object")
                base = req.get("baseVersion")
                res = save_lesson((q.get("id") or [""])[0], req.get("story"), force=bool(req.get("force")),
                                  base_version=base if isinstance(base, str) else None, overwrite=bool(req.get("overwrite")))
                return self.reply(409 if res.get("conflict") else 200, res)
            except (ValueError, json.JSONDecodeError) as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
        m = re.fullmatch(r"/api/save/([\w.]+)", self.path)
        if not m or m.group(1) not in SAVABLE:
            return self.reply(404, {"error": "unknown file"})
        try:
            obj = self.body()
            if not isinstance(obj, dict):
                raise ValueError("expected a JSON object")
            # a file every reader would choke on is refused; errors inside a motion are the Studio's to list
            shape = _load_mcp_module("mascot_schema").studio_file_issues(m.group(1), obj)
            if shape:
                return self.reply(400, {"error": "; ".join(shape[:5]), "issues": shape})
            write_json(self.root / m.group(1), obj)
        except (ValueError, json.JSONDecodeError) as e:
            return self.reply(400, {"error": str(e)})
        return self.reply(200, {"saved": m.group(1)})

    def do_POST(self):
        if not is_local_request(self.headers, self.server.server_port):
            return self.reply(403, {"error": "forbidden origin"})
        try:
            req = self.body() or {}
        except (ValueError, json.JSONDecodeError) as e:
            return self.reply(400, {"error": str(e)})
        if not isinstance(req, dict):
            return self.reply(400, {"error": "expected a JSON object"})
        if self.path == "/api/story/new":
            try:
                return self.reply(200, create_lesson(req.get("story"), req.get("entry")))
            except FileExistsError as e:
                return self.reply(409, {"error": str(e)})
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
        if self.path == "/api/story/voice":
            try:
                return self.reply(200, voice_lines(str(req.get("id", "")), req.get("story"), req.get("lines")))
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
            except VoicevoxUnavailableError as e:
                return self.reply(503, {"error": str(e)})
        if self.path == "/api/story/package":
            try:
                res = package_lesson(str(req.get("id", "")), req.get("story"), force=bool(req.get("force")),
                                     motions=req.get("motions"), characters=req.get("characters"))
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
            if not res["packaged"]:
                return self.reply(422, {k: v for k, v in res.items() if k != "zip"})
            m = res["manifest"]
            summary = {"id": m["id"], "files": len(m["files"]), "bytes": len(res["zip"]), "motions": m.get("motions", []),
                       "credits": [c["credit"] for c in m["credits"] if c["group"] == "voice"],
                       "issues": len(res["issues"]), "warnings": len(res["warnings"])}
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", f'attachment; filename="{m["id"]}.lesson.zip"')
            self.send_header("X-Lesson-Package", json.dumps(summary, ensure_ascii=True))
            self.send_header("Content-Length", str(len(res["zip"])))
            self.end_headers()
            self.wfile.write(res["zip"])
            return None
        if self.path == "/api/story/video":
            try:
                story_id = str(req.get("id", ""))
                res = package_lesson(story_id, req.get("story"), force=bool(req.get("force")),
                                     motions=req.get("motions"), characters=req.get("characters"))
                if not res["packaged"]:
                    return self.reply(422, {k: v for k, v in res.items() if k != "zip"})
                lt = _lesson_tools()
                aspect = "9:16" if str(req.get("aspect", "")) in ("9:16", "9x16") else "16:10"
                voice_only = bool(req.get("voiceOnly"))
                name = f"{story_id}{'-9x16' if aspect == '9:16' else ''}{'-voice' if voice_only else ''}.mp4"
                job, already = lt.start_export(story_id, res["zip"], lt.OUT_DIR / "studio" / name, aspect=aspect,
                                               voice_only=voice_only)
                return self.reply(200, {**video_view(job["id"]), "already": already, "issues": len(res["issues"])})
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
            except RuntimeError as e:  # LessonToolError: no node, no web/dist …
                return self.reply(400, {"error": str(e)})
        if self.path == "/api/story/ops":
            story, ops = req.get("story"), req.get("ops")
            if not isinstance(story, dict) or not isinstance(ops, list) or not ops:
                return self.reply(400, {"error": "story: the lesson, ops: [{op, …}] (lesson_cli.mjs OPS)"})
            lt = _lesson_tools()
            try:
                res = lt.cli({"cmd": "edit", "story": story, "ops": ops})
            except lt.LessonToolError as e:
                return self.reply(400, {"error": str(e)})
            return self.reply(200, _jsonable({k: res.get(k) for k in ("story", "results", "changes", "quick", "needsVoice")}))
        if self.path == "/api/story/timeline":
            try:
                story_id = str(req.get("id", ""))
                res = package_lesson(story_id, req.get("story"), force=True, motions=req.get("motions"),
                                     characters=req.get("characters"))
                lt = _lesson_tools()
                job, already = lt.start_timeline(story_id, res["zip"], lt.OUT_DIR / "studio" / "timeline" / story_id)
                view = lt.page_job_view(job["id"])
                return self.reply(200, _jsonable({**view, "already": already, "issues": len(res["issues"])}))
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
            except RuntimeError as e:  # LessonToolError: no node, no web/dist …
                return self.reply(400, {"error": str(e)})
        if self.path in ("/api/song/check", "/api/song/preview", "/api/song/sing"):
            lt = _lesson_tools()
            story, score, scene = req.get("story"), req.get("score"), req.get("scene")
            if not isinstance(story, dict) or not isinstance(story.get("scenes"), list):
                return self.reply(400, {"error": "story: the lesson (with its scenes)"})
            if isinstance(scene, str) and scene.isdigit():
                scene = int(scene)
            try:
                if self.path == "/api/song/check":
                    return self.reply(200, lt.song_check_story(story, score, scene))
                if self.path == "/api/song/preview":
                    res = lt.song_preview(story, score, scene)
                    if res.get("ok"):
                        res = {**res, "url": f"api/song/audio?f={res['name']}"}
                        res.pop("file", None)
                    return self.reply(200, _jsonable(res))
                story_id = str(req.get("id", ""))
                story_folder(story_id)  # a lesson of this server
                res = lt.sing_line(story_id, story, score, scene, str(req.get("line", "")), voice=str(req.get("voice", "") or ""))
                res.pop("audio", None)
                return self.reply(200, _jsonable(res))
            except lt.LessonToolError as e:
                msg = str(e)
                return self.reply(503 if "VOICEVOX" in msg and "start" in msg else 400, {"error": msg})
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
        if self.path == "/api/validate":
            try:
                return self.reply(200, validate_lesson(str(req.get("id", "")), req.get("story")))
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except FileNotFoundError as e:
                return self.reply(404, {"error": str(e)})
        if self.path == "/api/export":
            name = str(req.get("name", ""))
            # starts with a letter or digit: "." and ".." would name export/ itself or the folder above it
            if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,63}", name):
                return self.reply(400, {"error": "name: a-z 0-9 _ . - (starting with a-z 0-9)"})
            export_root = (self.root / "export").resolve()
            out = export_root / name
            if out.resolve().parent != export_root:
                return self.reply(400, {"error": "name: one folder inside export/"})
            out.mkdir(parents=True, exist_ok=True)
            files = req.get("files") or {}
            if not isinstance(files, dict):
                return self.reply(400, {"error": "files: expected an object"})
            written = []
            try:
                for fname, content in files.items():
                    if fname not in EXPORT_FILES:
                        continue
                    if fname.endswith(".json"):
                        write_json(out / fname, content)
                    else:
                        if not isinstance(content, str):
                            raise ValueError(f"{fname}: expected a base64 data URL")
                        (out / fname).write_bytes(data_url_bytes(content))
                    written.append(f"export/{name}/{fname}")
            except ValueError as e:  # bad data URL / base64 (binascii.Error is a ValueError)
                return self.reply(400, {"error": str(e), "written": written})
            return self.reply(200, {"written": written})
        if self.path == "/api/tts":
            text = str(req.get("text", ""))
            try:
                speaker_id = int(req.get("speakerId", 3))
                speed_scale = float(req.get("speedScale", 1.0))
            except (TypeError, ValueError):
                return self.reply(400, {"error": "speakerId must be an integer, speedScale a number"})
            if not 0.5 <= speed_scale <= 2.0:
                return self.reply(400, {"error": "speedScale must be within 0.5–2.0"})
            try:
                return self.reply(200, synthesize_voicevox(text, speaker_id=speaker_id, speed_scale=speed_scale))
            except ValueError as e:
                return self.reply(400, {"error": str(e)})
            except VoicevoxUnavailableError as e:
                return self.reply(503, {"error": str(e)})
        if self.path == "/api/ai":
            if not has_ai_credentials():
                return self.reply(400, {"error": "GEMINI_API_KEY chưa được cấu hình (hoặc đặt STUDIO_AI_PROXY=1 nếu dùng proxy)"})
            prompt = str(req.get("prompt", ""))
            try:
                n = max(1, min(3, int(req.get("n", 1))))
            except (TypeError, ValueError):
                return self.reply(400, {"error": "n must be 1-3"})
            if not prompt:
                return self.reply(400, {"error": "empty prompt"})
            temps = [0.7, 1.0, 1.2][:n]
            try:
                with ThreadPoolExecutor(n) as ex:
                    res = list(ex.map(lambda t: gemini(prompt, t), temps))
            except RuntimeError as e:
                return self.reply(502, {"error": str(e)})
            return self.reply(200, {"texts": [r[0] for r in res], "model": res[0][1]})
        return self.reply(404, {"error": "unknown endpoint"})


PALETTES_JSON = HERE / "palettes.json"


def palettes_json_text() -> str:
    """palettes.json: the palettes of mcp-server/palettes.py for the studio on the website (no server there)."""
    return json.dumps({"_doc": "GENERATED by `python3 studio_server.py --write-palettes` from mcp-server/palettes.py.",
                       "palettes": load_palettes()}, ensure_ascii=False, indent=1) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--write-palettes", action="store_true", help="write palettes.json for the website build and exit")
    args = ap.parse_args()
    if args.write_palettes:
        PALETTES_JSON.write_text(palettes_json_text(), encoding="utf-8")
        print(f"wrote {PALETTES_JSON.name}")
        return
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Mascot Studio: http://127.0.0.1:{args.port}/studio.html")
    srv.serve_forever()


if __name__ == "__main__":
    main()
