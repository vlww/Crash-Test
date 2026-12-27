/**
 * Does "how far you get before being spotted" predict what really happens in later matches,
 * and does it do better than the old "never seen on the whole route" score?
 *
 * For each opponent: its older two thirds of defending rounds are the reference; every real attacker
 * path in its newest third is scored against them. Outcome: how far that player really got along
 * their path before their first kill or death (censored if neither happened).
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/score-eval.task.test.ts
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { attackerCells, simulate } from "../../src/engine/contact";
import { distances, progressOf } from "../../src/engine/progress";
import { STEP } from "../../src/engine/route";
import { splitByDate } from "../../src/engine/search";
import type { MapData, RoundResult, TeamData } from "../../src/engine/types";
import { BUILD, hasBuild, loadMapNode, loadTeamNode, writeJson } from "./common";

const MAPS = ["haven", "lotus", "pearl"];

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

/** Harrell's C: among comparable pairs, how often the higher prediction went further. */
function cIndex(pred: number[], dist: number[], event: boolean[]): number {
  let conc = 0;
  let total = 0;
  for (let i = 0; i < pred.length; i++) {
    if (!event[i]) continue;
    for (let j = 0; j < pred.length; j++) {
      if (dist[j] <= dist[i]) continue;
      total++;
      if (pred[j] > pred[i]) conc++;
      else if (pred[j] === pred[i]) conc += 0.5;
    }
  }
  return total ? conc / total : 0.5;
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("score validation", () => {
  it("compares the new and old scores on later matches", () => {
    const out: Record<string, unknown> = {};
    for (const mapName of MAPS.filter((m) => fs.existsSync(path.join(BUILD, m, "map.json")))) {
      const map = loadMapNode(mapName);
      const moments: { old: number; hz: number; fight: boolean }[] = [];
      const rows: { share: number; dist: number; clean: number; len: number; realD: number; event: boolean; place: string | null; realPlace: string | null }[] = [];
      for (const t of map.teams.filter((x) => x.rounds >= 60).slice(0, 15)) {
        const team = loadTeamNode(map, t.id);
        const all = new Uint8Array(team.rounds.length).fill(1);
        const { train, test } = splitByDate(team, all);
        const res: RoundResult[] = Array.from({ length: team.rounds.length }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }));
        team.rounds.forEach((meta, r) => {
          if (!test[r]) return;
          for (let p = 5; p < 10; p++) {
            const pl = meta.players[p];
            const fights = meta.kills.filter((k) => k[1] === p || k[2] === p).map((k) => k[0]);
            const firstFight = fights.length ? Math.min(...fights) : Infinity;
            const until = Math.min(40, meta.plant ? meta.plant[0] : 40, meta.end, pl.death ?? 40);
            if (until < 6) continue;
            const rp = realPath(map, team, r, p, until);
            if (!rp || rp.known < 8) continue;
            const dist = distances(rp.pos, rp.steps);
            const L = dist[rp.steps - 1];
            if (L < 1500) continue; // the player barely moved
            const sim = { pos: rp.pos, steps: rp.steps, cells: attackerCells(map, rp.pos, rp.steps), end: (rp.steps - 1) * STEP };
            const { results, score } = simulate(map, team, train, [sim], [], res);
            const pr = progressOf(results, train, dist, L);
            // where the reference rounds usually spot this path
            const votes = new Map<string, number>();
            results.forEach((x, i) => {
              if (!train[i] || x.outcome !== "crash") return;
              const nm = nearestName(map, rp.pos[2 * x.step], rp.pos[2 * x.step + 1]);
              votes.set(nm, (votes.get(nm) ?? 0) + 1);
            });
            const place = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
            const event = firstFight <= until;
            const k = event ? Math.min(rp.steps - 1, Math.round(firstFight / STEP)) : rp.steps - 1;
            // per-moment comparison, using only what happened up to each moment
            for (let tt = 2; tt < until - 0.5 && tt < firstFight; tt += 2) {
              const kk = Math.round(tt / STEP);
              const k0 = kk - 8; // 2 s earlier
              const ca = sim.cells[kk];
              if (ca < 0) continue;
              const s = Math.floor(tt / team.step);
              let seen = 0;
              let ref = 0;
              let atRisk = 0;
              let hit = 0;
              for (let i = 0; i < team.rounds.length; i++) {
                if (!train[i] || Math.min(team.rounds[i].end, team.lostAt[i]) < tt) continue;
                ref++;
                for (let d = 0; d < 5; d++) {
                  const cd = team.defCells[(i * 5 + d) * team.n + s];
                  if (cd >= 0 && (map.vis[ca * map.words + (cd >> 5)] >>> (cd & 31)) & 1) {
                    seen++;
                    break;
                  }
                }
                const x = results[i];
                const spotAt = x.outcome === "crash" ? x.step : Infinity;
                if (spotAt > k0) {
                  atRisk++;
                  if (spotAt <= kk) hit++;
                }
              }
              if (!ref || !atRisk) continue;
              moments.push({ old: seen / ref, hz: hit / atRisk, fight: firstFight > tt && firstFight <= tt + 6 });
            }
            rows.push({
              share: pr.share,
              dist: pr.share * L,
              clean: score.rate,
              len: L,
              realD: dist[k],
              event,
              place,
              realPlace: event ? nearestName(map, rp.pos[2 * k], rp.pos[2 * k + 1]) : null,
            });
          }
        });
      }
      const auc = (key: "old" | "hz") => {
        const pos = moments.filter((m) => m.fight).map((m) => m[key]);
        const neg = moments.filter((m) => !m.fight).map((m) => m[key]);
        let c = 0;
        const sn = [...neg].sort((a, b) => a - b);
        for (const v of pos) {
          let lo = 0;
          let hi = sn.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (sn[mid] < v) lo = mid + 1;
            else hi = mid;
          }
          let eq = lo;
          while (eq < sn.length && sn[eq] === v) eq++;
          c += lo + (eq - lo) / 2;
        }
        return pos.length && neg.length ? c / (pos.length * neg.length) : 0.5;
      };
      const buckets = [0, 0.05, 0.1, 0.2, 0.4, 1.01].slice(0, -1).map((lo, i, a) => {
        const hi = [0.05, 0.1, 0.2, 0.4, 1.01][i];
        const sel = moments.filter((m) => m.hz >= lo && m.hz < hi);
        void a;
        return { lo, hi: Math.min(1, hi), n: sel.length, fight6: sel.length ? sel.filter((m) => m.fight).length / sel.length : 0 };
      });
      const ev = rows.filter((r) => r.event && r.place);
      const placeHit = ev.filter((r) => r.place === r.realPlace).length;
      // baseline: the most common first-fight place on this map among these paths
      const counts = new Map<string, number>();
      for (const r of ev) counts.set(r.realPlace!, (counts.get(r.realPlace!) ?? 0) + 1);
      const baseline = Math.max(0, ...counts.values());
      out[mapName] = {
        paths: rows.length,
        withFight: rows.filter((r) => r.event).length,
        cNewDistance: cIndex(rows.map((r) => r.dist), rows.map((r) => r.realD), rows.map((r) => r.event)),
        cOldClean: cIndex(rows.map((r) => r.clean), rows.map((r) => r.realD), rows.map((r) => r.event)),
        cOldCleanTimesLength: cIndex(rows.map((r) => r.clean * r.len), rows.map((r) => r.realD), rows.map((r) => r.event)),
        cRouteLengthOnly: cIndex(rows.map((r) => r.len), rows.map((r) => r.realD), rows.map((r) => r.event)),
        moments: moments.length,
        aucOldExposure: auc("old"),
        aucNewHazard: auc("hz"),
        hazardCalibration: buckets,
        placeHit: [placeHit, ev.length],
        placeBaseline: [baseline, ev.length],
      };
      console.log(mapName, JSON.stringify(out[mapName]));
    }
    writeJson("score-eval.json", { built: new Date().toISOString().slice(0, 10), maps: out });
    expect(Object.keys(out).length).toBeGreaterThan(0);
  }, 1_800_000);
});
