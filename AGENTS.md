# jp-pixel-story — Agent Guidelines (v2.0)

This repository is an interactive **2D Pixel Art Japanese Learning Platform & Full JLPT Exam Studio** powered by:
- **Local VOICEVOX + Mini-PixelLab + JLPT QA MCP Server** (`mcp-server/server.py`, 38 tools)
- **React + Vite + HTML5 Canvas Web App** (`web/`, shared stage engine in `web/src/engine/` — `useStageRuntime`, pixel-perfect scaling, `SpriteAnimator`, `RigAnimator`; data-driven `CinemaStage` for all new stories; `JlptChoukaiView`, `JlptDokkaiView`, `JlptGengoView` + `DictationView` + global `ふりがな` & `🇻🇳 Dịch` toggles)
- **Deterministic Playwright (virtual clock) + FFmpeg MP4 Exporter & stage E2E check** (`exporter/`)
- **Automated CI QA Gate** (`.github/workflows/deploy-pages.yml`)

## Key Commands
- Run backend unit tests & validate ALL lessons in `stories/index.json`:
  `cd mcp-server && PYTHONPATH=. uv run pytest -v`
- Run frontend unit tests (`ruby.ts`, `dictation.ts`, stage engine):
  `cd web && npm test`
- Run exporter unit tests / play every animated story end-to-end / A/V sync test / real mouse input (slide, turn, pump):
  `cd exporter && npm test && npm run check:all -- --url <preview url> && npm run test:e2e -- --url <preview url> && npm run test:input -- --url <preview url> && npm run test:studio`
- Run interactive web app locally:
  `cd web && npm run dev`
- Type-check & build production bundle:
  `cd web && npm run build`
- Media size budget of the built site + tracked files (CI fails over `media-budget.json` failMB; `--since origin/main` lists what a branch adds):
  `python3 mcp-server/media_budget.py --site web/dist --repo`

## Workflow Skill & Schema References
Always follow the `jp-pixel-story` skill (`.agents/plugins/jp-pixel-studio/skills/jp-pixel-story/SKILL.md`, mirrored to `.claude/skills/jp-pixel-story/`) whenever creating new stories, JLPT exam packs, pixel assets, or VOICEVOX audio.

## Visual QA & Story-Authoring Guardrails (Lessons Learned — Do Not Regress)
Always verify these checks on every new story, sprite sheet, and background before shipping:
1. **Lock eyes on talk frames (`frame_regions` in `art.json`):** For 4-frame bust sheets (`0=neutral`, `1=open mouth`, `2=blink`, `3=small mouth`), always set `frame_regions` so talk frames `1` and `3` ONLY overwrite the mouth box (`eye_diff == 0`) and blink frame `2` ONLY overwrites the eye box. Never allow pupils or eyebrows to jitter/dart while a character speaks.
2. **Despill chroma-green halos & clean skin speckles before quantization:** Run VFX green-screen despill (`G <= max(R, B)` on non-background pixels) on characters without green clothing so zero green pixels remain near hair/collars, and verify zoomed 3× processed sheets visually.
3. **No Bayer checkerboard dots for light or corners:** Keep `look.vignette` off unless explicitly requested (avoids chunky black corner dots on bright scenes), and keep `drawGlow` (`web/src/engine/sceneMotion.ts`) as a soft warm radial gradient rather than a Bayer dot grid.
4. **Never leave floating labels or mini-game UI out of phase:**
   - Hide HTML `cine-tag` labels AND canvas `drawLeaderLine` whenever `cameraRef.current.zoom > 1.01` so tags never detach from zoomed canvas lines or collide with emotes.
   - Draw `hold` interaction items, target rings, and progress meters **only while `phase === "interact"`** (never before lines finish, and never lingering after completion during `doneLine`/`ready`).
5. **Match interactive targets to the exact spoken landmark & clear character faces:** Plot a 320×200 coordinate grid on every new background before placing `people`, `labels`, `hold`, or `drag` targets. Ensure the action hits the exact object mentioned in dialogue (e.g., watering directly into the glass seedling cover `ガラスの屋根`, not an unrelated bed) and never overlaps any character's face (`cd web && npm test` fails when a `hold` / `drag` / `tap` box meets an on-stage bust's expression region).
6. **Authentic Japanese architecture scale:** When depicting traditional Japanese inns (`旅館ことば屋`) in exterior shots, draw a larger, unmistakably traditional Japanese ryokan (curved *kawara* tile roof, *noren* curtain, glowing *shoji* lattice windows, *engawa* veranda, stone lantern) rather than a small Western-style cabin/shed.
7. **Run Stage E2E A/V sync before pushing new stories:** Always verify `autoplay=true&record=1` plays to `__JP_STORY_DONE__` with zero `findOverlaps` voice collisions (in particular, final `tap` spots with a `line` must finish speaking before `completeInteraction` plays `doneLine` or advances, and single-pick checklists use `"mode": "one"`).
8. **Never lose facial features in processing:** after any change to sprite downsampling, palettes or colour budgets, compare zoomed faces (3×+) of every rebuilt sheet against the raw: eyes, mouth and rosy cheeks must survive. Colour budgets merge by perceptual cost (`limit_colors`: count × OKLab distance², never "rarest first", which erased mouths and blush), and key-pose sheets downsample with `keep_lines` (default 0.3) because an ~11× reduction averages a mouth away.
9. **Start from the latest `main` and keep poses one size:** `git fetch` before starting or continuing a story (two sessions once built the same story in parallel from different checkouts). Measure key-pose raws with `cd mcp-server && uv run python pixel_video_poses.py prescale --ref <ref> --head <#skin> <raws>` and set art.json `prescale` — image models draw kneeling / crouching figures 1.2-1.4x too big even when told not to.
10. **Conversations are dialogue shots, not walkers talking:** when characters start a real exchange (two or more lines between them), cut to a scene with their busts (`actors`) — never leave the talk as the `doneLine` of a scene whose people are still walking (ごんぎつね: 兵十's "このごろ、ふしぎなことが…" played over the moonlit walk; it now opens the bust scene `god_talk`). One short reaction in the shot is fine, with `emoteWho` + `camera` on the speaker.
11. **Drag items stay > 18 px apart:** a press grabs the LAST unplaced item within 18 px (`pickDragItem`), so stacked items pick up the wrong one and autoplay / CI never finishes the scene (the validator's `[Drag Clash]`). Plain-text fields (scene `stamp`, `titleCard.subtitle` / `credit`) have no ruby renderer: write `新美南吉`, never `{新美南吉|にいみなんきち}` (`[Raw Ruby]`).
12. **Clip poses keep their faces, and every scene moves:** after taking poses from a Veo clip, zoom the faces (eyes, mouth, blush — `colour_lock` once merged the cheeks into the skin) and use the clip's first frame (t=0) for a standing pose (Veo blinks at 0.5 s). Every scene gets an atmosphere (`overlays`) and a living layer; a night on a painted day background is `light: "moonlit"` with `lit` glows (`night` is too light for a blue sky), and no light effect is drawn with Bayer dots (`light_rays` is a soft gradient now). `web` preview serves `web/dist`: `npm run build` before any E2E or screenshot after a story change.
13. **Mascot videos match the reference renders:** before making or porting a mascot episode (`labs/mascot-motion/`, `web/src/engine/mascot/`), read `labs/mascot-motion/VIDEOS.md` and look at the reference videos in `labs/mascot-motion/videos/` (each has a 12-frame `*_sheet.jpg` for agents that cannot play MP4). Keep what the owner approved there: a fixed procedural cast that never stops moving, living parallax backgrounds, many interactions, one shoulder skeleton with the main arm in front and the support arm behind (`"main"` in `motions.json`), hard actions as keyframes + props + prop state + small physics, VOICEVOX with mora lip sync. Review frames with `record.cjs --sample` against the sheets before recording. The lessons draw with the SAME lab code (`labs/mascot-motion/world*.js` via `web/src/engine/proc/labsWorlds.ts`, the cast pixel-identical to `mascots.js`: `web/tests/mascot_parity.test.mjs`): keep the worlds pure functions of (time, state), and after editing a lab file run `cd web && npm test` and `exporter` `check:all`. A lesson port of an episode is `art-src/tsukimi/build_story.py` (お月見).
