// Animation and interaction speed on the production build: frame times during Launch, the
// Improve search animation, How It Works steps and Scout's replay; how long Improve and the
// best way in take; and how long an edit takes to update the result.
//   npm run build:demo && npx vite preview --port 5399 & node scripts/perf.mjs
import { chromium } from "playwright";

const base = process.env.CT_URL ?? "http://localhost:5399";
const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--window-size=1512,900"] });
const p = await b.newPage({ viewport: { width: 1512, height: 827 } });
await p.goto(`${base}/#/lab`);
await p.waitForFunction(() => window.__lab?.map && window.__lab.team && !window.__lab.loading, null, { timeout: 30000 });
await p.waitForTimeout(1000);

// record frame times while `run` happens
const frames = async (name, run, ms) => {
  await p.evaluate(() => {
    window.__ft = [];
    let last = performance.now();
    const f = (t) => {
      window.__ft.push(t - last);
      last = t;
      if (window.__ftOn) requestAnimationFrame(f);
    };
    window.__ftOn = true;
    requestAnimationFrame(f);
  });
  await run();
  await p.waitForTimeout(ms);
  const ft = await p.evaluate(() => {
    window.__ftOn = false;
    return window.__ft.slice(2);
  });
  ft.sort((a, c) => a - c);
  const q = (x) => ft[Math.min(ft.length - 1, Math.floor(ft.length * x))];
  const fps = 1000 / (ft.reduce((a, c) => a + c, 0) / ft.length);
  console.log(`${name}: ${fps.toFixed(0)} fps, median ${q(0.5).toFixed(1)} ms, 95th ${q(0.95).toFixed(1)} ms, worst ${ft[ft.length - 1].toFixed(0)} ms (${ft.length} frames)`);
};

await frames("Launch (130 rounds)", () => p.evaluate(() => window.__lab.launch()), 9000);
const searchMs = await p.evaluate(
  () =>
    new Promise((resolve) => {
      const L = window.__lab;
      const t0 = performance.now();
      L.improve();
      const tick = () => (L.search.phase !== "running" ? resolve(performance.now() - t0) : requestAnimationFrame(tick));
      tick();
    }),
);
console.log(`Improve: the search itself takes ${(searchMs / 1000).toFixed(1)} s in a worker`);
await frames("Improve: search animation", async () => {}, 9000);
await p.waitForFunction(() => window.__lab.search.phase === "done", null, { timeout: 60000 });
const edit = await p.evaluate(() => {
  const L = window.__lab;
  const t0 = performance.now();
  L.setLeave(L.plan.route.leave + 2);
  return performance.now() - t0;
});
console.log(`An edit (leave 2 s later) recomputes 130 rounds in ${edit.toFixed(1)} ms`);
const waysMs = await p.evaluate(
  () =>
    new Promise((resolve) => {
      const L = window.__lab;
      const t0 = performance.now();
      L.findWays();
      const tick = () => (L.ways?.phase === "done" ? resolve([performance.now() - t0, L.ways.result.routes.length]) : requestAnimationFrame(tick));
      tick();
    }),
);
console.log(`Find the best way in: ${(waysMs[0] / 1000).toFixed(1)} s for ${waysMs[1]} routes`);

await p.goto(`${base}/#/how`);
await p.waitForTimeout(3000);
for (const k of [3, 5, 8]) await frames(`How It Works, step ${k}`, () => p.click(`.how2-dots button >> nth=${k}`), 1800);

await p.goto(`${base}/#/scout`);
await p.waitForTimeout(3000);
await frames("Scout: replay a round", () => p.click(".view-btn >> nth=2"), 6000);
await b.close();
