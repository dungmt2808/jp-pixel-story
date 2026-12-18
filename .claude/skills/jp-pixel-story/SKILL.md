---
name: jp-pixel-story
description: >-
  Create interactive 2D pixel-art Japanese lessons and full JLPT N5-N1 exam suites
  (Animated Cinema Story, JLPT Listening with real MP3 + Daily Dictation, JLPT
  Reading with interactive filter tables/simulators, and JLPT Vocab & Grammar
  with anti-spoiler Kanji & star-order puzzles), process pixel art & clean exam
  illustrations, synthesize local VOICEVOX MP3s, validate the full catalog, and
  deploy to GitHub Pages.
---

# Creating Japanese Learning Lessons & JLPT Exam Suites (v2.0)

Every lesson lives in `web/public/stories/<id>/` and is registered in `web/public/stories/index.json` under one of **3 categories**:
- `"jlpt"` (`📝 Đề thi JLPT`): Official JLPT exams (`聴解`, `読解 問題4・6`, `読解 問題5` animated cinema, `文字・語彙・文法`)
- `"situation"` (`💬 Tình huống đời sống`): Everyday Japan interactions (konbini, ramen shop, train station, clinic...)
- `"story"` (`📖 Câu chuyện & Đọc hiểu`): Cultural stories & Japanese folktales (Hachikō, Tsuru no Ongaeshi...)

## Core Pedagogical & UX Rules

1. **NO Romaji anywhere** — every Kanji uses compact `{漢字|かんじ}` Furigana notation with the global **`ふりがな ON/OFF`** toggle (and never place ruby on pure Kana).
2. **Global Vietnamese Toggle (`🇻🇳 Dịch ON/OFF`):**
   - The video stage (`CinemaStage`) defaults `Dịch ON` so learners can hide `.subtitle-vi` / `.choice-vi` in 1 click.
   - Exam views (`JlptDokkaiView`, `JlptGengoView`) default `Dịch OFF` so meaning hints never spoil exam answers before selection.
3. **Natural VOICEVOX Prosody:**
   - Verify engine via `voicevox_health` and inspect casts via `voicevox_list_speakers`.
   - **Always send real Japanese Kanji** (`jaPlain`) so OpenJTalk preserves native Japanese pitch accent — NEVER pass all-Hiragana unless overriding a single misread word via `ttsText`.
   - **Verified natural cast:**
     - `青山龍星` (`しっとり=84` storyteller / `ノーマル=13` notices & announcements)
     - `小夜/SAYO` (`ノーマル=46` warm natural female — email, office memo, friends)
     - `WhiteCUL` (`ノーマル=23` / `かなしい=25` clear expressive female)
     - `玄野武宏` (`ノーマル=11` / `悲しみ=41` earnest young male)
   - **Common TTS gotchas to override via `ttsText`:**
     - Weekday parens like `7月11日（水）` → `7月11日、水曜日` (avoids reading 水 as *mizu*).
     - Range tilde `午前9時〜午後10時` → `午前9時から午後10時`.
     - Strip leading `※` symbols (avoids reading *komejirushi*).
     - Laughter `"はは、"` → `"ああ、"` (avoids OpenJTalk reading *wawa*).
   - Always audition 2–3 synthesized MP3s before pushing!

## Choose the Right Reusable Engine (Zero Boilerplate!)

| Content Type | `kind` / `engine` | Data File | Engine Component | Audio / Image MCP Tools |
| :--- | :--- | :--- | :--- | :--- |
| **NEW animated story / situation / JLPT 問題5** | `"engine"` + `story.engine: "cinema"` | `story.json` | `CinemaStage` player v2 (100% data-driven: top bar + caption bar, title card, stamps, leader-line labels, drag/tap/hold mini-games, info card, backdrops, overlays, rig/sprite cast) + `ReadingView` + auto `DictationView` | `pixellab_clean_background`, `pixellab_slice_spritesheet(registration="bust")`, `voicevox_generate_story_audio` |
| (Former bespoke stages) | `"tsuru"`, `"depato"`, `"hybrid"`, `"pixel"` were removed: every story now runs on `"cinema"` (code-drawn worlds as `set:` backdrops, see story-schema.md) | — | — | — |
| **JLPT Listening (`聴解`)** | `"jlpt-choukai"` | `choukai.json` + `dictation.json` | `JlptChoukaiView` + native `DictationView` | `jlpt_clean_exam_image` + FFmpeg slice |
| **JLPT Reading (`読解 問題4・6`)** | `"jlpt-dokkai"` | `dokkai.json` | `JlptDokkaiView` + auto `DictationView` | `voicevox_generate_dokkai_audio` |
| **JLPT Vocab & Grammar (`言語知識`)** | `"jlpt-gengo"` | `gengo.json` | `JlptGengoView` | (text + interactive `★` scramble & cloze essay) |
| **Custom Bespoke HTML** | `"standalone"` | `index.html` + `dictation.json` | Standalone Canvas + `DictationView` | `voicevox_generate_standalone_pack` |

**Never write a new per-story stage component.** New stories use `engine: "cinema"`; if a scene needs a new
look, add ONE reusable entry to `web/src/engine/cinemaBackdrops.ts` (`PROCEDURAL_BACKDROPS` / `OVERLAYS`).
Make scenes feel like a cinematic lesson, not a slideshow: give most scenes a `stamp` or `labels`, and add one
`interaction` (drag / tap / hold) every 2–3 scenes with a voiced `doneLine` (see story-schema.md "Cinematic player v2").
Vibe over detail: keep ONE art source per story (never mix `bg:` and `proc:` backdrops — `[Style Mix]`), set `light`
and `bgm` per scene, and give key lines an `emote` / `camera` / `telop` (story-schema.md "Vibe kit"; art-style.md §5).
Missing art: write `art-src/<story>/art.json` + `PROMPTS.md`, then `pixellab_apply_art_manifest`. Only if the user
set `PIXELLAB_SECRET` (paid, optional): `pixellab_api_generate` / `pixellab_api_animate` bring a small prop or an
animation from PixelLab's API straight into art.json, palette-locked, the prompt and seed in provenance (jp://guide/pixel).
Make painted scenes move (route C): `scene.motion` layers + art.json `objects` to cut out vehicles/props
(story-schema.md "Route C"; art-style.md §6 compares the three art routes).
A scene should never stand still (ごんぎつね, after a teacher's reference video): every scene gets an
`overlays` atmosphere (`leaves`, `fireflies`, `rain`, `snow`, `petals`, `light_rays`) and at least one living
layer (roof smoke `steam`, water `shimmer`, a lit window `glow`); characters walk IN with cues instead of
standing there; the player's action changes the world: cue / layer anchor `{"step": n}` (n-th pump beat,
item placed, spot found) can move a person, light a lamp or puff a splash (`startOn` / `endOn` on any layer).
Night on a painted day background: `light: "moonlit"` + `"lit": true` glows (drawn over the grade) and a glow
that `follow`s the person carrying the lantern. Narrator lines get `camera` + `emoteWho` on the person they
describe. See `art-src/gongitsune/build_draft.py` (`lamp`, `puff`, `MOON`).
Route B (code-drawn worlds, full-body characters walking, the world changing with the story): `backdrop: "set:<name>"`,
`people`, `cues` — story-schema.md "Route B"; new sets go in `web/src/engine/proc/` and `PROC_SETS`.
Acting: give main characters KEY POSES tied to the lesson's verbs (編む, かぶせる, お辞儀する) — art.json `kind: "poses"`
(a base painting + "change only the hands" edits), shown as `people` with `pose`, and let interactions drive them
(`interaction.drive`, `interaction.actors: []` for a medium shot) — story-schema.md "Acting with key poses".
Image models draw kneeling / crouching poses too big: give each poses sheet `"ref"` (its reference painting),
`"head"` (face-skin colour) and `"prescale": "auto"` — the manifest measures every pose by head size, scales it,
and writes `art-src/<story>/qa/<key>_lineup.png` to review (or measure with `pixellab_measure_prescale`). Poses
that need real motion (a bow with in-betweens, a crawl) can come from ONE image-to-video clip per character:
`"<pose>": {"clip": "clips/<clip>.mp4", "t": [base, edit...]}` in art.json (the camera push-in Veo adds is undone);
first frame from `pixellab_stage_clip_input`, frames picked on `pixellab_clip_sheet` — `art-src/STYLE-v2.md` §4,
§4b. Plan a new story's images and clips (quota) from `art-src/PROMPTS-TEMPLATE.md`.
Stages are routed by `story.engine` (`web/src/engine/stageEngines.ts`), never by story id.

**A mascot lesson by commands (タヌ Studio's MCP tools, the same code as its buttons):** for a lesson with the
procedural cast (タヌ, ピヨ, ダイフク, ネコ座長, つる, guests) on the Studio's sets, drive it with `lesson_*` instead of
hand-writing story.json:
`lesson_list` (voices, sets + ground y + each knob's range and meaning, characters, costumes, actions, staged scenes,
ready-made scene blocks, every op) → `lesson_create` (a title with kanji in furigana: `{一日|いちにち}のあいさつ`) → `lesson_edit` (ops: `add_line`
with `{漢字|かんじ}`, `add_cue`, `add_person` / `set_person`, `set_backdrop` (`lesson_get` shows each set scene's own
`set_backdrop` args: the knob names differ from the stored ones — engawa's `dango` is `set.tray`), `insert_staged_scene`,
`insert_block {block, after, cast: {a, b}}` (a ready-made scene of `labs/mascot-motion/blocks.json` — greeting,
introductions, shopping with a tap game, counting, directions, goodbye — with its set, lines, cues and game, the roles
recast; タヌ Studio's 📚 Thư viện is the same op), `add_drag_game` /
`add_tap_game` with a voiced `doneLine` (game words in furigana too), then `set_game` / `set_game_item` / `add_game_item` to change it in place,
`put_scene` for anything else; pass the `version` you read as `base_version` — a lesson changed since is never
overwritten. A new scene keeps the people of the one before: `set_person` moves them (`add_person` of someone already
there is refused — a second ダイフク needs its own `id`). Someone arrives or leaves by walking: place them off stage
(x -60…0 or 320…380) and `add_cue {line, who, walkTo: 250}` (`speed` px/s, `then: "wave"` or `"exit"`). Every
character in `lesson_list`'s voices speaks; another VOICEVOX voice is `add_voice {voice, speakerId, name}` →
`add_line {voice}`) → `lesson_voice` (its `readings`: lines VOICEVOX reads otherwise than their furigana — fix with `set_line`
`reading`, voice again; a client with elicitation is asked per line, a yes does both, `asked` says what happened; one left misread stays a `reading` check) → `lesson_check` (each problem in `checks` as `{code, severity, message, path, line, fix}`: a `fix`
is one `lesson_edit` op to send, or a tool to run — `{"tool": "lesson_voice", "lines": […]}`; a `[Schema]` warning
names a field the app does not read, with the one it probably meant: `jp://schema/story`) → `lesson_preview` (`grid: true` first to place people and cards on the
320×200 grid; OPEN the PNGs: characters on their marks, game cards clear of faces; a job like the MP4: an answer with
`running` is waited on again with `lesson_preview(lesson_id, job=…)` — a fresh container's first browser takes about a
minute; `line: "l07"` with `at: ["start", "mid", "end"]` shoots a line where its voice starts, halfway, at its end) →
`lesson_timeline` (when each scene, line and game plays and for how long, measured by the player on the MP4's clock,
lines that never play; タヌ Studio's ⏱ Timeline) → `lesson_play` (MCP Apps clients: the site's player with the lesson
plays in the chat, its script under it; others get the script and a link that plays it as saved — the site's page
when `site` is `published`, else タヌ Studio's server here, `studio_server.py`) → `lesson_package` →
`lesson_export_mp4` (a job: poll `lesson_export_status` until `done` — a client that sends a progress token gets the
frames done as progress notifications, and a job outlives the server: `exporter/out/jobs/<job>.json`; open its frames;
it ends on a 4 s credits card — voices as `VOICEVOX:<character>`, author, licence — and writes
`<out>.description.txt` to post with the video and subtitles beside it: `.ja.srt`, `.ja-kana.srt` (readings in
brackets), `.ja.vtt` (ruby, and a timestamp where each mora starts), `.vi.srt`, `.vi.vtt`: nothing is credited over
the lesson itself). The video's caption lights up mora by mora as it is said (karaoke, the Dictation answer too):
`voicevox_generate_story_audio` / `lesson_voice` write each line's `moras` with its `mouth`, and a lesson voiced before
gets them from one audio query per clip, no new synthesis. For TikTok / Reels / Shorts pass
`aspect: "9:16"` to `lesson_preview` and `lesson_export_mp4` (1080×1920; each scene framed round its people, the
caption under the frame, shrunk to fit and kept inside the box every app leaves clear — x 120–888, y 288–1248 of
1080×1920, `PORTRAIT_SAFE` in `web/src/engine/portrait.ts`: a layout probe fails the export when a caption or TIẾP TỤC
is cut or leaves it; a scene's own window: `portrait: {x, w, y}`) and keep the feet above the frame's bottom; a dance is a person posed
`dance_wassup` in a scene with `bgm: "club"` (they start together, so they stay on the beat; `voice_only: true` for a
copy to put a trend sound on in the app — never put copyrighted music in a lesson). A song of the lesson's own is ONE
clip (VOICEVOX singing + a band) on one line with `lyrics` (captions on the clip), `chorus` (the mascots singing along,
each with its own mouth) and `singers` (their singing voices, credited) — written by `song_check` → `lesson_song`
from a score you write ("Songs" below), or by a script, as `art-src/youbi-uta/song.py` + `build_story.py`
(「ようびの うた」); `lesson_song(…, sway: true)` has its singers sway to the song's own beat (the `dance` it
returns: `sing_sway` at 120 BPM in 4/4, `sing_sway_waltz` in 3/4, re-timed `sing_sway[_waltz]_<bpm>` at another tempo,
kept in `story.mascotMotions`; `lesson_check` warns on a sway out of time with its song). A guest character for another AI: `character_export_card` /
`character_import_card`. Lessons written by `art-src/<id>/build_story.py` are edited in the script (rule 14), not here.
タヌ Studio's own data (`labs/mascot-motion/motions.json`, `characters.json`, `scenes.json`) by tool: `mascot_validate_data`
(checks all three), `mascot_upsert_motion` / `mascot_register_guest` (one motion or guest, checked before it is
written), `mascot_export_motion` / `mascot_import_motion` (a motion card for another AI), `mascot_export_to_story`
(a Studio sprite / rig export palette-locked into a lesson's `assets`, with a provenance record; `asset_key` a-z 0-9 _ -).
A lesson's own guests and motions (`story.mascotCast.guests`, `story.mascotMotions`) pass the same checks in the validator
(`[Mascot Cast]`, `[Mascot Motion]`). Tools carry MCP annotations: the checks are read-only, the in-place edits destructive.
Every tool of the server: a relative path is from the repo root (the server runs in `mcp-server/`); it writes only in the
repo, the system temp folder, the lessons folder and `JP_STUDIO_ALLOWED_ROOTS`; a failure is an `isError` result with
its reason (an answer `{"error": …}` too); `lesson_preview` / `lesson_export_mp4` / `lesson_export_status` add their
frames as one contact-sheet image (`pictures: false` leaves it out); a save without `base_version` answers a `warning`.
A tool's description is short; its full text is the resource `jp://guide/<topic>` (`lessons`, `songs`, `direction`,
`pixel`, `story-schema`, …; `jp_guide("<topic>")` for a client without resources), a lesson is `jp://lesson/<id>`, and
the prompts `make_lesson` / `add_song` / `review_lesson` carry the workflows. `JP_STUDIO_TOOLSETS=studio,voice` loads
only those groups of tools (`jp://guide/toolsets`).
Every MP4 is H.264 in BT.709 (tagged, so players show the art's own colours), its sound at 48 kHz brought to −16 LUFS
under a −2 dBTP limiter (`--lufs`), moov first (`+faststart`), and read back after the encode (frames, tags,
loudness: a mismatch fails the export). `--workers N|auto` renders it in parts at once, each on its own page of the
same virtual clock (`JP_STUDIO_MP4_WORKERS` for the MCP export): the same frames as one page's (`npm run
test:parallel`). The same MP4 on another machine: the render image (`Dockerfile`: the exporter's Chromium, ffmpeg from
a dated Ubuntu snapshot, the app's fonts as checked files — `docker run --rm -v "$PWD/out:/out" jp-pixel-story-render
--story <id> --out /out/<id>.mp4`); the report's `renderer` names what a video was made with.

## Direction: how a lesson looks, moves, is shot and cut (`direction_list`)

Before staging a lesson, pick its direction — one field, `story.direction` (`lesson_edit` op `set_direction`) — and
read `references/direction.md`. Five presets (`storybook`, `anime_comedy`, `documentary`, `quiet_drama`,
`music_video`) each carry a visual direction (palette, light, texture, typography, character design, hierarchy and an
`artPrompt` to generate the lesson's art with), motion tokens (fast / base / slow, enter / exit / move easings, a spring,
a stagger), a camera grammar and an edit grammar. With one, the player frames every line by the rules a camera operator
learns first (establish a new place wide, shot / reverse shot on the speakers, a push-in on a feeling, a snap zoom on a
shock, the listener's face for a reaction, wide for a narrator / a song / the mini-game, a pull-out to close; eyes on the
upper third, lead room, no jump cut, no new shot on a line under 0.9 s) and cuts scenes by the edit grammar (same place:
cut, new place: dissolve / wipe / slide, time passing: fade / iris). Override one line with `shot` (`set_shot`: `"cu"`,
`"cu push_in"`, `{size, move, on}`) and one scene with `transition` (`set_transition`). Try presets before choosing:
`?direction=<preset>` in the player, `export_video.mjs --direction <preset> --verify-frames 30` — look at both, the
author decides; the validator lints hand-written shots (`[Jump Cut]`, `[Shot Hold]`, `[Camera Speed]`, `[180 Rule]`,
`[Establishing]`). Timing helpers mirror Remotion's (`interpolate`, `spring`, `measureSpring`) without its renderer.

## Songs: writing one a lesson can sing (`song_check` → `lesson_song`)

A song of a lesson's own is a score you write (JSON: the melody note by note, the lyrics, the chords) that
`mcp-server/song_maker.py` checks, has VOICEVOX sing and a small numpy band play, into ONE clip on one line. No
samples, no other song: write it from nothing (never a known tune, not even "a version of" one).

1. **What it teaches first.** One idea per song (the days of the week, greetings, counting), the words a learner should
   keep in the chorus or repeated in every phrase. 2-bar phrases (8 beats), 4-8 of them: 30-70 s at 110-126 BPM.
   Each phrase is one caption (`jaRuby` with furigana + `vi`); a `telop` puts the key word over the stage.
2. **A tune a child can sing back.** Major key (C) by default, the tune mostly in steps within C4…C5 (`song_check` warns on a leap
   of 8+ semitones and on notes outside G3…G5). Repeat: phrase 1 and 3 begin alike, 2 and 4 answer them; the chorus sits
   higher (G4…D5) than the verse (E4…A4). End each phrase on a long note or a rest (a breath), end the song on the tonic
   (C) on beat 1. Put the words' accent and the important syllable on beats 1 and 3, the little ones (particles, っ) on
   half beats. Cute = short notes (.5) bouncing in pairs, a held note after them, "ラララ" or a name to close.
3. **Japanese as songs sing it.** ONE mora a note (か, しゅ, っ, ん); a long vowel is the note held, never ー
   (ようび → よ-び with よ longer; おはよう → お-は-よ); the particle は is sung わ, を お, へ え (written that way in the
   note; the caption keeps は). `song_check` compares the notes with the caption's furigana and warns on anything else.
4. **Chords.** One string a phrase, bars split by `|`, 1-4 chords a bar. Children's-song progressions: `C | F G`,
   `C | G C`, `F | G C`, `Am | F G`, `Dm G | C`; the last bar of a phrase that ends the song `G | C` or `G7 | C`. A
   chord should hold the tune's long notes (a held E or G over C, an A over F or Am).
5. **Who sings.** The singers are mascots of the scene (`people` with `kind: mascot:*`); each sings with the singing
   style of the voice it talks with (ずんだもん 3 → 3003; any style 3000-6999 in `voicevox_characters.json`). Give
   solos (`who: "tanu"`) and "all" phrases; each mascot's mouth moves only on its own parts. A second part:
   `"harmony": {"who": "piyo", "third": "below"}` on a phrase sung by someone else — ピヨ sings the same words a third
   under the tune, in the key (or `"above"`; or write its `notes`, the same beats as the tune). Save it for one or two
   phrases (a chorus, the last line): a learner hears the tune best alone.
6. **A colour for the idea.** `"band"`: `ukulele` (bright, the default), `lullaby` (night, sleep, the moon), `piano`
   (a gentle song, a story), `brass` (a march: walking, sports day, counting). `"time": "3/4"` is a waltz (bars of 3
   beats, `Am | Dm E7` a bar split 2 + 1; good for swaying, the moon, the sea); a minor key (`"key": "Am"`: `Am | Dm |
   E7 | Am`, the tonic opens and ends the song) is for a wistful or mysterious song — keep most songs in a major key.
7. **Check, sing, look, listen.** `song_check(score, lesson_id, scene)` until `ok` with no warnings you did not mean
   (its `summary.lyrics` gives each caption's time) → `lesson_song(lesson_id, score, scene, base_version=…,
   sway=True)` (each singer cued with the `dance` of the song's tempo and time) → `lesson_preview` →
   `lesson_export_mp4`.
   `lesson_song` measures what VOICEVOX sang against the notes: `pitch` (each phrase's median in cents; the notes more
   than 50 cents off are warnings — move a note that strains, usually one too high or too short). Listen to the clip
   (or read `durationSec` and the lyric times) before shipping. Change the score and call `lesson_song` again with
   `line:` the song's line id to sing it in place (the score is kept on the line as `songScore`). A person does the
   same in タヌ Studio: **♪ Bài hát** (Kiểm tra → ▶ Hát thử → ♪ Hát vào bài).

The score format (story-schema.md "Songs: writing one"):

```json
{"id": "aisatsu", "bpm": 116, "key": "C", "band": "ukulele",
 "title": {"jaRuby": "♪ あいさつの うた ♪", "vi": "♪ Bài hát chào hỏi ♪"},
 "phrases": [
  {"who": "tanu", "jaRuby": "おはよう おはよう", "vi": "Chào buổi sáng!",
   "notes": "お:C4:.5 は:D4:.5 よ:E4:2 _ お:E4:.5 は:F4:.5 よ:G4:2 _", "chords": "C | C"},
  {"who": "all", "jaRuby": "こんにちは みんな", "vi": "Xin chào mọi người!",
   "notes": "こ:G4:.5 ん:G4:.5 に:A4:.5 ち:G4:.5 わ:E4 _ み:F4:.5 ん:E4:.5 な:D4 _:2", "chords": "F | G C"}]}
```

A waltz in A minor with a harmony (score fields that change nothing of a song without them):

```json
{"id": "tsuki", "bpm": 132, "time": "3/4", "key": "Am", "band": "piano",
 "title": {"jaRuby": "♪ おつきさま ♪", "vi": "♪ Ông trăng ♪"},
 "phrases": [
  {"who": "tanu", "jaRuby": "まるい まるい", "vi": "Tròn ơi là tròn",
   "notes": "ま:A4 る:C5 い:B4 ま:A4:2 る:E4 い:E4:3 _:3", "chords": "Am | Am | E7 | Am"},
  {"who": "tanu", "jaRuby": "おつきさま", "vi": "Ông trăng ơi", "harmony": {"who": "piyo", "third": "below"},
   "notes": "お:C5 つ:B4 き:A4 さ:B4:2 ま:A4:4 _:3", "chords": "F | E7 | Am | Dm E7"}]}
```

A worked song: `art-src/youbi-uta/song.py` (「ようびの うた」: a verse of the seven days, a chorus a part each).

Read schema references before creating files:
- Stories & Cinema format: [references/story-schema.md](./references/story-schema.md)
- JLPT `choukai.json`, `dokkai.json`, `gengo.json`: [references/jlpt-schemas.md](./references/jlpt-schemas.md)
- Unified 16-bit Pixel Art Style Bible: [references/art-style.md](./references/art-style.md)

## Workflow Steps

0. **Check `main` first:** `git fetch origin && git log --oneline HEAD..origin/main` (and look for
   `web/public/stories/<id>/` on `origin/main`). Several sessions work on this repo; おむすびころりん was built twice
   in parallel because one session started from an old checkout. Start from (or merge) the latest `main`.
1. **Author compact JSON** using `{漢字|かんじ}` strings (~75% fewer tokens than segment arrays). Reference example: `web/public/stories/hanami-first/story.json`.
2. **Process Art & Exam Cards** (new painted stories: the story's OWN palette via art.json `palette_build` + backgrounds `"dither": 0`; an existing story or series pack: `pixellab_repalette_story`; see art-style.md §2. Code-drawn worlds: master palette `jp_story_master`, the tools' default). Keep raw sources in `art-src/<story-id>/` and pass `source={"prompt": ..., "model": ..., "seed": ...}` so every asset gets a `provenance.json` record and can be rebuilt with `pixellab_reprocess`.
   - AI "pixel art" inputs: `grid="auto"` (default) detects the fake-pixel grid and rebuilds the TRUE pixels first (`pixellab_detect_grid` / `pixellab_depixelize` to inspect). Non-pixel-art images are left alone automatically.
   - Backgrounds: `pixellab_clean_background(...)` -> `320x200`.
   - Characters (recommended, best animation): ONE expression sheet per character on pure `#00FF00` (frames: neutral, talk, blink, happy):
     1. `pixellab_slice_spritesheet(frame_width=96, frame_height=96, bg_mode="chroma_green", registration="bust", cleanup=True, lock_expressions=True, clips={"idle": {"frames": [0,0,0,0,0,0,0,0,0,0,0,2], "fps": 4}, "talk": {"frames": [1,0], "fps": 7}, "happy": [3]})`
        - shared scale + anchor (no stretch/jitter), cleanup = despeckle + `#241712` outline + pixel-perfect corners, lock = clothes/hair identical in every frame (no flicker).
     2. `pixellab_build_rig(sheet_dir)` -> `rig/rig.json` (head frames + body with hidden neck extension).
     3. story.json: `assets.rigs.<key> = ".../rig/rig.json"` and `cast.left/right.rig = "<key>"` -> breathing, nodding while listening, head bob + mouth while talking (whole pixels only).
     - More expressions later: `pixellab_add_expression(sheet_dir, patch_path, x, y, clip="sad")` (base frame + small eyes/mouth patch), then rebuild the rig.
   - Single props/portraits: `pixellab_clean_sprite` (keeps aspect ratio, `cleanup=True` by default). Existing sprites: `pixellab_cleanup_sprite`; off-palette PNGs: `pixellab_relock_palette`; check with `pixellab_sprite_quality`.
   - New mood palette (e.g. underwater, night): `pixellab_extract_palette(image_paths, n_colors, base_palette="jp_story_master", save_as="...")`.
   - Never scale pixel art by fractions in code: use `drawPixelImage` / `drawSpriteFrame` / `drawPixelZoom` / `drawRig` (whole-number scales only).
   - JLPT Listening/Reading cards: strip colored watermarks with `jlpt_clean_exam_image`.
3. **Generate VOICEVOX MP3 Audio** (hash-aware: re-running only re-synthesizes new or edited lines; `force=True` only when switching engines/voices globally):
   - `story.json` -> `voicevox_generate_story_audio(audio_format="mp3")`
   - `dokkai.json` -> `voicevox_generate_dokkai_audio(audio_format="mp3")`
   - Standalone HTML -> `voicevox_generate_standalone_pack` (merge-safe: keeps hand-made manifest entries & dictation.json)
4. **Register in `web/public/stories/index.json`** with accurate counts and `category`.
5. **Mandatory Verification Gate (Before Commit / Push):**
   - Run MCP tool **`story_validate_catalog`** on `web/public/stories` (must return `ok: true`, `total_issues: 0`, `orphan_folders: []`).
     It also fails on `[Off-Palette Asset]`, `[Missing Asset]`, broken sprite `meta.json` / `rig.json`, and `[Stale Audio]` (text edited after synthesis).
     Sprite craft (`[Outline]`, `[Noise]`, `[Colors]`) and `[No Provenance]` are warnings, but become errors for stories that declare `"artQuality"` (do this for every NEW story).
     Old art without a raw source is kept as a `legacy_master` (`provenance.adopt_legacy`); a sprite whose leftover noise is real texture gets a reasoned `artExceptions` entry (see `art-src/README.md`).
   - Run backend tests: `cd mcp-server && PYTHONPATH=. uv run --extra dev pytest -v`
   - Run frontend tests & build the site as it ships: `cd web && npm test && npm run build:site`
   - Play every animated story end-to-end on a virtual clock: `cd exporter && npm run check:all -- --url <preview url>`
   - Optional MP4: `cd exporter && node export_video.mjs --story <id>` (deterministic, frame-exact A/V sync; voices are muxed from the clip files; `--workers auto` in parts at once; subtitles beside it), or the MCP tool `lesson_export_mp4` (from the lesson's package, with frames of every scene and line to look at), or the render image (`docker build -t jp-pixel-story-render .`) for the same frames on any machine.
   - Releasing one lesson on its own: `cd mcp-server && uv run python lesson_package.py build <id>` (or タヌ Studio's 📦 Xuất gói) → `<id>.lesson.zip` with its credits (author + licence, `VOICEVOX:<character>` per voice); it opens from the home page's 📦 Mở gói bài and records with `exporter --package` (format: `references/story-schema.md`).
   - Deploy live to GitHub Pages via `git push origin main` (CI re-runs all of the above before deploying).
