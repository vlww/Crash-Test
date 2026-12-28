// Checks How It Works moves exactly one slide per gesture in a real browser, with real timing:
// a quick flick with momentum, a steady 2 s scroll, a slow uneven scroll, a 5 s scroll and one
// huge delta, down and up; two gestures 600 ms apart move two; keys, a held key, dots and touch.
// node scripts/how-steps.mjs   (needs the app running; exits 1 on any failure)
import { chromium } from "playwright";
const base = process.env.CT_URL ?? "http://localhost:5399";
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1359, height: 769 }, hasTouch: true });
p.on("pageerror", (e) => console.log("pageerror", e.message));
await p.goto(base + "/#/how");
await p.waitForFunction(() => !document.querySelector(".loader"), null, { timeout: 30000 }).catch(() => {});
await p.waitForTimeout(1500);
const step = () => p.evaluate(() => [...document.querySelectorAll(".how2-dots button")].findIndex((b) => b.getAttribute("aria-current")));

// gestures as [ms from start, deltaY] for scrolling down; up is the same with the sign flipped
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
function flick() {
  const r = rng(1);
  const out = [];
  let t = 0;
  for (let i = 1; i <= 5; i++) {
    out.push([t, 160 * Math.sin((i / 5) * (Math.PI / 2)) * (0.85 + 0.3 * r())]);
    t += 14 + 5 * r();
  }
  for (let d = 160; d >= 1; d *= 0.94) {
    out.push([t, Math.max(1, Math.round(d * (0.9 + 0.2 * r())))]);
    t += 15 + 3 * r();
  }
  return out;
}
const steady = (ms) => Array.from({ length: Math.floor(ms / 16) }, (_, i) => [i * 16, 6]);
const uneven = () => Array.from({ length: 75 }, (_, i) => [i * 33, 4 + 4 * Math.sin(i / 6)]);
function long() {
  const r = rng(3);
  const out = [];
  for (let t = 0; t < 5000; t += 12 + 10 * r()) out.push([t, 1 + 30 * Math.abs(Math.sin(t / 700)) * r()]);
  return out;
}
const GESTURES = [
  ["quick flick with momentum", flick()],
  ["steady 2 s scroll", steady(2000)],
  ["slow uneven scroll (75 events, 33 ms)", uneven()],
  ["5 s scroll", long()],
  ["one huge delta", [[0, 5000]]],
];

/** Play gestures in the page with real timers; `gap` ms of silence between them. */
const play = (gestures, gap = 600) =>
  p.evaluate(
    async ([gestures, gap]) => {
      const el = document.querySelector(".how2");
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let g = 0; g < gestures.length; g++) {
        if (g) await sleep(gap);
        const t0 = performance.now();
        for (const [t, d] of gestures[g]) {
          const wait = t0 + t - performance.now();
          if (wait > 0) await sleep(wait);
          el.dispatchEvent(new WheelEvent("wheel", { deltaY: d, deltaMode: 0, bubbles: true, cancelable: true }));
        }
      }
    },
    [gestures, gap],
  );

const results = [];
const check = async (name, want) => {
  const got = await step();
  results.push([got === want ? "ok  " : "FAIL", name, `slide ${got}`, `want ${want}`]);
};
// a dot jump plays up to 1.1 s; the wheel stays locked until it ends, so wait it out
const goTo = async (k) => {
  await p.click(`.how2-dots button >> nth=${k}`);
  await p.waitForTimeout(1400);
};
const flip = (g) => g.map(([t, d]) => [t, -d]);

for (const [name, g] of GESTURES) {
  await goTo(5);
  await play([g]);
  await p.waitForTimeout(900);
  await check(`${name}, down`, 6);
  await play([flip(g)]);
  await p.waitForTimeout(900);
  await check(`${name}, up`, 5);
  await play([g, g]);
  await p.waitForTimeout(900);
  await check(`${name} twice, 600 ms apart, down`, 7);
  await play([flip(g), flip(g)]);
  await p.waitForTimeout(900);
  await check(`${name} twice, 600 ms apart, up`, 5);
}

// keys: one press is one slide, and holding a key down doesn't run through them
await goTo(3);
await p.keyboard.press("ArrowDown");
await check("arrow down", 4);
await p.keyboard.press("PageUp");
await check("page up", 3);
await p.keyboard.down("ArrowDown");
for (let i = 0; i < 8; i++) await p.keyboard.down("ArrowDown"); // auto-repeat
await p.keyboard.up("ArrowDown");
await check("arrow down held", 4);
await p.keyboard.press("End");
await check("end", 10);
await p.keyboard.press("Home");
await check("home", 0);
await p.click(".how2-dots button >> nth=7");
await check("dot 8", 7);
// touch: one swipe up is the next slide, one swipe down the one before
const cdp = await p.context().newCDPSession(p);
const touch = async (y0, y1) => {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 600, y: y0 }] });
  for (let k = 1; k <= 6; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 600, y: y0 + ((y1 - y0) * k) / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
await p.waitForTimeout(700);
await touch(600, 300);
await p.waitForTimeout(200);
await check("touch swipe up", 8);
await p.waitForTimeout(700);
await touch(300, 600);
await p.waitForTimeout(200);
await check("touch swipe down", 7);

// text stays below the header and inside the window at every step
const bad = [];
for (let k = 0; k < 11; k++) {
  await goTo(k);
  const r = await p.evaluate(() => {
    const on = document.querySelector(".how2-slide.on") ?? document.querySelector(".how2-titlebox.on h1");
    if (!on) return null;
    const kids = [...on.querySelectorAll("h1,h2,p,a,.proof")];
    const head = document.querySelector(".header").getBoundingClientRect().bottom;
    return kids.map((e) => e.getBoundingClientRect()).filter((r) => r.height).map((r) => ({ top: r.top, bottom: r.bottom, head, H: innerHeight }));
  });
  for (const x of r ?? []) if (x.top < x.head || x.bottom > x.H) bad.push([k, x]);
}
for (const r of results) console.log(r.join("  "));
console.log(bad.length ? `text outside: ${JSON.stringify(bad)}` : "text inside the window at every step");
const failed = results.filter((r) => r[0] === "FAIL").length + bad.length;
console.log(failed ? `${failed} failed` : "every gesture moved exactly as asked");
await b.close();
process.exit(failed ? 1 : 0);
