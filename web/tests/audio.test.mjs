/**
 * The sounds the app plays live and the WAVs the MP4 exporter mixes are the same sounds:
 *  - every shared effect (`SFX_NAMES`) and every stage sound (`UI_SOUNDS`: click, scan, transition, fanfare, chime)
 *    has its WAV in public/audio/sfx/, and that WAV is what the synth renders now (`npm run render:audio` after a change);
 *  - the cinema stage plays its own sounds through `playStageSound`, which logs an `sfx` event — a sound played
 *    straight from `retroAudio` is heard in the browser and missing from the MP4.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadThemes, renderSfx, renderUiSound, SAMPLE_RATE, sfxNames } from "../scripts/audio_synth.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const sfxDir = path.join(webRoot, "public", "audio", "sfx");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

/** 16-bit mono PCM samples of a WAV written by encodeWav */
function readWav(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString("ascii", 0, 4), "RIFF", `${file} is a WAV`);
  assert.equal(b.readUInt32LE(24), SAMPLE_RATE, `${path.basename(file)} at ${SAMPLE_RATE} Hz`);
  const n = b.readUInt32LE(40) / 2;
  return Int16Array.from({ length: n }, (_, i) => b.readInt16LE(44 + i * 2));
}

function sameSound(file, rendered) {
  const name = path.basename(file);
  assert.ok(fs.existsSync(file), `${name} is missing: cd web && npm run render:audio`);
  const pcm = readWav(file);
  assert.equal(pcm.length, rendered.length, `${name}: ${pcm.length} samples on disk, ${rendered.length} rendered — run npm run render:audio`);
  let worst = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, rendered[i])) * 32767);
    worst = Math.max(worst, Math.abs(v - pcm[i]));
  }
  assert.ok(worst <= 2, `${name} differs from the synth by ${worst} LSB — run npm run render:audio`);
}

const T = await loadThemes();

await test("every shared effect's WAV is the synth's render", () => {
  assert.deepEqual([...T.SFX_NAMES].sort(), sfxNames().sort());
  for (const name of sfxNames()) sameSound(path.join(sfxDir, `${name}.wav`), renderSfx(name));
});

await test("every stage sound has its WAV at uiSoundUrl, rendered from UI_SOUNDS", async () => {
  assert.deepEqual(T.UI_SOUND_NAMES, ["click", "scan", "transition", "fanfare", "chime"]);
  for (const name of T.UI_SOUND_NAMES) {
    const url = T.uiSoundUrl(name);
    assert.equal(url, `/audio/sfx/ui_${name}.wav`);
    sameSound(path.join(webRoot, "public", url), await renderUiSound(name));
  }
  // a stage sound never takes a shared effect's name (sfxUrl would answer for it)
  for (const name of T.UI_SOUND_NAMES) assert.equal(T.sfxUrl(`ui_${name}`), null);
});

await test("a stage sound is short and starts at once (it marks the moment it was logged)", async () => {
  for (const name of T.UI_SOUND_NAMES) {
    const tones = T.UI_SOUNDS[name];
    assert.equal(Math.min(...tones.map((t) => t.at)), 0, `${name} starts at 0`);
    const s = await renderUiSound(name);
    assert.ok(s.length / SAMPLE_RATE < 0.8, `${name}: ${(s.length / SAMPLE_RATE).toFixed(2)} s`);
    const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > 0.05 && peak < 1, `${name} peak ${peak.toFixed(2)}`);
  }
});

await test("the cinema stage plays its own sounds through playStageSound (logged for the MP4)", () => {
  const files = [
    "src/components/cinema/useInteractionController.ts",
    "src/components/cinema/useScenePlayback.ts",
    "src/engine/useStageRuntime.ts",
  ];
  const unlogged = /retroAudio\.(playClick|playBeepScan|playFanfare|playTransition|playKotoChime|playUi)\(/;
  for (const f of files) {
    const src = fs.readFileSync(path.join(webRoot, f), "utf8");
    const hit = src.split("\n").findIndex((l) => unlogged.test(l));
    assert.equal(hit, -1, `${f}:${hit + 1} plays a stage sound the MP4 never hears: use playStageSound`);
    assert.match(src, /playStageSound\("/, `${f} plays its sounds through playStageSound`);
  }
  const helper = fs.readFileSync(path.join(webRoot, "src/audio/stageSound.ts"), "utf8");
  assert.match(helper, /logStoryEvent\(\{ type: "sfx", audioUrl: uiSoundUrl\(name\)/);
});

console.log(`\naudio: ${passed} tests passed`);
