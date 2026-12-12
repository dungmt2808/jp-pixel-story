# The direction kit by tools — how to use it

`direction_list` (and the resource `jp://direction`) returns the presets (storybook, anime_comedy, documentary,
quiet_drama, music_video: each a camera grammar, an edit grammar, a motion tempo and an art prompt; `preset` gives one
in full with its visual direction — palette, light, texture, typography, character design, hierarchy — and motion
tokens), the shot sizes (ws fs ms mcu cu ecu two: when to use each), the camera moves (static push_in pull_out zoom_in
zoom_out pan shake handheld), the scene transitions (cut dissolve fade wipe iris slide pixelate) and the rules the
validator lints ([Jump Cut], [Shot Hold], [Camera Speed], [180 Rule], [Establishing]).

Use: `lesson_edit [{"op": "set_direction", "direction": "quiet_drama"}]` — every line then gets a shot (establish a
new place wide, shot / reverse shot on the speakers, a push-in on a feeling, a snap zoom on a shock, a pull-out to
close) and every scene change a transition (same place: cut, new place: dissolve, time passing: fade). Override one
line: `{"op": "set_shot", "line": "l04", "shot": "cu push_in"}`; one scene:
`{"op": "set_transition", "scene": "night", "transition": "fade"}`. Try presets side by side
(`cd exporter && node export_video.mjs --story <id> --direction <preset> --verify-frames 30`) and look at the frames
before choosing (AGENTS.md rule 16).

The method in full (the skill's references/direction.md) follows.
