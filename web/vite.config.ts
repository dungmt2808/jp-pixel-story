import { fileURLToPath } from "node:url";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Relative base ensures assets work both locally and on GitHub Pages subpath (/jp-pixel-story/)
  base: "./",
  plugins: [react()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    // the shared mascot pack (src/engine/mascot/sharedPack.ts) is タヌ Studio's labs/mascot-motion/*.json
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), fileURLToPath(new URL("../labs/mascot-motion", import.meta.url))] },
  },
});
