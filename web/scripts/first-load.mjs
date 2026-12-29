// A first visit, measured: an empty cache, a throttled network, and the Lab's first screen.
// Reports when the sky and header first paint, when Launch can be clicked, when a Launch can
// really start (G2's rounds are in), the bytes until then, and every byte once the page is idle
// (including the quiet fetches for Scout). Also lists failed requests and console errors.
//   node scripts/first-load.mjs <url> [wifi|4g|both]
// CT_PROXY=http://127.0.0.1:8899 sends the browser through a proxy: on a machine whose security
// software intercepts Chrome's HTTPS and adds its own scripts to pages, a plain CONNECT tunnel
// measures the site as visitors get it.
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:5199/";
const which = process.argv[3] ?? "both";
// fast wifi, and Lighthouse's slow 4G
const PROFILES = {
  wifi: { name: "fast wifi (50 Mb/s down, 20 up, 10 ms)", down: 50e6 / 8, up: 20e6 / 8, latency: 10 },
  "4g": { name: "slow 4G (1.6 Mb/s down, 750 kb/s up, 150 ms)", down: 1.6e6 / 8, up: 750e3 / 8, latency: 150 },
};

const b = await chromium.launch({ channel: "chrome", headless: true, ...(process.env.CT_PROXY ? { proxy: { server: process.env.CT_PROXY } } : {}) });
for (const key of which === "both" ? ["wifi", "4g"] : [which]) {
  const pr = PROFILES[key];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: pr.latency, downloadThroughput: pr.down, uploadThroughput: pr.up });
  const reqs = new Map();
  let bytes = 0;
  const failed = [];
  const errors = [];
  cdp.on("Network.requestWillBeSent", (e) => reqs.set(e.requestId, { url: e.request.url, t: Date.now() }));
  cdp.on("Network.loadingFinished", (e) => {
    bytes += e.encodedDataLength;
    const r = reqs.get(e.requestId);
    if (r) r.done = { bytes: e.encodedDataLength, at: Date.now() };
  });
  cdp.on("Network.loadingFailed", (e) => !e.canceled && failed.push(`${reqs.get(e.requestId)?.url}: ${e.errorText}`));
  cdp.on("Network.responseReceived", (e) => e.response.status >= 400 && failed.push(`${e.response.url}: ${e.response.status}`));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  p.on("pageerror", (e) => errors.push(e.message));

  const t0 = Date.now();
  await p.goto(url, { waitUntil: "commit" });
  const at = {};
  const mark = (k, b0) => (at[k] ??= { s: (Date.now() - t0) / 1000, bytes: b0 ?? bytes });
  // poll the page: header painted, Launch clickable, rounds in
  while (Date.now() - t0 < 120000) {
    const s = await p
      .evaluate(() => {
        const header = document.querySelector(".header, .boot-header");
        const launch = document.querySelector(".btn.launch");
        // painted, by the browser's own clock: the first paint with text in it, once the header exists
        const fcp = performance.getEntriesByName("first-contentful-paint")[0];
        return {
          header: !!header && header.getBoundingClientRect().height > 0 && !!fcp,
          paintedAt: fcp ? performance.timeOrigin + fcp.startTime : 0,
          launch: !!launch && !launch.disabled && launch.getBoundingClientRect().height > 0,
          ready: !!window.__lab?.team && !window.__lab.loading,
        };
      })
      .catch(() => ({}));
    if (s.header) at.header ??= { s: (s.paintedAt - t0) / 1000, bytes };
    if (s.launch) mark("launch");
    if (s.ready) mark("ready");
    if (at.launch && at.ready) break;
    await p.waitForTimeout(50);
  }
  // then until the network has been quiet for 3 s (the idle fetches for Scout included)
  let last = bytes;
  let quiet = Date.now();
  while (Date.now() - t0 < 180000) {
    await p.waitForTimeout(250);
    if (bytes !== last) {
      last = bytes;
      quiet = Date.now();
    } else if (Date.now() - quiet > 3000) break;
  }
  const kb = (x) => `${(x / 1e6).toFixed(2)} MB`;
  console.log(`\n${pr.name}  ${url}`);
  console.log(`  sky and header   ${at.header?.s.toFixed(2) ?? "-"} s (first contentful paint)`);
  console.log(`  Launch clickable ${at.launch?.s.toFixed(2) ?? "-"} s (${at.launch ? kb(at.launch.bytes) : "-"})`);
  console.log(`  rounds in        ${at.ready?.s.toFixed(2) ?? "-"} s (${at.ready ? kb(at.ready.bytes) : "-"})`);
  console.log(`  idle, total      ${kb(bytes)} in ${reqs.size} requests`);
  const order = [...reqs.values()].filter((r) => r.done).sort((a, c) => a.done.at - c.done.at);
  console.log(`  the data, in the order it arrived:`);
  for (const r of order.filter((q) => /\/data\//.test(q.url))) console.log(`    ${((r.done.at - t0) / 1000).toFixed(2)} s  ${(r.done.bytes / 1e3).toFixed(0).padStart(6)} kB  ${r.url.replace(/^https?:\/\/[^/]+/, "")}`);
  if (failed.length) console.log(`  FAILED: ${failed.join("; ")}`);
  if (errors.length) console.log(`  CONSOLE ERRORS: ${errors.join("; ")}`);
  await ctx.close();
}
await b.close();
