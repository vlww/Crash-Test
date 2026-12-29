import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(new URL("../../web/package.json", import.meta.url));
const { chromium } = require("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const web = path.join(root, "web");
const port = process.env.UI_TEST_PORT ?? "5199";
let base = `http://127.0.0.1:${port}`;
const viewports = [
  [1359, 769],
  [1440, 760],
  [1512, 827],
  [1920, 970],
  [2560, 1300],
  // narrow windows: the pages stack and may scroll, but nothing may be covered, cut off or grayed out
  [1089, 771],
  [1024, 768],
  [900, 800],
  [768, 1024],
];
const NARROW = 1100;

function rawDataDir() {
  if (process.env.STL_DATA_DIR) return path.resolve(process.env.STL_DATA_DIR);
  const worktrees = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" });
  const main = worktrees.match(/^worktree (.+)$/m)?.[1];
  assert.ok(main, "could not locate the main checkout with git worktree list");
  return path.resolve(path.dirname(main), "stl-hackathon-2026-grid-starter");
}

async function startServer(dataDir) {
  // the app may already be running on this port (npm run dev listens on localhost): use it as it is
  for (const host of ["127.0.0.1", "localhost"]) {
    try {
      if ((await fetch(`http://${host}:${port}`)).ok) {
        base = `http://${host}:${port}`;
        return null;
      }
    } catch {
      // nothing there: try the next, then start one
    }
  }
  const server = spawn(path.join(web, "node_modules/.bin/vite"), ["--host", "127.0.0.1", "--port", port, "--strictPort"], {
    cwd: web,
    env: { ...process.env, STL_DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stdout.setEncoding("utf8").on("data", (text) => (output += text));
  server.stderr.setEncoding("utf8").on("data", (text) => (output += text));
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error(`Vite exited before it was ready:\n${output}`);
    if (output.includes(`http://127.0.0.1:${port}`)) {
      try {
        const response = await fetch(base);
        if (response.ok) return server;
      } catch {
        // Vite printed its address before accepting connections.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 125));
  }
  server.kill("SIGTERM");
  throw new Error(`Vite did not start on port ${port}:\n${output}`);
}

const layoutCheck = (narrow) => {
  const issues = [];
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isHow = location.hash.includes("how");
  const scroller = document.querySelector(".page.fixed") ?? document.querySelector(".app");
  // on a narrow window the page may scroll; on a wide one it must not
  if (!narrow && !isHow && scroller && scroller.scrollHeight > scroller.clientHeight + 2) {
    issues.push(`page scrolls (${scroller.scrollHeight}px content in ${scroller.clientHeight}px)`);
  }
  // on a narrow window the panel stacks under the map: its dark band must not reach up over the map
  if (narrow) {
    const bandTop = (el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el, "::before").top || "0");
    const vis = (el) => el && el.getClientRects().length && getComputedStyle(el).display !== "none";
    const lab = document.querySelector(".lab-side.compact");
    const tools = document.querySelector(".toolbar-wrap");
    if (vis(lab) && vis(tools) && bandTop(lab) < tools.getBoundingClientRect().top - 6 - 1) issues.push("the side panel's band covers the map");
    const side = document.querySelector(".page.fixed .split-side");
    const map = document.querySelector(".page.fixed .split-map");
    if (vis(side) && vis(map) && side.getBoundingClientRect().top > map.getBoundingClientRect().bottom && bandTop(side) < map.getBoundingClientRect().bottom - 1) issues.push("the side panel's band covers the map");
    if (document.querySelector(".side-band") && vis(document.querySelector(".side-band"))) issues.push("the wide layout's band is showing on a narrow window");
  }

  const active = (el) => {
    if (el.closest(".sr-only, [aria-hidden='true'], [inert], .how2-slide:not(.on), .how2-titlebox:not(.on)")) return false;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0.03) return false;
    }
    return el.getClientRects().length > 0;
  };

  const textRects = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = node.textContent ?? "";
    const parent = node.parentElement;
    if (!parent || !text.trim() || !active(parent)) continue;
    const words = /\S+/g;
    let match;
    while ((match = words.exec(text))) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      for (const raw of range.getClientRects()) {
        if (raw.width < 1 || raw.height < 1) continue;
        let left = raw.left;
        let right = raw.right;
        let top = raw.top;
        let bottom = raw.bottom;
        let fullyClipped = false;
        let clippedBy = "";
        let inScroller = false;
        for (let ancestor = parent; ancestor; ancestor = ancestor.parentElement) {
          const style = getComputedStyle(ancestor);
          // on a narrow window, text in a container that scrolls can be scrolled to: it isn't cut off
          if (narrow && /(auto|scroll)/.test(style.overflowY) && ancestor.scrollHeight > ancestor.clientHeight + 2) {
            inScroller = true;
            break;
          }
          const clipsX = /(hidden|clip)/.test(style.overflowX);
          const clipsY = /(hidden|clip)/.test(style.overflowY);
          if (!clipsX && !clipsY) continue;
          const box = ancestor.getBoundingClientRect();
          if ((clipsX && (right <= box.left || left >= box.right)) || (clipsY && (bottom <= box.top || top >= box.bottom))) {
            fullyClipped = true;
            break;
          }
          if (clipsX && (left < box.left - 1 || right > box.right + 1)) {
            left = Math.max(left, box.left);
            right = Math.min(right, box.right);
            clippedBy ||= ancestor.className?.toString?.() || ancestor.tagName.toLowerCase();
          }
          if (clipsY && (top < box.top - 1 || bottom > box.bottom + 1)) {
            top = Math.max(top, box.top);
            bottom = Math.min(bottom, box.bottom);
            clippedBy ||= ancestor.className?.toString?.() || ancestor.tagName.toLowerCase();
          }
        }
        if (fullyClipped || right <= left || bottom <= top) continue;
        if (clippedBy) issues.push(`text is clipped by ${clippedBy}: “${match[0].slice(0, 36)}”`);
        if (raw.left < -1 || raw.right > width + 1 || (!inScroller && (raw.top < -1 || raw.bottom > height + 1))) {
          issues.push(`text leaves viewport: “${match[0].slice(0, 36)}” (${Math.round(raw.left)},${Math.round(raw.top)})`);
        }
        textRects.push({ node, text: match[0], layer: parent.closest(".dd-menu, .more-panel, .tool-panel, .fp-panel"), left, right, top, bottom });
      }
    }
  }

  let overlaps = 0;
  for (let i = 0; i < textRects.length && overlaps < 20; i++) {
    const a = textRects[i];
    for (let j = i + 1; j < textRects.length && overlaps < 20; j++) {
      const b = textRects[j];
      if (a.node === b.node || a.layer !== b.layer) continue;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlapX > 2 && overlapY > 2) {
        issues.push(`text overlaps: “${a.text.slice(0, 24)}” / “${b.text.slice(0, 24)}”`);
        overlaps++;
      }
    }
  }

  for (const popup of document.querySelectorAll(".dd-menu, .more-panel, .tool-panel, .fp-panel")) {
    if (!active(popup)) continue;
    const rect = popup.getBoundingClientRect();
    if (rect.left < -1 || rect.top < -1 || rect.right > width + 1 || rect.bottom > height + 1) {
      issues.push(`popup leaves viewport: ${popup.className} (${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)})`);
    }
  }
  return [...new Set(issues)];
};

const keyboardCheck = () => {
  const visible = (el) => {
    if (el.closest("[aria-hidden='true'], [inert], .how2-slide:not(.on), .how2-titlebox:not(.on)")) return false;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0.03) return false;
    }
    return el.getClientRects().length > 0;
  };
  const focusables = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1']), [role='button'], [role='link'], [role='tab'], [role='radio'], [role='checkbox'], [role='switch']")]
    .filter((el) => visible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true");
  focusables.forEach((el, i) => el.setAttribute("data-ui-audit-focus", String(i)));
  document.body.setAttribute("tabindex", "-1");
  document.activeElement?.blur();
  document.body.focus();
  return focusables.length;
};

test("all pages, menus, and panels fit and work by keyboard at every target viewport", async () => {
  const dataDir = rawDataDir();
  assert.ok(fs.existsSync(dataDir), `STL_DATA_DIR does not exist: ${dataDir}`);
  // the dev server serves data/build (the full build), else web/public/data (the demo copy)
  const dataRoot = [path.join(root, "data/build"), path.join(web, "public/data")].find((d) => fs.existsSync(path.join(d, "haven/map.json")));
  assert.ok(dataRoot, "build the data (see the README) or copy processed data to web/public/data before running this test");
  for (const team of ["96", "3429"]) {
    assert.ok(fs.existsSync(path.join(dataRoot, `haven/teams/${team}.coach.json`)), `processed Haven team ${team} coach data is missing from ${dataRoot}`);
  }

  const server = await startServer(dataDir);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const findings = [];
  try {
    for (const [width, height] of viewports) {
      const label = `${width}x${height}`;
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      let state = "startup";
      let screenshot = "";
      const diagnostics = [];
      page.on("console", (message) => {
        if (message.type() === "error") diagnostics.push(`${state}: console error: ${message.text()}`);
      });
      page.on("pageerror", (error) => diagnostics.push(`${state}: uncaught page error: ${error.message}`));

      const capture = async (issues) => {
        if (!issues.length) return;
        if (!screenshot) {
          const folder = path.join(root, "docs/junie-findings");
          fs.mkdirSync(folder, { recursive: true });
          const safe = state.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          screenshot = path.join(folder, `${safe}-${label}.png`);
          await page.screenshot({ path: screenshot, fullPage: false });
        }
        for (const issue of issues) findings.push(`${label} ${state}: ${issue} [${path.relative(root, screenshot)}]`);
      };

      const audit = async (name, action) => {
        state = name;
        screenshot = "";
        try {
          if (action) await action();
          await page.waitForTimeout(140);
          const layout = await page.evaluate(layoutCheck, width < NARROW);
          const count = await page.evaluate(keyboardCheck);
          const reached = new Set();
          for (let i = 0; i < count + 1; i++) {
            await page.keyboard.press("Tab");
            const active = await page.evaluate(() => document.activeElement?.getAttribute("data-ui-audit-focus"));
            if (active !== null) reached.add(active);
            if (reached.size === count) break;
          }
          const missing = [];
          for (let i = 0; i < count; i++) if (!reached.has(String(i))) missing.push(i);
          if (missing.length) {
            const names = await page.evaluate((indexes) => indexes.slice(0, 8).map((index) => {
              const el = document.querySelector(`[data-ui-audit-focus="${index}"]`);
              return `${el?.tagName.toLowerCase() ?? "?"}: ${(el?.getAttribute("aria-label") || el?.innerText || el?.textContent || "").trim().slice(0, 40)}`;
            }), missing);
            layout.push(`keyboard cannot reach ${missing.length} visible control(s): ${names.join("; ")}`);
          }
          const listboxIssues = await page.evaluate(() => [...document.querySelectorAll('[role="listbox"]')]
            .filter((box) => box.getClientRects().length && !box.closest("[aria-hidden='true'], [inert]"))
            .filter((box) => box.querySelector('[role="option"]'))
            .filter((box) => {
              const focusable = (el) => el && (el.tabIndex >= 0 || el.matches("button, input, select, textarea, a[href]"));
              return !focusable(box) && ![...box.querySelectorAll('[role="option"]')].some(focusable) && !box.closest(".dd-team")?.querySelector("input");
            })
            .map((box) => `listbox options cannot be reached by keyboard: ${box.getAttribute("aria-label") ?? "unnamed listbox"}`));
          layout.push(...listboxIssues);
          await page.evaluate(() => {
            document.querySelectorAll("[data-ui-audit-focus]").forEach((el) => el.removeAttribute("data-ui-audit-focus"));
            document.body.removeAttribute("tabindex");
          });
          await capture([...new Set(layout)]);
        } catch (error) {
          await capture([`could not inspect state: ${String(error.message).split("\n")[0]}`]);
        }
        if (diagnostics.length) await capture(diagnostics.splice(0));
      };

      try {
        await page.goto(`${base}/#/lab`, { waitUntil: "domcontentloaded" });
        await page.locator(".sentence .dd-btn").first().waitFor({ timeout: 60000 });
        await page.waitForFunction(() => window.__lab?.map && window.__lab?.plan, null, { timeout: 60000 });
        await audit("lab");

        for (const [index, menu] of ["map", "route", "team"].entries()) {
          await audit(`lab-menu-${menu}`, async () => {
            await page.locator(".sentence .dd-btn").nth(index).click();
            await page.locator(".dd-menu").waitFor({ timeout: 5000 });
          });
          await page.keyboard.press("Escape");
        }

        await page.evaluate(() => window.__lab.launch());
        await page.waitForFunction(() => window.__lab && window.__lab.playback.mode !== "flying" && !["running", "animating"].includes(window.__lab.search.phase), null, { timeout: 120000 });
        await page.locator(".toolbar .tool").first().waitFor({ timeout: 10000 });
        await audit("lab-launched");
        for (const [index, tool] of ["draw", "smoke", "timing", "team", "filters"].entries()) {
          await audit(`lab-tool-${tool}`, async () => {
            await page.locator(".toolbar .tool").nth(index).click();
            if (index >= 2) await page.locator(".tool-panel").waitFor({ timeout: 5000 });
          });
          await page.locator(".toolbar .tool").nth(index).click();
        }

        await page.goto(`${base}/#/blackbox`, { waitUntil: "domcontentloaded" });
        await page.locator(".split-side .dd-btn").first().waitFor({ timeout: 60000 });
        await audit("black-box");
        for (const [index, menu] of ["team", "map"].entries()) {
          await audit(`black-box-menu-${menu}`, async () => {
            await page.locator(".split-side .dd-btn").nth(index).click();
            await page.locator(".dd-menu").waitFor({ timeout: 5000 });
          });
          await page.keyboard.press("Escape");
        }
        await audit("black-box-place", async () => page.locator(".places button").nth(2).click());

        await page.goto(`${base}/#/scout`, { waitUntil: "domcontentloaded" });
        await page.locator(".split-side .dd-btn").first().waitFor({ timeout: 60000 });
        await audit("scout-habits");
        for (const [index, menu] of ["team", "side", "map"].entries()) {
          await audit(`scout-menu-${menu}`, async () => {
            await page.locator(".split-side .dd-btn").nth(index).click();
            await page.locator(".dd-menu").waitFor({ timeout: 5000 });
          });
          await page.keyboard.press("Escape");
        }
        await audit("scout-filters", async () => {
          await page.locator(".fp-btn").click();
          await page.locator(".fp-panel").waitFor({ timeout: 5000 });
        });
        await page.keyboard.press("Escape");
        if (await page.locator(".more .chip2").count()) {
          await audit("scout-more-abilities", async () => {
            await page.locator(".more .chip2").click();
            await page.locator(".more-panel").waitFor({ timeout: 5000 });
          });
          await page.keyboard.press("Escape");
        }
        for (const [index, view] of ["habits", "operator", "watch"].entries()) {
          await audit(`scout-${view}`, async () => page.locator(".view-btn").nth(index).click());
        }
        await audit("scout-attack", async () => {
          await page.locator(".split-side .dd-btn").nth(1).click();
          await page.locator(".dd-menu").waitFor({ timeout: 5000 });
          await page.locator('.dd-menu [role="option"]').nth(1).click();
          await page.locator(".view-btn").first().waitFor({ timeout: 5000 });
          await page.locator(".view-btn").first().click();
        });
        await audit("scout-every-team", async () => {
          await page.locator(".split-side .dd-btn").first().click();
          await page.locator(".dd-menu").waitFor({ timeout: 5000 });
          await page.locator('.dd-menu [role="option"]').first().click();
        });

        await page.goto(`${base}/#/how`, { waitUntil: "domcontentloaded" });
        await page.locator(".how2-dots button").first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1200);
        for (let step = 0; step < 11; step++) {
          await audit(`how-step-${step + 1}`, async () => page.locator(".how2-dots button").nth(step).click());
        }
      } catch (error) {
        state = "navigation";
        await capture([`could not reach requested UI state: ${String(error.message).split("\n")[0]}`]);
      }
      if (diagnostics.length) await capture(diagnostics.splice(0));
      await context.close();
    }
  } finally {
    await browser.close();
    if (server) {
      server.kill("SIGTERM");
      await Promise.race([once(server, "exit"), new Promise((resolve) => setTimeout(resolve, 2000))]);
    }
  }

  assert.equal(findings.length, 0, `UI audit found ${findings.length} issue(s):\n${findings.join("\n")}`);
});