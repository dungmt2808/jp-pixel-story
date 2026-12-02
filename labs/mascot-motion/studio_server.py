#!/usr/bin/env python3
"""Local server for the Mascot Studio (studio.html).

    python3 studio_server.py            # http://127.0.0.1:8765/studio.html
    python3 studio_server.py --port 9000

Serves this folder and adds three endpoints, all bound to 127.0.0.1:
  PUT  /api/save/<motions.json | characters.json | scenes.json>   write the studio's data (JSON checked first)
  POST /api/export   {"name", "files": {"spritesheet.png": dataURL, "meta.json": obj, "preview.gif": dataURL}}
                     -> export/<name>/ (sprite sheet + meta.json in the main engine's format, GIF preview)
  POST /api/ai       {"prompt", "n"} -> {"texts": [...], "model"}: Gemini writes motion / character JSON.
                     The studio builds the prompt (schema, ranges, examples) and checks the answer itself.
                     Key: GEMINI_API_KEY (or GOOGLE_API_KEY); without one the request goes out unauthenticated,
                     which works where a proxy adds the key.
Without this server the studio still runs from any static server (edit, preview, download files, copy the AI prompt).
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
SAVABLE = {"motions.json", "characters.json", "scenes.json"}
EXPORT_FILES = {"spritesheet.png", "meta.json", "preview.gif"}
MODELS = [m for m in os.environ.get("STUDIO_MODELS", "gemini-flash-latest,gemini-3.8-flash,gemini-3-flash-preview,gemini-3.5-flash,gemini-3.1-flash-lite,gemini-pro-latest").split(",") if m]
API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


def has_ai_credentials() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or os.environ.get("STUDIO_AI_PROXY"))


def is_local_request(headers, server_port: int) -> bool:
    host = headers.get("Host")
    if host:
        parsed_host = urllib.parse.urlsplit(f"//{host}")
        if (parsed_host.hostname or "").lower() not in LOCAL_HOSTS:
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
    text = json.dumps(obj, ensure_ascii=False, indent=1) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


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


class Handler(SimpleHTTPRequestHandler):
    root: Path = HERE

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(self.root), **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):  # quieter: only API calls
        if "/api/" in (args[0] if args else ""):
            super().log_message(fmt, *args)

    def reply(self, code: int, obj) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 64 * 1024 * 1024:
            raise ValueError("body too large")
        return json.loads(self.rfile.read(n) or b"null")

    def do_GET(self):
        if self.path.split("?")[0] == "/api/status":
            return self.reply(200, {"ok": True, "ai": has_ai_credentials(), "models": MODELS})
        return super().do_GET()

    def do_PUT(self):
        if not is_local_request(self.headers, self.server.server_port):
            return self.reply(403, {"error": "forbidden origin"})
        m = re.fullmatch(r"/api/save/([\w.]+)", self.path)
        if not m or m.group(1) not in SAVABLE:
            return self.reply(404, {"error": "unknown file"})
        try:
            obj = self.body()
            if not isinstance(obj, dict):
                raise ValueError("expected a JSON object")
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
        if self.path == "/api/export":
            name = str(req.get("name", ""))
            if not re.fullmatch(r"[a-z0-9_.-]{1,64}", name):
                return self.reply(400, {"error": "name: a-z 0-9 _ . -"})
            out = self.root / "export" / name
            out.mkdir(parents=True, exist_ok=True)
            written = []
            for fname, content in (req.get("files") or {}).items():
                if fname not in EXPORT_FILES:
                    continue
                if fname.endswith(".json"):
                    write_json(out / fname, content)
                else:
                    (out / fname).write_bytes(data_url_bytes(content))
                written.append(f"export/{name}/{fname}")
            return self.reply(200, {"written": written})
        if self.path == "/api/ai":
            if not has_ai_credentials():
                return self.reply(400, {"error": "GEMINI_API_KEY chưa được cấu hình (hoặc đặt STUDIO_AI_PROXY=1 nếu dùng proxy)"})
            prompt = str(req.get("prompt", ""))
            n = max(1, min(3, int(req.get("n", 1))))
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


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Mascot Studio: http://127.0.0.1:{args.port}/studio.html")
    srv.serve_forever()


if __name__ == "__main__":
    main()
