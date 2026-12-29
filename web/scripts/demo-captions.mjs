// Plays ?demo=1 at 1440x900 and, a moment after every caption appears, takes a screenshot and
// checks the caption: one line, nothing cut off, and not over any button, link, panel or the report.
// Also shoots the report's close-ups. Shots go to shots/captions/.
// node scripts/demo-captions.mjs   (needs the app running; exits 1 on any problem)
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "captions");
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(base + "/?demo=1", { waitUntil: "networkidle" });
const t0 = Date.now();
const problems = [];
let last = null;
let n = 0;
let reportShots = 0;

const check = () =>
  page.evaluate(() => {
    const cap = document.querySelector(".demo-caption > span");
    if (!cap) return null;
    const c = cap.getBoundingClientRect();
    const out = { text: cap.textContent, oneLine: cap.scrollWidth <= cap.clientWidth + 1 && c.height < 48, inside: c.left >= 0 && c.right <= innerWidth && c.top >= 0, hits: [] };
    const sel = "button, a, input, [role=button], .split-side > *, .lab-panel, .tool-panel, .fp-panel, .places, .how2-slide.on > *, .demo-pdf iframe, .replay-bar, .replay-clock";
    for (const e of document.querySelectorAll(sel)) {
      if (e.closest(".demo-caption")) continue;
      const r = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      if (!r.width || !r.height || st.visibility === "hidden" || st.opacity === "0" || e.closest("[inert]") || e.closest("[hidden]")) continue;
      if (r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom) out.hits.push(`${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} "${(e.textContent || "").trim().slice(0, 30)}"`);
    }
    return out;
  });

while (Date.now() - t0 < 152000) {
  await page.waitForTimeout(250);
  const now = await page.evaluate(() => document.querySelector(".demo-caption > span")?.textContent ?? "");
  // the report's close-ups: whole page, headline, map, before and after
  const pdf = await page.evaluate(() => document.querySelectorAll(".demo-pdf iframe").length);
  if (pdf && reportShots < 4) {
    await page.waitForTimeout(reportShots === 0 ? 1800 : 2600);
    const f = path.join(out, `report-${reportShots + 1}.png`);
    await page.screenshot({ path: f });
    console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s  report view ${reportShots + 1}`);
    reportShots++;
  }
  if (now === last) continue;
  last = now;
  if (!now) continue;
  await page.waitForTimeout(1200);
  const r = await check();
  if (!r) continue;
  n++;
  const f = path.join(out, `caption-${String(n).padStart(2, "0")}.png`);
  await page.screenshot({ path: f });
  const bad = [!r.oneLine && "not one line", !r.inside && "outside the window", r.hits.length && `covers ${r.hits.join(", ")}`].filter(Boolean);
  console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s  ${bad.length ? "FAIL" : "ok  "}  "${r.text}"${bad.length ? `: ${bad.join("; ")}` : ""}`);
  if (bad.length) problems.push(r.text);
}
await browser.close();
if (errors.length) console.log("page errors:", errors);
console.log(problems.length || errors.length ? `${problems.length} captions with problems` : `${n} captions, each on one line, covering nothing; ${reportShots} report views`);
process.exit(problems.length || errors.length ? 1 : 0);
