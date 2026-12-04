/**
 * Unit tests of the exporter's lesson-package reader (lib/lessonPackage.mjs: the checks the app makes before it opens
 * a package) and of what `--package` adds to the mux (the credits as MP4 metadata).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { extractPackage, readPackage, sha256 } from "../lib/lessonPackage.mjs";
import { buildMuxArgs, metadataArgs, parseArgs } from "../lib/timeline.mjs";

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

/** a zip as Python's zipfile writes it: [name, bytes, deflate?] */
function makeZip(entries) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, data, deflate] of entries) {
    const nm = Buffer.from(name), body = deflate ? zlib.deflateRawSync(data) : Buffer.from(data);
    const lh = Buffer.alloc(30), ch = Buffer.alloc(46);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nm, body);
    central.push(ch, nm);
    off += 30 + nm.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jp-pkg-test-"));
const clip = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(800, 7)]);
const story = { id: "goi", scenes: [{ id: "a", lines: [{ id: "l01", jaRuby: "あ", audioUrl: "/stories/goi/audio/l01.mp3" }] }] };
function write(name, { storyObj = story, tamper = false, extra = null } = {}) {
  const files = { "stories/goi/story.json": Buffer.from(JSON.stringify(storyObj)), "stories/goi/audio/l01.mp3": clip, "CREDITS.md": Buffer.from("# c\n") };
  const manifest = { format: "jp-pixel-lesson", version: 1, id: "goi", story: "stories/goi/story.json", credits: [{ group: "voice", credit: "VOICEVOX:青山龍星" }],
    files: Object.keys(files).sort().map((p) => ({ path: p, bytes: files[p].length, sha256: sha256(files[p]) })) };
  if (tamper) files["stories/goi/audio/l01.mp3"] = Buffer.concat([clip.subarray(0, -1), Buffer.from([0])]);
  const entries = [["manifest.json", Buffer.from(JSON.stringify(manifest)), true], ...Object.entries(files).map(([p, d]) => [p, d, p.endsWith(".json")])];
  if (extra) entries.push(extra);
  const f = path.join(tmp, name);
  fs.writeFileSync(f, makeZip(entries));
  return f;
}

try {
  test("readPackage: a package opens; its files extract at their site paths (the audio mix reads them)", () => {
    const pkg = readPackage(write("goi.lesson.zip"));
    assert.equal(pkg.manifest.id, "goi");
    assert.equal(pkg.name, "goi.lesson.zip");
    assert.equal(pkg.files.size, 3);
    const dir = extractPackage(pkg, fs.mkdtempSync(path.join(tmp, "x-")));
    assert.deepEqual(fs.readFileSync(path.join(dir, "stories/goi/audio/l01.mp3")), clip);
  });
  test("readPackage: a changed byte, an unlisted file, a story naming a missing clip, another id are refused", () => {
    assert.throws(() => readPackage(write("t.zip", { tamper: true })), /sha256/);
    assert.throws(() => readPackage(write("e.zip", { extra: ["stories/goi/x.mp3", Buffer.from("x"), false] })), /not in the manifest/);
    const missing = { ...story, scenes: [{ id: "a", lines: [{ id: "l01", jaRuby: "あ", audioUrl: "/stories/goi/audio/nope.mp3" }] }] };
    assert.throws(() => readPackage(write("m.zip", { storyObj: missing })), /nope\.mp3/);
    assert.throws(() => readPackage(write("i.zip", { storyObj: { ...story, id: "khac" } })), /manifest\.id/);
    fs.writeFileSync(path.join(tmp, "cut.zip"), fs.readFileSync(write("c.zip")).subarray(0, 100));
    assert.throws(() => readPackage(path.join(tmp, "cut.zip")));
  });
  test("parseArgs --package; the credits become MP4 metadata", () => {
    const a = parseArgs(["node", "x", "--package", "p.zip"]);
    assert.equal(a.package, "p.zip");
    assert.equal(a.storyGiven, false);
    assert.equal(parseArgs(["node", "x", "--story", "s"]).storyGiven, true);
    assert.deepEqual(metadataArgs({ title: "お月見", artist: "VOICEVOX:ずんだもん", comment: "a\nb", copyright: "" }), [
      "-metadata", "title=お月見", "-metadata", "artist=VOICEVOX:ずんだもん", "-metadata", "comment=a b",
    ]);
    const args = buildMuxArgs("v.mp4", [{ file: "a.mp3", offsetMs: 0 }], "o.mp4", [], { metadata: { artist: "VOICEVOX:青山龍星" } });
    assert.deepEqual(args.slice(-3), ["-metadata", "artist=VOICEVOX:青山龍星", "o.mp4"]);
  });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nALL ${passed} PACKAGE TESTS PASSED`);
