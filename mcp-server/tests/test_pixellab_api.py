"""PixelLab's API as an optional source of raws (pixellab_api.py), against a stand-in server that keeps the contract of
the official Python SDK `pixellab` 1.0.5 (the request fields it sends, Bearer auth, {"image" | "images", "usage"}
answers, {"detail"} errors): the image lands as a raw + its source record, goes through art.json and the palette
lock, and its provenance names the prompt and the seed and replays byte for byte."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
import numpy as np
from PIL import Image

import pixellab_api as pl
import provenance
import server
from palettes import PALETTES

KEY = "test-secret"
# the fields the SDK sends, per endpoint (pixellab-python 1.0.5)
PIXFLUX = {"description", "image_size", "negative_description", "text_guidance_scale", "outline", "shading", "detail",
           "view", "direction", "isometric", "no_background", "coverage_percentage", "init_image",
           "init_image_strength", "color_image", "seed"}
BITFORGE = PIXFLUX | {"extra_guidance_scale", "skeleton_guidance_scale", "style_strength", "oblique_projection",
                      "style_image", "inpainting_image", "mask_image", "skeleton_keypoints"}
ANIMATE = {"image_size", "description", "action", "negative_description", "text_guidance_scale", "image_guidance_scale",
           "n_frames", "start_frame_index", "view", "direction", "reference_image", "init_images",
           "init_image_strength", "inpainting_images", "mask_images", "color_image", "seed"}
FIELDS = {"generate-image-pixflux": PIXFLUX, "generate-image-bitforge": BITFORGE, "animate-with-text": ANIMATE}


def _png(img: Image.Image) -> dict[str, str]:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return {"type": "base64", "base64": base64.b64encode(buf.getvalue()).decode(), "format": "png"}


def _figure(w: int, h: int, shift: int = 0) -> Image.Image:
    """pixel art as PixelLab sends it: transparent ground, an outlined lantern, colours NEAR the palette (not on it)"""
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    x0, y0, x1, y1 = w // 4, h // 4 + shift, 3 * w // 4, 3 * h // 4 + shift
    for x in range(x0, x1):
        for y in range(y0, min(y1, h)):
            edge = x in (x0, x1 - 1) or y in (y0, y1 - 1)
            im.putpixel((x, y), (40, 25, 20, 255) if edge else (222, 70, 52, 255) if y < (y0 + y1) // 2 else (250, 214, 120, 255))
    return im


class _Api:
    """the stand-in: answers as PixelLab's v1 does and keeps what it was sent"""

    def __init__(self) -> None:
        self.requests: list[tuple[str, dict]] = []
        api = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):  # quiet
                pass

            def _send(self, code: int, body: dict) -> None:
                data = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _auth(self) -> bool:
                if self.headers.get("Authorization") != f"Bearer {KEY}":
                    self._send(401, {"detail": "Invalid API token"})
                    return False
                return True

            def do_GET(self):  # noqa: N802
                if self._auth() and self.path == "/v1/balance":
                    self._send(200, {"type": "usd", "usd": 12.5})

            def do_POST(self):  # noqa: N802
                if not self._auth():
                    return
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                endpoint = self.path.removeprefix("/v1/")
                api.requests.append((endpoint, body))
                if set(body) != FIELDS.get(endpoint, set()):
                    self._send(422, {"detail": [{"loc": ["body"], "msg": f"fields {sorted(set(body) ^ FIELDS.get(endpoint, set()))}"}]})
                    return
                if body.get("description") == "refuse me":
                    self._send(422, {"detail": [{"loc": ["body", "description"], "msg": "not allowed"}]})
                    return
                w, h = body["image_size"]["width"], body["image_size"]["height"]
                if endpoint == "animate-with-text":
                    self._send(200, {"images": [_png(_figure(w, h, i % 2)) for i in range(body["n_frames"])],
                                     "usage": {"type": "usd", "usd": 0.04}})
                else:
                    self._send(200, {"image": _png(_figure(w, h)), "usage": {"type": "usd", "usd": 0.01}})

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}/v1"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()


@pytest.fixture
def api(monkeypatch):
    a = _Api()
    monkeypatch.setenv("PIXELLAB_SECRET", KEY)
    monkeypatch.setenv("PIXELLAB_BASE_URL", a.url)
    yield a
    a.httpd.shutdown()


@pytest.fixture
def story(tmp_path: Path) -> dict[str, Path]:
    public = tmp_path / "public"
    sdir = public / "stories" / "demo"
    sdir.mkdir(parents=True)
    (sdir / "story.json").write_text(json.dumps({"id": "demo", "palette": "jp_story_master", "scenes": []}), "utf-8")
    return {"public": public, "art": tmp_path / "art-src", "story": sdir / "story.json"}


def _colours(path: Path) -> set[str]:
    with Image.open(path) as im:
        px = np.asarray(im.convert("RGBA")).reshape(-1, 4)
        return {"#%02x%02x%02x" % tuple(p[:3]) for p in px if p[3]}


def test_without_a_key_nothing_is_sent_and_the_free_route_is_named(monkeypatch, story) -> None:
    monkeypatch.delenv("PIXELLAB_SECRET", raising=False)
    with pytest.raises(pl.PixelLabError, match="PIXELLAB_SECRET.*free route"):
        pl.generate_item("demo", "lantern", "a red paper lantern", art_root=story["art"], public_root=story["public"])
    assert not story["art"].exists()  # no raw, no art.json


def test_an_item_from_pixellab_is_a_raw_with_its_record_locked_to_the_palette_and_replayable(api, story) -> None:
    res = pl.generate_item("demo", "lantern", "a red paper lantern, pixel art", 24, 32, seed=1234,
                           art_root=story["art"], public_root=story["public"], outline="single color black outline")
    # what was sent: the SDK's pixflux request, the story palette as the forced colours, the seed as given
    endpoint, body = api.requests[-1]
    assert endpoint == "generate-image-pixflux" and body["seed"] == 1234 and body["no_background"] is True
    assert body["image_size"] == {"width": 24, "height": 32}
    swatch = Image.open(io.BytesIO(base64.b64decode(body["color_image"]["base64"]))).convert("RGB")
    palette = {c.lower() for c in PALETTES["jp_story_master"]["colors"]}
    assert {"#%02x%02x%02x" % tuple(c) for c in np.asarray(swatch).reshape(-1, 3)} == palette
    # the raw as PixelLab sent it + its source record (shas, never image data)
    raw = story["art"] / "demo" / "pixellab" / "lantern.png"
    side = raw.with_suffix(".source.json")
    rec = json.loads(side.read_text())
    assert rec["generator"] == "pixellab" and rec["description"] == "a red paper lantern, pixel art" and rec["seed"] == 1234
    assert rec["request"]["color_image"] == {"sha": rec["request"]["color_image"]["sha"], "from": "palette:jp_story_master"}
    assert "base64" not in side.read_text() and rec["usage"]["usd"] == 0.01
    # art.json item → the story's item, every colour on the palette, provenance tracing back to the prompt
    art = json.loads((story["art"] / "demo" / "art.json").read_text())
    assert art["items"] == [{"key": "lantern", "raw": "pixellab/lantern.png", "size": [24, 32]}]
    sj = json.loads(story["story"].read_text())
    assert sj["assets"]["items"]["lantern"] == "/stories/demo/assets/items/lantern.png"
    item = story["public"] / "stories" / "demo" / "assets" / "items" / "lantern.png"
    assert Image.open(item).size == (24, 32) and _colours(item) <= palette and _colours(raw) - palette
    prov = json.loads((item.parent / "provenance.json").read_text())["assets"]["lantern.png"]
    step = prov["steps"][-1]
    assert step["op"] == "relock_palette" and step["input"]["path"].endswith("pixellab/lantern.png")
    assert step["source"]["raw_source"]["generator"] == "pixellab"
    assert step["source"]["raw_source"]["seed"] == 1234
    assert step["source"]["raw_source"]["description"] == "a red paper lantern, pixel art"
    assert provenance.reprocess(item.parent / "provenance.json")["ok"]  # rebuilt from the raw, no second paid call
    from art_manifest import apply_art_manifest

    with pytest.raises(ValueError, match="keys: not in the manifest"):
        apply_art_manifest(story["art"] / "demo" / "art.json", public_root=story["public"], keys=["nope"])
    assert res["usd"] == 0.01 and res["seed"] == 1234 and not res["problems"]
    # a raw is never overwritten by accident (it may be in git): another key, or replace=True
    with pytest.raises(pl.PixelLabError, match="exists"):
        pl.generate_item("demo", "lantern", "again", 24, 32, art_root=story["art"], public_root=story["public"])
    assert len(api.requests) == 1  # refused before the paid call


def test_a_style_image_asks_bitforge_and_a_seed_of_zero_is_picked_and_written_down(api, story, tmp_path) -> None:
    style = tmp_path / "style.png"
    _figure(32, 32).save(style)
    pl.generate_item("demo", "bell", "a temple bell", 32, 32, style_image=str(style), art_root=story["art"],
                     public_root=story["public"])
    endpoint, body = api.requests[-1]
    assert endpoint == "generate-image-bitforge" and body["style_image"]["type"] == "base64"
    rec = json.loads((story["art"] / "demo" / "pixellab" / "bell.source.json").read_text())
    assert body["seed"] > 0 and rec["seed"] == body["seed"]  # the same request can be sent again
    assert rec["request"]["style_image"]["from"] == str(style)


def test_an_animation_becomes_a_sprite_with_its_clip(api, story, tmp_path) -> None:
    ref = tmp_path / "ref.png"
    _figure(48, 48).save(ref)
    res = pl.animate_sprite("demo", "lantern_sway", str(ref), "sway in the wind", n_frames=4, width=48, height=48,
                            clip="sway", art_root=story["art"], public_root=story["public"])
    endpoint, body = api.requests[-1]
    assert endpoint == "animate-with-text" and body["n_frames"] == 4 and body["reference_image"]["type"] == "base64"
    raw = story["art"] / "demo" / "pixellab" / "lantern_sway.png"
    assert Image.open(raw).size == (4 * 48, 48)
    art = json.loads((story["art"] / "demo" / "art.json").read_text())
    assert art["characters"][0] == {"key": "lantern_sway", "raw": "pixellab/lantern_sway.png", "kind": "frames",
                                    "frames": 4, "frame": [48, 48], "clip": "sway", "fps": 8.0}
    sdir = story["public"] / "stories" / "demo" / "assets" / "sprites" / "lantern_sway"
    meta = json.loads((sdir / "meta.json").read_text())
    assert meta["frameCount"] == 4 and set(meta["clips"]) == {"sway", "idle"} and meta["scale"] == 1.0
    assert json.loads(story["story"].read_text())["assets"]["sprites"]["lantern_sway"].endswith("lantern_sway/meta.json")
    step = json.loads((sdir.parent / "provenance.json").read_text())["assets"]["lantern_sway"]["steps"][-1]
    assert step["source"]["raw_source"]["action"] == "sway in the wind"
    assert provenance.reprocess(sdir.parent / "provenance.json")["ok"]
    assert not res["problems"]


def test_pixellab_refusals_come_back_with_their_detail(api, story, monkeypatch) -> None:
    with pytest.raises(pl.PixelLabError, match="HTTP 422.*not allowed"):
        pl.generate_image("refuse me", 32, 32)
    monkeypatch.setenv("PIXELLAB_SECRET", "wrong")
    with pytest.raises(pl.PixelLabError, match="HTTP 401 \\(the key: PIXELLAB_SECRET\\).*Invalid API token"):
        pl.balance()
    monkeypatch.setenv("PIXELLAB_SECRET", KEY)
    assert pl.balance()["usd"] == 12.5
    with pytest.raises(pl.PixelLabError, match="direction 'up'"):
        pl.generate_image("a fox", 32, 32, direction="up")  # checked here: nothing sent
    with pytest.raises(pl.PixelLabError, match="key 'Bad Key'"):
        pl.generate_item("demo", "Bad Key", "a fox", art_root=story["art"], public_root=story["public"])
    monkeypatch.setenv("PIXELLAB_BASE_URL", "http://127.0.0.1:9/v1")  # nothing listens there
    with pytest.raises(pl.PixelLabError, match="no answer"):
        pl.balance()


def _call(name: str, args: dict) -> tuple[bool, dict]:
    """through the MCP server, in a process of its own with the paid toolset on (the env of this test)"""
    code = ("import asyncio, json, sys, server; r = asyncio.run(server.mcp.call_tool(sys.argv[1], json.loads(sys.argv[2])));"
            "print(json.dumps({'err': bool(r.is_error), 'text': r.content[0].text}))")
    env = {**os.environ, "JP_STUDIO_TOOLSETS": "paid"}
    res = subprocess.run([sys.executable, "-c", code, name, json.dumps(args)], cwd=Path(server.__file__).parent, env=env,
                         capture_output=True, text=True, timeout=120)
    assert res.returncode == 0, res.stderr
    out = json.loads(res.stdout.strip().splitlines()[-1])
    return out["err"], json.loads(out["text"])


def test_without_a_key_the_paid_tools_are_not_listed() -> None:
    if "paid" in server.ENABLED_TOOLSETS:
        pytest.skip("PIXELLAB_SECRET is set here")
    names = {t.name for t in asyncio.run(server.mcp.list_tools())}
    assert not names & {"pixellab_api_generate", "pixellab_api_animate"}


def test_the_tools_answer_an_error_without_a_key_and_write_a_loose_raw_with_one(api, monkeypatch, tmp_path) -> None:
    monkeypatch.delenv("PIXELLAB_SECRET", raising=False)
    err, data = _call("pixellab_api_generate", {"description": "a fox", "out_path": str(tmp_path / "fox.png")})
    assert err and "PIXELLAB_SECRET" in data["error"]
    monkeypatch.setenv("PIXELLAB_SECRET", KEY)
    err, data = _call("pixellab_api_generate", {"description": "a fox", "out_path": str(tmp_path / "fox.png"),
                                                "palette": "jp_story_master", "width": 40, "height": 40})
    assert not err and Path(data["raw"]).is_file() and Path(data["source"]).is_file() and data["frame"] == [40, 40]
    err, data = _call("pixellab_api_animate", {"reference_image": data["raw"], "action": "walk",
                                               "out_path": str(tmp_path / "fox_walk.png"), "n_frames": 6})
    assert not err and data["frames"] == 6 and Image.open(data["raw"]).size == (6 * 64, 64)
    err, data = _call("pixellab_api_generate", {"description": "a fox"})
    assert err and "story + key" in data["error"]
    sent = len(api.requests)
    err, data = _call("pixellab_api_generate", {"description": "a fox", "out_path": str(tmp_path / "fox.png")})
    assert err and "exists" in data["error"] and len(api.requests) == sent  # nothing billed for a refused write
