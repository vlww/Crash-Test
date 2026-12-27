import { lab } from "./lab/store";

/**
 * ?demo=1 plays a fixed, repeatable sequence for recording the video (about 2 minutes 30).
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

export async function runDemo(caption: (text: string) => void) {
  seedRandom();
  await waitFor(() => !!lab.map && !!lab.team && !lab.loading);
  const presets = () => lab.map!.presets;
  const steps: Step[] = [
    [0, () => caption("Pick a map, a route and an opponent.")],
    [3500, () => {
      caption("Launch runs it against every round G2 really defended.");
      lab.launch();
    }],
    [14000, () => caption("Where they usually spot you, and how far you get.")],
    [20000, () => {
      caption("Now try a route to C.");
      const p = presets().find((x) => x.site === "C") ?? presets()[1];
      lab.loadPreset(p);
    }],
    [22500, () => lab.launch()],
    [33000, () => {
      caption("Improve this attack: hundreds of routes, tested on rounds the search didn't use.");
      lab.improve();
    }],
    [48000, () => caption("Switch between your route and the better one.")],
    [51000, () => lab.search.phase === "done" && lab.showing === "better" && lab.useOriginal()],
    [54000, () => lab.search.phase === "done" && lab.useBest()],
    [58000, () => {
      caption("Five players at once.");
      const tp = lab.map?.teamPresets?.[0];
      if (tp) lab.loadTeamPreset(tp);
    }],
    [60000, () => lab.launch()],
    [72000, () => {
      caption("Black Box: where a team keeps getting spotted, from its real matches.");
      window.location.hash = "#/blackbox";
    }],
    [80000, () => (document.querySelectorAll(".strip-bar")[24] as HTMLElement | undefined)?.click()],
    [88000, () => {
      caption("Scout: a team's habits, with the evidence.");
      window.location.hash = "#/scout";
    }],
    [93000, () => (document.querySelector(".habit") as HTMLElement | null)?.click()],
    [100000, () => {
      caption("");
      window.location.hash = "#/how";
    }],
    ...Array.from({ length: 9 }, (_, i): Step => [104000 + i * 5000, () => scrollHow(i + 1)]),
    [152000, () => caption("")],
  ];
  const t0 = performance.now();
  for (const [at, fn] of steps) {
    const wait = at - (performance.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await fn();
  }
}
