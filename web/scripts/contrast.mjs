// Text contrast measured on the rendered page, not the CSS: the sky behind the text is a canvas,
// which an accessibility checker can't see. For every visible piece of text, the background is the
// median of the pixels in its box that aren't text-coloured; the ratio is WCAG's.
// Flags text under 4.5:1 (3:1 for large text).   node scripts/contrast.mjs [WxH]   (app running)
// On a narrow window the page scrolls: each state is measured a screen at a time down to its end.
import { chromium } from "playwright";

const base = process.env.CT_URL ?? "http://localhost:5199";
const idle = (p) => p.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase), null, { timeout: 120000 });
const states = [
  ["lab", async (p) => { await p.goto(base + "/#/lab"); await p.waitForTimeout(2500); }],
  ["lab-result", async (p) => { await p.evaluate(() => window.__lab.launch()); await p.waitForTimeout(800); await idle(p); await p.waitForTimeout(600); }],
  ["lab-improved", async (p) => { await p.evaluate(() => window.__lab.improve()); await p.waitForTimeout(800); await idle(p); await p.waitForTimeout(3500); }],
  ["lab-ways", async (p) => { await p.evaluate(() => window.__lab.findWays()); await p.waitForFunction(() => window.__lab.ways?.phase === "done", null, { timeout: 60000 }); await p.waitForTimeout(600); }],
  ["scout", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); }],
  ["scout-op", async (p) => { await p.click(".view-btn >> nth=1"); await p.waitForTimeout(800); }],
  ["scout-watch", async (p) => { await p.click(".view-btn >> nth=2"); await p.waitForTimeout(1500); }],
  ["blackbox", async (p) => { await p.goto(base + "/#/blackbox"); await p.waitForTimeout(3500); }],
  ...[0, 1, 5, 9, 10].map((k) => [`how-${k}`, async (p) => { if (k === 0) { await p.goto(base + "/#/how"); await p.waitForTimeout(3000); } await p.click(`.how2-dots button >> nth=${k}`); await p.waitForTimeout(1800); }]),
];

const lum = ([r, g, b]) => {
  const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

const b = await chromium.launch({ channel: "chrome", headless: true });
const [VW, VH] = (process.argv[2] ?? "1512x827").split("x").map(Number);
const p = await b.newPage({ viewport: { width: VW, height: VH } });
let bad = 0;
const measure = async (name, root) => {
  const items = await p.evaluate((root) => {
    const out = [];
    const walker = document.createTreeWalker(root ? document.querySelector(root) : document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.textContent.trim();
      if (t.length < 2) continue;
      const el = n.parentElement;
      if (el.closest(".how2-slide:not(.on), .how2-titlebox:not(.on), [aria-hidden='true'], .sr-only, canvas")) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || Number(s.opacity) < 0.3) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const rect = r.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4 || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) continue;
      let op = 1;
      for (let a = el; a; a = a.parentElement) op *= Number(getComputedStyle(a).opacity);
      if (op < 0.5) continue;
      const m = s.color.match(/[\d.]+/g).map(Number);
      const size = parseFloat(s.fontSize);
      const weight = Number(s.fontWeight);
      out.push({ t: t.slice(0, 40), x: Math.max(0, rect.left), y: Math.max(0, rect.top), w: Math.min(innerWidth, rect.right) - Math.max(0, rect.left), h: Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top), color: m.slice(0, 3), alpha: m[3] ?? 1, large: size >= 24 || (size >= 18.66 && weight >= 700) });
    }
    return out;
  }, root);
  const png = await p.screenshot();
  const img = await p.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = im.width;
    c.height = im.height;
    c.getContext("2d").drawImage(im, 0, 0);
    window.__shot = c.getContext("2d");
    return [im.width, im.height];
  }, png.toString("base64"));
  void img;
  const results = await p.evaluate((items) => {
    const g = window.__shot;
    return items.map((it) => {
      const d = g.getImageData(Math.round(it.x), Math.round(it.y), Math.max(1, Math.round(it.w)), Math.max(1, Math.round(it.h))).data;
      const px = [];
      for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
      return { ...it, px };
    });
  }, items);
  const fails = [];
  for (const r of results) {
    // background: pixels far from the text colour; take their median by luminance
    const far = r.px.filter((q) => Math.abs(q[0] - r.color[0]) + Math.abs(q[1] - r.color[1]) + Math.abs(q[2] - r.color[2]) > 90);
    if (far.length < r.px.length * 0.3) continue;
    far.sort((a, c) => lum(a) - lum(c));
    const bg = far[Math.floor(far.length / 2)];
    // the text colour as drawn (alpha over the background)
    const fg = r.color.map((c, i) => c * r.alpha + bg[i] * (1 - r.alpha));
    const cr = ratio(fg, bg);
    const need = r.large ? 3 : 4.5;
    if (cr < need) fails.push(`"${r.t}" ${cr.toFixed(2)}:1 (needs ${need})`);
  }
  // fixed motion makes this a sample; report each text once
  const u = [...new Set(fails)];
  bad += u.length;
  console.log(u.length ? `✗ ${name}: ${u.length}\n    ${u.slice(0, 12).join("\n    ")}` : `✓ ${name}`);
};

// measure a state, and on a page that scrolls, each further screen of it down to its end
const measureAll = async (name) => {
  const scroller = () =>
    p.evaluate(() => {
      // only the visible page's scroller is marked (the Lab stays mounted, hidden, on other pages)
      document.querySelectorAll("[data-contrast-scroller]").forEach((e) => e.removeAttribute("data-contrast-scroller"));
      const s = [...document.querySelectorAll(".app.scroll, .page.fixed")].find((e) => e.getBoundingClientRect().height > 0 && e.scrollHeight > e.clientHeight + 2);
      if (!s) return null;
      s.setAttribute("data-contrast-scroller", "");
      return { top: s.scrollTop, max: s.scrollHeight - s.clientHeight, step: Math.round(s.clientHeight * 0.8) };
    });
  await measure(name, null);
  let s = await scroller();
  let k = 1;
  while (s && s.top < s.max && k < 12) {
    await p.evaluate((step) => (document.querySelector("[data-contrast-scroller]").scrollTop += step), s.step);
    await p.waitForTimeout(250);
    await measure(`${name} (scrolled ${k++})`, null);
    s = await scroller();
  }
  await p.evaluate(() => {
    const e = document.querySelector("[data-contrast-scroller]");
    if (e) e.scrollTop = 0;
  });
};

// rows that change on hover: hover one that isn't selected, and one that is
const ROWS = [".habit", ".way", ".watch-list button", ".op-where button", ".places button", ".view-btn", ".fchip"];
for (const [name, go] of states) {
  await go(p);
  await measureAll(name);
  for (const sel of ROWS) {
    const n = await p.$$eval(sel, (els) => els.filter((e) => e.getBoundingClientRect().width > 0).length);
    if (!n) continue;
    for (const pressed of [false, true]) {
      const i = await p.$$eval(sel, (els, pressed) => els.findIndex((e) => e.getBoundingClientRect().width > 0 && (e.getAttribute("aria-pressed") === "true") === pressed), pressed);
      if (i < 0) continue;
      await p.hover(`${sel} >> nth=${i}`);
      await p.waitForTimeout(250);
      await p.evaluate(([sel, i]) => document.querySelectorAll(sel)[i].setAttribute("data-hovered", "1"), [sel, i]);
      await measure(`${name} hover ${sel}${pressed ? " (selected)" : ""}`, "[data-hovered]");
      await p.evaluate(() => document.querySelector("[data-hovered]")?.removeAttribute("data-hovered"));
    }
  }
  await p.mouse.move(2, 2);
}
await b.close();
console.log(bad ? `${bad} low-contrast texts` : "every text passes WCAG AA contrast on the real background");
process.exit(bad ? 1 : 0);
