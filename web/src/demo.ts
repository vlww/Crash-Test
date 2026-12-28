import { lab } from "./lab/store";

/**
 * ?demo=1 plays a fixed, repeatable sequence for recording the video (about 2 minutes 36).
 * Effects that use randomness are seeded so every take looks the same.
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

function scrollHow(step: number) {
  const el = document.querySelector(".how2-scroll") as HTMLElement | null;
  el?.scrollTo({ top: el.clientHeight * step, behavior: "smooth" });
}

let started = false;

export async function runDemo(caption: (text: string) => void) {
  // React runs effects twice in development; the sequence must run once
  if (started) return;
  started = true;
  seedRandom();
  await waitFor(() => !!lab.map && !!lab.team && !lab.loading);
  const best = () => lab.search.result?.best.smokes.find((q) => q.id.startsWith("auto")) ?? null;
  const steps: Step[] = [
    [0, () => caption("Pick a map, a route and an opponent.")],
    [3500, () => {
      caption("Launch runs it against every round G2 really defended.");
      lab.launch();
    }],
    [14000, () => caption("Where they usually spot you, and how far you get.")],
    [19000, () => {
      caption("Improve this attack tries hundreds of plans, smokes included, on G2's older rounds.");
      lab.improve();
    }],
    [30500, () => caption("The better plan adds two smokes. The sightlines through them are cut.")],
    [37000, () => caption("Scored on G2's latest rounds, which the search never used.")],
    [41000, () => lab.search.phase === "done" && lab.showing === "better" && lab.useOriginal()],
    [43500, () => lab.search.phase === "done" && lab.useBest()],
    [47000, () => {
      caption("Place your own smoke and the result updates at once.");
      const sm = best();
      lab.useOriginal();
      if (sm) window.setTimeout(() => lab.addSmoke(sm.x, sm.y), 1200);
    }],
    [56000, () => {
      caption("Or find the best way in: every real pro route we have, against G2.");
      lab.findWays();
    }],
    [62000, () => {
      if (lab.ways) {
        lab.ways.hover = 1;
        lab.emit();
      }
    }],
    [65000, () => lab.ways?.result && lab.pickWay(0)],
    [66500, () => lab.launch()],
    [77000, () => {
      caption("Black Box: where a team gets spotted, from its real matches.");
      window.location.hash = "#/blackbox";
    }],
    [83000, () => (document.querySelectorAll(".places button")[1] as HTMLElement | undefined)?.click()],
    [90000, () => {
      caption("Scout: a team's habits, with the evidence.");
      window.location.hash = "#/scout";
    }],
    [95000, () => (document.querySelectorAll(".habit")[1] as HTMLElement | undefined)?.click()],
    [101000, () => {
      caption("");
      window.location.hash = "#/how";
    }],
    ...Array.from({ length: 10 }, (_, i): Step => [104000 + i * 4800, () => scrollHow(i + 1)]),
    [156000, () => caption("")],
  ];

  const t0 = performance.now();
  for (const [at, fn] of steps) {
    const wait = at - (performance.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await fn();
  }
}
