/**
 * Is a better plan about the opponent? Run once, offline. For every team with enough rounds to
 * test (the Lab's rule: at least 30 older and 15 newer rounds) and every preset route on its map:
 * - tuned on the team: Improve exactly as the Lab runs it, on the team's older rounds;
 * - tuned on everyone else: the same search on the same number of rounds, drawn at random from
 *   all the other teams on that map, played before the team's cut date;
 * both plans scored on the team's newer rounds, which neither search saw.
 * Rows of one team aren't independent, so the comparison is per team, with a bootstrap over teams.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/opponent.task.test.ts
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Searcher, splitByDate, type SearchSplit } from "../../src/engine/search";
import type { MapData, TeamData } from "../../src/engine/types";
import { straighten } from "../../src/lab/store";
import { BUILD, MAPS, hasBuild, loadMapNode, loadTeamNode, writeJson } from "./common";

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** One team made of chosen rounds from several teams, in order. */
function pool(map: MapData, parts: [TeamData, number][]): TeamData {
  const n = map.track.n;
  const R = parts.length;
  const tracks = new Int16Array(R * 10 * n * 2);
  const defCells = new Int16Array(R * 5 * n);
  const lostAt = new Float32Array(R);
  const rounds = parts.map(([t, r], k) => {
    tracks.set(t.tracks.subarray(r * 10 * n * 2, (r + 1) * 10 * n * 2), k * 10 * n * 2);
    defCells.set(t.defCells.subarray(r * 5 * n, (r + 1) * 5 * n), k * 5 * n);
    lostAt[k] = t.lostAt[r];
    return t.rounds[r];
  });
  return { team: "pool", rounds, tracks, n, step: parts[0][0].step, defCells, lostAt };
}

interface Row {
  map: string;
  team: string;
  preset: string;
  train: number;
  tested: number;
  original: number;
  teamTuned: number;
  othersTuned: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

describe.skipIf(!process.env.CT_TASK || !hasBuild())("opponent check", () => {
  it("compares a plan tuned on the team with one tuned on everyone else", () => {
    const rows: Row[] = [];
    let sanity = 0;
    for (const mapName of MAPS.filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map = loadMapNode(mapName);
      const teams = map.teams.map((t) => ({ info: t, data: loadTeamNode(map, t.id) }));
      for (const { info, data: T } of teams) {
        const all = new Uint8Array(T.rounds.length).fill(1);
        const split = splitByDate(T, all);
        if (split.testCount < 15 || split.trainCount < 30) continue;
        // everyone else's rounds from before this team's cut
        const before: [TeamData, number][] = [];
        for (const o of teams) {
          if (o.info.id === info.id) continue;
          o.data.rounds.forEach((m, r) => {
            if (m.date < split.cutDate) before.push([o.data, r]);
          });
        }
        if (before.length < split.trainCount) continue;
        const rand = rng(Number(info.id) * 31 + mapName.length);
        for (let i = before.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [before[i], before[j]] = [before[j], before[i]];
        }
        const testIdx: number[] = [];
        for (let r = 0; r < T.rounds.length; r++) if (split.test[r]) testIdx.push(r);
        const P = pool(map, [...before.slice(0, split.trainCount), ...testIdx.map((r) => [T, r] as [TeamData, number])]);
        const R = P.rounds.length;
        const pSplit: SearchSplit = {
          train: Uint8Array.from({ length: R }, (_, k) => (k < split.trainCount ? 1 : 0)),
          test: Uint8Array.from({ length: R }, (_, k) => (k >= split.trainCount ? 1 : 0)),
          trainCount: split.trainCount,
          testCount: testIdx.length,
          cutDate: split.cutDate,
        };
        const own = new Searcher(map, T);
        const others = new Searcher(map, P);
        for (const p of map.presets) {
          const route = straighten(p);
          const a = own.run(route, all, [], map.library, { seed: 7 });
          const b = others.run(route, new Uint8Array(R).fill(1), [], map.library, { seed: 7, split: pSplit });
          // the same route on the same newer rounds must score the same in both
          if (Math.abs((a.original.test ?? 0) - (b.original.test ?? 0)) > 1e-9) sanity++;
          rows.push({
            map: mapName,
            team: info.name,
            preset: p.title,
            train: split.trainCount,
            tested: a.best.testTested ?? 0,
            original: a.original.test ?? 0,
            teamTuned: a.best.test ?? 0,
            othersTuned: b.best.test ?? 0,
          });
        }
      }
      console.log(mapName, rows.filter((r) => r.map === mapName).length, "rows");
    }
    // per team: the mean difference over its routes; then a bootstrap over teams
    const byTeam = new Map<string, Row[]>();
    for (const r of rows) byTeam.set(`${r.map}|${r.team}`, [...(byTeam.get(`${r.map}|${r.team}`) ?? []), r]);
    const diffs = [...byTeam.values()].map((rs) => mean(rs.map((r) => r.teamTuned - r.othersTuned)));
    const rand = rng(11);
    const boots: number[] = [];
    for (let k = 0; k < 2000; k++) boots.push(mean(diffs.map(() => diffs[Math.floor(rand() * diffs.length)])));
    boots.sort((a, b) => a - b);
    const summary = {
      rows: rows.length,
      teams: diffs.length,
      original: mean(rows.map((r) => r.original)),
      teamTuned: mean(rows.map((r) => r.teamTuned)),
      othersTuned: mean(rows.map((r) => r.othersTuned)),
      diff: mean(diffs),
      ci: [boots[50], boots[1949]],
      teamsBetterOwn: diffs.filter((d) => d > 0.005).length,
      teamsBetterOthers: diffs.filter((d) => d < -0.005).length,
      teamsSame: diffs.filter((d) => Math.abs(d) <= 0.005).length,
      rowsOwnWins: rows.filter((r) => r.teamTuned > r.othersTuned).length,
      rowsOthersWin: rows.filter((r) => r.teamTuned < r.othersTuned).length,
      sanityMismatches: sanity,
    };
    writeJson("opponent-eval.json", { built: new Date().toISOString().slice(0, 10), summary, rows });
    console.log(JSON.stringify(summary, null, 1));
    expect(sanity).toBe(0);
    expect(rows.length).toBeGreaterThan(0);
  }, 3_600_000);
});
