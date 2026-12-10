/**
 * lib/preview.mjs: a server started for an export stops with everything it started, and nothing of it keeps the
 * exporter alive. `npx vite preview` is a wrapper whose child (vite) held the stderr pipe after the wrapper was
 * killed, and `export_video.mjs` never exited (the render image's `docker run` hung after writing the MP4).
 *
 * The stand-in server below is that shape: a wrapper that starts the real server as its child and passes it stderr.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.join(HERE, "..", "lib", "preview.mjs");
let passed = 0;
const ok = (name) => { passed++; console.log(`  ✓ ${name}`); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "preview-test-"));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// the real server: answers, writes its pid, says something on stderr
fs.writeFileSync(path.join(tmp, "server.cjs"), `
const http = require("node:http"), fs = require("node:fs");
fs.writeFileSync(process.argv[3], String(process.pid));
process.stderr.write("listening\\n");
http.createServer((q, r) => r.end("ok")).listen(Number(process.argv[2]), "127.0.0.1");
`);
// the wrapper (like npx): starts it as a child that shares its stderr, then waits for it
fs.writeFileSync(path.join(tmp, "wrapper.cjs"), `
const { spawn } = require("node:child_process");
spawn(process.execPath, [require("node:path").join(__dirname, "server.cjs"), ...process.argv.slice(2)], { stdio: ["ignore", "ignore", "inherit"] });
`);

try {
  // 1. started and stopped: the script ends by itself (no handle left), the real server is gone too
  const port = await freePort();
  const pidFile = path.join(tmp, "server.pid");
  const script = `
import { startServer, stopServer } from ${JSON.stringify(LIB)};
const s = await startServer({ command: process.execPath, args: [${JSON.stringify(path.join(tmp, "wrapper.cjs"))}, "${port}", ${JSON.stringify(pidFile)}], url: "http://127.0.0.1:${port}/" });
const body = await (await fetch(s.url)).text();
stopServer(s);
console.log("STOPPED " + body);
`;
  const t0 = Date.now();
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 15000 });
  const took = Date.now() - t0;
  assert.equal(run.error, undefined, `the script exits by itself (${run.error && run.error.code}: it hung for ${took} ms)`);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /STOPPED ok/);
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(!alive(pid), `the server the wrapper started (pid ${pid}) is stopped too`);
  ok(`a wrapped server: answered, stopped with its child, the exporter exits on its own (${took} ms)`);

  // 2. a server that dies says why, at once (not "timed out")
  const { startServer } = await import(LIB);
  const t1 = Date.now();
  await assert.rejects(
    startServer({ command: process.execPath, args: ["-e", "process.stderr.write('EACCES: web/node_modules/.vite-temp'); process.exit(3)"], url: `http://127.0.0.1:${await freePort()}/`, name: "vite preview" }),
    /vite preview exited \(3\): EACCES: web\/node_modules\/\.vite-temp/,
  );
  assert.ok(Date.now() - t1 < 5000, "without waiting for the timeout");
  ok("a server that cannot start: its exit code and what it printed");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\npreview: ${passed} checks passed`);
