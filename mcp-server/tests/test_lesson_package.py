"""Lesson packages (lesson_package.py): a lesson's story.json + every media file it plays + credits, in one zip that
opens in a clean browser and records to an MP4 with nothing else."""

import io
import json
import zipfile
from pathlib import Path

import pytest

import lesson_package as lp

PUBLIC = lp.WEB_PUBLIC
CATALOG = json.loads((PUBLIC / "stories" / "index.json").read_text(encoding="utf-8"))["stories"]
STORY_LESSONS = [e["id"] for e in CATALOG if (PUBLIC / "stories" / e["id"] / "story.json").is_file()]


def _zip(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


def _entries(data: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        return {n: zf.read(n) for n in zf.namelist()}


def test_tsukimi_package_holds_every_clip_and_credits_each_voice():
    data, manifest = lp.build_from_catalog("tsukimi")
    story = json.loads((PUBLIC / "stories/tsukimi/story.json").read_text(encoding="utf-8"))
    paths = {f["path"] for f in manifest["files"]}
    audio = {ln["audioUrl"].lstrip("/") for ln, _ in lp.iter_story_lines(story) if ln.get("audioUrl")}
    assert audio and audio <= paths
    assert {"stories/tsukimi/story.json", "CREDITS.md"} <= paths
    assert manifest["format"] == "jp-pixel-lesson" and manifest["version"] == 1
    assert manifest["catalog"]["id"] == "tsukimi" and manifest["catalog"]["kind"] == "engine"
    voices = {c["credit"]: c for c in manifest["credits"] if c["group"] == "voice"}
    assert set(voices) == {"VOICEVOX:ずんだもん", "VOICEVOX:春日部つむぎ", "VOICEVOX:もち子さん", "VOICEVOX:青山龍星"}
    assert voices["VOICEVOX:ずんだもん"]["roles"] == ["タヌ"]
    assert sum(v["lines"] for v in voices.values()) == len(audio)
    # the same numbers as the credits line under the player (web/tests/utils.test.mjs, utils/credits.ts)
    assert [(c["credit"], c["lines"]) for c in manifest["credits"] if c["group"] == "voice"] == [
        ("VOICEVOX:春日部つむぎ", 15), ("VOICEVOX:ずんだもん", 7), ("VOICEVOX:もち子さん", 3), ("VOICEVOX:青山龍星", 2)]
    groups = {c["group"] for c in manifest["credits"]}
    assert {"text", "voice", "code", "sound"} <= groups  # procedural cast + sets credited to the app's code
    credits_md = _entries(data)["CREDITS.md"].decode("utf-8")
    assert "VOICEVOX:ずんだもん" in credits_md and "MIT" in credits_md
    # reproducible: the same lesson makes the same bytes
    assert lp.build_from_catalog("tsukimi")[0] == data


def test_sprite_metas_and_rigs_bring_their_images():
    _, manifest = lp.build_from_catalog("gongitsune")
    paths = {f["path"] for f in manifest["files"]}
    metas = [p for p in paths if p.endswith("/meta.json")]
    rigs = [p for p in paths if p.endswith("/rig.json")]
    assert metas and rigs
    for m in metas:
        assert m.replace("meta.json", "spritesheet.png") in paths
    for r in rigs:
        assert r.replace("rig.json", "body.png") in paths and r.replace("rig.json", "head.png") in paths


@pytest.mark.parametrize("sid", STORY_LESSONS)
def test_every_lesson_packages_and_opens(sid):
    data, manifest = lp.build_from_catalog(sid)
    opened, files = lp.read_package(data)
    assert opened == manifest
    assert not [c for c in manifest["credits"] if c.get("unknown")], "a voice without a VOICEVOX credit"
    assert f"stories/{sid}/story.json" in files


def test_extracted_package_passes_the_content_validator():
    data, _ = lp.build_from_catalog("tsukimi")
    res = lp.validate_package(data)
    assert res["issues"] == []


def test_a_changed_byte_a_missing_file_or_an_unlisted_file_is_refused():
    data, manifest = lp.build_from_catalog("tsukimi")
    entries = _entries(data)
    clip = next(p for p in entries if p.endswith(".mp3"))

    bad = dict(entries)
    bad[clip] = bad[clip][:-1] + bytes([bad[clip][-1] ^ 1])
    with pytest.raises(lp.PackageError, match="sha256"):
        lp.read_package(_zip(bad))

    gone = {k: v for k, v in entries.items() if k != clip}
    with pytest.raises(lp.PackageError, match="thiếu file"):
        lp.read_package(_zip(gone))

    extra = dict(entries, **{"stories/tsukimi/audio/extra.mp3": b"x"})
    with pytest.raises(lp.PackageError, match="không có trong manifest"):
        lp.read_package(_zip(extra))


def test_paths_outside_the_lesson_are_refused():
    data, manifest = lp.build_from_catalog("tsukimi")
    entries = _entries(data)
    evil = b"pwned"
    m = dict(manifest, files=manifest["files"] + [{"path": "../evil.sh", "bytes": len(evil), "sha256": lp.sha256(evil)}])
    entries["manifest.json"] = json.dumps(m).encode()
    entries["../evil.sh"] = evil
    with pytest.raises(lp.PackageError, match="không hợp lệ"):
        lp.read_package(_zip(entries))


def test_a_story_that_names_media_not_in_the_package_is_refused():
    data, manifest = lp.build_from_catalog("tsukimi")
    entries = _entries(data)
    story = json.loads(entries["stories/tsukimi/story.json"])
    story["scenes"][1]["lines"][0]["audioUrl"] = "/stories/tsukimi/audio/nope.mp3"
    blob = (json.dumps(story, ensure_ascii=False) + "\n").encode()
    entries["stories/tsukimi/story.json"] = blob
    m = json.loads(entries["manifest.json"])
    for f in m["files"]:
        if f["path"] == "stories/tsukimi/story.json":
            f.update(bytes=len(blob), sha256=lp.sha256(blob))
    entries["manifest.json"] = json.dumps(m, ensure_ascii=False).encode()
    with pytest.raises(lp.PackageError, match="nope.mp3"):
        lp.read_package(_zip(entries))


def test_build_lists_every_missing_media_and_refuses_remote_media(tmp_path):
    story = {"id": "x-draft", "engine": "cinema", "scenes": [{"id": "a", "lines": [
        {"id": "l01", "voice": "narr", "jaPlain": "あ", "audioUrl": "/stories/x-draft/audio/l01.mp3"},
        {"id": "l02", "voice": "narr", "jaPlain": "い", "audioUrl": "/stories/x-draft/audio/l02.mp3"}]}]}
    with pytest.raises(lp.PackageError, match="l01.mp3.*l02.mp3"):
        lp.build_package(story, tmp_path)
    (tmp_path / "stories/x-draft/audio").mkdir(parents=True)
    for n in ("l01", "l02"):
        (tmp_path / f"stories/x-draft/audio/{n}.mp3").write_bytes(b"ID3" + bytes(600))
    data, manifest = lp.build_package(story, tmp_path)
    assert [f["path"] for f in manifest["files"]] == ["CREDITS.md", "stories/x-draft/audio/l01.mp3", "stories/x-draft/audio/l02.mp3", "stories/x-draft/story.json"]
    # narr without a voices table: speaker 13 (the default) = 青山龍星
    assert [c["credit"] for c in manifest["credits"] if c["group"] == "voice"] == ["VOICEVOX:青山龍星"]
    story["scenes"][0]["lines"][1]["audioUrl"] = "https://example.com/l02.mp3"
    with pytest.raises(lp.PackageError, match="http"):
        lp.build_package(story, tmp_path)


def test_every_voice_of_the_repo_has_a_credit():
    """the shared table (also read by the app) knows every VOICEVOX style the lessons use"""
    table = lp.load_voice_table()
    used = set()
    for p in (PUBLIC / "stories").glob("*/*.json"):
        def walk(o):
            if isinstance(o, dict):
                if isinstance(o.get("speakerId"), int):
                    used.add(o["speakerId"])
                for v in o.values():
                    walk(v)
            elif isinstance(o, list):
                for v in o:
                    walk(v)
        walk(json.loads(p.read_text(encoding="utf-8")))
    assert used and not [s for s in used if str(s) not in table["styles"]]


def test_validator_flags_a_voice_it_cannot_credit(tmp_path):
    import content_validator

    sdir = tmp_path / "stories" / "x"
    (sdir / "audio").mkdir(parents=True)
    (sdir / "audio/l01.mp3").write_bytes(b"ID3" + bytes(600))
    story = {"id": "x", "engine": "cinema", "voices": {"n": {"speakerId": 999}},
             "scenes": [{"id": "a", "lines": [{"id": "l01", "voice": "n", "jaRuby": "あ", "audioUrl": "/stories/x/audio/l01.mp3"}]}]}
    (sdir / "story.json").write_text(json.dumps(story), encoding="utf-8")
    res = content_validator.validate_story_folder(sdir, web_public_dir=tmp_path)
    assert any(i.startswith("[Credit] speakerId [999]") for i in res["issues"]), res["issues"]


def test_cli_build_and_verify(tmp_path, capsys):
    out = tmp_path / "t.zip"
    assert lp.main(["build", "tsukimi", "--out", str(out)]) == 0
    assert lp.main(["verify", str(out)]) == 0
    assert "VOICEVOX:ずんだもん" in capsys.readouterr().out
    out.write_bytes(out.read_bytes()[:-40])
    assert lp.main(["verify", str(out)]) == 1


def test_content_rights_follow_the_lesson():
    """story.license wins; a JLPT adaptation says whose exam it is; otherwise the author keeps the rights"""
    _, m = lp.build_from_catalog("jlpt-n4-2025-12-japan-life")
    assert "JEES" in m["license"]["content"] and "JEES" in next(c for c in m["credits"] if c["group"] == "text")["license"]
    _, m = lp.build_from_catalog("tsukimi")
    assert m["license"]["content"] == lp.NO_LICENSE
    assert lp.content_license({"id": "x", "license": "CC BY 4.0"}) == "CC BY 4.0"
    assert lp.content_license({"id": "jlpt-x"}) == lp.JLPT_NOTE


def _mascot_story(**extra) -> dict:
    """a lesson with no media: タヌ weaving a hat, then the hug duet on a line, a guest neko watching"""
    return {"id": "m-pack", "engine": "cinema", "titleJa": "あみもの", "scenes": [{
        "id": "a", "backdrop": "set:plain",
        "people": {"tanu": {"kind": "mascot:tanu", "x": 120, "y": 176, "pose": "weave_hat"},
                   "piyo": {"kind": "mascot:piyo", "x": 180, "y": 176, "pose": "idle", "onTap": {"do": "bow"}},
                   "neko": {"kind": "mascot:neko2", "x": 260, "y": 176, "pose": "idle"}},
        "cues": [{"line": 0, "people": [{"who": "tanu", "do": "hug_duet.A"}, {"who": "piyo", "do": "hug_duet.B"}]}],
        "lines": [{"id": "l01", "voice": "narr", "jaRuby": "あめ", "jaPlain": "あめ", "vi": "mưa"}]}], **extra}


def test_package_carries_the_motions_and_guests_it_plays():
    """PR #12 review: a motion just edited in タヌ Studio was missing from the .lesson.zip — whoever opened the package
    saw the site's (older) version. The motions a lesson plays, and the guests it shows, travel with it now."""
    shared = json.loads(lp.SHARED_MOTIONS.read_text(encoding="utf-8"))
    studio = json.loads(json.dumps(shared))
    studio["weave_hat"]["dur"] = 2.5  # edited in the Studio, not saved
    studio["weave_hat"]["base"] = "sway_sit"  # now built on another pack motion …
    studio["sway_sit"] = {"dur": 1.0, "loop": True, "base": "sit", "keys": [{"t": 0, "lean": 0.1}]}  # … made in the Studio
    guests = {"palette": {}, "guests": {"neko2": {"base": "neko", "name": "ネコ2"}, "unused": {"base": "neko"}}}
    assert lp.story_mascot_actions(_mascot_story()) == {"weave_hat", "idle", "bow", "hug_duet.A", "hug_duet.B"}
    data, manifest = lp.build_package(_mascot_story(), motions=studio, characters=guests)
    packed = json.loads(_entries(data)["stories/m-pack/story.json"])
    # code actions (idle, bow, sit) are the app's; the pack motions it plays — with their base — come along
    assert sorted(packed["mascotMotions"]) == ["hug_duet", "sway_sit", "weave_hat"] == manifest["motions"]
    assert packed["mascotMotions"]["weave_hat"]["dur"] == 2.5 and packed["mascotMotions"]["hug_duet"] == shared["hug_duet"]
    assert packed["mascotCast"]["guests"] == {"neko2": guests["guests"]["neko2"]}
    # the story's own motion wins over the Studio's; without the Studio's data, the repo's motions.json is used
    own = {"weave_hat": {"dur": 9.0, "keys": [{"t": 0}]}}
    data, _ = lp.build_package(_mascot_story(mascotMotions=own), motions=studio)
    assert json.loads(_entries(data)["stories/m-pack/story.json"])["mascotMotions"]["weave_hat"] == own["weave_hat"]
    data, _ = lp.build_package(_mascot_story())
    assert json.loads(_entries(data)["stories/m-pack/story.json"])["mascotMotions"]["weave_hat"] == shared["weave_hat"]
    # the package still opens: the app reads it as it reads any other
    manifest2, files = lp.read_package(data)
    assert manifest2["id"] == "m-pack" and "stories/m-pack/story.json" in files


def test_a_motion_of_the_story_brings_the_pack_motion_it_is_built_on():
    """PR #12 review 2: the story's own class_count is built on count_up, edited in the Studio. The package carried
    class_count but not count_up: at 0.5 s armR was -0.903 in the preview and +2.327 from the zip (the site's
    count_up). What a story's own motion is built on (base, a track's base) travels too; the story's own entries win."""
    shared = json.loads(lp.SHARED_MOTIONS.read_text(encoding="utf-8"))
    studio = json.loads(json.dumps(shared))
    studio["count_up"]["keys"][0]["armR"] = -0.9  # edited in the Studio, not saved
    own = {"class_count": {"base": "count_up", "dur": 2.0, "keys": [{"t": 0, "headTilt": 0.1}]},
           "duo": {"dur": 1.0, "tracks": {"A": {"base": "class_count", "keys": [{"t": 0}]},
                                          "B": {"base": "weave_hat", "keys": [{"t": 0}]}}}}
    story = _mascot_story(mascotMotions=own)
    story["scenes"][0]["people"]["tanu"]["pose"] = "class_count"
    story["scenes"][0]["cues"][0]["people"] = [{"who": "tanu", "do": "duo.A"}, {"who": "piyo", "do": "duo.B"}]
    data, manifest = lp.build_package(story, motions=studio)
    packed = json.loads(_entries(data)["stories/m-pack/story.json"])["mascotMotions"]
    assert packed["count_up"] == studio["count_up"], "the edited count_up its own class_count is built on"
    assert packed["weave_hat"] == studio["weave_hat"], "a track's base, through the story's own duet"
    assert packed["class_count"] == own["class_count"] and packed["duo"] == own["duo"], "the story's own stay as they are"
    assert manifest["motions"] == sorted(packed)


def test_a_motion_built_on_a_duet_part_brings_the_duet():
    """PR #12 review 4: class_hug is built on hug_duet.A (one part of the duet). The zip carried class_hug but not the
    edited hug_duet: at 0.5 s armR was -1.10 in the preview and +0.15 from the package. A part "<duet>.A" / ".B" is the
    duet, as the player resolves a base (web/src/engine/mascot/keyframes.ts packOrder)."""
    shared = json.loads(lp.SHARED_MOTIONS.read_text(encoding="utf-8"))
    studio = json.loads(json.dumps(shared))
    studio["hug_duet"]["tracks"]["A"][0]["armR"] = -1.1  # edited in the Studio, not saved
    own = {"class_hug": {"base": "hug_duet.A", "dur": 2.0, "keys": [{"t": 0, "headTilt": 0.1}]}}
    story = _mascot_story(mascotMotions=own)
    story["scenes"][0]["people"]["tanu"]["pose"] = "class_hug"
    story["scenes"][0]["cues"] = []
    assert lp.story_mascot_actions(story) == {"class_hug", "idle", "bow"}
    data, manifest = lp.build_package(story, motions=studio)
    packed = json.loads(_entries(data)["stories/m-pack/story.json"])["mascotMotions"]
    assert packed["hug_duet"] == studio["hug_duet"], "the edited duet its own class_hug is built on"
    assert packed["class_hug"] == own["class_hug"]
    assert manifest["motions"] == ["class_hug", "hug_duet"]
    # a pack motion built on a duet part, used by the story, brings it too; a solo motion named like a part is itself
    studio["sway_hug"] = {"dur": 1.0, "base": "hug_bye.B", "keys": [{"t": 0}]}
    studio["wave.A"] = {"dur": 1.0, "keys": [{"t": 0}]}
    story = _mascot_story()
    story["scenes"][0]["people"]["tanu"]["pose"] = "sway_hug"
    story["scenes"][0]["people"]["piyo"]["pose"] = "wave.A"
    story["scenes"][0]["cues"] = []
    data, manifest = lp.build_package(story, motions=studio)
    assert manifest["motions"] == ["hug_bye", "sway_hug", "wave.A"]


def test_a_credit_link_is_text_not_media():
    """PR #12 review: a source link ending in .png (a scan of the original) stopped the package (media outside it)."""
    story = _mascot_story(source="https://example.org/scans/gon_cover.png", author="新美南吉",
                          license="https://creativecommons.org/licenses/by/4.0/legalcode.png")
    story["scenes"][0]["titleCard"] = {"title": "あみもの", "credit": "https://example.org/a.jpg"}
    assert lp.remote_refs(story) == []
    data, manifest = lp.build_package(story)
    text = next(c for c in manifest["credits"] if c["group"] == "text")
    assert "gon_cover.png" in text["detail"]
    lp.read_package(data)
    # media that really is outside the package is still refused
    story["scenes"][0]["lines"][0]["audioUrl"] = "https://example.org/l01.mp3"
    with pytest.raises(lp.PackageError, match="http"):
        lp.build_package(story)
