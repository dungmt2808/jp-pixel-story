import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, searchForWorkspaceRoot, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const LABS_SRC = fileURLToPath(new URL("../labs/mascot-motion", import.meta.url));
const DIST_LABS = fileURLToPath(new URL("./dist/labs/mascot-motion", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".ttf": "font/ttf", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

/**
 * /labs/mascot-motion/* (the mascot episodes and タヌ Studio) under `npm run dev` and `npm run preview`, as on the
 * site: the library's "Mở Studio" used to get a 200 with the library's own index.html (the SPA fallback). Dev serves
 * the source folder; preview serves dist/labs (made by `npm run build:site`), or the source folder after a plain
 * `npm run build`. A file that is not there is a real 404, never index.html.
 */
function labsMiddleware(roots: () => string[]): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = decodeURIComponent((req.url ?? "").split("?")[0]);
    const m = /^\/labs\/mascot-motion(\/.*)?$/.exec(url);
    if (!m) return next();
    let rel = (m[1] ?? "/").replace(/^\/+/, "");
    if (!rel || rel.endsWith("/")) rel += "index.html";
    for (const root of roots()) {
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep)) break;
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.setHeader("Content-Type", TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
        return;
      }
    }
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(`not found: ${url}`);
  };
}

function labsPlugin(): Plugin {
  return {
    name: "jp-labs-mascot-motion",
    configureServer(server) {
      server.middlewares.use(labsMiddleware(() => [LABS_SRC]));
    },
    configurePreviewServer(server) {
      server.middlewares.use(labsMiddleware(() => (fs.existsSync(path.join(DIST_LABS, "studio.html")) ? [DIST_LABS] : [LABS_SRC])));
    },
  };
}

export default defineConfig({
  // Relative base ensures assets work both locally and on GitHub Pages subpath (/jp-pixel-story/)
  base: "./",
  plugins: [react(), labsPlugin()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    // the shared mascot pack (src/engine/mascot/sharedPack.ts) is タヌ Studio's labs/mascot-motion/*.json
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), LABS_SRC] },
  },
});
