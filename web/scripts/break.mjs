// Tries to break the app: every map, the thinnest and biggest teams, odd routes and smokes,
// resizing mid-flight, keyboard-only use and reduced motion. Reports page errors and any
// visible NaN / undefined / Infinity / null. node scripts/break.mjs
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "break");
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const problems = [];
const note = (what, msg) => {
  problems.push(`${what}: ${msg}`);
  console.log(`  ✗ ${what}: ${msg}`);
};

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1512, height: 827 }, ...opts });
  const p = await ctx.newPage();
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && p.errors.push(m.text()));
  return p;
}
async function check(p, what) {
  const bad = await p.evaluate(() => {
    const t = document.body.innerText;
    return (t.match(/\b(NaN|undefined|Infinity|null)\b|-?\d+%{2}/g) ?? []).slice(0, 3);
  });
  if (bad.length) note(what, `visible text has ${bad.join(", ")}`);
  if (p.errors.length) note(what, `errors: ${[...new Set(p.errors)].slice(0, 3).join(" | ")}`);
  p.errors.length = 0;
  await p.screenshot({ path: path.join(out, `${what.replace(/[^a-z0-9]+/gi, "-")}.png`) });
}
const waitIdle = (p, ms = 30000) => p.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && window.__lab.search.phase !== "running" && window.__lab.search.phase !== "animating", null, { timeout: ms });

// 1. every map, thinnest and biggest team
{
  const p = await newPage();
  await p.goto(base + "/#/lab");
  await p.waitForFunction(() => window.__lab?.map);
  for (const map of ["haven", "lotus", "pearl"]) {
    const teams = await p.evaluate(async (m) => {
      const r = await fetch(`/data/${m}/map.json`).then((x) => x.json());
      const t = [...r.teams].sort((a, b) => a.rounds - b.rounds);
      return [t[0], t[t.length - 1]].map((x) => ({ id: x.id, name: x.name, rounds: x.rounds }));
    }, map);
    for (const t of teams) {
      const what = `${map} vs ${t.name} (${t.rounds} rounds)`;
      console.log(what);
      await p.evaluate(({ m, id }) => window.__lab.send({ map: m, team: id, launch: true }), { m: map, id: t.id });
      await p.waitForTimeout(1500);
      await waitIdle(p);
      await p.waitForTimeout(800);
      await check(p, what);
      // and improve on the thin one
      if (t === teams[0]) {
        await p.evaluate(() => window.__lab.improve());
        await p.waitForTimeout(1000);
        await waitIdle(p, 60000);
        await p.waitForTimeout(800);
        await check(p, `${what} improved`);
      }
    }
  }
  // 2. odd routes
  const odd = {
    "route off the map": { leave: 0, points: [{ x: 1e6, y: 1e6, hold: 0 }, { x: -1e6, y: 5e5, hold: 0 }] },
    "route of one repeated point": { leave: 0, points: [{ x: 0, y: 0, hold: 0 }, { x: 0, y: 0, hold: 0 }] },
    "route with a 90 s hold and late leave": null,
  };
  await p.evaluate(() => window.__lab.send({ map: "haven", team: "96", launch: false }));
  await p.waitForTimeout(1500);
  for (const [what, route] of Object.entries(odd)) {
    console.log(what);
    await p.evaluate((r) => {
      const L = window.__lab;
      if (r) L.setRoute(r);
      else {
        L.setLeave(60);
        L.setHold(1, 90);
      }
      L.launch();
    }, route);
    await p.waitForTimeout(1500);
    await waitIdle(p).catch(() => note(what, "never finished"));
    await p.waitForTimeout(600);
    await check(p, what);
  }
  // 3. odd smokes: twenty smokes, one far off the map, then remove them all
  console.log("odd smokes");
  await p.evaluate(() => {
    const L = window.__lab;
    L.loadPreset(L.map.presets[0]);
    const c = L.map.sites[0].center;
    for (let i = 0; i < 20; i++) L.addSmoke(c[0] + i * 120, c[1] - i * 80);
    L.addSmoke(9e6, 9e6);
    L.launch();
  });
  await p.waitForTimeout(1500);
  await waitIdle(p);
  await check(p, "twenty smokes and one off the map");
  await p.evaluate(() => {
    const L = window.__lab;
    while (L.smokes.length) L.removeSmoke(0);
    L.launch();
  });
  await p.waitForTimeout(1500);
  await waitIdle(p);
  await check(p, "smokes removed");
  // 4. resizing mid-flight
  console.log("resizing mid-flight");
  await p.evaluate(() => window.__lab.launch());
  for (const [w, h] of [[900, 700], [2560, 1300], [1395, 760], [1512, 827]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(500);
  }
  await waitIdle(p);
  await check(p, "resized mid-flight");
  // every page at a narrow width
  for (const page of ["blackbox", "scout", "how"]) {
    await p.setViewportSize({ width: 900, height: 700 });
    await p.goto(`${base}/#/${page}`);
    await p.waitForTimeout(2500);
    await check(p, `${page} at 900x700`);
  }
  await p.context().close();
}

// 5. keyboard only: open each dropdown, pick with the arrows, then Launch
{
  console.log("keyboard only");
  const p = await newPage();
  await p.goto(base + "/#/lab");
  await p.waitForFunction(() => window.__lab?.map && document.querySelector(".lab-side .dd-btn"));
  await p.evaluate(() => localStorage.clear());
  const visited = [];
  for (let i = 0; i < 12; i++) {
    await p.keyboard.press("Tab");
    visited.push(await p.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 20)));
  }
  console.log("  tab order:", visited.join(" > "));
  // focus the team dropdown, open it, pick the second team, then launch
  await p.focus('.lab-side .dd-btn[aria-label="Team"]');
  await p.keyboard.press("Enter");
  await p.waitForTimeout(300);
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(1500);
  const team = await p.evaluate(() => window.__lab.map.teams.find((t) => t.id === window.__lab.teamId)?.name);
  console.log("  picked", team);
  await p.focus(".btn.launch");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(1000);
  await waitIdle(p);
  const done = await p.evaluate(() => window.__lab.playback.mode);
  if (done === "idle") note("keyboard only", "Enter on Launch did nothing");
  const focusVisible = await p.evaluate(() => {
    const el = document.activeElement;
    return el ? getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).boxShadow.slice(0, 30) : "none";
  });
  console.log("  focus style after launch:", focusVisible);
  await check(p, "keyboard only");
  await p.context().close();
}

// 6. reduced motion
{
  console.log("reduced motion");
  const p = await newPage({ reducedMotion: "reduce" });
  await p.goto(base + "/#/lab");
  await p.waitForFunction(() => window.__lab?.map);
  await p.evaluate(() => window.__lab.launch());
  await p.waitForTimeout(1500);
  await waitIdle(p);
  await check(p, "reduced motion lab");
  await p.evaluate(() => window.__lab.improve());
  await p.waitForTimeout(1500);
  await waitIdle(p, 60000);
  await check(p, "reduced motion improve");
  await p.goto(base + "/#/how");
  await p.waitForTimeout(2000);
  await p.evaluate(() => document.querySelector(".how2-scroll").scrollTo(0, document.querySelector(".how2-scroll").clientHeight * 6));
  await p.waitForTimeout(1500);
  await check(p, "reduced motion how");
  await p.context().close();
}

console.log(problems.length ? `${problems.length} problems` : "no problems");
await browser.close();
