/**
 * Honest test of "Improve this attack", run exactly as the Lab runs it (the same straightened
 * presets, the same seed and options), against every team in the picker:
 * the search picks on each opponent's older rounds; we report scores on their newer rounds.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/search-eval.task.test.ts
 */
import { describe, expect, it } from "vitest";
import { isBetter, Searcher } from "../../src/engine/search";
import { straighten } from "../../src/lab/store";
import { BUILD, hasBuild, loadMapNode, loadTeamNode, writeJson, MAPS } from "./common";
import fs from "node:fs";
import path from "node:path";

/** the headline set, as before: the ten teams with the most rounds (at least 70) on each map */
const MIN_ROUNDS = 70;
const TEAMS_PER_MAP = 10;

interface Row {
  map: string;
  team: string;
  rounds: number;
  preset: string;
  original: number;
  best: number;
  routesOnly: number;
  avg: number;
  tested: number;
  smokes: number;
  /** the better plan without the smokes the search added, on the same newer rounds (null: none added) */
  withoutAdded: number | null;
  found: boolean;
  headline: boolean;
}

function summarize(rows: Row[]) {
  const mean = (f: (r: Row) => number) => (rows.length ? rows.reduce((a, r) => a + f(r), 0) / rows.length : 0);
  return {
    routes: new Set(rows.map((r) => `${r.map}:${r.preset}`)).size,
    opponents: new Set(rows.map((r) => `${r.map}:${r.team}`)).size,
    tests: rows.length,
    unseenRounds: rows.reduce((a, r) => a + r.tested, 0),
    original: mean((r) => r.original),
    best: mean((r) => r.best),
    routesOnly: mean((r) => r.routesOnly),
    // the better plans with the smokes the search added taken out (plans without added smokes as they are), same rounds
    withoutSmokes: mean((r) => r.withoutAdded ?? r.best),
    average: mean((r) => r.avg),
    improved: rows.filter((r) => r.best > r.original).length,
    worse: rows.filter((r) => r.best < r.original).length,
    foundNothing: rows.filter((r) => !r.found).length,
    routesOnlyImproved: rows.filter((r) => r.routesOnly > r.original).length,
    withSmokes: rows.filter((r) => r.smokes > 0).length,
    // plans where the search added smokes: the same plan with and without them
    addedSmokes: (() => {
      const w = rows.filter((r) => r.withoutAdded !== null);
      const m = (f: (r: Row) => number) => (w.length ? w.reduce((a, r) => a + f(r), 0) / w.length : 0);
      return {
        plans: w.length,
        original: m((r) => r.original),
        best: m((r) => r.best),
        without: m((r) => r.withoutAdded!),
        smokesDoMost: w.filter((r) => r.best - r.original > 0 && r.best - r.withoutAdded! > (r.best - r.original) / 2).length,
      };
    })(),
  };
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("search holdout", () => {
  it("improves on unseen rounds", () => {
    const rows: Row[] = [];
    for (const mapName of MAPS.filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map = loadMapNode(mapName);
      const headline = new Set(map.teams.filter((t) => t.rounds >= MIN_ROUNDS).slice(0, TEAMS_PER_MAP).map((t) => t.id));
      for (const t of map.teams) {
        const team = loadTeamNode(map, t.id);
        const include = new Uint8Array(team.rounds.length).fill(1);
        const s = new Searcher(map, team);
        for (const p of map.presets) {
          // what the Lab sends: the straightened preset, seed 7, default options
          const res = s.run(straighten(p), include, [], map.library, { seed: 7 });
          const o = res.original.test ?? 0;
          const b = res.best.test ?? 0;
          rows.push({
            map: mapName,
            team: t.name,
            rounds: t.rounds,
            preset: p.title,
            original: o,
            best: b,
            routesOnly: res.bestNoSmoke.test ?? 0,
            avg: res.averageTest,
            tested: res.best.testTested ?? 0,
            smokes: res.best.smokes.length,
            withoutAdded: res.withoutAdded ? res.withoutAdded.test : null,
            found: isBetter(res), // the Lab's rule for showing a better plan
            headline: headline.has(t.id),
          });
        }
      }
      console.log(mapName, JSON.stringify(summarize(rows.filter((r) => r.map === mapName))));
    }
    const head = rows.filter((r) => r.headline);
    const bySize = Object.fromEntries(
      [
        ["under 40 rounds", (r: Row) => r.rounds < 40],
        ["40 to 99 rounds", (r: Row) => r.rounds >= 40 && r.rounds < 100],
        ["100 or more", (r: Row) => r.rounds >= 100],
      ].map(([k, f]) => [k as string, summarize(rows.filter(f as (r: Row) => boolean))]),
    );
    const summary = { ...summarize(head), all: summarize(rows), bySize };
    writeJson("search-eval.json", { built: new Date().toISOString().slice(0, 10), summary, rows });
    console.log(JSON.stringify(summary, null, 1));
    expect(rows.length).toBeGreaterThan(0);
  }, 3_600_000);
});
