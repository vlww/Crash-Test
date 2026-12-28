// Screenshots of the ?demo=1 sequence at given seconds: node scripts/demo-shots.mjs 6 33 46
import { chromium } from "playwright";
import path from "node:path";
const times = process.argv.slice(2).map(Number);
const base = process.env.CT_URL ?? "http://localhost:5399";
const out = path.resolve(import.meta.dirname, "..", "..", "shots");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
page.on("download", (d) => console.log("download", d.suggestedFilename()));
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/?demo=1", { waitUntil: "networkidle" });
const t0 = Date.now();
for (const t of times) {
  const wait = t * 1000 - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  const f = path.join(out, `demo-${t}.png`);
  await page.screenshot({ path: f });
  console.log(f);
}
await browser.close();
