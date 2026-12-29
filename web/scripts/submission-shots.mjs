// The submission's screenshots: the best moments at 3:2 (1500x1000, 2x), saved as JPEG to
// docs/submission/img/. Only the app's page is captured.   node scripts/submission-shots.mjs
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "docs", "submission", "img");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 });
p.on("pageerror", (e) => console.log("pageerror", e.message));
const shot = async (name) => {
  await p.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 84 });
  console.log("saved", name);
};
const pickTeam = async (q) => {
  await p.click(".split-side .dd-btn >> nth=0");
  await p.keyboard.type(q);
  await p.keyboard.press("Enter");
  await p.waitForTimeout(2500);
};

// 1. the Lab after Launch
await p.goto(`${base}/#/lab`);
await p.waitForFunction(() => window.__lab?.map && window.__lab.team && !window.__lab.loading);
await p.waitForTimeout(1500);
await p.evaluate(() => window.__lab.launch());
await p.waitForFunction(() => window.__lab.playback.mode === "done", null, { timeout: 60000 });
await p.waitForTimeout(800);
await shot("1-lab-launch");

// 2-4. Scout: habits, Operator, rounds to watch
await p.goto(`${base}/#/scout`);
await p.waitForTimeout(3000);
await pickTeam("G2");
const labels = await p.$$eval(".habit .habit-label", (els) => els.map((e) => e.textContent));
const razor = Math.max(0, labels.findIndex((l) => l.includes("Razorvine")));
await p.click(`.habit >> nth=${razor}`);
await p.waitForTimeout(600);
await shot("2-scout-habits");
await p.click(".view-btn >> nth=1");
await p.waitForTimeout(500);
await p.click(".op-where button >> nth=1");
await p.waitForTimeout(800);
await shot("3-scout-operator");
await p.click(".view-btn >> nth=2");
await p.waitForTimeout(6500);
await shot("4-scout-watch");

// 5. Beat this setup, improved
await p.click(".view-btn >> nth=0");
await p.waitForTimeout(400);
if ((await p.getAttribute(`.habit >> nth=${razor}`, "aria-pressed")) !== "true") await p.click(`.habit >> nth=${razor}`);
await p.click("text=Beat this setup");
await p.waitForFunction(() => window.__lab.search.phase === "done", null, { timeout: 120000 });
await p.waitForTimeout(4000);
await shot("5-lab-beat-setup");

// the two reports from this real flow, as PNG pages (macOS sips), for the last image
const pdfs = await p.evaluate(async () => {
  const enc = (bytes) => {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  };
  const L = window.__lab;
  // the app's own report modules (they load in a build as well as on the dev server)
  const crash = await (await window.__ctModules.report()).buildReport(L);
  const M = await window.__ctModules.coach();
  const R = await window.__ctModules.scoutReport();
  const coach = await M.loadCoach(L.mapName, L.teamId);
  const casts = (await (await fetch(`/data/${L.mapName}/teams/${L.teamId}.scout.json`)).json()).abilities;
  const league = await (await fetch("/data/league.json")).json();
  const rs = M.pickRounds(coach, M.NO_PICK);
  const habits = M.habits(coach, casts, rs, league.maps[L.mapName].sites ?? [], 5);
  const op = M.opProfile(coach, rs);
  const watch = M.roundsToWatch(coach, casts, rs, habits, op);
  const info = L.map.teams.find((t) => t.id === L.teamId);
  const scout = await R.buildScoutReport({ map: L.map, mapName: L.mapName, teamId: L.teamId, teamName: info.name, coach, casts, rs, pick: M.NO_PICK, habits, op, watch, saved: M.timeSaved(coach, rs, watch), league: league.maps[L.mapName] });
  return [enc(crash.bytes), enc(scout.bytes)];
});
const tmp = path.resolve(import.meta.dirname, "..", "..", "shots", "submission");
fs.mkdirSync(tmp, { recursive: true });
const pngs = pdfs.map((b64, i) => {
  const pdf = path.join(tmp, `report-${i}.pdf`);
  fs.writeFileSync(pdf, Buffer.from(b64, "base64"));
  execFileSync("sips", ["-s", "format", "png", "-Z", "2000", pdf, "--out", pdf.replace(/\.pdf$/, ".png")], { stdio: "ignore" });
  return `data:image/png;base64,${fs.readFileSync(pdf.replace(/\.pdf$/, ".png")).toString("base64")}`;
});

// 6. How It Works: the fights glowing into the map
await p.goto(`${base}/#/how`);
await p.waitForTimeout(3000);
await p.click(".how2-dots button >> nth=3");
await p.waitForTimeout(2200);
await shot("6-how-it-works");

// 7. Black Box
await p.goto(`${base}/#/blackbox`);
await p.waitForTimeout(3500);
await p.click(".places button >> nth=0");
await p.waitForTimeout(1200);
await shot("7-black-box");

// 8. both reports side by side on the sky
await p.setContent(`<body style="margin:0;height:1000px;display:flex;gap:56px;align-items:center;justify-content:center;background:linear-gradient(#2270d8,#78b6f6)">${pngs.map((u) => `<img src="${u}" style="height:900px;box-shadow:12px 12px 0 #14326e">`).join("")}</body>`);
await p.waitForTimeout(500);
await shot("8-reports");
await b.close();
