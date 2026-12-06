"""Comprehensive test suite for Mini-PixelLab, JLPT image cleaning, VOICEVOX, and Content QA Validator."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from content_validator import validate_catalog, validate_story_folder
from palettes import get_palette_rgb
from pixel_processor import (
    clean_exam_image,
    process_pixel_background,
    process_pixel_sprite,
    process_sprite_sheet,
)
from voicevox_client import check_voicevox_health, synthesize_line


def _create_mock_ai_character(width: int = 256, height: int = 256, bg=(0, 255, 0)) -> Image.Image:
    """Create a noisy high-res character on a solid backdrop with soft edges."""
    img = Image.new("RGB", (width, height), bg)
    draw = ImageDraw.Draw(img)
    draw.ellipse((88, 30, 168, 110), fill=(245, 200, 165), outline=(45, 25, 20), width=6)
    draw.rectangle((108, 60, 120, 74), fill=(255, 255, 255))
    draw.rectangle((136, 60, 148, 74), fill=(255, 255, 255))
    draw.rectangle((92, 112, 164, 198), fill=(52, 84, 142), outline=(25, 25, 40), width=5)
    draw.rectangle((98, 198, 124, 240), fill=(40, 42, 60))
    draw.rectangle((132, 198, 158, 240), fill=(40, 42, 60))
    return img


def test_clean_single_sprite(tmp_path: Path) -> None:
    raw_path = tmp_path / "raw_char.png"
    out_path = tmp_path / "clean_char.png"
    _create_mock_ai_character().save(raw_path)

    res = process_pixel_sprite(
        raw_path,
        out_path,
        target_width=32,
        target_height=40,
        palette_name="midnight_tokyo",
        bg_mode="chroma_green",
    )

    assert res["ok"] is True
    assert out_path.exists()
    out = Image.open(out_path).convert("RGBA")
    assert out.size == (32, 40)

    arr = np.array(out)
    assert arr[0, 0, 3] == 0
    assert arr[0, -1, 3] == 0
    visible_pixels = arr[arr[:, :, 3] == 255][:, :3]
    assert len(visible_pixels) > 80

    allowed = set(get_palette_rgb("midnight_tokyo"))
    for px in visible_pixels:
        assert tuple(int(c) for c in px) in allowed


def test_slice_spritesheet(tmp_path: Path) -> None:
    sheet = Image.new("RGB", (512, 128), (255, 255, 255))
    for i in range(4):
        frame = _create_mock_ai_character(128, 128, bg=(255, 255, 255))
        sheet.paste(frame, (i * 128, 0))

    raw_sheet = tmp_path / "raw_walk.png"
    sheet.save(raw_sheet)

    out_dir = tmp_path / "walk_out"
    res = process_sprite_sheet(
        raw_sheet,
        out_dir,
        cols=4,
        rows=1,
        frame_width=32,
        frame_height=32,
        palette_name="konbini_warm",
        bg_mode="white",
    )

    assert res["ok"] is True
    assert res["frame_count"] == 4
    strip = Image.open(out_dir / "spritesheet.png")
    assert strip.size == (128, 32)
    meta = json.loads((out_dir / "meta.json").read_text(encoding="utf-8"))
    assert meta["frameCount"] == 4
    assert meta["frameWidth"] == 32


def test_clean_background_palette_lock(tmp_path: Path) -> None:
    raw_bg = tmp_path / "raw_bg.png"
    out_bg = tmp_path / "clean_bg.png"
    Image.new("RGB", (640, 400), (200, 120, 60)).save(raw_bg)
    res = process_pixel_background(raw_bg, out_bg, palette_name="ramen_midnight")
    assert res["ok"] is True
    out = Image.open(out_bg)
    assert out.size == (320, 200)
    allowed = set(get_palette_rgb("ramen_midnight"))
    arr = np.array(out)
    for px in np.unique(arr.reshape(-1, 3), axis=0):
        assert tuple(int(c) for c in px) in allowed


def test_jlpt_clean_exam_image_strips_watermark_preserves_ink(tmp_path: Path) -> None:
    raw = Image.new("RGB", (120, 80), (255, 255, 255))
    draw = ImageDraw.Draw(raw)
    # Faint light-green academy watermark
    draw.rectangle((10, 10, 110, 70), fill=(215, 245, 215))
    # Crisp black exam line art on top
    draw.rectangle((40, 25, 80, 55), outline=(15, 15, 15), width=3)

    inp = tmp_path / "exam_wm.png"
    out = tmp_path / "exam_clean.png"
    raw.save(inp)

    res = clean_exam_image(inp, out)
    assert res["ok"] is True
    assert res["watermark_pixels_cleaned"] > 2000

    arr = np.array(Image.open(out).convert("RGB"))
    # Watermark area turned clean white
    assert tuple(int(c) for c in arr[15, 15]) == (255, 255, 255)
    # Black exam line art preserved intact
    assert int(arr[26, 41].mean()) < 40


def test_voicevox_live_if_running(tmp_path: Path) -> None:
    health = asyncio.run(check_voicevox_health())
    if not health.get("ok"):
        return  # Skip gracefully when VOICEVOX is not running (e.g., GitHub Actions CI)

    wav_out = tmp_path / "hello.wav"
    res = asyncio.run(
        synthesize_line("いらっしゃいませ！", speaker_id=13, output_path=wav_out)
    )
    assert res["ok"] is True
    assert wav_out.exists()
    assert res["duration_sec"] > 0.3


def test_validate_entire_real_catalog() -> None:
    """Dynamically validate EVERY lesson registered in web/public/stories/index.json + check no orphans."""
    stories_root = Path(__file__).resolve().parents[2] / "web" / "public" / "stories"
    report = validate_catalog(stories_root)

    assert report["ok"] is True, (
        f"Catalog validation failed! failed={report.get('failed_stories')}, "
        f"orphans={report.get('orphan_folders')}, "
        f"issues={[r['issues'] for r in report['results'] if r['issues']]}"
    )
    assert report["story_count"] >= 12
    assert report["orphan_folders"] == []
    assert report["total_issues"] == 0
    assert report["total_audio_checked"] >= 270
    assert report["total_kanji_blocks_checked"] >= 600


def _setup_mock_catalog(tmp_path: Path, story_id: str, category: str = "jlpt") -> tuple[Path, Path]:
    pub = tmp_path / "public"
    sroot = pub / "stories"
    sdir = sroot / story_id
    sdir.mkdir(parents=True)
    (sroot / "index.json").write_text(
        json.dumps({"stories": [{"id": story_id, "category": category}]}),
        encoding="utf-8",
    )
    return pub, sdir


def test_validator_catches_compact_ruby_errors(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "bad-ruby", category="story")
    dummy_mp3 = sdir / "audio" / "a1.mp3"
    dummy_mp3.parent.mkdir(parents=True)
    dummy_mp3.write_bytes(b"\x00" * 1024)

    (sdir / "story.json").write_text(
        json.dumps(
            {
                "id": "bad-ruby",
                "scenes": [
                    {
                        "id": "sc1",
                        "lines": [
                            {
                                "id": "l1",
                                "jaRuby": "今日は{です|です}",  # Missing Kanji ruby + ruby on Kana!
                                "audioUrl": "/stories/bad-ruby/audio/a1.mp3",
                            }
                        ],
                    }
                ],
                "reading": {"sentences": [], "grammar": [], "quiz": []},
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    res = validate_story_folder(sdir, web_public_dir=pub)
    assert res["ok"] is False
    joined = " | ".join(res["issues"])
    assert "Missing Furigana" in joined
    assert "Ruby on non-Kanji" in joined


def _v2_story(story_id: str, *, strict: bool) -> dict:
    story = {
        "id": story_id,
        "engine": "cinema",
        "characterCard": {
            "nameJa": "ゆい",
            "subtitle": "東京の学生",  # kanji without ruby
            "facts": [{"label": "SECRET", "value": "卵焼き", "locked": True}],
        },
        "scenes": [
            {
                "id": "sc1",
                "titleCard": {"title": "お花見"},
                "labels": [{"text": "桜", "x": 10, "y": 10}],
                "summary": "{今日|きょう}は楽しかった",
                "lines": [],
            }
        ],
        "reading": {"sentences": [], "grammar": [], "quiz": []},
    }
    if strict:
        story["artQuality"] = {"minOutlineCompliance": 0.9}
    return story


def test_validator_checks_player_v2_furigana(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "v2-ruby", category="story")
    (sdir / "story.json").write_text(json.dumps(_v2_story("v2-ruby", strict=True), ensure_ascii=False), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    joined = " | ".join(res["issues"])
    assert res["ok"] is False
    for where in ("sc1/titleCard", "sc1/labels[0]", "sc1/summary", "characterCard.subtitle", "characterCard.facts[0]"):
        assert where in joined, where
    assert "characterCard.nameJa" not in joined  # pure kana needs no ruby


def test_validator_card_ruby_is_a_warning_for_legacy_stories(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "legacy-card", category="story")
    story = _v2_story("legacy-card", strict=False)
    story["scenes"][0].update({"titleCard": {"title": "{花見|はなみ}"}, "labels": [], "summary": "{今日|きょう}"})
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    assert not any("characterCard" in i for i in res["issues"])
    assert any("characterCard.subtitle" in w for w in res["warnings"])


def test_validator_catches_dokkai_issues(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "bad-dokkai")
    (sdir / "dokkai.json").write_text(
        json.dumps(
            {
                "id": "bad-dokkai",
                "passages": [
                    {
                        "id": "p1",
                        "titleJa": "{案内|あんない}",
                        "sentences": [
                            {
                                "id": "s1",
                                "jaRuby": "明日行きます。",  # Missing Furigana!
                                "audioUrl": "/stories/bad-dokkai/audio/missing.mp3",  # Missing MP3!
                            }
                        ],
                        "questions": [
                            {
                                "id": "q1",
                                "questionJa": "{質問|しつもん}",
                                "options": [{"label": "1", "ja": "はい"}],
                                "correctIndex": 3,  # Out of bounds!
                            }
                        ],
                    }
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    res = validate_story_folder(sdir, web_public_dir=pub)
    assert res["ok"] is False
    joined = " | ".join(res["issues"])
    assert "Missing Furigana" in joined
    assert "Missing/Empty Audio" in joined
    assert "Invalid dokkai correctIndex" in joined


def test_validator_catches_gengo_star_order_mismatch(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "bad-gengo")
    (sdir / "gengo.json").write_text(
        json.dumps(
            {
                "id": "bad-gengo",
                "questions": [
                    {
                        "id": "g14",
                        "kind": "star_order",
                        "promptJa": "{母|はは} [[STAR_SLOTS]]。",
                        "starSlotIndex": 2,
                        "starOrder": [0, 1, 2, 3],
                        "options": [
                            {"label": "1", "ja": "a"},
                            {"label": "2", "ja": "b"},
                            {"label": "3", "ja": "c"},
                            {"label": "4", "ja": "d"},
                        ],
                        "correctIndex": 0,  # Mismatch: starOrder[2] is 2, not 0!
                    }
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    res = validate_story_folder(sdir, web_public_dir=pub)
    assert res["ok"] is False
    assert any("Mismatch starOrder vs correctIndex" in msg for msg in res["issues"])


def test_validator_catches_choukai_issues(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "bad-choukai")
    (sdir / "choukai.json").write_text(
        json.dumps(
            {
                "id": "bad-choukai",
                "questions": [
                    {
                        "id": "m1_1",
                        "promptJa": "{何|なに}をしますか。",
                        "audioUrl": "/stories/bad-choukai/audio/missing.mp3",
                        "imageUrl": "/stories/bad-choukai/images/missing.png",
                        "options": [{"label": "1", "ja": "A"}],
                        "correctIndex": 2,
                        "script": [{"speaker": "男", "ja": "行きます。"}],
                    }
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    res = validate_story_folder(sdir, web_public_dir=pub)
    assert res["ok"] is False
    joined = " | ".join(res["issues"])
    assert "Missing/Empty Audio" in joined
    assert "Missing/Empty Image" in joined
    assert "Invalid choukai correctIndex" in joined
    assert "Missing Furigana" in joined


def test_vibe_names_match_the_web_engine() -> None:
    """The validator's vibe-kit name sets must mirror the TypeScript sources."""
    import re

    import content_validator as cv

    web = Path(__file__).resolve().parents[2] / "web" / "src"
    vibe = (web / "engine" / "cinemaVibe.ts").read_text(encoding="utf-8")
    themes = (web / "audio" / "themes.ts").read_text(encoding="utf-8")

    def quoted(block: str) -> set[str]:
        return set(re.findall(r'"([a-z_]+)"', block))

    emotes = quoted(re.search(r"EMOTE_NAMES = \[(.*?)\]", vibe, re.S).group(1))
    actions = quoted(re.search(r"ACTION_NAMES = \[(.*?)\]", vibe, re.S).group(1))
    cameras = quoted(re.search(r"export type CameraMove = (.*?);", vibe, re.S).group(1))
    lights = set(re.findall(r"^\s{2}([a-z_]+): \{", re.search(r"LIGHTS: Record<string, Grade> = \{(.*?)\n\};", vibe, re.S).group(1), re.M))
    sfx = quoted(re.search(r"SFX_NAMES = \[(.*?)\]", themes, re.S).group(1))
    assert emotes == cv.VIBE_EMOTES
    assert actions == cv.VIBE_ACTIONS
    assert cameras == cv.VIBE_CAMERAS
    assert lights == cv.VIBE_LIGHTS
    assert sfx == cv.VIBE_SFX
    # every recorded loop and mood name the player knows is one the validator accepts (club / dance were missing)
    files = set(re.findall(r"^\s{2}([a-z_]+): \{ file:", re.search(r"BGM_FILES[^=]*= \{(.*?)\n\};", themes, re.S).group(1), re.M))
    aliases = set(re.findall(r"^\s{2}([a-z_]+):", re.search(r"BGM_ALIASES[^=]*= \{(.*?)\n\};", themes, re.S).group(1), re.M))
    assert {"club", "ukulele"} <= files and {"dance", "happy"} <= aliases
    assert files | aliases <= cv.VIBE_BGM, sorted((files | aliases) - cv.VIBE_BGM)
    motion = (web / "engine" / "sceneMotion.ts").read_text(encoding="utf-8")
    assert quoted(re.search(r"MOTION_TYPES = \[(.*?)\]", motion, re.S).group(1)) == cv.MOTION_TYPES


def test_validator_flags_unknown_vibe_names_and_telop_furigana(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "vibe-bad", category="story")
    story = {
        "id": "vibe-bad",
        "engine": "cinema",
        "cast": {"left": {"voice": "a", "portrait": "ghost"}},
        "scenes": [
            {
                "id": "sc1",
                "light": "neon",
                "portrait": {"w": 400, "zoom": 2},
                "cast": {"right": {"voice": "b", "portrait": "phantom"}},
                "lines": [
                    {"id": "l1", "voice": "narrator", "jaPlain": "あ", "jaRuby": "あ", "vi": "a",
                     "emote": "facepalm", "camera": "dolly", "sfx": "boom", "telop": "約束",
                     "castPortrait": {"left": "nobody", "top": "x"}, "castExit": ["middle"]},
                ],
            }
        ],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    joined = " | ".join(res["issues"])
    for tag in ("[Unknown Emote]", "[Unknown Camera]", "[Unknown SFX]", "[Unknown Light]", "l1/telop",
                "[Missing Portrait] l1/castPortrait.left", "[Unknown Side] l1/castPortrait", "[Unknown Side] l1/castExit",
                "[Missing Portrait] cast.left", "[Missing Portrait] sc1/cast.right", "[Portrait] sc1: portrait is {x?, w?, y?}"):
        assert tag in joined, tag
    story["scenes"][0]["portrait"] = {"x": 160, "w": 400}
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    joined = " | ".join(validate_story_folder(sdir, web_public_dir=pub)["issues"])
    assert "[Portrait] sc1: portrait.w 400 is not a number in 80…320" in joined and "portrait.x" not in joined


def test_validator_checks_motion_layers(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "motion-bad", category="story")
    story = {
        "id": "motion-bad",
        "engine": "cinema",
        "assets": {"backgrounds": {}, "portraits": {}, "items": {}},
        "scenes": [{"id": "sc1", "backdrop": "proc:airport_train", "lines": [], "motion": [
            {"type": "teleport"},
            {"type": "scroll", "speed": 10, "rects": [[300, 10, 40, 20]]},
            {"type": "mover", "item": "plane", "path": [[0, 0]], "durationSec": 3},
        ]}],
        "backdropMotion": {"nowhere": [{"type": "glow", "at": [1, 1], "r": 3}]},
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    joined = " | ".join(res["issues"])
    for tag in ("[Unknown Motion]", "[Bad Motion Rect]", "mover item 'plane'", "[Bad Backdrop Motion] 'nowhere'"):
        assert tag in joined, tag
    assert any("[Motion Needs Painting]" in w for w in res["warnings"])


def test_done_lines_are_voiced_and_route_b_is_validated(tmp_path: Path) -> None:
    from tts_spec import iter_story_lines

    story = {"scenes": [{"id": "s", "lines": [], "interaction": {"type": "tap", "doneLines": [{"id": "a"}, {"id": "b"}]}}]}
    assert [i for _, i in iter_story_lines(story)] == ["s01_done1", "s01_done2"]

    import content_validator as cv

    web = Path(__file__).resolve().parents[2] / "web" / "src" / "engine"
    names: set[str] = set()
    for f in ("shibuya.ts", "konbini.ts", "tsukimi.ts", "studioSets.ts"):
        src = (web / "proc" / f).read_text(encoding="utf-8")
        names |= set(re.findall(r"^  (\w+): (?:draw\w+,|\(c(?:, st)?\))", src, re.M))
    assert names == cv.PROC_SETS

    pub, sdir = _setup_mock_catalog(tmp_path, "route-b", category="story")
    bad = {
        "id": "route-b", "engine": "cinema", "assets": {"backgrounds": {}, "portraits": {}},
        "scenes": [{
            "id": "sc1", "backdrop": "set:tokyo_tower", "lines": [{"id": "l1", "voice": "narrator", "jaPlain": "あ", "jaRuby": "あ", "vi": "a", "emoteWho": "ghost"}],
            "people": {"hachi": {"kind": "dog", "x": 10}, "robo": {"kind": "robot", "x": 20}},
            "cues": [{"line": 3}, {"doneLine": 0}, {"done": True}, {"at": 1, "people": [{"who": "nobody", "walkTo": 5}]}],
        }],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(bad), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    joined = " | ".join(res["issues"])
    for tag in ("[Unknown Set]", "[Unknown Person] sc1/robo", "line 3 does not exist", "doneLine 0 does not exist",
                "'done' needs a scene interaction", "person 'nobody'", "emoteWho 'ghost'"):
        assert tag in joined, tag


def test_sprite_people_need_idle_and_a_walk_clip_with_a_stride(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "walker", category="story")
    sp = sdir / "assets" / "sprites"
    for key, clips in {
        "sliding": {"idle": {"frames": [0]}, "walk": {"frames": [0, 1]}},
        "static": {"talk": {"frames": [0]}},
        "good": {"idle": {"frames": [0]}, "walk": {"frames": [0, 1], "stridePx": 24}},
    }.items():
        (sp / key).mkdir(parents=True)
        (sp / key / "meta.json").write_text(json.dumps({"frameWidth": 8, "frameHeight": 8, "frameCount": 2, "clips": clips}))
    story = {
        "id": "walker", "engine": "cinema",
        "assets": {"backgrounds": {}, "portraits": {},
                   "sprites": {k: f"/stories/walker/assets/sprites/{k}/meta.json" for k in ("sliding", "static", "good")}},
        "scenes": [{
            "id": "sc1", "backdrop": "set:shibuya", "lines": [],
            "people": {"a": {"kind": "sprite:sliding", "x": 0}, "b": {"kind": "sprite:static", "x": 0},
                       "c": {"kind": "sprite:good", "x": 0}},
            "cues": [{"at": 0, "people": [{"who": w, "walkTo": 100} for w in ("a", "b", "c")]}],
        }],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    warnings = " | ".join(validate_story_folder(sdir, web_public_dir=pub)["warnings"])
    assert "[Foot Slide] sc1/a" in warnings
    assert "sc1/b: 'static' has no 'idle' clip" in warnings and "sc1/b: walks but 'static' has no 'walk' clip" in warnings
    assert "sc1/c" not in warnings


def test_reading_page_needs_chapters_hanviet_and_known_vocab(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "reader", category="story")
    story = {
        "id": "reader", "engine": "cinema", "assets": {"backgrounds": {}, "portraits": {}},
        "scenes": [{"id": "sc1", "lines": []}],
        "reading": {
            "sentences": [{"id": "r1", "voice": "narrator", "jaPlain": "約束をまもる。", "jaRuby": "{約束|やくそく}をまもる。",
                           "vi": "giữ lời hứa", "highlightVocabIds": ["yakusoku", "ghost"]}],
            "vocab": [{"id": "yakusoku", "word": "約束", "reading": "やくそく", "meaningVi": "lời hứa"},
                      {"id": "mamoru", "word": "まもる", "reading": "まもる", "meaningVi": "giữ"}],
            "grammar": [], "quiz": [],
        },
    }
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    warnings, issues = " | ".join(res["warnings"]), " | ".join(res["issues"])
    assert "[Unknown Vocab] reading/r1: highlightVocabIds ['ghost']" in issues
    assert "[No Chapters]" in warnings
    assert "[No Hán Việt] yakusoku" in warnings and "mamoru" not in warnings  # kana words need none
    story["reading"]["chapters"] = [{"id": "c1", "title": "{約束|やくそく}", "sentenceIds": ["r1"], "scene": "sc1"}]
    story["reading"]["vocab"][0]["hanViet"] = "ƯỚC THÚC"
    story["reading"]["sentences"][0]["highlightVocabIds"] = ["yakusoku"]
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    assert not any(t in " | ".join(res["warnings"] + res["issues"]) for t in ("[No Chapters]", "[No Hán Việt]", "[Unknown Vocab]"))


def test_validator_flags_a_character_shown_twice(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "twice", category="story")
    sp = sdir / "assets" / "sprites" / "lisa_walk"
    sp.mkdir(parents=True)
    (sp / "meta.json").write_text(json.dumps({"frameWidth": 8, "frameHeight": 8, "frameCount": 2,
                                              "clips": {"idle": [0], "walk": {"frames": [0, 1], "stridePx": 20}}}))
    scene = {"id": "end", "type": "cinema_outro", "backdrop": "set:shibuya", "lines": [],
             "people": {"lisa": {"kind": "sprite:lisa_walk", "x": 10}}}
    story = {"id": "twice", "engine": "cinema", "cast": {"left": {"voice": "lisa", "portrait": "lisa"}},
             "assets": {"backgrounds": {}, "portraits": {}, "sprites": {"lisa_walk": "/stories/twice/assets/sprites/lisa_walk/meta.json"}},
             "scenes": [scene], "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []}}
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    assert any(w.startswith("[Double Character] end") for w in validate_story_folder(sdir, web_public_dir=pub)["warnings"])
    scene["actors"] = []
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    assert not any("[Double Character]" in w for w in validate_story_folder(sdir, web_public_dir=pub)["warnings"])


def test_validator_checks_key_poses_drive_and_the_interaction_shot(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "poses", category="story")
    sp = sdir / "assets" / "sprites" / "jii_poses"
    sp.mkdir(parents=True)
    (sp / "meta.json").write_text(json.dumps({"frameWidth": 8, "frameHeight": 8, "frameCount": 3,
                                              "clips": {"idle": [0], "weave": [0], "weave_loop": [0, 1], "bow": [2]},
                                              "poses": {"weave": [0, 1], "bow": [2]}}))
    scene = {"id": "work", "type": "cinema_explore", "lines": [], "actors": ["left"],
             "people": {"jii": {"kind": "sprite:jii_poses", "x": 60, "y": 170, "pose": "weave"}},
             "cues": [{"at": 1, "people": [{"who": "jii", "pose": "dance"}]}],
             "interaction": {"type": "hold", "hint": "giữ", "hold": {"label": "x", "x": 60, "y": 40, "durationSec": 1},
                             "drive": {"who": "jii", "pose": "fly", "by": "sometimes"}}}
    story = {"id": "poses", "engine": "cinema", "cast": {"left": {"voice": "jii", "sprite": "jii"}},
             "assets": {"backgrounds": {}, "portraits": {}, "sprites": {"jii_poses": "/stories/poses/assets/sprites/jii_poses/meta.json"}},
             "scenes": [scene], "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []}}
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    issues, warnings = " | ".join(res["issues"]), " | ".join(res["warnings"])
    assert "[Unknown Pose] work/jii: 'dance'" in issues
    assert "pose 'fly' is not a key pose of 'jii'" in issues and "drive.by must be" in issues
    assert "[Double Character] work" in warnings  # the bust of jii AND jii's poses in one shot
    # fixed: real poses, and the posing body replaces the bust only while the player acts
    scene["cues"][0]["people"][0]["pose"] = "bow"
    scene["interaction"]["drive"] = {"who": "jii", "pose": "weave", "by": "holding"}
    scene["interaction"]["actors"] = []
    scene["people"]["jii"]["onlyWhileInteract"] = True
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    joined = " | ".join(res["issues"] + res["warnings"])
    assert not any(t in joined for t in ("[Unknown Pose]", "[Bad Drive]", "[Double Character]")), joined


def test_validator_cut_cues_spot_anchors_and_reaction_targets(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "cuts", category="story")
    sp = sdir / "assets" / "sprites" / "oba_poses"
    sp.mkdir(parents=True)
    (sp / "meta.json").write_text(json.dumps({"frameWidth": 8, "frameHeight": 8, "frameCount": 2,
                                              "clips": {"idle": [0], "tea": [0], "tea_b": [1]}, "poses": {"tea": [0, 1]}}))
    scene = {"id": "tea", "type": "cinema_checklist", "lines": [], "actors": ["left", "right"],
             "people": {"oba": {"kind": "sprite:oba_poses", "x": 200, "y": 190, "hidden": True}},
             "cues": [{"choice": "warm", "people": [{"who": "oba", "show": True}]},
                      {"spot": "nowhere", "actors": ["middle"]},
                      {"choice": "ghost", "people": [{"who": "oba", "pose": "tea_b"}]}],
             "minigame": {"kind": "choice", "mode": "one", "choices": [
                 {"id": "warm", "labelJa": "x", "responseLine": {"id": "r1", "voice": "ji", "jaPlain": "x", "jaRuby": "x",
                                                                 "vi": "x", "emoteWho": "nobody"}}]}}
    story = {"id": "cuts", "engine": "cinema", "cast": {"left": {"voice": "ji"}, "right": {"voice": "oba", "sprite": "oba"}},
             "assets": {"backgrounds": {}, "portraits": {}, "sprites": {"oba_poses": "/stories/cuts/assets/sprites/oba_poses/meta.json"}},
             "scenes": [scene], "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []}}
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    issues, warnings = " | ".join(res["issues"]), " | ".join(res["warnings"])
    assert "spot 'nowhere' is not a tap spot" in issues and "choice 'ghost' is not a choice" in issues
    assert "[Bad Actors] tea/cues[1]" in issues and "emoteWho 'nobody'" in issues
    assert "[Double Character] tea" in warnings  # she appears while her bust is still on stage
    # fixed: the cue that shows her cuts to a medium shot, the reaction lands on her
    scene["cues"] = [{"choice": "warm", "actors": [], "people": [{"who": "oba", "show": True}]},
                     {"choice": "warm", "delay": 1, "people": [{"who": "oba", "pose": "tea_b"}]}]
    scene["minigame"]["choices"][0]["responseLine"]["emoteWho"] = "oba"
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    joined = " | ".join(res["issues"] + res["warnings"])
    assert not any(t in joined for t in ("[Bad Cue]", "[Bad Actors]", "[Double Character]", "[Unknown Pose]")), joined


def test_validator_slide_turn_thought_and_unknown_cue_keys(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "acts", category="story")
    line = {"id": "l1", "voice": "ji", "jaPlain": "x", "jaRuby": "x", "vi": "x",
            "thought": {"who": "ghost", "images": [{"item": "mochi"}, {"sprite": "nobody"}]}}
    scenes = [
        {"id": "door", "lines": [line], "people": {"ji": {"kind": "sensei", "x": 10}},
         "cues": [{"on": {"line": 0}, "move": {"who": "ji", "walkTo": 50}}],
         "interaction": {"type": "slide", "hint": "kéo", "slide": {"from": [10, 10], "to": [10, 10], "reveal": "bg:room"}}},
        {"id": "clock", "lines": [], "interaction": {"type": "turn", "hint": "xoay", "turn": {"x": 50, "y": 50, "from": 4, "to": 4}}},
        {"id": "pump", "lines": [], "interaction": {"type": "pump", "hint": "bơm"}},
        {"id": "mochi", "lines": [], "interaction": {"type": "pump", "hint": "giã",
                                                      "pump": {"x": 9, "y": 9, "r": 12, "count": 0, "beatSec": 9, "sfx": "boom"}}},
        {"id": "mochi_ok", "lines": [], "interaction": {"type": "pump", "hint": "giã",
                                                         "pump": {"x": 9, "y": 9, "r": 12, "count": 6, "label": "ぺったん", "sfx": "thud"}}},
        {"id": "lever", "lines": [], "interaction": {"type": "crank", "hint": "?"}},
    ]
    story = {"id": "acts", "engine": "cinema", "assets": {"backgrounds": {}, "portraits": {}, "items": {"mochi": "/x.png"}},
             "scenes": scenes, "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []}}
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    issues = " | ".join(validate_story_folder(sdir, web_public_dir=pub)["issues"])
    for tag in ("unknown keys ['move', 'on']", "reveal 'bg:room' is not in assets.backgrounds", "`from` and `to` are the same",
                "turn: needs a radius", "a 'pump' interaction needs its `pump` spec", "mochi/pump: needs a radius `r` and a whole `count`",
                "`beatSec` 9 is not a playable rhythm", "sfx 'boom'", "type 'crank'",
                "sprite 'nobody' is not in assets.sprites", "who 'ghost' is not in scene.people"):
        assert tag in issues, tag
    assert "item 'mochi'" not in issues and "mochi_ok" not in issues


def test_validator_allows_shared_sprite_cast_and_castPortrait_without_static_portraits(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "kotoba_ep1", category="story")
    for key in ("stackchan_neutral", "stackchan_happy"):
        sp = pub / "shared" / "kotoba-mura" / "sprites" / key
        sp.mkdir(parents=True)
        Image.new("RGBA", (32, 16), (36, 23, 18, 255)).save(sp / "spritesheet.png")
        (sp / "meta.json").write_text(json.dumps({
            "spritesheet": "spritesheet.png", "frameWidth": 16, "frameHeight": 16, "frameCount": 2,
            "palette": "jp_story_master", "clips": {"idle": [0], "talk": [1, 0]},
        }))
    story = {
        "id": "kotoba_ep1", "engine": "cinema", "palette": "jp_story_master",
        "cast": {"left": {"voice": "stackchan", "portrait": "stackchan_neutral"}},
        "assets": {
            "backgrounds": {}, "portraits": {},
            "sprites": {
                "stackchan_neutral": "/shared/kotoba-mura/sprites/stackchan_neutral/meta.json",
                "stackchan_happy": "/shared/kotoba-mura/sprites/stackchan_happy/meta.json",
            },
        },
        "scenes": [{
            "id": "s1", "type": "cinema_dialogue", "backdrop": "set:shibuya",
            "lines": [{
                "id": "l1", "voice": "stackchan", "jaPlain": "おはよう！", "jaRuby": "おはよう！",
                "vi": "Chào buổi sáng!", "audioUrl": "/stories/kotoba_ep1/audio/l1.mp3",
                "castPortrait": {"left": "stackchan_happy"},
            }],
        }],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "audio").mkdir(parents=True, exist_ok=True)
    (sdir / "audio" / "l1.mp3").write_bytes(b"\xff\xfb" + b"\x00" * 600)
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    res = validate_story_folder(sdir, web_public_dir=pub)
    assert res["ok"], f"Unexpected issues: {res['issues']}"


def test_mascot_names_match_the_web_engine_and_tips_are_checked(tmp_path: Path) -> None:
    import content_validator as cv

    src = (Path(__file__).resolve().parents[2] / "web" / "src" / "engine" / "mascot" / "stackchan.ts").read_text(encoding="utf-8")
    moods = set(re.findall(r'"(\w+)"', re.search(r"MASCOT_MOODS = \[(.*?)\]", src, re.S).group(1)))
    assert moods == cv.MASCOT_MOODS
    wear = set(re.findall(r"^  (\w+): \{ dy:", src.split("const WEAR_ART")[1].split("const MINI_WEAR")[0], re.M))
    assert wear == cv.MASCOT_WEAR

    pub, sdir = _setup_mock_catalog(tmp_path, "bot", category="story")
    story = {
        "id": "bot", "engine": "cinema", "mascot": {"kind": "stackchan", "wear": {"head": "tophat", "shell": "neon"}},
        "assets": {"backgrounds": {}, "portraits": {}},
        "scenes": [{"id": "s1", "lines": [], "tips": [{"after": 2, "mood": "angry", "text": "{花見|はなみ} ok", "ja": "花見", "who": "ghost"}],
                    "people": {"b": {"kind": "stackchan", "x": 0, "wear": {"neck": "scarf"}}}}],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    joined = " | ".join(validate_story_folder(sdir, web_public_dir=pub)["issues"])
    for tag in ("wear 'tophat'", "shell 'neon'", "s1/tips[0]: after 2", "mood 'angry'", "s1/tips[0].ja", "who 'ghost'"):
        assert tag in joined, tag
    assert "[Unknown Person]" not in joined and "s1/b" not in joined


def test_validator_catches_drag_items_stacked_under_each_other(tmp_path: Path) -> None:
    """Pressing an item grabs the last one within 18 px: stacked items with their own targets never finish."""
    pub, sdir = _setup_mock_catalog(tmp_path, "stacked-fish", category="story")

    def fish(fid: str, at: list[int], to: list[int]) -> dict:
        return {"id": fid, "from": at, "to": to, "label": "さかな"}

    story = {
        "id": "stacked-fish",
        "scenes": [
            {"id": "river", "lines": [], "interaction": {"type": "drag", "items": [
                fish("f1", [198, 174], [150, 126]), fish("f2", [208, 178], [184, 122]),  # 10.8 px apart
                fish("f3", [250, 170], [218, 126])]}},
            {"id": "window", "lines": [], "interaction": {"type": "drag", "items": [
                fish("s1", [130, 136], [246, 96]), fish("s2", [136, 136], [246, 96])]}},  # shared target: autoplay skips one
        ],
        "reading": {"sentences": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    clashes = [i for i in validate_story_folder(sdir, web_public_dir=pub)["issues"] if i.startswith("[Drag Clash]")]
    assert len(clashes) == 2
    assert "'f1'" in clashes[0] and "'f2'" in clashes[0] and "'s1'" in clashes[1]


def test_sung_lines_and_drag_item_lines_are_checked(tmp_path: Path) -> None:
    """A song is one clip: `lyrics` timed on it (each with jaRuby + vi, increasing, inside the clip), `chorus` the
    mascots singing along. A drag card's own `line` (ピヨ naming the day as it lands) is a voiced line like any other."""
    from tts_spec import iter_story_lines

    pub, sdir = _setup_mock_catalog(tmp_path, "song", category="story")
    people = {"piyo": {"kind": "mascot:piyo", "x": 160, "y": 186}, "tanu": {"kind": "mascot:tanu", "x": 80, "y": 186},
              "girl": {"kind": "sprite", "x": 240, "y": 186}}
    song = {"id": "y10", "speakerId": 3008, "jaRuby": "{月曜日|げつようび}", "vi": "Thứ Hai", "durationSec": 10, "mouth": "a",
            "lyrics": [{"at": 0, "jaRuby": "{月曜日|げつようび}", "vi": "Thứ Hai"},
                       {"at": 0, "jaRuby": "{火曜日|かようび}", "vi": "Thứ Ba"},  # not after the one before
                       {"at": 4, "jaRuby": "火曜日", "vi": "Thứ Ba"},  # no furigana
                       {"at": 6, "jaRuby": "{水曜日|すいようび}"},  # no vi
                       {"at": 12, "jaRuby": "{木曜日|もくようび}", "vi": "Thứ Năm"}],  # past the clip's end
            "chorus": {"tanu": "a", "girl": "a", "ghost": "a"}, "singers": {"tanu": 3003, "piyo": 3008}}
    card = {"id": "mon", "image": "x.png", "from": [100, 166], "to": [94, 113],
            "line": {"id": "y14a", "jaRuby": "{月曜日|げつようび}！", "vi": "Thứ Hai!"}}
    story = {"id": "song", "scenes": [
        {"id": "sing", "people": people, "lines": [song]},
        {"id": "board", "lines": [], "interaction": {"type": "drag", "items": [card]}},
        {"id": "bad", "people": people, "lines": [{**song, "id": "y11", "lyrics": [], "chorus": ["tanu"], "singers": {"tanu": "3003"}}]},
    ], "reading": {"sentences": [], "grammar": [], "quiz": []}}
    assert [i for ln, i in iter_story_lines(story) if ln.get("id") == "y14a"] == ["s02_d01"]
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    issues = validate_story_folder(sdir, web_public_dir=pub)["issues"]
    lyr = [i for i in issues if i.startswith("[Lyrics]")]
    assert any("lyrics[1]: at 0 is not after" in i for i in lyr), lyr
    assert any("lyrics[3]: needs jaRuby and vi" in i for i in lyr), lyr
    assert any("lyrics[4]: at 12 s is past the end of the clip (10 s)" in i for i in lyr), lyr
    assert any("lyrics is a non-empty list" in i for i in lyr), lyr
    assert any("Missing Furigana" in i and "lyrics[2]" in i for i in issues), issues
    chorus = [i for i in issues if i.startswith("[Bad Chorus]")]
    assert any("'girl' is no mascot" in i for i in chorus), chorus
    assert any("'ghost' sings along but is not in scene.people" in i for i in chorus), chorus
    assert any("chorus is {person: mora timeline}" in i for i in chorus), chorus
    assert not any("'tanu'" in i for i in chorus), "a mascot of the scene may sing along"
    assert any("singer 'piyo' is not in chorus" in i for i in chorus), chorus
    assert any("singers is {person: VOICEVOX style id}" in i for i in chorus), chorus
    # the card's line is checked like a spoken one: here it has no audio
    assert "[Missing audioUrl] board/item0 (y14a)" in issues, issues


def test_the_singing_voices_are_credited() -> None:
    """The VOICEVOX singing styles (3000-3085, 6000) are in the credits table: no entry, no `VOICEVOX:<character>` credit."""
    table = json.loads((Path(__file__).resolve().parents[2] / "web" / "src" / "data" / "voicevox_characters.json").read_text(encoding="utf-8"))
    styles = table["styles"]
    assert {"3003", "3008", "3080", "6000"} <= set(styles)
    keys = [int(k) for k in styles]
    assert keys == sorted(keys)


def test_validator_catches_ruby_braces_in_a_stamp(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "brace-stamp", category="story")
    story = {"id": "brace-stamp", "scenes": [{"id": "intro", "titleCard": {"title": "{川|かわ}", "credit": "{原作|げんさく}"}, "lines": []},
                                              {"id": "river", "stamp": "{川|かわ}のうなぎ", "lines": []},
                                              {"id": "road", "stamp": "川のうなぎ", "lines": []}],
             "reading": {"sentences": [], "grammar": [], "quiz": []}}
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    raw = [i for i in validate_story_folder(sdir, web_public_dir=pub)["issues"] if i.startswith("[Raw Ruby]")]
    assert raw == ["[Raw Ruby] intro/titleCard.credit: '{原作|げんさく}' is drawn as plain text, the braces would show",
                   "[Raw Ruby] river/stamp: '{川|かわ}のうなぎ' is drawn as plain text, the braces would show"]


def test_validator_checks_step_anchors_following_glows_and_overlays(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "lit-night", category="story")
    story = {"id": "lit-night", "scenes": [{
        "id": "moon", "backdrop": "bg:road", "overlays": ["fireflies", "glitter"],
        "people": {"kasuke": {"kind": "person", "x": 100}},
        "interaction": {"type": "pump", "pump": {"x": 60, "y": 40, "r": 16, "count": 6}},
        "motion": [
            {"type": "glow", "at": [14, -30], "r": 20, "follow": "kasuke", "lit": True},
            {"type": "glow", "at": [0, 0], "r": 20, "follow": "hyoju"},
            {"type": "glow", "at": [200, 60], "r": 30, "startOn": {"step": 3}, "endOn": {"step": 9}},
        ],
        "cues": [{"step": 6, "people": [{"who": "kasuke", "hop": 0.5}]}],
        "lines": []}], "reading": {"sentences": [], "grammar": [], "quiz": []}}
    (sdir / "story.json").write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
    issues = validate_story_folder(sdir, web_public_dir=pub)["issues"]
    assert "[Unknown Overlay] moon: 'glitter' (use one of ['bath_steam', 'fireflies', 'fireworks', 'leaves', 'light_rays', 'petals', 'rain', 'snow'])" in issues
    assert "[Bad Motion] moon/motion[1]: follows 'hyoju', who is not in this scene's people" in issues
    assert "[Bad Anchor] moon/motion[2].endOn: step 9, but the interaction has 6 step(s)" in issues
    assert not [i for i in issues if "motion[0]" in i or "cues[0]" in i or "motion[2].startOn" in i]


def test_validator_supports_procedural_mascots_and_rejects_invalid(tmp_path: Path) -> None:
    pub, sdir = _setup_mock_catalog(tmp_path, "proc-mascot", category="story")
    ok_story = {
        "id": "proc-mascot",
        "engine": "cinema",
        "mascotCast": {
            "guests": {
                "frog": {
                    "kind": "biped",
                    "name": "カエル",
                    "colors": {
                        "fur": "#78c870",
                        "furD": "#509c48",
                        "furL": "#a8e69a",
                        "belly": "#f6f0c8",
                        "bellyD": "#ded4a0",
                        "dark": "#3b7c38",
                        "darkD": "#2a5a28",
                    },
                }
            }
        },
        "cast": {
            "left": {"voice": "v1", "mascot": "tanu", "costume": "ojiisan"},
            "right": {"voice": "v2", "mascot": "frog"},
        },
        "scenes": [
            {
                "id": "s1",
                "type": "cinema_dialogue",
                "people": {
                    "t": {"kind": "mascot:tanu", "x": 110, "costume": "ojiisan+kasa"},
                    "f": {"kind": "mascot:frog", "x": 200},
                },
                "cues": [{"at": 0, "people": [{"who": "t", "do": "wave", "costume": "obaasan"}]}],
                "lines": [],
            }
        ],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(ok_story, ensure_ascii=False), encoding="utf-8")
    res_ok = validate_story_folder(sdir, web_public_dir=pub)
    assert res_ok["ok"] is True, f"Valid procedural mascot story failed: {res_ok['issues']}"

    bad_story = {
        "id": "proc-mascot",
        "engine": "cinema",
        "cast": {
            "left": {"voice": "v1", "mascot": "unknown_fox"},
            "right": {"voice": "v2", "mascot": "tanu", "costume": "ninja"},
        },
        "scenes": [
            {
                "id": "s1",
                "type": "cinema_dialogue",
                "people": {
                    "bad": {"kind": "mascot:ghost", "x": 50, "costume": "pirate"},
                },
                "cues": [{"at": 0, "people": [{"who": "bad", "costume": "wizard"}]}],
                "lines": [],
            }
        ],
        "reading": {"sentences": [], "vocab": [], "grammar": [], "quiz": []},
    }
    (sdir / "story.json").write_text(json.dumps(bad_story, ensure_ascii=False), encoding="utf-8")
    joined = " | ".join(validate_story_folder(sdir, web_public_dir=pub)["issues"])
    for needle in ("mascot 'unknown_fox'", "costume 'ninja'", "costume 'pirate'", "mascot 'ghost'", "costume 'wizard'"):
        assert needle in joined, f"Expected {needle!r} in {joined}"
