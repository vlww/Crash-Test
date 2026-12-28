// Screenshots for design review: node scripts/shot.mjs <url-path> <name> [waitMs...]
// Writes PNGs to ../shots/ (git-ignored) at 1440x900 and 1920x1080.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [, , route = "/", name = "lab", ...waits] = process.argv;
const base = process.env.CT_URL ?? "http://localhost:5399";
const out = path.resolve(import.meta.dirname, "..", "..", "shots");
fs.mkdirSync(out, { recursive: true });
const sizes = (process.env.CT_SIZES ?? "1440x900,1920x1080").split(",").map((s) => s.split("x").map(Number));
const times = waits.length ? waits.map(Number) : [2500];
const browser = await chromium.launch({ channel: "chrome", headless: true });
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: process.env.CT_REDUCED ? "reduce" : "no-preference" });
  const logs = [];
  page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  await page.goto(base + route, { waitUntil: "networkidle" });
  let t0 = 0;
  for (const t of times) {
    await page.waitForTimeout(Math.max(0, t - t0));
    t0 = t;
    const file = path.join(out, `${name}-${w}x${h}-${t}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  }
  if (logs.length) console.log(logs.slice(0, 20).join("\n"));
  await page.close();
}
await browser.close();
