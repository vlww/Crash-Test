import { attackerCells, simulate, type SimRoute } from "./contact";
import { distances, progressOf } from "./progress";
import { buildPath, timeRoute, Walker } from "./route";
import type { LibraryRoute, MapData, Route, RoundResult, Smoke, TeamData, TrapZone } from "./types";
import { STEP } from "./route";

/**
 * "Improve this attack", done honestly:
 * - candidates come from real pro routes with similar start and end, plus time shifts, holds and
 *   small detours that stay on walkable ground;
 * - the winner is picked on the opponent's OLDER rounds;
 * - the number reported is its score on NEWER rounds the search never saw.
 */

export interface Candidate {
  id: number;
  route: Route;
  origin: string; // "yours" | "timing" | "detour" | "hold" | "pro" | "mutation"
  gen: number;
  train: number; // clean rate on older rounds
  trainTested: number;
  test?: number;
  testTested?: number;
  xy?: Float64Array; // path polyline for drawing
  /** smokes in this plan (the ones you placed, or the search's) */
  smokes: Smoke[];
  /** improvement over your plan in each chronological slice of the older rounds */
  folds?: number[];
}

export interface SearchSplit {
  train: Uint8Array;
  test: Uint8Array;
  trainCount: number;
  testCount: number;
  cutDate: string;
}

export interface SearchResult {
  split: SearchSplit;
  original: Candidate;
  best: Candidate;
  generations: Candidate[][]; // every candidate per generation, for the animation
  survivors: number[][]; // ids kept after each generation
  averageTest: number; // mean unseen score of all distinct candidates
  /** the best plan picked the same way without adding smokes (to measure what smokes add) */
  bestNoSmoke: Candidate;
  /**
   * The best plan itself with the smokes the search added taken out (yours stay), scored on the
   * same newer rounds. Null when the search added no smokes.
   */
  withoutAdded: { test: number; tested: number } | null;
  evaluated: number;
  ms: number;
}

/** Older two thirds of the included rounds train the search; the newest third tests it. */
export function splitByDate(team: TeamData, include: Uint8Array, testFrac = 1 / 3): SearchSplit {
  const idx: number[] = [];
  for (let r = 0; r < team.rounds.length; r++) if (include[r]) idx.push(r);
  idx.sort((a, b) => (team.rounds[a].date < team.rounds[b].date ? -1 : team.rounds[a].date > team.rounds[b].date ? 1 : a - b));
  // split on a game boundary so rounds of one match never sit on both sides
  let cut = Math.floor(idx.length * (1 - testFrac));
  while (cut > 0 && cut < idx.length && team.rounds[idx[cut]].game === team.rounds[idx[cut - 1]].game) cut++;
  const train = new Uint8Array(team.rounds.length);
  const test = new Uint8Array(team.rounds.length);
  idx.forEach((r, i) => (i < cut ? (train[r] = 1) : (test[r] = 1)));
  return { train, test, trainCount: cut, testCount: idx.length - cut, cutDate: idx[cut] !== undefined ? team.rounds[idx[cut]].date : "" };
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** True if the route turns back on itself anywhere (more than 110 degrees). */
export function doublesBack(points: Route["points"]): boolean {
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    const v1x = b.x - a.x;
    const v1y = b.y - a.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const L = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (L && (v1x * v2x + v1y * v2y) / L < Math.cos((110 * Math.PI) / 180)) return true;
  }
  return false;
}

/** Remove the waypoints where a route doubles back. */
export function unwind(points: Route["points"]): Route["points"] {
  let pts = points.map((p) => ({ ...p }));
  for (let pass = 0; pass < 8 && doublesBack(pts); pass++) {
    for (let i = 1; i < pts.length - 1; i++) {
      if (doublesBack(pts.slice(i - 1, i + 2))) {
        pts = [...pts.slice(0, i), ...pts.slice(i + 1)];
        break;
      }
    }
  }
  return pts;
}

export const SMOKE_R = 410; // cm: Omen's Dark Cover and Brimstone's Sky Smoke are about 4.1 m in radius
export const SMOKE_S = 15; // s: Dark Cover lasts 15 s (Sky Smoke 19.25 s, Nebula 14.25 s)
export const SMOKE_EARLIEST = 3; // s: a smoke can't be up before it has been thrown

export type PickRule = "max" | "steady";

export class Searcher {
  private walker: Walker;
  private results: RoundResult[];
  constructor(
    private map: MapData,
    private team: TeamData,
  ) {
    this.walker = new Walker(map);
    const q90 = (xs: number[]) => {
      const v = [...xs].sort((a, b) => a - b);
      return v.length ? v[Math.floor(v.length * 0.9)] : 10;
    };
    this.leaveCap = q90(map.library.map((l) => l.leave));
    this.holdCap = q90(map.library.map((l) => l.points.reduce((a, p) => a + p.hold, 0)));
    this.results = Array.from({ length: team.rounds.length }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }) as RoundResult);
  }

  /** setup areas that count as being spotted (Beat this setup) */
  traps: TrapZone[] = [];

  get teamData(): TeamData {
    return this.team;
  }

  sim(route: Route): SimRoute & { xy: Float64Array } {
    const path = buildPath(this.walker, route);
    const timed = timeRoute(path, route);
    return { pos: timed.pos, steps: timed.steps, cells: attackerCells(this.map, timed.pos, timed.steps), end: timed.end, xy: path.xy };
  }

  /** How far the plan gets before being spotted (share of its route, Kaplan–Meier, see progress.ts). */
  score(route: Route, include: Uint8Array, smokes: Smoke[], _others: SimRoute[] = [], folds: Uint8Array[] = []) {
    const s = this.sim(route);
    const { results } = simulate(this.map, this.team, include, [s], smokes, this.results, this.traps);
    const dist = distances(s.pos, s.steps);
    const L = dist[s.steps - 1];
    const p = progressOf(results, include, dist, L);
    return { rate: p.share, tested: p.rounds, xy: s.xy, reached: p.reached, folds: folds.map((f) => progressOf(results, f, dist, L).share) };
  }

  /** Waiting limits from real pro routes on this map (90th percentile), so suggestions stay playable. */
  readonly leaveCap: number;
  readonly holdCap: number;

  private snap(x: number, y: number): [number, number] {
    return this.walker.snap(x, y);
  }

  /** Variations of one route: timing, holds, and detours of each interior waypoint. */
  private variations(base: Route, rand: () => number, n: number, origin: string): { route: Route; origin: string }[] {
    const out: { route: Route; origin: string }[] = [];
    const pts = base.points;
    for (let i = 0; i < n; i++) {
      const kind = rand();
      if (kind < 0.3) {
        const leave = Math.max(0, Math.min(this.leaveCap, base.leave + Math.round((rand() * 2 - 0.6) * 10 * 2) / 2));
        out.push({ route: { leave, points: pts.map((p) => ({ ...p })) }, origin: origin === "pro" ? "pro" : "timing" });
      } else if (kind < 0.5 && pts.length > 2 && pts.reduce((a, p) => a + p.hold, 0) + 2 <= this.holdCap) {
        const k = 1 + Math.floor(rand() * (pts.length - 2));
        const total = pts.reduce((a, p) => a + p.hold, 0);
        const hold = Math.min([2, 3, 4, 6, 8][Math.floor(rand() * 5)], this.holdCap - total);
        out.push({ route: { leave: base.leave, points: pts.map((p, j) => (j === k ? { ...p, hold: Math.min(20, p.hold + hold) } : { ...p })) }, origin: origin === "pro" ? "pro" : "hold" });
      } else {
        const moved = pts.map((p) => ({ ...p }));
        const count = 1 + Math.floor(rand() * 2);
        for (let c = 0; c < count && pts.length > 2; c++) {
          const k = 1 + Math.floor(rand() * (pts.length - 2));
          const a = rand() * Math.PI * 2;
          const d = 150 + rand() * 450;
          const [sx, sy] = this.snap(moved[k].x + Math.cos(a) * d, moved[k].y + Math.sin(a) * d);
          moved[k].x = sx;
          moved[k].y = sy;
        }
        if (doublesBack(moved)) {
          out.push({ route: { leave: base.leave, points: pts.map((p) => ({ ...p })) }, origin: origin === "pro" ? "pro" : "timing" });
        } else {
          out.push({ route: { leave: base.leave, points: moved }, origin: origin === "pro" ? "pro" : "detour" });
        }
      }
    }
    return out;
  }

  /**
   * Where smokes could help this route: for every older round that spots it, points on the line
   * between the attacker and the defender who spotted them, grouped into 5 m squares. Returns the
   * busiest squares with the time the sightings there usually happen.
   */
  smokeSpots(route: Route, include: Uint8Array, smokes: Smoke[], max = 8): { x: number; y: number; t: number; n: number }[] {
    const s = this.sim(route);
    const { results } = simulate(this.map, this.team, include, [s], smokes, this.results, this.traps);
    const team = this.team;
    const bins = new Map<string, { x: number; y: number; ts: number[]; n: number }>();
    for (let r = 0; r < results.length; r++) {
      const res = results[r];
      if (!include[r] || res.outcome !== "crash" || res.defender < 0) continue;
      const k = res.step;
      const ax = s.pos[2 * k];
      const ay = s.pos[2 * k + 1];
      const si = Math.min(team.n - 1, Math.floor((k * STEP) / team.step));
      const ti = ((r * 10 + res.defender) * team.n + si) * 2;
      const dx = this.map.grid.x0 + team.tracks[ti] * 10;
      const dy = this.map.grid.y0 + team.tracks[ti + 1] * 10;
      const len = Math.hypot(dx - ax, dy - ay);
      if (len < SMOKE_R * 1.5) continue; // too close to smoke between
      for (const f of [0.55, 0.8]) {
        const [x, y] = this.snap(ax + (dx - ax) * f, ay + (dy - ay) * f);
        const key = `${Math.round(x / 500)},${Math.round(y / 500)}`;
        const b = bins.get(key) ?? { x: 0, y: 0, ts: [], n: 0 };
        b.x = (b.x * b.n + x) / (b.n + 1);
        b.y = (b.y * b.n + y) / (b.n + 1);
        b.n++;
        b.ts.push(k * STEP);
        bins.set(key, b);
      }
    }
    return [...bins.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, max)
      .map((b) => {
        const ts = b.ts.sort((p, q) => p - q);
        // the average of points on the floor can land on a wall: put it back on the floor
        const [x, y] = this.snap(b.x, b.y);
        return { x, y, t: ts[Math.floor(ts.length * 0.25)], n: b.n };
      });
  }

  run(
    route: Route,
    include: Uint8Array,
    smokes: Smoke[],
    library: LibraryRoute[],
    opts: {
      seed?: number;
      gens?: number;
      perGen?: number;
      keep?: number;
      others?: Route[];
      smokes?: number;
      pick?: PickRule;
      onlyRoutes?: boolean;
      jitter?: number;
      /** a fixed split instead of older/newer by date (the offline opponent check; the Lab never sets it) */
      split?: SearchSplit;
    } = {},
  ): SearchResult {
    const t0 = performance.now();
    const rand = rng(opts.seed ?? 7);
    const gens = opts.gens ?? 4;
    const perGen = opts.perGen ?? 160;
    const keep = opts.keep ?? 16;
    const maxSmokes = opts.smokes ?? 2;
    const pick = opts.pick ?? "steady";
    const split = opts.split ?? splitByDate(this.team, include);
    const folds = chronoFolds(this.team, split.train, 3);
    const others = (opts.others ?? []).map((r) => this.sim(r));
    let nextId = 0;
    const evaluate = (r: Route, origin: string, gen: number, sm: Smoke[] = smokes): Candidate => {
      const s = this.score(r, split.train, sm, others, folds);
      return { id: nextId++, route: r, origin, gen, train: s.rate, trainTested: s.tested, xy: s.xy, smokes: sm, folds: s.folds };
    };
    const original = evaluate(route, "yours", 0);

    // generation 0: real pro routes with a similar start and end, plus variations of yours
    const start = route.points[0];
    const end = route.points[route.points.length - 1];
    const near = library
      .map((l) => {
        const a = l.points[0];
        const b = l.points[l.points.length - 1];
        return { l, d: Math.hypot(a.x - start.x, a.y - start.y) * 0.5 + Math.hypot(b.x - end.x, b.y - end.y) };
      })
      .filter((x) => x.d < 2200)
      .sort((x, y) => x.d - y.d)
      .slice(0, 60);
    const seeds: { route: Route; origin: string }[] = [];
    for (const { l } of near) {
      // keep your start and end so the plan still begins and finishes where you meant
      const pts = l.points.map((p) => ({ x: p.x, y: p.y, hold: p.hold }));
      pts[0] = { ...start, hold: 0 };
      pts[pts.length - 1] = { ...end };
      let budget = this.holdCap;
      for (const p of pts) {
        p.hold = Math.min(p.hold, budget);
        budget -= p.hold;
      }
      seeds.push({ route: { leave: Math.min(l.leave, this.leaveCap), points: unwind(pts) }, origin: "pro" });
    }
    seeds.push(...this.variations(route, rand, Math.max(0, perGen - seeds.length), "yours"));
    const generations: Candidate[][] = [];
    const survivors: number[][] = [];
    let pool = seeds.map((s) => evaluate(s.route, s.origin, 0));
    pool.push(original);
    const all: Candidate[] = [...pool];
    const rank = (a: Candidate, b: Candidate) => b.train - a.train || a.route.leave - b.route.leave;
    for (let g = 0; g < gens; g++) {
      generations.push(pool);
      const kept = [...pool].sort(rank).slice(0, keep);
      survivors.push(kept.map((c) => c.id));
      if (g === gens - 1) break;
      const children: Candidate[] = [];
      for (let i = 0; i < perGen; i++) {
        const parent = kept[Math.floor(Math.pow(rand(), 1.6) * kept.length)];
        const [v] = this.variations(parent.route, rand, 1, parent.origin === "pro" ? "pro" : "mutation");
        children.push(evaluate(v.route, parent.origin === "pro" ? "pro" : v.origin, g + 1));
      }
      pool = [...kept, ...children];
      all.push(...children);
    }

    // smokes: for the strongest routes (and yours), add one smoke, then a second, where it blocks most
    const routeOnly = [...new Map(all.map((c) => [c.id, c])).values()];
    const smoked: Candidate[] = [];
    if (maxSmokes > 0 && !opts.onlyRoutes) {
      const bases = [original, ...[...routeOnly].sort(rank).filter((c) => c !== original).slice(0, 6)];
      for (const base of bases) {
        let cur = base;
        for (let n = cur.smokes.length; n < maxSmokes; n++) {
          const spots = this.smokeSpots(cur.route, split.train, cur.smokes, 6);
          let bestHere: Candidate | null = null;
          for (const sp of spots) {
            for (const lead of [2, 5]) {
              const t0s = Math.max(SMOKE_EARLIEST, sp.t - lead);
              const sm: Smoke = { id: `auto${n}`, x: sp.x, y: sp.y, r: SMOKE_R, t0: t0s, t1: t0s + SMOKE_S };
              const c = evaluate(cur.route, cur.origin, gens, [...cur.smokes, sm]);
              smoked.push(c);
              if (!bestHere || c.train > bestHere.train) bestHere = c;
            }
          }
          if (!bestHere || bestHere.train <= cur.train + 0.01) break;
          cur = bestHere;
        }
      }
    }
    const candidates = [...routeOnly, ...smoked];
    // nobody times a real attack to the quarter second: judge the leading plans with the whole plan
    // (and its smokes) a little earlier and a little later too, and keep the average
    const jitter = opts.jitter ?? 1.5;
    if (jitter > 0) {
      const top = new Set([original, ...[...routeOnly].sort(rank).slice(0, 30), ...[...smoked].sort(rank).slice(0, 30)]);
      for (const c of top) {
        const runs = [c.folds!];
        let train = c.train;
        for (const d of [-jitter, jitter]) {
          const shift = Math.max(-c.route.leave, d);
          const r = { leave: c.route.leave + shift, points: c.route.points };
          const sm = c.smokes.map((q) => (q.id.startsWith("auto") ? { ...q, t0: Math.max(SMOKE_EARLIEST, q.t0 + shift), t1: Math.max(SMOKE_EARLIEST, q.t0 + shift) + (q.t1 - q.t0) } : q));
          const sc = this.score(r, split.train, sm, others, folds);
          runs.push(sc.folds);
          train += sc.rate;
        }
        c.folds = c.folds!.map((_, i) => runs.reduce((a, f) => a + f[i], 0) / runs.length);
        c.train = train / runs.length;
      }
      for (const c of candidates) if (!top.has(c)) c.folds = undefined;
    }
    const chooser = (list: Candidate[]) => choose(list, original, pick);
    const best = chooser(candidates);
    const bestNoSmoke = chooser(routeOnly);
    // honest numbers: score on the newer rounds
    const test = (c: Candidate) => {
      if (c.test !== undefined) return;
      const s = this.score(c.route, split.test, c.smokes, others);
      c.test = s.rate;
      c.testTested = s.tested;
    };
    test(original);
    test(best);
    test(bestNoSmoke);
    const own = best.smokes.filter((q) => !q.id.startsWith("auto"));
    let withoutAdded: SearchResult["withoutAdded"] = null;
    if (own.length < best.smokes.length) {
      const s = this.score(best.route, split.test, own, others);
      withoutAdded = { test: s.rate, tested: s.tested };
    }
    let sum = 0;
    let cnt = 0;
    for (const c of routeOnly) {
      if (c.trainTested === 0) continue;
      const s = this.score(c.route, split.test, c.smokes, others);
      if (s.tested) {
        sum += s.rate;
        cnt++;
      }
    }
    return { split, original, best, bestNoSmoke, withoutAdded, generations, survivors, averageTest: cnt ? sum / cnt : 0, evaluated: candidates.length, ms: performance.now() - t0 };
  }
}

/** Too few rounds to tell a better plan from luck: under 15 newer rounds, or under 30 older ones. */
export function tooThin(res: Pick<SearchResult, "split">): boolean {
  return res.split.testCount < 15 || res.split.trainCount < 30;
}

/** The Lab's rule: better by 2 points or more on the newer rounds the search never used, with enough of them. */
export function isBetter(res: Pick<SearchResult, "split" | "best" | "original">): boolean {
  return !tooThin(res) && (res.best.test ?? 0) > (res.original.test ?? 0) + 0.02;
}

/** Split the included rounds into k chronological slices on game boundaries. */
export function chronoFolds(team: TeamData, include: Uint8Array, k: number): Uint8Array[] {
  const idx: number[] = [];
  for (let r = 0; r < team.rounds.length; r++) if (include[r]) idx.push(r);
  idx.sort((a, b) => (team.rounds[a].date < team.rounds[b].date ? -1 : team.rounds[a].date > team.rounds[b].date ? 1 : a - b));
  const out = Array.from({ length: k }, () => new Uint8Array(team.rounds.length));
  let f = 0;
  idx.forEach((r, i) => {
    if (f < k - 1 && i >= ((f + 1) * idx.length) / k && team.rounds[r].game !== team.rounds[idx[i - 1]].game) f++;
    out[f][r] = 1;
  });
  return out;
}

/**
 * Pick the winner. "max" takes the best score on the older rounds, which overfits: among hundreds
 * of candidates scored on a few dozen rounds, the top one is often lucky. "steady" asks for a gain
 * in every chronological slice of the older rounds and ranks by the smallest of those gains, so a
 * change has to keep working over time, not just on average.
 */
export function choose(list: Candidate[], original: Candidate, pick: PickRule): Candidate {
  const rank = (a: Candidate, b: Candidate) => b.train - a.train || a.route.leave - b.route.leave;
  if (pick === "max") return [...list].filter((c) => c.folds).sort(rank)[0] ?? original;
  const o = original.folds ?? [];
  let best = original;
  let bestScore = 0;
  for (const c of list) {
    if (!c.folds || c === original) continue;
    const gains = c.folds.map((f, i) => f - (o[i] ?? 0));
    const worst = Math.min(...gains);
    const mean = gains.reduce((a, b) => a + b, 0) / gains.length;
    const score = worst + 0.25 * mean - 0.01 * c.smokes.length;
    if (worst > 0 && score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
