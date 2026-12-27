// Scripted UI flow with screenshots: node scripts/flow.mjs <WxH> "<steps>"
// steps: comma-separated  wait:ms | click:<playwright selector> | key:<key> | shot:<name> | goto:<path>
//        | drag:x1,y1,x2,y2 (use ; between numbers)
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [, , size = "1440x900", stepsArg = ""] = process.argv;
const [w, h] = size.split("x").map(Number);
const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "shots");
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => m.type() === "error" && logs.push(`console: ${m.text()}`));
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(base + "/", { waitUntil: "networkidle" });
for (const step of stepsArg.split(",").filter(Boolean)) {
  const i = step.indexOf(":");
  const kind = step.slice(0, i);
  const arg = step.slice(i + 1);
  if (kind === "wait") await page.waitForTimeout(Number(arg));
  else if (kind === "click") await page.click(arg);
  else if (kind === "key") await page.keyboard.press(arg);
  else if (kind === "goto") await page.goto(base + arg, { waitUntil: "networkidle" });
  else if (kind === "drag") {
    const [x1, y1, x2, y2] = arg.split(";").map(Number);
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) await page.mouse.move(x1 + ((x2 - x1) * k) / 12, y1 + ((y2 - y1) * k) / 12);
    await page.mouse.up();
  } else if (kind === "shot") {
    const file = path.join(out, `${arg}-${w}x${h}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  } else if (kind === "download") {
    const [sel, name] = arg.split("=>");
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.click(sel)]);
    const file = path.join(out, name);
    await dl.saveAs(file);
    console.log(file);
  } else if (kind === "scroll") {
    await page.evaluate((y) => { const el = document.querySelector(".page"); if (el) el.scrollTo(0, y); else window.scrollTo(0, y); }, Number(arg));
    await page.waitForTimeout(400);
  } else if (kind === "eval") {
    console.log(await page.evaluate(arg));
  }
}
if (logs.length) console.log(logs.join("\n"));
await browser.close();
