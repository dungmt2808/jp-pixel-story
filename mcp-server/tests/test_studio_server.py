"""Tests for labs/mascot-motion/studio_server.py (P0 safety & concurrency)."""

from __future__ import annotations

import importlib.util
import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path


def _load_studio_server():
    path = Path(__file__).resolve().parents[2] / "labs" / "mascot-motion" / "studio_server.py"
    spec = importlib.util.spec_from_file_location("studio_server", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


studio_server = _load_studio_server()


def _http_json(url: str, method: str = "GET", body: dict | None = None, headers: dict[str, str] | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = dict(headers or {})
    if data is not None:
        req_headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=req_headers)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))


def test_write_json_concurrent_atomic_no_tmp_leftover(tmp_path: Path) -> None:
    target = tmp_path / "motions.json"
    errors: list[Exception] = []

    def worker(idx: int) -> None:
        try:
            for step in range(8):
                studio_server.write_json(target, {"worker": idx, "step": step})
        except Exception as exc:  # pragma: no cover
            errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert not errors
    loaded = json.loads(target.read_text(encoding="utf-8"))
    assert "worker" in loaded and "step" in loaded
    leftover_tmps = list(tmp_path.glob("*.tmp"))
    assert leftover_tmps == []


def test_origin_host_guard_and_ai_key_status(tmp_path: Path, monkeypatch) -> None:
    for var in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "STUDIO_AI_PROXY"):
        monkeypatch.delenv(var, raising=False)

    gemini_calls: list[str] = []
    monkeypatch.setattr(studio_server, "gemini", lambda prompt, temp: gemini_calls.append(prompt) or ("{}", "mock"))

    class TmpHandler(studio_server.Handler):
        root = tmp_path

    srv = ThreadingHTTPServer(("127.0.0.1", 0), TmpHandler)
    port = srv.server_port
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{port}"

        code, status_no_key = _http_json(f"{base}/api/status")
        assert code == 200
        assert status_no_key["ok"] is True
        assert status_no_key["ai"] is False

        # Cross-origin / wrong-port / Sec-Fetch-Site must be blocked with 403
        code, err = _http_json(
            f"{base}/api/save/motions.json",
            method="PUT",
            body={"a": 1},
            headers={"Origin": "https://evil.example"},
        )
        assert code == 403
        assert err["error"] == "forbidden origin"

        code, _ = _http_json(
            f"{base}/api/export",
            method="POST",
            body={"name": "test", "files": {}},
            headers={"Origin": "http://127.0.0.1:9999"},
        )
        assert code == 403

        code, _ = _http_json(
            f"{base}/api/ai",
            method="POST",
            body={"prompt": "jump"},
            headers={"Sec-Fetch-Site": "cross-site"},
        )
        assert code == 403

        # Missing API key fails fast with 400 and never calls gemini()
        code, ai_err = _http_json(
            f"{base}/api/ai",
            method="POST",
            body={"prompt": "jump", "n": 1},
            headers={"Origin": base},
        )
        assert code == 400
        assert "GEMINI_API_KEY" in ai_err["error"]
        assert gemini_calls == []

        # Valid same-origin PUT succeeds and writes inside tmp_path
        code, saved = _http_json(
            f"{base}/api/save/motions.json",
            method="PUT",
            body={"ok": True},
            headers={"Origin": base},
        )
        assert code == 200
        assert saved == {"saved": "motions.json"}
        assert json.loads((tmp_path / "motions.json").read_text(encoding="utf-8")) == {"ok": True}

        # With GEMINI_API_KEY configured, /api/status reports ai: True
        monkeypatch.setenv("GEMINI_API_KEY", "test-key")
        code, status_with_key = _http_json(f"{base}/api/status")
        assert code == 200
        assert status_with_key["ai"] is True
    finally:
        srv.shutdown()
        srv.server_close()
        thread.join(timeout=5)
