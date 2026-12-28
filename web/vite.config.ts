import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

/**
 * Serves the processed per-map files from data/build (git-ignored) at /data in dev.
 * Production builds copy only the matchups listed in demo.config.json (see scripts/demo-data.mjs).
 */
const BUILD_DIR = path.resolve(process.env.CT_DATA_BUILD ?? path.join(import.meta.dirname, "..", "data", "build"));

function localData(): Plugin {
  return {
    name: "crash-test-local-data",
    configureServer(server) {
      server.middlewares.use("/data", (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? "/").split("?")[0]);
        const file = path.join(BUILD_DIR, rel);
        if (!file.startsWith(BUILD_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next();
        const type = file.endsWith(".json") ? "application/json" : "application/octet-stream";
        res.setHeader("Content-Type", type);
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localData()],
  server: { port: 5399, strictPort: true },
  worker: { format: "es" },
  // the report chunk (PDF library and fonts) is over 1 MB, but it loads only when someone asks for a report
  build: { chunkSizeWarningLimit: 1200 },
});
