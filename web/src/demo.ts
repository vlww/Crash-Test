import { lab } from "./lab/store";
import { DATA_ROOT } from "./engine/load";

/**
 * ?demo=1 plays the video's story (docs/submission/video-script.md), about 2 minutes 32, on one
 * thread: an attack on C against G2 launches in the first seconds, Scout shows why (their
 * Razorvine), Beat this setup and Improve find a way around it, the report, Black Box, How It Works.
 * Effects that use randomness are seeded so every take looks the same. Captions never contain a
 * number: the numbers on screen are the real ones.
 *
 * For recording: ?demo=1&captions=0 plays it with no captions. All timing comes from setTimeout,
 * requestAnimationFrame and performance.now, so a recorder that controls the clock controls the demo;
 * a step that has to wait (for the search worker, say) pushes the rest back instead of rushing them,
 * and window.__demo = { step, of, name, done } says where it is.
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

/** Where the demo is, for a recorder: the step index, how many there are, its name, and whether it ended. */
export interface DemoState {
  step: number;
  of: number;
  name: string;
  done: boolean;
}
declare global {
  interface Window {
    __demo?: DemoState;
  }
}

export const demoCaptions = () => new URLSearchParams(window.location.search).get("captions") !== "0";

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

export async function runDemo(setCaption: (text: string) => void) {
  // React runs effects twice in development; the sequence must run once
  if (started) return;
  started = true;
  const caption = demoCaptions() ? setCaption : () => undefined;
  window.__demo = { step: -1, of: 0, name: "loading", done: false };
  seedRandom();
  await waitFor(() => !!lab.map && !!lab.team && !lab.loading && lab.leagueReady, Infinity);
  // the report is dated with the data's build date, so every take is the same on any day
  const se = await fetch(`${DATA_ROOT}/search-eval.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (se?.built) (window as unknown as { __demoDate?: string }).__demoDate = se.built;
  const steps: Step[] = [
    [0, () => {
      caption("Crash Test runs a plan against every round G2 really defended.");
      const garage = lab.map?.presets.find((p) => p.title.includes("Garage"));
      if (garage) lab.loadPreset(garage);
    }],
    [2000, () => lab.launch()],
    [11000, () => caption("Where G2 spots this route into C, and how far it gets first.")],
    [17000, () => {
      caption("Scout: how G2 defends Haven, with the evidence.");
      window.location.hash = "#/scout";
    }],
    [21000, async () => {
      await waitFor(() => !!habitButton("Razorvine"), 6000);
      habitButton("Razorvine")?.click();
    }],
    [25000, () => caption("Their Vyse puts a Razorvine at C Window, right on that route.")],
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
    [72000, () => caption("Improve tries routes, timing and smokes, chosen on older rounds.")],
    [84000, async () => {
      // the search runs in a worker: wait for it however long it takes
      await waitFor(() => lab.search.phase === "done", Infinity);
      caption("Scored on G2's newest rounds, which the search never used.");
    }],
    [90000, () => lab.search.phase === "done" && lab.showing === "better" && lab.useOriginal()],
    [93000, () => lab.search.phase === "done" && lab.useBest()],
    [97000, async () => {
      caption("One page to take into the meeting.");
      click(".report-btn");
      // the report is built, shown and zoomed into; the demo goes on only when it has closed
      await waitFor(() => !!document.querySelector(".demo-pdf"), Infinity);
      await waitFor(() => !document.querySelector(".demo-pdf"), Infinity);
    }],
    [108500, () => {
      caption("");
      window.location.hash = "#/blackbox";
    }],
    [109500, () => pickMap("Haven")],
    [111000, () => pickTeam("G2")],
    [113000, () => caption("Black Box: where G2's own attacks get spotted.")],
    [116000, () => click(".places button", 1)],
    [120000, () => {
      caption("");
      window.location.hash = "#/how";
    }],
    ...[1, 2, 3, 4, 9].map((k, i): Step => [122000 + i * 4200, () => click(".how2-dots button", k)]),
    [144000, () => {
      caption("");
      return endCard();
    }],
    [152000, () => undefined],
  ];

  // each step at its time from the start; a step that ran late pushes the rest back by as much, so
  // nothing is ever skipped or rushed
  let base = performance.now();
  window.__demo = { step: 0, of: steps.length, name: "start", done: false };
  for (let i = 0; i < steps.length; i++) {
    const [at, fn] = steps[i];
    const wait = base + at - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    else base -= wait;
    window.__demo = { step: i, of: steps.length, name: fn.name || `step ${i}`, done: false };
    await fn();
  }
  window.__demo = { step: steps.length - 1, of: steps.length, name: "end", done: true };
}
