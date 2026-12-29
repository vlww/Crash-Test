// Before-and-after screenshots for docs/proof/: node scripts/proof.mjs <set> <before|after> [WxH]
// Only the app's own page is captured (no browser chrome, files or folders).
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [set, when = "after", size = "1359x769"] = process.argv.slice(2);
const [w, h] = size.split("x").map(Number);
const base = process.env.CT_URL ?? "http://localhost:5199";
const out = path.resolve(import.meta.dirname, "..", "..", "docs", "proof");
fs.mkdirSync(out, { recursive: true });

const idle = (p) => p.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase) && window.__lab.ways?.phase !== "running", null, { timeout: 120000 });
const howStep = (k) => async (p) => {
  await p.evaluate((k) => {
    const dot = document.querySelectorAll(".how2-dots button")[k];
    if (dot) dot.click();
    else {
      const el = document.querySelector(".how2-scroll");
      el?.scrollTo(0, el.clientHeight * k + el.clientHeight * 0.35); // mid-scroll, where the old text slid
    }
  }, k);
  await p.waitForTimeout(1900);
};

const SETS = {
  part1: [
    ["how-title", async (p) => { await p.goto(base + "/#/how"); await p.waitForTimeout(4000); }],
    ["how-step", howStep(3)],
    ["lab-route-menu", async (p) => { await p.goto(base + "/#/lab"); await p.waitForTimeout(2500); await p.click(".sentence .dd-btn >> nth=1"); await p.waitForTimeout(500); }],
    ["lab-ways", async (p) => { await p.keyboard.press("Escape"); await p.evaluate(() => window.__lab.findWays()); await p.waitForTimeout(500); await idle(p); await p.waitForTimeout(800); }],
    ["scout-more", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); await p.click(".habit >> nth=0"); await p.waitForTimeout(500); await p.click("text=More"); await p.waitForTimeout(400); }],
    ["scout-operator", async (p) => { await p.click("text=More"); await p.click("text=Operator"); await p.waitForTimeout(1200); }],
    ["blackbox", async (p) => { await p.goto(base + "/#/blackbox"); await p.waitForTimeout(3500); }],
  ],
  part2: [
    ["scout-habits", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); await pickTeam(p, "G2"); await p.click(".habit >> nth=0"); await p.waitForTimeout(600); }],
    ["scout-filters", async (p) => { await p.click(".fp-btn"); await p.waitForTimeout(500); }],
    ["scout-operator", async (p) => {
      await p.keyboard.press("Escape");
      await p.mouse.click(5, 300);
      if (await p.$(".view-btn")) await p.click(".view-btn >> nth=1");
      else await p.click("text=Operator");
      await p.waitForTimeout(1200);
    }],
    ["scout-watch", async (p) => { await p.click(".view-btn >> nth=2"); await p.waitForTimeout(5000); }],
    ["lab-filters", async (p) => {
      await p.goto(base + "/#/lab");
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__lab.launch());
      await p.waitForFunction(() => window.__lab.playback.mode === "done", null, { timeout: 60000 });
      await p.click(".toolbar .tool >> nth=4");
      await p.waitForTimeout(500);
    }],
    ["lab-beat-setup", async (p) => {
      await p.goto(base + "/#/scout");
      await p.waitForTimeout(3500);
      await pickTeam(p, "G2");
      const labels = await p.$$eval(".habit .habit-label", (els) => els.map((e) => e.textContent));
      await p.click(`.habit >> nth=${Math.max(0, labels.findIndex((l) => l.includes("Razorvine")))}`);
      await p.click("text=Beat this setup");
      await p.waitForFunction(() => window.__lab.search.phase === "done", null, { timeout: 120000 });
      await p.waitForTimeout(3500);
    }],
  ],
  part3: [
    ["lab-result-contrast", async (p) => {
      await p.goto(base + "/#/lab");
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__lab.launch());
      await p.waitForFunction(() => window.__lab.playback.mode === "done", null, { timeout: 60000 });
      await p.waitForTimeout(700);
    }],
    ["scout-contrast", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); }],
    ["how-proof-contrast", async (p) => {
      await p.goto(base + "/#/how");
      await p.waitForTimeout(3000);
      await p.evaluate(() => {
        const dot = document.querySelectorAll(".how2-dots button")[9];
        if (dot) dot.click();
        else {
          const el = document.querySelector(".how2-scroll");
          el?.scrollTo(0, el.clientHeight * 9);
        }
      });
      await p.waitForTimeout(2000);
    }],
    ["no-data", async (p) => {
      await p.route("**/data/**", (r) => r.fulfill({ status: 404, body: "" }));
      await p.goto(base + "/#/scout");
      await p.goto(base + "/#/lab");
      await p.reload();
      await p.waitForTimeout(3000);
    }],
  ],
  review: [
    ["lab-result", async (p) => {
      await p.goto(base + "/#/lab");
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__lab.launch());
      await p.waitForFunction(() => window.__lab.playback.mode === "done", null, { timeout: 60000 });
      await p.waitForTimeout(700);
    }],
    ["scout-first", async (p) => { await p.goto(base + "/#/scout"); await p.waitForTimeout(3500); }],
    ["scout-operator", async (p) => {
      if (await p.$(".view-btn")) await p.click(".view-btn >> nth=1");
      else if (await p.$("[role=tab]")) await p.click("[role=tab] >> nth=1");
      await p.waitForTimeout(1200);
    }],
  ],
  steps: [
    ["how-result-card", async (p) => {
      await p.goto(base + "/#/how");
      await p.waitForTimeout(2500);
      await p.click(".how2-dots button >> nth=9");
      await p.waitForTimeout(1800);
    }],
    ["how-last-slide", async (p) => {
      await p.goto(base + "/#/how");
      await p.waitForTimeout(2500);
      await p.click(".how2-dots button >> nth=10");
      await p.waitForTimeout(1800);
    }],
  ],
  junie: [
    ["lab-team-menu", async (p) => {
      await p.goto("about:blank");
      await p.goto(base + "/#/lab");
      await p.waitForFunction(() => window.__lab?.team && !window.__lab.loading);
      await p.locator(".sentence .dd-btn").nth(2).click();
      await p.waitForTimeout(500);
    }],
    ["scout-filter-panel", async (p) => {
      await p.goto("about:blank");
      await p.goto(base + "/#/scout");
      await p.waitForTimeout(3500);
      await p.click(".fp-btn");
      await p.waitForTimeout(500);
    }],
    ["scout-side-menu-keyboard", async (p) => {
      await p.goto("about:blank");
      await p.goto(base + "/#/scout");
      await p.waitForTimeout(3500);
      await p.locator(".split-side .dd-btn").nth(1).focus();
      await p.keyboard.press("Enter");
      await p.waitForTimeout(300);
      await p.keyboard.press("ArrowDown");
      await p.waitForTimeout(300);
    }],
  ],
  part3to5: [
    ["scout-watch-replay", async (p) => {
      await p.goto(base + "/#/scout");
      await p.waitForTimeout(3500);
      await p.click(".view-btn >> nth=2");
      await p.waitForTimeout(6500);
    }],
    ["scout-habits-ticks", async (p) => {
      await p.goto(base + "/#/scout");
      await p.waitForTimeout(3500);
    }],
    ["lab-improved", async (p) => {
      await p.goto(base + "/#/lab");
      await p.waitForFunction(() => window.__lab?.team && !window.__lab.loading);
      await p.evaluate(() => {
        window.__lab.launch();
        window.__lab.skipFlight();
        window.__lab.improve();
      });
      await p.waitForFunction(() => window.__lab.search.phase === "done", null, { timeout: 90000 });
      await p.waitForTimeout(1500);
    }],
    ["demo-caption-at-result", async (p) => {
      await p.goto(base + "/?demo=1");
      await p.waitForTimeout(13500);
    }],
  ],
  review2: [
    ["lab-ways", async (p) => {
      await p.goto(base + "/#/lab");
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__lab.findWays());
      await p.waitForFunction(() => window.__lab.ways?.phase === "done", null, { timeout: 60000 });
      await p.waitForTimeout(800);
    }],
    ["scout-filtered", async (p) => {
      await p.goto(base + "/#/scout");
      await p.waitForTimeout(3500);
      await pickTeam(p, "G2");
      await p.click(".fp-btn");
      await p.waitForTimeout(300);
      await p.click('.fchip:has-text("Operator")');
      await p.keyboard.press("Escape");
      await p.mouse.click(5, 300);
      await p.click(".habit >> nth=0");
      await p.waitForTimeout(800);
    }],
  ],
};

async function pickTeam(p, q) {
  await p.click(".split-side .dd-btn >> nth=0");
  await p.keyboard.type(q);
  await p.keyboard.press("Enter");
  await p.waitForTimeout(2500);
}

const list = SETS[set];
if (!list) throw new Error(`unknown set ${set}; one of ${Object.keys(SETS).join(", ")}`);
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
p.on("pageerror", (e) => console.log("pageerror", e.message));
for (const [name, go] of list) {
  try {
    await go(p);
    await p.screenshot({ path: path.join(out, `${set}-${name}-${when}.jpg`), type: "jpeg", quality: 82 });
    console.log("saved", `${set}-${name}-${when}.jpg`);
  } catch (e) {
    console.log("failed", name, e.message.split("\n")[0]);
  }
}
await b.close();
