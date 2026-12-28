// Accessibility: axe-core (WCAG 2.1 A and AA) on every main state, plus a keyboard pass that
// tabs through each page and checks every focused control shows a visible focus ring.
//   node scripts/a11y.mjs   (needs the app running)
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.env.CT_URL ?? "http://localhost:5199";
const axe = fs.readFileSync(path.resolve(import.meta.dirname, "..", "node_modules", "axe-core", "axe.min.js"), "utf8");
const idle = (p) => p.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase), null, { timeout: 120000 });
const states = [
  ["lab", async (p) => { await p.goto(base + "/#/lab"); await p.waitForTimeout(2500); }],
  ["lab-result", async (p) => { await p.evaluate(() => window.__lab.launch()); await p.waitForTimeout(800); await idle(p); }],
  ["lab-improved", async (p) => { await p.evaluate(() => window.__lab.improve()); await p.waitForTimeout(800); await idle(p); await p.waitForTimeout(3000); }],
  ["lab-filters", async (p) => { await p.click(".toolbar .tool >> nth=4"); await p.waitForTimeout(400); }],
  ["scout", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); await p.click(".habit >> nth=0"); }],
  ["scout-filters", async (p) => { await p.click(".fp-btn"); await p.waitForTimeout(400); }],
  ["scout-op", async (p) => { await p.keyboard.press("Escape"); await p.click(".view-btn >> nth=1"); await p.waitForTimeout(600); }],
  ["scout-watch", async (p) => { await p.click(".view-btn >> nth=2"); await p.waitForTimeout(1500); }],
  ["blackbox", async (p) => { await p.goto(base + "/#/blackbox"); await p.waitForTimeout(3500); }],
  ["how", async (p) => { await p.goto(base + "/#/how"); await p.waitForTimeout(3000); }],
  ["how-proof", async (p) => { await p.click(".how2-dots button >> nth=9"); await p.waitForTimeout(1500); }],
];

const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1512, height: 827 } });
let total = 0;
for (const [name, go] of states) {
  await go(p);
  await p.evaluate(axe);
  const res = await p.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ") + (n.any[0]?.message ? ` (${n.any[0].message.slice(0, 110)})` : "")) }));
  });
  for (const v of res) {
    total++;
    console.log(`✗ ${name}: ${v.id} [${v.impact}] ${v.help}`);
    for (const n of v.nodes) console.log(`    ${n}`);
  }
  if (!res.length) console.log(`✓ ${name}`);
}

// keyboard: every control reached with Tab shows a focus ring
for (const page of ["lab", "scout", "blackbox", "how"]) {
  await p.goto(`${base}/#/${page === "lab" ? "scout" : "lab"}`);
  await p.goto(`${base}/#/${page}`);
  await p.waitForTimeout(3000);
  const missing = [];
  for (let i = 0; i < 30; i++) {
    await p.keyboard.press("Tab");
    const f = await p.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      return { ring, what: (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) };
    });
    if (f && !f.ring) missing.push(f.what);
  }
  const u = [...new Set(missing)];
  if (u.length) {
    total += u.length;
    console.log(`✗ keyboard ${page}: no visible focus on ${u.join(", ")}`);
  } else console.log(`✓ keyboard ${page}`);
}
await b.close();
console.log(total ? `${total} problems` : "no accessibility problems found");
process.exit(total ? 1 : 0);
