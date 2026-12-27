// Visits every screen and state at every size and reports layout problems:
//   - a text block whose last line holds only one or two words
//   - text or controls clipped by the window
//   - Lab, Black Box or Scout scrolling
// Saves a screenshot of each state to ../shots/audit/.  node scripts/audit.mjs [sizes]
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "audit");
fs.mkdirSync(out, { recursive: true });
const sizes = (process.argv[2] ?? "1440x760,1395x760,1512x827,1920x970,2560x1300").split(",").map((s) => s.split("x").map(Number));

const states = [
  ["lab-first", async (p) => { await p.goto(base + "/#/lab"); await p.waitForTimeout(1800); }],
  ["lab-flying", async (p) => { await p.evaluate(() => window.__lab.launch()); await p.waitForTimeout(3000); }],
  ["lab-result", async (p) => { await p.waitForTimeout(8000); }],
  ["lab-improved", async (p) => {
    // a route where the search usually finds something
    await p.evaluate(() => { const L = window.__lab; const c = L.map.presets.find((x) => x.site === "C") ?? L.map.presets[1]; L.loadPreset(c); L.launch(); });
    await p.waitForTimeout(10000);
    await p.evaluate(() => window.__lab.improve());
    await p.waitForTimeout(14000);
  }],
  ["blackbox", async (p) => { await p.goto(base + "/#/blackbox"); await p.waitForTimeout(3500); }],
  ["blackbox-round", async (p) => { await p.click(".strip-bar >> nth=10"); await p.waitForTimeout(1500); }],
  ["scout", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); await p.click(".habit >> nth=0"); await p.waitForTimeout(600); }],
  ["scout-op", async (p) => { await p.click("text=Operator"); await p.waitForTimeout(800); }],
  ["scout-every", async (p) => { await p.click("text=Utility"); await p.click(".split-side .dd-btn >> nth=0"); await p.waitForTimeout(300); await p.click("text=Every team"); await p.waitForTimeout(1200); }],
  ["how-0", async (p) => { await p.goto(base + "/#/how"); await p.waitForTimeout(3500); }],
  ["how-5", async (p) => { await p.evaluate(() => { const el = document.querySelector(".how2-scroll"); el.scrollTo(0, el.clientHeight * 5); }); await p.waitForTimeout(1800); }],
  ["how-8", async (p) => { await p.evaluate(() => { const el = document.querySelector(".how2-scroll"); el.scrollTo(0, el.clientHeight * 8); }); await p.waitForTimeout(1800); }],
];

const check = () => {
  const issues = [];
  const W = window.innerWidth;
  const H = window.innerHeight;
  const fixed = !location.hash.includes("how");
  const sc = document.querySelector(".page.fixed") ?? document.querySelector(".app");
  if (fixed && sc && sc.scrollHeight > sc.clientHeight + 2) issues.push(`scrolls: ${sc.scrollHeight} > ${sc.clientHeight}`);
  const vis = (el) => {
    const s = getComputedStyle(el);
    return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.3 && el.getClientRects().length > 0;
  };
  // in How It Works only the step in view matters
  const inView = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < H;
  };
  const blocks = [...document.querySelectorAll("h1, h2, p, li, .live-l, .habit-label, button, .lab-changes li")].filter((el) => vis(el) && inView(el));
  for (const el of blocks) {
    const r = el.getBoundingClientRect();
    if (r.width < 2) continue;
    if (r.right > W + 1 || r.left < -1 || r.bottom > H + 1) {
      if (!el.closest(".how2-scroll")) issues.push(`clipped: "${el.textContent.trim().slice(0, 40)}" (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`);
    }
    // stranded words: group each word's top, look at the last line
    if (el.children.length && !["P", "H1", "H2", "LI"].includes(el.tagName)) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const tops = [];
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(text))) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const rr = range.getBoundingClientRect();
        if (rr.width > 0) tops.push(Math.round(rr.top));
      }
    }
    if (tops.length < 4) continue;
    const lines = [...new Set(tops)].sort((a, b) => a - b);
    const merged = [];
    for (const t of lines) if (!merged.length || t - merged[merged.length - 1] > 4) merged.push(t);
    if (merged.length < 2) continue;
    const last = merged[merged.length - 1];
    const n = tops.filter((t) => Math.abs(t - last) <= 4).length;
    if (n <= 2) issues.push(`stranded ${n}: "${el.textContent.trim().slice(0, 60)}"`);
  }
  return issues;
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
let total = 0;
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => console.log(`  pageerror ${w}x${h}: ${e.message}`));
  for (const [name, go] of states) {
    try {
      await go(page);
    } catch (e) {
      console.log(`  ${w}x${h} ${name}: could not reach state (${String(e.message).split("\n")[0]})`);
      continue;
    }
    await page.screenshot({ path: path.join(out, `${name}-${w}x${h}.png`) });
    const issues = await page.evaluate(check);
    for (const i of issues) console.log(`  ${w}x${h} ${name}: ${i}`);
    total += issues.length;
  }
  await page.close();
}
console.log(`${total} issues`);
await browser.close();
