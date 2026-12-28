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
  { name: "2-lotus-cloud9", size: [1359, 769], map: "Lotus", team: "Cloud9", route: "ways" },
  { name: "3-pearl-g2", size: [1440, 900], map: "Pearl", team: "search:G2" },
  { name: "4-haven-sentinels-cubby", size: [1920, 970], team: "Sentinels", route: "C Cubby" },
  { name: "5-pearl-thin", size: [1395, 760], map: "Pearl", team: "search:Uchihas", route: "ways-thin" },
  { name: "6-scout-lotus-sentinels-beat", size: [1359, 769], scout: { map: "Lotus", team: "Sentinels" } },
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
    if (r.scout) {
      // from Scout: their strongest setup, beaten in the Lab
      await p.click('.nav a:has-text("Scout")');
      await p.waitForTimeout(2500);
      await p.click('.split-side .dd-btn[aria-label^="Map"]');
      await p.click(`.map-choice:has-text("${r.scout.map}")`);
      await p.waitForTimeout(2000);
      await p.click('.split-side .dd-btn[aria-label^="Team"]');
      await p.fill(".dd-menu input", r.scout.team);
      await p.waitForTimeout(300);
      await p.click(`.dd-menu li:has-text("${r.scout.team}") >> nth=0`);
      await p.waitForTimeout(2500);
      await shot("scout");
      await p.click(".habit >> nth=0");
      await p.click('button:has-text("Beat this setup")');
      mark("beat this setup");
      await p.waitForFunction(() => window.__lab.search.phase === "done", null, { timeout: 120000 });
      await p.waitForTimeout(3500);
      mark("improved: " + (await p.textContent(".lab-h")) + " / " + (await p.textContent(".lab-line")));
      await shot("beat");
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 30000 }), p.click('button:has-text("Get report")')]);
      await dl.saveAs(path.join(out, `${r.name}.pdf`));
      mark("report");
      throw "done";
    }
    if (r.map) {
      await p.click('.lab-side .dd-btn[aria-label^="Map"]');
      await p.click(`.map-choice:has-text("${r.map}")`);
      await p.waitForTimeout(1500);
    }
    if (r.team) {
      await p.click('.lab-side .dd-btn[aria-label^="Team"]');
      if (r.team.startsWith("search:")) {
        await p.fill(".dd-menu input", r.team.slice(7));
        await p.waitForTimeout(300);
        await p.click(`.dd-menu li:has-text("${r.team.slice(7)}") >> nth=0`);
      } else await p.click(`.dd-menu li:has-text("${r.team}") >> nth=0`);
      await p.waitForTimeout(1500);
    }
    if (r.route === "ways-thin") {
      // too few rounds to rank the ways in: the menu says so and the choice is off
      await p.click('.lab-side .dd-btn[aria-label^="Route"]');
      const off = await p.getAttribute('.dd-list li:has-text("Find the best way in")', "aria-disabled");
      const hint = await p.textContent('.dd-list li:has-text("Find the best way in")');
      mark(`ways: ${hint.trim()} (${off === "true" ? "off" : "on"})`);
      if (off !== "true") problems.push(`${r.name}: Find the best way in is offered on a thin team`);
      await p.keyboard.press("Escape");
      await p.mouse.click(5, 300);
    } else if (r.route === "ways") {
      await p.click('.lab-side .dd-btn[aria-label^="Route"]');
      await p.click('.dd-list li:has-text("Find the best way in")');
      await p.waitForSelector(".way", { timeout: 60000 });
      mark("ways shown");
      await shot("ways");
      await p.click(".way >> nth=0");
      await p.waitForTimeout(600);
    } else if (r.route) {
      await p.click('.lab-side .dd-btn[aria-label^="Route"]');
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
    if (!/(to|Still)\s+\d+%/.test(after)) problems.push(`${r.name}: no before/after line after placing a smoke`);
    await shot("smoke");
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 30000 }), p.click('button:has-text("Get report")')]);
    const f = path.join(out, `${r.name}.pdf`);
    await dl.saveAs(f);
    mark(`report ${fs.statSync(f).size} bytes`);
    const text = await p.evaluate(() => document.body.innerText);
    const bad = text.match(/\b(NaN|undefined|Infinity|null)\b/g);
    if (bad) problems.push(`${r.name}: visible ${bad.join(", ")}`);
  } catch (e) {
    if (e !== "done") {
      problems.push(`${r.name}: ${String(e.message).split("\n")[0]}`);
      await shot("error");
    }
  }
  if (errs.length) problems.push(`${r.name}: errors ${[...new Set(errs)].slice(0, 3).join(" | ")}`);
  console.log(`${r.name} (${r.size.join("x")})\n  ${log.join("\n  ")}`);
  await ctx.close();
}
console.log(problems.length ? problems.join("\n") : "no problems");
await browser.close();
