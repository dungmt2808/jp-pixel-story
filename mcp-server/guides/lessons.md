# タヌ Studio lessons by MCP tools — the full guide

The `lesson_*` tools run タヌ Studio's own code (`labs/mascot-motion/lesson.js` through `lesson_cli.mjs`; reading,
saving, voices and packages through `studio_server.py`), so a lesson made by tools is the lesson the buttons make.
Open it in the Studio afterwards to look and edit by hand.

Workflow: `lesson_list` → `lesson_create` → `lesson_edit` (pass the `version` you read as `base_version`) →
`lesson_voice` → `lesson_check` → `lesson_preview` (`grid: true` first; LOOK at the pictures) → `lesson_timeline`
(when each scene / line / game plays) → `lesson_play` (MCP Apps: the lesson in the chat) → `lesson_package` → `lesson_export_mp4` (+ `lesson_export_status`). The
prompt `make_lesson` walks through it. A scene that is a common lesson moment (a greeting, introductions, shopping,
counting, directions, goodbye) can start from a ready-made block: `lesson_edit` `insert_block`.

## lesson_list
The cinema lessons (id, titles, scene count, the build_story.py that writes it, if any) and what a lesson can use —
voices (narr, tanu, piyo, daifuku), sets with their ground y and knobs (name, range, meaning: `tod` 0 day → 1 dusk →
2 night), characters (cast + guests), costumes, every mascot action, the Scene tab's staged scenes, the ready-made
scene blocks (`blocks`: what each teaches, its roles, its picture) — and every `lesson_edit` op with its fields.
Start here.

## lesson_get
One lesson: its `version` (pass it to `lesson_edit` as `base_version`), the script that writes it (if any), and each
scene in short — people (where they stand, pose, costume), every line (id, voice, {漢字|かんじ} text, translation, voiced
or not), cues, the game. A set scene's `set_backdrop` is the {set, params} that makes it again (the knob names differ
from the stored ones: engawa's `dango` is stored as `set.tray`, `moon` as `set:moon_close`, `clear: 1` as `true`).
`scene="<id or index>"` adds that scene's whole JSON; `full=True` the whole story.json. The resource
`jp://lesson/<id>` is the story.json as it is on disk.

## lesson_create
A new lesson from the Studio's template (+ Bài mới): `web/public/stories/<id>/story.json` + its catalog entry. Two
scenes to start from: "intro" (a title card over ころころ村, one narrator line) and "talk" (タヌ and ピヨ greet).
id: 2-41 of a-z 0-9 -. `title_ja` with furigana: `{一日|いちにち}のあいさつ` (the title card shows it; bare kanji are
refused; the catalog gets the plain title). `author` / `license`: the credits a lesson for others carries (the
Studio's Ghi công). Refused when the id exists. Returns the version to edit from.

## lesson_edit
Edit a lesson with the Studio's own operations, applied in order — all or none. Scenes are named by id or index,
lines by id (l01…), people by their id in the scene. Ops (each op's fields: `lesson_list`):
- story: `set_story` (title, level, `author`, `license`…; a `titleJa` with furigana `{朝|あさ}の…` keeps the plain
  words as the title and puts the furigana on the intro's title card; `titleVi` and `level` (`"N4"` or `"JLPT N4"`)
  follow on the card — its `タヌ劇場 · N4` — and the reader's heading when they showed the old ones; the Studio's
  Thông tin bài does the same), `set_direction` (the direction kit: `direction_list`);
- the reader (Bài đọc, what a learner reads after the video): `build_reading {titles?, vocab?, grammar?, quiz?, skip?}`
  makes a sentence of every voiced line (its clip, mouth and moras: the reader's karaoke) and a chapter of every scene
  (songs and `skip` left out), lights each sentence's vocab, fills a grammar point's `exampleJa` from its
  `exampleRuby`; what is not given is kept. Voice the lines first (`unvoiced` lists the lines to voice), and build it
  again after the lines change. タヌ Studio's 📖 Tạo (Thông tin bài) builds the sentences and chapters;
- camera / cuts: `set_shot {line, shot: "cu push_in"}`, `set_transition {scene, transition: "fade"}`;
- ready-made scenes: `insert_block {block, after?, cast?: {a: "neko", b: "piyo"}}` — a block of
  `labs/mascot-motion/blocks.json` (`aisatsu_asa`, `jikoshoukai`, `kaimono` (a tap game), `kazoe` (counting, a tap
  game), `michi`, `sayonara`): its set, people, lines (furigana + Vietnamese), cues and game, made by these same ops,
  after scene `after`, its roles played by `cast` (the names in the words follow). Then `lesson_voice` its lines;
- scenes: `add_scene`, `insert_staged_scene` (a scene staged in the Scene tab), `put_scene` (a whole scene's JSON),
  `set_scene`, `remove_scene`, `move_scene`, `set_backdrop` (a wrong knob or a value out of range is refused with
  the right range and its meaning: "tod 3: 0…2 — giờ (0 ngày → 1 hoàng hôn → 2 đêm)"; the stored names are taken too);
- people: `add_person`, `set_person` (`move_person`), `remove_person`. A new scene keeps the people of the one before:
  `set_person` moves them; `add_person` of someone already there is refused (a second ダイフク needs its own `id`).
  Off stage (x -60…0 or 320…380) then `add_cue {line, who, walkTo: 250}` (`speed` px/s, `then: "wave"` or `"exit"`);
  the next scene (`add_scene`, the Studio's + cảnh) starts where the people END: a walk's `walkTo`, who left;
- voices: every character in `lesson_list`'s voices speaks; another VOICEVOX voice is
  `add_voice {voice, speakerId, name}` then `add_line {voice}`;
- lines: `add_line`, `set_line` (`set_text`, `set_reading`, `set_voice`), `add_ruby`, `remove_line`, `move_line`,
  `add_cue` / `remove_cue` (an action, or a walk `walkTo`, when the line starts); a cue on the game in place of a
  line: `add_cue {scene, done: true | spot: "<spot id>" | step: n, who, action | walkTo}` — when the player finishes
  the game (before its `doneLine`), finds that spot, places the n-th card (a fish shown when the float is tapped);
- the vibe names (scene `light`, `bgm`, `overlays`, a line's `emote` / `sfx`) are `lesson_list`'s `vibe`: a name not
  there is an error (`bgm: "village"` is a set, not a tune);
- games: `add_drag_game`, `add_tap_game` (with a voiced `doneLine`; the words on cards / spots in furigana too:
  `{鳥居|とりい}`), `remove_game`; change one in place without losing its voices: `set_game` (hint, `mode: "one"`,
  add / drop `doneLine`), `set_game_item` (move a card's `from` / `to`, a spot's `x` / `y` / `r`, change its words,
  `remove: true`), `add_game_item`. `add_*_game` on a scene that has a game is refused unless `replace: true` (made
  again from nothing: the old game's lines lose their voices).

Japanese is written with furigana: `{漢字|かんじ}` (`add_line` refuses bare kanji). The stage is 320×200, y = feet.
Drag cards stay more than 18 px apart (AGENTS.md rule 11); games never cover a face (rule 5); a real exchange between
two characters is a dialogue shot of their busts, not walkers talking (rule 10).

Example:
```json
[{"op": "add_person", "scene": "talk", "who": "kaeru", "x": 262, "face": "left"},
 {"op": "add_line", "scene": "talk", "voice": "tanu", "ja": "いっしょに お{月見|つきみ}しよう！", "vi": "Cùng ngắm trăng nhé!"},
 {"op": "add_cue", "line": "l05", "who": "tanu", "action": "wave"},
 {"op": "insert_staged_scene", "name": "engawa_tsukimi", "id": "tsukimi"}]
```

Returns what each op did, the changed JSON paths with their values before / after, the quick check, and the lines
that need a voice (`lesson_voice`). Saved when content_validator passes (lines without a voice yet do not block;
`force=True` saves anyway) and only onto `base_version` (the version `lesson_get` / `lesson_create` / the last edit
returned): a lesson changed since is never overwritten — read it again (`conflict`). Without `base_version` the edit
goes onto the lesson as it is on disk and the answer carries a `warning`. `save=False`: a dry run (the changes and
checks; `full=True` adds the whole edited story). A lesson written by `art-src/<id>/build_story.py` is not saved
(AGENTS.md rule 14) unless `allow_generated`: change the script. Words changed on a voiced line drop its old clip,
as the Studio's save does. Each diagnostic has a `code`, and many a `fix`: a `lesson_edit` op that repairs it.

## lesson_check
The Studio's quick check (actions that exist, people in cues, furigana, drag cards > 18 px apart, unknown characters,
stale voices) + the full content_validator (credits, media, overlaps with faces …) of a saved lesson, and the lines
that still need a voice. `checks` lists each problem as `{code, severity, message, path, line, fix}`: send a `fix` that
is an op to `lesson_edit` as it is; `{"tool": "lesson_voice", "lines": […]}` names the tool to run. A `[Schema]`
warning is a field the app does not read (`jp://schema/story`), with the name it probably meant.

## lesson_voice
VOICEVOX voices (+ mouth shapes, and `moras`: when each mora starts — the caption lights up by them, karaoke) for
every line that has no clip of its words — or only `lines` — as the Studio's 🔊
makes them (`stories/<id>/audio/<line>-<hash>.mp3`), merged into story.json and saved. A line whose reading
(`ttsText`) still belongs to its old words is an error: `set_line` reading first. `readings` lists lines whose clip
does not say their furigana ({日本|にほん} heard ニッポン, {十分|じゅっぷん} heard ジュウブン): if VOICEVOX is wrong, `set_line`
`reading` (kana) and voice that line again. Needs VOICEVOX running (`voicevox_health`).

A client that takes elicitation forms is asked about each such line instead (at most 6 per call; `ask=False`: not):
"l04「日本の朝です。」 … Đọc theo furigana: 「にほんの あさです。」?" with a yes/no and the kana filled in from the furigana
(editable). The person hears the clip in their app and decides. A yes sets the line's `reading` and voices it again
(`revoiced`); a no / cancel keeps the clip. The result says what happened per line in `asked`
(`fixed` / `kept` / `decline` / `cancel`); lines still misread stay in `readings`. A misread a no kept is not
forgotten: the line's `moras` hold what the clip says, so `lesson_check` reports it as a `reading` warning each time,
its `fix` the `set_line` reading from the furigana (then `lesson_voice` that line again) — or fix the furigana.

## lesson_play (MCP Apps clients)
`lesson_play(lesson_id, scene=0, aspect="16:10", autoplay=False)` plays the lesson as saved now inside the chat: a
View (`ui://jp-pixel-studio/lesson-player.html`) frames the site's player (`JP_STUDIO_PLAYER_URL`, default the
published site; its CSP may frame only that origin) and hands it the lesson's package by postMessage — voices and
pictures as on disk, nothing uploaded anywhere. The script (furigana, Vietnamese) is drawn under the player and the
scene playing is marked. The package (≤ 6 MB) rides in the result's `_meta`, which the host gives the View and not
the model; the model gets the script summary and a link. A client without MCP Apps gets the same summary + link.
The link plays the lesson as saved: `site` says what the published site has — `published` (as saved: its page),
`older version` or `not published` (the link is then タヌ Studio's server on this machine, `/app/?story=<id>` —
`python3 labs/mascot-motion/studio_server.py`, `JP_STUDIO_SERVER_URL`, default http://127.0.0.1:8765/ — with
`site_link` beside it), or `not checked` (another player, or no git). The site is built from `origin/main`: its
`web/public/stories/<id>/story.json` as this checkout last fetched it. Anywhere else, `how` says it: `lesson_package`
makes `<id>.lesson.zip`, opened on the site with 📦 Mở gói bài.

## lesson_preview
PNG pictures of the player from `scene` (index) at `at` seconds (default 0.5, 2, 4) — or from a line: `line="l07"`
and `at` "start" / "mid" / "end" of its voice or seconds after it starts (default all three) — on the exporter's virtual clock
(games play themselves), from the lesson's package (the Studio's motions and guests included). Open the pictures and
check the characters, costumes, game cards, captions before saying a lesson is done. `grid=True` draws the 320×200
stage coordinates over them (numbers every 40 px) and marks the scene's people (feet), drag cards (from, →to) and tap
spots (`…-grid.png`): read where an object of the set is before putting a game on it. `aspect="9:16"`: the vertical
player of a TikTok / Reels / Shorts video (each scene framed round its people, the caption under it). `width` 0 = 960
(1080 for 9:16). Needs `web/dist` (`cd web && npm run build`).
Runs as a job of this server: it waits up to `wait_sec` (≤ 50), then answers done with the pictures, or
`{running, job}` — the first browser of a fresh container takes about a minute; `lesson_preview(lesson_id,
job=<that job>)` waits for it again, and the same preview asked again joins the job already running. Done, the answer
also carries the frames as one image (a contact sheet, 320 px each, in the order of `frames`); `pictures=False`: the
PNG paths only.

## lesson_timeline
When everything of the lesson plays, measured by the player itself from its package on the MP4's virtual clock (no
video made): each scene (start, end, seconds), each line (start, seconds, speaker, the words), the game (start, how
long autoplay takes), the music segments, and lines that never play (a game's line no step reaches). The same numbers
as the MP4 (its voices within 50 ms), as data and as text. A job like `lesson_preview` (`job=` to wait again). Use
it to find a scene that drags, a line cut short, or the second to look at with `lesson_preview(line=…)`. タヌ
Studio's ⏱ Timeline shows it as bars; a click plays the draft from that line. `node exporter/export_video.mjs
--story <id> --check --timeline` prints it too.

## lesson_package
The lesson as `<id>.lesson.zip` (story.json, every clip and picture it plays, the motions and guest characters it
uses, credits `VOICEVOX:<character>`, licence; format in story-schema.md), default `exporter/out/`. Refused while
content_validator has issues unless `force=True`.

## lesson_export_mp4 / lesson_export_status
An MP4 of the lesson played to the end from its package (virtual clock, voices and music mixed at the exact times,
credits in the metadata), default `exporter/out/<id>.mp4` (`<id>-9x16.mp4`, `<id>-voice.mp4`). It takes minutes
(every frame is rendered), so it runs as a job: the call waits up to `wait_sec` (≤ 50) and answers either the result
or `{running, job, progress}` (`frames_done` / `frames_total`; a client that sends a progress token gets them as
progress notifications) — then `lesson_export_status(job)` until done (the job is kept on disk in
`exporter/out/jobs/`, so a new server session still finds it). The frames are rendered in parts at once
(`JP_STUDIO_MP4_WORKERS`, default `auto`): the same frames as one page's. The result: the scene starts, when each line is heard,
PNG frames of every scene, every line (halfway through), the lesson's end and the end card — look at them — and
problems (page errors, missing audio, voices overlapping, a caption cut or a button outside the picture), and the
subtitles as SRT / VTT beside the MP4 (Japanese, Japanese with readings, Vietnamese; the Japanese VTT has ruby and a
timestamp where each mora starts). The video ends with a card
crediting the voices (`VOICEVOX:<character>`), the author and the licence; `description` is `<mp4>.description.txt`,
the text to post with it (title, what it teaches, the credits, hashtags). `aspect="9:16"`: a vertical 1080×1920
video (each scene framed round its people, the caption under it, inside the box every app leaves clear);
`voice_only=True` leaves the music out (to add a sound in the app — never put copyrighted music in a lesson).
`width` 0 = 960 (1080 for 9:16). Needs `web/dist`; refused while content_validator has issues unless `force=True`.
Done, the answer also carries up to 6 of the frames as one image (first, last and between); `pictures=False`: the
PNG paths only.

## character_export_card / character_import_card
A guest character (or ネコ座長 / つる as a base for a new one) as a card for another AI or a person:
`<key>.character.json` (format tanu-character/1: the spec, every field and colour, the rules), `<key>.sheet.png` (it
idle / walking / waving / happy / sitting and in each costume) and `<key>.prompt.md` (`request` = the change to ask
for). `character_import_card` checks an edited card (or `{key, spec}`, or a bare spec) with the Studio's rules and
writes it into `labs/mascot-motion/characters.json` guests. Errors (a missing colour, a main-cast key …) always
refuse; warnings (a shadow colour not darker than its base) refuse unless `force=True`. `write=False` only checks and
draws `<key>.check.png` beside the card. Lists the lessons that already cast the key.

## Paths, errors, pictures (every tool of this server)
A relative path is from the repo root (the server runs in `mcp-server/`). A tool writes only in the repo, the system
temp folder, the lessons folder (`STUDIO_STORIES_DIR`) and the folders of `JP_STUDIO_ALLOWED_ROOTS`; reading is not
limited. A failure is an MCP error result (`isError`) with its reason. `JP_STUDIO_TOOLSETS` picks which groups of
tools the server offers (`jp://guide/toolsets`).
