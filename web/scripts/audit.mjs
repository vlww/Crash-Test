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
const sizes = (process.argv[2] ?? "1359x769,1440x760,1395x760,1512x827,1920x970,2560x1300").split(",").map((s) => s.split("x").map(Number));

const idle = (p) => p.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase), null, { timeout: 90000 });
const states = [
  ["lab-first", async (p) => { await p.goto(base + "/#/lab"); await p.waitForTimeout(1800); }],
  ["lab-menu-map", async (p) => { await p.click(".sentence .dd-btn >> nth=0"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["lab-menu-route", async (p) => { await p.click(".sentence .dd-btn >> nth=1"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["lab-menu-team", async (p) => { await p.click(".sentence .dd-btn >> nth=2"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["lab-flying", async (p) => { await p.evaluate(() => window.__lab.launch()); await p.waitForTimeout(3000); }],
  ["lab-result", async (p) => { await idle(p); await p.waitForTimeout(600); }],
  ["lab-panel-timing", async (p) => { await p.click(".toolbar .tool >> nth=2"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["lab-panel-team", async (p) => { await p.click(".toolbar .tool >> nth=3"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["lab-panel-filters", async (p) => { await p.click(".toolbar .tool >> nth=4"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["lab-improved", async (p) => {
    await p.evaluate(() => window.__lab.improve());
    await p.waitForTimeout(500);
    await idle(p);
    await p.waitForTimeout(3200);
  }],
  ["lab-smoke-change", async (p) => {
    await p.evaluate(() => { const L = window.__lab; const sm = L.search.result?.best.smokes.find((q) => q.id.startsWith("auto")); L.useOriginal(); if (sm) L.addSmoke(sm.x, sm.y); });
    await p.waitForTimeout(3200);
  }],
  ["lab-ways", async (p) => { await p.evaluate(() => window.__lab.findWays()); await p.waitForFunction(() => window.__lab.ways?.phase === "done", null, { timeout: 60000 }); await p.waitForTimeout(600); }],
  ["lab-thin", async (p) => {
    await p.evaluate(async () => { const L = window.__lab; const t = [...L.map.teams].sort((a, b) => a.rounds - b.rounds)[0]; await L.send({ map: "haven", team: t.id, launch: false }); L.launch(); });
    await p.waitForTimeout(800);
    await idle(p);
    await p.evaluate(() => window.__lab.improve());
    await p.waitForTimeout(500);
    await idle(p);
    await p.waitForTimeout(800);
  }],
  ["blackbox", async (p) => { await p.goto(base + "/#/blackbox"); await p.waitForTimeout(3500); }],
  ["blackbox-menu-team", async (p) => { await p.click(".split-side .dd-btn >> nth=0"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["blackbox-menu-map", async (p) => { await p.click(".split-side .dd-btn >> nth=1"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["blackbox-place", async (p) => { await p.click(".places button >> nth=2"); await p.waitForTimeout(1500); }],
  ["scout", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); await p.click(".habit >> nth=0"); await p.waitForTimeout(600); }],
  ["scout-menu-team", async (p) => { await p.click(".split-side .dd-btn >> nth=0"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["scout-menu-side", async (p) => { await p.click(".split-side .dd-btn >> nth=1"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["scout-menu-map", async (p) => { await p.click(".split-side .dd-btn >> nth=2"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["scout-filters", async (p) => { await p.click(".fp-btn"); await p.waitForTimeout(400); }, async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 300); await p.waitForTimeout(200); }],
  ["scout-more", async (p) => { if (await p.$(".more .chip2")) { await p.click(".more .chip2"); await p.waitForTimeout(400); } }, async (p) => { if (await p.$(".more-panel")) await p.click(".more .chip2"); await p.waitForTimeout(200); }],
  ["scout-op", async (p) => { await p.click(".view-btn >> nth=1"); await p.waitForTimeout(800); }],
  ["scout-watch", async (p) => { await p.click(".view-btn >> nth=2"); await p.waitForTimeout(2500); }],
  ["scout-attack", async (p) => { await p.click(".split-side .dd-btn >> nth=1"); await p.waitForTimeout(300); await p.click(".dd-menu li >> nth=1"); await p.click(".view-btn >> nth=0"); await p.waitForTimeout(1200); }],
  ["scout-every", async (p) => { await p.click(".split-side .dd-btn >> nth=0"); await p.waitForTimeout(300); await p.click("text=Every team"); await p.waitForTimeout(1200); }],
  ["lab-beat", async (p) => {
    await p.goto(base + "/#/lab");
    await p.waitForTimeout(300);
    await p.goto(base + "/#/scout");
    await p.waitForTimeout(3500);
    await p.click(".habit >> nth=0");
    await p.click("text=Beat this setup");
    await p.waitForFunction(() => window.__lab?.search.phase === "done", null, { timeout: 120000 });
    await p.waitForTimeout(3500);
  }],
  ...[0, 1, 6, 9, 10].map((n) => [`how-${n}`, async (p) => {
    if (n === 0) await p.goto(base + "/#/how");
    await p.waitForTimeout(n === 0 ? 3500 : 300);
    await p.evaluate((k) => { document.querySelectorAll(".how2-dots button")[k].click(); }, n);
    await p.waitForTimeout(1800);
  }]),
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
    if (el.closest(".how2-slide:not(.on), .how2-titlebox:not(.on), [aria-hidden='true']")) return false;
    return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.3 && el.getClientRects().length > 0;
  };
  // the part of an element its scrolling or clipping ancestors leave visible
  const shownRect = (el) => {
    const r = el.getBoundingClientRect();
    let { left, top, right, bottom } = r;
    for (let a = el.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (/(auto|scroll|hidden)/.test(s.overflow + s.overflowX + s.overflowY)) {
        const q = a.getBoundingClientRect();
        left = Math.max(left, q.left);
        top = Math.max(top, q.top);
        right = Math.min(right, q.right);
        bottom = Math.min(bottom, q.bottom);
      }
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  // in How It Works only the step in view matters
  const inView = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < H;
  };
  for (const el of document.querySelectorAll(".dd-menu, .more-panel, .tool-panel")) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < 0 || r.right > W || r.top < 0 || r.bottom > H)) issues.push(`popup outside the window: ${el.className} (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`);
  }
  const blocks = [...document.querySelectorAll("h1, h2, p, li, .live-l, .habit-label, button, .lab-changes li")].filter((el) => vis(el) && inView(el));
  for (const el of blocks) {
    const r = shownRect(el);
    if (r.width < 2 || r.height < 2) continue;
    if (r.right > W + 1 || r.left < -1 || r.bottom > H + 1) {
      if (!el.closest(".how2-slide:not(.on)")) issues.push(`clipped: "${el.textContent.trim().slice(0, 40)}" (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`);
    }
    // stranded words: group each word's top, look at the last line
    if (el.children.length && !["P", "H1", "H2", "LI"].includes(el.tagName)) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const tops = [];
    const spans = [];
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
        if (rr.width > 0) {
          tops.push(Math.round(rr.top));
          spans.push([Math.round(rr.top), rr.left, rr.right]);
        }
      }
    }
    if (tops.length < 4) continue;
    // words whose tops differ by less than about a third of the text size share a line (smaller
    // text beside bigger text starts lower); the interface is zoomed on big screens, so in screen px
    const zoom = el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
    const tol = Math.max(4, parseFloat(getComputedStyle(el).fontSize) * zoom * 0.35);
    const lines = [...new Set(tops)].sort((a, b) => a - b);
    const merged = [];
    for (const t of lines) if (!merged.length || t - merged[merged.length - 1] > tol) merged.push(t);
    if (merged.length < 2) continue;
    const last = merged[merged.length - 1];
    const n = tops.filter((t) => Math.abs(t - last) <= tol).length;
    // one or two words left alone on a short last line (a balanced two-line title is fine)
    const lineW = (t) => {
      const on = spans.filter((q) => Math.abs(q[0] - t) <= tol);
      return Math.max(...on.map((q) => q[2])) - Math.min(...on.map((q) => q[1]));
    };
    const widest = Math.max(...merged.map(lineW));
    if (n <= 2 && lineW(last) < widest * 0.45) issues.push(`stranded ${n}: "${el.textContent.trim().slice(0, 60)}"`);
  }
  return issues;
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
let total = 0;
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => console.log(`  pageerror ${w}x${h}: ${e.message}`));
  for (const [name, go, after] of states) {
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
    if (after) await after(page).catch(() => undefined);
  }
  await page.close();
}
console.log(`${total} issues`);
await browser.close();
