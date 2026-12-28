import { describe, expect, it } from "vitest";
import { simulate } from "../src/engine/contact";
import type { MapData, TeamData, TrapZone } from "../src/engine/types";

// a map with no sightlines at all, so only the setup area can spot you
const map = { words: 1, vis: new Uint32Array(4), grid: { x0: 0, y0: 0 } } as unknown as MapData;
const n = 240;
const team = {
  n,
  step: 0.5,
  rounds: [{ end: 100 }, { end: 100 }, { end: 100 }],
  lostAt: new Float32Array([Infinity, Infinity, Infinity]),
  tracks: new Int16Array(3 * 10 * n * 2),
  defCells: new Int16Array(3 * 5 * n).fill(-1),
} as unknown as TeamData;

// walk along x at 4 m/s from 0 to 40 m: steps of 0.25 s
const steps = 41;
const pos = new Float32Array(steps * 2);
for (let k = 0; k < steps; k++) pos[2 * k] = k * 100;
const route = { pos, steps, cells: new Int16Array(steps).fill(-1), end: (steps - 1) * 0.25 };
const all = new Uint8Array([1, 1, 1]);

describe("setup areas", () => {
  // placed in round 0 before the round, in round 1 only at 8 s, never in round 2
  const trap: TrapZone = { id: "t", label: "Trapwire", x: 2000, y: 0, r: 500, up: new Float32Array([-20, 8, NaN]) };
  const { results, score } = simulate(map, team, all, [route], [], undefined, [trap]);
  it("spot you when you walk in after it went up", () => {
    expect(results[0].outcome).toBe("crash");
    expect(results[0].trap).toBe(0);
    expect(results[0].defender).toBe(-1);
    // the circle starts at x = 15 m, reached at step 16 (4 s)
    expect(results[0].step).toBe(16);
  });
  it("don't spot you before it went up", () => {
    // in round 1 you are through the circle (15 to 25 m, 4 to 6 s) before it goes up at 8 s
    expect(results[1].outcome).toBe("clean");
  });
  it("only count in rounds where it was placed", () => {
    expect(results[2].outcome).toBe("clean");
    expect(score.crashed).toBe(1);
  });
  it("are ignored when there are none", () => {
    const plain = simulate(map, team, all, [route], []);
    expect(plain.score.crashed).toBe(0);
  });
});
