# Story, Cinema & Catalog Schema Reference

## 1. Library Catalog (`web/public/stories/index.json`)

```json
{
  "stories": [
    {
      "id": "jlpt-n4-2025-12-japan-life",
      "category": "jlpt",
      "kind": "engine",
      "thumbStyle": "image",
      "thumbImage": "stories/jlpt-n4-2025-12-japan-life/assets/bg_ofuro.png",
      "artBadge": "📖 ĐỌC HIỂU 12/2025",
      "titleJa": "日本の生活",
      "titleVi": "JLPT N4 12/2025 (問題5) · Tuần trải nghiệm cuộc sống Nhật của Lisa",
      "level": "JLPT N4 · 12/2025",
      "description": "Tóm tắt ngắn gọn bài học.",
      "sceneCount": 4,
      "vocabCount": 7,
      "grammarCount": 5,
      "quizCount": 3,
      "theme": "ramen_midnight"
    }
  ]
}
```

- `category`: `"jlpt"` (`📝 Đề thi JLPT`) | `"situation"` (`💬 Tình huống`) | `"story"` (`📖 Câu chuyện`).
- `kind`:
  - `"engine"` — React interactive stage (`CinemaStage`, `"engine": "cinema"`) + `ReadingView` + auto `DictationView`.
  - `"standalone"` — custom HTML5 Canvas (`href: "stories/<id>/index.html"`) + `dictation.json`.
  - `"jlpt-choukai"` — `choukai.json` + optional native `dictation.json`.
  - `"jlpt-dokkai"` — `dokkai.json` + auto `DictationView`.
  - `"jlpt-gengo"` — `gengo.json` (49 Vocab & Grammar exam questions).
- `thumbStyle`: `"image"` (uses `thumbImage`) | `"jlpt"` | `"jlpt-dokkai"` | `"jlpt-gengo"` | `"konbini"` | `"hachiko"`.

## 2. Compact Furigana Notation (`RubyTextValue`)

All Ruby fields (`jaRuby`, `labelRuby`, `exampleRuby`, `questionJa`, `options[].ja`) accept compact `{漢字|かんじ}` strings (parsed by `web/src/utils/ruby.ts`, cutting JSON size & tokens by ~75%):

```json
"jaRuby": "{先週|せんしゅう}、さくらデパートへ{買|か}い{物|もの}に{行|い}きました。"
```

## 3. Data-Driven Pixel Cinema (`story.json` with `"engine": "cinema"`)

Use `"engine": "cinema"` for every new animated story, situation or JLPT `問題5` adaptation — no per-story code.
Full example: `web/public/stories/hanami-first/story.json`.

```json
{
  "id": "hanami-first",
  "engine": "cinema",
  "palette": "jp_story_master",
  "artQuality": { "outlineColor": "#241712", "minOutlineCompliance": 0.98, "maxOrphanRatio": 0.06 },
  "bgm": "default",
  "assets": {
    "backgrounds": { "park": "/stories/hanami-first/assets/bg_park.png" },
    "portraits": {},
    "sprites": { "minh": "/stories/hanami-first/assets/sprites/minh/meta.json" },
    "rigs": { "minh": "/stories/hanami-first/assets/sprites/minh/rig/rig.json" },
    "cardPortrait": "/stories/hanami-first/assets/sprites/yui/frame_03.png"
  },
  "cast": {
    "left":  { "voice": "minh", "rig": "minh", "sprite": "minh", "idleClip": "idle", "talkClip": "talk" },
    "right": { "voice": "yui",  "portrait": "yui_static", "scale": 1 }
  },
  "scenes": [
    { "id": "s1", "type": "cinema_intro", "backdrop": "bg:park", "overlay": "petals",
      "bannerTitle": "はじめてのお花見", "bannerSubtitle": "JLPT N4 · Tình huống", "lines": [ ... ] },
    { "id": "s2", "type": "cinema_checklist", "backdrop": "bg:park",
      "minigame": { "choices": [ { "id": "c1", "labelJa": "...", "backdrop": "bg:picnic", "responseLine": { ... } } ] } },
    { "id": "s3", "type": "cinema_dialogue", "backdrop": "proc:airport_train",
      "revealNote": [ { "label": "Trước:", "text": "...", "color": "#ffd875" } ] },
    { "id": "s4", "type": "cinema_outro", "actors": ["left", "right"],
      "outroLabels": { "reading": "📖 ĐỌC BÀI →", "card": "THẺ NHÂN VẬT" } }
  ]
}
```

- `engine`: `"cinema"` (the only stage; the former `"tsuru"`, `"depato"`, `"hybrid"`, `"pixel"` stages were removed after
  their stories were ported — a story still using one shows a "no longer supported" notice).
- Scene `type`: `cinema_intro` (title banner + start button), `cinema_dialogue` / `cinema_reveal` (lines + continue),
  `cinema_checklist` / `cinema_explore` (clickable choices, each may switch `backdrop`), `cinema_outro` (reading / dictation / card / replay buttons).
- `backdrop`: `"bg:<key>"` (a palette-locked PNG from `assets.backgrounds`) or `"proc:<name>"` from `PROCEDURAL_BACKDROPS`
  (`washoku_table`, `airport_train`). `overlay`: `bath_steam`, `snow`, `rain`, `petals` (`web/src/engine/cinemaBackdrops.ts`).
- `cast.left/right`: `voice` (matches `lines[].voice` to animate talking), and one of (best first):
  `rig` (head/body cutout from `pixellab_build_rig`: expression clips on the head + breathing / nodding / bobbing),
  `sprite` (frame animation from a `pixellab_slice_spritesheet` meta.json, playing `idleClip` / `talkClip`), or a static `portrait`.
  `scale` is a whole number. A cast member with only a `portrait` is animated automatically when an expression sheet
  exists for that portrait key (`assets.rigs[key]` / `assets.sprites[key]`): it talks, blinks and nods, and line
  `castPortrait` switches between animated expressions. Those sheets come from art.json `characters`
  (`{ "key": "<portrait key>", "raw": "raw_sheet_<key>.png", "kind": "bust" }`; walk cycles: `"kind": "walk"`), run with
  `art_manifest.py <art.json> --only characters`; prompts per story in `art-src/<story>/PROMPTS-cast.md`.
- `artQuality`: strict validator thresholds for this story's sprites (outline colour compliance, isolated-pixel ratio, optional `maxColorsPerSprite`).
  `artExceptions`: `{ "/stories/<id>/assets/item_cloth.png": { "noise": "woven silk texture (12.3% after cleanup, reviewed)" } }`
  — a reviewed decision that one metric (`outline`, `noise`, `colors`) does not apply to one sprite; a written reason is
  required and the validator counts them (`stats.art_exceptions`). Clean first (`pixellab_cleanup_sprite`), excuse last.
  Without `cast`, the first two `assets.portraits` are used (legacy).
- `actors`: which sides are on stage (default: none in intro, both in dialogue/checklist, left only in outro).
- Scene `cast`: `{ "right": { "voice": "kitamura", "portrait": "kitamura" } }` replaces the story cast for that side in
  this scene only (a new character in a new place). Line `bgm` switches the music when that line starts (the store's rain song).
- `lines[]`: `{ id, voice, speakerLabel, jaPlain, ttsText?, ttsFor?, jaRuby, vi, audioUrl, durationSec, ttsHash, mouth, moras }` — the last five are written by `voicevox_generate_story_audio`. `jaPlain` is always the text of `jaRuby` (dictation grades against it, also when a `ttsText` reads the line). `ttsFor` (written by the generator and タヌ Studio) is the words (kanji of `jaRuby`, no spaces) a `ttsText` and its clip were made for: when the subtitle changes, the validator reports `[Old Reading]` (`[Stale Audio]` while a clip is attached), the generator refuses to voice the old reading, and the Studio's save takes the clip off the line until the reading is confirmed and voiced again. `mouth` (`"0.10:a 0.24:i 0.31:n …"`) is the lip-sync timeline from VOICEVOX's `audio_query`: talking busts (rig or sprite sheet) show frame 1 on あ/え/お, 3 on い/う and 0 on ん, っ, pauses and m/b/p (override with `meta.json` `mouths`). Re-running the tool on an older story adds `mouth` with one `audio_query` per line and keeps every clip, even ones named differently from the line id. A line whose audio is not from VOICEVOX (a recorded voice, another TTS) gets its `mouth` from `audio_mouth_timeline` (Rhubarb Lip Sync's phonetic recognizer when `$RHUBARB_BIN` is set, else the loudness of the voice; `story_dir=` fills every line with audio and no `mouth`). `moras` (`"0.10:コ 0.24:ン 0.31:ニ …"`, written with `mouth`; a song's from what it sang) is when each mora of the clip starts: the caption — and the Dictation answer while its clip plays — lights up mora by mora as it is said (karaoke, `web/src/engine/karaoke.ts`): the caption's morae (its kana and furigana) are counted, and as many as the voice said light at their own onsets, else each at the same share. A line voiced before `moras` existed has its morae spread over the time its `mouth` moves (pauses left out); re-running the tool adds `moras` with one `audio_query` per kept clip. `?karaoke=off` turns it off; the MP4's `.ja.vtt` carries the same times as WebVTT timestamps.
- `reading`: `{ sectionTitle, subtitle, sentences, vocab, grammar, quiz }`. Daily Dictation is built automatically from all voiced lines.

### Cinematic player v2 (Classmate-style chrome, labels & mini-games)

`CinemaStage` renders every cinema story as one player: a top bar (title + `?` card, `ふ` furigana, `JA·VI`, mute, close),
the 16:10 pixel stage, and a caption bar *under* the stage (speaker, Japanese with ruby, Vietnamese, or the outro
buttons). During an interaction its `hint` sits at the TOP of the frame (the stamp and brand step aside), so lines
spoken while tapping keep their subtitles. UI type: Japanese labels / telops in DotGothic16, Vietnamese UI lines in
VT323 (DotGothic16 and Press Start 2P have no Vietnamese letters). Tags near the frame edge hang inwards.
All coordinates below are in the 320x200 virtual frame. Example: `hanami-first`.

```json
{
  "brand": "jp-pixel-story.vn",
  "look": { "vignette": false },
  "assets": { "items": { "bento": "/stories/hanami-first/assets/items/bento.png" } },
  "characterCard": { "nameJa": "ゆい (YUI)", "subtitle": "{東京|とうきょう}の{大学生|だいがくせい}",
    "facts": [ { "label": "SỞ THÍCH", "value": "お{弁当|べんとう}を{作|つく}ること" },
               { "label": "BÍ MẬT", "value": "...", "locked": true } ] },
  "scenes": [
    { "type": "cinema_intro", "titleCard": { "title": "はじめてのお{花見|はなみ}", "subtitle": "JLPT N4", "credit": "..." } },
    { "type": "cinema_dialogue", "stamp": "TOKYO · THÁNG 4 · CHỦ NHẬT", "overlays": ["light_rays", "petals"],
      "labels": [ { "text": "{桜|さくら}", "sub": "hoa anh đào", "x": 250, "y": 40, "to": [228, 70], "afterLine": 1 } ],
      "lines": [ ... ] },
    { "type": "cinema_dialogue", "actors": ["right"],
      "interaction": { "type": "drag", "hint": "Kéo hộp cơm đến tấm thảm",
        "items": [ { "id": "b", "item": "bento", "from": [52, 150], "to": [168, 164], "label": "{弁当|べんとう}", "labelVi": "cơm hộp" } ],
        "doneLine": { "id": "h05", "voice": "yui", "jaPlain": "...", "jaRuby": "...", "vi": "..." } } },
    { "interaction": { "type": "hold", "hint": "Giữ để rót trà",
        "hold": { "label": "{注|そそ}ぐ", "x": 252, "y": 70, "durationSec": 2.2, "item": "teapot", "streamTo": [262, 132] } } },
    { "interaction": { "type": "tap", "hint": "Tìm 3 cánh hoa rơi",
        "spots": [ { "id": "p1", "x": 60, "y": 90, "r": 12, "item": "sakura", "label": "一" } ] } },
    { "type": "cinema_outro", "summary": "{今日|きょう}は…", "outroLabels": { "reading": "📖 ĐỌC BÀI →" } }
  ]
}
```

- `stamp`: string or `{ text, x?, y? }` — typewriter-style location/date stamp (top-left by default).
- `labels[]`: pixel tags `{ text, sub?, x, y, to?, afterLine?, style? }`; `to` draws a crisp 1px leader line, `sub` (Vietnamese)
  hides when VI is off, `afterLine` delays the tag until that line (0-based) starts.
- `interaction` runs after the scene's lines; `hint` shows in uppercase at the top of the frame with progress (`1/3`).
  `drag` (items from `from` to `to`, dotted arc hint + target glow), `tap` (find `spots`, optional `line` per spot; a
  press finds the NEAREST spot not found yet within its `r` — at least 8 px — and of two found spots' word tags that
  would cover each other only the later shows, so spots side by side count ひとつ → ふたつ → みっつ in one place),
  `hold` (press-and-hold meter for `durationSec`, optional `item` sprite + pixel `streamTo`). `doneLine` plays on completion.
  A drag item may carry its own voiced `line` (`sXX_dNN`: ピヨ names each day card as it lands in ようびの うた): it is
  queued on the voice chain, so quick drops never talk over each other, and autoplay waits for it before the next drag.
  In `autoplay` / exported videos a pixel cursor performs the interaction, so MP4s show the whole game.
- Objects that change with the player's hand (the reference player's lever / dial / gauges):
  - `slide` `{ from, to, label?, panel?, reveal? }`: drag a handle along a track (a sliding door, a lever, a
    curtain). `panel` (a rect of the painting) moves with the handle and `reveal` (another backdrop) shows where
    it was, so a fusuma really opens on the next room (tsuru `slide_fusuma`: the crane appears in the gap; a done
    cue `backdrop` then cuts to that room).
  - `turn` `{ x, y, r, from, to, kind: "clock" | "knob", turns?, unit?, label? }`: turn a big dial by dragging
    around it. `clock`: `from` / `to` in hours (4.8 = 4:48), the minute hand turns once per hour, and the readout
    under the dial says the time in Japanese with furigana as it turns (4時48分 -> 5時半: hachiko `every_evening`).
    `knob`: `from` -> `to` in `unit` over `turns` turns (a stove, a radio).
  - `pump` `{ x, y, r, count, label?, sfx?, beatSec? }`: a rhythm button — each press (click, tap, Space / Enter)
    is one beat: `sfx` plays (default `thud`), `label` pops up ("ぺったん"), one pip per beat fills. A ring
    shrinks onto the button every `beatSec` (default 0.8) as a metronome, but off-beat presses count too (no
    failing). Drive the workers with `drive.by: "step"` (omusubi-kororin `mouse_house`: the mice pound mochi).
  - A prop with STATES (a candle off / lit, a lever down / up) is a `kind: "poses"` sheet like a character (base
    painting + "change only the X" edits), shown as a `people` entry (`"prop": true`: no face, so the face
    test lets interactions touch it — the gift box whose lid you slide) and driven with `interaction.drive`.
- Counting and piles: drag items with the same `pool` are interchangeable (a press takes the one under the finger, a
  drop anywhere on the pool's targets fills the FIRST free one: a 3-2-1 pyramid builds in order; `[Drag Clash]` ignores
  a pile of one pool). `interaction.stepLines`: one line per step in the order the player makes them (k-th item placed,
  spot found, pump beat), queued so they never overlap, with a breath before the done-lines (お月見: ピヨ counts
  ひとつ…いつつ as the dango go on the sanbō; voices `sXX_kNN`). Line `waitSec`: wait before the line (someone walks in,
  takes a bite) — cues at `line: n` then fire when it starts.
- Lines: `thought` `{ images: [{ item } | { sprite, frame, crop? }], who?, side?, at?, bg? }` shows a thought bubble
  (a framed picture + 3 growing dots from the thinker's head) while the line plays: what someone wishes or
  imagines (〜たい, 〜たかった; kasa-jizo market: ojiisan pictures obaasan smiling beside mochi). Thinker: `who`
  (a scene person), else `side` (a bust), else `emoteWho` / the speaker.
- `assets.items`: small palette-locked object sprites (`pixellab_clean_sprite` on an `art-src/` raw image) used by interactions.
- `titleCard`: intro panel `{ title, subtitle, credit }` (falls back to `bannerTitle` / `bannerSubtitle` / story title).
- `overlays[]`: several atmospheric layers in order (`light_rays`, `petals`, `leaves`, `snow`, `rain`, `bath_steam`, `fireflies`, `fireworks` — 花火 bursting in the sky, x 88-292 and y 20-60 (± 40 px of sparks), lit over a night grade); `overlay` still works.
- `summary`: one-line recap (ruby allowed) shown above the end buttons of `cinema_outro`.
- `characterCard` (parchment info card, opened with `?`): `nameJa`, `subtitle` and fact values accept ruby; `locked: true`
  facts show "??? — hoàn thành truyện để mở khoá" until the outro is reached.
- `brand`: small watermark in the stage corner. `look.vignette`: opt-in subtle dithered corner vignette.
- Scene changes use a Bayer-dither dissolve (a scene's `transition` or the lesson's `direction` choose another: cut,
  fade, wipe, iris, slide, pixelate — references/direction.md); voices are generated for `doneLine` (`sXX_done`) and
  spot lines (`sXX_tNN`) too.
- Furigana rule: every kanji in `titleCard.title`, `labels[].text`, interaction labels, `summary` and `characterCard` must use
  `{漢字|かな}` — the validator fails stories with `artQuality` (warning for legacy stories).

### Vibe kit (acting, camera, light, sound)

Per line (scene lines, `doneLine`, choice `responseLine`):

```json
{ "id": "l03_l02", "voice": "haruko", "jaRuby": "...", "vi": "...",
  "emote": "shock", "emoteSide": "left", "camera": "punch", "sfx": "shock",
  "telop": { "text": "いつもはちょっと{違|ちが}う！？", "sub": "Bình thường… khác cơ á!?", "color": "ai" } }
```

- `emote`: `sweat`, `anger`, `heart`, `sparkle`, `shock`, `question`, `note`, `dots`, `gloom` — pixel manga symbol over
  the speaker (or `emoteSide`), pops in and animates while the line plays; brings a default sound effect.
- `camera`: `push` (slow zoom toward the speaker), `punch` (comedic snap zoom), `close`, `shake`, `pan_left`, `pan_right`.
  With `emoteSide` the camera frames the actor who reacts. The 320x200 frame is cropped at presentation, never resampled.
- `shot` (direction kit, wins over `camera`): a size `ws` `fs` `ms` `mcu` `cu` `ecu` `two`, a move `static` `push_in`
  `pull_out` `zoom_in` `zoom_out` `pan` `shake` `handheld`, both (`"cu push_in"`) or `{ size, move, on, to, dur }`
  (`on`: `left`, `right`, `both` or a person of the scene; default the speaker). Framed by the rules of composition
  (eyes on the upper third, lead room); with `story.direction` every line gets a planned shot — references/direction.md.
- `telop`: big variety-show caption (string or `{ text, sub?, color?: "shu"|"gold"|"ai"|"white", x?, y? }`, % of stage).
- `sfx`: `pop`, `ding`, `whoosh`, `boing`, `shock`, `sparkle`, `thud`, `gloom`, `heart`, `chomp` (`"none"` silences the
  emote sound — e.g. a line over an action that sounds itself, below).
  Files live in `web/public/audio/sfx/` (regenerate with `cd web && npm run render:audio`).
- The stage's own sounds need nothing in the story: a card grabbed (`click`), a tap spot found / a card placed / a
  slide or dial done (`scan`), the game won (`fanfare`), a scene change (`transition`), the outro (`chime`) are logged
  as sfx `ui:<name>` and mixed into the MP4 (`/audio/sfx/ui_<name>.wav`, rendered from `UI_SOUNDS` in
  `web/src/audio/themes.ts` — the tones the app plays live).
- `castPortrait`: switch a cast member's expression from this line on (`{ "right": "otsu_plead" }`, keys of
  `assets.portraits`); `castExit`: sides that slide off the stage when the line starts (`["right"]`, a farewell).

Choices (`cinema_checklist`): `minigame.mode: "one"` makes the buttons a single pick (the others lock, the story goes on
after one answer) — `"all"` (default) asks to try every answer. `autoPick` is the answer taken in autoplay / videos;
`prompt` is shown in the caption bar until a choice is made.

Lesson-wide: `direction` — a preset (`storybook`, `anime_comedy`, `documentary`, `quiet_drama`, `music_video`) or
`{ preset, autoShots, visual, motion, camera, edit }` to change parts of one: a shot for every line, a transition for
every scene change, the preset's motion timing and listener dimming (references/direction.md; `direction_list`).
Per scene: `transition` — the way INTO it (`cut`, `dissolve`, `fade`, `wipe`, `iris`, `slide`, `pixelate`, or
`{ type, dur, dir, color }`).

Per scene: `light` (`day`, `morning`, `golden`, `dusk`, `night`, `rain`, `warm`, `dark` = lights out) — one grade over
backdrop, actors and items (the game UI — beacons, tracks, dials, meters — is drawn above it and stays lit); `bgm` (`calm`, `happy`, `tender`, `night`, `sad`, `rain`, `snow`, `none`, or a theme name) — switches the music from this scene on. Moods play recorded loops (`web/src/audio/themes.ts` `BGM_FILES`, from `labs/mascot-motion`): calm = koto, happy/bright = ukulele, tender = music box, night = music box + crickets, sad = music box in A minor, rain = the sad tune under rain, snow = winter bells, club/dance = a 140 BPM jersey-club beat for the dances; `chiptune` / `default`, `depato_sunny`, `depato_rain` keep the 8-bit themes. No `bgm` anywhere = koto. The MP4 exporter renders the same loops.
The MP4 exporter renders the same BGM themes and SFX into the video, with the music ducked under the voices.

### Series mascot: StackChan (`mascot`, scene `tips`, cast `mascot`, people kind `stackchan`)

The same pixel StackChan as the ことば畑 Anki add-on (dungmt2808/kotoba-anki), drawn in code
(`web/src/engine/mascot/stackchan.ts`): box body, screen face, 13 moods, wardrobe, talking mouth.

```json
"mascot": { "kind": "stackchan", "name": "StackChan", "wear": { "head": "nonla", "neck": "scarf" } },
"scenes": [
  { "id": "intro", "people": { "bot": { "kind": "stackchan", "x": -96, "y": 190, "wear": { "head": "nonla" } } },
    "cues": [ { "line": 0, "people": [ { "who": "bot", "walkTo": 40, "speed": 26, "then": "wave" } ] } ],
    "tips": [ { "after": 0, "who": "bot", "mood": "happy", "text": "Chào cả nhà!", "ja": "お{花見|はなみ}に{行|い}こう！" } ] },
  { "id": "s2", "tips": [ { "after": 1, "mood": "think", "text": "「Vた + ことがありません」: chưa từng…",
                           "ja": "{桜|さくら}を{見|み}たことがありません。" } ] }
]
```

- `tips` pop up between the lines (`after` = line index, -1 = before the first) and pause the scene for `sec`
  (default from the text length): StackChan rises at the bottom centre with a speech bubble (Vietnamese `text`, Japanese
  `ja`, both with ruby). With `who` (a `people` id) the bubble sits over that StackChan in the shot, which waves instead.
- Moods: idle, happy, star, sad, think, heart, wink, surprise, cool, cry, kira, pout, sleep. Wardrobe `head`/`face`/`neck`:
  leaf, hachimaki, catears, straw, santa, nonla, grad, crown, glasses, bandaid, bow, scarf, bell; `shell`: sky, matcha, sakura, gold.
- As a speaking cast member: `"cast": { "right": { "voice": "stackchan", "mascot": "stackchan" } }` (bust, scale 4 = the
  96 px portrait height); its mouth moves while its lines play and its mood follows the line (`mascotMood`, or the `emote`).
- In a wide shot: `people` kind `stackchan` (full body, scale 2: stand / walk / wave / sit, steps follow the distance walked).

### Procedural mascot cast: タヌ / ピヨ / ダイフク (`people` kind `mascot:<key>`, cast `mascot: "<key>"`)

The code-drawn cast of `labs/mascot-motion` runs in the lessons too: one core, `web/src/engine/mascot/`, which タヌ Studio
and the episodes load as its build `labs/mascot-motion/mm_core.js` (`web/tests/mascot_golden.test.mjs`). Keys: `tanu`, `piyo`, `daifuku`, `neko`, `tsuru` (+ guests of
`labs/mascot-motion/characters.json` or `story.mascotCast.guests`); costumes `ojiisan`, `ojiisan+kasa`, `obaasan`, `musume`.

- Wide shot: `"people": { "tanu": { "kind": "mascot:tanu", "x": 120, "y": 186, "scale": 1.4, "pose": "stand" } }`;
  a cue `{ "who": "tanu", "do": "count_up" }` plays an action **from the cue** (one-shot actions start at their first key)
  and blends out of the pose before (0.16 s); `walkTo` walks with steps, `then` is the pose on arrival.
- Actions = the code actions (`web/src/engine/mascot/schema.json` `actions`: idle, walk, bow, happy, surprise, cry, sit, …)
  + **every motion of タヌ Studio's `labs/mascot-motion/motions.json`** (bundled into the app: count_up, blow, moon_gaze,
  sneak_eat, sob, write_letter, hug_duet.A …) + the story's own `mascotMotions`. The validator fails on any other name
  (`[Mascot Action]`, with close names) — a typo used to play `idle` silently.
  The story's own motions and guests are checked as タヌ Studio's (`[Mascot Motion]`: dur, keys, ranges, eases, a
  `base` loop through the shared pack; `[Mascot Cast]`: guest kind, colours #rrggbb, palette).
- Dances: `dance_wassup` (16 beats, looped: groove, a hand-to-forehead "wassup" salute, a point at the camera, the
  jersey arm pump, hands on the head, a jump — an original routine in the spirit of the 2026 jersey-club trend) is
  written in BEATS by `labs/mascot-motion/dances.mjs` and stored at 140 BPM. Dance to the beat with the scene's
  `bgm: "club"` (an original 140 BPM jersey-club loop, `gen_bgm_club.py`; alias `dance`): the music and a `pose`
  of the dance both start with the scene, so they stay on the beat for as long as the scene holds (`holdSec`: 6.857 s a
  loop). Another tempo: `node dances.mjs --bpm 150 --write` and `gen_bgm_club.py --bpm 150` (and `loopSec` of `club`
  in `themes.ts`). Two dancers mirror each other by `face`. `sing_sway` (8 beats at 120 BPM: a bounce on every beat, a
  sway every two, arms low then up and waving) is the dance of a song: it keeps its song's tempo when `--bpm` re-times
  the club dances (`node dances.mjs --dance sing_sway --bpm 100 --write` re-times it alone). Start it with a cue on the
  sung line (`{ "line": i, "people": [{ "who": "piyo", "do": "sing_sway" }] }`) so its beat 0 is the clip's first beat.
- Songs (`art-src/youbi-uta/song.py`, 「ようびの うた」): a song is ONE clip — the voices sung by VOICEVOX's song API
  (`/sing_frame_audio_query` with the teacher style 6000 波音リツ, `/frame_synthesis` with a singer's singing style:
  ずんだもん 3003, 春日部つむぎ 3008, もち子さん 3080 …, all in `voicevox_characters.json`) mixed with a band — so it plays
  as one line whatever the player's line gaps are:
  `{ "id": "y10", "voice": "piyo", "speakerId": 3008, "jaRuby": "<the whole lyric>", "audioUrl": "…/song_a.mp3",
  "durationSec": 20.64, "mouth": "<the voice's mora timeline>", "lyrics": [ { "at": 1.65, "jaRuby": "{月曜日|げつようび}…",
  "vi": "…", "speakerLabel"?: "みんな", "telop"?: { "text": "{月|げつ}・{火|か}", "sub": "…" } } ],
  "chorus": { "tanu": "<tanu's mora timeline>", "daifuku": "…" }, "singers": { "tanu": 3003, "daifuku": 3080 } }`.
  `lyrics` are captions timed on the clip (seconds into it; increasing, each with `jaRuby` + `vi`, before the clip's end):
  the caption bar, the singer's name and the telop follow the clip's own clock (the mouths' clock; the virtual clock in
  an MP4). `chorus` = the mascot people singing along, each with ITS OWN mouth timeline (rendered alone, with rests where
  the others sing, so a mouth is shut during another's solo; `""` = the line's `mouth`); `singers` = the VOICEVOX style
  each of them sings with — their voices are in the clip, so the credits (player, package, MP4) name them like
  `speakerId`. The validator's `[Lyrics]` / `[Bad Chorus]` / `[Credit]` check them; dictation skips a sung line. Give it
  a `ttsHash` from its spec so a TTS run keeps the clip. `lesson_song` (MCP) writes all of it from a score. The clip
  carries its own band, so the scene's music rests while it plays and comes back after it (the player and the MP4:
  `bgmAroundLine`, `web/src/engine/stageRuntime.ts`); a sung line with its own `bgm` keeps that music instead.
- Caption pages: in a fixed caption box (the 9:16 player, and every recording / MP4) a line too long for it is shown in
  2-3 pages, cut at its sentences or clauses (never inside 「」), the Vietnamese cut at the matching sentence (or the
  clause nearest the same share), each page timed on the voice's own pauses (its `mouth`): `web/src/engine/captionPages.ts`,
  the same mechanism as a song's `lyrics`. Nothing to write: a line keeps one `jaRuby` / `vi`; two short sentences
  read better than one long one all the same.
- Songs: writing one (`mcp-server/song_maker.py`; MCP `song_check` / `lesson_song`; the method: SKILL.md "Songs"):
  `{ "id": "aisatsu", "bpm": 116, "key"?: "C" | "Am" (a minor key), "time"?: "4/4" | "3/4",
  "band"?: "ukulele" | "lullaby" | "piano" | "brass", "title": { "jaRuby", "vi" },
  "singers"?: { "<person>": <singing style> } | ["<person>", …], "names"?: { "<person>": "タヌ" }, "everyone"?: [ids],
  "intro"?: 4, "outro"?: 4, "introChords"?: "C | G7", "outroChord"?: "C", "phrases": [ { "who": "all" | "<person>",
  "jaRuby", "vi", "telop"?: { "text", "sub" }, "notes": "お:C4:.5 は:D4:.5 よ:E4:2 _ …", "chords": "C | F G",
  "harmony"?: { "who": "<another singer>", "third": "below" | "above" } | { "who", "notes" } } ] }`.
  A note is `lyric:pitch:beats` (beats 1 when left out; a pitch is C4 = middle C, F#4, Bb3 or a MIDI number), `_` /
  `_:2` a rest, or a list `[lyric, pitch, beats]` (`["", null, 1]` a rest). One mora a note, a long vowel the note held
  (never ー), the particle は sung わ (を お, へ え). A phrase is whole bars (4/4, or 3/4 for `"time": "3/4"`); its chords
  one string, bars split by `|`, 1-4 chords a bar (1 → 4 beats, 2 → 2 + 2, 3 → 2 + 1 + 1, 4 → 1 each; in 3/4 1-3: 1 → 3,
  2 → 2 + 1, 3 → 1 each). A waltz's intro is 6 beats and its outro 3 by default. A minor key opens and ends on its tonic
  chord (`introChords` / `outroChord` default to the key's tonic: C, Am …) and its runs climb its natural minor scale.
  `harmony`: a second singer (not one singing the tune) on the same words a diatonic third below / above the tune, or
  written `notes` (the same beats; a long 2nd, tritone or 7th against the tune is warned about); the caption names both.
  In a lesson the singers default to the scene's mascots, each with style 3000 + the talk style of its lesson voice. The
  clip is `audio/<line>-<fingerprint>.mp3`: the fingerprint is the sound only (notes, chords, tempo, band, singers, and
  the time / key mode / harmony when given), so a caption edit keeps the clip. After singing, each singer's take is
  measured against its notes (`pitch`: each phrase's median in cents, the notes more than 50 cents off as warnings).
  The sung line keeps its score as `songScore` (and `songFingerprint`), which タヌ Studio's ♪ Bài hát and `lesson_song`
  (`line:`) open to change the song; the app does not read them.
- Bust in a dialogue shot: `"cast": { "left": { "mascot": "tanu", "mascotAction": "idle", "scale": 3 } }` (mood from the line).
- The speaker talks: a mascot person whose id is the line's `voice` lip-syncs to the line's `mouth` (VOICEVOX mora
  timeline); the others, idle or sitting, glance at it. Name the people after the voices (`tanu`, `piyo`, …).
- タヌ Studio's worlds are sets drawn by the lab's own code (`labs/mascot-motion/world*.js` via
  `web/src/engine/proc/labsWorlds.ts`): `set:village` `{ cam, tod, todTo, todSpeed, fullMoon, matsuri }` (tod 0 day → 1 sunset
  → 2 night, easing from `tod` to `todTo`; `matsuri: true` a summer festival: yatai stalls on the back of the path at
  world x 250-800 (cam 230-820 shows them) and strings of chōchin lanterns at y 86-104, lit at night), `set:engawa` `{ plate, tray, cloud1|cloud2|cloud3 (cue: blown away), clear }` (the
  お月見 veranda: plate / sanbō with that many dango, susuki vase, fireflies), `set:moon_close` `{ rabbit }` (the MCP's
  `set_backdrop` names two of them as the Studio's knobs do: engawa's `tray` is the knob `dango`, `set:moon_close` the set
  `moon`; `lesson_get` shows each set scene's `set_backdrop` args, and the stored names are taken too). Their props are
  depth-sorted with the people and the set's light tints the cast (moonlight on the engawa), never the painted set.
- More sets from タヌ Studio's Scene tab (same lab code): `set:plain`, `set:snow` `{ cam, night }`, `set:house`
  `{ fusuma, door }`, `set:stage` `{ curtain }` (1 shut, 0 open; a cue eases it over 1.8 s), `set:pond` (the pier: feet y 151), `set:closeup` `{ tod }`. The Scene tab's
  "→ Chèn vào bài" turns a staged scene into such a scene (set, places, facing, action, costume; `holdSec` long enough for
  a one-shot action to play out).
- Duets: two mascot people posed `hug_duet.A` and `hug_duet.B` are one pair: they start `sep` apart around the middle
  of where you put them, walk toward each other, rest their hands on each other and are drawn in the duet's layer order.
  Emotes, thought bubbles, tips and taps follow where the duet placed them, not the authored x.
- What a motion does around a mascot (lab code `props.js`, a pure function of the scene clock — seek / MP4 safe): an
  action whose keys carry `rodA` (`cast`, `wait_fish`, `reel`) holds a rod with line and bobber; the `release` key throws
  the bobber onto the water 19 px under the caster's feet (stand on the pier of `set:pond`); a `hug` key sends hearts.
- Motion events sound by themselves, once each at the key's own time (logged as sfx `event:<who>:<event>`, mixed into
  the MP4 there): `hug` → `ding`, `release` / `puff` → `whoosh`, `grab` → `pop`, `chomp` → `chomp`
  (`web/src/engine/proc/mascotProps.ts` EVENT_SFX, the lab episodes' sounds). Don't add the same sound to the line
  that starts the action (`sfx: "none"` when its emote would add one).
- Who does what on a line: タヌ Studio's lesson form writes plain line cues `{ "line": i, "delay"?: s, "people": [{ "who",
  "do" }] }` (a chip per move under each line, ↑ / ↓ / ✕ on a line carry its cues; moves written by hand show as chips
  too). A cue on a line the scene does not have is `[Bad Cue]`.
- Layers: a cue move `{ "who": "tanu", "over": "wave", "overSec"?: 1.2 }` plays an action ON TOP of what the mascot is
  doing (wave while walking or sitting): a keyframe motion overrides only the fields its keys name, a code action only the
  upper body; it blends in and out over 0.16 s.
- Reactions: people `onTap` `{ do?, over?, hop?, sfx?, line? }` — a tap on that person outside a mini-game makes it react
  (お月見: タヌ waves, ピヨ hops, ダイフク laughs); `line` is a voiced story line (`sXX_tap_<id>`), skipped while someone
  speaks. Validated like cue actions; logged as an sfx event `tap:<id>`.
- Port of a lab episode, end to end: `art-src/tsukimi/build_story.py` (お月見: the lab's VOICEVOX clips → MP3 + `ttsHash`).
- Raster exports from タヌ Studio into `assets/` go through `mascot_export_to_story` (locks to the story palette, reports the
  `merged` colour groups; palette `mascot_cast` keeps every cast colour).

### Route B — code-drawn worlds, full-body people, cues (`set:`, `people`, `cues`)

Everything drawn in code from one style kit (`web/src/engine/proc/`), characters act in a wide shot, and
the world changes with the story. Example: `hachiko` (ported from the old standalone page).

```json
{ "id": "every_evening", "type": "cinema_dialogue", "backdrop": "set:shibuya", "actors": [],
  "set": { "sky": "dusk", "lamp": 1, "lit": 1, "clock": 4.8 },
  "people": { "hachi": { "kind": "dog", "x": 214, "y": 150, "face": "right", "pose": "sit" },
              "sensei": { "kind": "sensei", "x": 272, "y": 150, "hidden": true } },
  "lines": [ ... ],
  "cues": [ { "done": true, "set": { "clock": 5.5 } },
            { "done": true, "delay": 1.0, "set": { "train": "go" } },
            { "done": true, "delay": 4.9, "people": [ { "who": "sensei", "walkTo": 238, "speed": 16 } ] },
            { "done": true, "delay": 6.6, "people": [ { "who": "hachi", "pose": "stand", "hop": 1.6 } ] } ],
  "interaction": { "type": "tap", "hint": "Bấm vào đồng hồ", "spots": [ { "id": "clock", "x": 272, "y": 78, "r": 10 } ],
                   "doneDelaySec": 7.4, "doneLines": [ { "id": "h07", "emote": "heart", "emoteWho": "hachi", ... } ] } }
```

- `backdrop: "set:<name>"` + `set` parameters: `shibuya` (sky morning|dusk|night|grey|winter blending 1.5 s, sun, moon, stars,
  far, ground, tree spring|summer|autumn|winter, snow, lit, lamp, clock hour (hands ease), train go|loop, weather
  sakura|rain|leaves|snow, crowd {n, seed}, statue {x}, cloth 1→0 unveils, paper [x, y]) and `shibuya_today`.
  The world sits 20 px low: people stand on y = 150, the station clock is at (272, 78).
- `people`: `{ kind: dog | bronze-dog | sensei | person | sprite:<key>, x, y, face, pose: stand|walk|sit|run, age, coat,
  seed, hidden, hideWhileInteract }`. `sprite:<key>` uses an `assets.sprites` meta.json with clips idle / walk / sit / run
  (PixelLab walk cycles go through `pixellab_slice_spritesheet` with `registration: "centroid"`, `facing: "right"` and a
  walk clip `{ "frames": [0..7], "fps": 10, "stridePx": 28 }` (≈ 2 × the foot spread of a contact frame; generated sheets
  whose figures are not evenly spaced: `split: "gaps"`; `pixel_pitch` fixes the scale): walk frames follow the distance travelled, so the
  feet stay planted at any `speed`; the sprite is mirrored when it faces the other way). People also work on painted
  `bg:` scenes (e.g. `hanami-first` intro: Minh and Yui walk into the park; prompts in `art-src/hanami-first/PROMPTS-walk.md`).
  The validator warns `[Sprite Clips]` (no idle / no walk clip) and `[Foot Slide]` (walk clip without `stridePx`).
- `cues` (the validator fails on any other key: a cue the engine cannot read does nothing):
  `{ at | line | doneLine | done | choice | spot, ifChoice, delay, set: {...}, backdrop, actors, people: [{ who, walkTo, speed,
  then: pose|"exit", x, face, pose, show, fadeOut, hop }] }` — anchors are recorded as the scene plays, so videos are
  deterministic. `choice: "<id>"` fires when that answer is picked; `ifChoice` keeps a cue only if that answer was picked
  earlier in the story. `backdrop: "bg:loom"` cuts to another picture (a door slides open on another room); the scene's own
  `motion` stays with the scene's backdrop, the new one brings its `backdropMotion`.
- Other code-drawn sets: `konbini_skyline {title}`, `konbini_exterior`, `konbini_interior`, `konbini_counter {scanned}`,
  `konbini_closeup {effect: "microwave"|"polite_bow"}`, `konbini_outro {warmed}` (story `konbini-onigiri`).
- Lines: `emoteWho` puts the emote (and camera focus) on a person. Interactions: `doneLines` (several lines after the
  game, cues can anchor on them), `doneDelaySec` (let the cues play first), drag `items[].person` drags a person.
- `holdSec`: minimum time on screen (scenes without lines, e.g. seasons passing).
- `portrait: { x, w, y }` (optional): the window of the stage a VERTICAL video shows (stage px: its centre x, its width
  80…320, the centre y when it crops top and bottom). The 9:16 player (`?aspect=9:16`; `export_video.mjs --aspect 9:16`
  → 1080×1920 for TikTok / Reels / Shorts; `lesson_preview` / `lesson_export_mp4` `aspect: "9:16"`) puts the title
  over the stage and the caption under it (the bottom left free for the app's own text and buttons); the voices are
  credited on the video's end card and in `<out>.description.txt`, never over the lesson. By default a dialogue scene is framed round its
  people (at least as tall as the frame, a stage pixel a whole number of video pixels, the feet kept in) and a scene
  with a mini-game, a title card or nobody on stage shows the whole stage (`web/src/engine/portrait.ts`). Give
  `portrait` only to frame something else (a prop, a sign) or when people stand far apart (their window grows to keep
  them all, smaller on the phone).

### Acting with key poses (`kind: "poses"` sheets, `interaction.actors`, `interaction.drive`)

Characters act by CHANGING POSE (a new drawing per beat, like the reference player's Edison: walk in, write,
hold up the bulb, hand on chin, hand on the lever), not by sliding one portrait around. Make the art with
`art-src/<story>/art.json` characters of `kind: "poses"` (prompts and the splice technique:
`art-src/kasa-jizo/PROMPTS-poses.md`): every pose of a character in ONE sheet, one pitch, one pivot (feet),
one colour budget; meta clips `<pose>` (base frame) / `<pose>_loop` and `poses: {name: [frames]}`.
```json
"people": { "ojiisan_work": { "kind": "sprite:ojiisan_poses", "x": 80, "y": 168, "pose": "weave",
                              "onlyWhileInteract": true } },
"interaction": { "type": "hold", "hint": "Giữ tay để ông lão đan nón", "actors": [],
                 "hold": { "label": "{笠|かさ}を{編|あ}む", "x": 80, "y": 50, "durationSec": 1.8 },
                 "drive": { "who": "ojiisan_work", "pose": "weave", "by": "holding", "fps": 4 } }
```
- `interaction.actors`: busts on stage WHILE the player acts (default: the scene's `actors`). `[]` cuts to a medium
  shot of `people`; the busts come back for the `doneLine` (a reaction shot).
- people `onlyWhileInteract: true`: the posing body exists only during the interaction (the opposite of
  `hideWhileInteract`), so the same character is never on stage twice (validator `[Double Character]` knows this).
- `interaction.drive` `{ who, pose, by, fps?, stepSec?, flash? }`: the player's input picks the frame of that key pose
  (the reference lever: arm and lever are ONE painting per state). `by`: `holding` (frames loop while held /
  dragged), `progress` (frames step through the progress; 2 frames = before/after, the last only when complete),
  `step` (each placed item / found spot plays the other frames once). `flash: [x, y]` sparkles on a frame change.
- Cuts inside a scene: a cue `actors` changes the busts on stage from that moment (`[]` = medium shot), e.g. a
  choice that makes her pour tea: `{ "choice": "warm_tea", "actors": [], "people": [{ "who": "oba_tea", "show": true,
  "fadeIn": 0.25 }] }` then `{ "choice": "warm_tea", "delay": 1, "people": [{ "who": "oba_tea", "pose": "pour_tea_b" }] }`.
  Each edit of a pose is its own clip named like its raw (`raw_pose_obaasan_pour_tea_b.png` -> `pour_tea_b`), so a cue
  can hold a state. Cue anchor `spot: "<tap spot id>"` fires when the player finds that spot (she gasps at the shoji).
  People `hidden` + a cue `show` (with `fadeIn`) step into the shot; put `emoteWho` on lines whose speaker is a person
  (choice `responseLine`s and spot `line`s included). Keep a posing body above the bottom row (y <= 178) in scenes
  with choice buttons. The validator checks `spot` / `choice` anchors and knows that a hidden person shown only by
  cutting cues never meets their own bust.
- A pose for a line or a moment: any clip is a `pose` of a sprite person, e.g. cue
  `{ "done": true, "people": [{ "who": "ojiisan_bow", "show": true }] }` with `pose: "bow"` when the narration says
  he bows. The validator flags `[Unknown Pose]` (not a clip of the sheet) and `[Bad Drive]`.
- Do not put ~100 px key poses in the same shot as an old 64 px walk sheet: one pitch per character per shot.
- The validator checks person kinds, cue anchors/people, `emoteWho`, set names; `set:` counts as code-drawn for `[Style Mix]`.

### Route C — motion layers on painted backgrounds (`scene.motion`)

Painted art gives the detail, code gives the movement. All coordinates are virtual (320x200) and every
effect is a pure function of scene time, so videos stay deterministic. Example: `日本の生活`.

```json
"motion": [
  { "type": "scroll", "speed": 26, "radius": 3, "rects": [[16, 56, 60, 56], [86, 56, 68, 56]] },
  { "type": "sweep", "rect": [0, 118, 320, 82], "speed": 26, "spacing": 46, "width": 12, "slant": 0.6 },
  { "type": "rumble", "period": 0.9 },
  { "type": "glow", "at": [157, 19], "r": 24, "color": "#ffe2b0", "period": 5, "min": 0.2, "max": 0.42, "flicker": false },
  { "type": "steam", "at": [[128, 117], [100, 136]], "rate": 1.4, "height": 18 },
  { "type": "shimmer", "rect": [118, 128, 64, 72], "minLuma": 150 },
  { "type": "mover", "item": "plane", "path": [[196, 95], [140, 95]], "durationSec": 15, "delaySec": 2,
    "ease": "linear", "flipX": false, "scale": 1, "show": "always", "front": [[161, 90, 3, 32]] }
]
```

- `scroll`: the background pixels inside the window `rects` become one continuous strip (mirrored, seamless) that
  slides past every window — the scenery outside a train or bus. `radius` keeps rounded window frames.
- `sweep`: diagonal light/shadow bands crossing a region (sun through poles). `rumble`: the world bumps 1 px "ta-tan".
- `glow`: a breathing, dithered light (lamps, TV, the sun). `steam`: puffs rising from points. `shimmer`: bright
  pixels of a reflection sparkle in a travelling wave.
- `mover`: an `assets.items` sprite along a `path` (top-left positions); `ease: "in"` accelerates (take-off),
  `scale: 0.5` for far away, `show: "moving"` hides it before/after its trip, `startOn` (a cue anchor such as
  `{ "done": true }` or `{ "line": 1 }`) starts its `delaySec` from that moment (the crane takes off once the snare is
  untied; until then it waits at its first point), and the `front` rects of the
  background are redrawn over it so it passes BEHIND mullions, bridges, planters...
- Objects baked into a painting are cut out with art.json `objects` (lasso `polygon` + `exclude` occluders, in RAW
  image coordinates): `pixellab_apply_art_manifest` writes the sprite to `assets.items[key]`, an emptied background
  to `assets.backgrounds[clean]` (hole filled), switches the listed scenes to it and reports the sprite's `origin`
  (the mover's first path point). Single cuts: `pixellab_extract_object`.
- The validator checks motion types, rects inside the frame and mover items; `scroll`/`mover` want a `bg:` backdrop.

### Reading page (`reading.chapters`, vocab `hanViet` / `forms`)

```json
"reading": {
  "chapters": [
    { "id": "ch1", "title": "{春|はる}の{公園|こうえん}", "titleVi": "Công viên mùa xuân",
      "sentenceIds": ["hr1", "hr2"], "scene": "tea_time" }
  ],
  "vocab": [ { "id": "yakusoku", "word": "約束", "reading": "やくそく", "hanViet": "ƯỚC THÚC",
               "forms": ["約束します"], "level": "N4", "partOfSpeech": "Danh từ", "meaningVi": "Lời hứa", "note": "..." } ]
}
```

- The reader shows a table of contents (第一章…, then 確認テスト), the chapter's scene backdrop (or `image`) with
  "▶ Xem lại cảnh này" (opens the animation at that scene), read-along of the whole chapter, and tappable vocab.
- Every vocab word found in the text (its `word`, or any of `forms` for conjugations) is underlined; tapping it opens a
  word card (reading, Hán Việt, level, meaning, note, the sentence that uses it). The validator warns
  `[Vocab Not In Text]` when a word can never be tapped.
- Reader settings (per device): text size, paper (和紙 / 古書 / 夜), 横書き / 縦書き, and 素読み (no underlines).

### Sprite `meta.json` (written by `pixellab_slice_spritesheet`)

```json
{ "spritesheet": "spritesheet.png", "frameWidth": 96, "frameHeight": 96, "frameCount": 4,
  "pivot": { "x": 47, "y": 95 }, "fps": 6, "palette": "jp_story_master",
  "clips": { "idle": { "frames": [0,0,0,0,0,0,0,0,0,0,0,2], "fps": 4, "loop": true },
             "talk": { "frames": [1,0], "fps": 7, "loop": true }, "happy": { "frames": [3], "fps": 6, "loop": true } } }
```
The pivot is placed on the stage ground line, so every frame of every clip stays registered.
`lock_expressions=True` adds `"expressionRegion": [x0, y0, x1, y1]` (the only area that differs between frames).

### Rig `rig.json` (written by `pixellab_build_rig`, next to `body.png` + `head.png`)

```json
{ "version": 1, "frameWidth": 96, "frameHeight": 96, "neckRow": 56, "neckExtension": 3,
  "pivot": { "x": 47, "y": 95 }, "palette": "jp_story_master",
  "body": { "image": "body.png" }, "head": { "sheet": "head.png", "frameHeight": 56, "frameCount": 4 },
  "fps": 6, "clips": { "idle": {...}, "talk": {...} } }
```
The engine draws body then head (current clip frame) with whole-pixel offsets only.

### Lesson package `<id>.lesson.zip` & credits (`author`, `source`, `license`)

A lesson travels as ONE file: タヌ Studio's **📦 Xuất gói** (from the draft being edited, saved or not) or
`cd mcp-server && uv run python lesson_package.py build <id> [--out x.zip]`; the library's **📦 Mở gói bài** (or
`?package=<url>`) plays it with no server, and `exporter/export_video.mjs --package x.zip` records the MP4 from it.

```
manifest.json            first: {"format": "jp-pixel-lesson", "version": 1, "id", "title": {"ja","vi"}, "level", "engine",
                         "story": "stories/<id>/story.json", "catalog": {library card}, "credits": [...],
                         "license": {"code", "content", "voices"}, "files": [{"path", "bytes", "sha256"}]}
CREDITS.md               the credits for people (same data)
stories/<id>/story.json  the lesson
stories/<id>/audio/...   every media file the story names, at its site path (also shared/...); sprite meta.json and
shared/...               rig.json bring their sheets
```

- `story.mascotMotions` / `mascotCast` in the package: the shared motions (`labs/mascot-motion/motions.json`, with their
  `base` motions — also the ones the story's own motions are built on) and guests the lesson plays are copied in — from タヌ Studio as it is when packaging, unsaved edits
  too — so the lesson moves the same on a site built before (or after) them; `manifest.motions` lists them.
- Opening refuses (app, exporter and Python alike): another format / version, a path outside `stories/` `shared/` or
  with `..`, a file not listed or with another sha256, media the story names that is not inside, `http(s)` media.
- Credits, by group: `text` = `story.author` (+ `series`, the title card's `credit`, `story.source`), `voice` = one
  **`VOICEVOX:<character>`** per character (speaker ids → `web/src/data/voicevox_characters.json`; an id not in the
  table is a `[Credit]` validator issue), `art` = the images inside, `code` / `sound` = what the app draws and plays.
- `story.license` (optional string): the rights of the lesson's own content, copied into `manifest.license.content`
  (e.g. `"CC BY 4.0 — tên tác giả"`). Without it: JLPT adaptations get the JEES / Japan Foundation note, others
  "tác giả bài giữ quyền (chưa ghi giấy phép)". See the repo's `CREDITS.md` for every media group. Links in the text
  fields (`author`, `license`, `source`, `series`, `credit`) are text, never media the package must carry.

## 4. Standalone Daily Dictation Pack (`dictation.json`)

Used by standalone HTML stories (generated by `voicevox_generate_standalone_pack`) and JLPT Listening exams (`jlpt-*-choukai` native single-sentence slices):

```json
{
  "id": "hachiko",
  "titleJa": "ハチ公の話",
  "titleVi": "Câu chuyện chú chó Hachikō ở ga Shibuya",
  "level": "JLPT N4",
  "items": [
    {
      "id": "h_01",
      "speakerLabel": "ナレーター",
      "jaPlain": "東京の渋谷に、上野先生という大学の先生が住んでいました。",
      "jaKana": "とうきょうのしぶやに、うえのせんせいというだいがくのせんせいがすんでいました。",
      "jaRuby": "{東京|とうきょう}の{渋谷|しぶや}に...",
      "vi": "Ở Shibuya, Tokyo, có một giáo sư đại học tên là Ueno.",
      "audioUrl": "/stories/hachiko/audio/line_00.mp3",
      "durationSec": 5.18
    }
  ]
}
```
