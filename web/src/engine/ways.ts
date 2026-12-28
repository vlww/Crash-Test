import { splitByDate, type Searcher } from "./search";
import type { Callout, MapData, Route } from "./types";

/**
 * "Find the best way in": every real pro route we have, to every site, run against the chosen
 * team's rounds. Routes are grouped by the last place they pass before the site ("A Long"). Each
 * group's route is picked on the team's older rounds and reported on its newest third, the same
 * split as Improve, so picking the best of a thousand routes can't flatter the number.
 */

export interface WayRoute {
  route: Route;
  xy: Float64Array;
  site: string;
  name: string;
  /** on the older rounds, where it was picked */
  older: number;
}

export interface WayGroup {
  name: string;
  site: string;
  /** index into routes of the group's route, the strongest on the older rounds */
  best: number;
  /** that route on the newest rounds, which the pick never used */
  share: number;
  /** of those rounds, how many it reaches the site unseen in, and how many count */
  reached: number;
  tested: number;
  older: number;
  count: number;
}

export interface WaysResult {
  routes: WayRoute[];
  groups: WayGroup[];
  /** newest rounds, where the groups are scored */
  rounds: number;
  olderRounds: number;
  /** too few rounds to pick on one part and report on the other */
  thin: boolean;
  /** the newest rounds (the Lab scores a picked way on these, so the numbers match) */
  test: Uint8Array;
  /** your current route on the same newest rounds, and the way it belongs to */
  yours: { site: string; name: string; share: number } | null;
}

/** Too few rounds to pick on the older ones and report on the newer ones (the same rule as Improve). */
export const waysThin = (older: number, newer: number) => newer < 15 || older < 30;

function nearest(map: MapData, x: number, y: number): Callout {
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

/** The last place a path passes before reaching the site, as the Lab names routes ("A Long", "Mid Courtyard"). */
export function wayName(map: MapData, xy: Float64Array, site: string): string {
  const seq: [string, number][] = [];
  const push = (x: number, y: number) => {
    const c = nearest(map, x, y);
    if (c.super === "Attacker Side" || c.super === "Defender Side") return;
    const nm = `${c.super} ${c.region}`;
    if (seq.length && seq[seq.length - 1][0] === nm) seq[seq.length - 1][1]++;
    else seq.push([nm, 1]);
  };
  for (let k = 2; k < xy.length; k += 2) {
    const L = Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]);
    const n = Math.max(1, Math.ceil(L / 150));
    for (let i = 0; i < n; i++) push(xy[k - 2] + ((xy[k] - xy[k - 2]) * i) / n, xy[k - 1] + ((xy[k + 1] - xy[k - 1]) * i) / n);
  }
  const kept = seq.filter((s) => s[1] >= 3);
  const names: string[] = [];
  for (const [nm] of kept) if (names[names.length - 1] !== nm) names.push(nm);
  // the walk up to the site: stop at the first time it is on the site
  const onSite = names.findIndex((n) => n === `${site} Site`);
  const before = (onSite >= 0 ? names.slice(0, onSite) : names).filter((n) => !n.endsWith(" Site"));
  const via = before[before.length - 1];
  return via ?? `${site} Main`;
}

/** Score every route; `include` picks the rounds (the Lab's filters). */
export function bestWays(
  searcher: Searcher,
  map: MapData,
  routes: (Route & { site: string })[],
  include: Uint8Array,
  current: (Route & { site: string }) | null = null,
  minGroup = 3,
): WaysResult {
  const split = splitByDate(searcher.teamData, include);
  const thin = waysThin(split.trainCount, split.testCount);
  const base = { rounds: split.testCount, olderRounds: split.trainCount, test: split.test, thin };
  if (thin) return { ...base, routes: [], groups: [], yours: null };
  const out: WayRoute[] = [];
  for (const r of routes) {
    const s = searcher.score(r, split.train, []);
    out.push({ route: { leave: r.leave, points: r.points }, xy: s.xy, site: r.site, name: wayName(map, s.xy, r.site), older: s.rate });
  }
  const by = new Map<string, number[]>();
  out.forEach((w, i) => {
    const k = `${w.site}|${w.name}`;
    by.set(k, [...(by.get(k) ?? []), i]);
  });
  const groups: WayGroup[] = [];
  for (const [k, idx] of by) {
    if (idx.length < minGroup) continue;
    const best = idx.reduce((a, b) => (out[b].older > out[a].older ? b : a));
    const [site, name] = k.split("|");
    const t = searcher.score(out[best].route, split.test, []);
    groups.push({ name, site, best, share: t.rate, reached: t.reached, tested: t.tested, older: out[best].older, count: idx.length });
  }
  // listed by how they did on the newest rounds; each group's route was picked on the older ones
  groups.sort((a, b) => b.share - a.share);
  let yours: WaysResult["yours"] = null;
  if (current) {
    const s = searcher.score(current, split.test, []);
    yours = { site: current.site, name: wayName(map, s.xy, current.site), share: s.rate };
  }
  return { ...base, routes: out, groups, yours };
}
