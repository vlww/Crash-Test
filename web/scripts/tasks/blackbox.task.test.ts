/**
 * Black Box: replay Cloud9's and Cloud9 GC's real attacks through the same engine, using only
 * the opponent's rounds played BEFORE that match.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/blackbox.task.test.ts
 *
 * Writes data/build/blackbox.json (git-ignored).
 */
import { describe, expect, it } from "vitest";
import { attackerCells, simulate } from "../../src/engine/contact";
import { STEP } from "../../src/engine/route";
import { Searcher } from "../../src/engine/search";
import { priorMask } from "../../src/engine/prior";
import type { MapData, Route, RoundResult, TeamData } from "../../src/engine/types";
import { BUILD, hasBuild, loadMapNode, loadTeamNode, writeJson } from "./common";
import fs from "node:fs";
import path from "node:path";

const C9 = { "79": "Cloud9", "3429": "Cloud9 GC" } as Record<string, string>;
const MAPS = ["haven", "lotus", "pearl"];
const MIN_PRIOR = 15; // opponent defensive rounds needed before the match

export interface BBAttacker {
  name: string;
  agent: string;
  clean: number; // clean rate vs the opponent's earlier rounds
  tested: number;
  caughtAt: string | null; // most common place this path got caught
  caughtT: number | null; // median time of first contact
  realFight: number | null; // seconds until this player was first in a gunfight, if they were
  died: number | null;
  path: number[]; // x,y pairs every 0.5 s until death or 40 s
}

export interface BBRound {
  key: string;
  map: string;
  team: string;
  opponent: string;
  opponentId: string;
  event: string;
  date: string;
  n: number;
  win: boolean;
  plant: string | null;
  prior: number; // opponent rounds before this match used for the test
  attackers: BBAttacker[];
}

function nearestName(map: MapData, x: number, y: number) {
  let best = map.callouts[0];
  let bd = Infinity;
  for (const c of map.callouts) {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best.name;
}

/** The player's real path as a timed attacker route (positions every STEP until death, cap 40 s). */
function realPath(map: MapData, team: TeamData, r: number, p: number, until: number) {
  const n = team.n;
  const pts: number[] = [];
  const base = (r * 10 + p) * n * 2;
  let lastX = NaN;
  let lastY = NaN;
  const steps = Math.floor(until / STEP) + 1;
  const pos = new Float32Array(steps * 2);
  let known = 0;
  for (let k = 0; k < steps; k++) {
    const s = Math.min(n - 1, Math.floor((k * STEP) / team.step));
    const xv = team.tracks[base + s * 2];
    if (xv !== map.track.unknown && xv !== map.track.dead) {
      lastX = map.grid.x0 + xv * 10;
      lastY = map.grid.y0 + team.tracks[base + s * 2 + 1] * 10;
      known++;
    }
    pos[2 * k] = lastX;
    pos[2 * k + 1] = lastY;
  }
  // fill leading unknowns with the first known position
  let first = -1;
  for (let k = 0; k < steps; k++) if (!Number.isNaN(pos[2 * k])) { first = k; break; }
  if (first < 0) return null;
  for (let k = 0; k < first; k++) {
    pos[2 * k] = pos[2 * first];
    pos[2 * k + 1] = pos[2 * first + 1];
  }
  for (let k = 0; k < steps; k += 2) pts.push(Math.round(pos[2 * k]), Math.round(pos[2 * k + 1]));
  return { pos, steps, known, pts };
}

function firstFight(meta: TeamData["rounds"][number], p: number): number | null {
  let t: number | null = null;
  for (const k of meta.kills) if (k[1] === p || k[2] === p) t = t === null ? k[0] : Math.min(t, k[0]);
  return t;
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("black box", () => {
  it("replays Cloud9 attacks against earlier rounds", () => {
    const out: BBRound[] = [];
    const moments = Array.from({ length: 5 }, () => [0, 0]); // per risk bucket: moments, kills within 6 s
    const highlights: unknown[] = [];
    for (const mapName of MAPS.filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map = loadMapNode(mapName);
      for (const t of map.teams) {
        const team = loadTeamNode(map, t.id);
        const res: RoundResult[] = Array.from({ length: team.rounds.length }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }));
        team.rounds.forEach((meta, r) => {
          if (!C9[meta.attack]) return;
          // the opponent's defensive rounds strictly before this match
          const include = priorMask(team.rounds, meta.date, meta.series);
          const prior = include.reduce((a, b) => a + b, 0);
          if (prior < MIN_PRIOR) return;
          const attackers: BBAttacker[] = [];
          // per-moment calibration on Cloud9's own matches: risk from earlier rounds vs a kill in the next 6 s
          for (let p = 5; p < 10; p++) {
            const pl = meta.players[p];
            const killsT = meta.kills.filter((k) => k[1] === p || k[2] === p).map((k) => k[0]).sort((a, b) => a - b);
            const stop = Math.min(40, pl.death ?? 40, killsT[0] ?? 40, meta.plant ? meta.plant[0] : 40, meta.end);
            const rp = realPath(map, team, r, p, Math.max(2, stop));
            if (!rp) continue;
            for (let t = 0; t < stop; t += 2) {
              const k = Math.round(t / STEP);
              const ca = attackerCells(map, rp.pos.subarray(2 * k, 2 * k + 2), 1)[0];
              if (ca < 0) continue;
              const s = Math.floor(t / team.step);
              let seen = 0;
              for (let i = 0; i < team.rounds.length; i++) {
                if (!include[i] || team.rounds[i].end < t) continue;
                for (let d = 0; d < 5; d++) {
                  const cd = team.defCells[(i * 5 + d) * team.n + s];
                  if (cd >= 0 && ((map.vis[ca * map.words + (cd >> 5)] >>> (cd & 31)) & 1)) {
                    seen++;
                    break;
                  }
                }
              }
              const risk = seen / prior;
              const fight = killsT.some((x) => x > t && x <= t + 6);
              const b = Math.min(4, Math.floor(risk * 5));
              moments[b][0]++;
              if (fight) moments[b][1]++;
            }
          }
          for (let p = 5; p < 10; p++) {
            const pl = meta.players[p];
            const until = Math.min(40, pl.death ?? 40, meta.plant ? meta.plant[0] : 40, meta.end);
            const rp = realPath(map, team, r, p, Math.max(4, until));
            if (!rp || rp.known < 6) continue;
            const sim = { pos: rp.pos, steps: rp.steps, cells: attackerCells(map, rp.pos, rp.steps), end: (rp.steps - 1) * STEP };
            const { results, score } = simulate(map, team, include, [sim], [], res);
            const where = new Map<string, number>();
            const ts: number[] = [];
            results.forEach((x, i) => {
              if (!include[i] || x.outcome !== "crash") return;
              const k = x.step;
              const nm = nearestName(map, rp.pos[2 * k], rp.pos[2 * k + 1]);
              where.set(nm, (where.get(nm) ?? 0) + 1);
              ts.push(k * STEP);
            });
            ts.sort((a, b) => a - b);
            const caughtAt = [...where.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
            attackers.push({
              name: pl.name,
              agent: pl.agent,
              clean: score.rate,
              tested: score.tested,
              caughtAt,
              caughtT: ts.length ? ts[Math.floor(ts.length / 2)] : null,
              realFight: firstFight(meta, p),
              died: pl.death,
              path: rp.pts,
            });
          }
          if (!attackers.length) return;
          out.push({
            key: meta.key,
            map: mapName,
            team: C9[meta.attack],
            opponent: meta.defenseName,
            opponentId: meta.defense,
            event: meta.event,
            date: meta.date,
            n: meta.n,
            win: meta.win === "attacker",
            plant: meta.plant ? meta.plant[3] : null,
            prior,
            attackers,
          });
        });
      }
    }
    // "best available variation" for the riskiest attacks, chosen on pre-match rounds only
    const risky = out
      .flatMap((r) => r.attackers.map((a) => ({ r, a })))
      .filter(({ a }) => a.tested >= 15 && a.path.length >= 16)
      .sort((x, y) => x.a.clean - y.a.clean)
      .slice(0, 24);
    for (const { r, a } of risky) {
      const map = loadMapNode(r.map);
      const team = loadTeamNode(map, r.opponentId);
      const include = priorMask(team.rounds, r.date, r.key.split(":")[0]);
      // the real path as waypoints every ~4 s
      const pts: Route["points"] = [];
      for (let i = 0; i < a.path.length; i += 16) pts.push({ x: a.path[i], y: a.path[i + 1], hold: 0 });
      const last = a.path.length - 2;
      pts.push({ x: a.path[last], y: a.path[last + 1], hold: 0 });
      const s = new Searcher(map, team);
      const res = s.run({ leave: 0, points: pts }, include, [], map.library, { gens: 3, perGen: 120 });
      highlights.push({ key: r.key, player: a.name, original: res.original.train, best: res.best.train, tested: res.best.trainTested, route: res.best.route, note: "chosen and scored on the opponent's pre-match rounds" });
    }
    // calibration on Cloud9's real matches: did flagged paths really run into a fight?
    const paths = out.flatMap((r) => r.attackers).filter((a) => a.tested >= 15);
    const fought = (a: BBAttacker) => a.realFight !== null && a.realFight <= 30;
    const flagged = paths.filter((a) => a.clean < 0.25);
    const cleared = paths.filter((a) => a.clean >= 0.6);
    const summary = {
      paths: paths.length,
      flagged: [flagged.filter(fought).length, flagged.length],
      cleared: [cleared.filter(fought).length, cleared.length],
      // the fair test: every 2 s of each real path until its first kill, against the opponent's earlier rounds
      moments: moments.map(([n, k], i) => ({ lo: i / 5, hi: (i + 1) / 5, n, kill6: n ? k / n : 0 })),
    };
    writeJson("blackbox.json", { built: new Date().toISOString().slice(0, 10), minPrior: MIN_PRIOR, summary, rounds: out, variations: highlights });
    console.log(`black box: ${out.length} Cloud9 attack rounds, ${out.reduce((n, r) => n + r.attackers.length, 0)} attacker paths, ${highlights.length} variations`);
    expect(out.length).toBeGreaterThan(0);
  }, 600_000);
});
