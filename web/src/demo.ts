import { lab } from "./lab/store";

/**
 * ?demo=1 plays the video's story (docs/submission/video-script.md), about 2 minutes 40:
 * Launch in the first seconds, then scout G2, beat their setup, improve the plan, get the report,
 * and How It Works. Effects that use randomness are seeded so every take looks the same.
 * Captions never contain a number: the numbers on screen are the real ones.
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
    const t0 = performance.now();
    const tick = () => (cond() || performance.now() - t0 > ms ? resolve() : requestAnimationFrame(tick));
    tick();
  });
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string, i = 0) => document.querySelectorAll<T>(sel)[i] as T | undefined;
const click = (sel: string, i = 0) => $(sel, i)?.click();

/** Pick a team in Scout's sentence the way a person does: open the menu, type, press Enter. */
async function scoutTeam(q: string) {
  click(".split-side .dd-btn");
  await waitFor(() => !!$(".dd-team input"), 3000);
  const input = $<HTMLInputElement>(".dd-team input");
  if (!input) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, q);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 600));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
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
    [0, () => caption("Attack Haven through A Long against G2 Esports.")],
    [1500, () => lab.launch()],
    [11000, () => caption("Every round G2 really defended there. Where they spot you, and how far you get.")],
    [17000, () => caption("Coaches plan this on a whiteboard. Crash Test lets them try it first.")],
    [24000, () => {
      caption("Scout: how G2 defends Haven, with the evidence.");
      window.location.hash = "#/scout";
    }],
    [26500, () => scoutTeam("G2")],
    [33000, () => click(".fp-btn")],
    [37500, () => click(".fp-btn")],
    [40000, () => {
      caption("Their Operator: how often, who holds it, where, how far forward.");
      click(".view-btn", 1);
    }],
    [48000, () => click(".op-where button", 2)],
    [51000, () => {
      caption("The rounds worth watching, with the moment to look for.");
      click(".view-btn", 2);
    }],
    [62000, () => {
      caption("Their Vyse Razorvine at C Window.");
      click(".view-btn", 0);
    }],
    [63500, () => habitButton("Razorvine")?.click()],
    [67500, () => {
      caption("Beat this setup: their trap becomes an area in the Lab.");
      [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Beat this setup")?.click();
    }],
    [80000, () => caption("Improve searches routes, timing and smokes around it, on G2's older rounds.")],
    [92000, async () => {
      await waitFor(() => lab.search.phase === "done", 30000);
      caption("Scored on G2's newest rounds, which the search never used.");
    }],
    [100000, () => lab.search.phase === "done" && lab.showing === "better" && lab.useOriginal()],
    [102500, () => lab.search.phase === "done" && lab.useBest()],
    [106000, () => {
      caption("One page to take into the meeting.");
      click(".report-btn");
    }],
    [114000, () => {
      caption("");
      window.location.hash = "#/how";
    }],
    ...Array.from({ length: 10 }, (_, i): Step => [117000 + i * 4000, () => click(".how2-dots button", i + 1)]),
    [160000, () => caption("")],
  ];

  const t0 = performance.now();
  for (const [at, fn] of steps) {
    const wait = at - (performance.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await fn();
  }
}
