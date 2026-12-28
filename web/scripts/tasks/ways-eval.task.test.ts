/**
 * Does "Find the best way in" hold up? For each of the ten teams with the most rounds on each map:
 * rank every route on the team's older rounds, then see where the top pick lands on its newer
 * rounds. Compare with the route that does best against all the other teams (no team data at all).
 * Also measures what the panel shows: each place's route picked on older rounds and scored on newer
 * ones, against the old panel, which picked and scored on the same rounds.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/ways-eval.task.test.ts
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { Searcher, splitByDate } from "../../src/engine/search";
import { wayName } from "../../src/engine/ways";
import { straighten } from "../../src/lab/store";
import { BUILD, hasBuild, loadMapNode, loadTeamNode, writeJson } from "./common";

const MAPS = ["haven", "lotus", "pearl"];

describe.skipIf(!process.env.CT_TASK || !hasBuild())("best way in", () => {
  it("holds up on newer rounds", () => {
    const rows: Record<string, number | string | boolean>[] = [];
    for (const m of MAPS.filter((x) => fs.existsSync(path.join(BUILD, x, "map.json")))) {
      const map = loadMapNode(m);
      const routes = [...map.presets.map((p) => ({ ...straighten(p), site: p.site })), ...map.library.map((l) => ({ ...straighten(l), site: l.site }))];
      const teams = map.teams.filter((t) => t.rounds >= 70).slice(0, 10);
      // share of every route on every team: train, test, all
      const per = teams.map((t) => {
        const team = loadTeamNode(map, t.id);
        const all = new Uint8Array(team.rounds.length).fill(1);
        const split = splitByDate(team, all);
        const s = new Searcher(map, team);
        return routes.map((r) => {
          const sc = s.score(r, all, [], [], [split.train, split.test]);
          return { all: sc.rate, train: sc.folds[0], test: sc.folds[1], xy: sc.xy };
        });
      });
      const names = routes.map((r, i) => `${r.site}|${wayName(map, per[0][i].xy, r.site)}`);
      teams.forEach((t, ti) => {
        const mine = per[ti];
        const league = routes.map((_, i) => {
          let s = 0;
          let n = 0;
          per.forEach((p, tj) => {
            if (tj === ti) return;
            s += p[i].all;
            n++;
          });
          return s / n;
        });
        const argmax = (f: (i: number) => number) => routes.reduce((a, _, i) => (f(i) > f(a) ? i : a), 0);
        const pickTeam = argmax((i) => mine[i].train);
        const pickLeague = argmax((i) => league[i]);
        const pct = (i: number) => mine.filter((x) => x.test <= mine[i].test).length / mine.length;
        // groups: represented by their best route on older rounds; ranked by that
        const groups = new Map<string, number>();
        routes.forEach((_, i) => {
          const g = groups.get(names[i]);
          if (g === undefined || mine[i].train > mine[g].train) groups.set(names[i], i);
        });
        const gl = [...groups.entries()].filter(([k]) => names.filter((n) => n === k).length >= 3);
        const byTrain = [...gl].sort((a, b) => mine[b[1]].train - mine[a[1]].train);
        const byTest = [...gl].sort((a, b) => mine[b[1]].test - mine[a[1]].test);
        const topGroup = byTrain[0][0];
        const topGroupTestRank = byTest.findIndex(([k]) => k === topGroup) + 1;
        // the group ranking from all other teams
        const lg = new Map<string, number>();
        routes.forEach((_, i) => {
          const g = lg.get(names[i]);
          if (g === undefined || league[i] > league[g]) lg.set(names[i], i);
        });
        const leagueTop = [...lg.entries()].filter(([k]) => gl.some(([q]) => q === k)).sort((a, b) => league[b[1]] - league[a[1]])[0][0];
        const leagueTopTestRank = byTest.findIndex(([k]) => k === leagueTop) + 1;
        const mean = mine.reduce((a, x) => a + x.test, 0) / mine.length;
        // what the panel shows now (newer rounds), and what the old one showed (best on all rounds)
        const panelTop = mine[byTest[0][1]].test;
        const olderTop = mine[byTrain[0][1]].test;
        const oldPanel = Math.max(...gl.map(([k]) => Math.max(...routes.map((_, i) => (names[i] === k ? mine[i].all : 0)))));
        const presets = map.presets.map((_, i) => mine[i].test);
        const presetTest = presets.reduce((a, b) => a + b, 0) / presets.length;
        rows.push({
          map: m,
          team: t.name,
          groups: gl.length,
          teamPickTest: mine[pickTeam].test,
          leaguePickTest: mine[pickLeague].test,
          averageRouteTest: mean,
          teamPickPercentile: pct(pickTeam),
          leaguePickPercentile: pct(pickLeague),
          topGroup,
          topGroupTestRank,
          leagueTop,
          leagueTopTestRank,
          sameTop: topGroup === leagueTop,
          panelTop,
          olderTop,
          oldPanel,
          presetTest,
        });
      });
      console.log(m, "done");
    }
    const avg = (k: string) => rows.reduce((a, r) => a + (r[k] as number), 0) / rows.length;
    const summary = {
      teams: rows.length,
      teamPickTest: avg("teamPickTest"),
      leaguePickTest: avg("leaguePickTest"),
      averageRouteTest: avg("averageRouteTest"),
      teamPickPercentile: avg("teamPickPercentile"),
      leaguePickPercentile: avg("leaguePickPercentile"),
      topGroupInTop3: rows.filter((r) => (r.topGroupTestRank as number) <= 3).length,
      leagueTopInTop3: rows.filter((r) => (r.leagueTopTestRank as number) <= 3).length,
      sameTop: rows.filter((r) => r.sameTop).length,
      groupsPerTeam: avg("groups"),
      panelTop: avg("panelTop"),
      olderTop: avg("olderTop"),
      oldPanel: avg("oldPanel"),
      presetTest: avg("presetTest"),
    };
    writeJson("ways-eval.json", { built: new Date().toISOString().slice(0, 10), summary, rows });
    console.log(JSON.stringify(summary, null, 1));
    expect(rows.length).toBeGreaterThan(0);
  }, 3_600_000);
});
