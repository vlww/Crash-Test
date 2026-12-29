// The site as a visitor gets it (signed out, a fresh browser): every page, every map and every
// team loads, both reports download, and no request fails and nothing errors in the console.
//   node scripts/live-check.mjs https://crash-test-cloud9.vercel.app
// CT_PROXY=http://127.0.0.1:8899 sends the browser through a proxy (see first-load.mjs)
import { chromium } from "playwright";

const base = (process.argv[2] ?? "http://localhost:5399").replace(/\/$/, "");
const b = await chromium.launch({ channel: "chrome", headless: true, ...(process.env.CT_PROXY ? { proxy: { server: process.env.CT_PROXY } } : {}) });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
const failed = [];
const errors = [];
const ok = [];
p.on("response", (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
p.on("requestfailed", (r) => !/ERR_ABORTED/.test(r.failure()?.errorText ?? "") && failed.push(`${r.failure()?.errorText} ${r.url()}`));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
p.on("pageerror", (e) => errors.push(e.message));
const say = (s) => {
  ok.push(s);
  console.log(`ok    ${s}`);
};

// signed out: the address opens the app itself, not a login page
const res = await p.goto(`${base}/`);
const title = await p.title();
if (res.status() !== 200 || title !== "Crash Test" || /vercel\.com\/login|sso/i.test(p.url())) throw new Error(`not the app: ${res.status()} ${p.url()} "${title}"`);
await p.waitForFunction(() => window.__lab?.team && !window.__lab.loading, null, { timeout: 60000 });
say(`opens signed out: ${p.url()}, "${title}"`);

// every map and every team, in the Lab
const maps = ["haven", "lotus", "pearl", "split", "ascent"];
let teams = 0;
for (const m of maps) {
  const ids = await p.evaluate(async (m) => {
    await window.__lab.setMapTeam(m, null);
    return window.__lab.map.teams.map((t) => t.id);
  }, m);
  for (const id of ids) {
    await p.evaluate(async ([m, id]) => window.__lab.setMapTeam(m, id), [m, id]);
    await p.waitForFunction((id) => window.__lab.team?.team === id && !window.__lab.loading, id, { timeout: 60000 });
    teams++;
  }
  say(`Lab, ${m}: all ${ids.length} teams load`);
  // what Scout and Black Box need for every team, fetched the way they fetch it
  const files = await p.evaluate(async ([m, ids]) => {
    const { dataUrl } = await window.__ctModules.load();
    const bb = await (await fetch(dataUrl(`${m}/blackbox/index.json`))).json();
    const paths = [...ids.flatMap((id) => [`${m}/teams/${id}.coach.json`, `${m}/teams/${id}.scout.json`]), ...bb.teams.map((t) => `${m}/blackbox/${t.id}.json`)];
    const bad = [];
    for (const path of paths) {
      const r = await fetch(dataUrl(path));
      if (!r.ok) bad.push(`${r.status} ${path}`);
      else await r.json();
    }
    return { n: paths.length, bad };
  }, [m, ids]);
  if (files.bad.length) failed.push(...files.bad);
  say(`Scout and Black Box, ${m}: ${files.n} team files load`);
}
say(`${teams} map and team pairs in all`);

// the pages, on every map
const pickMap = async (name) => {
  await p.click(".split-side .dd-btn[aria-label^='Map']");
  await p.click(`.map-choice:has-text("${name}")`);
  await p.waitForTimeout(2500);
};
for (const page of ["scout", "blackbox"]) {
  await p.goto(`${base}/#/${page}`);
  await p.waitForTimeout(3000);
  for (const m of maps) await pickMap(m[0].toUpperCase() + m.slice(1));
  say(`${page === "scout" ? "Scout" : "Black Box"} opens on all five maps`);
}
await p.goto(`${base}/#/how`);
await p.waitForTimeout(3000);
for (let k = 0; k < 11; k++) {
  await p.click(`.how2-dots button >> nth=${k}`);
  await p.waitForTimeout(700);
}
say("How It Works: every step");

// both reports
await p.goto(`${base}/#/lab`);
await p.waitForFunction(() => window.__lab?.team && !window.__lab.loading);
await p.evaluate(async () => {
  await window.__lab.setMapTeam("haven", "96");
  window.__lab.launch();
  window.__lab.skipFlight();
});
await p.waitForTimeout(1500);
const [crash] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), p.click('button:has-text("Get report")')]);
const crashPath = await crash.path();
say(`Crash Report downloads: ${crash.suggestedFilename()}`);
await p.goto(`${base}/#/scout`);
await p.waitForTimeout(3500);
// Scout's own button (the Lab stays mounted, hidden, with its own Get report)
const [scout] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), p.click('.scout-foot button:has-text("Get report")')]);
await scout.path();
say(`scouting report downloads: ${scout.suggestedFilename()}`);
void crashPath;

await b.close();
console.log(failed.length ? `FAILED REQUESTS (${failed.length}):\n  ${[...new Set(failed)].join("\n  ")}` : "no failed requests");
console.log(errors.length ? `CONSOLE ERRORS (${errors.length}):\n  ${[...new Set(errors)].join("\n  ")}` : "no console errors");
process.exit(failed.length || errors.length ? 1 : 0);
