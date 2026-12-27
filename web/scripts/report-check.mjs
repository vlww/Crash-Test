// Generates a Crash Report in the running app and saves it to ../shots/<name>.pdf
// node scripts/report-check.mjs <name> [improve]
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
const name = process.argv[2] ?? "report";
const setup = process.argv[3] ?? "";
const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "shots");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
await page.evaluate(() => window.__lab.launch());
await page.waitForTimeout(9000);
if (setup === "improve") {
  await page.evaluate(() => window.__lab.improve());
  await page.waitForTimeout(14000);
}
const res = await page.evaluate(async () => {
  try {
    const m = await import("/src/report/report.ts");
    const b = await m.crashReport(window.__lab);
    const buf = new Uint8Array(await b.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return { ok: true, data: btoa(bin) };
  } catch (e) {
    return { ok: false, err: String(e && e.message) + " " + String(e && e.stack).slice(0, 800) };
  }
});
if (!res.ok) console.log("ERROR", res.err);
else {
  const f = path.join(out, `${name}.pdf`);
  fs.writeFileSync(f, Buffer.from(res.data, "base64"));
  console.log(f, fs.statSync(f).size);
}
await browser.close();
