// Copies the processed excerpt the public demo needs into web/public/data (git-ignored).
// Reads demo.config.json at the repo root. Run before `vite build` (npm run build:demo).
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const src = path.resolve(process.env.CT_DATA_BUILD ?? path.join(root, "data", "build"));
const dst = path.join(root, "web", "public", "data");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "demo.config.json"), "utf8"));
const TOP = ["VCT Americas", "VALORANT Masters"];
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
let bytes = 0;
const write = (rel, data) => {
  const f = path.join(dst, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, data);
  bytes += Buffer.byteLength(data);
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
  summary[map] = mj.teams.map((t) => t.name);
}
if (fs.existsSync(path.join(src, "how.json"))) {
  const h = JSON.parse(read("how.json"));
  for (const m of Object.values(h.maps)) if (m.killLines) m.killLines = m.killLines.slice(0, cfg.killLines);
  write("how.json", JSON.stringify(h));
}
if (fs.existsSync(path.join(src, "league.json"))) write("league.json", read("league.json"));
if (fs.existsSync(path.join(src, "search-eval.json"))) write("search-eval.json", JSON.stringify({ summary: JSON.parse(read("search-eval.json")).summary }));
console.log(`demo data: ${(bytes / 1e6).toFixed(1)} MB into ${dst}`);
for (const [m, names] of Object.entries(summary)) console.log(`  ${m}: ${names.join(", ")}`);
