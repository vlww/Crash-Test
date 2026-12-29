import { cellAt } from "./load";
import { STEP } from "./route";
import type { MapData, RoundResult, Smoke, TeamData, TrapZone } from "./types";

/**
 * The contact rule, identical to pipeline/ct/contact.py:
 *
 * For each step k (t = k * STEP) up to the end of the route, for each defender d of a
 * recorded round, take the defender's track sample s = floor(t / track step). The round
 * crashes at the first k where the defender is alive and known, the attacker's cell and the
 * defender's cell share a learned sightline, and no active smoke covers the line between them.
 * If the recorded round ended, or lost track of a defender, before the route finished, it is
 * "short" (censored): we only know they hadn't spotted you up to there.
 *
 * Setup areas (traps): in a round where the setup was placed, an attacker inside its circle after
 * it went up is spotted too (defender -1, `trap` set). Smokes don't hide you from a trap.
 */


/** Attacker cell per step for a timed route. */
export function attackerCells(map: MapData, pos: Float32Array, steps: number): Int16Array {
  const out = new Int16Array(steps);
  for (let k = 0; k < steps; k++) out[k] = cellAt(map, pos[2 * k], pos[2 * k + 1]);
  return out;
}

export function segmentHitsCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / L2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const px = ax + dx * t - cx;
  const py = ay + dy * t - cy;
  return px * px + py * py < r * r;
}

export interface SimRoute {
  pos: Float32Array;
  steps: number;
  cells: Int16Array;
  /** route end in seconds */
  end: number;
}

export function simulateRound(
  map: MapData,
  team: TeamData,
  r: number,
  routes: SimRoute[],
  smokes: Smoke[],
  out: RoundResult,
  traps: TrapZone[] = [],
): RoundResult {
  const n = team.n;
  const ratio = team.step / STEP; // track samples are every 0.5 s, steps every 0.25 s
  const roundEnd = Math.min(team.rounds[r].end, team.lostAt[r]);
  let maxSteps = 0;
  for (const rt of routes) if (rt.steps > maxSteps) maxSteps = rt.steps;
  const tracks = team.tracks;
  const x0 = map.grid.x0;
  const y0 = map.grid.y0;
  const hasSmoke = smokes.length > 0;
  let live: TrapZone[] | null = null;
  for (const tz of traps) if (tz.up[r] === tz.up[r]) (live ??= []).push(tz);
  for (let k = 0; k < maxSteps; k++) {
    const t = k * STEP;
    if (t > roundEnd) break;
    const s = Math.floor(k / ratio);
    if (s >= n) break;
    for (let q = 0; q < routes.length; q++) {
      const rt = routes[q];
      if (k >= rt.steps) continue;
      if (live) {
        const ax = rt.pos[2 * k];
        const ay = rt.pos[2 * k + 1];
        for (const tz of live) {
          if (t < tz.up[r]) continue;
          const dx = ax - tz.x;
          const dy = ay - tz.y;
          if (dx * dx + dy * dy < tz.r * tz.r) {
            out.outcome = "crash";
            out.censor = -1;
            out.step = k;
            out.defender = -1;
            out.route = q;
            out.trap = traps.indexOf(tz);
            return out;
          }
        }
      }
      const ca = rt.cells[k];
      if (ca < 0) continue;
      const rowBase = ca * map.words;
      for (let d = 0; d < 5; d++) {
        const cd = team.defCells[(r * 5 + d) * n + s];
        if (cd < 0) continue;
        if (((map.vis[rowBase + (cd >> 5)] >>> (cd & 31)) & 1) === 0) continue;
        if (hasSmoke) {
          const ti = ((r * 10 + d) * n + s) * 2;
          const dx = x0 + tracks[ti] * 10;
          const dy = y0 + tracks[ti + 1] * 10;
          const ax = rt.pos[2 * k];
          const ay = rt.pos[2 * k + 1];
          let blocked = false;
          for (const sm of smokes) {
            if (t >= sm.t0 && t < sm.t1 && segmentHitsCircle(ax, ay, dx, dy, sm.x, sm.y, sm.r)) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
        }
        out.outcome = "crash";
        out.censor = -1;
        out.step = k;
        out.defender = d;
        out.route = q;
        out.trap = undefined;
        return out;
      }
    }
  }
  let routeEnd = 0;
  for (const rt of routes) routeEnd = Math.max(routeEnd, rt.end);
  out.outcome = routeEnd > roundEnd ? "short" : "clean";
  out.censor = out.outcome === "short" ? Math.max(0, Math.floor(roundEnd / STEP)) : -1;
  out.step = -1;
  out.defender = -1;
  out.route = -1;
  out.trap = undefined;
  return out;
}

/**
 * Crossfires: how many defenders can see you within one second of the first sighting (the step that
 * spotted you and the four quarter-second steps after it), following the same route with the same
 * smokes. Sightlines are learned from kills and hits, so this counts the fights you could be in, not
 * who would win them. Computed apart from the contact rule, which it doesn't change.
 */
export function seenWithin(map: MapData, team: TeamData, r: number, rt: SimRoute, step: number, smokes: Smoke[], window = 4): number {
  const n = team.n;
  const ratio = team.step / STEP;
  const roundEnd = Math.min(team.rounds[r].end, team.lostAt[r]);
  let seen = 0;
  for (let k = Math.max(0, step); k <= step + window && k < rt.steps; k++) {
    const t = k * STEP;
    if (t > roundEnd) break;
    const s = Math.floor(k / ratio);
    if (s >= n) break;
    const ca = rt.cells[k];
    if (ca < 0) continue;
    const rowBase = ca * map.words;
    for (let d = 0; d < 5; d++) {
      if (seen & (1 << d)) continue;
      const cd = team.defCells[(r * 5 + d) * n + s];
      if (cd < 0 || ((map.vis[rowBase + (cd >> 5)] >>> (cd & 31)) & 1) === 0) continue;
      if (smokes.length) {
        const ti = ((r * 10 + d) * n + s) * 2;
        const dx = map.grid.x0 + team.tracks[ti] * 10;
        const dy = map.grid.y0 + team.tracks[ti + 1] * 10;
        const ax = rt.pos[2 * k];
        const ay = rt.pos[2 * k + 1];
        if (smokes.some((sm) => t >= sm.t0 && t < sm.t1 && segmentHitsCircle(ax, ay, dx, dy, sm.x, sm.y, sm.r))) continue;
      }
      seen |= 1 << d;
    }
  }
  let c = 0;
  for (let d = 0; d < 5; d++) if (seen & (1 << d)) c++;
  return c;
}

export interface Score {
  clean: number;
  crashed: number;
  short: number;
  tested: number; // clean + crashed
  rate: number; // clean / tested
}

export function simulate(
  map: MapData,
  team: TeamData,
  include: Uint8Array,
  routes: SimRoute[],
  smokes: Smoke[],
  results?: RoundResult[],
  traps: TrapZone[] = [],
): { results: RoundResult[]; score: Score } {
  const R = team.rounds.length;
  const res = results ?? Array.from({ length: R }, () => ({ outcome: "clean" as const, step: -1, defender: -1, route: -1 }) as RoundResult);
  let clean = 0;
  let crashed = 0;
  let short = 0;
  for (let r = 0; r < R; r++) {
    if (!include[r]) continue;
    simulateRound(map, team, r, routes, smokes, res[r], traps);
    if (res[r].outcome === "crash") crashed++;
    else if (res[r].outcome === "clean") clean++;
    else short++;
  }
  const tested = clean + crashed;
  return { results: res, score: { clean, crashed, short, tested, rate: tested ? clean / tested : 0 } };
}
