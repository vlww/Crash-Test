import { nearestFloor, STEP } from "../engine/route";

function xyOnFloor(map: MapData, x: number, y: number) {
  const [fx, fy] = nearestFloor(map, x, y);
  return { x: fx, y: fy };
}
import type { Callout, MapData, RoundResult, TeamData } from "../engine/types";
import type { Plan } from "./store";

export interface DangerSpot {
  rank: number;
  t: number; // route time of the cluster centre
  x: number;
  y: number;
  rounds: number[]; // round indices caught here
  from: string; // where the defenders who saw the attacker stood (callout)
  at: string; // where the attacker was (callout)
}

export function nearestCallout(map: MapData, x: number, y: number): Callout {
  let best = map.callouts[0];
  let bd = Infinity;
  for (const c of map.callouts) {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

export function defenderPos(map: MapData, team: TeamData, r: number, d: number, t: number): [number, number] | null {
  if (d < 0) return null;
  const n = team.n;
  const s = Math.min(n - 1, Math.floor(t / team.step));
  const i = ((r * 10 + d) * n + s) * 2;
  const xv = team.tracks[i];
  if (xv === map.track.unknown || xv === map.track.dead) return null;
  return [map.grid.x0 + xv * 10, map.grid.y0 + team.tracks[i + 1] * 10];
}

/** Group crashes by when they happen along the route; the three busiest windows are the danger spots. */
export function dangerSpots(map: MapData, team: TeamData, plans: Plan[], results: RoundResult[], include: Uint8Array, window = 3): DangerSpot[] {
  const items: { t: number; r: number; q: number }[] = [];
  results.forEach((res, r) => {
    if (include[r] && res.outcome === "crash") items.push({ t: res.step * STEP, r, q: res.route });
  });
  items.sort((a, b) => a.t - b.t);
  const taken = new Uint8Array(items.length);
  const spots: DangerSpot[] = [];
  for (let rank = 1; rank <= 3; rank++) {
    let best = -1;
    let bestN = 0;
    let j = 0;
    for (let i = 0; i < items.length; i++) {
      if (taken[i]) continue;
      if (j < i) j = i;
      while (j + 1 < items.length && items[j + 1].t - items[i].t <= window && !taken[j + 1]) j++;
      let n = 0;
      for (let k = i; k <= j; k++) if (!taken[k]) n++;
      if (n > bestN) {
        bestN = n;
        best = i;
      }
    }
    if (best < 0 || bestN < 2) break;
    const members: number[] = [];
    const ts: number[] = [];
    for (let k = best; k < items.length && items[k].t - items[best].t <= window; k++) {
      if (taken[k]) continue;
      taken[k] = 1;
      members.push(k);
      ts.push(items[k].t);
    }
    const tMed = ts[Math.floor(ts.length / 2)];
    const q = items[members[0]].q;
    const plan = plans[Math.max(0, q)];
    const kk = Math.min(plan.timed.steps - 1, Math.round(tMed / STEP));
    const x = plan.timed.pos[2 * kk];
    const y = plan.timed.pos[2 * kk + 1];
    // where were the spotters?
    const votes = new Map<string, number>();
    for (const k of members) {
      const it = items[k];
      const res = results[it.r];
      const p = defenderPos(map, team, it.r, res.defender, it.t);
      if (!p) continue;
      const c = nearestCallout(map, p[0], p[1]).name;
      votes.set(c, (votes.get(c) ?? 0) + 1);
    }
    const from = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    spots.push({ rank, t: tMed, x, y, rounds: members.map((k) => items[k].r), from, at: nearestCallout(map, x, y).name });
  }
  return spots;
}

/**
 * Where they spot you, grouped by place the same way the Lab does (the place nearest the
 * attacker at the moment of the sighting). Top three places with at least two rounds.
 */
export function spotsByPlace(map: MapData, team: TeamData, plans: Plan[], results: RoundResult[], include: Uint8Array): DangerSpot[] {
  const by = new Map<string, { xs: number; ys: number; ts: number[]; rounds: number[]; votes: Map<string, number> }>();
  results.forEach((res, r) => {
    if (!include[r] || res.outcome !== "crash") return;
    const plan = plans[Math.max(0, res.route)];
    const k = Math.min(plan.timed.steps - 1, res.step);
    const x = plan.timed.pos[2 * k];
    const y = plan.timed.pos[2 * k + 1];
    const name = nearestCallout(map, x, y).name;
    const e = by.get(name) ?? { xs: 0, ys: 0, ts: [] as number[], rounds: [] as number[], votes: new Map<string, number>() };
    e.xs += x;
    e.ys += y;
    e.ts.push(res.step * STEP);
    e.rounds.push(r);
    const p = defenderPos(map, team, r, res.defender, res.step * STEP);
    if (p) {
      const c = nearestCallout(map, p[0], p[1]).name;
      e.votes.set(c, (e.votes.get(c) ?? 0) + 1);
    }
    by.set(name, e);
  });
  return [...by.entries()]
    .filter(([, e]) => e.rounds.length >= 2)
    .sort((a, b) => b[1].rounds.length - a[1].rounds.length)
    .slice(0, 3)
    .map(([at, e], i) => {
      const ts = [...e.ts].sort((a, b) => a - b);
      return {
        rank: i + 1,
        t: ts[Math.floor(ts.length / 2)],
        ...xyOnFloor(map, e.xs / e.rounds.length, e.ys / e.rounds.length),
        rounds: e.rounds,
        from: [...e.votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
        at,
      };
    });
}
