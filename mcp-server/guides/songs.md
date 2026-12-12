# Songs a lesson sings — the score and the two tools

`song_check` checks a score (no VOICEVOX needed); `lesson_song` sings it into a lesson. The method — what a song
teaches, a tune a child can sing back, Japanese as songs sing it, chords — follows this page (the skill's "Songs").
The prompt `add_song` walks through it.

## The score (mcp-server/song_maker.py)
```json
{"id": "days", "bpm": 120, "key": "C", "time": "4/4", "band": "ukulele",
 "title": {"jaRuby": "♪ {曜日|ようび}の うた ♪", "vi": "♪ …"}, "singers": ["piyo", "tanu"],
 "everyone": ["piyo", "tanu"], "intro": 4, "outro": 4, "introChords": "C G7", "outroChord": "C",
 "phrases": [{"who": "all", "jaRuby": "{月曜日|げつようび}　{火曜日|かようび}", "vi": "Thứ Hai, thứ Ba",
              "telop": {"text": "{月|げつ}・{火|か}", "sub": "Thứ Hai · Thứ Ba"},
              "notes": "げ:E4:.5 つ:E4:.5 よ:G4 び:E4 _ か:F4 よ:A4 び:G4 _", "chords": "C | F G",
              "harmony": {"who": "tanu", "third": "below"}}]}
```
- `key`: "C", or a minor key ("Am"); `time`: "4/4" | "3/4"; `band`: "ukulele" | "lullaby" | "piano" | "brass".
- `who`: "all" or one singer; `harmony`: a second singer on the same words, a third "below" / "above" in the key (or
  its own `notes`).
- `notes`: `lyric:pitch:beats` (beats default 1), `_` or `_:2` a rest; ONE mora per note, a long vowel is a held note
  (never ー), the particle は is sung わ (を お, へ え; the caption keeps は).
- A phrase is whole bars (4 beats, 3 in "3/4"); `chords`: its bars split by `|`, 1-4 chords a bar (1-3 in 3/4).
- Write it like a children's song: 2-bar phrases, the tune mostly in steps within C4…C5, each phrase ending on a long
  note or a rest, the words' accent on the strong beats.

## song_check
Errors (it cannot be sung) and warnings (a note that does not sing the caption's words, the particle は sung わ, a
leap, a note out of range), and when it can be sung its length, bars, singers and when each caption shows.
`lesson_id` + `scene`: the singers come from the lesson as `lesson_song` takes them (the scene's mascots, each with
the singing style of its voice) — "singers" may then be left out.

## lesson_song
The score is sung by VOICEVOX — each singer its parts, with the singing style of the voice it talks with
(ずんだもん 3 → 3003; or `singers: {who: style}`) — over a small band, into ONE clip
(`stories/<id>/audio/<line>-<hash>.mp3`), played as a line of `scene` (id or index): a new line at index `at`
(default the end) or `line` replaced. The singers are the scene's mascots (person ids that are also lesson voices);
the line's voice (default: who sings most) moves its mouth with `mouth`, the others with `chorus`; their voices are
credited (`singers`). While it plays the caption follows the lyrics, each phrase with its telop. What each singer sang
is measured against the notes: `pitch` (each phrase's median cents, the notes more than 50 cents off, also in
warnings). `dance` is the sway that keeps the song's time (`sing_sway` in 4/4, `sing_sway_waltz` in 3/4, re-timed to
its BPM as e.g. `sing_sway_waltz_132`, a motion the lesson carries): `sway=True` cues it on every singer, else
`lesson_edit` `add_cue {line, who, action: <dance>}`. Then `lesson_preview` the scene. Needs VOICEVOX. Saved only
onto `base_version` (as `lesson_edit`).
