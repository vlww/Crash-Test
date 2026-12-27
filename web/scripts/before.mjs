import { chromium } from "playwright";
import path from "node:path";
const out = path.resolve(import.meta.dirname, "..", "..", "shots", "before");
const base = process.env.CT_URL ?? "http://localhost:5199";
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1512, height: 827 } });
const shot = async (n) => { await p.screenshot({ path: path.join(out, n + ".png") }); console.log(n); };
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.waitForTimeout(1500); await shot("lab-open");
await p.waitForTimeout(3000); await shot("lab-launch-mid");
await p.waitForTimeout(7000); await shot("lab-result");
await p.click("text=Improve this attack"); await p.waitForTimeout(2500); await shot("improve-mid");
await p.waitForTimeout(7000); await shot("improve-result");
await p.click(".picker-btn"); await p.waitForTimeout(400); await shot("lab-plan-menu");
await p.keyboard.press("Escape");
for (const [h, n] of [["#/blackbox", "blackbox"], ["#/scout", "scout"], ["#/how", "how"]]) {
  await p.goto(base + "/" + h, { waitUntil: "networkidle" }); await p.waitForTimeout(6000); await shot(n);
}
await b.close();
