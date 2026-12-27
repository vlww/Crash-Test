// Writes docs/copy.md from web/src/copy.ts, so the two never drift. node scripts/copy-doc.mjs
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const { copy } = await import(path.join(root, "web", "src", "copy.ts"));

const SECTIONS = {
  brand: "Everywhere",
  nav: "Navigation",
  lab: "Lab",
  tools: "Lab toolbar",
  picker: "Dropdowns",
  bb: "Black Box",
  scout: "Scout",
  how: "How it works",
  units: "Units",
};
// show a function as its text with {placeholders}
function render(fn) {
  const params = fn
    .toString()
    .match(/^\(?([^)=]*)\)?\s*=>/)?.[1]
    .split(",")
    .map((p) => p.split(":")[0].trim())
    .filter(Boolean) ?? [];
  const args = params.map((p) => `{${p}}`);
  try {
    return String(fn(...args));
  } catch {
    return fn.toString();
  }
}
const rows = [];
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
function walk(v, key, out) {
  if (typeof v === "function") out.push([key, render(v)]);
  else if (Array.isArray(v)) v.forEach((x, i) => (x === "" ? null : walk(x, `${key} ${i + 1}`, out)));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k, out);
  else out.push([key, v]);
}
let md = "# Copy\n\nEvery visible string. Generated from `web/src/copy.ts` by `node scripts/copy-doc.mjs`; edit the source and rerun. Words in braces are filled in by the app.\n";
const top = Object.entries(copy);
const loose = top.filter(([, v]) => typeof v !== "object" || v === null);
if (loose.length) {
  md += `\n## ${SECTIONS.brand}\n\n| Key | Text |\n|---|---|\n`;
  for (const [k, v] of loose) {
    const out = [];
    walk(v, k, out);
    for (const [a, b] of out) md += `| ${cell(a)} | ${cell(b)} |\n`;
  }
}
for (const [k, v] of top) {
  if (typeof v !== "object" || v === null) continue;
  const out = [];
  walk(v, "", out);
  md += `\n## ${SECTIONS[k] ?? k}\n\n| Key | Text |\n|---|---|\n`;
  for (const [a, b] of out) md += `| ${cell(a)} | ${cell(b)} |\n`;
  rows.push(...out);
}
fs.writeFileSync(path.join(root, "docs", "copy.md"), md);
console.log(`docs/copy.md: ${rows.length + loose.length} strings`);
