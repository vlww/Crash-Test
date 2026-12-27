import type { Searcher } from "./search";
import type { Callout, MapData, Route } from "./types";

/**
 * "Find the best way in": every real pro route we have, to every site, run against the chosen
 * team's rounds. Routes are grouped by the last place they pass before the site ("A Long"), and each
 * group is represented by its strongest route.
 */

export interface WayRoute {
  route: Route;
  xy: Float64Array;
  site: string;
  name: string;
  share: number;
  rounds: number;
}

export interface WayGroup {
  name: string;
  site: string;
  /** index into routes of the group's strongest route */
  best: number;
  share: number;
  count: number;
}

export interface WaysResult {
  routes: WayRoute[];
  groups: WayGroup[];
  rounds: number;
}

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
export function bestWays(searcher: Searcher, map: MapData, routes: (Route & { site: string })[], include: Uint8Array, minGroup = 3): WaysResult {
  const out: WayRoute[] = [];
  let rounds = 0;
  for (const r of routes) {
    const s = searcher.score(r, include, []);
    rounds = Math.max(rounds, s.tested);
    out.push({ route: { leave: r.leave, points: r.points }, xy: s.xy, site: r.site, name: wayName(map, s.xy, r.site), share: s.rate, rounds: s.tested });
  }
  const by = new Map<string, number[]>();
  out.forEach((w, i) => {
    const k = `${w.site}|${w.name}`;
    by.set(k, [...(by.get(k) ?? []), i]);
  });
  const groups: WayGroup[] = [];
  for (const [k, idx] of by) {
    if (idx.length < minGroup) continue;
    const best = idx.reduce((a, b) => (out[b].share > out[a].share ? b : a));
    const [site, name] = k.split("|");
    groups.push({ name, site, best, share: out[best].share, count: idx.length });
  }
  groups.sort((a, b) => b.share - a.share);
  return { routes: out, groups, rounds };
}
