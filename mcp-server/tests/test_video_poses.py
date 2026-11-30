"""Poses from a 'beside the master' picture and from a locked-camera clip (pixel_video_poses)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw

from pixel_video_poses import colour_lock, feet, from_beside, from_clip, head_size, key_figures, prescale_for, rescale_to_head

GREEN = (0, 255, 0)
VIDEO_GREEN = (10, 245, 18)  # a video model's green is never exactly #00FF00


def _figure(d: ImageDraw.ImageDraw, x: int, ground: int, height: int, *, arm_up: bool = False) -> None:
    """A blocky character: head, body, legs; one arm hangs or is raised."""
    w = height // 3
    d.ellipse([x, ground - height, x + w, ground - height + w], fill=(240, 200, 170), outline=(58, 36, 24), width=3)
    d.rectangle([x - 5, ground - height + w, x + w + 5, ground - height // 3], fill=(120, 70, 50), outline=(58, 36, 24), width=3)
    d.rectangle([x, ground - height // 3, x + w, ground], fill=(40, 45, 80), outline=(58, 36, 24), width=3)
    if arm_up:
        d.rectangle([x + w + 5, ground - height - 10, x + w + 20, ground - height + w + 10], fill=(120, 70, 50))
    else:
        d.rectangle([x + w + 5, ground - height + w, x + w + 20, ground - height // 2], fill=(120, 70, 50))


def test_key_figures_clears_backdrop_enclosed_by_the_figure():
    """Green between the legs (or inside a lantern's handle) is backdrop too, not a black blob."""
    im = Image.new("RGB", (300, 300), VIDEO_GREEN)
    d = ImageDraw.Draw(im)
    d.rectangle([100, 60, 200, 280], fill=(40, 45, 80), outline=(58, 36, 24), width=4)
    d.rectangle([130, 200, 170, 276], fill=VIDEO_GREEN)  # the gap between the legs, closed below by the outline
    fig = key_figures(im)[0]
    gap = fig[205:270, 135:165]
    assert not (gap[:, :, 3] > 0).any()
    assert (fig[100:150, 110:190, 3] > 0).all()  # the body itself stays


def test_key_figures_drops_specks_and_a_watermark():
    im = Image.new("RGB", (400, 300), VIDEO_GREEN)
    d = ImageDraw.Draw(im)
    _figure(d, 100, 280, 200)
    d.polygon([(370, 270), (375, 260), (380, 270), (375, 280)], fill=(230, 255, 230))  # the provider's sparkle
    figs = key_figures(im)
    assert len(figs) == 1
    a = figs[0][:, :, 3] > 0
    assert not a[255:285, 360:395].any()
    x, g, top, h = feet(figs[0])
    assert g == 280 and 195 <= h <= 215


def test_beside_takes_the_master_as_the_ruler(tmp_path: Path):
    im = Image.new("RGB", (900, 600), GREEN)
    d = ImageDraw.Draw(im)
    _figure(d, 100, 560, 400)                 # the master, reproduced at 400 px
    _figure(d, 600, 560, 400, arm_up=True)    # the new pose beside it
    im.save(tmp_path / "gen.png")
    res = from_beside(tmp_path / "gen.png", tmp_path / "pose.png", ref_height=800)
    assert res["warning"] is None and abs(res["scale"] - 2.0) < 0.03
    pose = np.array(Image.open(tmp_path / "pose.png"))
    fig = key_figures(pose)[0]
    _, g, _, h = feet(fig)
    assert abs(h - 2 * 421) < 30  # raised arm included, at the reference scale
    assert abs(g - (1254 - 18)) <= 2  # on the ground line


def test_colour_lock_snaps_noise_to_master_colours():
    master = np.zeros((40, 40, 4), np.uint8)
    master[:20, :, :3] = (120, 70, 50)
    master[20:, :, :3] = (40, 45, 80)
    master[:, :, 3] = 255
    rng = np.random.default_rng(1)
    noisy = master.copy()
    noisy[:, :, :3] = np.clip(master[:, :, :3].astype(int) + rng.integers(-12, 13, (40, 40, 3)), 0, 255)
    locked = colour_lock(noisy, master, colours=4)
    assert len({tuple(p) for p in locked[:, :, :3].reshape(-1, 3)}) <= 4
    assert np.abs(locked[:, :, :3].astype(int) - master[:, :, :3]).max() <= 8



def test_colour_lock_keeps_small_rosy_cheeks():
    """Median cut merges a small flat area into the skin around it; the cheeks must survive (AGENTS.md #8)."""
    master = np.zeros((200, 200, 4), np.uint8)
    master[:, :, :3] = (252, 204, 156)  # skin
    master[:100, :, :3] = (66, 52, 44)  # hair
    master[150:200, :100, :3] = (82, 99, 117)  # clothes
    master[120:126, 40:50, :3] = (246, 150, 120)  # one small blush (0.15%)
    master[:, :, 3] = 255
    frame = master.copy()
    frame[120:126, 40:50, :3] = (240, 166, 140)  # the video's paler blush
    locked = colour_lock(frame, master, colours=3)
    assert tuple(locked[123, 45, :3]) == (246, 150, 120)
    assert tuple(locked[60, 60, :3]) == (66, 52, 44)

@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
def test_clip_frames_share_one_scale_and_ground(tmp_path: Path):
    frames = tmp_path / "f"
    frames.mkdir()
    for i in range(12):
        im = Image.new("RGB", (320, 240), VIDEO_GREEN)
        _figure(ImageDraw.Draw(im), 120, 220, 150, arm_up=i >= 6)
        im.save(frames / f"{i:03d}.png")
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "12", "-i", str(frames / "%03d.png"),
                    "-pix_fmt", "yuv420p", str(clip)], check=True)
    res = from_clip(clip, tmp_path / "out", {"wave": [0.75]}, ref_height=600)
    assert abs(res["scale"] - 600 / res["restHeight"]) < 1e-3 and "_warnings" not in res["files"]
    fig = key_figures(Image.open(res["files"]["wave"][0]))[0]
    _, g, _, h = feet(fig)
    assert abs(g - (1254 - 18)) <= 4
    assert h > 600 + 20  # the raised arm reaches above the standing height


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
def test_two_characters_in_one_clip_get_their_own_scales(tmp_path: Path):
    frames = tmp_path / "f"
    frames.mkdir()
    for i in range(12):
        im = Image.new("RGB", (400, 240), VIDEO_GREEN)
        d = ImageDraw.Draw(im)
        _figure(d, 60, 220, 160, arm_up=i >= 6)    # left: taller, waves later
        _figure(d, 260, 220, 120)                   # right: shorter, stands still
        im.save(frames / f"{i:03d}.png")
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "12", "-i", str(frames / "%03d.png"),
                    "-pix_fmt", "yuv420p", str(clip)], check=True)
    cast = [{"name": "jii", "ref_height": 640}, {"name": "baa", "ref_height": 600}]
    res = from_clip(clip, tmp_path / "out", {"jii:wave": [0.75], "baa:stand": [0.75]}, cast=cast)
    assert "warnings" not in res
    assert [c["name"] for c in res["cast"]] == ["jii", "baa"]
    jii = key_figures(Image.open(res["files"]["jii:wave"][0]))[0]
    baa = key_figures(Image.open(res["files"]["baa:stand"][0]))[0]
    assert feet(jii)[3] > 640 + 20          # the left one, waving, at its own scale
    assert abs(feet(baa)[3] - 600) <= 12    # the right one, standing, at its own scale
    assert Path(res["files"]["jii:wave"][0]).name == "raw_vid_jii_wave.png"


def _skin_figure(size: int, x: int, ground: int, height: int) -> Image.Image:
    """A figure with a skin-coloured round face (the head colour the zoom check measures)."""
    im = Image.new("RGB", (size, size), VIDEO_GREEN)
    d = ImageDraw.Draw(im)
    w, line = height // 3, max(2, height // 50)  # the outline grows with the figure, as in a zoomed video
    d.ellipse([x, ground - height, x + w, ground - height + w], fill=(250, 205, 166), outline=(58, 36, 24), width=line)
    d.rectangle([x - 5, ground - height + w, x + w + 5, ground], fill=(120, 70, 50), outline=(58, 36, 24), width=line)
    return im


def test_head_size_scales_linearly_with_the_figure():
    small = key_figures(_skin_figure(400, 100, 380, 150))[0]
    big = key_figures(_skin_figure(400, 100, 380, 300))[0]
    ratio = head_size(big, "#facda6") / head_size(small, "#facda6")
    assert abs(ratio - 2.0) < 0.1


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
def test_clip_undoes_a_camera_push_in(tmp_path: Path):
    frames = tmp_path / "f"
    frames.mkdir()
    for i in range(12):  # the "camera" pushes in by 1.25x half way through the clip
        h = 150 if i < 6 else 188
        _skin_figure(400, 120, 380, h).save(frames / f"{i:03d}.png")
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "12", "-i", str(frames / "%03d.png"),
                    "-pix_fmt", "yuv420p", str(clip)], check=True)
    cast = [{"name": "jii", "ref_height": 600, "head": "#facda6"}]
    res = from_clip(clip, tmp_path / "out", {"jii:late": [0.75]}, cast=cast)
    assert abs(res["zoom"]["jii:late"] - 1.25) < 0.06
    fig = key_figures(Image.open(res["files"]["jii:late"][0]))[0]
    assert abs(feet(fig)[3] - 600) <= 20  # back at the reference scale, not 1.25x


def test_rescale_to_head_brings_an_oversized_pose_to_the_sheet_scale(tmp_path: Path):
    _skin_figure(800, 200, 760, 600).save(tmp_path / "big.png")
    ref = head_size(key_figures(_skin_figure(800, 200, 760, 400))[0], "#facda6")
    res = rescale_to_head([tmp_path / "big.png"], [tmp_path / "fixed.png"], ref_head=ref, colour="#facda6",
                          canvas=(800, 800))
    assert abs(res["scale"] - 400 / 600) < 0.03
    fig = key_figures(Image.open(tmp_path / "fixed.png"))[0]
    assert abs(feet(fig)[3] - 400) <= 12


def test_prescale_for_measures_oversized_poses(tmp_path: Path):
    _skin_figure(800, 200, 760, 400).save(tmp_path / "ref.png")
    _skin_figure(800, 200, 760, 520).save(tmp_path / "kneel_drawn_big.png")
    _skin_figure(800, 200, 760, 400).save(tmp_path / "stand.png")
    f = prescale_for([tmp_path / "kneel_drawn_big.png", tmp_path / "stand.png"], tmp_path / "ref.png", "#facda6")
    assert abs(f["kneel_drawn_big.png"] - 400 / 520) < 0.03
    assert abs(f["stand.png"] - 1.0) < 0.03
