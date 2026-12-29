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

/** The build's data version and packing, written by scripts/demo-data.mjs (none without data, or in dev). */
function dataInfo(): { version: string; packed: boolean } {
  const f = path.join(import.meta.dirname, "public", "data", "version.json");
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return { version: "", packed: false };
  }
}

/**
 * The first screen's files, preloaded from the HTML in the build: the page font, the main script,
 * and the first map's files (the Haven map first, then G2's rounds, at low priority so they never
 * hold up the map). The stylesheet is inlined.
 */
function preloads(info: { version: string; packed: boolean }): Plugin {
  return {
    name: "crash-test-preloads",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const files = Object.keys(ctx.bundle ?? {});
        const font = files.find((f) => /archivo-latin-wdth-normal.*\.woff2$/.test(f));
        const entry = Object.values(ctx.bundle ?? {}).find((c) => c.type === "chunk" && c.isEntry);
        const v = info.version ? `?v=${info.version}` : "";
        const bin = (p: string) => (info.packed ? `${p}.gz` : p);
        const tags = [
          font && `<link rel="preload" href="/${font}" as="font" type="font/woff2" crossorigin>`,
          entry && `<link rel="modulepreload" href="/${entry.fileName}">`,
          ...(info.version
            ? [
                `<link rel="preload" href="/data/haven/map.json${v}" as="fetch" crossorigin fetchpriority="high">`,
                `<link rel="preload" href="/data/${bin("haven/vis.bin")}${v}" as="fetch" crossorigin fetchpriority="high">`,
                `<link rel="preload" href="/data/haven/teams/96.json${v}" as="fetch" crossorigin fetchpriority="low">`,
                `<link rel="preload" href="/data/${bin("haven/teams/96.bin")}${v}" as="fetch" crossorigin fetchpriority="low">`,
              ]
            : []),
        ].filter(Boolean);
        html = html.replace("</title>", `</title>\n    ${tags.join("\n    ")}`);
        // the page's stylesheet (10 kB compressed) goes inside the HTML: the first paint then needs
        // nothing but the HTML, instead of waiting for a stylesheet that shares a slow link with the
        // font, the script and the map
        for (const a of Object.values(ctx.bundle ?? {})) {
          if (a.type !== "asset" || !a.fileName.endsWith(".css")) continue;
          const link = new RegExp(`<link rel="stylesheet"[^>]*href="/${a.fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`);
          if (link.test(html)) html = html.replace(link, () => `<style>${String(a.source)}</style>`);
        }
        return html;
      },
    },
  };
}

export default defineConfig(({ command }) => {
  const info = command === "build" ? dataInfo() : { version: "", packed: false };
  return {
    plugins: [react(), localData(), preloads(info)],
    define: {
      __DATA_VERSION__: JSON.stringify(info.version),
      __DATA_PACKED__: JSON.stringify(info.packed),
    },
    server: { port: 5199, strictPort: true },
    worker: { format: "es" },
    // the report chunk (PDF library and fonts) is over 1 MB, but it loads only when someone asks for a report
    build: { chunkSizeWarningLimit: 1200 },
  };
});
