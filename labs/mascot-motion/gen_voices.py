#!/usr/bin/env python3
"""Voice every say()/sayW() line of demo.js (placeholder voices: Gemini TTS; the repo's VOICEVOX takes over later).

    cd mcp-server && uv run python ../labs/mascot-motion/gen_voices.py [--check]

Writes audio/<hash>.wav (trimmed, normalised) and audio/manifest.json:
    { "<ruby line>": {"file": "audio/<hash>.wav", "dur": s, "env": [0..1 per 1/30 s], "voice": "tanu"} }
`env` (loudness per video frame) drives the mouth: vowels from the kana, closed when the voice is quiet.
Cached by (voice, style, text): re-running only voices new or edited lines. --check transcribes every clip.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE / "audio"
MODEL = "gemini-2.5-flash-preview-tts"
API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

VOICES = {
    "tanu": ("Puck", "Say this in a cheerful, bright, energetic young boy's voice, like a cute cartoon tanuki"),
    "piyo": ("Leda", "Say this in a very cute, high-pitched, bubbly little chick's voice, excited and quick"),
    "daifuku": ("Achernar", "Say this in a soft, sweet, slightly sleepy, squishy little voice"),
    "narr": ("Sulafat", "Narrate this gently and warmly, like a storyteller reading a picture book to small children, calm pace"),
}
SAY = re.compile(r'sayW?\((null|(?:close\.|cast\.)?(?:tanu|piyo|daifuku)),\s*"([^"]+)"')


def plain(ruby: str) -> str:
    return re.sub(r"\{([^|}]+)\|[^}]+\}", r"\1", ruby)


def lines() -> list[tuple[str, str]]:
    out, seen = [], set()
    for who, ruby in SAY.findall((HERE / "demo.js").read_text(encoding="utf-8")):
        who = "narr" if who == "null" else who.split(".")[-1]
        if ruby not in seen:
            seen.add(ruby)
            out.append((who, ruby))
    return out


def post(model: str, body: dict) -> dict:
    for attempt in range(6):
        r = subprocess.run(["curl", "-s", "-m", "120", API.format(model=model), "-H", "x-goog-api-key: dummy",
                            "-H", "Content-Type: application/json", "--data-binary", "@-"],
                           input=json.dumps(body).encode(), capture_output=True)
        try:
            d = json.loads(r.stdout or b"{}")
        except json.JSONDecodeError:
            d = {"error": {"message": r.stdout[:200].decode(errors="replace")}}
        if "error" in d and "PerDay" in json.dumps(d["error"]):
            return d  # daily quota of this model is spent: the caller moves on to the next model
        if "error" in d and d["error"].get("code") in (429, 500, 503):
            wait = 15 * (attempt + 1)
            print(f"  {d['error'].get('code')}: retry in {wait}s", flush=True)
            time.sleep(wait)
            continue
        return d
    return d


# free-tier TTS quota is 10 requests per model per day: each voice keeps to its own model order
MODELS = {
    "tanu": [MODEL, "gemini-3.1-flash-tts-preview", "gemini-3.8-flash-tts"],
    "piyo": [MODEL, "gemini-3.1-flash-tts-preview", "gemini-3.8-flash-tts"],
    "narr": [MODEL, "gemini-3.1-flash-tts-preview", "gemini-3.8-flash-tts"],
    "daifuku": ["gemini-3.8-flash-lite-tts", "gemini-3.1-flash-tts-preview"],
}
# these models read a style prompt ALOUD and refuse system instructions: send the bare line (the voice carries it)
NO_STYLE = {"gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"}


def synth(who: str, text: str) -> np.ndarray:
    """Try each TTS model (separate quotas); very short interjections sometimes come back empty: retry."""
    voice, style = VOICES[who]
    last = None
    for model in MODELS[who]:
        for attempt in range(3):
            prompt = text if model in NO_STYLE else f"{style}: {text}" if attempt < 2 else f"{style}. Read only the Japanese words: {text}"
            body = {"contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"responseModalities": ["AUDIO"],
                                         "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
            d = post(model, body)
            last = d
            if d.get("error", {}).get("code") == 429:
                print(f"  {model}: daily quota spent", flush=True)
                break  # this model's quota is spent: next model
            try:
                data = d["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
            except (KeyError, IndexError):
                time.sleep(2)
                continue
            x = np.frombuffer(base64.b64decode(data), dtype="<i2").astype(np.float32) / 32768.0
            spoken = len(tidy(x.copy())) / 24000
            if spoken > 2.5 * (0.16 * len(text) + 0.6):  # the style prompt was read aloud
                print(f"  {model}: {spoken:.1f}s is too long for '{text}', retrying", flush=True)
                continue
            synth.model = model
            return x
    raise RuntimeError(json.dumps(last)[:400])


def tidy(x: np.ndarray, sr: int = 24000) -> np.ndarray:
    a = np.abs(x)
    loud = np.where(a > 0.02)[0]
    if len(loud):
        x = x[max(0, loud[0] - int(0.04 * sr)): loud[-1] + int(0.08 * sr)]
    peak = float(np.max(np.abs(x))) or 1.0
    x = x * (0.7 / peak)
    fade = int(0.01 * sr)
    x[:fade] *= np.linspace(0, 1, fade)
    x[-fade:] *= np.linspace(1, 0, fade)
    return x


def envelope(x: np.ndarray, sr: int = 24000, fps: int = 30) -> list[float]:
    hop = sr // fps
    n = int(np.ceil(len(x) / hop))
    rms = np.array([np.sqrt(np.mean(x[i * hop:(i + 1) * hop] ** 2) + 1e-12) for i in range(n)])
    rms = rms / (rms.max() or 1)
    return [round(float(v), 2) for v in rms]


def save_wav(path: Path, x: np.ndarray, sr: int = 24000) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def transcribe(path: Path) -> str:
    body = {"contents": [{"parts": [
        {"inline_data": {"mime_type": "audio/wav", "data": base64.b64encode(path.read_bytes()).decode()}},
        {"text": "Transcribe this Japanese audio exactly, in Japanese. Output only the transcription."}]}]}
    d = post("gemini-3.8-flash", body)
    try:
        return d["candidates"][0]["content"]["parts"][0]["text"].strip()
    except (KeyError, IndexError):
        return "?" + json.dumps(d)[:200]


def main() -> None:
    OUT.mkdir(exist_ok=True)
    mpath = OUT / "manifest.json"
    manifest = json.loads(mpath.read_text(encoding="utf-8")) if mpath.exists() else {}
    todo = lines()
    for who, ruby in todo:
        text = plain(ruby)
        voice, style = VOICES[who]
        key = hashlib.sha1(f"{MODEL}|{voice}|{style}|{text}".encode()).hexdigest()[:12]
        f = OUT / f"{who}_{key}.wav"
        if ruby in manifest and manifest[ruby].get("key") == key and f.exists():
            continue
        print(f"{who:8s} {text}", flush=True)
        x = tidy(synth(who, text))
        save_wav(f, x)
        manifest[ruby] = {"file": f"audio/{f.name}", "dur": round(len(x) / 24000, 3), "env": envelope(x), "voice": who, "key": key, "model": synth.model}
        mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
        time.sleep(1.5)
    live = {r for _, r in todo}
    for r in list(manifest):
        if r not in live:
            del manifest[r]
    mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(manifest)} lines voiced, total {sum(v['dur'] for v in manifest.values()):.1f} s")
    if "--check" in sys.argv:
        for r, v in manifest.items():
            print(f"{plain(r):24s} -> {transcribe(HERE / v['file'])}", flush=True)
            time.sleep(1)


if __name__ == "__main__":
    main()
