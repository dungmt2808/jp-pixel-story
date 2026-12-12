/**
 * A local web server for the exporter (`vite preview` of web/dist) that starts with the reason it could not, and
 * stops with everything it started.
 *
 * `npx vite preview` is a wrapper: killing it leaves the real vite running, holding the port and the stderr pipe,
 * and that open pipe kept `export_video.mjs` from ever exiting (the render image's `docker run` never returned).
 * So vite runs straight from web/node_modules when it is there, in a process group of its own, and stopping it
 * ends the group and lets go of the pipe.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const GROUPS = process.platform !== "win32";

/** `died()`: why the server will never answer (it exited, with what it printed), or null while it may still start */
export async function waitForHttp(url, maxMs = 20000, died = () => null) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const why = died();
    if (why) throw new Error(why);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await realSleep(250);
  }
  throw new Error(`Timed out waiting for web server at ${url}`);
}

/** start `command args` (its own process group) and wait until `url` answers; {proc, url} for stopServer */
export async function startServer({ command, args = [], cwd, url, maxMs = 20000, env, name = "server" }) {
  const proc = spawn(command, args, { cwd, env, stdio: ["ignore", "ignore", "pipe"], detached: GROUPS });
  // a server that cannot start (a folder it may not write, e.g. the render image run as another user) says why
  let stderr = "";
  let exit = null;
  proc.stderr.on("data", (d) => (stderr = (stderr + d).slice(-4000)));
  proc.on("exit", (code, signal) => (exit = code ?? signal));
  const server = { proc, url };
  try {
    await waitForHttp(url, maxMs, () => (exit === null ? null : `${name} exited (${exit}): ${stderr.trim() || "no output"}`));
  } catch (e) {
    stopServer(server);
    throw e;
  }
  return server;
}

/** end the server and every process it started; nothing of it keeps this process alive */
export function stopServer(server) {
  if (!server || !server.proc) return;
  const { proc } = server;
  proc.stderr?.destroy();
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  try {
    if (GROUPS) process.kill(-proc.pid, "SIGTERM");
    else proc.kill();
  } catch {
    proc.kill();
  }
}

/** `vite preview` of web/dist on 127.0.0.1:`port` */
export function startVitePreview(webDir, port, maxMs = 20000) {
  const bin = path.join(webDir, "node_modules", "vite", "bin", "vite.js");
  const viteArgs = ["preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"];
  const [command, args] = fs.existsSync(bin) ? [process.execPath, [bin, ...viteArgs]] : ["npx", ["vite", ...viteArgs]];
  return startServer({ command, args, cwd: webDir, url: `http://127.0.0.1:${port}`, maxMs, name: "vite preview" });
}
