/**
 * Nothing the app draws may sit on a wall, as the map draws walls (inside the island, outside every
 * wall block), on every map:
 * - every preset, team preset and library route, sampled every 10 cm, with no sample off the floor;
 * - the better plan Improve this attack finds for every preset against three teams;
 * - every recorded position after loading (the tracks fill gaps with straight lines that can cut a
 *   wall; those move onto the floor within 2 m or are dropped);
 * - the marks that sum up many positions: Black Box places and the report's spot markers.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/walls.task.test.ts
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildPath, drawnFloor, nearestFloor, timeRoute, Walker } from "../../src/engine/route";
import { attackerCells, simulate } from "../../src/engine/contact";
import { distances } from "../../src/engine/progress";
import type { MapData, Route } from "../../src/engine/types";
import { BUILD, hasBuild, loadMapNode, loadTeamNode } from "./common";
import { Searcher } from "../../src/engine/search";
import { straighten } from "../../src/lab/store";
import { spotsByPlace } from "../../src/lab/danger";

function floorTest(map: MapData) {
  const floor = drawnFloor(map);
  const { nx, ny, x0, y0, fine } = map.grid;
  return (x: number, y: number) => {
    const i = Math.floor((x - x0) / fine);
    const j = Math.floor((y - y0) / fine);
    return i >= 0 && j >= 0 && i < nx && j < ny && floor[i * ny + j] === 1;
  };
}

function offFloor(on: (x: number, y: number) => boolean, xy: Float64Array) {
  let bad = 0;
  for (let k = 2; k < xy.length; k += 2) {
    const L = Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]);
    const n = Math.max(1, Math.ceil(L / 10));
    for (let i = 0; i < n; i++) if (!on(xy[k - 2] + ((xy[k] - xy[k - 2]) * i) / n, xy[k - 1] + ((xy[k + 1] - xy[k - 1]) * i) / n)) bad++;
  }
  return bad;
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("nothing on walls", () => {
  it("checks routes, plans, positions and marks on every map", () => {
    const report: Record<string, Record<string, number | string[]>> = {};
    for (const m of ["haven", "lotus", "pearl", "split", "ascent"].filter((x) => fs.existsSync(path.join(BUILD, x, "map.json")))) {
      const map = loadMapNode(m);
      const on = floorTest(map);
      const w = new Walker(map);
      const worst: string[] = [];
      // routes
      const routes: [string, Route][] = [
        ...map.presets.map((p) => [`preset ${p.title}`, straighten(p)] as [string, Route]),
        ...(map.teamPresets ?? []).flatMap((t) => t.routes.map((r, i) => [`team ${t.title} ${i}`, r] as [string, Route])),
        ...map.library.map((r, i) => [`library ${i}`, r] as [string, Route]),
      ];
      let routesOnWalls = 0;
      for (const [name, r] of routes) {
        const bad = offFloor(on, buildPath(w, r).xy);
        if (bad) {
          routesOnWalls++;
          if (worst.length < 5) worst.push(`${name}: ${bad} samples`);
        }
      }
      // Improve this attack, and the report's spot markers, for three teams
      let improved = 0;
      let improvedOnWalls = 0;
      let markers = 0;
      let markersOnWalls = 0;
      let positions = 0;
      let positionsOnWalls = 0;
      for (const t of map.teams.filter((x) => x.rounds >= 70).slice(0, 3)) {
        const team = loadTeamNode(map, t.id);
        for (let k = 0; k < team.rounds.length * 10 * team.n; k++) {
          const xv = team.tracks[2 * k];
          if (xv === map.track.unknown || xv === map.track.dead) continue;
          positions++;
          if (!on(map.grid.x0 + xv * 10, map.grid.y0 + team.tracks[2 * k + 1] * 10)) positionsOnWalls++;
        }
        const include = new Uint8Array(team.rounds.length).fill(1);
        const s = new Searcher(map, team);
        for (const p of map.presets) {
          const res = s.run(straighten(p), include, [], map.library, { seed: 7 });
          const xy = buildPath(w, res.best.route).xy;
          improved++;
          if (offFloor(on, xy)) {
            improvedOnWalls++;
            if (worst.length < 8) worst.push(`improved ${p.title} vs ${t.name}`);
          }
          for (const sm of res.best.smokes) {
            markers++;
            if (!on(sm.x, sm.y)) markersOnWalls++;
          }
          const path0 = buildPath(w, straighten(p));
          const timed = timeRoute(path0, straighten(p));
          const sim = { pos: timed.pos, steps: timed.steps, cells: attackerCells(map, timed.pos, timed.steps), end: timed.end };
          const { results } = simulate(map, team, include, [sim], []);
          const dist = distances(timed.pos, timed.steps);
          const plan = { route: straighten(p), path: path0, timed, sim, dist, length: dist[timed.steps - 1] };
          for (const sp of spotsByPlace(map, team, [plan], results, include)) {
            markers++;
            if (!on(sp.x, sp.y)) markersOnWalls++;
          }
        }
      }
      // Black Box places
      const bbDir = path.join(BUILD, m, "blackbox");
      if (fs.existsSync(bbDir)) {
        for (const f of fs.readdirSync(bbDir).filter((x) => x !== "index.json").slice(0, 20)) {
          const bb = JSON.parse(fs.readFileSync(path.join(bbDir, f), "utf8"));
          for (const sp of bb.spots ?? []) {
            const [x, y] = nearestFloor(map, sp.x, sp.y);
            markers++;
            if (!on(x, y)) markersOnWalls++;
          }
        }
      }
      report[m] = { routes: routes.length, routesOnWalls, improved, improvedOnWalls, positions, positionsOnWalls, markers, markersOnWalls, worst };
      console.log(m, JSON.stringify(report[m]));
    }
    expect(Object.keys(report).length).toBeGreaterThan(0);
    for (const r of Object.values(report)) {
      expect(r.routesOnWalls).toBe(0);
      expect(r.improvedOnWalls).toBe(0);
      expect(r.positionsOnWalls).toBe(0);
      expect(r.markersOnWalls).toBe(0);
    }
  }, 900_000);
});
