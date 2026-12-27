import { attackerCells, simulate, type SimRoute } from "./contact";
import { distances, progressOf } from "./progress";
import { buildPath, timeRoute, Walker } from "./route";
import type { LibraryRoute, MapData, Route, RoundResult, Smoke, TeamData } from "./types";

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

  sim(route: Route): SimRoute & { xy: Float64Array } {
    const path = buildPath(this.walker, route);
    const timed = timeRoute(path, route);
    return { pos: timed.pos, steps: timed.steps, cells: attackerCells(this.map, timed.pos, timed.steps), end: timed.end, xy: path.xy };
  }

  /** How far the plan gets before being spotted (share of its route, Kaplan–Meier, see progress.ts). */
  score(route: Route, include: Uint8Array, smokes: Smoke[], _others: SimRoute[] = []) {
    const s = this.sim(route);
    const { results } = simulate(this.map, this.team, include, [s], smokes, this.results);
    const dist = distances(s.pos, s.steps);
    const p = progressOf(results, include, dist, dist[s.steps - 1]);
    return { rate: p.share, tested: p.rounds, xy: s.xy, reached: p.reached };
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

  run(
    route: Route,
    include: Uint8Array,
    smokes: Smoke[],
    library: LibraryRoute[],
    opts: { seed?: number; gens?: number; perGen?: number; keep?: number; others?: Route[] } = {},
  ): SearchResult {
    const t0 = performance.now();
    const rand = rng(opts.seed ?? 7);
    const gens = opts.gens ?? 4;
    const perGen = opts.perGen ?? 160;
    const keep = opts.keep ?? 16;
    const split = splitByDate(this.team, include);
    const others = (opts.others ?? []).map((r) => this.sim(r));
    let nextId = 0;
    const evaluate = (r: Route, origin: string, gen: number): Candidate => {
      const s = this.score(r, split.train, smokes, others);
      return { id: nextId++, route: r, origin, gen, train: s.rate, trainTested: s.tested, xy: s.xy };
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
    const final = [...generations[generations.length - 1]].sort(rank);
    const best = final[0];
    // honest numbers: score on the newer rounds
    const test = (c: Candidate) => {
      const s = this.score(c.route, split.test, smokes, others);
      c.test = s.rate;
      c.testTested = s.tested;
    };
    test(original);
    test(best);
    let sum = 0;
    let cnt = 0;
    for (const c of all) {
      if (c.trainTested === 0) continue;
      const s = this.score(c.route, split.test, smokes, others);
      if (s.tested) {
        sum += s.rate;
        cnt++;
      }
    }
    return { split, original, best, generations, survivors, averageTest: cnt ? sum / cnt : 0, evaluated: all.length, ms: performance.now() - t0 };
  }
}
