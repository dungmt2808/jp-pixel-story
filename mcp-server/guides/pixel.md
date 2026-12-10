# Pixel art, poses and lip sync tools — the details

The method (styles, palettes, routes A/B/C, the art bible) is in `jp://guide/art-style` and the skill; this page is
what each tool does with its parameters.

## pixellab_clean_sprite
Convert an AI-generated character or prop image into a crisp, transparent, palette-locked pixel-art sprite PNG.
Proportions are always preserved. `fit_mode='bbox'` fits the visible subject into the cell; `fit_mode='frame'` keeps
the source framing. `grid='auto'` rebuilds the true pixels of AI pixel-art inputs first (skipped automatically for
non-pixel-art images). `cleanup=True` despeckles, enforces the Art Bible outline colour and removes double outline
corners. `source` (prompt / model / seed) is stored in provenance.json next to the output. For several
expressions / poses of ONE character use `pixellab_slice_spritesheet` instead.

## pixellab_slice_spritesheet
Slice a raw AI spritesheet grid into registered, palette-locked animation frames + spritesheet.png + meta.json.
All frames share one scale and one anchor (no stretching or jitter). `registration='centroid'` corrects AI sheets
whose character drifts between cells (full body); `registration='bust'` does the same for portrait / expression sheets
cut off at the cell edge (anchors on the head). `clips` maps a name to frame indices, e.g.
`{"idle": [0, 2], "talk": {"frames": [0, 1], "fps": 10}}`. `lock_expressions=True` (expression sheets) copies the
base frame everywhere except the face region, so clothes / hair never flicker when frames swap. `grid` / `cleanup` as
in `pixellab_clean_sprite`. Full-body walkers (route B `sprite:<key>` people): `registration='centroid'`,
`facing='right'` (the way the sheet looks) and a walk clip with `stridePx`, e.g.
`{"walk": {"frames": [0,1,2,3,4,5,6,7], "fps": 10, "stridePx": 24}}`: the player then picks walk frames by distance
travelled, so feet never slide. `split='gaps'` finds unevenly spaced figures in one row by the empty columns between
them (`cols` = how many); `pixel_pitch` (source px per drawn pixel) fixes the scale so all sheets of a story match.

## pixellab_extract_object
Cut an object out of a background so it can move (route C). `part="sprite"` writes the object on transparency (thin
occluders like window mullions healed); `part="clean"` writes the background with the hole filled. Without `polygon`
a magic wand from the rect border is used (flat pixel art); with `polygon` (lasso) + `exclude` rects it works on
full-resolution AI source art. Usually driven by the `objects` section of art.json (`pixellab_apply_art_manifest`).

## pixellab_apply_art_manifest
Process every raw image listed in `art-src/<story>/art.json` that exists (grid detection, 320x200, palette lock,
provenance) and point the listed scenes / choices at the new `bg:<key>` backgrounds in story.json. `objects` are cut
out of a background as mover sprites. `characters`: `bust` expression sheets (key = a portrait key: sliced at the
portrait's size, expressions locked, rig built, registered under the same key so the portrait talks and blinks),
`walk` cycles (route B people sprites), `poses` (key poses + state edits of one character in one sheet, for acting
and `interaction.drive`) and `frames` (N equal frames already pixel art at their size, e.g. a PixelLab animation: one
pixel stays one pixel, `assets.sprites[key]` with clips `<clip>` + `idle`). `items`: hand-made pixel props. `palette_build` + a new `palette` name: the story's own
palette is built from its art first (once; `rebuild_palette=True` after new art). Missing raw files are listed under
`waiting_for_art`. `only` (e.g. `["characters"]`) runs just those sections, `keys` just those entries. A raw with a
`<raw>.source.json` beside it (what made it: generator, prompt, seed) has that record in the provenance of every
asset made from it (`raw_source`).

## pixellab_api_generate / pixellab_api_animate (optional, paid)
These two call PixelLab's own API (pixellab.ai); every other `pixellab_*` tool is the local Mini-PixelLab and costs
nothing. They are the toolset `paid`, listed only when the server has `PIXELLAB_SECRET` (the key from pixellab.ai, in
`.mcp.json`'s `env`; `PIXELLAB_BASE_URL` for another endpoint) or `JP_STUDIO_TOOLSETS` names `paid`; called without a
key they answer an error. The free route stays the default: make the image anywhere, put it in `art-src/<story>/`,
`pixellab_apply_art_manifest`.
- `pixellab_api_generate(description, story, key, width, height)`: an image from an English prompt (pixflux; with
  `style_image` = an existing sprite of the story, bitforge, which copies its style). `no_background` (default on),
  `view` (side / low top-down / high top-down), `direction` (south, east, …), `outline`, `shading`, `detail`,
  `negative`, `seed` (0: one is picked and written down). width × height = its size on the 320×200 stage.
- `pixellab_api_animate(reference_image, action, story, key, n_frames)`: frames of an action ("walk", "wave", "sway
  in the wind") for a reference character, as a strip.
- With `story` + `key`: the image is saved as it came in `art-src/<story>/pixellab/<key>.png` with
  `<key>.source.json` (endpoint, prompt, seed, cost in USD, the sha of every image sent — never the image itself),
  added to `art-src/<story>/art.json` (an `items` entry, or a `characters` entry of kind `frames`), and processed
  like any raw: palette locked, `assets.items[key]` / `assets.sprites[key]` in story.json, provenance with the raw's
  sha and its source record — `pixellab_reprocess` rebuilds it byte for byte from the raw without a second paid
  call. Without a story: `out_path` (a .png) gets the raw + record, for the cleaning tools by hand.
- The story's palette goes along as PixelLab's `color_image` ("forced color palette"), so the image comes in the
  story's colours and the lock only snaps them exactly.
- An existing raw is never overwritten (it may be in git): another key, or `replace=True` — checked BEFORE the call,
  so a refused write costs nothing.
- `openWorldHint` and not idempotent: a client asks before each call; each call makes and bills a new image.
- Check the key: `cd mcp-server && uv run python pixellab_api.py balance`.
- The requests follow the official Python SDK `pixellab` 1.0.5 (API v1). They are tested against a stand-in server
  with that contract (`tests/test_pixellab_api.py`), not against the paid API: a field PixelLab renames later comes
  back as its HTTP 422 `detail`.
- Rights: what PixelLab's terms say about the images applies to these raws; name PixelLab as the source in
  `CREDITS.md` for a story that ships them.

## pixellab_repalette_story
Give an existing story (`web/public/stories/<id>`) or series pack (`web/public/shared/<id>`) its OWN palette: every
asset with a raw source is replayed from provenance.json with the same steps, only the palette changes (backgrounds
without dither, sheets with one colour budget); assets without a raw source (legacy masters) stay byte-identical and
their colours are kept in the palette. The palette is saved as `palette_name`, story.json / pack.json and the
provenance records are updated.

## pixellab_poses_from_clip
Picked frames of a locked-camera clip → raw key poses at the reference scale, for art.json `kind: "poses"` (or put
`{"clip": ..., "t": [...]}` straight into art.json). One character: `ref_height` (its standing height at the
reference scale) + `master` (colour lock), picks `{pose: [t_base, t_edit...]}`. Several (they must never touch): cast
left to right `[{"name", "ref_height", "master"?, "head"? "#rrggbb"}]`, picks `{"name:pose": [...]}`. With `head`,
the camera push-in a video model adds when a character kneels is measured and undone (`zoom` in the result). Use the
clip's first frame (t=0) for a standing pose (AGENTS.md rule 12) and measure raws with `pixellab_measure_prescale`.

## pixellab_stage_clip_input
A start frame for an image-to-video model: the cast cut from their reference paintings and stood on ONE ground line
on pure green. `cast: [{"image", "height" (standing px in this frame), "x" (feet centre), "crop"?, "flip"?,
"clear_white_below"?}]`; `props: [{"image", "height", "at": [x, y]}]` pasted into a hand (a video model cannot pick up
what is not there).

## audio_mouth_timeline
Lip sync for audio that is not from VOICEVOX (a recorded voice, another TTS): the mouth timeline ("0.00:n 0.12:a …",
the format of story lines' `mouth`) from Rhubarb Lip Sync when `$RHUBARB_BIN` points to it (phonetic recognizer,
`text` as the dialog hint), else from the loudness of the voice. With `story_dir` instead of `audio_path`: fills every
line of that story.json that has audio but no `mouth` (`overwrite=True` redoes all).

## mascot_export_motion / mascot_import_motion
Pack a motion of `labs/mascot-motion/motions.json` as a motion card for another AI (or a person) to edit:
`<name>.motion.json` (format tanu-motion/1: the motion, its keys in words, every field's range and meaning, the checks
it must pass), `<name>.frames.png` (the character drawn at the key times) and `<name>.prompt.md` (the card with
instructions; `request` = the change to ask for). Take the edited card back with `mascot_import_motion` (checked
before it is written; `write=False` only checks).
