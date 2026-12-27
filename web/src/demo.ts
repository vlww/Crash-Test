import { lab } from "./lab/store";

/**
 * ?demo=1 plays a fixed, repeatable sequence for recording the video.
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

export async function runDemo(caption: (text: string) => void) {
  seedRandom();
  await waitFor(() => !!lab.map && !!lab.team && !lab.loading);
  const steps: Step[] = [
    [0, () => caption("Draw an attack. Launch it against every round G2 really defended on Haven.")],
    [500, () => lab.launch()],
    [9500, () => caption("Drag any point and every round re-runs instantly.")],
    [10200, () => {
      const p = lab.plan!.route.points;
      const i = Math.min(3, p.length - 2);
      lab.movePoint(i, p[i].x - 250, p[i].y + 350);
    }],
    [12500, () => caption("Drop a smoke where it gets caught most.")],
    [13200, () => {
      const r = lab.results.findIndex((x) => x.outcome === "crash");
      const plan = lab.plan!;
      const k = r >= 0 ? lab.results[r].step : Math.floor(plan.timed.steps / 3);
      lab.addSmoke(plan.timed.pos[2 * k], plan.timed.pos[2 * k + 1]);
      lab.launch();
    }],
    [22500, () => caption("Improve this attack: hundreds of variations, scored on rounds the search never saw.")],
    [23000, () => lab.improve()],
    [34000, () => caption("Every crash is a real round. Click one to replay the moment.")],
    [34500, () => {
      const r = lab.results.findIndex((x, i) => lab.incl[i] && x.outcome === "crash");
      if (r >= 0) lab.selectRound(r);
    }],
    [41000, () => {
      lab.selectRound(-1);
      caption("Five players at once: who gets caught first, and when.");
      const tp = lab.map?.teamPresets?.[0];
      if (tp) lab.loadTeamPreset(tp);
      lab.launch();
    }],
    [52000, () => {
      caption("Scout: where they put utility, and what stands out, with the evidence.");
      window.location.hash = "#/scout";
    }],
    [60000, () => {
      caption("Black Box: Cloud9's real attacks, against only what each opponent had shown before.");
      window.location.hash = "#/blackbox";
    }],
    [68000, () => {
      caption("It was never given a map. It learned who can see whom from real kills.");
      window.location.hash = "#/how";
    }],
    [80000, () => caption("")],
  ];
  const t0 = performance.now();
  for (const [at, fn] of steps) {
    const wait = at - (performance.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await fn();
  }
}
