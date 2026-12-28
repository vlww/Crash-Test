import { describe, expect, it } from "vitest";
import { STEP_MS, WheelSteps, stepMs, wheelDelta } from "../src/ui/stepper";

/** A seeded random source so the noisy streams are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

type Ev = [number, number]; // [time ms, deltaY px]

/** A quick trackpad flick as macOS sends it: a short finger phase, then a second of decaying momentum. */
function flick(t0: number, dir: number, seed = 1): Ev[] {
  const r = rng(seed);
  const out: Ev[] = [];
  let t = t0;
  for (let i = 1; i <= 5; i++) {
    out.push([t, dir * 160 * Math.sin((i / 5) * (Math.PI / 2)) * (0.85 + 0.3 * r())]);
    t += 14 + 5 * r();
  }
  for (let d = 160; d >= 1; d *= 0.94) {
    out.push([t, dir * Math.max(1, Math.round(d * (0.9 + 0.2 * r())))]);
    t += 15 + 3 * r();
  }
  return out;
}
/** A steady scroll: the same small delta every frame for `ms`. */
const steady = (t0: number, dir: number, ms: number, d = 6): Ev[] => Array.from({ length: Math.floor(ms / 16) }, (_, i) => [t0 + i * 16, dir * d] as Ev);
/** The slow uneven trackpad scroll that used to move two: 75 events 33 ms apart, deltaY = 4 + 4 sin(i/6). */
const uneven = (t0: number, dir: number): Ev[] => Array.from({ length: 75 }, (_, i) => [t0 + i * 33, dir * (4 + 4 * Math.sin(i / 6))] as Ev);
/** A five-second scroll that speeds up and slows down, with jitter. */
function long(t0: number, dir: number, seed = 3): Ev[] {
  const r = rng(seed);
  const out: Ev[] = [];
  for (let t = 0; t < 5000; t += 12 + 10 * r()) out.push([t0 + t, dir * (1 + 30 * Math.abs(Math.sin(t / 700)) * r())]);
  return out;
}
/** One huge delta: a hard mouse spin reported as a single event. */
const huge = (t0: number, dir: number): Ev[] => [[t0, dir * 5000]];

const GESTURES: [string, (t0: number, dir: number) => Ev[]][] = [
  ["a quick flick with momentum", flick],
  ["a steady 2 s scroll", (t0, dir) => steady(t0, dir, 2000)],
  ["the slow uneven scroll", uneven],
  ["a 5 s scroll", (t0, dir) => long(t0, dir)],
  ["one huge delta", huge],
];

const run = (events: Ev[], s = new WheelSteps()) => {
  const moves: number[] = [];
  for (const [t, d] of events.sort((a, b) => a[0] - b[0])) {
    const m = s.feed(d, t, STEP_MS);
    if (m) moves.push(m);
  }
  return moves;
};
const end = (ev: Ev[]) => ev[ev.length - 1][0];

describe("one wheel gesture moves exactly one slide", () => {
  for (const [name, g] of GESTURES) {
    it(`${name}, down and up`, () => {
      expect(run(g(0, 1))).toEqual([1]);
      expect(run(g(0, -1))).toEqual([-1]);
    });
    it(`${name}, then another gesture 600 ms later, is two`, () => {
      const a = g(0, 1);
      expect(run([...a, ...g(end(a) + 600, 1)])).toEqual([1, 1]);
      const b = g(0, -1);
      expect(run([...b, ...g(end(b) + 600, -1)])).toEqual([-1, -1]);
    });
  }
  it("the uneven scroll really is uneven: near zero, then 8 px", () => {
    const d = uneven(0, 1).map(([, v]) => v);
    expect(Math.min(...d)).toBeLessThan(0.1);
    expect(Math.max(...d)).toBeGreaterThan(7.9);
  });
  it("a surge or a change of direction during a gesture doesn't unlock", () => {
    const a = flick(0, 1, 7).filter(([t]) => t < 500);
    expect(run([...a, ...flick(end(a) + 30, 1, 8)])).toEqual([1]);
    expect(run([...a, ...flick(end(a) + 30, -1, 9)])).toEqual([1]);
  });
  it("nothing moves until the slide animation ends, even after a quiet gap", () => {
    // at 300 ms it has been quiet long enough, but the 520 ms animation is still playing;
    // each notch restarts the wait, so 500 and 700 don't move either
    expect(run([[0, 100], [300, 100], [500, 100], [700, 100]])).toEqual([1]);
    // 300 ms after the last notch, with the animation long done, the next one moves
    expect(run([[0, 100], [300, 100], [500, 100], [700, 100], [1000, -100]])).toEqual([1, -1]);
  });
  it("tiny deltas before the first clear one don't block it", () => {
    expect(run([[0, 0.3], [16, 0.5], [33, 2]])).toEqual([1]);
  });
  it("a key, a swipe or a dot locks the wheel for its animation too", () => {
    const s = new WheelSteps();
    s.moved(0, STEP_MS);
    expect(s.feed(100, 300, STEP_MS)).toBe(0);
    expect(s.feed(100, 900, STEP_MS)).toBe(1);
  });
  it("reduced motion: no animation, so only the 250 ms quiet gap counts", () => {
    const s = new WheelSteps();
    expect(s.feed(100, 0, stepMs(1, true))).toBe(1);
    expect(s.feed(100, 300, stepMs(1, true))).toBe(1);
  });
});

describe("wheel deltas", () => {
  it("are pixels, and sideways swipes are ignored", () => {
    expect(wheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 800)).toBe(48);
    expect(wheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 800)).toBe(800);
    expect(wheelDelta({ deltaX: 40, deltaY: 5, deltaMode: 0 }, 800)).toBe(0);
  });
});
