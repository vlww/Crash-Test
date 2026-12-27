/**
 * Black Box for every team: each real attack path, replayed against only the opponent's rounds
 * from earlier days, scored by how far it gets before being spotted.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/blackbox2.task.test.ts
 *
 * Writes data/build/<map>/blackbox/<team>.json and data/build/<map>/blackbox/index.json (git-ignored).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { attackerCells, simulate } from "../../src/engine/contact";
import { priorMask } from "../../src/engine/prior";
import { distances, progressOf } from "../../src/engine/progress";
import { STEP } from "../../src/engine/route";
import type { MapData, RoundResult, TeamData } from "../../src/engine/types";
import { BUILD, hasBuild, loadMapNode, loadTeamNode } from "./common";

const MIN_PRIOR = 15;
const MIN_ATTACKS = 12;

function nearest(map: MapData, x: number, y: number): number {
  let best = 0;
  let bd = Infinity;
  map.callouts.forEach((c, i) => {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

function realPath(map: MapData, team: TeamData, r: number, p: number, until: number) {
  const n = team.n;
  const base = (r * 10 + p) * n * 2;
  const steps = Math.floor(until / STEP) + 1;
  const pos = new Float32Array(steps * 2);
  let lastX = NaN;
  let lastY = NaN;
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
  let first = -1;
  for (let k = 0; k < steps; k++)
    if (!Number.isNaN(pos[2 * k])) {
      first = k;
      break;
    }
  if (first < 0) return null;
  for (let k = 0; k < first; k++) {
    pos[2 * k] = pos[2 * first];
    pos[2 * k + 1] = pos[2 * first + 1];
  }
  return { pos, steps, known };
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("black box for every team", () => {
  it("replays every team's attacks against earlier rounds", () => {
    for (const mapName of ["haven", "lotus", "pearl"].filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map = loadMapNode(mapName);
      const outDir = path.join(BUILD, mapName, "blackbox");
      fs.mkdirSync(outDir, { recursive: true });
      const byAttacker = new Map<string, { name: string; rounds: unknown[]; spots: Map<number, number>; paths: number }>();
      for (const t of map.teams) {
        const team = loadTeamNode(map, t.id);
        const res: RoundResult[] = Array.from({ length: team.rounds.length }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }));
        team.rounds.forEach((meta, r) => {
          const include = priorMask(team.rounds, meta.date, meta.series);
          const prior = include.reduce((a, b) => a + b, 0);
          if (prior < MIN_PRIOR) return;
          const players: unknown[] = [];
          for (let p = 5; p < 10; p++) {
            const pl = meta.players[p];
            const until = Math.min(40, pl.death ?? 40, meta.plant ? meta.plant[0] : 40, meta.end);
            if (until < 5) continue;
            const rp = realPath(map, team, r, p, until);
            if (!rp || rp.known < 6) continue;
            const dist = distances(rp.pos, rp.steps);
            const L = dist[rp.steps - 1];
            if (L < 1500) continue;
            const sim = { pos: rp.pos, steps: rp.steps, cells: attackerCells(map, rp.pos, rp.steps), end: (rp.steps - 1) * STEP };
            const { results } = simulate(map, team, include, [sim], [], res);
            const pr = progressOf(results, include, dist, L);
            const votes = new Map<number, number>();
            results.forEach((x, i) => {
              if (!include[i] || x.outcome !== "crash") return;
              const c = nearest(map, rp.pos[2 * x.step], rp.pos[2 * x.step + 1]);
              votes.set(c, (votes.get(c) ?? 0) + 1);
            });
            const spot = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
            const fights = meta.kills.filter((k) => k[1] === p || k[2] === p).map((k) => k[0]);
            const ff = fights.length ? Math.min(...fights) : null;
            const fightShare = ff !== null && ff <= until ? dist[Math.min(rp.steps - 1, Math.round(ff / STEP))] / L : null;
            const pts: number[] = [];
            for (let k = 0; k < rp.steps; k += 4) pts.push(Math.round(rp.pos[2 * k]), Math.round(rp.pos[2 * k + 1]));
            players.push({ name: pl.name, agent: pl.agent, share: Math.round(pr.share * 1000) / 1000, spot, fight: fightShare === null ? null : Math.round(fightShare * 1000) / 1000, ft: ff, died: pl.death, path: pts });
          }
          if (!players.length) return;
          const entry = byAttacker.get(meta.attack) ?? { name: meta.attackName, rounds: [] as unknown[], spots: new Map<number, number>(), paths: 0 };
          entry.rounds.push({ key: meta.key, date: meta.date.slice(0, 10), opp: meta.defenseName, oppId: meta.defense, event: meta.event, n: meta.n, win: meta.win === "attacker", plant: meta.plant ? meta.plant[3] : null, prior, players });
          for (const pl of players as { spot: number; share: number }[]) {
            entry.paths++;
            if (pl.spot >= 0 && pl.share < 0.6) entry.spots.set(pl.spot, (entry.spots.get(pl.spot) ?? 0) + 1);
          }
          byAttacker.set(meta.attack, entry);
        });
      }
      const index: unknown[] = [];
      for (const [id, e] of byAttacker) {
        if (e.rounds.length < MIN_ATTACKS) continue;
        (e.rounds as { date: string; n: number }[]).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n));
        const spots = [...e.spots.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ place: map.callouts[c].name, x: map.callouts[c].x, y: map.callouts[c].y, n }));
        fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify({ team: id, name: e.name, paths: e.paths, spots, rounds: e.rounds }));
        index.push({ id, name: e.name, rounds: e.rounds.length, paths: e.paths });
      }
      fs.writeFileSync(path.join(outDir, "index.json"), JSON.stringify({ map: mapName, minPrior: MIN_PRIOR, teams: index }));
      console.log(mapName, index.length, "teams");
    }
    expect(true).toBe(true);
  }, 3_600_000);
});
