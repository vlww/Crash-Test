// Builds Crash Reports for many plans, and scouting reports for many teams, in the running app;
// saves them to ../shots/report/, renders each to PNG (macOS sips), and fails if any two pieces of
// text overlap or leave the margins.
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
  const big = [...j.teams].sort((a, b) => b.rounds - a.rounds)[0];
  return { longName: longName.id, longEvent: longEvent.id, thin: thin.id, big: big.id };
}
const X = Object.fromEntries(["haven", "lotus", "pearl", "split", "ascent"].map((m) => [m, extremes(m)]));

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
  ["haven-filters", { map: "haven", team: "96", filters: { pick: { side: "d", recent: true, buy: "full", players: [], agents: [], comp: null, patches: [], weapons: ["operator"], abilities: [] } } }],
  ["haven-setup-improved", { map: "haven", team: "96", setup: true, improve: true }],
  ["haven-thin", { map: "haven", team: X.haven.thin }],
  ["lotus-improved", { map: "lotus", team: "79", improve: true }],
  ["lotus-long-name", { map: "lotus", team: X.lotus.longName, five: true, smokes: 2 }],
  ["lotus-long-event", { map: "lotus", team: X.lotus.longEvent, smokes: 1 }],
  ["pearl-improved", { map: "pearl", team: X.pearl.longEvent, improve: true }],
  ["split-improved", { map: "split", team: X.split.big, improve: true }],
  ["split-long-name", { map: "split", team: X.split.longName, five: true, smokes: 2 }],
  ["ascent-improved", { map: "ascent", team: X.ascent.big, improve: true }],
  ["ascent-thin", { map: "ascent", team: X.ascent.thin, smokes: 1 }],
  ["pearl-five-smokes-filters", { map: "pearl", team: X.pearl.longName, five: true, smokes: 2, filters: { pick: { side: "d", recent: true, players: [], agents: [], comp: null, patches: [], weapons: [], abilities: [] } } }],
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
    if (s.setup) {
      // their Razorvine at C Window as an area, placed before the round in every round (a worst case)
      const c = L.map.callouts.find((q) => q.name === "C Window");
      L.traps = [{ id: "setup", label: "Vyse Razorvine at C Window", x: c.x, y: c.y, r: 700, up: new Float32Array(L.team.rounds.length).fill(-10) }];
      L.setup = { label: "Vyse Razorvine at C Window", k: 59, n: 130, place: "C Window" };
      L.loadPreset(L.map.presets.find((p) => p.site === "C") ?? L.map.presets[0]);
    }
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
// ---- scouting reports
const scouts = [
  ["scout-haven-g2", { map: "haven", team: "96", ways: true }],
  ["scout-haven-c9gc", { map: "haven", team: "3429", ways: true }],
  ["scout-lotus-sentinels", { map: "lotus", team: "1079", ways: true }],
  ["scout-haven-g2-attack", { map: "haven", team: "96", side: "a" }],
  ["scout-haven-g2-filters", { map: "haven", team: "96", pick: { recent: true, weapons: ["operator"] } }],
  ["scout-haven-long-name", { map: "haven", team: X.haven.longName }],
  ["scout-lotus-long-event", { map: "lotus", team: X.lotus.longEvent }],
  ["scout-pearl-thin", { map: "pearl", team: X.pearl.thin }],
  ["scout-split-most-rounds", { map: "split", team: X.split.big, ways: true }],
  ["scout-ascent-most-rounds", { map: "ascent", team: X.ascent.big, ways: true }],
  ["scout-ascent-long-event", { map: "ascent", team: X.ascent.longEvent, side: "a" }],
].filter(([n]) => !only || n.includes(only));
for (const [name, s] of scouts) {
  const res = await page.evaluate(async (s) => {
    try {
      const M = await import("/src/coach/model.ts");
      const R = await import("/src/report/scoutReport.ts");
      const { loadMapCached } = await import("/src/engine/load.ts");
      const map = await loadMapCached(s.map);
      const coach = await M.loadCoach(s.map, s.team);
      const casts = (await (await fetch(`/data/${s.map}/teams/${s.team}.scout.json`)).json()).abilities;
      const league = await (await fetch("/data/league.json")).json();
      const pick = { ...M.NO_PICK, side: s.side ?? "d", ...(s.pick ?? {}) };
      const rs = M.pickRounds(coach, pick);
      const habits = M.habits(coach, casts, rs, league.maps[s.map].sites ?? [], 5);
      const op = M.opProfile(coach, rs);
      const watch = M.roundsToWatch(coach, casts, rs, habits, op);
      const saved = M.timeSaved(coach, rs, watch);
      const info = map.teams.find((t) => t.id === s.team);
      const r = await R.buildScoutReport({ map, mapName: s.map, teamId: s.team, teamName: info.name, coach, casts, rs, pick, habits, op, watch, saved, league: league.maps[s.map], ...(s.ways ? {} : { ways: null }) });
      let bin = "";
      for (let i = 0; i < r.bytes.length; i++) bin += String.fromCharCode(r.bytes[i]);
      return { ok: true, data: btoa(bin), problems: r.problems, pages: r.pages, team: info.name };
    } catch (e) {
      return { ok: false, err: String(e?.message) + " " + String(e?.stack).slice(0, 600) };
    }
  }, s);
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
    console.log(`✗ ${name} (${res.team}, ${res.pages} page${res.pages > 1 ? "s" : ""}): ${res.problems.length} problems`);
    for (const p of res.problems.slice(0, 6)) console.log(`    ${p}`);
  } else console.log(`✓ ${name} (${res.team}, ${res.pages} page${res.pages > 1 ? "s" : ""})`);
}

console.log(problems ? `${problems} problems` : "no overlaps in any report");
await browser.close();
process.exit(problems ? 1 : 0);
