// Copies the small processed excerpt the hosted demo needs into web/public/data (git-ignored).
// Reads demo.config.json at the repo root. Run before `vite build` (npm run build:demo).
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const src = path.resolve(process.env.CT_DATA_BUILD ?? path.join(root, "data", "build"));
const dst = path.join(root, "web", "public", "data");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "demo.config.json"), "utf8"));
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
let bytes = 0;
const write = (rel, data) => {
  const f = path.join(dst, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, data);
  bytes += Buffer.byteLength(data);
};
const keepTeams = {};
for (const [map, teams] of Object.entries(cfg.maps)) {
  const mj = JSON.parse(fs.readFileSync(path.join(src, map, "map.json"), "utf8"));
  mj.teams = mj.teams.filter((t) => teams.includes(t.id));
  const perSite = {};
  mj.library = mj.library.filter((r) => (perSite[r.site] = (perSite[r.site] ?? 0) + 1) <= cfg.libraryRoutesPerSite);
  write(`${map}/map.json`, JSON.stringify(mj));
  write(`${map}/vis.bin`, fs.readFileSync(path.join(src, map, "vis.bin")));
  for (const t of teams) {
    for (const ext of ["json", "bin", "scout.json"]) {
      const f = path.join(src, map, "teams", `${t}.${ext}`);
      if (fs.existsSync(f)) write(`${map}/teams/${t}.${ext}`, fs.readFileSync(f));
    }
  }
  keepTeams[map] = new Set(teams);
}
const how = path.join(src, "how.json");
if (fs.existsSync(how)) {
  const h = JSON.parse(fs.readFileSync(how, "utf8"));
  for (const m of Object.values(h.maps)) if (m.killLines) m.killLines = m.killLines.slice(0, cfg.killLines);
  write("how.json", JSON.stringify(h));
}
const se = path.join(src, "search-eval.json");
if (fs.existsSync(se)) write("search-eval.json", JSON.stringify({ summary: JSON.parse(fs.readFileSync(se, "utf8")).summary }));
const bb = path.join(src, "blackbox.json");
if (cfg.blackBox && fs.existsSync(bb)) {
  const b = JSON.parse(fs.readFileSync(bb, "utf8"));
  b.rounds = b.rounds.filter((r) => keepTeams[r.map]?.has(r.opponentId));
  const keys = new Set(b.rounds.map((r) => r.key));
  b.variations = b.variations.filter((v) => keys.has(v.key));
  write("blackbox.json", JSON.stringify(b));
}
console.log(`demo data: ${(bytes / 1e6).toFixed(1)} MB into ${dst}`);
