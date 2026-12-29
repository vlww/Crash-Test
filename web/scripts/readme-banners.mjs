// The README's own section banners, in the style of the Devpost ones (devpost/banners): a stepped
// sky, pixel clouds, the title in Archivo at its widest and heaviest, and one small animation each.
// Every frame is drawn on a canvas in Chrome and the loop (24 s at 60 fps, seamless) is encoded
// to animated AVIF with ffmpeg (libsvtav1).
//   node scripts/readme-banners.mjs                  all banners -> docs/readme/<name>.avif
//   node scripts/readme-banners.mjs testing          one banner
//   node scripts/readme-banners.mjs --still 5 out    a PNG of every banner at 5 s, into out/
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const web = path.resolve(import.meta.dirname, "..");
const out = path.join(web, "..", "docs", "readme");
const font = path.join(web, "node_modules", "@fontsource-variable", "archivo", "files", "archivo-latin-wdth-normal.woff2");
const W = 1800;
const H = 420;
const FPS = 60;
const T = 24;
const NAMES = ["quick-start", "architecture", "under-the-hood", "testing"];

const args = process.argv.slice(2);
const still = args.includes("--still") ? Number(args[args.indexOf("--still") + 1]) : null;
const stillDir = still !== null ? path.resolve(args[args.indexOf("--still") + 2]) : null;
const only = args.find((a) => NAMES.includes(a));

const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await p.route("https://banners.local/**", (r) =>
  r.request().url().endsWith(".woff2")
    ? r.fulfill({ body: fs.readFileSync(font), contentType: "font/woff2" })
    : r.fulfill({ body: `<!doctype html><body style="margin:0"><canvas width="${W}" height="${H}"></canvas></body>`, contentType: "text/html" }),
);
await p.goto("https://banners.local/");
await p.addScriptTag({ content: `(${inPage.toString()})(${W}, ${H}, ${T});` });
await p.evaluate(() => window.ready);
// the Under the Hood drawing follows the rule it shows: spotted in the first run, not in the second
const eng = await p.evaluate(() => window.engineCheck);
if (eng.spotted[0] === null || eng.spotted[1] !== null) throw new Error(`under-the-hood: expected spotted then not, got ${JSON.stringify(eng)}`);

for (const name of only ? [only] : NAMES) {
  if (still !== null) {
    fs.mkdirSync(stillDir, { recursive: true });
    const png = await frame(name, still);
    fs.writeFileSync(path.join(stillDir, `${name}-${still}.png`), png);
    console.log(`${name}: ${path.join(stillDir, `${name}-${still}.png`)}`);
    continue;
  }
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, `${name}.avif`);
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-c:v", "libsvtav1", "-preset", "5", "-crf", "40", "-pix_fmt", "yuv420p", "-g", String(FPS * 4), "-f", "avif", file], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));
  for (let i = 0; i < T * FPS; i++) {
    const png = await frame(name, i / FPS);
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  await done;
  console.log(`${name}: ${path.relative(path.join(web, ".."), file)} (${(fs.statSync(file).size / 1e6).toFixed(2)} MB)`);
}
await b.close();

async function frame(name, t) {
  const data = await p.evaluate(([n, s]) => window.draw(n, s), [name, t]);
  return Buffer.from(data.slice(data.indexOf(",") + 1), "base64");
}

// ---- everything below runs in the page ----
function inPage(W, H, T) {
  const cv = document.querySelector("canvas");
  const ctx = cv.getContext("2d");
  const TAU = Math.PI * 2;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  // a small seeded generator, so every frame and every run is the same
  const rand = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  const PAL = {
    // sampled from devpost/banners: technology (day), demo (dusk), how-i-built-it (night)
    day: { stops: [[0, [25, 91, 204]], [1, [134, 189, 248]]], shadow: [33, 72, 136], cloud: 0.42, stars: 0 },
    dusk: { stops: [[0, [18, 20, 74]], [1 / 6, [36, 29, 92]], [2 / 6, [54, 37, 112]], [3 / 6, [78, 48, 134]], [4 / 6, [115, 59, 130]], [5 / 6, [153, 71, 129]], [1, [186, 82, 128]]], shadow: [22, 18, 66], cloud: 0.16, stars: 0.5 },
    night: { stops: [[0, [4, 7, 32]], [1 / 3, [7, 16, 57]], [2 / 3, [14, 31, 89]], [1, [22, 47, 124]]], shadow: [2, 6, 28], cloud: 0.08, stars: 1 },
  };
  const skyAt = (pal, k) => {
    const s = pal.stops;
    for (let i = 1; i < s.length; i++) if (k <= s[i][0]) {
      const f = (k - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
      return s[i][1].map((_, j) => Math.round(lerp(s[i - 1][1][j], s[i][1][j], f)));
    }
    return s[s.length - 1][1];
  };
  const MINT = [107, 227, 176];
  const ORANGE = [255, 122, 69];
  const YELLOW = [255, 201, 60];
  const NAVY = [19, 35, 90];
  const CREAM = [255, 253, 248];

  function sky(pal, t) {
    // 16 px bands, like the Devpost banners
    for (let y = 0; y < H; y += 16) {
      ctx.fillStyle = rgb(skyAt(pal, (y + 8) / H));
      ctx.fillRect(0, y, W, 16);
    }
    if (pal.stars) {
      const r = rand(7);
      for (let i = 0; i < 140; i++) {
        const x = r() * W;
        const y = r() * H * (pal === PAL.dusk ? 0.55 : 0.95);
        const k = 1 + Math.floor(r() * 3);
        const ph = r() * TAU;
        const a = (0.25 + 0.55 * r()) * (0.6 + 0.4 * Math.sin((TAU * k * t) / T + ph)) * pal.stars * (pal === PAL.dusk ? 1 - y / (H * 0.55) : 1);
        ctx.fillStyle = `rgba(255,255,255,${a})`;
        const s = r() < 0.15 ? 2 : 1.4;
        ctx.fillRect(Math.round(x), Math.round(y), s, s);
      }
    }
  }

  // stepped clouds; each layer is a pattern that repeats every `period` px and moves one period a loop
  const SHAPES = [
    [[0, 360], [40, 300], [100, 180], [130, 120], [160, 60]],
    [[0, 300], [30, 240], [60, 180], [100, 90], [100, 30], [150, 30]],
    [[0, 240], [40, 160], [70, 100], [90, 40]],
  ];
  function cloud(x, y, shape, a, scale = 1) {
    const row = 15 * scale;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    shape.forEach(([dx, w], i) => {
      ctx.fillRect(Math.round(x + dx * scale), Math.round(y - (i + 1) * row), Math.round(w * scale), Math.round(row));
    });
  }
  function clouds(pal, t, layers) {
    for (const L of layers) {
      const shift = ((t / T) * L.period) % L.period;
      for (let x0 = -L.period; x0 < W + L.period; x0 += L.period) {
        for (const c of L.items) cloud(x0 + c.x - shift * L.dir, c.y, SHAPES[c.s], pal.cloud * L.a, L.scale);
      }
    }
  }
  const CLOUDS = [
    { period: 600, dir: 1, a: 0.55, scale: 0.6, items: [{ x: 40, y: 70, s: 1 }, { x: 360, y: 128, s: 2 }] },
    { period: 900, dir: 1, a: 1, scale: 1, items: [{ x: 120, y: 420, s: 0 }, { x: 560, y: 405, s: 2 }] },
  ];

  // the Crash Test plane (src/assets/brand/crash-test-mark-light.svg), nose along +x
  function plane(x, y, size, a = 1) {
    const L = [[0, -48], [-5, -44], [-8, -36], [-8, -14], [-45, 15], [-45, 25], [-8, 14], [-6.2, 31], [-20, 41], [-20, 47.5], [-4, 43.5], [0, 49]];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    ctx.scale(size / 97, size / 97);
    for (const [side, col] of [[-1, "#FFFFFF"], [1, "#C4DCFF"]]) {
      ctx.beginPath();
      L.forEach(([px, py], i) => (i ? ctx.lineTo(px * side * -1, py) : ctx.moveTo(px * side * -1, py)));
      ctx.fillStyle = col;
      ctx.globalAlpha = a;
      ctx.fill();
    }
    ctx.restore();
  }
  function crossing(t, t0, dur, y) {
    const k = (t - t0) / dur;
    if (k < 0 || k > 1.2) return;
    const x = lerp(-120, W + 120, k);
    const g = ctx.createLinearGradient(x - 420, 0, x - 20, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(1, "rgba(255,255,255,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(x - 420, y - 1.5, 400, 3);
    plane(x, y, 34);
  }

  let TITLE = 70;
  function title(pal, text, align) {
    ctx.save();
    ctx.font = `900 ${TITLE}px Archivo`;
    ctx.fontStretch = "expanded";
    ctx.textBaseline = "alphabetic";
    const w = ctx.measureText(text).width;
    const x = align === "left" ? 88 : W - 89 - w;
    ctx.fillStyle = rgb(pal.shadow);
    ctx.fillText(text, x, 244);
    ctx.fillStyle = "#fff";
    ctx.fillText(text, x, 235);
    ctx.restore();
    return { x, w };
  }
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }
  // a cream card with the darker edge below it, like devpost/img/architecture.jpg
  function card(x, y, w, h, lift = 0, glow = 0) {
    rrect(x, y + 7, w, h, 14);
    ctx.fillStyle = "rgba(30,62,140,0.85)";
    ctx.fill();
    rrect(x, y - lift, w, h, 14);
    ctx.fillStyle = rgb(CREAM);
    ctx.fill();
    if (glow > 0) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = rgb(YELLOW, glow);
      ctx.stroke();
    }
  }
  function text(s, x, y, size, weight, color, opts = {}) {
    ctx.font = `${weight} ${size}px ${opts.mono ? "Menlo, monospace" : "Archivo"}`;
    ctx.fontStretch = opts.stretch ?? "normal";
    ctx.textAlign = opts.align ?? "left";
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
    ctx.textAlign = "left";
    return ctx.measureText(s).width;
  }
  function check(x, y, r, k, color = MINT) {
    if (k <= 0) return;
    const s = 0.6 + 0.4 * ease(k * 1.4) + 0.08 * Math.sin(Math.PI * clamp(k * 1.4));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.globalAlpha = clamp(k * 2);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fillStyle = rgb(color);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, 0);
    ctx.lineTo(-r * 0.1, r * 0.35);
    ctx.lineTo(r * 0.5, -r * 0.35);
    ctx.lineWidth = r * 0.28;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.restore();
  }

  // ---- QUICK START: the run commands typed into a terminal ----
  function quickStart(t) {
    const pal = PAL.dusk;
    sky(pal, t);
    clouds(pal, t, CLOUDS);
    crossing(t, 2, 16, 58);
    title(pal, "QUICK START", "left");
    const x = 930;
    const y = 92;
    const w = 782;
    const h = 244;
    rrect(x, y, w, h, 18);
    ctx.fillStyle = "rgba(8,11,36,0.88)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x + 28 + i * 22, y + 28, 6, 0, TAU);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fill();
    }
    text("Crash-Test", x + w / 2, y + 34, 16, 600, "rgba(255,255,255,0.45)", { align: "center" });
    const lines = ["uv run python run.py build", "npm run dev", "open http://localhost:5199"];
    const c = t % 12;
    const fade = 1 - ease((c - 10.6) / 0.6);
    let start = 0.5;
    lines.forEach((s, i) => {
      const ly = y + 100 + i * 52;
      const n = Math.floor(clamp((c - start) * 20, 0, s.length));
      const typed = s.slice(0, n);
      if (c >= start - 0.3) {
        ctx.globalAlpha = fade;
        const pw = text("›", x + 32, ly, 26, 700, rgb(ORANGE), { mono: true });
        const tw = text(typed, x + 32 + pw + 14, ly, 26, 500, "#fff", { mono: true });
        const typingDone = start + s.length / 20;
        // block cursor on the line being typed (and on the last one once done), blinking once a second
        const current = c < typingDone + 0.45 || i === lines.length - 1;
        if (current && (c < typingDone || Math.floor(c * 2) % 2 === 0) && fade > 0.5) {
          ctx.fillStyle = "rgba(255,255,255,0.85)";
          ctx.fillRect(x + 32 + pw + 14 + tw + 3, ly - 22, 14, 28);
        }
        ctx.globalAlpha = 1;
        check(x + w - 44, ly - 9, 13, ((c - typingDone - 0.35) / 0.35) * fade);
      }
      start += s.length / 20 + 0.9;
    });
  }

  // ---- ARCHITECTURE: GRID -> pipeline -> map files -> browser, with data flowing through ----
  function architecture(t) {
    const pal = PAL.day;
    sky(pal, t);
    clouds(pal, t, CLOUDS);
    title(pal, "ARCHITECTURE", "right");
    const nodes = [
      ["GRID", "857 series"],
      ["Pipeline", "Python"],
      ["Map files", "about 1 MB a map"],
      ["Browser", "TypeScript"],
    ];
    const w = 162;
    const gap = 50;
    const y = 166;
    const h = 88;
    const xs = nodes.map((_, i) => 88 + i * (w + gap));
    // the line, then packets on it, then the cards over them
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 10]);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(xs[0] + w / 2, y + h / 2);
    ctx.lineTo(xs[3] + w / 2, y + h / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const speed = 110;
    const x0 = xs[0] + w;
    const x1 = xs[3];
    const glow = [0, 0, 0, 0];
    for (let k = -3; k < 14; k++) {
      const px = x0 + (t - k * 2) * speed;
      if (px < x0 - 10 || px > x1 + 40) continue;
      // raw events before the pipeline, clean rounds after it, map files after that
      const stage = px < xs[1] ? 0 : px < xs[2] ? 1 : 2;
      xs.forEach((nx, i) => {
        if (i > 0 && px > nx - 6 && px < nx + w + 6) glow[i] = Math.max(glow[i], Math.sin(Math.PI * clamp((px - nx + 6) / (w + 12))));
      });
      const py = y + h / 2;
      if (stage === 0) {
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        for (let j = 0; j < 3; j++) ctx.fillRect(px - 16 + j * 11 + Math.sin(t * 9 + j + k) * 2, py - 4 + ((j * 7 + k) % 3) * 3 - 3, 6, 6);
      } else {
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, TAU);
        ctx.fillStyle = rgb(stage === 1 ? YELLOW : ORANGE);
        ctx.fill();
      }
    }
    nodes.forEach(([a, sub], i) => {
      const lift = 4 * glow[i];
      card(xs[i], y, w, h, lift, glow[i] * 0.9);
      text(a, xs[i] + 18, y + 40 - lift, 22, 800, rgb(NAVY), { stretch: "semi-expanded" });
      text(sub, xs[i] + 18, y + 66 - lift, 15, 700, "rgb(214,85,40)");
    });
  }

  // ---- UNDER THE HOOD: the attacker's row of the sightline bit matrix, a defender, a smoke ----
  const G = { cols: 26, rows: 10, cell: 24, x: 88, y: 92 };
  const wall = new Set();
  const addWall = (c0, r0, c1, r1) => { for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) wall.add(`${c},${r}`); };
  addWall(0, 3, 10, 3); addWall(16, 3, 25, 3); addWall(5, 0, 6, 2); addWall(21, 0, 21, 2); addWall(20, 7, 21, 9); addWall(4, 7, 5, 9); addWall(12, 7, 13, 9);
  const defenders = [[19, 0], [24, 1]];
  // the route and the smoke in continuous cell units (x = 3.5 is the middle of column 3)
  const route = [[0.5, 5.5], [6, 5.5], [12, 5.1], [19, 5.5], [23.5, 5.5]];
  const smoke = { c: 13.5, r: 3.5, rad: 2.4 };
  const center = (c, r) => [G.x + (c + 0.5) * G.cell, G.y + (r + 0.5) * G.cell];
  function sees(a, b, withSmoke) {
    const n = 60;
    for (let i = 1; i < n; i++) {
      const c = lerp(a[0], b[0], i / n);
      const r = lerp(a[1], b[1], i / n);
      if (wall.has(`${Math.floor(c + 0.5)},${Math.floor(r + 0.5)}`)) return false;
    }
    if (withSmoke) {
      // the distance from the smoke's center to the segment, in cells
      const [ax, ay] = a;
      const [bx, by] = b;
      const [sc, sr] = [smoke.c - 0.5, smoke.r - 0.5];
      const k = clamp(((sc - ax) * (bx - ax) + (sr - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2));
      if (Math.hypot(ax + k * (bx - ax) - sc, ay + k * (by - ay) - sr) < smoke.rad) return false;
    }
    return true;
  }
  const routeLen = route.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - route[i][0], p[1] - route[i][1]), 0);
  function along(d) {
    for (let i = 1; i < route.length; i++) {
      const L = Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
      if (d <= L) return [lerp(route[i - 1][0], route[i][0], d / L), lerp(route[i - 1][1], route[i][1], d / L)];
      d -= L;
    }
    return route[route.length - 1];
  }
  // where along the route each cycle is first spotted (null: never), so the drawing is the rule
  function firstSpot(withSmoke) {
    for (let d = 0; d <= routeLen; d += 0.05) {
      const p = along(d);
      const cell = [Math.round(p[0] - 0.5), Math.round(p[1] - 0.5)];
      if (defenders.some((q) => sees(cell, q, false) && sees(p.map((v) => v - 0.5), q, withSmoke))) return d;
    }
    return null;
  }
  const SPOT = [firstSpot(false), firstSpot(true)];
  window.engineCheck = { spotted: SPOT, routeLen };
  function underTheHood(t) {
    const pal = PAL.night;
    sky(pal, t);
    clouds(pal, t, CLOUDS);
    title(pal, "UNDER THE HOOD", "right");
    // first run (9 s): spotted through the gap; second run (15 s): a smoke in the gap, and you reach the site
    const cyc = t < 9 ? 0 : 1;
    const c = cyc ? t - 9 : t;
    const len = cyc ? 15 : 9;
    const withSmoke = cyc === 1;
    const fade = 1 - ease((c - (len - 1.3)) / 0.7);
    const fadeIn = ease(c / 0.5);
    const speed = 3.2; // cells a second
    const spotAt = SPOT[cyc];
    const dRaw = Math.max(0, (c - 1.2) * speed);
    const d = Math.min(dRaw, spotAt ?? routeLen, routeLen);
    const spotted = spotAt !== null && dRaw >= spotAt;
    const p = along(d);
    const cell = [Math.round(p[0] - 0.5), Math.round(p[1] - 0.5)];
    ctx.save();
    ctx.globalAlpha = fade * fadeIn;
    // every cell; the ones that can see the attacker's cell (its row of the bit matrix) light up
    for (let col = 0; col < G.cols; col++) {
      for (let r = 0; r < G.rows; r++) {
        const [cx, cy] = [G.x + col * G.cell, G.y + r * G.cell];
        if (wall.has(`${col},${r}`)) {
          ctx.fillStyle = "rgba(120,150,240,0.55)";
          ctx.fillRect(cx, cy, G.cell, G.cell);
          continue;
        }
        const lit = c > 1 && sees(cell, [col, r], false);
        ctx.fillStyle = lit ? "rgba(255,255,255,0.34)" : "rgba(255,255,255,0.07)";
        ctx.fillRect(cx + 3, cy + 3, G.cell - 6, G.cell - 6);
      }
    }
    // the site
    const [sx, sy] = center(23, 5);
    ctx.fillStyle = rgb(ORANGE, 0.22);
    ctx.fillRect(sx - 36, sy - 36, 72, 72);
    text("A", sx, sy + 9, 26, 900, rgb(ORANGE), { align: "center", stretch: "expanded" });
    // the route
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath();
    route.forEach(([rc, rr], i) => {
      const [X, Y] = center(rc - 0.5, rr - 0.5);
      if (i) ctx.lineTo(X, Y);
      else ctx.moveTo(X, Y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    // the smoke, in the second run
    if (withSmoke) {
      const k = ease((c - 0.3) / 0.6);
      const [mx, my] = center(smoke.c - 0.5, smoke.r - 0.5);
      ctx.beginPath();
      ctx.arc(mx, my, smoke.rad * G.cell * k, 0, TAU);
      ctx.fillStyle = "rgba(225,232,255,0.55)";
      ctx.fill();
    }
    // defenders, and the line of sight that spots you
    const [ax, ay] = center(p[0] - 0.5, p[1] - 0.5);
    for (const q of defenders) {
      const [qx, qy] = center(q[0], q[1]);
      if (spotted && sees(cell, q, false) && sees(p.map((v) => v - 0.5), q, withSmoke)) {
        ctx.strokeStyle = rgb(ORANGE, 0.9);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(ax, ay);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(qx, qy, 8, 0, TAU);
      ctx.fillStyle = rgb(ORANGE);
      ctx.fill();
    }
    // the attacker
    if (spotted) {
      const k = clamp((dRaw - spotAt) / speed / 0.8);
      ctx.beginPath();
      ctx.arc(ax, ay, 10 + 22 * k, 0, TAU);
      ctx.strokeStyle = rgb(ORANGE, 1 - k);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(ax, ay, 9, 0, TAU);
    ctx.fillStyle = spotted ? rgb(ORANGE) : "#fff";
    ctx.fill();
    if (!spotted && dRaw >= routeLen) check(ax, ay - 34, 13, (dRaw - routeLen) / speed / 0.4);
    ctx.restore();
  }

  // ---- TESTING: the checks, ticked in turn ----
  function testing(t) {
    const pal = PAL.dusk;
    sky(pal, t);
    clouds(pal, t, CLOUDS);
    crossing(t, 4, 15, 50);
    title(pal, "TESTING", "left");
    const rows = ["Types, lint and unit tests", "Engine matches the Python reference", "Every page at nine window sizes", "34 reports, no overlapping text", "78 published numbers reproduced", "The live site, every map and team"];
    const x = 1060;
    const y = 72;
    const w = 652;
    const h = 276;
    card(x, y, w, h);
    const c = t % 12;
    const fade = 1 - ease((c - 10.8) / 0.6);
    rows.forEach((s, i) => {
      const ry = y + 42 + i * 40;
      const t0 = 0.8 + i * 0.85;
      const k = (c - t0 - 0.55) / 0.3;
      if (c > t0 && k < 0) {
        // working on it: a turning arc
        ctx.beginPath();
        ctx.arc(x + 36, ry - 7, 11, c * 9, c * 9 + 4.2);
        ctx.strokeStyle = rgb(NAVY, 0.55);
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (k < 0 || fade <= 0) {
        ctx.beginPath();
        ctx.arc(x + 36, ry - 7, 11, 0, TAU);
        ctx.strokeStyle = rgb(NAVY, 0.18);
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      check(x + 36, ry - 7, 13, Math.min(k, 1) * fade);
      text(s, x + 64, ry, 21, 600, rgb(NAVY, k > 0 && fade > 0 ? 1 : 0.55));
    });
  }

  const DRAW = { "quick-start": quickStart, architecture, "under-the-hood": underTheHood, testing };
  window.ready = (async () => {
    const f = new FontFace("Archivo", "url(https://banners.local/archivo.woff2)", { weight: "100 900", stretch: "62% 125%" });
    document.fonts.add(await f.load());
    // the Devpost banners' titles: "TECHNOLOGY" is 667 px wide at this size
    ctx.font = "900 100px Archivo";
    ctx.fontStretch = "expanded";
    TITLE = (100 * 667) / ctx.measureText("TECHNOLOGY").width;
  })();
  window.draw = (name, t) => {
    ctx.clearRect(0, 0, W, H);
    DRAW[name](t);
    return cv.toDataURL("image/png");
  };
}
