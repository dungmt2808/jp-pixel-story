/**
 * The render image (Dockerfile) stays in step with what it renders: the Chromium of the exporter's own Playwright,
 * a base image pinned by digest, ffmpeg at a fixed version from a dated snapshot, and a font file (sha256-checked)
 * for every family and weight the app asks Google Fonts for (web/index.html).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "../..");
const read = (rel) => fs.readFileSync(path.join(REPO, rel), "utf8");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const dockerfile = read("Dockerfile");
const argOf = (name) => dockerfile.match(new RegExp(`^ARG ${name}=(\\S+)$`, "m"))?.[1];

test("the image's Playwright is the exporter's, pinned by digest", () => {
  const base = argOf("BASE");
  assert.ok(base, "ARG BASE=…");
  const m = base.match(/^mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-noble@sha256:[0-9a-f]{64}$/);
  assert.ok(m, `BASE pinned by tag and digest: ${base}`);
  const want = JSON.parse(read("exporter/package.json")).dependencies.playwright;
  assert.equal(m[1], want, "the Dockerfile's Playwright image = exporter/package.json's playwright (same Chromium)");
  assert.match(dockerfile, /^FROM \$\{BASE\}$/m);
});

test("ffmpeg at a fixed version from a dated Ubuntu snapshot", () => {
  assert.match(argOf("UBUNTU_SNAPSHOT") ?? "", /^\d{8}T\d{6}Z$/);
  assert.match(argOf("FFMPEG_VERSION") ?? "", /^\d+:[\w.~+-]+$/);
  assert.match(dockerfile, /snapshot\.ubuntu\.com\/ubuntu\/\$\{UBUNTU_SNAPSHOT\}/);
  assert.match(dockerfile, /"ffmpeg=\$\{FFMPEG_VERSION\}"/);
});

test("a checked font file for every family and weight web/index.html asks Google Fonts for", () => {
  const html = read("web/index.html");
  const href = html.match(/href="(https:\/\/fonts\.googleapis\.com\/css2\?[^"]+)"/)?.[1];
  assert.ok(href, "the Google Fonts stylesheet in index.html");
  const asked = [];
  for (const fam of new URL(href.replace(/&amp;/g, "&")).searchParams.getAll("family")) {
    const [name, axes] = fam.split(":");
    const weights = axes?.startsWith("wght@") ? axes.slice(5).split(";") : ["400"];
    for (const w of weights) asked.push(`${name.replace(/[+ ]/g, "")}-${w}.ttf`);
  }
  const lines = read("docker/fonts.txt").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  const files = new Map();
  for (const l of lines) {
    const [sum, url, file, extra] = l.trim().split(/\s+/);
    assert.match(sum, /^[0-9a-f]{64}$/, l);
    assert.match(url, /^https:\/\/fonts\.gstatic\.com\/s\/[a-z0-9]+\/v\d+\/[\w-]+\.ttf$/, l);
    assert.equal(extra, undefined, l);
    assert.ok(!files.has(file), `twice: ${file}`);
    files.set(file, url);
  }
  const missing = asked.filter((f) => !files.has(f));
  assert.deepEqual(missing, [], "web/index.html asks for fonts the image does not install (docker/fonts.txt)");
  assert.ok(asked.length >= 18, `${asked.length} font files`);
});

test("the image renders with its own fonts and app, and the build context keeps what the app needs", () => {
  assert.match(dockerfile, /JP_LOCAL_FONTS=1/);
  assert.match(dockerfile, /JP_EXPORT_PREBUILT=1/);
  assert.match(dockerfile, /^ENTRYPOINT \["node", "export_video\.mjs"\]$/m);
  const ignored = read(".dockerignore").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  for (const need of ["web", "web/public", "web/src", "labs", "labs/mascot-motion", "exporter", "exporter/lib", "docker"]) {
    assert.ok(!ignored.includes(need), `.dockerignore leaves out ${need}`);
  }
});

test("any user can run it: what a run writes is writable (docker run --user)", () => {
  // vite preview bundles its config into web/node_modules/.vite-temp; --check writes its report to exporter/out
  const m = dockerfile.match(/^RUN mkdir -p (.+) && chmod 1777 (.+)$/m);
  assert.ok(m, "RUN mkdir -p … && chmod 1777 …");
  for (const dir of ["web/node_modules/.vite-temp", "exporter/out"]) {
    assert.ok(m[1].split(/\s+/).includes(dir) && m[2].split(/\s+/).includes(dir), `${dir} writable by any user`);
  }
  assert.ok(dockerfile.indexOf(m[0]) > dockerfile.indexOf("npm run build"), "after the build (which writes as root)");
  assert.match(dockerfile, /npm_config_cache=\/tmp\/\.npm/);
});

console.log(`\nALL ${passed} RENDER IMAGE TESTS PASSED!`);
