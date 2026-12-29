// Plays ?demo=1&captions=0 twice and checks it plays the same: at every step (window.__demo.step)
// it records what the page says (headings, result lines, lists, the Lab's numbers) and a screenshot,
// then compares the two runs. Also checks there are no captions and that __demo ends with done.
// node scripts/demo-repeat.mjs [base]   (base defaults to the app on 5199; exits 1 if the runs differ)
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
const base = process.argv[2] ?? process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "repeat");
fs.mkdirSync(out, { recursive: true });

const signature = () => {
  const vis = (e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed";
  const text = [...document.querySelectorAll("h1, h2, .lab-line, .habit-label, .habit-n, .way-name, .places button, .proof, .watch li, .op-small, .lab-changes li")]
    .filter(vis)
    .map((e) => e.textContent.trim().replace(/\s+/g, " "))
    .join(" | ");
  const L = window.__lab;
  return {
    hash: location.hash,
    text,
    caption: !!document.querySelector(".demo-caption"),
    lab: L && { route: L.routeTitle, share: L.progress && Math.round(L.progress.share * 1000), league: L.league && Math.round(L.league.share * 1000), cf: L.crossfire, best: L.search?.result && Math.round((L.search.result.best.test ?? 0) * 1000) },
  };
};

async function play(run) {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/?demo=1&captions=0`, { waitUntil: "networkidle" });
  const steps = [];
  let seen = -2;
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const d = await p.evaluate(() => window.__demo ?? null);
    if (d && d.step !== seen) {
      seen = d.step;
      await p.waitForTimeout(900);
      const sig = await p.evaluate(signature);
      const file = path.join(out, `run${run}-step${String(d.step).padStart(2, "0")}.png`);
      await p.screenshot({ path: file });
      steps.push({ step: d.step, of: d.of, ...sig });
    }
    if (d?.done) break;
    await p.waitForTimeout(100);
  }
  const done = await p.evaluate(() => window.__demo?.done === true);
  await b.close();
  return { steps, done, errors, seconds: Math.round((Date.now() - t0) / 1000) };
}

const a = await play(1);
const b = await play(2);
const problems = [];
if (!a.done || !b.done) problems.push(`__demo.done: ${a.done} / ${b.done}`);
if (a.errors.length || b.errors.length) problems.push(`page errors: ${[...a.errors, ...b.errors].join("; ")}`);
if (a.steps.some((s) => s.caption) || b.steps.some((s) => s.caption)) problems.push("a caption showed with captions=0");
if (a.steps.length !== b.steps.length) problems.push(`steps: ${a.steps.length} vs ${b.steps.length}`);
for (let i = 0; i < Math.min(a.steps.length, b.steps.length); i++) {
  const x = a.steps[i];
  const y = b.steps[i];
  if (x.step !== y.step || x.hash !== y.hash || x.text !== y.text || JSON.stringify(x.lab) !== JSON.stringify(y.lab)) problems.push(`step ${x.step} differs: ${x.hash} vs ${y.hash}\n    ${x.text.slice(0, 160)}\n    ${y.text.slice(0, 160)}`);
}
console.log(`run 1: ${a.steps.length} steps in ${a.seconds} s; run 2: ${b.steps.length} steps in ${b.seconds} s; __demo.of = ${a.steps[0]?.of}`);
for (const p of problems) console.log("FAIL", p);
console.log(problems.length ? `${problems.length} differences` : "both runs said and showed the same at every step (screenshots in shots/repeat/)");
process.exit(problems.length ? 1 : 0);
