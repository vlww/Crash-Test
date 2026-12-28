// Copy link, in a real browser with the data: change the map, team, route, timing, teammates,
// smokes and filters, press Copy link, open the copied link in a fresh browser (no shared state)
// and check every part came back. Then broken links: garbage, a plan off the map, a missing team.
// node scripts/share-link.mjs [map]   (needs the app running; exits 1 on any failure)
import { chromium } from "playwright";
const base = process.env.CT_URL ?? "http://localhost:5199";
const MAP = process.argv[2] ?? "lotus";
const b = await chromium.launch({ channel: "chrome", headless: true });
const fails = [];
const ok = (cond, what) => {
  console.log(`${cond ? "ok  " : "FAIL"}  ${what}`);
  if (!cond) fails.push(what);
};

async function fresh() {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, errors };
}
const ready = (p) => p.waitForFunction(() => window.__lab?.map && window.__lab?.team && !window.__lab?.loading, null, { timeout: 60000 });
const state = (p) =>
  p.evaluate(() => {
    const s = window.__lab;
    return {
      map: s.mapName,
      team: s.teamId,
      active: s.active,
      plans: s.plans.map((pl) => ({ label: pl.label ?? null, leave: pl.route.leave, points: pl.route.points.map((q) => [q.x, q.y, q.hold]) })),
      smokes: s.smokes.map((m) => [m.x, m.y, m.t0, m.t1]),
      filters: s.filters,
    };
  });

// 1. make a plan that differs from the default in every way a link carries
const A = await fresh();
await A.p.goto(base + "/#/lab");
await ready(A.p);
await A.p.evaluate(async (map) => {
  const s = window.__lab;
  const team = [...(await (await fetch(`/data/${map}/map.json`)).json()).teams].sort((a, b) => b.rounds - a.rounds)[1].id;
  await s.setMapTeam(map, team);
}, MAP);
await ready(A.p);
await A.p.waitForTimeout(500);
await A.p.evaluate(() => {
  const s = window.__lab;
  const w = s.walker;
  // the route: move its second point to the nearest walkable spot 6 m away
  const q = s.plan.route.points[1];
  const [x, y] = w.snap(q.x + 600, q.y);
  s.movePoint(1, x, y);
  s.commitEdit();
  // timing: leave later, hold at that point
  s.setLeave(6.5);
  s.setHold(1, 2.5);
  // teammates: a second player, then select them and change their timing too
  s.addPlayer();
  s.setActive(1);
  s.setLeave(3);
  // smokes: two, on the first player's path
  const p0 = s.plans[0].route.points;
  const a = w.snap(p0[1].x, p0[1].y);
  const c = w.snap(p0[p0.length - 1].x, p0[p0.length - 1].y);
  s.addSmoke(a[0], a[1]);
  s.addSmoke(c[0], c[1]);
  // filters: their last 6 months, full buys, Vandal rounds only
  s.setFilters({ pick: { ...s.filters.pick, recent: true, buy: "full", weapons: ["vandal"] } });
});
await A.p.waitForTimeout(600);
const before = await state(A.p);
ok(before.plans.length === 2 && before.smokes.length === 2 && before.filters.pick.buy === "full", `plan built on ${MAP}: 2 players, 2 smokes, filters set`);

// 2. launch (Copy link sits with the result), then the real button and the real clipboard
await A.p.evaluate(() => {
  window.__lab.launch();
  window.__lab.skipFlight();
});
await A.p.waitForSelector('button:has-text("Copy link")', { timeout: 20000 });
const launched = await state(A.p);
ok(JSON.stringify(launched) === JSON.stringify(before), "launching didn't change the plan");
await A.p.click('button:has-text("Copy link")');
await A.p.waitForTimeout(400);
const link = await A.p.evaluate(() => navigator.clipboard.readText());
ok(/#\/lab\?p=[\w-]+$/.test(link), `copied a link (${link.length} characters)`);
ok(await A.p.isVisible('button:has-text("Copied")'), 'the button says "Copied"');

// 3. a fresh browser opens it
const B = await fresh();
await B.p.goto(link);
await ready(B.p);
await B.p.waitForFunction((n) => window.__lab.plans.length === n, before.plans.length, { timeout: 20000 }).catch(() => {});
await B.p.waitForTimeout(800);
const after = await state(B.p);
const near = (u, v) => Math.abs(u - v) <= 60; // coordinates travel in 10 cm units, then snap to the walk grid
ok(after.map === before.map && after.team === before.team, `same map and team (${after.map}, ${after.team})`);
ok(after.active === before.active, "same selected player");
ok(after.plans.length === before.plans.length, `same number of players (${after.plans.length})`);
for (let i = 0; i < before.plans.length; i++) {
  const x = before.plans[i];
  const y = after.plans[i];
  ok(!!y && y.leave === x.leave, `player ${i + 1}: same leave time (${x.leave} s)`);
  ok(!!y && y.points.length === x.points.length && x.points.every((q, k) => near(q[0], y.points[k][0]) && near(q[1], y.points[k][1]) && q[2] === y.points[k][2]), `player ${i + 1}: same route and holds`);
}
ok(after.smokes.length === before.smokes.length && before.smokes.every((m, k) => near(m[0], after.smokes[k][0]) && near(m[1], after.smokes[k][1]) && Math.abs(m[2] - after.smokes[k][2]) <= 0.25 && Math.abs(m[3] - after.smokes[k][3]) <= 0.25), "same smokes, places and times");
ok(JSON.stringify(after.filters) === JSON.stringify(before.filters), "same filters");
ok(!(await B.p.isVisible(".share-warning")), "no warning");
ok(B.errors.length === 0 && A.errors.length === 0, "no page errors");
await B.p.screenshot({ path: process.env.CT_SHOT ?? "/dev/null" }).catch(() => {});
await B.ctx.close();

// 4. broken links fall back to the usual Lab, and say so
const packed = link.split("?p=")[1];
const data = JSON.parse(Buffer.from(packed.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
const enc = (d) => Buffer.from(JSON.stringify(d)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const offMap = structuredClone(data);
offMap[3][0][1][1] = [99999, 99999, 0];
const noTeam = structuredClone(data);
noTeam[2] = "no-such-team";
for (const [name, hash, warn] of [
  ["garbage", "#/lab?p=%%%not-a-plan", "couldn't be opened"],
  ["cut short", `#/lab?p=${packed.slice(0, 40)}`, "couldn't be opened"],
  ["a route off the map", `#/lab?p=${enc(offMap)}`, "couldn't be opened"],
  ["a team that isn't there", `#/lab?p=${enc(noTeam)}`, "isn't in this demo"],
]) {
  const C = await fresh();
  await C.p.goto(base + "/" + hash);
  const loaded = await ready(C.p).then(() => true).catch(() => false);
  await C.p.waitForTimeout(600);
  const msg = (await C.p.textContent(".share-warning").catch(() => null)) ?? "";
  const problem = await C.p.isVisible(".problem");
  ok(loaded && !problem && msg.includes(warn) && C.errors.length === 0, `broken link, ${name}: the Lab opens and says "${msg}"`);
  await C.ctx.close();
}
await A.ctx.close();
await b.close();
console.log(fails.length ? `${fails.length} failed` : "every part of the plan came back, and broken links fall back safely");
process.exit(fails.length ? 1 : 0);
