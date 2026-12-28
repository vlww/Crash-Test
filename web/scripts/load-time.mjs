// First-screen load time of a built site on simulated wifi: node scripts/load-time.mjs [url]
import { chromium } from "playwright";
const url = process.argv[2] ?? "http://localhost:5399/"; // npx vite preview --port 5399
const b = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await b.newContext({ viewport: { width: 1512, height: 827 } });
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p);
await cdp.send("Network.enable");
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 30, downloadThroughput: (30e6 / 8), uploadThroughput: (10e6 / 8) });
let bytes = 0;
p.on("response", async (r) => {
  try {
    bytes += (await r.body()).length;
  } catch {
    // redirects and aborted requests have no body
  }
});
const t0 = Date.now();
await p.goto(url);
await p.waitForSelector("text=Launch", { timeout: 30000 });
console.log(`usable after ${((Date.now() - t0) / 1000).toFixed(2)} s, ${(bytes / 1e6).toFixed(1)} MB fetched`);
await b.close();
