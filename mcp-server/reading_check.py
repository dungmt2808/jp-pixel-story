"""Does a VOICEVOX clip say the furigana its line shows?

A line is voiced from its plain words (jaPlain) or its reading (ttsText), never from the furigana, so VOICEVOX can read a
word otherwise than the line shows it — {日本|にほん} heard ニッポン, {十分|じゅっぷん} heard ジュウブン, {一日|ついたち} heard
イチニチ — and nothing said so. VOICEVOX answers what it will say (audio_query: the moras of each accent phrase); each
furigana reading must be in it.

Both sides are compared as VOICEVOX spells sounds: katakana, long vowels as it writes them (おう → オオ, えい → エエ),
ヲ → オ, ヂ/ヅ → ジ/ズ, ー → the vowel before it. A miss is a warning, not an error: the fix is a reading (set_line
reading / the Studio's Cách đọc) and a new voice.
"""

from __future__ import annotations

import re
from typing import Any

RUBY = re.compile(r"\{([^{}|]+)\|([^{}|]+)\}")
KANJI = re.compile(r"[㐀-䶿一-鿿豈-﫿々〆ヶ]")

_VOWEL_ROWS = {
    "ア": "アカガサザタダナハバパマヤャラワァヮ",
    "イ": "イキギシジチヂニヒビピミリィ",
    "ウ": "ウクグスズツヅヌフブプムユュルゥヴ",
    "エ": "エケゲセゼテデネヘベペメレェ",
    "オ": "オコゴソゾトドノホボポモヨョロヲォ",
}
VOWEL = {ch: v for v, row in _VOWEL_ROWS.items() for ch in row}


def to_katakana(text: str) -> str:
    return "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in text)


def canon(kana: str) -> str:
    """kana as VOICEVOX spells what it says (see the module doc), everything else dropped"""
    out: list[str] = []
    for c in to_katakana(kana):
        c = {"ヲ": "オ", "ヂ": "ジ", "ヅ": "ズ"}.get(c, c)
        if c == "ー":
            if out and out[-1] in VOWEL:
                out.append(VOWEL[out[-1]])
            continue
        if not ("ァ" <= c <= "ヺ"):
            continue
        prev = VOWEL.get(out[-1]) if out else None
        if c == "ウ" and prev == "オ":
            c = "オ"
        elif c == "イ" and prev == "エ":
            c = "エ"
        out.append(c)
    return "".join(out)


def heard_kana(query: dict[str, Any]) -> str:
    """what an audio_query says, mora by mora (pauses left out)"""
    return "".join(str(m.get("text", "")) for ap in query.get("accent_phrases") or [] for m in ap.get("moras") or [])


def reading_mismatches(ja_ruby: str, heard: str) -> list[dict[str, str]]:
    """the {漢字|かんじ} blocks of a line whose reading is not in what VOICEVOX says"""
    raw, said = _kata(heard), canon(heard)
    out = []
    for word, reading in RUBY.findall(ja_ruby or ""):
        if not KANJI.search(word) or not canon(reading):
            continue
        # either spelling: the long-vowel rule must not join two words (へ + 行く: エ・イ is no long エ)
        if _kata(reading) in raw or canon(reading) in raw or canon(reading) in said:
            continue
        out.append({"word": word, "reading": reading})
    return out


def _kata(text: str) -> str:
    return "".join(c for c in to_katakana(text) if "ァ" <= c <= "ヺ" or c == "ー")


def mismatch_note(misses: list[dict[str, str]], heard: str) -> str:
    shown = "、".join(f"{m['word']}={m['reading']}" for m in misses)
    return (f"VOICEVOX đọc 「{heard}」, không thấy {shown} — đúng thì bỏ qua; sai thì viết cách đọc "
            f"(ô Cách đọc / set_line reading) rồi tạo lại giọng")
