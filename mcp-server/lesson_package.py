"""Lesson packages: one zip that holds a lesson's story.json, every media file it plays and who made what, so the
lesson opens in a clean browser (the site's "📦 Mở gói bài", `?package=<url>`) and records to an MP4
(`exporter/export_video.mjs --package`) with nothing else.

    <id>.lesson.zip
      manifest.json             format, id, titles, catalog entry, files [{path, bytes, sha256}], credits, license
      CREDITS.md                the same credits, for people
      stories/<id>/story.json   the lesson; its media paths are unchanged (/stories/<id>/audio/l01.mp3, /shared/...)
      stories/<id>/audio/...    every clip, picture, sprite sheet and rig part the story names, at its site path

The bytes are reproducible (fixed timestamps, sorted entries): the same lesson always makes the same package.
タヌ Studio packages the author's draft (studio_server.py POST /api/story/package); this CLI packages a lesson of
web/public/stories:

    uv run python lesson_package.py build tsukimi [--out tsukimi.lesson.zip]
    uv run python lesson_package.py verify tsukimi.lesson.zip [--validate]
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Iterable

from tts_spec import iter_story_lines, story_line_spec

REPO_ROOT = Path(__file__).resolve().parents[1]
WEB_PUBLIC = REPO_ROOT / "web" / "public"
# タヌ Studio's shared mascot data, bundled into the site (web/src/engine/mascot/sharedPack.ts)
SHARED_MOTIONS = REPO_ROOT / "labs" / "mascot-motion" / "motions.json"
SHARED_CHARACTERS = REPO_ROOT / "labs" / "mascot-motion" / "characters.json"
VOICES_TABLE = REPO_ROOT / "web" / "src" / "data" / "voicevox_characters.json"

FORMAT = "jp-pixel-lesson"
VERSION = 1
# media a story names: its own folder or the site's shared/ folder (sprite metas and rigs are .json)
MEDIA_RE = re.compile(r"^/?((?:stories|shared)/[^?#\s]+\.(?:mp3|wav|ogg|m4a|png|jpg|jpeg|webp|gif|json|mp4))$", re.I)
REMOTE_MEDIA_RE = re.compile(r"^https?://\S+\.(?:mp3|wav|ogg|m4a|png|jpg|jpeg|webp|gif|mp4)(?:[?#]\S*)?$", re.I)
SAFE_PATH = re.compile(r"(?:stories|shared)/(?:[\w.-]+/)*[\w.-]+")
# text the app shows and never loads: who made the lesson and where it comes from. A source link that ends in .png
# (a scan of the original) is a credit, not media to carry — it used to stop the package being made.
TEXT_KEYS = frozenset({"author", "license", "source", "series", "credit"})
STORED = (".mp3", ".ogg", ".m4a", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4")  # already compressed
ZIP_TIME = (1980, 1, 1, 0, 0, 0)
MAX_BYTES = 300 * 1024 * 1024
MAX_FILES = 4000
CODE_LICENSE = "MIT — jp-pixel-story (LICENSE)"


class PackageError(ValueError):
    """A lesson that cannot be packaged, or a package that must not be opened."""


# ------------------------------------------------------------------------------------------------ what a story plays
def story_strings(o: Any):
    """every string of a story the app may load as media: all of them but the credit fields (TEXT_KEYS)"""
    if isinstance(o, dict):
        for k, v in o.items():
            if k not in TEXT_KEYS:
                yield from story_strings(v)
    elif isinstance(o, list):
        for v in o:
            yield from story_strings(v)
    elif isinstance(o, str):
        yield o.strip()


def media_refs(story: Any) -> list[str]:
    """Every local media path a story names (no leading slash), sorted."""
    return sorted({m.group(1) for s in story_strings(story) if (m := MEDIA_RE.match(s))})


def remote_refs(story: Any) -> list[str]:
    """http(s) media a story would fetch from elsewhere: a package must carry its media itself"""
    return sorted({s for s in story_strings(story) if REMOTE_MEDIA_RE.match(s)})


def _sibling(path: str, name: Any) -> str | None:
    if not isinstance(name, str) or not name or name.startswith("/") or ".." in name.split("/"):
        return None
    return f"{path.rsplit('/', 1)[0]}/{name}"


def companion_files(path: str, data: bytes) -> list[str]:
    """the images a sprite meta (spritesheet) or a rig (body.image, head.sheet) loads next to itself"""
    try:
        meta = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return []
    if not isinstance(meta, dict):
        return []
    out = []
    if "frameWidth" in meta and ("clips" in meta or "frameCount" in meta) and "body" not in meta:
        out.append(_sibling(path, meta.get("spritesheet", "spritesheet.png")))
    if isinstance(meta.get("body"), dict) or isinstance(meta.get("head"), dict):
        out.append(_sibling(path, (meta.get("body") or {}).get("image", "body.png")))
        out.append(_sibling(path, (meta.get("head") or {}).get("sheet", "head.png")))
    return [p for p in out if p]


def collect_media(story: dict, public_root: Path) -> tuple[dict[str, bytes], list[str]]:
    """{path: bytes} of everything the story plays, read from public_root; and the paths that are missing"""
    files: dict[str, bytes] = {}
    missing: list[str] = []
    todo = list(media_refs(story))
    while todo:
        rel = todo.pop(0)
        if rel in files or rel in missing:
            continue
        fp = (public_root / rel).resolve()
        if not SAFE_PATH.fullmatch(rel) or not fp.is_relative_to(public_root.resolve()) or not fp.is_file():
            missing.append(rel)
            continue
        data = fp.read_bytes()
        files[rel] = data
        if rel.lower().endswith(".json"):
            todo.extend(companion_files(rel, data))
    return files, sorted(missing)


# ------------------------------------------------------------------------------------------------ the mascots it plays
def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def story_mascot_actions(story: dict) -> set[str]:
    """every mascot action a story plays: its mascots' poses, taps and cues, and its mascot busts (a duet's part as
    <motion>.A / .B)"""
    out: set[str] = set()

    def add(a: Any) -> None:
        if isinstance(a, str) and a:
            out.add(a)

    def busts(cast: Any) -> None:
        for actor in (cast or {}).values() if isinstance(cast, dict) else ():
            if isinstance(actor, dict) and actor.get("mascot") and actor["mascot"] != "stackchan":
                add(actor.get("mascotAction"))

    for sc in story.get("scenes") or []:
        if not isinstance(sc, dict):
            continue
        mascots = set()
        for pid, p in (sc.get("people") or {}).items() if isinstance(sc.get("people"), dict) else ():
            if isinstance(p, dict) and str(p.get("kind") or "").startswith("mascot:"):
                mascots.add(pid)
                add(p.get("pose"))
                tap = p.get("onTap") if isinstance(p.get("onTap"), dict) else {}
                add(tap.get("do"))
                add(tap.get("over"))
        for cue in sc.get("cues") or []:
            for mv in (cue.get("people") or []) if isinstance(cue, dict) else []:
                if isinstance(mv, dict) and mv.get("who") in mascots:
                    for f in ("do", "pose", "then", "over"):
                        add(mv.get(f))
        busts(sc.get("cast"))
    busts(story.get("cast"))
    return out


def story_mascot_kinds(story: dict) -> set[str]:
    """the mascot characters a story shows: `mascot:<key>` people and mascot busts"""
    out: set[str] = set()
    casts = [story.get("cast")]
    for sc in story.get("scenes") or []:
        if not isinstance(sc, dict):
            continue
        casts.append(sc.get("cast"))
        for p in (sc.get("people") or {}).values() if isinstance(sc.get("people"), dict) else ():
            if isinstance(p, dict) and str(p.get("kind") or "").startswith("mascot:"):
                out.add(str(p["kind"]).split(":", 1)[1])
    for cast in casts:
        for actor in (cast or {}).values() if isinstance(cast, dict) else ():
            if isinstance(actor, dict) and isinstance(actor.get("mascot"), str):
                out.add(actor["mascot"])
    return out


def with_mascot_packs(story: dict, motions: Any = None, characters: Any = None) -> tuple[dict, list[str]]:
    """The story with the motions and guest characters it plays copied in (story.mascotMotions / mascotCast; the
    story's own entries win), from タヌ Studio's motions.json / characters.json — or the Studio's unsaved ones. The
    site only bundles the motions it was built with: a motion edited in the Studio after that (or one the receiving
    site is too old to have) used to play the site's version — or idle — from a package. Returns (story, motions added)."""
    motions = motions if isinstance(motions, dict) else _read_json(SHARED_MOTIONS)
    characters = characters if isinstance(characters, dict) else _read_json(SHARED_CHARACTERS)
    out = dict(story)
    added: list[str] = []
    own = story.get("mascotMotions") if isinstance(story.get("mascotMotions"), dict) else {}
    if isinstance(motions, dict):
        def entry(name: str) -> Any:
            return own.get(name) if name in own else motions.get(name)

        def entry_name(name: str) -> str:
            """the motion a name plays, as the player resolves a base (keyframes.ts packOrder entryOf): a solo motion
            by its name, a duet's part "<duet>.A" / ".B" as the duet — a class_hug built on hug_duet.A used to travel
            without hug_duet, so the package played the site's hug, not the one the author edited"""
            m = entry(name)
            if isinstance(m, dict) and "tracks" not in m:
                return name
            part = re.fullmatch(r"(.*)\.(A|B)", name)
            if part and isinstance(entry(part.group(1)), dict) and "tracks" in entry(part.group(1)):
                return part.group(1)
            return name

        todo = sorted({entry_name(a) for a in story_mascot_actions(story)})
        add: dict[str, Any] = {}
        seen: set[str] = set()
        while todo:
            name = todo.pop(0)
            if name.startswith("_") or name in seen:
                continue
            seen.add(name)
            # the story's own motion wins, but what it is built on comes too: a class_count with base count_up used to
            # travel without count_up, so the package played the site's count_up, not the one the author edited
            m = entry(name)
            if not isinstance(m, dict):
                continue
            if name not in own:
                add[name] = m
            tracks = m.get("tracks") if isinstance(m.get("tracks"), dict) else {}
            todo += [entry_name(b) for b in [m.get("base"), *(t.get("base") for t in tracks.values() if isinstance(t, dict))]
                     if isinstance(b, str)]  # a motion built on another pack motion carries that one too
        if add:
            out["mascotMotions"] = {**dict(sorted(add.items())), **own}
            added = sorted(add)
    if isinstance(characters, dict):
        cast = story.get("mascotCast") if isinstance(story.get("mascotCast"), dict) else {}
        guests = characters.get("guests") if isinstance(characters.get("guests"), dict) else {}
        palette = characters.get("palette") if isinstance(characters.get("palette"), dict) else {}
        own_guests = cast.get("guests") if isinstance(cast.get("guests"), dict) else {}
        own_palette = cast.get("palette") if isinstance(cast.get("palette"), dict) else {}
        used = {k: guests[k] for k in sorted(story_mascot_kinds(story)) if k in guests and k not in own_guests}
        if used or (palette and own_palette != {**palette, **own_palette}):
            out["mascotCast"] = {**cast, "palette": {**palette, **own_palette}, "guests": {**used, **own_guests}}
    return out, added


# ------------------------------------------------------------------------------------------------ credits
def load_voice_table(path: Path = VOICES_TABLE) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def voice_credits(story: dict, table: dict | None = None) -> list[dict]:
    """one entry per VOICEVOX character the story's clips use: credit 'VOICEVOX:<character>', styles, roles, lines"""
    table = table or load_voice_table()
    styles = table.get("styles", {})
    voices = story.get("voices") if isinstance(story.get("voices"), dict) else {}
    by_char: dict[str, dict] = {}
    for line, _ in iter_story_lines(story):
        if not isinstance(line, dict) or not line.get("audioUrl"):
            continue
        spec = story_line_spec(line, voices)
        if spec is None:
            continue
        # the line's voice, then the voices that sing along on its clip (a song's `singers`: {person: style}); a
        # song's caption label ("みんな ♪") is no role: its voice's name is
        sung = isinstance(line.get("lyrics"), list)
        heard = [(spec.speaker_id, (not sung and line.get("speakerLabel"))
                  or (voices.get(line.get("voice", "")) or {}).get("label") or line.get("voice"))]
        singers = line.get("singers") if isinstance(line.get("singers"), dict) else {}
        heard += [(sid, (voices.get(who) or {}).get("label") or who) for who, sid in singers.items()
                  if isinstance(sid, int) and not isinstance(sid, bool)]
        for speaker_id, role in heard:
            known = styles.get(str(speaker_id))
            character, style = (known if known else (None, None))
            key = character or f"#{speaker_id}"
            entry = by_char.setdefault(key, {
                "group": "voice",
                "credit": table.get("credit", "VOICEVOX:{character}").format(character=character) if character
                else f"VOICEVOX (speaker {speaker_id}: chưa có trong bảng ghi công)",
                "character": character, "styles": [], "speakerIds": [], "roles": [], "clips": [],
                "url": table.get("terms"),
            })
            if not character:
                entry["unknown"] = True
            if style and style not in entry["styles"]:
                entry["styles"].append(style)
            if speaker_id not in entry["speakerIds"]:
                entry["speakerIds"].append(speaker_id)
            role = re.sub(r"\s*\(.*\)\s*$", "", str(role or "")).strip()
            if role and role not in entry["roles"]:
                entry["roles"].append(role)
            if line["audioUrl"] not in entry["clips"]:
                entry["clips"].append(line["audioUrl"])
    out = []
    for e in by_char.values():
        clips = e.pop("clips")
        out.append({**e, "lines": len(clips)})  # distinct clips (a reading sentence replays a scene line's clip)
    return sorted(out, key=lambda e: (-e["lines"], e["credit"]))


def unknown_speakers(story: dict, table: dict | None = None) -> list[int]:
    return sorted({sid for e in voice_credits(story, table) if e.get("unknown") for sid in e["speakerIds"]})


def _uses_procedural(story: dict) -> tuple[bool, bool]:
    mascots = sets = False
    for sc in story.get("scenes") or []:
        if not isinstance(sc, dict):
            continue
        if str(sc.get("backdrop") or "").startswith("set:"):
            sets = True
        for p in (sc.get("people") or {}).values():
            if isinstance(p, dict) and str(p.get("kind") or "").startswith("mascot:"):
                mascots = True
    return mascots, sets


JLPT_NOTE = ("chuyển thể từ đề thi JLPT — bản quyền đề thuộc JEES / The Japan Foundation, chỉ dùng để học "
             "(không thuộc MIT; xem CREDITS.md của repo)")
NO_LICENSE = "tác giả bài giữ quyền (chưa ghi giấy phép)"


def content_license(story: dict, entry: dict | None = None) -> str:
    """the rights of a lesson's own content: story.license, the JLPT note for exam adaptations, or the author's"""
    if isinstance(story.get("license"), str) and story["license"].strip():
        return story["license"].strip()
    if (entry or {}).get("category") == "jlpt" or str(story.get("id", "")).startswith("jlpt-"):
        return JLPT_NOTE
    return NO_LICENSE


def package_credits(story: dict, files: dict[str, bytes], table: dict | None = None, entry: dict | None = None) -> list[dict]:
    """who made what, by media group: the script, voices, art in the package, what the app draws and plays itself"""
    credits: list[dict] = []
    title_credit = next((sc.get("titleCard", {}).get("credit") for sc in story.get("scenes") or []
                         if isinstance(sc, dict) and isinstance(sc.get("titleCard"), dict) and sc["titleCard"].get("credit")), None)
    credits.append({
        "group": "text", "credit": str(story.get("author") or "chưa ghi tác giả"),
        "detail": "; ".join(x for x in (story.get("series"), title_credit, story.get("source")) if isinstance(x, str) and x),
        "license": content_license(story, entry),
    })
    credits.extend(voice_credits(story, table))
    images = sorted(p for p in files if p.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".gif")))
    if images:
        credits.append({
            "group": "art", "credit": "jp-pixel-story pixel art",
            "detail": f"{len(images)} hình (vẽ bằng AI rồi xử lý pixel bằng Mini-PixelLab; nguồn và bước xử lý trong "
                      "provenance.json của repo)",
            "files": images,
        })
    mascots, sets = _uses_procedural(story)
    if mascots or sets:
        what = " và ".join(x for x in (mascots and "dàn mascot (タヌ, ピヨ, …)", sets and "cảnh nền set:*") if x)
        credits.append({"group": "code", "credit": "jp-pixel-story", "detail": f"{what} vẽ bằng mã của app", "license": CODE_LICENSE})
    credits.append({"group": "sound", "credit": "jp-pixel-story",
                    "detail": "nhạc nền và hiệu ứng âm thanh tổng hợp bằng mã của app (web/scripts/audio_synth.mjs)",
                    "license": CODE_LICENSE})
    return credits


def credits_markdown(manifest: dict) -> str:
    groups = {"text": "Kịch bản", "voice": "Giọng đọc", "art": "Hình ảnh", "code": "Nhân vật & cảnh vẽ bằng mã", "sound": "Âm nhạc & hiệu ứng"}
    out = [f"# {manifest.get('title', {}).get('ja') or manifest['id']} — ghi công", "",
           f"Gói bài `{manifest['id']}` ({FORMAT} v{VERSION}). Ghi lại phần này khi phát hành bài hoặc video của bài.", ""]
    for c in manifest.get("credits", []):
        line = f"- **{groups.get(c['group'], c['group'])}:** {c['credit']}"
        extra = []
        if c.get("roles"):
            extra.append("vai " + ", ".join(c["roles"]))
        if c.get("styles"):
            extra.append("giọng " + ", ".join(c["styles"]))
        if c.get("lines"):
            extra.append(f"{c['lines']} câu")
        if c.get("detail"):
            extra.append(c["detail"])
        if c.get("license"):
            extra.append(f"quyền: {c['license']}")
        out.append(line + (f" — {'; '.join(extra)}" if extra else ""))
    lic = manifest.get("license", {})
    out += ["", "## Quyền sử dụng", "", f"- Mã của app: {lic.get('code', CODE_LICENSE)}",
            f"- Nội dung bài: {lic.get('content')}", f"- Giọng đọc: {lic.get('voices')}", ""]
    return "\n".join(out)


# ------------------------------------------------------------------------------------------------ build
def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _zip_add(zf: zipfile.ZipFile, name: str, data: bytes) -> None:
    info = zipfile.ZipInfo(name, date_time=ZIP_TIME)
    info.external_attr = 0o644 << 16
    info.compress_type = zipfile.ZIP_STORED if name.lower().endswith(STORED) else zipfile.ZIP_DEFLATED
    zf.writestr(info, data)


def catalog_entry_for(story: dict, entry: dict | None = None) -> dict:
    fields = dict(entry or {})
    fields.update({"id": story["id"], "kind": "engine", "sceneCount": len(story.get("scenes") or [])})
    fields.setdefault("category", "story")
    fields.setdefault("titleJa", story.get("titleJa", story["id"]))
    fields.setdefault("titleVi", story.get("titleVi", ""))
    fields.setdefault("level", story.get("level", ""))
    fields.setdefault("artBadge", "📦 GÓI BÀI")
    fields.pop("thumbImage", None)  # a thumbnail of the site, not of the package
    return fields


def build_package(story: dict, public_root: Path = WEB_PUBLIC, entry: dict | None = None,
                  table: dict | None = None, motions: Any = None, characters: Any = None) -> tuple[bytes, dict]:
    """(zip bytes, manifest) of a lesson; PackageError when a media file it names is missing (all listed).
    The motions and guests it plays travel with it (with_mascot_packs; `motions` / `characters`: タヌ Studio's)."""
    if not isinstance(story, dict) or not isinstance(story.get("scenes"), list) or not story["scenes"]:
        raise PackageError("story: expected an object with scenes")
    story, _ = with_mascot_packs(story, motions, characters)
    sid = story.get("id")
    if not isinstance(sid, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", sid):
        raise PackageError("story.id: a-z 0-9 _ -")
    remote = remote_refs(story)
    if remote:
        raise PackageError("media ngoài gói (http): " + ", ".join(remote[:5]))
    media, missing = collect_media(story, Path(public_root))
    if missing:
        raise PackageError("thiếu file media: " + ", ".join(missing[:12]) + (f" (+{len(missing) - 12})" if len(missing) > 12 else ""))
    story_path = f"stories/{sid}/story.json"
    files = {story_path: (json.dumps(story, ensure_ascii=False, indent=1) + "\n").encode("utf-8"), **media}
    credits = package_credits(story, media, table, entry)
    manifest: dict[str, Any] = {
        "format": FORMAT, "version": VERSION, "id": sid,
        "title": {"ja": story.get("titleJa", ""), "vi": story.get("titleVi", "")},
        "level": story.get("level", ""), "engine": story.get("engine", ""),
        "story": story_path,
        "catalog": catalog_entry_for(story, entry),
        "motions": sorted((story.get("mascotMotions") or {}).keys()),
        "credits": credits,
        "license": {
            "code": CODE_LICENSE,
            "content": content_license(story, entry),
            "voices": "theo điều khoản của VOICEVOX và của từng nhân vật; ghi 'VOICEVOX:<tên nhân vật>' khi phát hành",
        },
    }
    files["CREDITS.md"] = credits_markdown(manifest).encode("utf-8")
    manifest["files"] = [{"path": p, "bytes": len(files[p]), "sha256": sha256(files[p])} for p in sorted(files)]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        _zip_add(zf, "manifest.json", (json.dumps(manifest, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
        for p in sorted(files):
            _zip_add(zf, p, files[p])
    return buf.getvalue(), manifest


def build_from_catalog(story_id: str, public_root: Path = WEB_PUBLIC) -> tuple[bytes, dict]:
    stories = public_root / "stories"
    story = json.loads((stories / story_id / "story.json").read_text(encoding="utf-8"))
    entry = None
    index = stories / "index.json"
    if index.is_file():
        entry = next((e for e in json.loads(index.read_text(encoding="utf-8")).get("stories", []) if e.get("id") == story_id), None)
    return build_package(story, public_root, entry)


# ------------------------------------------------------------------------------------------------ read / verify
def read_package(data: bytes) -> tuple[dict, dict[str, bytes]]:
    """(manifest, {path: bytes}) of a package, after every check the app makes before it opens one"""
    if len(data) > MAX_BYTES:
        raise PackageError("gói quá lớn")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise PackageError(f"không phải file zip: {exc}") from exc
    with zf:
        infos = zf.infolist()
        if len(infos) > MAX_FILES:
            raise PackageError("gói có quá nhiều file")
        if sum(i.file_size for i in infos) > MAX_BYTES:
            raise PackageError("gói giải nén quá lớn")
        names = [i.filename for i in infos]
        if len(set(names)) != len(names):
            raise PackageError("tên file trùng trong gói")
        if "manifest.json" not in names:
            raise PackageError("gói thiếu manifest.json")
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        if not isinstance(manifest, dict) or manifest.get("format") != FORMAT:
            raise PackageError(f"manifest.format phải là '{FORMAT}'")
        if manifest.get("version") != VERSION:
            raise PackageError(f"manifest.version {manifest.get('version')} chưa hỗ trợ (app đọc v{VERSION})")
        listed = {f.get("path"): f for f in manifest.get("files") or [] if isinstance(f, dict)}
        for name in names:
            if name == "manifest.json":
                continue
            if name not in listed:
                raise PackageError(f"file không có trong manifest: {name}")
        files: dict[str, bytes] = {}
        for path, f in listed.items():
            if not isinstance(path, str) or (path != "CREDITS.md" and not SAFE_PATH.fullmatch(path)) or ".." in path.split("/"):
                raise PackageError(f"đường dẫn không hợp lệ: {path!r}")
            if path not in names:
                raise PackageError(f"gói thiếu file: {path}")
            blob = zf.read(path)
            if len(blob) != f.get("bytes") or sha256(blob) != f.get("sha256"):
                raise PackageError(f"sai mã băm (sha256) — file bị sửa hoặc hỏng: {path}")
            files[path] = blob
    sid = manifest.get("id")
    story_path = f"stories/{sid}/story.json"
    if manifest.get("story") != story_path or story_path not in files:
        raise PackageError(f"manifest.story phải là {story_path}")
    story = json.loads(files[story_path].decode("utf-8"))
    if story.get("id") != sid:
        raise PackageError(f"story.id '{story.get('id')}' khác manifest.id '{sid}'")
    need = set(media_refs(story))
    for p in list(need):
        if p in files and p.lower().endswith(".json"):
            need.update(companion_files(p, files[p]))
    absent = sorted(p for p in need if p not in files)
    if absent:
        raise PackageError("bài cần file không có trong gói: " + ", ".join(absent[:8]))
    if remote_refs(story):
        raise PackageError("bài gọi media ngoài gói (http)")
    return manifest, files


def validate_package(data: bytes) -> dict:
    """read_package + content_validator on the extracted lesson (as the site would serve it)"""
    manifest, files = read_package(data)
    import content_validator  # numpy / PIL: only when asked

    with tempfile.TemporaryDirectory(prefix="lesson-package-") as td:
        public = Path(td) / "public"
        for p, blob in files.items():
            if p == "CREDITS.md":
                continue
            fp = public / p
            fp.parent.mkdir(parents=True, exist_ok=True)
            fp.write_bytes(blob)
        (public / "stories" / "index.json").write_text(json.dumps({"stories": [manifest["catalog"]]}, ensure_ascii=False), encoding="utf-8")
        res = content_validator.validate_story_folder(public / "stories" / manifest["id"], web_public_dir=public)
    return {"manifest": manifest, "issues": res.get("issues", []), "warnings": res.get("warnings", [])}


def _print_summary(manifest: dict) -> None:
    total = sum(f["bytes"] for f in manifest["files"])
    print(f"{manifest['id']}: {len(manifest['files'])} files, {total / 1024:.0f} KB")
    for c in manifest["credits"]:
        print(f"  [{c['group']}] {c['credit']}" + (f" — {c['lines']} câu" if c.get("lines") else ""))


def main(argv: Iterable[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="package a lesson of web/public/stories")
    b.add_argument("id")
    b.add_argument("--out")
    b.add_argument("--public", default=str(WEB_PUBLIC))
    v = sub.add_parser("verify", help="check a package (hashes, paths, media); --validate runs content_validator too")
    v.add_argument("zip")
    v.add_argument("--validate", action="store_true")
    args = ap.parse_args(list(argv) if argv is not None else None)
    try:
        if args.cmd == "build":
            data, manifest = build_from_catalog(args.id, Path(args.public))
            out = Path(args.out or f"{args.id}.lesson.zip")
            out.write_bytes(data)
            _print_summary(manifest)
            print(f"-> {out}")
            return 0
        data = Path(args.zip).read_bytes()
        if args.validate:
            res = validate_package(data)
            _print_summary(res["manifest"])
            for w in res["warnings"]:
                print(f"  warning: {w}")
            for i in res["issues"]:
                print(f"  ISSUE: {i}")
            return 1 if res["issues"] else 0
        manifest, _ = read_package(data)
        _print_summary(manifest)
        return 0
    except (PackageError, OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
