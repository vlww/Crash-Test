// The demo attack's numbers as judges see them: serves the production build (web/dist, which ships
// fewer pro routes than the full data, so Improve can find a different plan), plays ?demo=1 and
// reads the Lab's numbers after Launch and after Improve. Writes data/build/build-demo.json, which
// `npm run numbers` checks the README, the video script and the methodology against.
//   node scripts/build-numbers.mjs [--build]   (--build runs `npm run build` first)
//   node scripts/build-numbers.mjs --url https://crash-test-cloud9.vercel.app   (reads a live site; writes nothing)
import { execSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const web = path.resolve(import.meta.dirname, "..");
const live = process.argv.includes("--url") ? process.argv[process.argv.indexOf("--url") + 1].replace(/\/$/, "") : null;
const dist = path.join(web, "dist");
const out = path.resolve(web, "..", "data", "build", "build-demo.json");
if (!live && (process.argv.includes("--build") || !fs.existsSync(path.join(dist, "index.html")))) execSync("npm run build", { cwd: web, stdio: ["ignore", "ignore", "inherit"] });
if (!live && !fs.existsSync(path.join(dist, "data", "haven", "map.json"))) {
  console.error("web/dist has no data: build the data first (see the README), then npm run build");
  process.exit(1);
}

// a plain static server, like any judge's
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".bin": "application/octet-stream", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url ?? "/").split("?")[0]);
  const file = path.join(dist, rel === "/" ? "index.html" : rel);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
if (!live) await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = live ?? `http://127.0.0.1:${server.address().port}`;

const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.goto(`${base}/?demo=1&captions=0`, { waitUntil: "networkidle" });
const read = () =>
  p.evaluate(() => {
    const L = window.__lab;
    const r = L.search?.result;
    return {
      step: window.__demo?.step ?? -1,
      route: L.routeTitle,
      phase: L.search.phase,
      showing: L.showing,
      evalSet: L.evalSet,
      flying: L.playback.mode === "flying",
      share: L.progress?.share ?? null,
      spot: L.usualSpot && { place: L.usualSpot.place, count: L.usualSpot.count },
      rounds: L.progress?.rounds ?? null,
      league: L.league && { share: L.league.share, diff: L.league.diff },
      crossfire: L.crossfire,
      improve: r && { original: r.original.test, best: r.best.test, without: r.withoutAdded?.test ?? null, newest: r.split.testCount, setup: L.setup?.label ?? null },
      changes: [...document.querySelectorAll(".lab-changes li")].map((e) => e.textContent.trim()),
    };
  });
const got = { launch: null, better: null, mine: null };
const t0 = Date.now();
while (Date.now() - t0 < 180000 && !(got.launch && got.better && got.mine)) {
  const s = await read();
  if (!got.launch && s.step >= 1 && !s.flying && s.share !== null && s.phase === "idle" && s.evalSet === "all") got.launch = s;
  if (s.phase === "done" && s.evalSet === "unseen" && s.showing === "better" && !got.better) got.better = s;
  if (got.better && s.phase === "done" && s.showing === "mine" && !got.mine) got.mine = s;
  await p.waitForTimeout(250);
}
await b.close();
if (!live) server.close();
if (!got.launch || !got.better || !got.mine || errors.length) {
  console.error("couldn't read the demo's numbers from the build", JSON.stringify(got), errors);
  process.exit(1);
}
const routes = live ? (await (await fetch(`${live}/data/haven/map.json`)).json()).library.length : JSON.parse(fs.readFileSync(path.join(dist, "data", "haven", "map.json"), "utf8")).library.length;
const result = {
  built: new Date().toISOString().slice(0, 10),
  libraryRoutes: routes,
  launch: { route: got.launch.route, share: got.launch.share, spot: got.launch.spot, rounds: got.launch.rounds, league: got.launch.league, crossfire: got.launch.crossfire },
  improve: { ...got.better.improve, changes: got.better.changes, crossfireBetter: got.better.crossfire, crossfireMine: got.mine.crossfire },
};
if (!live) fs.writeFileSync(out, JSON.stringify(result, null, 1));
const pc = (x) => `${Math.round(x * 100)}%`;
console.log(`${live ?? "build"} (${routes} pro routes on Haven): launch ${pc(result.launch.share)}, league ${pc(result.launch.league.share)}; improve ${pc(result.improve.original)} to ${pc(result.improve.best)}, without smokes ${pc(result.improve.without)}, on ${result.improve.newest} rounds`);
