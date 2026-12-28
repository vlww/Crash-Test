// Checks How It Works moves exactly one step per gesture in a real browser:
// trackpad swipes with momentum (soft, hard, back), mouse notches, keys, dots and touch.
// node scripts/how-steps.mjs   (needs the app running)
import { chromium } from "playwright";
const base = process.env.CT_URL ?? "http://localhost:5399";
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1359, height: 769 }, hasTouch: true });
p.on("pageerror", (e) => console.log("pageerror", e.message));
await p.goto(base + "/#/how");
await p.waitForTimeout(2500);
const step = () => p.evaluate(() => [...document.querySelectorAll(".how2-dots button")].findIndex((b) => b.getAttribute("aria-current")));
// a trackpad swipe as macOS sends it: a rising finger phase, then decaying momentum at 60 Hz
const swipe = (peak, dir, decay = 0.94) =>
  p.evaluate(async ([peak, dir, decay]) => {
    const el = document.querySelector(".how2");
    const send = (d) => el.dispatchEvent(new WheelEvent("wheel", { deltaY: d, deltaMode: 0, bubbles: true, cancelable: true }));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 1; i <= 8; i++) {
      send(dir * Math.max(1, peak * Math.sin((i / 8) * (Math.PI / 2))));
      await wait(16);
    }
    for (let d = peak; d >= 1; d *= decay) {
      send(dir * Math.round(d));
      await wait(16);
    }
  }, [peak, dir, decay]);
const results = [];
const check = async (name, want) => {
  const got = await step();
  results.push([name, got, want, got === want ? "ok" : "FAIL"]);
};
await swipe(160, 1); await p.waitForTimeout(300); await check("hard swipe", 1);
await swipe(3, 1); await p.waitForTimeout(300); await check("tiny swipe", 2);
await swipe(220, 1, 0.97); await p.waitForTimeout(300); await check("very hard, long momentum", 3);
await swipe(90, -1); await p.waitForTimeout(300); await check("swipe back", 2);
await p.evaluate(async () => {
  const el = document.querySelector(".how2");
  for (let i = 0; i < 4; i++) { el.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 40)); }
});
await p.waitForTimeout(300); await check("fast mouse spin", 3);
await p.keyboard.press("ArrowDown"); await check("arrow down", 4);
await p.keyboard.press("PageDown"); await check("page down", 5);
await p.keyboard.press(" "); await check("space", 6);
await p.keyboard.press("Shift+ ");  await check("shift space", 5);
await p.keyboard.press("PageUp"); await check("page up", 4);
await p.keyboard.press("End"); await check("end", 10);
await p.keyboard.press("ArrowDown"); await check("past the end", 10);
await p.keyboard.press("Home"); await check("home", 0);
await p.click(".how2-dots button >> nth=7"); await check("dot 8", 7);
// touch swipe up = next
const cdp = await p.context().newCDPSession(p);
const touch = async (y0, y1) => {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 600, y: y0 }] });
  for (let k = 1; k <= 6; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 600, y: y0 + ((y1 - y0) * k) / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
await touch(600, 300); await p.waitForTimeout(200); await check("touch swipe up", 8);
await touch(300, 600); await p.waitForTimeout(200); await check("touch swipe down", 7);
// text stays below the header and inside the window at every step
const bad = [];
for (let k = 0; k < 11; k++) {
  await p.click(`.how2-dots button >> nth=${k}`);
  await p.waitForTimeout(900);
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
await b.close();
