#!/usr/bin/env python3
"""Voice タヌ劇場 (theater.js) with a LOCAL VOICEVOX engine, with exact mora lip sync.

    cd mcp-server && uv run python ../labs/mascot-motion/gen_voices_vv.py

Every say()/sayW() call names its role voice: say(who, "{漢字|かな}…", "Tiếng Việt", "ojii").
Writes audio/vv_<role>_<hash>.wav and audio/theater.json:
    { "<role>|<ruby>": {"file", "dur", "mouth": "0.10:a 0.24:i ..."} }
The mouth timeline comes from the same audio_query that made the clip (mcp-server/lipsync.py).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "mcp-server"))
from voicevox_client import synthesize_line  # noqa: E402

# role -> (speaker id, speed, pitch, intonation)
VOICES = {
    "neko": (57, 1.0, 0.0, 1.2),      # 猫使アル うきうき
    "tanu": (3, 1.0, 0.0, 1.15),      # ずんだもん ノーマル
    "ojii": (42, 1.12, 0.0, 1.05),    # ちび式じい
    "daifuku": (80, 1.2, 0.0, 1.1),   # もち子さん のんびり
    "obaa": (20, 1.05, -0.03, 1.0),   # もち子さん ノーマル (a little lower)
    "piyo": (8, 1.05, 0.02, 1.2),     # 春日部つむぎ
    "musume": (14, 1.0, 0.0, 1.0),    # 冥鳴ひまり
    "tsuru": (14, 0.95, 0.0, 0.95),   # the crane is the same girl
    "narr": (84, 1.0, 0.0, 1.05),     # 青山龍星 しっとり
    "tanu_sad": (76, 0.95, -0.01, 0.95),   # ずんだもん なみだめ (またね)
    "daifuku_cry": (77, 1.0, 0.0, 1.0),    # もち子さん 泣き
    "piyo_sad": (8, 0.9, -0.04, 0.85),     # 春日部つむぎ has one style: slower, lower, flatter
}
# what OpenJTalk misreads -> what to send instead (captions keep the kanji): 戸を read as へ, 降り as おり (降りる)
TTS_FIX = [("戸を", "とを"), ("雨が降り", "雨がふり")]
SAY = re.compile(r'sayW?\([^,]+,\s*"([^"]+)",\s*"[^"]*",\s*"(\w+)"')


def plain(ruby: str) -> str:
    return re.sub(r"\{([^|}]+)\|[^}]+\}", r"\1", ruby)


async def main() -> None:
    out = HERE / "audio"
    page = sys.argv[1] if len(sys.argv) > 1 else "theater"
    mpath = out / f"{page}.json"
    manifest = json.loads(mpath.read_text(encoding="utf-8")) if mpath.exists() else {}
    seen = set()
    for ruby, role in SAY.findall((HERE / f"{page}_src.js").read_text(encoding="utf-8")):
        key = f"{role}|{ruby}"
        if key in seen:
            continue
        seen.add(key)
        sid, speed, pitch, inton = VOICES[role]
        text = plain(ruby).replace(" ", "")  # 分かち書き spaces are for the captions; VOICEVOX would pause at each
        for a, b in TTS_FIX:
            text = text.replace(a, b)
        h = hashlib.sha1(f"{sid}|{speed}|{pitch}|{inton}|{text}".encode()).hexdigest()[:10]
        f = out / f"vv_{role}_{h}.wav"  # shared between pages: the same line in the same voice is one clip
        if key in manifest and manifest[key].get("hash") == h and f.exists():
            continue
        r = await synthesize_line(text, sid, f, speed_scale=speed, pitch_scale=pitch, intonation_scale=inton, pre_phoneme_length=0.05, post_phoneme_length=0.12)
        manifest[key] = {"file": f"audio/{f.name}", "dur": round(r["duration_sec"], 3), "mouth": r["mouth"], "hash": h}
        print(f"{role:8s} {r['duration_sec']:.2f}s {text}", flush=True)
    for k in list(manifest):
        if k not in seen:
            del manifest[k]
    mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(manifest)} lines, {sum(v['dur'] for v in manifest.values()):.1f} s")


if __name__ == "__main__":
    asyncio.run(main())
