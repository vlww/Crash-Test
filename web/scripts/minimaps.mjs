// Downloads the official minimaps from valorant-api.com into web/public/minimaps/ (git-ignored).
// Optional: the app works without them. node scripts/minimaps.mjs
import fs from "node:fs";
import path from "node:path";

const MAPS = ["haven", "lotus", "pearl"];
const out = path.resolve(import.meta.dirname, "..", "public", "minimaps");
try {
  const res = await fetch("https://valorant-api.com/v1/maps");
  if (!res.ok) throw new Error(`valorant-api answered ${res.status}`);
  const { data } = await res.json();
  fs.mkdirSync(out, { recursive: true });
  const got = [];
  for (const name of MAPS) {
    const m = data.find((d) => d.displayName?.toLowerCase() === name);
    if (!m?.displayIcon) continue;
    const img = await fetch(m.displayIcon);
    if (!img.ok) continue;
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(await img.arrayBuffer()));
    got.push(name);
  }
  fs.writeFileSync(path.join(out, "index.json"), JSON.stringify({ source: "valorant-api.com", maps: got }));
  console.log(`minimaps: ${got.join(", ") || "none"} into ${out}`);
} catch (e) {
  console.log(`minimaps skipped (${e.message}); the app works without them`);
}
