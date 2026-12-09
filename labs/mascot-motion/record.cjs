#!/usr/bin/env node
/*
 * Record the demo on a fixed 30 fps clock (deterministic, like exporter/export_video.mjs).
 *   node record.cjs out.mp4                 full video
 *   node record.cjs --sample out_dir 2      one PNG every 2 s (quick visual check)
 *   PAGE=theater.html node record.cjs ...   another page (タヌ劇場)
 */
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const ROOT = __dirname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".ttf": "font/ttf", ".png": "image/png" };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream" });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

(async () => {
  const args = process.argv.slice(2);
  const sample = args[0] === "--sample";
  const out = sample ? args[1] : path.resolve(args[0] || "demo.mp4");
  const silent = out.replace(/\.mp4$/, "") + ".silent.mp4";
  const every = sample ? Number(args[2] || 2) : 0;
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/${process.env.PAGE || "index.html"}?record=1`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(async () => {
    await window.__ready;
    await document.fonts.load('32px "DotGothic16"', "あ漢");
    await document.fonts.load('18px "BeVN"', "Việt");
  });
  let ff = null;
  if (!sample) {
    // BT.709, converted and tagged (as exporter/lib/timeline.mjs videoEncodeArgs): ffmpeg's own untagged BT.601 came
    // back up to 13 levels off in players, which read untagged HD video as BT.709
    ff = spawn("ffmpeg", ["-y", "-v", "error", "-f", "image2pipe", "-framerate", "30", "-c:v", "png", "-i", "-",
      "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv",
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-tune", "animation", "-pix_fmt", "yuv420p",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", silent], { stdio: ["pipe", "inherit", "inherit"] });
  } else fs.mkdirSync(out, { recursive: true });
  const MAX = 30 * Number(process.env.MAX_SEC || 300); // a longer page stops here with a warning (it used to cut silently at 150 s)
  let i = 0;
  for (; i < MAX; i++) {
    const want = !sample || i % Math.round(every * 30) === 0;
    const r = await page.evaluate(([i, want]) => {
      const done = window.__frame(i);
      return { done, png: want ? document.getElementById("screen").toDataURL("image/png") : null };
    }, [i, want]);
    if (r.png) {
      const buf = Buffer.from(r.png.split(",")[1], "base64");
      if (sample) fs.writeFileSync(path.join(out, `f_${String(i).padStart(5, "0")}.png`), buf);
      else if (!ff.stdin.write(buf)) await new Promise((res) => ff.stdin.once("drain", res));
    }
    if (errors.length) { console.error("page error at frame", i, errors); break; }
    if (r.done) break;
  }
  console.log(`frames: ${i + 1} (${((i + 1) / 30).toFixed(1)} s)`);
  if (i >= MAX) console.warn(`warning: stopped at MAX_SEC=${MAX / 30} s before the page signalled the end (set MAX_SEC to record more)`);
  if (ff) {
    ff.stdin.end();
    await new Promise((res) => ff.on("close", res));
    // soundtrack from the event log: voices, sfx, music (mix_audio.py), then mux
    const events = await page.evaluate(() => window.__state.events);
    const evPath = out.replace(/\.mp4$/, "") + ".events.json";
    fs.writeFileSync(evPath, JSON.stringify(events));
    const wav = out.replace(/\.mp4$/, "") + ".wav";
    const dur = ((i + 1) / 30).toFixed(3);
    const mix = spawnSync("uv", ["run", "python", path.join(ROOT, "mix_audio.py"), evPath, dur, wav], { cwd: path.join(ROOT, "../../mcp-server"), stdio: "inherit" });
    if (mix.status !== 0) { console.error("mix failed"); process.exit(1); }
    const mux = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", silent, "-i", wav, "-c:v", "copy", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.7943:attack=5:release=80:level=0:latency=1", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out], { stdio: "inherit" });
    if (mux.status !== 0) { console.error("mux failed"); process.exit(1); }
    fs.unlinkSync(silent);
    console.log("wrote", out);
  }
  await browser.close();
  srv.close();
  if (errors.length) process.exit(1);
})();
