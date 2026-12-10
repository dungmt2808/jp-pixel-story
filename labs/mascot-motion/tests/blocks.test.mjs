/**
 * The ready-made scenes (blocks.json): each one goes into a lesson through insert_block with the lesson ops, with
 * any cast, any number of times, and comes out clean (lesson.js quickCheck); a mistake in one says which op. Every
 * block has its picture (gen_blocks.mjs). The content_validator side: mcp-server/tests/test_lesson_tools.py.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadStudio, run } from "../lesson_cli.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LABS = path.resolve(HERE, "..");
const studio = loadStudio();
const blocks = studio.blocks;
const MASCOTS = ["tanu", "piyo", "daifuku", "neko", "tsuru"];

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
// what the Studio's code (a vm sandbox) makes is of another realm: plain JSON to compare
const plain = (v) => JSON.parse(JSON.stringify(v));
const fresh = () => plain(run({ cmd: "new", id: "blk-test", titleJa: "テスト", titleVi: "Thử" }, studio).story);
const edit = (story, ops) => plain(run({ cmd: "edit", story, ops }, studio));

test("every block goes in clean, after the scene asked, with its set, people, lines and game", () => {
  assert.ok(Object.keys(blocks).length >= 6, "the library has its blocks");
  for (const [name, b] of Object.entries(blocks)) {
    const story = fresh();
    const res = edit(story, [{ op: "insert_block", block: name, after: 0 }]);
    assert.deepEqual(res.quick.issues, [], `${name}: ${res.quick.issues}`);
    const made = res.results[0].scenes;
    assert.equal(made.length, 1, `${name}: one scene`);
    const at = res.story.scenes.findIndex((sc) => sc.id === made[0]);
    assert.equal(at, 1, `${name}: right after scene 0`);
    const sc = res.story.scenes[at];
    assert.ok(sc.lines.length >= 2 && Object.keys(sc.people).length === Object.keys(b.roles).length, `${name}: lines and its cast on stage`);
    assert.equal(Boolean(sc.interaction), Boolean(b.game), `${name}: game ${b.game || "none"}`);
    assert.ok(!/\{\{|"@[a-z]|"\$[a-z]/.test(JSON.stringify(sc)), `${name}: every role and reference filled in`);
    assert.ok(res.needsVoice.length >= sc.lines.length, `${name}: its lines wait for 🔊`);
  }
});

test("the same block twice: a free scene id and new line ids each time", () => {
  const once = edit(fresh(), [{ op: "insert_block", block: "aisatsu_asa" }]).story;
  const twice = edit(once, [{ op: "insert_block", block: "aisatsu_asa" }]);
  const ids = twice.story.scenes.map((sc) => sc.id);
  assert.deepEqual(ids.slice(-2), ["ohayou", "ohayou_2"]);
  const lines = twice.story.scenes.flatMap((sc) => sc.lines.map((l) => l.id));
  assert.equal(new Set(lines).size, lines.length, "no line id twice");
  assert.deepEqual(twice.quick.issues, []);
});

test("any cast: every pair of characters plays every block, their names in the words (ja and vi)", () => {
  for (const [name, b] of Object.entries(blocks)) {
    const roles = Object.keys(b.roles);
    for (const a of MASCOTS) for (const c of MASCOTS) {
      if (a === c) continue;
      const cast = roles.length === 2 ? { [roles[0]]: a, [roles[1]]: c } : { [roles[0]]: a };
      const res = edit(fresh(), [{ op: "insert_block", block: name, cast }]);
      assert.deepEqual(res.quick.issues, [], `${name} ${JSON.stringify(cast)}: ${res.quick.issues}`);
      const sc = res.story.scenes.at(-1);
      assert.deepEqual(Object.values(sc.people).map((p) => p.kind).sort(), Object.values(cast).map((w) => `mascot:${w}`).sort());
      for (const ln of sc.lines) assert.ok(Object.values(cast).includes(ln.voice), `${name}: ${ln.id} spoken by the cast`);
    }
  }
  const sc = edit(fresh(), [{ op: "insert_block", block: "aisatsu_asa", cast: { a: "neko", b: "tsuru" } }]).story.scenes.at(-1);
  assert.equal(sc.lines[0].jaPlain, "おはよう、つる！");
  assert.equal(sc.lines[0].vi, "Chào buổi sáng, Tsuru!");
});

test("a wrong cast or block is refused, naming what is allowed", () => {
  assert.throws(() => edit(fresh(), [{ op: "insert_block", block: "nope" }]), /block 'nope': aisatsu_asa, /);
  assert.throws(() => edit(fresh(), [{ op: "insert_block", block: "aisatsu_asa", cast: { a: "tanu", b: "tanu" } }]), /one character per role/);
  assert.throws(() => edit(fresh(), [{ op: "insert_block", block: "aisatsu_asa", cast: { c: "neko" } }]), /cast\.c: the block's roles are a, b/);
  assert.throws(() => edit(fresh(), [{ op: "insert_block", block: "aisatsu_asa", cast: { a: "gorilla" } }]), /cast\.a 'gorilla'/);
});

test("a block's own mistake says which op of which block", () => {
  const broken = { ...studio, blocks: { bad: { roles: { a: "tanu" }, ops: [{ op: "add_line", scene: "$s", ja: "あ" }] } } };
  assert.throws(() => run({ cmd: "edit", story: fresh(), ops: [{ op: "insert_block", block: "bad" }] }, broken), /block bad: \$s before the op that makes it/);
});

test("every block has its picture, and the library lists it (lesson_list's info.blocks)", () => {
  const info = plain(run({ cmd: "info" }, studio));
  for (const [name, b] of Object.entries(blocks)) {
    assert.equal(b.thumb, `blocks/${name}.png`, name);
    const png = fs.readFileSync(path.join(LABS, b.thumb));
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(png.readUInt32BE(16), 480, `${name}: 480 px wide (gen_blocks.mjs)`);
    assert.deepEqual(info.blocks[name].roles, b.roles);
    assert.ok(info.blocks[name].about && info.blocks[name].title);
  }
  assert.ok(info.ops.insert_block, "insert_block is in the ops list");
});

console.log(`\nALL ${passed} BLOCK TESTS PASSED!`);
