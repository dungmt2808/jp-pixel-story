/**
 * Chromium for the exporter's scripts: Playwright's own browser, else (when it was never installed — a new machine,
 * or a Playwright of another version than the one whose browsers are there) a Chromium / Chrome already on this
 * machine. PW_EXECUTABLE=/path/to/chromium picks one outright.
 *
 * The MCP tools (lesson_preview, lesson_export_mp4) run these scripts from an MCP server whose environment is
 * whatever .mcp.json gives it: without this fallback their first call on a fresh machine failed with Playwright's
 * "Executable doesn't exist … npx playwright install".
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** browsers already on this machine, most Playwright-like first */
export function machineBrowsers(env = process.env) {
  const out = [];
  const roots = [env.PLAYWRIGHT_BROWSERS_PATH, path.join(os.homedir(), ".cache", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "ms-playwright")].filter(Boolean);
  for (const root of roots) {
    out.push(path.join(root, "chromium")); // a plain link some images keep to their Playwright's Chromium
    let dirs = [];
    try { dirs = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))); } catch { /* none */ }
    for (const d of dirs) {
      out.push(path.join(root, d, "chrome-linux64", "chrome"), path.join(root, d, "chrome-linux", "chrome"),
        path.join(root, d, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
        path.join(root, d, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        path.join(root, d, "chrome-win", "chrome.exe"), path.join(root, d, "chrome-win64", "chrome.exe"));
    }
  }
  out.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe");
  return [...new Set(out)].filter((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
}

/** chromium.launch(opts) with PW_EXECUTABLE, else Playwright's browser, else one of machineBrowsers() */
export async function launchChromium(chromium, opts = {}, env = process.env) {
  if (env.PW_EXECUTABLE) return chromium.launch({ ...opts, executablePath: env.PW_EXECUTABLE });
  try {
    return await chromium.launch(opts);
  } catch (err) {
    if (!/Executable doesn't exist/i.test(String(err && err.message))) throw err;
    for (const exe of machineBrowsers(env)) {
      try {
        const browser = await chromium.launch({ ...opts, executablePath: exe });
        console.error(`[browser] Playwright's Chromium is not installed: using ${exe} (PW_EXECUTABLE picks another)`);
        return browser;
      } catch { /* not a browser this Playwright can drive: try the next */ }
    }
    throw new Error("no Chromium for Playwright on this machine: run `cd exporter && npx playwright install chromium`, "
      + "or set PW_EXECUTABLE=/path/to/chromium (in .mcp.json's env for the MCP tools)");
  }
}
