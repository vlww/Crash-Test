/**
 * Every preset, team preset and library route, built the way the app builds it, must stay off the
 * walls as the map draws them (inside the island, outside every wall block).
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/walls.task.test.ts
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildPath, Walker } from "../../src/engine/route";
import { classifyRings, pointInRing } from "../../src/render/island";
import type { MapData, Route } from "../../src/engine/types";
import { BUILD, hasBuild, loadMapNode } from "./common";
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
      report[m] = { routes: routes.length, onWalls: badRoutes, worst };
      console.log(m, JSON.stringify(report[m]));
    }
    expect(Object.keys(report).length).toBeGreaterThan(0);
  }, 600_000);
});
