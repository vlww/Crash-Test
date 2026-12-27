/**
 * Every preset, team preset and library route, and the better route Improve this attack finds for
 * every preset against three teams, built the way the app builds them, must stay off the walls as
 * the map draws them (inside the island, outside every wall block).
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/walls.task.test.ts
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildPath, Walker } from "../../src/engine/route";
import { classifyRings, pointInRing } from "../../src/render/island";
import type { MapData, Route } from "../../src/engine/types";
import { BUILD, hasBuild, loadMapNode, loadTeamNode } from "./common";
import { Searcher } from "../../src/engine/search";
import { straighten } from "../../src/lab/store";

function offWall(map: MapData, xy: Float64Array) {
  const { outer, holes } = classifyRings(map);
  let bad = 0;
  let total = 0;
  for (let k = 2; k < xy.length; k += 2) {
    const L = Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]);
    const n = Math.max(1, Math.ceil(L / 15));
    for (let i = 0; i < n; i++) {
      const x = xy[k - 2] + ((xy[k] - xy[k - 2]) * i) / n;
      const y = xy[k - 1] + ((xy[k + 1] - xy[k - 1]) * i) / n;
      total++;
      const inIsland = outer.some((o) => pointInRing(x, y, map.outline[o]));
      const inWall = holes.some((h) => pointInRing(x, y, map.outline[h]));
      if (!inIsland || inWall) bad++;
    }
  }
  return { bad, total };
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("routes stay off walls", () => {
  it("checks presets and library routes on every map", () => {
    const report: Record<string, unknown> = {};
    for (const m of ["haven", "lotus", "pearl"].filter((x) => fs.existsSync(path.join(BUILD, x, "map.json")))) {
      const map = loadMapNode(m);
      const w = new Walker(map);
      const routes: [string, Route][] = [
        ...map.presets.map((p) => [`preset ${p.title}`, straighten(p)] as [string, Route]),
        ...(map.teamPresets ?? []).flatMap((t) => t.routes.map((r, i) => [`team ${t.title} ${i}`, r] as [string, Route])),
        ...map.library.slice(0, 300).map((r, i) => [`library ${i}`, r] as [string, Route]),
      ];
      const worst: string[] = [];
      let badRoutes = 0;
      for (const [name, r] of routes) {
        const { bad, total } = offWall(map, buildPath(w, r).xy);
        if (bad / total > 0.01) {
          badRoutes++;
          if (worst.length < 5) worst.push(`${name}: ${bad}/${total}`);
        }
      }
      // the routes Improve this attack suggests
      let improved = 0;
      let improvedBad = 0;
      const include = (n: number) => new Uint8Array(n).fill(1);
      for (const t of map.teams.filter((x) => x.rounds >= 70).slice(0, 3)) {
        const team = loadTeamNode(map, t.id);
        const s = new Searcher(map, team);
        for (const p of map.presets) {
          const res = s.run({ leave: p.leave, points: p.points }, include(team.rounds.length), [], map.library, { seed: 11 });
          const xy = res.best.xy ?? buildPath(w, res.best.route).xy;
          const { bad, total } = offWall(map, xy);
          improved++;
          if (bad / total > 0.01) {
            improvedBad++;
            if (worst.length < 8) worst.push(`improved ${p.title} vs ${t.name}: ${bad}/${total}`);
          }
        }
      }
      report[m] = { routes: routes.length, onWalls: badRoutes, improved, improvedOnWalls: improvedBad, worst };
      console.log(m, JSON.stringify(report[m]));
    }
    expect(Object.keys(report).length).toBeGreaterThan(0);
    for (const r of Object.values(report) as { onWalls: number; improvedOnWalls: number }[]) {
      expect(r.onWalls).toBe(0);
      expect(r.improvedOnWalls).toBe(0);
    }
  }, 600_000);
});
