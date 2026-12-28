import { describe, expect, it } from "vitest";
import { WheelSteps, wheelDelta } from "../src/ui/stepper";

/** A seeded random source so the noisy streams are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

type Ev = [number, number]; // [time ms, deltaY px]

/**
 * A trackpad swipe as macOS sends it: about 60 Hz, a finger phase that rises to a peak, then
 * momentum that decays for a second or more, with some jitter on every value.
 */
function swipe(t0: number, peak: number, dir = 1, seed = 1, fingerEvents = 8, decay = 0.94): Ev[] {
  const r = rng(seed);
  const out: Ev[] = [];
  let t = t0;
  for (let i = 1; i <= fingerEvents; i++) {
    const d = peak * Math.sin((i / fingerEvents) * (Math.PI / 2)) * (0.85 + 0.3 * r());
    out.push([t, dir * Math.max(1, d)]);
    t += 14 + 5 * r();
  }
  let d = peak;
  while (d >= 1) {
    d *= decay;
    out.push([t, dir * Math.max(1, Math.round(d * (0.9 + 0.2 * r())))]);
    t += 15 + 3 * r();
  }
  return out;
}

const run = (events: Ev[], s = new WheelSteps()) => {
  const moves: number[] = [];
  for (const [t, d] of events.sort((a, b) => a[0] - b[0])) {
    const m = s.feed(d, t);
    if (m) moves.push(m);
  }
  return moves;
};

describe("one wheel gesture moves one step", () => {
  it("a hard trackpad swipe with long momentum is one step", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const ev = swipe(0, 120 + seed * 6, 1, seed);
      expect(ev.length).toBeGreaterThan(60); // a second or more of momentum
      expect(run(ev)).toEqual([1]);
    }
  });
  it("a tiny swipe still moves one step", () => {
    expect(run([[0, 1], [16, 2], [33, 2], [50, 1]])).toEqual([1]);
    expect(run([[0, -1.2], [17, -1]])).toEqual([-1]);
  });
  it("two separate swipes are two steps, backwards too", () => {
    expect(run([...swipe(0, 90, 1, 3), ...swipe(3000, 90, 1, 4)])).toEqual([1, 1]);
    expect(run([...swipe(0, 90, -1, 5), ...swipe(3000, 40, -1, 6)])).toEqual([-1, -1]);
  });
  it("a second swipe during the first one's momentum is a second step", () => {
    const first = swipe(0, 140, 1, 7);
    // the hand comes back after 600 ms, while momentum still runs: the OS stops it, the new swipe begins
    const cut = first.filter(([t]) => t < 600);
    const lastT = cut[cut.length - 1][0];
    expect(run([...cut, ...swipe(lastT + 30, 120, 1, 8)])).toEqual([1, 1]);
  });
  it("a swipe back during momentum goes back", () => {
    const cut = swipe(0, 140, 1, 9).filter(([t]) => t < 500);
    const lastT = cut[cut.length - 1][0];
    expect(run([...cut, ...swipe(lastT + 25, 60, -1, 10)])).toEqual([1, -1]);
  });
  it("jitter at the very end of a swipe doesn't step back", () => {
    const ev = swipe(0, 100, 1, 11);
    const end = ev[ev.length - 1][0];
    ev.push([end + 16, -1], [end + 32, -1]);
    expect(run(ev)).toEqual([1]);
  });
  it("a mouse wheel: one notch is one step, a fast spin is one step, slow notches each step", () => {
    expect(run([[0, 100]])).toEqual([1]);
    expect(run([[0, 100], [40, 100], [80, 100], [120, 100], [160, 100]])).toEqual([1]);
    expect(run([[0, 100], [400, 100], [800, -100]])).toEqual([1, 1, -1]);
  });
  it("a swipe right after the last one's momentum ends, and slow late momentum events, still work", () => {
    const a = swipe(0, 110, 1, 12);
    // late momentum often arrives slower: stretch the tail to 40-90 ms between events
    let t = a[a.length - 1][0];
    for (let i = 0; i < 6; i++) a.push([(t += 40 + 10 * i), 1]);
    expect(run(a)).toEqual([1]);
    expect(run([...a, ...swipe(t + 120, 70, 1, 13)])).toEqual([1, 1]);
  });
  it("many swipes in a row, each after the last one's momentum, are as many steps", () => {
    const ev: Ev[] = [];
    let t = 0;
    for (let i = 0; i < 10; i++) {
      const s = swipe(t, 60 + 20 * (i % 4), 1, 20 + i, 6, 0.9);
      ev.push(...s);
      t = s[s.length - 1][0] + 260;
    }
    expect(run(ev)).toEqual(Array(10).fill(1));
  });
});

describe("wheel deltas", () => {
  it("are pixels, and sideways swipes are ignored", () => {
    expect(wheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 800)).toBe(48);
    expect(wheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 800)).toBe(800);
    expect(wheelDelta({ deltaX: 40, deltaY: 5, deltaMode: 0 }, 800)).toBe(0);
  });
});
