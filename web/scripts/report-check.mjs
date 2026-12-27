// Builds Crash Reports for many plans in the running app, saves them to ../shots/report/, renders
// each to PNG (macOS sips), and fails if any two pieces of text overlap or leave the margins.
//   node scripts/report-check.mjs [only]
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const only = process.argv[2] ?? "";
const base = process.env.CT_URL ?? "http://localhost:5199";
const build = path.resolve(import.meta.dirname, "..", "..", "data", "build");
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "report");
fs.mkdirSync(out, { recursive: true });

// teams with the longest names and the longest event names, from the built files
function extremes(map) {
  const j = JSON.parse(fs.readFileSync(path.join(build, map, "map.json"), "utf8"));
  const longName = [...j.teams].sort((a, b) => b.name.length - a.name.length)[0];
  let longEvent = j.teams[0];
  let best = 0;
  for (const t of j.teams) {
    const meta = JSON.parse(fs.readFileSync(path.join(build, map, "teams", `${t.id}.json`), "utf8"));
    const L = Math.max(...meta.rounds.map((r) => r.event.length));
    if (L > best) {
      best = L;
      longEvent = t;
    }
  }
  const thin = [...j.teams].sort((a, b) => a.rounds - b.rounds)[0];
  return { longName: longName.id, longEvent: longEvent.id, thin: thin.id };
}
const X = { haven: extremes("haven"), lotus: extremes("lotus"), pearl: extremes("pearl") };

const scenarios = [
  ["haven-default", { map: "haven", team: "96" }],
  ["haven-improved", { map: "haven", team: "96", improve: true }],
  ["haven-improved-mine", { map: "haven", team: "96", improve: true, mine: true }],
  ["haven-c-cubby-improved", { map: "haven", team: "96", preset: 1, improve: true }],
  ["haven-long-name", { map: "haven", team: X.haven.longName }],
  ["haven-long-event", { map: "haven", team: X.haven.longEvent, improve: true }],
  ["haven-zero", { map: "haven", team: "96", share: 0 }],
  ["haven-hundred", { map: "haven", team: "96", share: 1 }],
  ["haven-half", { map: "haven", team: "96", share: 0.496 }],
  ["haven-five", { map: "haven", team: "96", five: true }],
  ["haven-two-smokes", { map: "haven", team: "96", smokes: 2 }],
  ["haven-filters", { map: "haven", team: "96", filters: { recentOnly: true, operatorOnly: true } }],
  ["haven-thin", { map: "haven", team: X.haven.thin }],
  ["lotus-improved", { map: "lotus", team: "79", improve: true }],
  ["lotus-long-name", { map: "lotus", team: X.lotus.longName, five: true, smokes: 2 }],
  ["lotus-long-event", { map: "lotus", team: X.lotus.longEvent, smokes: 1 }],
  ["pearl-improved", { map: "pearl", team: X.pearl.longEvent, improve: true }],
  ["pearl-five-smokes-filters", { map: "pearl", team: X.pearl.longName, five: true, smokes: 2, filters: { recentOnly: true } }],
].filter(([n]) => !only || n.includes(only));

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1512, height: 827 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/#/lab", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__lab?.map && window.__lab.team);
const idle = () => page.waitForFunction(() => window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase), null, { timeout: 90000 });

let problems = 0;
for (const [name, s] of scenarios) {
  await page.evaluate(async (s) => {
    const L = window.__lab;
    await L.send({ map: s.map, team: s.team, launch: false, filters: s.filters });
    if (s.five && L.map.teamPresets?.length) L.loadTeamPreset(L.map.teamPresets[0]);
    else if (s.preset) L.loadPreset(L.map.presets[s.preset]);
    if (s.smokes) {
      const p = L.plan.timed;
      for (let i = 0; i < s.smokes; i++) {
        const k = Math.floor(p.steps * (0.35 + 0.3 * i));
        L.addSmoke(p.pos[2 * k] + 300, p.pos[2 * k + 1] + 300);
      }
    }
    L.launch();
  }, s);
  await page.waitForTimeout(800);
  await idle();
  if (s.improve) {
    await page.evaluate(() => window.__lab.improve());
    await page.waitForTimeout(800);
    await idle();
    if (s.mine) await page.evaluate(() => window.__lab.useOriginal());
  }
  const res = await page.evaluate(async (share) => {
    const L = window.__lab;
    let saved = null;
    if (share !== undefined && L.progress) {
      saved = L.progress.share;
      L.progress.share = share;
    }
    try {
      const m = await import("/src/report/report.ts");
      const r = await m.buildReport(L);
      let bin = "";
      for (let i = 0; i < r.bytes.length; i++) bin += String.fromCharCode(r.bytes[i]);
      return { ok: true, data: btoa(bin), problems: r.problems, title: L.routeTitle, team: L.map.teams.find((t) => t.id === L.teamId)?.name };
    } catch (e) {
      return { ok: false, err: String(e?.message) + " " + String(e?.stack).slice(0, 600) };
    } finally {
      if (saved !== null) L.progress.share = saved;
    }
  }, s.share);
  if (!res.ok) {
    console.log(`✗ ${name}: ${res.err}`);
    problems++;
    continue;
  }
  const pdf = path.join(out, `${name}.pdf`);
  fs.writeFileSync(pdf, Buffer.from(res.data, "base64"));
  execFileSync("sips", ["-s", "format", "png", "-Z", "1600", pdf, "--out", pdf.replace(/\.pdf$/, ".png")], { stdio: "ignore" });
  if (res.problems.length) {
    problems += res.problems.length;
    console.log(`✗ ${name} (${res.team}): ${res.problems.length} problems`);
    for (const p of res.problems.slice(0, 6)) console.log(`    ${p}`);
  } else console.log(`✓ ${name} (${res.team})`);
}
console.log(problems ? `${problems} problems` : "no overlaps in any report");
await browser.close();
process.exit(problems ? 1 : 0);
