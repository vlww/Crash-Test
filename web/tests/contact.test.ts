import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { attackerCells, seenWithin, segmentHitsCircle, simulateRound } from "../src/engine/contact";
import { lostTrackTimes } from "../src/engine/load";
import type { MapData, RoundResult, TeamData } from "../src/engine/types";

// Synthetic fixture written by pipeline/tests/make_contact_fixture.py (no match data).
const fx = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../tests/fixtures/contact_cases.json"), "utf8"));

function b64(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "base64"));
}

function fixtureMap(): MapData {
  const vb = b64(fx.vis);
  return {
    grid: { ...fx.grid, fine: 50, nx: 0, ny: 0 },
    nearestCell: Int16Array.from(fx.nearest),
    words: fx.words,
    vis: new Uint32Array(vb.buffer, vb.byteOffset, vb.byteLength / 4),
    cells: fx.cells,
    track: { step: 0.5, n: fx.trackSteps, unknown: -32768, dead: -32767 },
  } as unknown as MapData;
}

function fixtureTeam(map: MapData): TeamData {
  const tb = b64(fx.tracks);
  const tracks = new Int16Array(tb.buffer, tb.byteOffset, tb.byteLength / 2);
  const n = fx.trackSteps;
  const R = fx.rounds;
  const defCells = new Int16Array(R * 5 * n).fill(-1);
  for (let r = 0; r < R; r++)
    for (let d = 0; d < 5; d++)
      for (let s = 0; s < n; s++) {
        const i = ((r * 10 + d) * n + s) * 2;
        const xv = tracks[i];
        if (xv === -32768 || xv === -32767) continue;
        const x = map.grid.x0 + xv * 10;
        const y = map.grid.y0 + tracks[i + 1] * 10;
        const ci = Math.floor((x - map.grid.x0) / map.grid.cell);
        const cj = Math.floor((y - map.grid.y0) / map.grid.cell);
        defCells[(r * 5 + d) * n + s] = ci < 0 || cj < 0 || ci >= map.grid.cnx || cj >= map.grid.cny ? -1 : map.nearestCell[ci * map.grid.cny + cj];
      }
  const rounds = fx.roundEnds.map((end: number) => ({ end }));
  const lostAt = lostTrackTimes(tracks, R, n, 0.5, -32768, -32767);
  return { team: "fixture", rounds, tracks, n, step: 0.5, defCells, lostAt } as unknown as TeamData;
}

describe("contact rule matches the Python reference", () => {
  const map = fixtureMap();
  const team = fixtureTeam(map);
  fx.cases.forEach((c: { routes: number[][][]; routeEnds: number[]; smokes: never[]; expected: RoundResult[] }, ci: number) => {
    it(`case ${ci}`, () => {
      const routes = c.routes.map((pts, q) => {
        const pos = Float32Array.from(pts.flat());
        return { pos, steps: pts.length, cells: attackerCells(map, pos, pts.length), end: c.routeEnds[q] };
      });
      const got = c.expected.map((_, r) => {
        const out = { outcome: "clean", step: -1, defender: -1, route: -1, censor: -1 } as RoundResult;
        simulateRound(map, team, r, routes, c.smokes, out);
        return out;
      });
      expect(got).toEqual(c.expected);
    });
  });
});

describe("smoke geometry", () => {
  it("blocks a line that passes through it", () => {
    expect(segmentHitsCircle(0, 0, 1000, 0, 500, 100, 200)).toBe(true);
    expect(segmentHitsCircle(0, 0, 1000, 0, 500, 300, 200)).toBe(false);
    expect(segmentHitsCircle(0, 0, 0, 0, 50, 0, 100)).toBe(true);
  });
});

describe("crossfires", () => {
  const map = fixtureMap();
  const team = fixtureTeam(map);
  it("count the defenders who see you within a second of the first sighting, the spotter included", () => {
    let checked = 0;
    fx.cases.forEach((c: { routes: number[][][]; routeEnds: number[]; smokes: never[]; expected: RoundResult[] }) => {
      const pts = c.routes[0];
      const pos = Float32Array.from(pts.flat());
      const rt = { pos, steps: pts.length, cells: attackerCells(map, pos, pts.length), end: c.routeEnds[0] };
      c.expected.forEach((e, r) => {
        if (e.outcome !== "crash" || e.route !== 0 || e.defender < 0) return;
        const n = seenWithin(map, team, r, rt, e.step, []);
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(5);
        // a zero-length window is the first sighting alone
        expect(seenWithin(map, team, r, rt, e.step, [], 0)).toBeGreaterThanOrEqual(1);
        checked++;
      });
    });
    expect(checked).toBeGreaterThan(0);
  });
});
