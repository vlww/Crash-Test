/**
 * Team against the league average: does a team's difference from the league average on its older
 * rounds predict its difference on its newer rounds? The method and the pass rule are in
 * docs/methodology.md ("Team against the league average"), written and committed before this ran.
 *
 * Also writes, for the app, each standard route's league average per team (the same period as the
 * team's rounds, the team left out) and per place: data/build/<map>/league-routes.json; and a
 * sample of 400 league rounds per map (defenders only) for routes you draw:
 * data/build/<map>/league-sample.{json,bin}.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/league.task.test.ts
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { seenWithin, simulate } from "../../src/engine/contact";
import { distances, kaplanMeier, restrictedMean, type Obs } from "../../src/engine/progress";
import { Searcher, splitByDate } from "../../src/engine/search";
import type { MapData, TeamData } from "../../src/engine/types";
import { nearestCallout } from "../../src/lab/danger";
import { straighten } from "../../src/lab/store";
import { BUILD, MAPS, hasBuild, loadMapNode, loadTeamNode, writeJson } from "./common";

const K_GRID = [0, 5, 10, 20, 40, 80, 160, 320, 640, Infinity];
const DRAWS = 2000;
const MIN_PLACE = 0.05;
/** rounds in each map's league sample (defenders only, 4 KB a round) */
const SAMPLE = 400;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** One round against one route: how far it got (or was followed) and where it was spotted. */
interface Rd {
  date: string;
  game: string;
  d: number;
  event: boolean;
  place: string | null;
}

const share = (rs: Rd[], L: number) => (rs.length ? restrictedMean(kaplanMeier(rs.map((r): Obs => ({ d: r.d, event: r.event })), L), L) : NaN);
const rate = (rs: Rd[], place: string) => (rs.length ? rs.filter((r) => r.place === place).length / rs.length : NaN);
const w = (n: number, k: number) => (k === Infinity ? 0 : n / (n + k));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** Per team and route: everything the test needs, fixed before any newer round is looked at. */
interface Pair {
  map: string;
  team: string;
  teamId: string;
  route: string;
  L: number;
  old: Rd[];
  newer: Rd[];
  oldA: Rd[];
  oldB: Rd[];
  lgOld: Rd[];
  lgNew: Rd[];
  lgA: Rd[];
  lgB: Rd[];
  places: string[];
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("team against the league average", () => {
  it("tests whether a team's difference from the league holds up on newer rounds", () => {
    const pairs: Pair[] = [];
    const appData: Record<string, unknown> = {};
    // the demo's attack (Haven, C Garage, against G2), as the Lab shows it after Launch
    let demo: Record<string, unknown> | null = null;
    for (const mapName of MAPS.filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map: MapData = loadMapNode(mapName);
      const teams = map.teams.map((t) => ({ info: t, data: loadTeamNode(map, t.id) as TeamData }));
      const searcher = new Searcher(map, teams[0].data);
      const mapOut: Record<string, unknown> = {};
      // the league sample: rounds drawn at random from every team's defense rounds on the map
      {
        const pool: [TeamData, number][] = [];
        for (const { data } of teams) for (let r = 0; r < data.rounds.length; r++) pool.push([data, r]);
        const rand = rng(mapName.length * 101 + 7);
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const pick = pool.slice(0, SAMPLE);
        const n = map.track.n;
        const out = new Int16Array(pick.length * 5 * n * 2);
        pick.forEach(([t, r], k) => out.set(t.tracks.subarray(r * 10 * n * 2, (r * 10 + 5) * n * 2), k * 5 * n * 2));
        fs.writeFileSync(path.join(BUILD, mapName, "league-sample.bin"), Buffer.from(out.buffer));
        fs.writeFileSync(
          path.join(BUILD, mapName, "league-sample.json"),
          JSON.stringify({ rounds: pick.map(([t, r]) => ({ end: t.rounds[r].end })), teams: new Set(pick.map(([t]) => t.team)).size, of: pool.length }),
        );
      }
      for (const p of map.presets) {
        const sim = searcher.sim(straighten(p));
        const dist = distances(sim.pos, sim.steps);
        const L = dist[sim.steps - 1];
        const last = sim.steps - 1;
        // every round of every team against this route, once
        const per = new Map<string, Rd[]>();
        for (const { info, data } of teams) {
          const all = new Uint8Array(data.rounds.length).fill(1);
          const { results } = simulate(map, data, all, [sim], [], undefined, []);
          per.set(
            info.id,
            results.map((res, r) => {
              const m = data.rounds[r];
              if (res.outcome === "crash") {
                const k = Math.min(last, res.step);
                return { date: m.date, game: m.game, d: dist[k], event: true, place: nearestCallout(map, sim.pos[2 * k], sim.pos[2 * k + 1]).name };
              }
              if (res.outcome === "short") return { date: m.date, game: m.game, d: dist[Math.min(last, Math.max(0, res.censor ?? 0))], event: false, place: null };
              return { date: m.date, game: m.game, d: L, event: false, place: null };
            }),
          );
        }
        const routeOut: Record<string, unknown> = {};
        if (mapName === "haven" && p.title === "C site via Garage") {
          const g2 = teams.find((t) => t.info.id === "96");
          if (g2) {
            const all = new Uint8Array(g2.data.rounds.length).fill(1);
            const { results } = simulate(map, g2.data, all, [sim], [], undefined, []);
            const crossfire = results.filter((res, r) => res.outcome === "crash" && seenWithin(map, g2.data, r, sim, res.step, []) >= 2).length;
            demo = { route: p.title, team: g2.info.name, rounds: results.length, share: share(per.get("96")!, L), crossfire };
          }
        }
        for (const { info, data } of teams) {
          const mine = per.get(info.id)!;
          const others = (from: string, to: string, inclusiveTo: boolean) => {
            const out: Rd[] = [];
            for (const [id, rs] of per) if (id !== info.id) for (const r of rs) if (r.date >= from && (inclusiveTo ? r.date <= to : r.date < to)) out.push(r);
            return out;
          };
          const dates = mine.map((r) => r.date).sort();
          const first = dates[0];
          const lastDate = dates[dates.length - 1];
          // for the app: the league average over this team's whole period, the team left out
          const lgAll = others(first, lastDate, true);
          const placeAll = new Map<string, number>();
          for (const r of lgAll) if (r.place) placeAll.set(r.place, (placeAll.get(r.place) ?? 0) + 1);
          routeOut[info.id] = {
            n: mine.length,
            league: Math.round(share(lgAll, L) * 1000) / 1000,
            leagueRounds: lgAll.length,
            places: Object.fromEntries([...placeAll].filter(([, c]) => c / lgAll.length >= 0.02).map(([pl, c]) => [pl, Math.round((c / lgAll.length) * 1000) / 1000])),
          };
          // the test: teams with enough rounds on both sides of the cut
          const all = new Uint8Array(data.rounds.length).fill(1);
          const split = splitByDate(data, all);
          if (split.trainCount < 30 || split.testCount < 15) continue;
          const inner = splitByDate(data, split.train);
          const old = mine.filter((_, r) => split.train[r]);
          const newer = mine.filter((_, r) => split.test[r]);
          const lgOld = others(first, split.cutDate, false);
          const lgNew = others(split.cutDate, lastDate, true);
          const placeCount = new Map<string, number>();
          for (const r of lgOld) if (r.place) placeCount.set(r.place, (placeCount.get(r.place) ?? 0) + 1);
          pairs.push({
            map: mapName,
            team: info.name,
            teamId: info.id,
            route: p.title,
            L,
            old,
            newer,
            oldA: mine.filter((_, r) => inner.train[r]),
            oldB: mine.filter((_, r) => inner.test[r]),
            lgOld,
            lgNew,
            lgA: others(first, inner.cutDate, false),
            lgB: others(inner.cutDate, split.cutDate, false),
            places: [...placeCount].filter(([, c]) => c / lgOld.length >= MIN_PLACE).map(([pl]) => pl),
          });
        }
        mapOut[p.id] = { title: p.title, teams: routeOut };
      }
      appData[mapName] = mapOut;
      console.log(mapName, pairs.filter((q) => q.map === mapName).length, "team and route pairs");
    }

    // ---- choose k on older rounds only (predict the newest third of the older rounds)
    const pickK = (value: (rs: Rd[], q: Pair, place?: string) => number, withPlaces: boolean) => {
      const errs = K_GRID.map((k) => {
        const e: number[] = [];
        for (const q of pairs) {
          const keys = withPlaces ? q.places : [undefined];
          for (const pl of keys) {
            const tA = value(q.oldA, q, pl);
            const tB = value(q.oldB, q, pl);
            const lA = value(q.lgA, q, pl);
            const lB = value(q.lgB, q, pl);
            if (![tA, tB, lA, lB].every(Number.isFinite)) continue;
            const pred = lB + w(q.oldA.length, k) * (tA - lA);
            e.push((tB - pred) ** 2);
          }
        }
        return mean(e);
      });
      const best = errs.indexOf(Math.min(...errs));
      return { k: K_GRID[best], grid: K_GRID.map((k, i) => ({ k: k === Infinity ? "none" : k, error: errs[i] })) };
    };
    const dist = (rs: Rd[], q: Pair) => share(rs, q.L);
    const place = (rs: Rd[], _q: Pair, pl?: string) => rate(rs, pl!);

    // ---- the test on newer rounds, with a bootstrap over each team's newer matches
    const test = (value: (rs: Rd[], q: Pair, place?: string) => number, withPlaces: boolean, k: number) => {
      const items: { q: Pair; pl?: string; pred: number; base: number }[] = [];
      for (const q of pairs) {
        for (const pl of withPlaces ? q.places : [undefined]) {
          const tO = value(q.old, q, pl);
          const lO = value(q.lgOld, q, pl);
          const lN = value(q.lgNew, q, pl);
          if (![tO, lO, lN].every(Number.isFinite)) continue;
          items.push({ q, pl, pred: lN + w(q.old.length, k) * (tO - lO), base: lN });
        }
      }
      const errors = (newer: (q: Pair) => Rd[]) => {
        const em: number[] = [];
        const eb: number[] = [];
        const cache = new Map<Pair, Rd[]>();
        for (const it of items) {
          if (!cache.has(it.q)) cache.set(it.q, newer(it.q));
          const t = value(cache.get(it.q)!, it.q, it.pl);
          if (!Number.isFinite(t)) continue;
          em.push((t - it.pred) ** 2);
          eb.push((t - it.base) ** 2);
        }
        return { model: mean(em), base: mean(eb), n: em.length };
      };
      const real = errors((q) => q.newer);
      // resample by match: every team's newer matches, with replacement, the same draw for all its routes
      const rand = rng(29);
      const byTeam = new Map<string, Map<string, number[]>>();
      for (const q of pairs) {
        const key = `${q.map}|${q.teamId}`;
        if (byTeam.has(key)) continue;
        const games = new Map<string, number[]>();
        q.newer.forEach((r, i) => games.set(r.game, [...(games.get(r.game) ?? []), i]));
        byTeam.set(key, games);
      }
      const diffs: number[] = [];
      for (let b = 0; b < DRAWS; b++) {
        const pick = new Map<string, number[]>();
        for (const [key, games] of byTeam) {
          const list = [...games.values()];
          const idx: number[] = [];
          for (let g = 0; g < list.length; g++) idx.push(...list[Math.floor(rand() * list.length)]);
          pick.set(key, idx);
        }
        const e = errors((q) => pick.get(`${q.map}|${q.teamId}`)!.map((i) => q.newer[i]));
        diffs.push(e.base - e.model);
      }
      diffs.sort((a, b) => a - b);
      const ci = [diffs[Math.floor(DRAWS * 0.025)], diffs[Math.floor(DRAWS * 0.975) - 1]];
      const gain = real.base - real.model;
      return {
        k: k === Infinity ? "none" : k,
        items: real.n,
        baselineError: real.base,
        predictionError: real.model,
        gain,
        ci,
        pass: k !== Infinity && gain > 0 && ci[0] > 0,
      };
    };

    const kd = pickK(dist, false);
    const kp = pickK(place, true);
    const distance = { ...test(dist, false, kd.k), kGrid: kd.grid };
    const places = { ...test(place, true, kp.k), kGrid: kp.grid };
    if (demo) {
      // its league average and the difference the Lab shows (after the pull toward the league average)
      const entry = (appData.haven as Record<string, { title: string; teams: Record<string, { league: number; places: Record<string, number> }> }>)[
        Object.keys(appData.haven as object).find((id) => (appData.haven as Record<string, { title: string }>)[id].title === "C site via Garage")!
      ].teams["96"];
      const n = demo.rounds as number;
      const k = kd.k === Infinity ? 0 : kd.k;
      demo = { ...demo, league: entry.league, diff: k ? (n / (n + k)) * ((demo.share as number) - entry.league) : 0, places: entry.places };
    }
    const summary = {
      demo,
      teams: new Set(pairs.map((q) => `${q.map}|${q.teamId}`)).size,
      pairs: pairs.length,
      routes: new Set(pairs.map((q) => `${q.map}|${q.route}`)).size,
      distance,
      places,
    };
    writeJson("league-eval.json", { built: new Date().toISOString().slice(0, 10), summary });
    for (const [m, d] of Object.entries(appData)) {
      fs.writeFileSync(path.join(BUILD, m, "league-routes.json"), JSON.stringify({ k: { distance: distance.k, places: places.k }, pass: { distance: distance.pass, places: places.pass }, routes: d }));
    }
    console.log(JSON.stringify(summary, null, 1));
    expect(pairs.length).toBeGreaterThan(0);
  }, 3_600_000);
});
