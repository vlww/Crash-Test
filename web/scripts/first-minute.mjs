// The first minute as a new visitor, five times, with real clicks only (no store calls):
// open, pick map/route/team in the sentence, Launch, Improve, place a smoke where you click,
// get the report. Each run starts with empty storage. Reports errors, timings and odd text,
// and saves screenshots to ../shots/first/.   node scripts/first-minute.mjs
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.env.CT_URL ?? "http://localhost:5399";
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "first");
fs.mkdirSync(out, { recursive: true });
const runs = [
  { name: "1-default", size: [1512, 827] },
  { name: "2-c-cubby-g2", size: [1440, 760], route: "C Cubby" },
  { name: "3-lotus-sentinels", size: [1920, 970], map: "Lotus", team: "Sentinels" },
  { name: "4-pearl-thin", size: [1395, 760], map: "Pearl", team: "search:Uchihas", route: "ways" },
  { name: "5-haven-cloud9-sewer", size: [2560, 1300], team: "Cloud9", route: "A Sewer" },
];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const problems = [];
for (const r of runs) {
  const ctx = await browser.newContext({ viewport: { width: r.size[0], height: r.size[1] }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon/.test(m.text()) && errs.push(m.text()));
  const t0 = Date.now();
  const log = [];
  const mark = (what) => log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`);
  const shot = (n) => p.screenshot({ path: path.join(out, `${r.name}-${n}.png`) });
  const idle = () => p.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase), null, { timeout: 90000 });
  try {
    await p.goto(base + "/");
    await p.waitForSelector(".btn.launch", { timeout: 20000 });
    mark("Launch button visible");
    if (r.map) {
      await p.click('.lab-side .dd-btn[aria-label="Map"]');
      await p.click(`.map-choice:has-text("${r.map}")`);
      await p.waitForTimeout(1500);
    }
    if (r.team) {
      await p.click('.lab-side .dd-btn[aria-label="Team"]');
      if (r.team.startsWith("search:")) {
        await p.fill(".dd-menu input", r.team.slice(7));
        await p.waitForTimeout(300);
        await p.click(`.dd-menu li:has-text("${r.team.slice(7)}") >> nth=0`);
      } else await p.click(`.dd-menu li:has-text("${r.team}") >> nth=0`);
      await p.waitForTimeout(1500);
    }
    if (r.route === "ways") {
      await p.click('.lab-side .dd-btn[aria-label="Route"]');
      await p.click('.dd-list li:has-text("Find the best way in")');
      await p.waitForSelector(".way", { timeout: 60000 });
      mark("ways shown");
      await shot("ways");
      await p.click(".way >> nth=0");
      await p.waitForTimeout(600);
    } else if (r.route) {
      await p.click('.lab-side .dd-btn[aria-label="Route"]');
      await p.click(`.dd-list li:has-text("${r.route}") >> nth=0`);
      await p.waitForTimeout(600);
    }
    await shot("before");
    await p.click(".btn.launch");
    mark("launched");
    await p.waitForTimeout(2500);
    await shot("flying");
    await idle();
    mark("result");
    await p.waitForTimeout(500);
    await shot("result");
    await p.click('button:has-text("Improve this attack")');
    await idle();
    await p.waitForTimeout(3000);
    mark("improved: " + (await p.textContent(".lab-h")));
    await shot("improved");
    // a smoke where I click: the usual spot if there is one, else the middle of the map
    await p.click('.tool:has-text("Smoke")');
    const at = await p.evaluate(() => {
      const c = document.querySelector("canvas.stage").getBoundingClientRect();
      return { x: c.left + c.width * 0.33, y: c.top + c.height * 0.45 };
    });
    await p.mouse.click(at.x, at.y);
    await p.waitForTimeout(2600);
    const after = await p.evaluate(() => document.querySelector(".lab-result")?.innerText ?? "");
    mark("after smoke: " + after.replace(/\s+/g, " ").slice(0, 120));
    if (!/to\s+\d+%/.test(after)) problems.push(`${r.name}: no before/after line after placing a smoke`);
    await shot("smoke");
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 30000 }), p.click('button:has-text("Get report")')]);
    const f = path.join(out, `${r.name}.pdf`);
    await dl.saveAs(f);
    mark(`report ${fs.statSync(f).size} bytes`);
    const text = await p.evaluate(() => document.body.innerText);
    const bad = text.match(/\b(NaN|undefined|Infinity|null)\b/g);
    if (bad) problems.push(`${r.name}: visible ${bad.join(", ")}`);
  } catch (e) {
    problems.push(`${r.name}: ${String(e.message).split("\n")[0]}`);
    await shot("error");
  }
  if (errs.length) problems.push(`${r.name}: errors ${[...new Set(errs)].slice(0, 3).join(" | ")}`);
  console.log(`${r.name} (${r.size.join("x")})\n  ${log.join("\n  ")}`);
  await ctx.close();
}
console.log(problems.length ? problems.join("\n") : "no problems");
await browser.close();
