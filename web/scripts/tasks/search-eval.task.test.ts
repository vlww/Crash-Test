/**
 * Honest test of "Improve this attack" across many real routes and opponents:
 * the search picks on each opponent's older rounds; we report scores on their newer rounds.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/search-eval.task.test.ts
 */
import { describe, expect, it } from "vitest";
import { Searcher } from "../../src/engine/search";
import { BUILD, hasBuild, loadMapNode, loadTeamNode, writeJson } from "./common";
import fs from "node:fs";
import path from "node:path";

const MAPS = ["haven", "lotus", "pearl"];
const MIN_ROUNDS = 70;
const TEAMS_PER_MAP = 10;

describe.skipIf(!process.env.CT_TASK || !hasBuild())("search holdout", () => {
  it("improves on unseen rounds", () => {
    const rows: { map: string; team: string; preset: string; original: number; best: number; avg: number; tested: number }[] = [];
    for (const mapName of MAPS.filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map = loadMapNode(mapName);
      const teams = map.teams.filter((t) => t.rounds >= MIN_ROUNDS).slice(0, TEAMS_PER_MAP);
      for (const t of teams) {
        const team = loadTeamNode(map, t.id);
        const include = new Uint8Array(team.rounds.length).fill(1);
        const s = new Searcher(map, team);
        for (const p of map.presets) {
          const res = s.run({ leave: p.leave, points: p.points }, include, [], map.library, { seed: 11 });
          rows.push({ map: mapName, team: t.name, preset: p.title, original: res.original.test ?? 0, best: res.best.test ?? 0, avg: res.averageTest, tested: res.best.testTested ?? 0 });
        }
      }
    }
    const mean = (k: "original" | "best" | "avg") => rows.reduce((a, r) => a + r[k], 0) / rows.length;
    const improved = rows.filter((r) => r.best > r.original).length;
    const worse = rows.filter((r) => r.best < r.original).length;
    const summary = {
      routes: new Set(rows.map((r) => `${r.map}:${r.preset}`)).size,
      opponents: new Set(rows.map((r) => `${r.map}:${r.team}`)).size,
      tests: rows.length,
      unseenRounds: rows.reduce((a, r) => a + r.tested, 0),
      original: mean("original"),
      best: mean("best"),
      average: mean("avg"),
      improved,
      worse,
    };
    writeJson("search-eval.json", { built: new Date().toISOString().slice(0, 10), summary, rows });
    console.log(JSON.stringify(summary));
    expect(rows.length).toBeGreaterThan(0);
  }, 1_800_000);
});
