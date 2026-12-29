// Copies the processed excerpt the public demo needs into web/public/data (git-ignored), so
// `npm run build` gives a web/dist folder that works from any static server with its data.
// Reads demo.config.json at the repo root. Without data/build (as in CI) it copies nothing.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = path.resolve(import.meta.dirname, "..", "..");
const src = path.resolve(process.env.CT_DATA_BUILD ?? path.join(root, "data", "build"));
const dst = path.join(root, "web", "public", "data");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "demo.config.json"), "utf8"));
const TOP = ["VCT Americas", "VALORANT Masters"];
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
let bytes = 0;
let raw = 0;
const hash = crypto.createHash("sha256");
// every .bin ships gzipped (vis.bin.gz) and never as itself; the app unpacks it (DecompressionStream)
const write = (rel, data) => {
  raw += Buffer.byteLength(data);
  if (rel.endsWith(".bin")) {
    data = zlib.gzipSync(data, { level: 9 });
    rel += ".gz";
  }
  const f = path.join(dst, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, data);
  bytes += Buffer.byteLength(data);
  hash.update(rel).update(data);
};
const read = (rel) => fs.readFileSync(path.join(src, rel));
const summary = {};
for (const map of ["haven", "lotus", "pearl", "split", "ascent"]) {
  if (!fs.existsSync(path.join(src, map, "map.json"))) continue;
  const mj = JSON.parse(read(`${map}/map.json`));
  const top = mj.teams.filter((t) => t.events.some((e) => TOP.includes(e))).sort((a, b) => b.rounds - a.rounds).slice(0, cfg.teamsPerMap).map((t) => t.id);
  const keep = new Set([...top, ...cfg.always.filter((id) => mj.teams.some((t) => t.id === id))]);
  mj.teams = mj.teams.filter((t) => keep.has(t.id));
  const perSite = {};
  mj.library = mj.library.filter((r) => (perSite[r.site] = (perSite[r.site] ?? 0) + 1) <= cfg.libraryRoutesPerSite);
  write(`${map}/map.json`, JSON.stringify(mj));
  write(`${map}/vis.bin`, read(`${map}/vis.bin`));
  for (const t of keep)
    for (const ext of ["json", "bin", "scout.json", "coach.json"]) {
      const rel = `${map}/teams/${t}.${ext}`;
      if (fs.existsSync(path.join(src, rel))) write(rel, read(rel));
    }
  if (cfg.blackBox && fs.existsSync(path.join(src, map, "blackbox", "index.json"))) {
    const ix = JSON.parse(read(`${map}/blackbox/index.json`));
    ix.teams = ix.teams.filter((t) => keep.has(t.id));
    write(`${map}/blackbox/index.json`, JSON.stringify(ix));
    for (const t of ix.teams) write(`${map}/blackbox/${t.id}.json`, read(`${map}/blackbox/${t.id}.json`));
  }
  // the league average: each standard route's precomputed averages (for the teams kept) and the sample
  if (fs.existsSync(path.join(src, map, "league-routes.json"))) {
    const lr = JSON.parse(read(`${map}/league-routes.json`));
    for (const r of Object.values(lr.routes)) r.teams = Object.fromEntries(Object.entries(r.teams).filter(([id]) => keep.has(id)));
    write(`${map}/league-routes.json`, JSON.stringify(lr));
  }
  for (const f of ["league-sample.json", "league-sample.bin"]) if (fs.existsSync(path.join(src, map, f))) write(`${map}/${f}`, read(`${map}/${f}`));
  summary[map] = mj.teams.map((t) => t.name);
}
if (fs.existsSync(path.join(src, "how.json"))) {
  const h = JSON.parse(read("how.json"));
  for (const m of Object.values(h.maps)) if (m.killLines) m.killLines = m.killLines.slice(0, cfg.killLines);
  write("how.json", JSON.stringify(h));
}
if (fs.existsSync(path.join(src, "league.json"))) write("league.json", read("league.json"));
if (fs.existsSync(path.join(src, "search-eval.json"))) {
  const se = JSON.parse(read("search-eval.json"));
  write("search-eval.json", JSON.stringify({ built: se.built, summary: se.summary }));
}
// the data's version: every data URL in the build carries it, so the files can be cached for a year
if (bytes) fs.writeFileSync(path.join(dst, "version.json"), JSON.stringify({ version: hash.digest("hex").slice(0, 10), packed: true }));
console.log(`demo data: ${(bytes / 1e6).toFixed(1)} MB (${(raw / 1e6).toFixed(1)} MB before gzipping the .bin files) into ${dst}`);
for (const [m, names] of Object.entries(summary)) console.log(`  ${m}: ${names.join(", ")}`);
