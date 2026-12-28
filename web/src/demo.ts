import { lab } from "./lab/store";
import { DATA_ROOT } from "./engine/load";

/**
 * ?demo=1 plays the video's story (docs/submission/video-script.md), about 2 minutes 32, on one
 * thread: an attack on C against G2 launches in the first seconds, Scout shows why (their
 * Razorvine), Beat this setup and Improve find a way around it, the report, Black Box, How It Works.
 * Effects that use randomness are seeded so every take looks the same. Captions never contain a
 * number: the numbers on screen are the real ones.
 */
export function isDemo(): boolean {
  return new URLSearchParams(window.location.search).has("demo");
}

export function seedRandom(seed = 1234) {
  let s = seed >>> 0;
  Math.random = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Step = [number, () => void | Promise<void>];

function waitFor(cond: () => boolean, ms = 20000): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => (cond() || performance.now() - start > ms ? resolve() : requestAnimationFrame(tick));
    tick();
  });
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string, i = 0) => document.querySelectorAll<T>(sel)[i] as T | undefined;
const click = (sel: string, i = 0) => $(sel, i)?.click();
/** Pick a team (and a map) in a page's sentence the way a person does: open the menu, type, press Enter. */
async function pickTeam(q: string) {
  click(".split-side .dd-btn");
  await waitFor(() => !!$(".dd-team input"), 3000);
  const input = $<HTMLInputElement>(".dd-team input");
  if (!input) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, q);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 500));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
}
async function pickMap(name: string) {
  click(".split-side .dd-btn", 1);
  await waitFor(() => !!$(".map-choice"), 3000);
  [...document.querySelectorAll<HTMLElement>(".map-choice")].find((b) => b.textContent?.includes(name))?.click();
}

/** The last card of the video: the name, the line and the overall result, read from the test results. */
async function endCard() {
  const se = await fetch(`${DATA_ROOT}/search-eval.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const s = se?.summary;
  const card = document.createElement("div");
  card.className = "demo-end";
  card.innerHTML = `<div><h1 class="wide">CRASH TEST</h1><p>Try the plan before the match.</p>${
    s ? `<p class="demo-end-n">On rounds it never saw: <b>${Math.round(s.original * 100)}%</b> to <b>${Math.round(s.best * 100)}%</b> of the way, across ${s.tests} attacks.</p>` : ""
  }</div>`;
  document.body.appendChild(card);
}

const habitButton = (text: string) => [...document.querySelectorAll<HTMLElement>(".habit")].find((b) => b.textContent?.includes(text));

let started = false;

export async function runDemo(caption: (text: string) => void) {
  // React runs effects twice in development; the sequence must run once
  if (started) return;
  started = true;
  seedRandom();
  await waitFor(() => !!lab.map && !!lab.team && !lab.loading);
  const steps: Step[] = [
    [0, () => {
      caption("Coaches plan attacks on a whiteboard. Crash Test runs them against every round the opponent really played.");
      const garage = lab.map?.presets.find((p) => p.title.includes("Garage"));
      if (garage) lab.loadPreset(garage);
    }],
    [2000, () => lab.launch()],
    [11000, () => caption("Where G2 spots this route into C, and how far it gets before they do.")],
    [17000, () => {
      caption("Scout: how G2 defends Haven, with the evidence.");
      window.location.hash = "#/scout";
    }],
    [21000, async () => {
      await waitFor(() => !!habitButton("Razorvine"), 6000);
      habitButton("Razorvine")?.click();
    }],
    [25000, () => caption("Their Vyse covers C Window, right on that route, with a Razorvine.")],
    [29000, () => click(".fp-btn")],
    [33000, () => click(".fp-btn")],
    [35000, () => {
      caption("Their Operator: how often, who holds it, where, how far forward.");
      click(".view-btn", 1);
    }],
    [41000, () => click(".op-where button", 2)],
    [45000, () => {
      caption("The rounds worth watching: minutes of video, not hours.");
      click(".view-btn", 2);
    }],
    [56000, () => {
      caption("Beat this setup.");
      click(".view-btn", 0);
    }],
    [57500, () => {
      const b = habitButton("Razorvine");
      if (b && b.getAttribute("aria-pressed") !== "true") b.click();
    }],
    [59000, () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Beat this setup")?.click()],
    [62000, () => caption("Their trap becomes an area in the Lab. The same route runs into it.")],
    [72000, () => caption("Improve searches routes, timing and smokes around it, on G2's older rounds.")],
    [84000, async () => {
      await waitFor(() => lab.search.phase === "done", 30000);
      caption("Scored on G2's newest rounds, which the search never used.");
    }],
    [90000, () => lab.search.phase === "done" && lab.showing === "better" && lab.useOriginal()],
    [93000, () => lab.search.phase === "done" && lab.useBest()],
    [97000, () => {
      caption("One page to take into the meeting.");
      click(".report-btn");
    }],
    [107000, () => {
      caption("Black Box: where G2's own attacks get spotted, from their real matches.");
      window.location.hash = "#/blackbox";
    }],
    [109000, () => pickMap("Haven")],
    [111000, () => pickTeam("G2")],
    [115000, () => click(".places button", 1)],
    [119000, () => {
      caption("");
      window.location.hash = "#/how";
    }],
    ...[1, 2, 3, 4, 9].map((k, i): Step => [121000 + i * 4200, () => click(".how2-dots button", k)]),
    [144000, () => {
      caption("");
      return endCard();
    }],
    [152000, () => undefined],
  ];

  const t0 = performance.now();
  for (const [at, fn] of steps) {
    const wait = at - (performance.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await fn();
  }
}
