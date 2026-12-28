import { describe, expect, it } from "vitest";
import { choose, chronoFolds, type Candidate } from "../src/engine/search";
import { fixTracks } from "../src/engine/load";
import { overlaps } from "../src/report/boxes";
import type { MapData, TeamData } from "../src/engine/types";

const cand = (id: number, train: number, folds: number[], smokes = 0): Candidate =>
  ({ id, route: { leave: 0, points: [] }, origin: "x", gen: 0, train, trainTested: 30, folds, smokes: Array.from({ length: smokes }, (_, i) => ({ id: `auto${i}`, x: 0, y: 0, r: 410, t0: 3, t1: 18 })) }) as Candidate;

describe("picking the better plan", () => {
  const original = cand(0, 0.4, [0.4, 0.4, 0.4]);
  it("prefers a gain in every slice of the older rounds over a bigger average from one lucky slice", () => {
    const lucky = cand(1, 0.55, [0.8, 0.45, 0.35]);
    const steady = cand(2, 0.5, [0.5, 0.5, 0.5]);
    expect(choose([original, lucky, steady], original, "max")).toBe(lucky);
    expect(choose([original, lucky, steady], original, "steady")).toBe(steady);
  });
  it("keeps your plan when nothing gains in every slice", () => {
    const a = cand(1, 0.6, [0.9, 0.5, 0.39]);
    expect(choose([original, a], original, "steady")).toBe(original);
  });
  it("needs a little more gain for each smoke", () => {
    const plain = cand(1, 0.5, [0.5, 0.5, 0.5]);
    const smoked = cand(2, 0.505, [0.505, 0.505, 0.505], 2);
    expect(choose([original, plain, smoked], original, "steady")).toBe(plain);
  });
});

describe("chronological slices", () => {
  it("cut on game boundaries, oldest first", () => {
    const rounds = [
      ["2025-01-01", "g1"], ["2025-01-01", "g1"], ["2025-02-01", "g2"], ["2025-02-01", "g2"],
      ["2025-03-01", "g3"], ["2025-03-01", "g3"], ["2025-04-01", "g4"], ["2025-04-01", "g4"], ["2025-05-01", "g5"],
    ].map(([date, game]) => ({ date, game }));
    const team = { rounds } as unknown as TeamData;
    const folds = chronoFolds(team, new Uint8Array(rounds.length).fill(1), 3);
    const games = folds.map((f) => [...new Set(rounds.filter((_, i) => f[i]).map((r) => r.game))]);
    expect(games.flat().length).toBe(5); // no game in two slices
    expect(games[0][0]).toBe("g1");
    expect(games[2][games[2].length - 1]).toBe("g5");
    expect(folds.reduce((a, f) => a + f.reduce((x, y) => x + y, 0), 0)).toBe(rounds.length);
  });
});

describe("positions inside walls", () => {
  // a 5 m square room with a 1 m pillar in the middle; nothing here comes from the match data
  const UNK = -32768;
  const DEAD = -32767;
  const map = {
    grid: { x0: 0, y0: 0, fine: 50, nx: 10, ny: 10, cell: 150, cnx: 4, cny: 4 },
    fineMask: new Uint8Array(100).fill(1),
    outline: [
      [[0, 0], [500, 0], [500, 500], [0, 500]],
      [[200, 200], [300, 200], [300, 300], [200, 300]],
    ],
    track: { step: 0.5, n: 3, unknown: UNK, dead: DEAD },
  } as unknown as MapData;
  it("moves a position in the pillar onto the floor, drops one far off the map, keeps the rest", () => {
    const tracks = new Int16Array(1 * 10 * 3 * 2).fill(UNK);
    const put = (k: number, x: number, y: number) => {
      tracks[2 * k] = x / 10;
      tracks[2 * k + 1] = y / 10;
    };
    put(0, 125, 125); // on the floor
    put(1, 250, 250); // in the pillar
    put(2, 5000, 5000); // far off the map
    const { moved, dropped } = fixTracks(map, tracks, 1, 3);
    expect(moved).toBe(1);
    expect(dropped).toBe(1);
    expect([tracks[0], tracks[1]]).toEqual([12, 12]); // unchanged
    const x = tracks[2] * 10;
    const y = tracks[3] * 10;
    expect(x < 200 || x > 300 || y < 200 || y > 300).toBe(true);
    expect(tracks[4]).toBe(UNK);
  });
});

describe("report overlap check", () => {
  it("finds overlapping text and text past the margins", () => {
    expect(overlaps([{ x: 50, y: 50, w: 100, h: 10, s: "a" }, { x: 120, y: 55, w: 50, h: 10, s: "b" }])).toEqual(['"a" overlaps "b"']);
    expect(overlaps([{ x: 50, y: 50, w: 100, h: 10, s: "a" }, { x: 160, y: 50, w: 50, h: 10, s: "b" }])).toEqual([]);
    expect(overlaps([{ x: 560, y: 50, w: 40, h: 10, s: "c" }])).toEqual(['"c" outside the margins']);
  });
});
