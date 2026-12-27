import { describe, expect, it } from "vitest";
import { attackerCells, simulate, type SimRoute } from "../src/engine/contact";
import { lostTrackTimes } from "../src/engine/load";
import { distances, kaplanMeier, minAtRisk, progressOf, restrictedMean } from "../src/engine/progress";
import { STEP } from "../src/engine/route";
import type { MapData, TeamData } from "../src/engine/types";

// ---------- a synthetic corridor (no match data) ----------
// 20 cells of 1.5 m in a row. A defender standing in the last cell sees cells 10..19.
const N = 20;
const UNK = -32768;
const DEAD = -32767;

function corridorMap(): MapData {
  const words = 1;
  const vis = new Uint32Array(N * words);
  for (let a = 0; a < N; a++) {
    vis[a] |= 1 << a;
    if (a >= 10) vis[a] |= 1 << 19;
    if (a === 19) for (let b = 10; b < N; b++) vis[a] |= 1 << b;
  }
  return {
    grid: { x0: 0, y0: 0, cell: 150, cnx: N, cny: 1, fine: 50, nx: 0, ny: 0 },
    nearestCell: Int16Array.from({ length: N }, (_, i) => i),
    words,
    vis,
    cells: N,
    track: { step: 0.5, n: 200, unknown: UNK, dead: DEAD },
  } as unknown as MapData;
}

/** rounds: [end time, time the defender dies (or Infinity)] */
function corridorTeam(_map: MapData, rounds: [number, number][]): TeamData {
  const n = 200;
  const R = rounds.length;
  const tracks = new Int16Array(R * 10 * n * 2).fill(DEAD);
  rounds.forEach(([end, death], r) => {
    for (let s = 0; s < n; s++) {
      const t = s * 0.5;
      const i = ((r * 10 + 0) * n + s) * 2;
      if (t > end) {
        tracks[i] = UNK;
        tracks[i + 1] = UNK;
      } else if (t >= death) {
        tracks[i] = DEAD;
        tracks[i + 1] = DEAD;
      } else {
        tracks[i] = Math.round((19.5 * 150) / 10);
        tracks[i + 1] = Math.round(75 / 10);
      }
    }
  });
  const defCells = new Int16Array(R * 5 * n).fill(-1);
  for (let r = 0; r < R; r++)
    for (let s = 0; s < n; s++) {
      const i = ((r * 10 + 0) * n + s) * 2;
      if (tracks[i] !== UNK && tracks[i] !== DEAD) defCells[(r * 5 + 0) * n + s] = 19;
    }
  return {
    team: "corridor",
    rounds: rounds.map(([end], r) => ({ end, date: `2025-01-${String(1 + (r % 28)).padStart(2, "0")}`, game: `g${r}`, key: `k${r}` })),
    tracks,
    n,
    step: 0.5,
    defCells,
    lostAt: lostTrackTimes(tracks, R, n, 0.5, UNK, DEAD),
  } as unknown as TeamData;
}

/** Run from cell 0 to cell 19 at rifle speed after waiting `leave` seconds. */
function corridorRoute(map: MapData, leave: number): SimRoute & { dist: Float64Array; length: number } {
  const speed = 540;
  const L = 19 * 150;
  const end = leave + L / speed;
  const steps = Math.floor(end / STEP) + 1;
  const pos = new Float32Array(steps * 2);
  for (let k = 0; k < steps; k++) {
    const t = k * STEP;
    const x = 75 + Math.max(0, Math.min(L, (t - leave) * speed));
    pos[2 * k] = x;
    pos[2 * k + 1] = 75;
  }
  const dist = distances(pos, steps);
  return { pos, steps, cells: attackerCells(map, pos, steps), end, dist, length: dist[steps - 1] };
}

function score(map: MapData, team: TeamData, route: ReturnType<typeof corridorRoute>) {
  const include = new Uint8Array(team.rounds.length).fill(1);
  const { results, score } = simulate(map, team, include, [route], []);
  return { progress: progressOf(results, include, route.dist, route.length), naive: score.rate };
}

describe("Kaplan–Meier over distance", () => {
  it("matches the plain average when nothing is censored", () => {
    const obs = [100, 200, 300, 400].map((d) => ({ d, event: true }));
    const c = kaplanMeier(obs, 1000, 0);
    expect(restrictedMean(c, 1000)).toBeCloseTo((100 + 200 + 300 + 400) / 4 / 1000, 10);
  });

  it("keeps censored rounds only up to where they stop", () => {
    // classic example: events at 2, 4, 6; censored at 3 and 5 (route length 10)
    const obs = [
      { d: 2, event: true },
      { d: 3, event: false },
      { d: 4, event: true },
      { d: 5, event: false },
      { d: 6, event: true },
    ];
    const c = kaplanMeier(obs, 10, 0);
    const want = [0.8, 0.8 * (2 / 3), 0];
    Array.from(c.s).forEach((v, i) => expect(v).toBeCloseTo(want[i], 12));
  });

  it("cuts the curve where too few rounds are left", () => {
    const obs = [...Array.from({ length: 18 }, (_, i) => ({ d: 10 + i, event: true })), { d: 100, event: false }, { d: 100, event: false }];
    const c = kaplanMeier(obs, 100, minAtRisk(obs.length));
    expect(c.horizon).toBeLessThan(100);
  });
});

describe("waiting until rounds end can't raise the score", () => {
  const map = corridorMap();
  // 100 rounds ending between 10 s and 60 s. In the 10 longest, the defender is dead from 40 s on,
  // so a plan that only arrives late meets him only in rounds where he is already gone.
  const rounds: [number, number][] = Array.from({ length: 100 }, (_, i) => {
    const end = 10 + i * 0.5;
    return [end, end > 55 ? 40 : Infinity];
  });
  const team = corridorTeam(map, rounds);
  const early = score(map, team, corridorRoute(map, 0));
  const late = score(map, team, corridorRoute(map, 45));

  it("the naive 'clean among finished rounds' score is fooled", () => {
    // 0% for the early plan, 37.5% for the late one: rounds that ended early simply drop out
    expect(late.naive).toBeGreaterThan(early.naive + 0.3);
  });

  it("the distance score is not", () => {
    expect(late.progress.share).toBeLessThanOrEqual(early.progress.share + 1e-9);
    expect(late.progress.censored).toBeGreaterThan(50);
  });

  it("an early plan scores the distance to the first visible cell", () => {
    // spotted on entering cell 10: about 9.5 of 19 cells in
    expect(early.progress.share).toBeGreaterThan(0.45);
    expect(early.progress.share).toBeLessThan(0.55);
  });
});
