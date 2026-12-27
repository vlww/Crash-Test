// Screenshot each How It Works step: node scripts/how-shots.mjs [WxH]
import { chromium } from "playwright";
import path from "node:path";
const [w, h] = (process.argv[2] ?? "1512x827").split("x").map(Number);
const out = path.resolve(import.meta.dirname, "..", "..", "shots");
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: w, height: h } });
p.on("pageerror", (e) => console.log("pageerror", e.message));
await p.goto((process.env.CT_URL ?? "http://localhost:5199") + "/#/how", { waitUntil: "networkidle" });
await p.waitForTimeout(3500);
for (const i of (process.env.STEPS ?? "0,1,2,3,4,5,6,7,8,9").split(",").map(Number)) {
  await p.evaluate((k) => { const el = document.querySelector(".how2-scroll"); el.scrollTo(0, el.clientHeight * k); }, i);
  await p.waitForTimeout(1600);
  await p.screenshot({ path: path.join(out, `how2-${i}-${w}x${h}.png`) });
}
console.log("done");
await b.close();
