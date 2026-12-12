"""Automated QA validator for Japanese stories (Furigana coverage, audio files, quiz bounds, catalog)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from diagnostics import Diag, as_dicts
from direction import direction_issues
from mascot_schema import PERSON_POSES, known_mascot_actions, load_schema, shared_guest_keys
from mascot_tools import story_mascot_pack_issues
from palettes import PALETTES, get_palette_rgb
from pixel_quality import quality_metrics
from reading_check import reading_mismatches
from tts_spec import braced_to_plain, dokkai_sentence_spec, iter_story_lines, old_reading, shown_words, standalone_spec, story_line_spec

KANJI_RE = re.compile(r"[\u4e00-\u9faf]")
RUBY_BRACE_RE = re.compile(r"\{([^|}]+)\|([^}]+)\}")


# Names the cinema "vibe kit" understands (keep in sync with cinemaVibe.ts / audio/themes.ts).
VIBE_EMOTES = {"sweat", "anger", "heart", "sparkle", "shock", "question", "note", "dots", "gloom"}
VIBE_ACTIONS = {"hop", "bow", "startle", "shiver", "lean", "sway"}
VIBE_CAMERAS = {"push", "punch", "close", "shake", "pan_left", "pan_right"}
VIBE_SFX = {"pop", "ding", "whoosh", "boing", "shock", "sparkle", "thud", "gloom", "heart", "chomp"}
VIBE_LIGHTS = {"day", "morning", "golden", "dusk", "night", "moonlit", "rain", "warm", "dark"}
# web/src/audio/themes.ts: chiptune themes, recorded loops (BGM_FILES) and mood aliases
VIBE_BGM = {"default", "depato_sunny", "depato_rain", "ukulele", "koto", "musicbox", "musicbox_night", "musicbox_sad",
            "rain_eaves", "winter", "club", "calm", "night", "happy", "bright", "sad", "tender", "rain", "snow", "dance",
            "chiptune", "none"}
MOTION_TYPES = {"scroll", "sweep", "glow", "shimmer", "steam", "mover", "rumble"}
PERSON_KINDS = {"dog", "bronze-dog", "sensei", "person", "stackchan"}
OVERLAY_NAMES = {"bath_steam", "snow", "rain", "petals", "leaves", "fireflies", "fireworks", "light_rays"}  # cinemaBackdrops.ts
# the series mascot (web/src/engine/mascot/stackchan.ts)
MASCOT_MOODS = {"idle", "happy", "star", "sad", "think", "heart", "wink", "surprise", "cool", "cry", "kira", "pout", "sleep"}
MASCOT_WEAR = {"leaf", "hachimaki", "catears", "straw", "santa", "nonla", "grad", "crown", "glasses", "bandaid", "bow", "scarf", "bell"}
MASCOT_SHELLS = {"sky", "matcha", "sakura", "gold"}
# procedural mascots (web/src/engine/mascot/): characters, costumes and actions come from the TS core's schema.json
PROCEDURAL_MASCOTS = set(load_schema()["characters"])
MASCOT_COSTUMES = set(load_schema()["costumes"])
PROC_SETS = {"shibuya", "shibuya_today", "konbini_skyline", "konbini_exterior", "konbini_interior", "konbini_counter", "konbini_closeup", "konbini_outro",
             # タヌ Studio's worlds (web/src/engine/proc/tsukimi.ts + studioSets.ts, drawn by labs/mascot-motion/world*.js)
             "village", "engawa", "moon_close", "plain", "snow", "house", "stage", "pond", "closeup"}


def vocab_needles(v: dict[str, Any]) -> list[str]:
    """Spellings the reading page looks for (mirror of web/src/utils/readingText.ts vocabNeedles)."""
    base = re.sub(r"\s*[(（][^)）]*[)）]\s*", "", str(v.get("word", "")))
    base = re.split(r"[〜~]", base)[0].strip()
    out: list[str] = []
    for n in [*(v.get("forms") or []), base]:
        if n and n not in out:
            out.append(n)
    return out


def _check_ruby_segments(label: str, segs: str | list[dict[str, Any]], issues: list[str]) -> None:
    if isinstance(segs, str):
        for m in RUBY_BRACE_RE.finditer(segs):
            if not KANJI_RE.search(m.group(1)):
                issues.append(f"[Ruby on non-Kanji] {label}: '{m.group(1)}' -> '{m.group(2)}'")
        stripped = RUBY_BRACE_RE.sub("", segs)
        leftover = KANJI_RE.findall(stripped)
        if leftover:
            issues.append(f"[Missing Furigana] {label}: '{''.join(leftover)}'")
        return
    for seg in segs:
        text = str(seg.get("t", ""))
        reading = seg.get("r")
        if KANJI_RE.search(text) and not reading:
            issues.append(f"[Missing Furigana] {label}: '{text}'")
        if reading and not KANJI_RE.search(text):
            issues.append(f"[Ruby on non-Kanji] {label}: '{text}' -> '{reading}'")


# keys of a scene cue the engine reads (web/src/engine/cues.ts SceneCue)
CUE_KEYS = {"at", "line", "doneLine", "done", "choice", "spot", "step", "ifChoice", "delay", "set", "people", "backdrop", "actors"}


def _off_palette_colors(png_path: Path, palette_name: str) -> int:
    """Number of distinct visible colours in an image that are NOT in the named palette."""
    allowed = {tuple(c) for c in get_palette_rgb(palette_name)}
    arr = np.array(Image.open(png_path).convert("RGBA"))
    visible = arr[arr[:, :, 3] > 0][:, :3]
    if len(visible) == 0:
        return 0
    used = {tuple(int(v) for v in c) for c in np.unique(visible, axis=0)}
    return len(used - allowed)


def _resolve_palette(story: dict[str, Any], catalog_entry: dict[str, Any] | None) -> str | None:
    """Declared palette of a story: story.json `palette`, else a catalog `theme` naming a palette."""
    name = story.get("palette")
    if not name and catalog_entry:
        theme = catalog_entry.get("theme")
        name = theme if theme in PALETTES else None
    if name in (None, "none"):
        return None
    return str(name)


def _check_sung_line(where: str, ln: dict[str, Any], people: dict[str, Any], issues: list[str]) -> None:
    """A song as one clip: `lyrics` timed on the clip, `chorus` = people singing along with their own mouths."""
    ch = ln.get("chorus")
    if ch is not None:
        if not isinstance(ch, dict) or not all(isinstance(v, str) for v in ch.values()):
            issues.append(f"[Bad Chorus] {where}: chorus is {{person: mora timeline}} (\"\" = the line's mouth)")
        else:
            for who in ch:
                if who not in people:
                    issues.append(f"[Bad Chorus] {where}: '{who}' sings along but is not in scene.people")
                elif not str((people[who] or {}).get("kind", "")).startswith("mascot:"):
                    issues.append(f"[Bad Chorus] {where}: '{who}' is no mascot (only a mascot person lip-syncs)")
    sg = ln.get("singers")
    if sg is not None:
        if not isinstance(sg, dict) or not all(isinstance(v, int) and not isinstance(v, bool) for v in sg.values()):
            issues.append(f"[Bad Chorus] {where}: singers is {{person: VOICEVOX style id}} (the voices heard besides speakerId)")
        else:
            for who in sg:
                if not isinstance(ch, dict) or who not in ch:
                    issues.append(f"[Bad Chorus] {where}: singer '{who}' is not in chorus (whose mouth sings it?)")
    lyr = ln.get("lyrics")
    if lyr is None:
        return
    if not isinstance(lyr, list) or not lyr or not all(isinstance(x, dict) for x in lyr):
        issues.append(f"[Lyrics] {where}: lyrics is a non-empty list of {{at, jaRuby, vi}}")
        return
    dur = ln.get("durationSec")
    last = -1.0
    for i, cue in enumerate(lyr):
        at = cue.get("at")
        if not isinstance(at, (int, float)) or isinstance(at, bool) or at < 0:
            issues.append(f"[Lyrics] {where}/lyrics[{i}]: at must be seconds into the clip (>= 0)")
            continue
        if at <= last:
            issues.append(f"[Lyrics] {where}/lyrics[{i}]: at {at} is not after the lyric before ({last})")
        if isinstance(dur, (int, float)) and at >= dur:
            issues.append(f"[Lyrics] {where}/lyrics[{i}]: at {at} s is past the end of the clip ({dur} s)")
        last = float(at)
        if not cue.get("jaRuby") or not isinstance(cue.get("vi"), str):
            issues.append(f"[Lyrics] {where}/lyrics[{i}]: needs jaRuby and vi")
        else:
            _check_ruby_segments(f"{where}/lyrics[{i}]", cue["jaRuby"], issues)


DEFAULT_ART_QUALITY = {"outlineColor": "#241712", "minOutlineCompliance": 0.9, "maxOrphanRatio": 0.08}


ART_EXCEPTION_METRICS = {"outline", "noise", "colors"}


def _check_art_quality(
    sprite_pngs: dict[str, Path],
    public_root: Path,
    art_quality: dict[str, Any] | None,
    issues: list[str],
    warnings: list[str],
    stats: dict[str, int],
    exceptions: dict[str, Any] | None = None,
) -> None:
    """Sprite craft quality. Stories declaring `artQuality` are strict (issues); others get warnings.

    `exceptions` (story `artExceptions`): { "<url of the sprite>": { "noise": "why this is fine" } } —
    a reviewed decision that a metric does not apply to one sprite (a woven texture IS isolated
    pixels). Each needs a written reason; it is counted in stats, never silently dropped.
    """
    rules = {**DEFAULT_ART_QUALITY, **(art_quality or {})}
    sink = issues if art_quality else warnings
    by_path = {
        (public_root / str(url).lstrip("/")).resolve(): spec for url, spec in (exceptions or {}).items()
    }
    for fp in sprite_pngs.values():
        with Image.open(fp) as im:
            if im.mode != "RGBA" or im.getextrema()[3][0] == 255:
                continue  # not a cut-out sprite
            q = quality_metrics(im, rules["outlineColor"])
        stats["sprites_quality_checked"] = stats.get("sprites_quality_checked", 0) + 1
        rel = fp.relative_to(public_root) if fp.is_relative_to(public_root) else fp
        excused = by_path.get(fp.resolve()) or {}
        for metric in list(excused):
            if metric not in ART_EXCEPTION_METRICS or not str(excused[metric]).strip():
                sink.append(f"[Art Exception] {rel}: '{metric}' needs one of {sorted(ART_EXCEPTION_METRICS)} and a written reason")
                excused = {k: v for k, v in excused.items() if k != metric}
        if excused:
            stats["art_exceptions"] = stats.get("art_exceptions", 0) + len(excused)
        if q["outline_compliance"] < rules["minOutlineCompliance"] and "outline" not in excused:
            sink.append(
                f"[Outline] {rel}: {q['outline_compliance'] * 100:.0f}% of the silhouette uses {rules['outlineColor']} "
                f"(< {rules['minOutlineCompliance'] * 100:.0f}%; run pixellab_cleanup_sprite)"
            )
        if q["orphan_ratio"] > rules["maxOrphanRatio"] and "noise" not in excused:
            sink.append(f"[Noise] {rel}: {q['orphan_ratio'] * 100:.1f}% isolated pixels (> {rules['maxOrphanRatio'] * 100:.0f}%)")
        if rules.get("maxColorsPerSprite") and q["colors"] > rules["maxColorsPerSprite"] and "colors" not in excused:
            sink.append(f"[Colors] {rel}: {q['colors']} colours (> {rules['maxColorsPerSprite']})")


def _check_story_assets(
    data: dict[str, Any],
    sdir: Path,
    public_root: Path,
    catalog_entry: dict[str, Any] | None,
    issues: list[str],
    stats: dict[str, int],
    warnings: list[str] | None = None,
) -> None:
    """Every referenced asset exists, sprite metas are consistent, and PNGs obey the palette lock."""
    palette = _resolve_palette(data, catalog_entry)
    if data.get("palette") and data["palette"] != "none" and data["palette"] not in PALETTES:
        issues.append(f"[Unknown Palette] story.json palette '{data['palette']}' is not in palettes.py")
        palette = None

    pngs: dict[str, Path] = {}
    sprite_pngs: dict[str, Path] = {}
    assets = data.get("assets") or {}
    for group in ("backgrounds", "portraits", "items"):
        for key, url in (assets.get(group) or {}).items():
            fp = public_root / str(url).lstrip("/")
            if not fp.exists():
                issues.append(f"[Missing Asset] {group}/{key}: {url}")
            elif fp.suffix.lower() == ".png":
                pngs[str(fp)] = fp
    if assets.get("cardPortrait"):
        fp = public_root / str(assets["cardPortrait"]).lstrip("/")
        if not fp.exists():
            issues.append(f"[Missing Asset] cardPortrait: {assets['cardPortrait']}")

    for key, url in (assets.get("sprites") or {}).items():
        meta_fp = public_root / str(url).lstrip("/")
        if not meta_fp.exists():
            issues.append(f"[Missing Sprite Meta] sprites/{key}: {url}")
            continue
        meta = json.loads(meta_fp.read_text(encoding="utf-8"))
        sheet_fp = meta_fp.parent / meta.get("spritesheet", "spritesheet.png")
        if not sheet_fp.exists():
            issues.append(f"[Missing Spritesheet] sprites/{key}: {sheet_fp.name}")
            continue
        fw, fh, n = int(meta.get("frameWidth", 0)), int(meta.get("frameHeight", 0)), int(meta.get("frameCount", 0))
        with Image.open(sheet_fp) as im:
            if im.size != (fw * n, fh):
                issues.append(f"[Spritesheet Size Mismatch] sprites/{key}: {im.size} != {(fw * n, fh)}")
        for clip, spec in (meta.get("clips") or {}).items():
            frames = spec.get("frames", []) if isinstance(spec, dict) else spec
            if not frames or any(not (0 <= int(f) < n) for f in frames):
                issues.append(f"[Invalid Sprite Clip] sprites/{key}.{clip}: {frames} (frameCount={n})")
        if meta.get("palette") and palette and meta["palette"] != palette:
            issues.append(f"[Sprite Palette Mismatch] sprites/{key}: '{meta['palette']}' != story '{palette}'")
        # key-pose sheets measured by art_manifest (head size vs the reference): one character, one size
        off = {p: r for p, r in (meta.get("headScale") or {}).items() if abs(float(r) - 1.0) > 0.10}
        if off and warnings is not None:
            warnings.append(f"[Pose Size] sprites/{key}: head vs reference {off} (art.json prescale)")
        pngs[str(sheet_fp)] = sheet_fp
        sprite_pngs[str(sheet_fp)] = sheet_fp

    for key, url in (assets.get("rigs") or {}).items():
        rig_fp = public_root / str(url).lstrip("/")
        if not rig_fp.exists():
            issues.append(f"[Missing Rig] rigs/{key}: {url}")
            continue
        rig = json.loads(rig_fp.read_text(encoding="utf-8"))
        body_fp = rig_fp.parent / rig.get("body", {}).get("image", "body.png")
        head_fp = rig_fp.parent / rig.get("head", {}).get("sheet", "head.png")
        if not body_fp.exists() or not head_fp.exists():
            issues.append(f"[Missing Rig Part] rigs/{key}: body/head image not found")
            continue
        fw, fh = int(rig.get("frameWidth", 0)), int(rig.get("frameHeight", 0))
        n, hh = int(rig["head"].get("frameCount", 0)), int(rig["head"].get("frameHeight", 0))
        with Image.open(body_fp) as b, Image.open(head_fp) as h:
            if b.size != (fw, fh) or h.size != (fw * n, hh):
                issues.append(f"[Rig Size Mismatch] rigs/{key}: body {b.size} / head {h.size} vs {fw}x{fh}, {n} head frames")
        for clip, spec in (rig.get("clips") or {}).items():
            frames = spec.get("frames", []) if isinstance(spec, dict) else spec
            if not frames or any(not (0 <= int(f) < n) for f in frames):
                issues.append(f"[Invalid Rig Clip] rigs/{key}.{clip}: {frames} (head frames={n})")
        for fp in (body_fp, head_fp):
            # palette-checked; craft quality is judged on the source spritesheet (the neck cut of
            # body.png is a hidden seam, not a silhouette edge that needs an outline)
            pngs[str(fp)] = fp

    for group in ("portraits", "items"):
        for url in (assets.get(group) or {}).values():
            fp = public_root / str(url).lstrip("/")
            if fp.exists() and fp.suffix.lower() == ".png":
                sprite_pngs[str(fp)] = fp
    if warnings is not None:
        _check_art_quality(
            sprite_pngs, public_root, data.get("artQuality"), issues, warnings, stats, data.get("artExceptions")
        )
        for url in data.get("artExceptions") or {}:
            if str(public_root / str(url).lstrip("/")) not in {str(p) for p in sprite_pngs.values()}:
                warnings.append(f"[Art Exception] '{url}' is not a portrait or item of this story")
        _check_provenance(pngs, warnings, stats)

    assets_dir = sdir / "assets"
    if assets_dir.is_dir():
        for fp in sorted(assets_dir.rglob("*.png")):
            if fp.name.startswith("frame_"):
                continue  # individual frames are already covered by their spritesheet.png
            pngs.setdefault(str(fp), fp)

    if not palette:
        return
    for fp in pngs.values():
        stats["palette_assets_checked"] = stats.get("palette_assets_checked", 0) + 1
        off = _off_palette_colors(fp, palette)
        if off:
            rel = fp.relative_to(public_root) if fp.is_relative_to(public_root) else fp
            issues.append(
                f"[Off-Palette Asset] {rel}: {off} colours outside '{palette}' "
                "(re-run pixellab_clean_* with this palette)"
            )


def _check_provenance(pngs: dict[str, Path], warnings: list[str], stats: dict[str, int]) -> None:
    """Count assets with a provenance record; warn (never fail) about the ones without."""
    missing = 0
    for fp in pngs.values():
        found = False
        for parent in (fp.parent, fp.parent.parent):
            mf = parent / "provenance.json"
            if mf.exists():
                assets = json.loads(mf.read_text(encoding="utf-8")).get("assets", {})
                key = fp.name if parent == fp.parent else fp.parent.name
                if key in assets:
                    found = True
                    break
        if found:
            stats["assets_with_provenance"] = stats.get("assets_with_provenance", 0) + 1
        else:
            missing += 1
    if missing:
        warnings.append(f"[No Provenance] {missing} asset(s) have no provenance.json record (cannot be rebuilt exactly)")


def _check_tts_hash(label: str, obj: dict[str, Any], spec: Any, issues: list[str], stats: dict[str, int]) -> None:
    stored = obj.get("ttsHash")
    if not stored or spec is None:
        return
    stats["tts_hash_checked"] = stats.get("tts_hash_checked", 0) + 1
    if spec.fingerprint() != stored:
        issues.append(
            f"[Stale Audio] {label}: text/voice changed since the clip was synthesized "
            "(re-run the voicevox_generate_* tool)"
        )


def _check_reading_words(label: str, line: dict[str, Any], issues: list[str]) -> None:
    """`ttsFor`: the words a line's reading (ttsText) and its clip were made for. The ttsHash only covers the reading,
    so new words under an old ttsText still pass it while the clip says the old sentence (gongitsune g05 edited to
    こんにちは。 played 7.68 s about ごん)."""
    tts_for = line.get("ttsFor")
    if tts_for is None:
        return
    if not isinstance(tts_for, str):
        issues.append(f"[Structure] {label}.ttsFor: must be a string (the words the reading / clip was made for)")
        return
    if not old_reading(line):
        return
    now = shown_words(line)
    if line.get("audioUrl"):
        issues.append(f"[Stale Audio] {label}: the words are now '{now}' but the clip and its ttsText were made for "
                      f"'{tts_for}' (ttsFor) — fix the reading, then re-run voicevox_generate_story_audio")
    else:
        issues.append(f"[Old Reading] {label}: ttsText '{line.get('ttsText')}' is the reading of '{tts_for}' (ttsFor), "
                      f"not of '{now}' — fix ttsText and set ttsFor to the new words (or drop ttsText), then voice it")


def heard_of(moras: Any) -> str:
    """what a clip says, from the line's `moras` ("0.09:ラ 0.21:イ …", the VOICEVOX tools write them): its kana, ""
    when the line has none or only onsets"""
    if not isinstance(moras, str):
        return ""
    return "".join(tok.split(":", 1)[1] for tok in moras.split() if ":" in tok)


def _check_heard_reading(label: str, line: dict[str, Any], warnings: list[str]) -> None:
    """a clip that says a word otherwise than its furigana ({一日|ついたち} heard イチニチ): lesson_voice said so once,
    when it voiced the line, and nothing after — the line's `moras` keep what VOICEVOX said, so every check sees it"""
    ja = line.get("jaRuby")
    heard = heard_of(line.get("moras"))
    if not heard or not isinstance(ja, str) or "{" not in ja or not line.get("audioUrl") or line.get("lyrics"):
        return
    misses = reading_mismatches(ja, heard)
    if not misses:
        return
    lid = line.get("id") if isinstance(line.get("id"), str) else None
    shown = "、".join(f"{m['word']}={m['reading']}" for m in misses)
    reading = re.sub(r"\{([^{}|]+)\|([^{}|]+)\}", r"\2", ja).strip()
    warnings.append(Diag(
        f"[Reading] {label}: the clip says 「{heard}」, not {shown} — if the furigana is right, set the line's reading "
        f"(set_line reading: 「{reading}」) and voice it again (lesson_voice); if VOICEVOX is right, fix the furigana",
        code="reading", path=label, line=lid, fix={"op": "set_line", "line": lid, "reading": reading} if lid else None))


def _check_voice_credits(data: dict[str, Any], issues: list[str]) -> None:
    """every voiced line can be credited 'VOICEVOX:<character>' (web/src/data/voicevox_characters.json)"""
    from lesson_package import VOICES_TABLE, unknown_speakers

    if not VOICES_TABLE.is_file():
        return
    unknown = unknown_speakers(data)
    if unknown:
        issues.append(
            f"[Credit] speakerId {unknown} is not in web/src/data/voicevox_characters.json: "
            "add its character so the lesson can credit 'VOICEVOX:<character>'"
        )


def _where(scene: Any, si: int) -> str:
    """how messages name a scene: its id (the Studio jumps to it), else its index"""
    sid = scene.get("id") if isinstance(scene, dict) else None
    return sid if isinstance(sid, str) and sid else f"scenes[{si}]"


def story_structure_issues(data: Any) -> list[str]:
    """The shape of a story.json before any content check: every list / object the checks walk is the right type
    and every line and scene has an id. A broken shape is reported here (`[Structure] <scene>/<path>: ...`) and the
    content checks are skipped, so a half-typed edit gives a list of problems, never a KeyError."""
    out: list[str] = []
    if not isinstance(data, dict):
        return ["[Structure] story.json: expected an object { ... }"]
    scenes = data.get("scenes")
    if not isinstance(scenes, list):
        return ["[Structure] story.json: `scenes` must be a list [ ... ]"]
    for key in ("assets", "voices", "mascotMotions", "mascotCast"):
        if key in data and not isinstance(data[key], dict):
            out.append(f"[Structure] story.json: `{key}` must be an object")

    def is_list_of_dicts(v: Any) -> bool:
        return isinstance(v, list) and all(isinstance(x, dict) for x in v)

    def line(where: str, ln: Any, need_id: bool) -> None:
        if not isinstance(ln, dict):
            out.append(f"[Structure] {where}: a line must be an object")
            return
        if need_id and not (isinstance(ln.get("id"), str) and ln["id"]):
            out.append(f"[Structure] {where}.id: missing (every line needs a string id)")
        jr = ln.get("jaRuby")
        if jr is not None and not isinstance(jr, str) and not is_list_of_dicts(jr):
            out.append(f"[Structure] {where}.jaRuby: a {{漢字|かんじ}} string (or a list of {{t, r}} segments)")
        for k in ("audioUrl", "jaPlain", "vi", "speaker"):
            if ln.get(k) is not None and not isinstance(ln[k], str):
                out.append(f"[Structure] {where}.{k}: must be a string")

    for si, sc in enumerate(scenes):
        w = _where(sc, si)
        if not isinstance(sc, dict):
            out.append(f"[Structure] scenes[{si}]: a scene must be an object")
            continue
        if not (isinstance(sc.get("id"), str) and sc["id"]):
            out.append(f"[Structure] {w}.id: missing (every scene needs a string id)")
        lines = sc.get("lines")
        if lines is not None:
            if not isinstance(lines, list):
                out.append(f"[Structure] {w}/lines: must be a list [ ... ]")
            else:
                for li, ln in enumerate(lines):
                    line(f"{w}/lines[{li}]", ln, True)
        for key, kind in (("people", dict), ("cast", dict), ("titleCard", dict), ("interaction", dict), ("minigame", dict),
                          ("cues", list), ("labels", list), ("overlays", list)):
            if sc.get(key) is not None and not isinstance(sc[key], kind):
                out.append(f"[Structure] {w}/{key}: must be {'an object' if kind is dict else 'a list'}")
        if sc.get("stamp") is not None and not isinstance(sc["stamp"], (str, dict)):
            out.append(f"[Structure] {w}/stamp: a string or an object")
        for key in ("summary",):
            if sc.get(key) is not None and not isinstance(sc[key], str):
                out.append(f"[Structure] {w}/{key}: must be a string")
        if isinstance(sc.get("labels"), list) and not is_list_of_dicts(sc["labels"]):
            out.append(f"[Structure] {w}/labels: every label must be an object")
        for pid, pd in (sc.get("people") or {}).items() if isinstance(sc.get("people"), dict) else []:
            if not isinstance(pd, dict):
                out.append(f"[Structure] {w}/people.{pid}: must be an object")
                continue
            tap = pd.get("onTap")
            if tap is not None and not isinstance(tap, dict):
                out.append(f"[Structure] {w}/people.{pid}.onTap: must be an object")
            elif isinstance(tap, dict) and tap.get("line") is not None:
                line(f"{w}/people.{pid}.onTap.line", tap["line"], False)
        if isinstance(sc.get("cues"), list):
            for ci, cue in enumerate(sc["cues"]):
                if not isinstance(cue, dict):
                    out.append(f"[Structure] {w}/cues[{ci}]: must be an object")
                elif cue.get("people") is not None and not is_list_of_dicts(cue["people"]):
                    out.append(f"[Structure] {w}/cues[{ci}].people: a list of {{who, ...}} objects")
        inter = sc.get("interaction")
        if isinstance(inter, dict):
            for key in ("items", "spots"):
                if inter.get(key) is not None and not is_list_of_dicts(inter[key]):
                    out.append(f"[Structure] {w}/interaction.{key}: a list of objects")
            for key in ("doneLines", "stepLines"):
                if inter.get(key) is not None and not isinstance(inter[key], list):
                    out.append(f"[Structure] {w}/interaction.{key}: must be a list")
            for key in ("hold", "slide", "turn", "pump"):
                if inter.get(key) is not None and not isinstance(inter[key], dict):
                    out.append(f"[Structure] {w}/interaction.{key}: must be an object")
            if inter.get("doneLine") is not None:
                line(f"{w}/interaction.doneLine", inter["doneLine"], False)
        mg = sc.get("minigame")
        if isinstance(mg, dict):
            choices = mg.get("choices")
            if choices is not None and not is_list_of_dicts(choices):
                out.append(f"[Structure] {w}/minigame.choices: a list of objects")
            elif isinstance(choices, list):
                for ci, ch in enumerate(choices):
                    if not (isinstance(ch.get("id"), str) and ch["id"]):
                        out.append(f"[Structure] {w}/minigame.choices[{ci}].id: missing (every choice needs a string id)")
                    if ch.get("responseLine") is not None:
                        line(f"{w}/minigame.choices[{ci}].responseLine", ch["responseLine"], False)
    return out


STORY_SCHEMA = Path(__file__).resolve().parent.parent / "web" / "src" / "types" / "story.schema.json"
SCHEMA_ISSUES_MAX = 20  # a story of another shape would list hundreds: the first ones say what is wrong
_schema_validator: Any = None


def _story_schema_validator() -> Any:
    """story.schema.json (generated from web/src/types/story.ts: web/scripts/gen_story_schema.mjs)"""
    global _schema_validator
    if _schema_validator is None:
        from jsonschema import Draft7Validator

        _schema_validator = Draft7Validator(json.loads(STORY_SCHEMA.read_text(encoding="utf-8")))
    return _schema_validator


def _check_schema(data: dict[str, Any], issues: list[str]) -> None:
    """story.json against the TypeScript types the player reads it with: a field the app does not know (a typo:
    `emoteWHo`), a wrong type or a missing field is a `[Schema]` diagnostic with its JSON path. The validator lists
    them as warnings (a lesson being written in the Studio is not whole yet); every lesson of the catalog passes the
    schema outright (tests/test_story_schema.py)."""
    import difflib

    from jsonschema.exceptions import best_match

    errors = sorted(_story_schema_validator().iter_errors(data), key=lambda e: list(map(str, e.absolute_path)))
    for err in errors[:SCHEMA_ISSUES_MAX]:
        if err.context:  # anyOf / oneOf: the branch that came closest says more than "not valid under any"
            err = best_match(err.context)
        path = "/".join(str(p) for p in err.absolute_path) or "(story)"
        msg = err.message
        if err.validator == "additionalProperties" and isinstance(err.instance, dict):
            known = set((err.schema.get("properties") or {}))
            extra = [k for k in err.instance if k not in known]
            hints = []
            for k in extra:
                near = difflib.get_close_matches(k, known, n=1, cutoff=0.75)
                hints.append(f"'{k}'" + (f" (did you mean '{near[0]}'?)" if near else ""))
            msg = f"not a field the app reads: {', '.join(hints)} (web/src/types/story.ts)"
        issues.append(Diag(f"[Schema] {path}: {msg}", code="schema", path=path))
    if len(errors) > SCHEMA_ISSUES_MAX:
        issues.append(Diag(f"[Schema] … and {len(errors) - SCHEMA_ISSUES_MAX} more", code="schema"))


def _free_drag_spot(item: dict[str, Any], others: list[dict[str, Any]]) -> list[int] | None:
    """the nearest place on the 320×200 stage, around `item`'s start, more than 18 px (22 with a margin) from every
    other drag card's start — the `from` of a set_game_item fix"""
    x0, y0 = float(item["from"][0]), float(item["from"][1])
    starts = [(float(o["from"][0]), float(o["from"][1])) for o in others]
    for radius in range(22, 90, 4):
        for k in range(16):
            ang = k * np.pi / 8
            x, y = round(x0 + radius * np.cos(ang)), round(y0 + radius * np.sin(ang))
            if 12 <= x <= 308 and 20 <= y <= 188 and all(np.hypot(x - ox, y - oy) > 22 for ox, oy in starts):
                return [int(x), int(y)]
    return None


def _plain_text_fix(sc: dict[str, Any], where: str, plain: str) -> dict[str, Any] | None:
    """the set_scene op that writes `plain` into the scene's plain-text field `where` (stamp, titleCard.subtitle …)"""
    if not isinstance(sc.get("id"), str):
        return None
    if where == "stamp":
        stamp = sc.get("stamp")
        value: Any = {**stamp, "text": plain} if isinstance(stamp, dict) else plain
        return {"op": "set_scene", "scene": sc["id"], "fields": {"stamp": value}}
    if where.startswith("titleCard."):
        return {"op": "set_scene", "scene": sc["id"], "fields": {"titleCard": {**(sc.get("titleCard") or {}), where[10:]: plain}}}
    return None


def _read_story(path: Path, issues: list[str]) -> dict[str, Any] | None:
    """story.json for the content checks, or None (its problems added to `issues`) when it is not JSON or its shape
    is broken"""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        issues.append(f"[Bad JSON] story.json: {exc}")
        return None
    structure = story_structure_issues(data)
    issues.extend(structure)
    return None if structure else data


def validate_story_folder(
    story_dir: str | Path,
    *,
    web_public_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Validate Furigana completeness, audio files, quiz answers, and dictation readiness.

    Never raises on a story's content: a shape the checks do not expect is a `[Structure]` issue, and anything the
    structure check missed becomes a `[Validator Error]` issue (with where it happened) instead of an exception."""
    try:
        return _validate_story_folder(story_dir, web_public_dir=web_public_dir)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError) as exc:
        import traceback

        frame = traceback.extract_tb(exc.__traceback__)[-1]
        sdir = Path(story_dir).expanduser().resolve()
        issue = (f"[Validator Error] {type(exc).__name__}: {exc} (content_validator.py:{frame.lineno}): a story shape "
                 "the checks do not expect; the checks after it did not run")
        return {"ok": False, "story_dir": str(sdir), "registered_in_catalog": False, "stats": {},
                "issue_count": 1, "issues": [issue], "warnings": [], "diagnostics": as_dicts([issue], [])}


def _line_id(ln: dict) -> str:
    """ ` (l06)`: the id of a line kept outside scene.lines (a game's doneLine, a tap reaction), the id lesson_voice and
    the Studio name it by"""
    return f" ({ln['id']})" if isinstance(ln.get("id"), str) and ln["id"] else ""


def _validate_story_folder(
    story_dir: str | Path,
    *,
    web_public_dir: str | Path | None = None,
) -> dict[str, Any]:
    sdir = Path(story_dir).expanduser().resolve()
    public_root = (
        Path(web_public_dir).expanduser().resolve()
        if web_public_dir
        else sdir.parent.parent
    )
    issues: list[str] = []
    warnings: list[str] = []
    stats: dict[str, int] = {"audio_checked": 0, "kanji_blocks_checked": 0}

    def check_audio_ref(label: str, audio_url: str | None, line: Any = None) -> None:
        if not audio_url:
            lid = line if isinstance(line, str) and line else None
            issues.append(Diag(f"[Missing audioUrl] {label}", code="missing-audio", path=label, line=lid,
                               fix={"tool": "lesson_voice", "lines": [lid]} if lid else None))
            return
        fp = public_root / audio_url.lstrip("/")
        if not fp.exists() or fp.stat().st_size < 500:
            issues.append(f"[Missing/Empty Audio] {label}: {audio_url}")
        else:
            stats["audio_checked"] += 1

    story_json = sdir / "story.json"
    dictation_json = sdir / "dictation.json"
    choukai_json = sdir / "choukai.json"
    dokkai_json = sdir / "dokkai.json"
    gengo_json = sdir / "gengo.json"
    standalone_html = sdir / "index.html"

    index_file = sdir.parent / "index.json"
    catalog_entry: dict[str, Any] | None = None
    if index_file.exists():
        for entry in json.loads(index_file.read_text(encoding="utf-8")).get("stories", []):
            if entry.get("id") == sdir.name:
                catalog_entry = entry

    data = _read_story(story_json, issues) if story_json.exists() else None
    if data is not None:
        _check_schema(data, warnings)
        _check_story_assets(data, sdir, public_root, catalog_entry, issues, stats, warnings)
        _check_voice_credits(data, issues)
        voices = data.get("voices", {})
        for line, default_id in iter_story_lines(data):
            _check_tts_hash(f"story/{line.get('id') or default_id}", line, story_line_spec(line, voices), issues, stats)
            _check_reading_words(f"story/{line.get('id') or default_id}", line, issues)
            _check_heard_reading(f"story/{line.get('id') or default_id}", line, warnings)
        for sc in data.get("scenes", []):
            for ln in sc.get("lines", []):
                stats["kanji_blocks_checked"] += 1
                _check_ruby_segments(f"{sc['id']}/{ln['id']}", ln.get("jaRuby", []), issues)
                check_audio_ref(f"{sc['id']}/{ln['id']}", ln.get("audioUrl"), ln.get("id"))
            # a voiced reaction when the player taps someone (people `onTap.line`)
            for pid, pd in (sc.get("people") or {}).items():
                ln = (pd.get("onTap") or {}).get("line") if isinstance(pd, dict) else None
                if isinstance(ln, dict):
                    stats["kanji_blocks_checked"] += 1
                    _check_ruby_segments(f"{sc['id']}/tap:{pid}", ln.get("jaRuby", []), issues)
                    check_audio_ref(f"{sc['id']}/tap:{pid}{_line_id(ln)}", ln.get("audioUrl"), ln.get("id"))
            inter = sc.get("interaction")
            if isinstance(inter, dict):
                extra = [("done", inter.get("doneLine"))] + [
                    (f"done{i + 1}", ln) for i, ln in enumerate(inter.get("doneLines") or [])
                ] + [
                    (f"spot{i}", sp.get("line")) for i, sp in enumerate(inter.get("spots") or [])
                ] + [
                    (f"item{i}", it.get("line")) for i, it in enumerate(inter.get("items") or []) if isinstance(it, dict)
                ] + [
                    (f"step{i + 1}", ln) for i, ln in enumerate(inter.get("stepLines") or [])
                ]
                for tag, ln in extra:
                    if isinstance(ln, dict):
                        stats["kanji_blocks_checked"] += 1
                        _check_ruby_segments(f"{sc['id']}/{tag}", ln.get("jaRuby", []), issues)
                        check_audio_ref(f"{sc['id']}/{tag}{_line_id(ln)}", ln.get("audioUrl"), ln.get("id"))
                texts = [it.get("label") for it in inter.get("items") or []]
                texts += [sp.get("label") for sp in inter.get("spots") or []]
                texts += [(inter.get("hold") or {}).get("label")]
                texts += [(inter.get(k) or {}).get("label") for k in ("slide", "turn", "pump")]
                for i, txt in enumerate(x for x in texts if x):
                    _check_ruby_segments(f"{sc['id']}/interaction.label[{i}]", txt, issues)
                for key, grp in (("items", inter.get("items") or []), ("spots", inter.get("spots") or [])):
                    for it in grp:
                        ref = it.get("item")
                        if ref and ref not in ((data.get("assets") or {}).get("items") or {}):
                            issues.append(f"[Missing Item] {sc['id']}/{key}: '{ref}' is not in assets.items")
                itype = inter.get("type")
                if itype not in ("drag", "tap", "hold", "slide", "turn", "pump"):
                    issues.append(f"[Bad Interaction] {sc['id']}: type '{itype}' (drag | tap | hold | slide | turn | pump)")
                elif itype in ("slide", "turn", "hold", "pump") and not isinstance(inter.get(itype), dict):
                    issues.append(f"[Bad Interaction] {sc['id']}: a '{itype}' interaction needs its `{itype}` spec")
                sl = inter.get("slide") or {}
                if sl.get("reveal") and str(sl["reveal"]).removeprefix("bg:") not in ((data.get("assets") or {}).get("backgrounds") or {}):
                    issues.append(f"[Missing Asset] {sc['id']}/slide: reveal '{sl['reveal']}' is not in assets.backgrounds")
                if sl and sl.get("from") == sl.get("to"):
                    issues.append(f"[Bad Interaction] {sc['id']}/slide: `from` and `to` are the same point")
                tn = inter.get("turn") or {}
                if tn and (tn.get("from") == tn.get("to") or not tn.get("r")):
                    issues.append(f"[Bad Interaction] {sc['id']}/turn: needs a radius `r` and `from` != `to`")
                pm = inter.get("pump") or {}
                if pm:
                    n = pm.get("count")
                    if not isinstance(n, int) or not 1 <= n <= 24 or not pm.get("r"):
                        issues.append(f"[Bad Interaction] {sc['id']}/pump: needs a radius `r` and a whole `count` of beats (1-24)")
                    if pm.get("beatSec") is not None and not 0.3 <= float(pm["beatSec"]) <= 3:
                        issues.append(f"[Bad Interaction] {sc['id']}/pump: `beatSec` {pm['beatSec']} is not a playable rhythm (0.3-3 s)")
                    if pm.get("sfx") and pm["sfx"] not in VIBE_SFX:
                        issues.append(f"[Bad Interaction] {sc['id']}/pump: sfx '{pm['sfx']}' (use one of {sorted(VIBE_SFX)})")
                # a press grabs the LAST unplaced item within 18 px of it (pickDragItem, cinemaUi.ts): with another
                # target the wrong item is dropped and the scene never ends; with the same target a player is fine
                # but autoplay (export, CI) presses each home once and leaves the item underneath behind
                drag = [it for it in inter.get("items") or [] if isinstance(it.get("from"), list) and isinstance(it.get("to"), list)]
                # items of one `pool` are interchangeable (any of them fills the next free slot), so a pile is fine
                for i, a in enumerate(drag):
                    for b in drag[i + 1:]:
                        if a.get("pool") is not None and a.get("pool") == b.get("pool"):
                            continue
                        if float(np.hypot(a["from"][0] - b["from"][0], a["from"][1] - b["from"][1])) <= 18:
                            free = _free_drag_spot(b, [it for it in drag if it is not b])
                            issues.append(Diag(
                                f"[Drag Clash] {sc['id']}: '{a.get('id')}' at {a['from']} is under '{b.get('id')}' at {b['from']} "
                                "(< 18 px): pressing it picks up the other item; keep drag items > 18 px apart",
                                path=f"{sc['id']}/interaction/items/{b.get('id')}",
                                fix={"op": "set_game_item", "scene": sc["id"], "item": b["id"], "from": free}
                                if free and isinstance(b.get("id"), str) else None))
                hold_item = (inter.get("hold") or {}).get("item")
                if hold_item and hold_item not in ((data.get("assets") or {}).get("items") or {}):
                    issues.append(f"[Missing Item] {sc['id']}/hold: '{hold_item}' is not in assets.items")
            for i, lab in enumerate(sc.get("labels") or []):
                _check_ruby_segments(f"{sc['id']}/labels[{i}]", lab.get("text", ""), issues)
            if sc.get("summary"):
                _check_ruby_segments(f"{sc['id']}/summary", sc["summary"], issues)
            # drawn as plain text (no ruby renderer): {kanji|kana} would show its braces
            stamp = sc.get("stamp")
            tc = sc.get("titleCard") or {}
            for where, txt in (("stamp", stamp.get("text") if isinstance(stamp, dict) else stamp),
                               ("titleCard.subtitle", tc.get("subtitle")), ("titleCard.credit", tc.get("credit"))):
                if isinstance(txt, str) and re.search(r"\{[^{}|]+\|[^{}]+\}", txt):
                    issues.append(Diag(f"[Raw Ruby] {sc['id']}/{where}: '{txt}' is drawn as plain text, the braces would show",
                                       path=f"{sc['id']}/{where}", fix=_plain_text_fix(sc, where, braced_to_plain(txt))))
            if (sc.get("titleCard") or {}).get("title"):
                _check_ruby_segments(f"{sc['id']}/titleCard", sc["titleCard"]["title"], issues)
            mg = sc.get("minigame")
            if isinstance(mg, dict):
                for ch in mg.get("choices", []):
                    if ch.get("labelRuby"):
                        _check_ruby_segments(f"{sc['id']}/{ch['id']}.label", ch["labelRuby"], issues)
                    rl = ch.get("responseLine")
                    if isinstance(rl, dict):
                        _check_ruby_segments(f"{sc['id']}/{ch['id']}.resp", rl.get("jaRuby", []), issues)
                        check_audio_ref(f"{sc['id']}/{ch['id']}.resp", rl.get("audioUrl"), rl.get("id"))

        # direction kit (web/src/engine/direction/): preset, shots, transitions + the cinematography lints
        d_issues, d_warnings = direction_issues(data)
        issues += d_issues
        warnings += d_warnings

        # vibe kit (web/src/engine/cinemaVibe.ts + web/src/audio/themes.ts)
        for line, default_id in iter_story_lines(data):
            lid = line.get("id", default_id)
            # jaPlain is the text of jaRuby, with a ttsText too: VOICEVOX reads jaPlain (without a ttsText) and the
            # dictation grades against it — a jaRuby edited alone keeps the old words there (and in the clip + ttsHash)
            jr, jp = line.get("jaRuby"), line.get("jaPlain")
            if isinstance(jr, str) and isinstance(jp, str):
                if re.sub(r"[\s\u3000]", "", braced_to_plain(jr)) != re.sub(r"[\s\u3000]", "", jp):
                    why = ("the dictation grades jaPlain, and ttsFor follows the words" if line.get("ttsText")
                           else "the voice reads jaPlain")
                    issues.append(f"[Plain Mismatch] {lid}: jaPlain '{jp}' is not the text of jaRuby '{braced_to_plain(jr)}' "
                                  f"({why}: change both, then regenerate the audio)")
            if line.get("emote") and line["emote"] not in VIBE_EMOTES:
                issues.append(f"[Unknown Emote] {lid}: '{line['emote']}' (use one of {sorted(VIBE_EMOTES)})")
            if line.get("action") and line["action"] not in VIBE_ACTIONS:
                issues.append(f"[Unknown Action] {lid}: '{line['action']}' (use one of {sorted(VIBE_ACTIONS)})")
            if line.get("actionSide") and line["actionSide"] not in ("left", "right"):
                issues.append(f"[Unknown Side] {lid}/actionSide: '{line['actionSide']}' (use 'left' or 'right')")
            if line.get("camera") and line["camera"] not in VIBE_CAMERAS:
                issues.append(f"[Unknown Camera] {lid}: '{line['camera']}' (use one of {sorted(VIBE_CAMERAS)})")
            if line.get("sfx") and line["sfx"] not in VIBE_SFX | {"none"}:
                issues.append(f"[Unknown SFX] {lid}: '{line['sfx']}' (use one of {sorted(VIBE_SFX)} or 'none')")
            telop = line.get("telop")
            if telop:
                text = telop if isinstance(telop, str) else telop.get("text", "")
                _check_ruby_segments(f"{lid}/telop", text, issues)
            assets_map = data.get("assets") or {}
            actor_keys = (
                set((assets_map.get("portraits") or {}).keys())
                | set((assets_map.get("sprites") or {}).keys())
                | set((assets_map.get("rigs") or {}).keys())
            )
            for side, key in (line.get("castPortrait") or {}).items():
                if side not in ("left", "right"):
                    issues.append(f"[Unknown Side] {lid}/castPortrait: '{side}' (use 'left' or 'right')")
                elif key not in actor_keys:
                    issues.append(f"[Missing Portrait] {lid}/castPortrait.{side}: '{key}' is not in assets.portraits/sprites/rigs")
            if line.get("bgm") and line["bgm"] not in VIBE_BGM:
                warnings.append(f"[Unknown BGM] {lid}: '{line['bgm']}' falls back to the koto loop ('calm')")
            for side in line.get("castExit") or []:
                if side not in ("left", "right"):
                    issues.append(f"[Unknown Side] {lid}/castExit: '{side}' (use 'left' or 'right')")
        # the series mascot: kind, wardrobe, tips
        def _check_wear(where: str, wear: Any) -> None:
            for slot, item in (wear or {}).items():
                if slot == "shell":
                    if item not in MASCOT_SHELLS:
                        issues.append(f"[Mascot] {where}: shell '{item}' (use one of {sorted(MASCOT_SHELLS)})")
                elif slot not in ("head", "face", "neck"):
                    issues.append(f"[Mascot] {where}: wear slot '{slot}' (head, face, neck, shell)")
                elif item not in MASCOT_WEAR:
                    issues.append(f"[Mascot] {where}: wear '{item}' (use one of {sorted(MASCOT_WEAR)})")

        known_procedural = PROCEDURAL_MASCOTS | shared_guest_keys() | set(((data.get("mascotCast") or {}).get("guests") or {}).keys())
        # a typo in an action used to play `idle` without a word: every mascot action must exist somewhere
        mascot_actions = known_mascot_actions(data.get("mascotMotions"))
        issues.extend(story_mascot_pack_issues(data.get("mascotCast"), data.get("mascotMotions"), mascot_actions))

        def _check_mascot_action(where: str, action: Any, *, person: bool) -> None:
            if not action:
                return
            ok = action in mascot_actions or (person and action in PERSON_POSES)
            if not ok:
                near = sorted(a for a in mascot_actions if a.split(".")[0][:3] == str(action)[:3])[:6]
                issues.append(f"[Mascot Action] {where}: '{action}' is not a mascot action (code actions, "
                              f"labs/mascot-motion/motions.json or story.mascotMotions){'; close: ' + ', '.join(near) if near else ''}")

        mascot = data.get("mascot")
        if mascot is not None:
            if mascot.get("kind") != "stackchan":
                issues.append(f"[Mascot] kind '{mascot.get('kind')}' (only 'stackchan')")
            _check_wear("mascot", mascot.get("wear"))
        for sc in data.get("scenes", []):
            sid = sc.get("id", "?")
            n_lines = len(sc.get("lines") or [])
            if sc.get("tips") and mascot is None:
                issues.append(f"[Mascot] {sid}: scene tips need a story `mascot`")
            for ti, tp in enumerate(sc.get("tips") or []):
                after = tp.get("after", -1)
                if not isinstance(after, int) or not -1 <= after < n_lines:
                    issues.append(f"[Mascot] {sid}/tips[{ti}]: after {after} (lines are 0..{n_lines - 1}, -1 = first)")
                if tp.get("who") and tp["who"] not in (sc.get("people") or {}):
                    issues.append(f"[Mascot] {sid}/tips[{ti}]: who '{tp['who']}' is not in scene.people")
                if tp.get("mood") and tp["mood"] not in MASCOT_MOODS:
                    issues.append(f"[Mascot] {sid}/tips[{ti}]: mood '{tp['mood']}' (use one of {sorted(MASCOT_MOODS)})")
                _check_ruby_segments(f"{sid}/tips[{ti}].text", tp.get("text", ""), issues)
                if tp.get("ja"):
                    _check_ruby_segments(f"{sid}/tips[{ti}].ja", tp["ja"], issues)
            for pid, pdef in (sc.get("people") or {}).items():
                if pdef.get("kind") == "stackchan":
                    _check_wear(f"{sid}/{pid}", pdef.get("wear"))
                elif str(pdef.get("kind", "")).startswith("mascot:"):
                    if pdef.get("costume") and pdef["costume"] not in MASCOT_COSTUMES:
                        issues.append(f"[Mascot] {sid}/{pid}: costume '{pdef['costume']}' (use one of {sorted(MASCOT_COSTUMES)})")
                    _check_mascot_action(f"{sid}/{pid}.pose", pdef.get("pose"), person=True)
                    tap = pdef.get("onTap") or {}
                    for fld in ("do", "over"):
                        _check_mascot_action(f"{sid}/{pid}.onTap.{fld}", tap.get(fld), person=True)
                    for ci, cue in enumerate(sc.get("cues") or []):
                        for mv in cue.get("people") or []:
                            if mv.get("who") == pid:
                                for fld in ("do", "pose", "then", "over"):
                                    if fld == "then" and mv.get(fld) == "exit":
                                        continue
                                    _check_mascot_action(f"{sid}/cues[{ci}] {pid}.{fld}", mv.get(fld), person=True)
            for side, actor in (sc.get("cast") or {}).items():
                if isinstance(actor, dict) and actor.get("mascot"):
                    m_kind = actor["mascot"]
                    if m_kind == "stackchan":
                        _check_wear(f"{sid}/cast.{side}", actor.get("wear"))
                    elif m_kind not in known_procedural:
                        issues.append(f"[Mascot] {sid}/cast.{side}: mascot '{m_kind}' (use 'stackchan' or {sorted(known_procedural)})")
                    elif actor.get("costume") and actor["costume"] not in MASCOT_COSTUMES:
                        issues.append(f"[Mascot] {sid}/cast.{side}: costume '{actor['costume']}' (use one of {sorted(MASCOT_COSTUMES)})")
                    if m_kind != "stackchan":
                        _check_mascot_action(f"{sid}/cast.{side}.mascotAction", actor.get("mascotAction"), person=False)
        for side, actor in (data.get("cast") or {}).items():
            if isinstance(actor, dict) and actor.get("mascot"):
                m_kind = actor["mascot"]
                if m_kind == "stackchan":
                    _check_wear(f"cast.{side}", actor.get("wear"))
                elif m_kind not in known_procedural:
                    issues.append(f"[Mascot] cast.{side}: mascot '{m_kind}' (use 'stackchan' or {sorted(known_procedural)})")
                elif actor.get("costume") and actor["costume"] not in MASCOT_COSTUMES:
                    issues.append(f"[Mascot] cast.{side}: costume '{actor['costume']}' (use one of {sorted(MASCOT_COSTUMES)})")
                if m_kind != "stackchan":
                    _check_mascot_action(f"cast.{side}.mascotAction", actor.get("mascotAction"), person=False)
        for line, default_id in iter_story_lines(data):
            if line.get("mascotMood") and line["mascotMood"] not in MASCOT_MOODS:
                issues.append(f"[Mascot] {line.get('id', default_id)}: mascotMood '{line['mascotMood']}'")

        # cast (story-wide and per scene): portraits/sprites/rigs must exist
        if data.get("engine") == "cinema":
            assets_map = data.get("assets") or {}
            actor_keys = (
                set((assets_map.get("portraits") or {}).keys())
                | set((assets_map.get("sprites") or {}).keys())
                | set((assets_map.get("rigs") or {}).keys())
            )
            casts = [("cast", data.get("cast") or {})] + [
                (f"{sc.get('id', '?')}/cast", sc.get("cast") or {}) for sc in data.get("scenes", [])
            ]
            for where, cast in casts:
                for side, actor in cast.items():
                    if side not in ("left", "right"):
                        issues.append(f"[Unknown Side] {where}: '{side}' (use 'left' or 'right')")
                    elif isinstance(actor, dict) and actor.get("portrait") and actor["portrait"] not in actor_keys:
                        issues.append(f"[Missing Portrait] {where}.{side}: '{actor['portrait']}' is not in assets.portraits/sprites/rigs")
        # style consistency: painted pixel backgrounds and code-drawn (proc:) backdrops look like
        # two different worlds in one video, so mixing them is flagged
        if data.get("engine") == "cinema":
            refs: list[tuple[str, str]] = []
            for sc in data.get("scenes", []):
                if sc.get("backdrop"):
                    refs.append((sc.get("id", "?"), sc["backdrop"]))
                for ch in (sc.get("minigame") or {}).get("choices", []) or []:
                    if ch.get("backdrop"):
                        refs.append((f"{sc.get('id', '?')}/{ch.get('id', '?')}", ch["backdrop"]))
            painted = [r for r in refs if r[1].startswith("bg:")]
            coded = [r for r in refs if r[1].startswith(("proc:", "set:"))]
            if painted and coded and not (data.get("look") or {}).get("allowMixedBackdrops"):
                warnings.append(
                    "[Style Mix] painted backgrounds (" + ", ".join(sorted({r[1] for r in painted})) + ") and code-drawn "
                    "backdrops (" + ", ".join(f"{sid}: {ref}" for sid, ref in coded) + ") in one story; replace the proc: "
                    "scenes with pixel backgrounds from the same art source (see art-src/<story>/PROMPTS.md)"
                )

        # route C motion layers (web/src/engine/sceneMotion.ts)
        items = (data.get("assets") or {}).get("items") or {}
        backgrounds = (data.get("assets") or {}).get("backgrounds") or {}

        def check_motion(where_prefix: str, fxs: list[dict[str, Any]], painted: bool) -> None:
            for i, fx in enumerate(fxs or []):
                where = f"{where_prefix}[{i}]"
                kind = fx.get("type")
                if kind not in MOTION_TYPES:
                    issues.append(f"[Unknown Motion] {where}: '{kind}' (use one of {sorted(MOTION_TYPES)})")
                    continue
                rects = list(fx.get("rects") or []) + ([fx["rect"]] if fx.get("rect") else []) + list(fx.get("front") or [])
                for r in rects:
                    if len(r) != 4 or r[2] <= 0 or r[3] <= 0 or r[0] < 0 or r[1] < 0 or r[0] + r[2] > 320 or r[1] + r[3] > 200:
                        issues.append(f"[Bad Motion Rect] {where}: {r} must lie inside the 320x200 frame")
                if kind == "mover" and fx.get("item") not in items:
                    issues.append(f"[Missing Asset] {where}: mover item '{fx.get('item')}' is not in assets.items")
                if kind in ("scroll", "mover") and not painted:
                    warnings.append(f"[Motion Needs Painting] {where}: '{kind}' samples the painted bg: backdrop")

        # route B: people + cues (web/src/engine/people.ts, cues.ts) and code-drawn set: backdrops
        for sc in data.get("scenes", []):
            people = sc.get("people") or {}
            sprite_meta: dict[str, dict[str, Any]] = {}
            for pid, pdef in people.items():
                kind = str(pdef.get("kind", ""))
                if kind.startswith("mascot:"):
                    m_key = kind[7:]
                    if m_key not in known_procedural:
                        issues.append(f"[Unknown Mascot] {sc.get('id')}/{pid}: mascot '{m_key}' (use {sorted(known_procedural)})")
                elif kind not in PERSON_KINDS and not kind.startswith("sprite:"):
                    issues.append(f"[Unknown Person] {sc.get('id')}/{pid}: kind '{kind}' (use {sorted(PERSON_KINDS)}, mascot:<key>, or sprite:<key>)")
                sprite_url = ((data.get("assets") or {}).get("sprites") or {}).get(kind[7:]) if kind.startswith("sprite:") else None
                if kind.startswith("sprite:") and not sprite_url:
                    issues.append(f"[Missing Asset] {sc.get('id')}/{pid}: sprite '{kind[7:]}' is not in assets.sprites")
                if sprite_url:
                    meta_fp = public_root / str(sprite_url).lstrip("/")
                    meta_json = json.loads(meta_fp.read_text(encoding="utf-8")) if meta_fp.exists() else {}
                    clips = meta_json.get("clips", {})
                    sprite_meta[pid] = meta_json
                    walks = any(
                        mv.get("who") == pid and mv.get("walkTo") is not None
                        for cue in sc.get("cues") or [] for mv in cue.get("people") or []
                    ) or pdef.get("pose") in ("walk", "run")
                    if "idle" not in clips:
                        warnings.append(f"[Sprite Clips] {sc.get('id')}/{pid}: '{kind[7:]}' has no 'idle' clip (standing still)")
                    if walks and "walk" not in clips:
                        warnings.append(f"[Sprite Clips] {sc.get('id')}/{pid}: walks but '{kind[7:]}' has no 'walk' clip")
                    elif walks and not (clips.get("walk") or {}).get("stridePx"):
                        warnings.append(
                            f"[Foot Slide] {sc.get('id')}/{pid}: the 'walk' clip of '{kind[7:]}' has no stridePx "
                            "(px per cycle), so frames follow time and the feet slide"
                        )
            # key poses: a cue / drive pose must exist in the person's sheet
            sc_inter = sc.get("interaction") or {}
            builtin_poses = {"stand", "walk", "sit", "run", "jump", "wave"}
            for cue in sc.get("cues") or []:
                for mv in cue.get("people") or []:
                    meta_json = sprite_meta.get(str(mv.get("who")))
                    pose = mv.get("pose") or mv.get("then")
                    if meta_json and pose and pose not in builtin_poses | {"exit"} and pose not in meta_json.get("clips", {}):
                        issues.append(f"[Unknown Pose] {sc.get('id')}/{mv.get('who')}: '{pose}' is not a clip of its sheet")
            drive = sc_inter.get("drive")
            if drive:
                who = str(drive.get("who", ""))
                meta_json = sprite_meta.get(who)
                if who not in people or not str(people[who].get("kind", "")).startswith("sprite:"):
                    issues.append(f"[Bad Drive] {sc.get('id')}: drive.who '{who}' must be a sprite person of scene.people")
                elif meta_json and drive.get("pose") not in (meta_json.get("poses") or {}) and \
                        f"{drive.get('pose')}_loop" not in meta_json.get("clips", {}):
                    issues.append(f"[Bad Drive] {sc.get('id')}: pose '{drive.get('pose')}' is not a key pose of '{who}'")
                if drive.get("by") not in ("holding", "progress", "step"):
                    issues.append(f"[Bad Drive] {sc.get('id')}: drive.by must be 'holding', 'progress' or 'step'")
            if any(side not in ("left", "right") for side in sc_inter.get("actors") or []):
                issues.append(f"[Bad Actors] {sc.get('id')}: interaction.actors takes 'left' / 'right'")
            # the same character twice: a bust portrait on stage AND its walking / posing sprite in the shot
            if people and data.get("engine") == "cinema":
                kind_of = str(sc.get("type", ""))
                default_sides = [] if kind_of == "cinema_intro" else ["left"] if kind_of == "cinema_outro" else ["left", "right"]
                sides = sc.get("actors", default_sides)
                cast = {**(data.get("cast") or {}), **(sc.get("cast") or {})}
                for pid, pdef in people.items():
                    kind = str(pdef.get("kind", ""))
                    if not kind.startswith("sprite:"):
                        continue
                    # a person shown only while the player acts shares the stage with interaction.actors;
                    # a hidden person shown by cues that all cut (`actors`) shares it with those cuts
                    shown_by = [cue for cue in sc.get("cues") or [] for mv in cue.get("people") or []
                                if mv.get("who") == pid and (mv.get("show") or mv.get("walkTo") is not None)]
                    if pdef.get("onlyWhileInteract") and sc_inter:
                        shared = sc_inter.get("actors", sides)
                    elif pdef.get("hidden") and shown_by and all("actors" in cue for cue in shown_by):
                        shared = sorted({side for cue in shown_by for side in cue["actors"]})
                    else:
                        shared = sides
                    names = {side: {str(cast[side].get("voice", "")), str(cast[side].get("portrait", ""))} - {""}
                             for side in shared if isinstance(cast.get(side), dict)}
                    stem = kind[7:].removesuffix("_walk").removesuffix("_poses")
                    for side, ids in names.items():
                        if stem in ids or pid in ids or any(i.startswith(stem + "_") for i in ids):
                            warnings.append(
                                f"[Double Character] {sc.get('id')}: '{pid}' walks in the shot while the {side} portrait "
                                f"is the same character; set `actors` without '{side}' (use `emoteWho` for the reactions)"
                            )
            n_lines = len(sc.get("lines") or [])
            inter = sc.get("interaction") or {}
            n_done = (1 if inter.get("doneLine") else 0) + len(inter.get("doneLines") or [])
            for ci, cue in enumerate(sc.get("cues") or []):
                where = f"{sc.get('id')}/cues[{ci}]"
                unknown = sorted(set(cue) - CUE_KEYS)
                if unknown:
                    issues.append(f"[Bad Cue] {where}: unknown keys {unknown} (the engine ignores them; "
                                  "anchors: at | line | doneLine | done | choice | spot | step, effects: set | people | backdrop | actors)")
                if "line" in cue and not 0 <= int(cue["line"]) < n_lines:
                    issues.append(f"[Bad Cue] {where}: line {cue['line']} does not exist ({n_lines} lines)")
                if "doneLine" in cue and not 0 <= int(cue["doneLine"]) < n_done:
                    issues.append(f"[Bad Cue] {where}: doneLine {cue['doneLine']} does not exist ({n_done} done-lines)")
                if cue.get("done") and not inter:
                    issues.append(f"[Bad Cue] {where}: 'done' needs a scene interaction")
                if "spot" in cue and cue["spot"] not in {sp.get("id") for sp in inter.get("spots") or []}:
                    issues.append(f"[Bad Cue] {where}: spot '{cue['spot']}' is not a tap spot of this scene")
                if "choice" in cue and cue["choice"] not in {ch.get("id") for ch in (sc.get("minigame") or {}).get("choices") or []}:
                    issues.append(f"[Bad Cue] {where}: choice '{cue['choice']}' is not a choice of this scene")
                if any(side not in ("left", "right") for side in cue.get("actors") or []):
                    issues.append(f"[Bad Actors] {where}: cue actors take 'left' / 'right'")
                for mv in cue.get("people") or []:
                    if mv.get("who") not in people:
                        issues.append(f"[Bad Cue] {where}: person '{mv.get('who')}' is not in scene.people")
                    if mv.get("costume") and mv["costume"] not in MASCOT_COSTUMES:
                        issues.append(f"[Mascot] {where}: costume '{mv['costume']}' (use one of {sorted(MASCOT_COSTUMES)})")
            for item in inter.get("items") or []:
                if item.get("person") and item["person"] not in people:
                    issues.append(f"[Bad Interaction] {sc.get('id')}: drag person '{item['person']}' is not in scene.people")
            spoken = [*(sc.get("lines") or []), *(inter.get("doneLines") or []), *([inter["doneLine"]] if inter.get("doneLine") else []),
                      *[sp["line"] for sp in inter.get("spots") or [] if sp.get("line")],
                      *[it["line"] for it in inter.get("items") or [] if isinstance(it, dict) and isinstance(it.get("line"), dict)],
                      *[ln for ln in inter.get("stepLines") or [] if isinstance(ln, dict)],
                      *[pd["onTap"]["line"] for pd in people.values() if isinstance(pd, dict) and isinstance((pd.get("onTap") or {}).get("line"), dict)],
                      *[ch["responseLine"] for ch in (sc.get("minigame") or {}).get("choices") or [] if ch.get("responseLine")]]
            for ln in spoken:
                th = ln.get("thought") if isinstance(ln.get("thought"), dict) else None
                for pic in (th or {}).get("images") or []:
                    if pic.get("item") and pic["item"] not in ((data.get("assets") or {}).get("items") or {}):
                        issues.append(f"[Bad Thought] {sc.get('id')}/{ln.get('id')}: item '{pic['item']}' is not in assets.items")
                    if pic.get("sprite") and pic["sprite"] not in ((data.get("assets") or {}).get("sprites") or {}):
                        issues.append(f"[Bad Thought] {sc.get('id')}/{ln.get('id')}: sprite '{pic['sprite']}' is not in assets.sprites")
                if th and th.get("who") and th["who"] not in people:
                    issues.append(f"[Bad Thought] {sc.get('id')}/{ln.get('id')}: who '{th['who']}' is not in scene.people")
                if ln.get("emoteWho") and ln["emoteWho"] not in people:
                    issues.append(f"[Bad Cue] {sc.get('id')}/{ln.get('id')}: emoteWho '{ln['emoteWho']}' is not in scene.people")
                _check_sung_line(f"{sc.get('id')}/{ln.get('id')}", ln, people, issues)
            bd = str(sc.get("backdrop", ""))
            if bd.startswith("set:") and bd[4:] not in PROC_SETS:
                issues.append(f"[Unknown Set] {sc.get('id')}: '{bd}' (known: {sorted(PROC_SETS)})")

        for key, fxs in (data.get("backdropMotion") or {}).items():
            if key not in backgrounds:
                issues.append(f"[Bad Backdrop Motion] '{key}' is not in assets.backgrounds")
            check_motion(f"backdropMotion.{key}", fxs, True)
        def interaction_steps(sc: dict[str, Any]) -> int:
            inter = sc.get("interaction") or {}
            kind = inter.get("type")
            if kind == "drag":
                return len(inter.get("items") or [])
            if kind == "tap":
                return len(inter.get("spots") or [])
            if kind == "pump":
                return int((inter.get("pump") or {}).get("count") or 0)
            return 1 if kind else 0

        for sc in data.get("scenes", []):
            sid = sc.get("id")
            check_motion(f"{sid}/motion", sc.get("motion") or [], str(sc.get("backdrop", "")).startswith("bg:"))
            for name in [sc.get("overlay"), *(sc.get("overlays") or [])]:
                if name and name not in OVERLAY_NAMES:
                    issues.append(f"[Unknown Overlay] {sid}: '{name}' (use one of {sorted(OVERLAY_NAMES)})")
            # anchors on interaction steps (cue `step`, a layer's startOn / endOn): the scene must have them
            n_steps = interaction_steps(sc)
            anchors = [(f"cues[{i}]", c) for i, c in enumerate(sc.get("cues") or [])]
            for i, fx in enumerate(sc.get("motion") or []):
                anchors += [(f"motion[{i}].{k}", fx[k]) for k in ("startOn", "endOn") if isinstance(fx.get(k), dict)]
                if fx.get("follow") and fx["follow"] not in (sc.get("people") or {}):
                    issues.append(f"[Bad Motion] {sid}/motion[{i}]: follows '{fx['follow']}', who is not in this scene's people")
            for where, anchor in anchors:
                step = anchor.get("step")
                if step is not None and not (isinstance(step, int) and 1 <= step <= n_steps):
                    issues.append(f"[Bad Anchor] {sid}/{where}: step {step}, but the interaction has {n_steps} step(s)")

        for sc in data.get("scenes", []):
            if sc.get("light") and sc["light"] not in VIBE_LIGHTS:
                issues.append(f"[Unknown Light] {sc.get('id')}: '{sc['light']}' (use one of {sorted(VIBE_LIGHTS)})")
            if sc.get("bgm") and sc["bgm"] not in VIBE_BGM:
                warnings.append(f"[Unknown BGM] {sc.get('id')}: '{sc['bgm']}' falls back to the koto loop ('calm')")
            # the vertical (9:16) window, stage px (web/src/engine/portrait.ts)
            if "portrait" in sc:
                pw = sc["portrait"]
                limits = {"x": (0, 320), "w": (80, 320), "y": (0, 200)}
                if not isinstance(pw, dict) or set(pw) - set(limits):
                    issues.append(f"[Portrait] {sc.get('id')}: portrait is {{x?, w?, y?}} (stage px), not {json.dumps(pw, ensure_ascii=False)}")
                else:
                    for k, (lo, hi) in limits.items():
                        v = pw.get(k)
                        if v is not None and not (isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi):
                            issues.append(f"[Portrait] {sc.get('id')}: portrait.{k} {v!r} is not a number in {lo}…{hi}")

        card = data.get("characterCard") or {}
        card_issues: list[str] = []
        for key in ("nameJa", "subtitle"):
            if card.get(key):
                _check_ruby_segments(f"characterCard.{key}", card[key], card_issues)
        for i, fact in enumerate(card.get("facts") or []):
            _check_ruby_segments(f"characterCard.facts[{i}]", fact.get("value", ""), card_issues)
        # strict for stories that opt into the v2 quality gate, a warning for legacy cards
        (issues if data.get("artQuality") else warnings).extend(card_issues)

        reading = data.get("reading", {})
        for sent in reading.get("sentences", []):
            stats["kanji_blocks_checked"] += 1
            _check_ruby_segments(f"reading/{sent['id']}", sent.get("jaRuby", []), issues)
            check_audio_ref(f"reading/{sent['id']}", sent.get("audioUrl"))
        for g in reading.get("grammar", []):
            if g.get("exampleRuby"):
                _check_ruby_segments(f"grammar/{g['id']}", g["exampleRuby"], issues)
        for q in reading.get("quiz", []):
            _check_ruby_segments(f"quiz/{q['id']}", q.get("questionJa", []), issues)
            opts = q.get("options", [])
            for oi, opt in enumerate(opts):
                _check_ruby_segments(f"quiz/{q['id']}/opt{oi}", opt.get("ja", []), issues)
            cidx = q.get("correctIndex", -1)
            if not (0 <= cidx < len(opts)):
                issues.append(f"[Invalid quiz correctIndex] {q['id']}: {cidx}")

        # reading page v2: chapters + tappable vocab
        sent_ids = {sent.get("id") for sent in reading.get("sentences", [])}
        scene_ids = {sc.get("id") for sc in data.get("scenes", [])}
        for ch in reading.get("chapters", []) or []:
            cid = ch.get("id", "?")
            _check_ruby_segments(f"reading.chapter/{cid}", ch.get("title", ""), issues)
            unknown = [sid for sid in ch.get("sentenceIds", []) if sid not in sent_ids]
            if unknown or not ch.get("sentenceIds"):
                issues.append(f"[Bad Reading Chapter] {cid}: unknown/empty sentenceIds {unknown}")
            if ch.get("scene") and ch["scene"] not in scene_ids:
                issues.append(f"[Bad Reading Chapter] {cid}: unknown scene '{ch['scene']}'")
            if ch.get("image") and not (public_root / ch["image"].lstrip("/")).exists():
                issues.append(f"[Missing Asset] reading.chapter/{cid}: {ch['image']}")
        def _plain(ruby: Any) -> str:
            if isinstance(ruby, list):
                return "".join(str(seg.get("t", "")) for seg in ruby if isinstance(seg, dict))
            return braced_to_plain(str(ruby or ""))

        plain_text = "".join(_plain(sent.get("jaRuby")) for sent in reading.get("sentences", []))
        # words met in the animation count too: they stay reachable from the word list
        spoken = "".join(_plain(ln.get("jaRuby")) for ln, _ in iter_story_lines({"scenes": data.get("scenes", [])}))
        spoken += str(data.get("titleJa", "")) + "".join(
            _plain((sc.get("titleCard") or {}).get("title", "")) for sc in data.get("scenes", [])
        )
        # the reader v2 for every animated story: chapters linked to scenes, Hán Việt on kanji words
        vocab_ids = {v.get("id") for v in reading.get("vocab", [])}
        for sent in reading.get("sentences", []):
            dangling = [i for i in sent.get("highlightVocabIds") or [] if i not in vocab_ids]
            if dangling:
                issues.append(f"[Unknown Vocab] reading/{sent.get('id')}: highlightVocabIds {dangling} are not in reading.vocab")
        if data.get("engine") == "cinema" and reading.get("sentences") and not reading.get("chapters"):
            warnings.append(
                "[No Chapters] the reading page shows one long chapter: split reading.sentences into "
                "`chapters` (title, titleVi, sentenceIds, scene) so each has its picture and a 'watch again' link"
            )
        if data.get("engine") == "cinema":
            for v in reading.get("vocab", []):
                if not v.get("hanViet") and any(KANJI_RE.search(n) for n in vocab_needles(v)):
                    warnings.append(f"[No Hán Việt] {v.get('id')}: '{v.get('word')}' is written with kanji; add `hanViet`")
        for v in reading.get("vocab", []):
            needles = vocab_needles(v)
            if not any(n in plain_text or n in spoken for n in needles):
                warnings.append(f"[Vocab Not In Text] {v.get('id')}: '{v.get('word')}' appears neither in the reading nor in the dialogue (add `forms` or drop it)")

    if dictation_json.exists():
        ddata = json.loads(dictation_json.read_text(encoding="utf-8"))
        for it in ddata.get("items", []):
            stats["kanji_blocks_checked"] += 1
            _check_ruby_segments(f"dictation/{it['id']}", it.get("jaRuby", []), issues)
            check_audio_ref(f"dictation/{it['id']}", it.get("audioUrl"))

    if choukai_json.exists():
        cdata = json.loads(choukai_json.read_text(encoding="utf-8"))
        for q in cdata.get("questions", []):
            qid = q["id"]
            stats["kanji_blocks_checked"] += 1
            _check_ruby_segments(f"choukai/{qid}.prompt", q.get("promptJa", ""), issues)
            check_audio_ref(f"choukai/{qid}", q.get("audioUrl"))
            img_url = q.get("imageUrl")
            if img_url:
                img_fp = public_root / img_url.lstrip("/")
                if not img_fp.exists() or img_fp.stat().st_size < 500:
                    issues.append(f"[Missing/Empty Image] choukai/{qid}: {img_url}")
            opts = q.get("options", [])
            for oi, opt in enumerate(opts):
                if opt.get("ja"):
                    _check_ruby_segments(f"choukai/{qid}.opt{oi}", opt["ja"], issues)
            cidx = q.get("correctIndex", -1)
            if not (0 <= cidx < len(opts)):
                issues.append(f"[Invalid choukai correctIndex] {qid}: {cidx}")
            for li, ln in enumerate(q.get("script", [])):
                stats["kanji_blocks_checked"] += 1
                _check_ruby_segments(f"choukai/{qid}.script[{li}]", ln.get("ja", ""), issues)

    if dokkai_json.exists():
        dkdata = json.loads(dokkai_json.read_text(encoding="utf-8"))
        for p in dkdata.get("passages", []):
            pid = p["id"]
            stats["kanji_blocks_checked"] += 1
            _check_ruby_segments(f"dokkai/{pid}.titleJa", p.get("titleJa", ""), issues)
            if p.get("contextIntroJa"):
                _check_ruby_segments(f"dokkai/{pid}.contextIntroJa", p["contextIntroJa"], issues)
            for mi, meta in enumerate(p.get("headerMeta", [])):
                _check_ruby_segments(f"dokkai/{pid}.headerMeta[{mi}]", meta.get("valueJa", ""), issues)
            for fi, fline in enumerate(p.get("footerMeta", [])):
                _check_ruby_segments(f"dokkai/{pid}.footerMeta[{fi}]", fline, issues)
            for sent in p.get("sentences", []):
                stats["kanji_blocks_checked"] += 1
                _check_ruby_segments(f"dokkai/{pid}/{sent['id']}", sent.get("jaRuby", ""), issues)
                if sent.get("sectionTagJa"):
                    _check_ruby_segments(
                        f"dokkai/{pid}/{sent['id']}.sectionTag", sent["sectionTagJa"], issues
                    )
                check_audio_ref(f"dokkai/{pid}/{sent['id']}", sent.get("audioUrl"))
                _check_tts_hash(f"dokkai/{pid}/{sent['id']}", sent, dokkai_sentence_spec(sent, p), issues, stats)
            sim = p.get("conditionSimulator")
            if isinstance(sim, dict):
                for oi, opt in enumerate(sim.get("options", [])):
                    _check_ruby_segments(f"dokkai/{pid}.sim[{oi}]", opt.get("summaryJa", ""), issues)
            for tli, step in enumerate(p.get("timeline", [])):
                _check_ruby_segments(f"dokkai/{pid}.timeline[{tli}]", step.get("labelJa", ""), issues)
            for ti, tbl in enumerate(p.get("tables", [])):
                if tbl.get("captionJa"):
                    _check_ruby_segments(f"dokkai/{pid}.tbl[{ti}].caption", tbl["captionJa"], issues)
                for ci, col in enumerate(tbl.get("columns", [])):
                    _check_ruby_segments(f"dokkai/{pid}.tbl[{ti}].col[{ci}]", col, issues)
                for ri, row in enumerate(tbl.get("rows", [])):
                    for ci, cell in enumerate(row.get("cells", [])):
                        stats["kanji_blocks_checked"] += 1
                        _check_ruby_segments(
                            f"dokkai/{pid}.tbl[{ti}].row[{ri}].c[{ci}]", cell, issues
                        )
                for fi, flt in enumerate(tbl.get("filters", [])):
                    _check_ruby_segments(
                        f"dokkai/{pid}.tbl[{ti}].filter[{fi}]", flt.get("labelJa", ""), issues
                    )
                if tbl.get("footnoteJa"):
                    _check_ruby_segments(
                        f"dokkai/{pid}.tbl[{ti}].footnote", tbl["footnoteJa"], issues
                    )
            for q in p.get("questions", []):
                qid = q["id"]
                stats["kanji_blocks_checked"] += 1
                _check_ruby_segments(f"dokkai/{pid}/{qid}.q", q.get("questionJa", ""), issues)
                opts = q.get("options", [])
                for oi, opt in enumerate(opts):
                    _check_ruby_segments(f"dokkai/{pid}/{qid}.opt{oi}", opt.get("ja", ""), issues)
                cidx = q.get("correctIndex", -1)
                if not (0 <= cidx < len(opts)):
                    issues.append(f"[Invalid dokkai correctIndex] {pid}/{qid}: {cidx}")
            for g in p.get("grammar", []):
                if g.get("exampleRuby"):
                    _check_ruby_segments(f"dokkai/{pid}/grammar/{g['id']}", g["exampleRuby"], issues)

    if gengo_json.exists():
        gdata = json.loads(gengo_json.read_text(encoding="utf-8"))
        for p in gdata.get("passages", []):
            pid = p["id"]
            stats["kanji_blocks_checked"] += 1
            _check_ruby_segments(f"gengo/{pid}.intro", p.get("contextIntroJa", ""), issues)
            _check_ruby_segments(f"gengo/{pid}.title", p.get("titleJa", ""), issues)
            for pi, para in enumerate(p.get("paragraphs", [])):
                stats["kanji_blocks_checked"] += 1
                clean_para = re.sub(r"\[\[\d+\]\]", "", para)
                _check_ruby_segments(f"gengo/{pid}.para[{pi}]", clean_para, issues)
        for q in gdata.get("questions", []):
            qid = q["id"]
            stats["kanji_blocks_checked"] += 1
            clean_prompt = q.get("promptJa", "").replace("[[STAR_SLOTS]]", "")
            clean_prompt = re.sub(r"\[\[([^\]]+)\]\]", r"\1", clean_prompt)
            _check_ruby_segments(f"gengo/{qid}.prompt", clean_prompt, issues)
            opts = q.get("options", [])
            for oi, opt in enumerate(opts):
                raw_opt = opt.get("ja", "")
                if isinstance(raw_opt, str):
                    raw_opt = re.sub(r"\[\[([^\]]+)\]\]", r"\1", raw_opt)
                # For kanji_write (問題2), options intentionally test Kanji writing so we allow ruby or plain
                if q.get("kind") != "kanji_write":
                    _check_ruby_segments(f"gengo/{qid}.opt{oi}", raw_opt, issues)
            cidx = q.get("correctIndex", -1)
            if not (0 <= cidx < len(opts)):
                issues.append(f"[Invalid gengo correctIndex] {qid}: {cidx}")
            if q.get("kind") == "star_order":
                order = q.get("starOrder", [])
                star_pos = q.get("starSlotIndex", 2)
                if sorted(order) != [0, 1, 2, 3]:
                    issues.append(f"[Invalid starOrder] {qid}: {order}")
                elif order[star_pos] != cidx:
                    issues.append(
                        f"[Mismatch starOrder vs correctIndex] {qid}: order[{star_pos}]={order[star_pos]} != {cidx}"
                    )

    if standalone_html.exists():
        html = standalone_html.read_text(encoding="utf-8")
        manifest_path = sdir / "audio" / "manifest.json"
        if manifest_path.exists():
            man = json.loads(manifest_path.read_text(encoding="utf-8"))
            for section in ("lines", "paragraphs"):
                for k, v in man.get(section, {}).items():
                    fp = sdir / v["file"]
                    if not fp.exists() or fp.stat().st_size < 500:
                        issues.append(f"[Missing Standalone Audio] {section}/{v['file']}")
                    else:
                        stats["audio_checked"] += 1
                    if section == "lines" and "speedScale" in v:
                        spec = standalone_spec(k, int(v.get("speakerId", 13)), float(v["speedScale"]))
                        _check_tts_hash(f"standalone/{v['file']}", v, spec, issues, stats)
            voiced = set(man.get("lines", {}).keys())
            for i, m in enumerate(re.finditer(r'sayW\("([^"]+)","([^"]+)"', html)):
                if m.group(1) not in voiced:
                    issues.append(f"[Unvoiced Standalone Line] sayW[{i}]: re-run voicevox_generate_standalone_pack")
        for i, m in enumerate(re.finditer(r'sayW\("([^"]+)","([^"]+)"', html)):
            stripped = RUBY_BRACE_RE.sub("", m.group(1))
            leftover = KANJI_RE.findall(stripped)
            if leftover:
                issues.append(f"[Unfurigana Kanji in HTML sayW[{i}]] {''.join(leftover)}")

    # Verify registration in stories/index.json
    registered = False
    if index_file.exists():
        cat = json.loads(index_file.read_text(encoding="utf-8"))
        for entry in cat.get("stories", []):
            if entry.get("id") == sdir.name:
                registered = True
                if entry.get("category") not in ("situation", "story", "jlpt"):
                    issues.append(
                        f"[Invalid Category in index.json] '{sdir.name}': {entry.get('category')}"
                    )
        if not registered:
            issues.append(f"[Not Registered] '{sdir.name}' is missing from stories/index.json")

    return {
        "ok": len(issues) == 0,
        "story_dir": str(sdir),
        "registered_in_catalog": registered,
        "stats": stats,
        "issue_count": len(issues),
        "issues": issues,
        "warnings": warnings,
        # the same, each with its code, path and (when one change repairs it) its fix: diagnostics.py
        "diagnostics": as_dicts(issues, warnings),
    }


def validate_catalog(
    stories_root: str | Path,
    *,
    web_public_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Validate EVERY story listed in `stories/index.json` and check for unregistered folders."""
    sroot = Path(stories_root).expanduser().resolve()
    public_root = (
        Path(web_public_dir).expanduser().resolve()
        if web_public_dir
        else sroot.parent
    )
    index_file = sroot / "index.json"
    if not index_file.exists():
        return {
            "ok": False,
            "stories_root": str(sroot),
            "error": f"Missing catalog file: {index_file}",
            "results": [],
        }

    cat = json.loads(index_file.read_text(encoding="utf-8"))
    entries = cat.get("stories", [])
    registered_ids = {e["id"] for e in entries if "id" in e}

    results: list[dict[str, Any]] = []
    failed: list[str] = []
    total_issues = 0
    total_audio = 0
    total_kanji = 0
    total_palette = 0
    total_hash = 0
    total_warnings = 0

    for entry in entries:
        sid = entry["id"]
        res = validate_story_folder(sroot / sid, web_public_dir=public_root)
        res["id"] = sid
        results.append(res)
        total_issues += res["issue_count"]
        total_audio += res["stats"]["audio_checked"]
        total_kanji += res["stats"]["kanji_blocks_checked"]
        total_palette += res["stats"].get("palette_assets_checked", 0)
        total_hash += res["stats"].get("tts_hash_checked", 0)
        total_warnings += len(res.get("warnings", []))
        if not res["ok"]:
            failed.append(sid)

    orphan_folders = sorted(
        p.name
        for p in sroot.iterdir()
        if p.is_dir() and not p.name.startswith(".") and p.name not in registered_ids
    )

    return {
        "ok": len(failed) == 0 and len(orphan_folders) == 0,
        "stories_root": str(sroot),
        "story_count": len(entries),
        "failed_stories": failed,
        "orphan_folders": orphan_folders,
        "total_issues": total_issues,
        "total_audio_checked": total_audio,
        "total_kanji_blocks_checked": total_kanji,
        "total_palette_assets_checked": total_palette,
        "total_tts_hashes_checked": total_hash,
        "total_warnings": total_warnings,
        "results": results,
    }
