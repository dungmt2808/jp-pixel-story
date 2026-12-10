# Direction kit: how a lesson looks, moves, is shot and cut

One reusable system (`web/src/engine/direction/`, data in `directions.json`) for the four crafts a lesson video needs:

```
Direction
├─ Visual   palette, light, texture, typography, character design, hierarchy  (+ an art prompt for new assets)
├─ Motion   fast / base / slow durations, easings (enter = out, exit = in, move = in-out), spring, stagger
├─ Camera   shot sizes on a ladder, moves, framing rules, a camera grammar (which shot for which line)
└─ Edit     transitions, an edit grammar (which transition for which scene change)
```

A lesson opts in with one field; without it the player is the classic one (no shots, dissolves between scenes):

```json
"direction": "quiet_drama"
"direction": { "preset": "anime_comedy", "camera": { "dialogue": "ms" }, "edit": { "newPlace": "slide" } }
```

Try a preset on any lesson without editing it: `?direction=<preset>` (or `off`) in the player, `--direction <preset>` in
`exporter/export_video.mjs` (out/`<id>-<preset>.mp4`). Compare two presets side by side before choosing — taste is the
author's call, the rules only keep the film readable. Tools: `direction_list` (MCP, read-only) describes everything;
`lesson_edit` ops `set_direction`, `set_shot`, `set_transition`.

## Presets

| preset | for | camera | edit | motion |
|---|---|---|---|---|
| `storybook` | fairy tales, slice of life, most lessons | ws establish, ms dialogue, mcu push-in on a feeling | cut / dissolve / fade | calm, ease-out |
| `anime_comedy` | gags, konbini mishaps, variety energy | mcu dialogue, cu snap zoom on a reaction, ecu on a shock | cut / wipe / iris | fast, outBack bounce, spring telops |
| `documentary` | everyday Japan, JLPT listening scenes | ms dialogue, handheld drift on every close shot | cut / cut / fade | natural |
| `quiet_drama` | loss, longing, farewells (鶴の恩返し, ごんぎつね) | mcu dialogue, cu slow push-ins, slow pull-out at the end | dissolve / dissolve / fade | slow, sine |
| `music_video` | songs and dances | ws for the cast, snap zooms on the beat | cut / slide / pixelate | beat, springy |

Each preset's `visual` (`direction_list(preset)`) holds the palette, light, texture, typography, character-design and
hierarchy notes plus an `artPrompt` — use them when generating backgrounds and sprites for that lesson, so the art and
the camera tell the same story. The player applies: a colour `grade` (documentary: a cool neutral, quiet_drama: a cool
blue; none for the others), `dimListener` (how dark a listening bust is: the speaker reads first), `telopColor` (a
telop's colour when the line names none), `telopPop` (`steps` or `spring`).

## Shots (camera)

Sizes are crop factors of the 320×200 stage (pixel art is never cropped more than ×2.4):

| size | zoom | use |
|---|---|---|
| `ws` wide | 1.0 | where we are and who is there: the first line at a new place, a narrator, a group, a song |
| `fs` full | 1.15 | one person whole, with the place round them |
| `ms` medium | 1.3 | ordinary talk, gestures still read |
| `mcu` medium close-up | 1.55 | shot / reverse shot of a conversation |
| `cu` close-up | 1.85 | a reaction, a feeling, the line that matters |
| `ecu` extreme close-up | 2.4 | a comic shock — once a lesson |
| `two` two-shot | ≤ 1.25 | both speakers: agreement, a shared moment |

Moves: `static`; `push_in` (2.4 s, from one size wider: a feeling grows); `pull_out` (2.4 s, two sizes wider: a reveal,
the ending); `zoom_in` (0.22 s spring with a little overshoot: the comic snap); `zoom_out` (0.35 s: the punchline);
`pan` (1 s from the previous line's view to this subject); `shake` (an impact); `handheld` (a slow drift that never
stops; only on a cropped frame, so wide shots keep their labels).

A line's shot: `"shot": "cu"`, `"cu push_in"`, `"zoom_in"` (at mcu), or
`{ "size": "two", "on": "both" }`, `{ "size": "cu", "move": "pull_out", "to": "ws", "dur": 3 }`. `on`: `left` /
`right` (a bust), `both`, or a key of `scene.people`; default the speaker (`emoteWho`, a person keyed like the voice, or
the bust with that voice). A line's `shot` wins over its legacy `camera`, which wins over the planned shot; the
mini-game always sees the whole stage.

### Framing rules (applied to every shot)

- **Headroom / rule of thirds**: the eyes sit on the upper third of the frame, never in the middle.
- **Lead room**: a face looking right sits on the left third, with the open space in front of it.
- **Portrait (9:16)**: the subject goes to the middle of the window the phone shows, and shots crop less (the window
  already crops).
- **Zoom is interpolated on a log scale**, so a push-in has the same speed at ×1 and at ×2.

### Camera grammar (the planner, `planShots`)

For every line of a scene (in order of precedence):
1. a `lyrics` line (a song) → `song` (wide: the whole cast sings);
2. a line where the world acts — `thought`, `castExit`, `waitSec` → wide (see the action);
3. the first line at a place not seen yet → `establish` (ws);
4. the lesson's last spoken line → `closing` (a pull-out);
5. nobody on stage speaks (a narrator) → `narrator` (ws);
6. `emote` shock / anger or `action: startle` → `shock` on whoever reacts (a snap zoom);
7. `emote` heart, sparkle, gloom, sweat, question, dots → `emphasis` on the speaker, or `reaction` when the emote
   belongs to someone else (`emoteSide`, `emoteWho`): the listener's face is the story;
8. otherwise → `dialogue` on the speaker: shot / reverse shot.

Then the continuity rules:
- **No jump cut**: two still shots of one subject less than ×1.25 apart (one step on the ladder) hold the first one —
  change the size by two steps or change the subject.
- **Minimum hold**: a line under 0.9 s keeps the shot before it (a new frame cannot be read that fast), except a shock.
- **Never two pushes in a row** on one face: the second holds where the first ended.

### Transitions (edit)

| transition | dur | use |
|---|---|---|
| `cut` | 0 | the same place, time running on |
| `dissolve` | 0.59 s | a gentle move to another place (the classic player's only transition) |
| `fade` | 0.8 s | time passes (that night, the next morning), the end — through black (`color`) |
| `wipe` | 0.5 s | a lively change of place (`dir`: left, right, up, down) |
| `iris` | 0.9 s | a circle closes and opens: the end of a gag, an old-film feel |
| `slide` | 0.45 s | the new scene pushes the old one off (`dir`) |
| `pixelate` | 0.7 s | the frame breaks into blocks: a dream, a memory, a game-like jump |

All are drawn on the 320×200 pixels (Bayer dots, hard edges, whole-pixel slides, blocks: no alpha blending) from the
old scene's last frame as it was shown (camera crop included). The new scene starts at once (voices keep their times;
the exporter's timeline is unchanged). A scene's own: `"transition": "wipe"` or `{ "type": "fade", "dur": 1.2,
"color": "#ffffff" }` (the way INTO that scene). Edit grammar: same backdrop → `samePlace`; another backdrop →
`newPlace`; a new `stamp` or a change of `light` → `timeSkip`; into the outro → `outro`.

## Motion

Tokens: `fast` / `base` / `slow` seconds, `enter` (ease-out family: things arrive and settle), `exit` (ease-in: they
leave accelerating), `move` (in-out: from A to B), `spring` (stiffness / damping / mass, Remotion's convention),
`stagger` (the delay between the elements of one group). The busts slide in with `enter` over `base`, one `stagger`
apart; a checklist's answers come in one by one; a `spring` telop pops with the preset's spring as a CSS `linear()`
curve. Canvas and CSS share one table of named cubic-béziers (`timing.ts` `BEZIERS`, the easings.net curves), so the
same name is the same feel in both.

`timing.ts` mirrors Remotion's helpers — `interpolate(t, [0, 1, 2], [0, 100, 0], {easing, extrapolateLeft/Right})`,
`spring(t, {stiffness, damping, mass, overshootClamping})` (closed form: the same curve at any fps), `measureSpring`,
`springToCss`, `stagger` — so a motion sketched in Remotion ports by copying its numbers.

## Why not Remotion itself

Remotion renders React compositions to video, frame by frame; this player already does exactly that for its own
lessons (a deterministic virtual clock in Playwright + FFmpeg, A/V sync ≤ 50 ms, the same code the learner plays).
Rendering through Remotion would mean a second renderer for the same lesson, a lesson that is no longer interactive
in the video build (drag / tap games, choices, autoplay cursor), its own bundler next to Vite — and Remotion's licence
asks for a paid company licence above three people. So the kit takes Remotion's vocabulary (interpolate, spring,
Sequence-like timing, TransitionSeries' presentations: fade, wipe, slide, clock-wipe → iris) and runs it in the player.

## Lints (`content_validator`, warnings unless marked)

- `[Unknown Direction]`, `[Unknown Shot]`, `[Unknown Transition]` (errors): a name the player does not know.
- `[Jump Cut]`: two explicit still shots of one subject, sizes ×< 1.25 apart.
- `[Shot Hold]`: a new explicit shot on a line under 0.9 s.
- `[Camera Speed]`: a push_in / pull_out under 1 s (use zoom_in / zoom_out for a snap).
- `[Shot And Camera]`: a line with both `shot` and `camera` (the shot wins).
- `[180 Rule]`: at one place, a speaker changes side of the frame between two scenes (the viewer reads a turn-around).
- `[Establishing]`: with a direction, a new place opens on a close explicit shot.

## Checking it

1. `?direction=<preset>` in the player, then `node export_video.mjs --story <id> --direction <preset> --verify-frames 30`
   and look at the frames (a contact sheet: `ffmpeg -pattern_type glob -i '<out>.frames/*.png' -vf scale=480:-1,tile=5x6`).
2. Faces: eyes on the upper third, nobody's head cut by the frame top, the listener's face in a reaction shot.
3. Labels: tags and leader lines hide while the frame is cropped (AGENTS.md rule 4); the mini-game is always wide.
4. `cd web && npm test` (tests/direction.test.mjs), `cd mcp-server && uv run pytest tests/test_direction.py`.
