// Never a blank screen: every page with no data, with the network failing, in a browser that lacks
// what the app needs, and on a very slow connection. Screenshots go to ../shots/resilience/.
//   node scripts/resilience.mjs
// Needs the app on 5199. "No data" answers every data request with 404, as a copy without the
// processed files would.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(import.meta.dirname, "..", "..", "shots", "resilience");
fs.mkdirSync(out, { recursive: true });
const good = process.env.CT_URL ?? "http://localhost:5199";
const pages = ["lab", "scout", "blackbox", "how"];
const b = await chromium.launch({ channel: "chrome", headless: true });
let bad = 0;
const check = async (p, name) => {
  await p.screenshot({ path: path.join(out, `${name}.png`) });
  const text = await p.evaluate(() => document.body.innerText.trim());
  const blank = text.length < 15;
  console.log(`${blank ? "✗" : "✓"} ${name}: ${text.replace(/\s+/g, " ").slice(0, 100)}`);
  if (blank) bad++;
};
const cases = [
  ["no-data", good, (p) => p.route("**/data/**", (r) => r.fulfill({ status: 404, body: "" }))],
  ["offline-data", good, (p) => p.route("**/data/**", (r) => r.abort("internetdisconnected"))],
  ["old-browser", good, (p) => p.addInitScript(() => delete window.Worker)],
];
for (const [label, base, setup] of cases) {
  for (const pg of pages) {
    const p = await b.newPage({ viewport: { width: 1359, height: 769 } });
    if (setup) await setup(p);
    try {
      await p.goto(`${base}/#/${pg}`, { timeout: 15000 });
      await p.waitForTimeout(3000);
      await check(p, `${label}-${pg}`);
    } catch (e) {
      console.log(`✗ ${label}-${pg}: ${e.message.split("\n")[0]}`);
      bad++;
    }
    await p.close();
  }
}
// a very slow connection: the Lab says it's still loading
const p = await b.newPage({ viewport: { width: 1359, height: 769 } });
const cdp = await p.context().newCDPSession(p);
await cdp.send("Network.enable");
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 40e3, uploadThroughput: 20e3 });
await p.goto(`${good}/#/lab`, { timeout: 60000, waitUntil: "commit" });
await p.waitForTimeout(9000);
await check(p, "slow-lab");
await b.close();
console.log(bad ? `${bad} blank screens` : "no blank screen anywhere");
process.exit(bad ? 1 : 0);
