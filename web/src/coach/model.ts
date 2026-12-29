/**
 * What a coach reads off a team: habits with their evidence and how they changed lately, the
 * Operator profile, and the few rounds worth watching. Everything is computed from the team's
 * coach and Scout files for the rounds the filters leave, so every number follows the filters.
 */
import { DATA_ROOT } from "../engine/load";

export type Side = "d" | "a";
export type Cat = "trap" | "recon" | "smoke" | "stall" | "flash";

export interface CoachGame {
  id: string;
  series: string;
  num: number;
  date: string;
  event: string;
  stage: string;
  opp: string;
  oppId: string;
  /** real length in the feed: first barrier drop to the last round's end */
  secs: number | null;
  rounds: number;
}

export interface CoachRound {
  k: string;
  s: Side;
  g: number;
  n: number;
  p: string;
  len: number;
  w: 0 | 1 | null;
  /** the team's five players: name, agent, guns */
  pl: [string, string, string[]][];
  plant: string | null;
  /** sites nobody was near at 0:20 (defence) */
  empty?: string;
  op?: { by: number[]; who: number; picked: 0 | 1; at: ([string, number | null] | null)[] };
  /** agent:ability ids the team used */
  ab?: string[];
}

export interface CoachData {
  team: string;
  games: CoachGame[];
  rounds: CoachRound[];
  /** each team's median walking distance from the Operator to the attackers' spawn, by time */
  opLeague: Record<string, [string, number, number][]>;
}

export interface Cast {
  r: string;
  side: Side;
  date: string;
  patch: string;
  player: string;
  agent: string;
  ab: string;
  cat: Cat;
  t: number;
  x: number;
  y: number;
  at: string;
}

export const OP_TIMES = [5, 15, 30, 45] as const;
export const FEW_ROUNDS = 20;
const RECENT_DAYS = 183;

const cache = new Map<string, Promise<CoachData | null>>();
export function loadCoach(map: string, team: string): Promise<CoachData | null> {
  const key = `${map}/${team}`;
  if (!cache.has(key))
    cache.set(
      key,
      fetch(`${DATA_ROOT}/${map}/teams/${team}.coach.json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    );
  return cache.get(key)!;
}

/* ---------------- filters ---------------- */

export type Buy = "pistol" | "full" | "eco";

export interface Pick {
  side: Side;
  recent: boolean;
  /** pistol rounds, full buys or ecos, by the guns they had */
  buy: Buy | null;
  players: string[];
  agents: string[];
  comp: string | null;
  patches: string[];
  weapons: string[];
  abilities: string[];
}

export const NO_PICK: Pick = { side: "d", recent: false, buy: null, players: [], agents: [], comp: null, patches: [], weapons: [], abilities: [] };

const SIDEARMS = new Set(["classic", "shorty", "frenzy", "ghost", "sheriff"]);
/** Pistol round (the first of each half), full buy (four or more with a main gun) or eco (one at most). */
export function buyOf(r: CoachRound): Buy | null {
  if (r.n === 1 || r.n === 13) return "pistol";
  const armed = r.pl.filter((p) => p[2].some((g) => !SIDEARMS.has(g))).length;
  return armed >= 4 ? "full" : armed <= 1 ? "eco" : null;
}

export const compOf = (r: CoachRound) => r.pl.map((p) => p[1]).sort().join(",");

export function isPicked(p: Pick): boolean {
  return p.recent || !!p.buy || !!(p.players.length || p.agents.length || p.comp || p.patches.length || p.weapons.length || p.abilities.length);
}

/** The rounds the filters leave, oldest first. */
export function pickRounds(c: CoachData, pick: Pick, sideOnly = true): CoachRound[] {
  const last = c.rounds.reduce((m, r) => (c.games[r.g].date > m ? c.games[r.g].date : m), "");
  const cutoff = last ? new Date(new Date(last).getTime() - RECENT_DAYS * 86400e3).toISOString().slice(0, 10) : "";
  return c.rounds.filter((r) => {
    if (sideOnly && r.s !== pick.side) return false;
    if (pick.recent && c.games[r.g].date < cutoff) return false;
    if (pick.buy && buyOf(r) !== pick.buy) return false;
    if (pick.players.length && !pick.players.every((n) => r.pl.some((p) => p[0] === n))) return false;
    if (pick.agents.length && !pick.agents.every((a) => r.pl.some((p) => p[1] === a))) return false;
    if (pick.comp && compOf(r) !== pick.comp) return false;
    if (pick.patches.length && !pick.patches.includes(r.p)) return false;
    if (pick.weapons.length && !pick.weapons.some((w) => r.pl.some((p) => p[2].includes(w)))) return false;
    if (pick.abilities.length && !pick.abilities.some((a) => r.ab?.includes(a))) return false;
    return true;
  });
}

/** What the filter panel offers: values that occur in this team's rounds on this side, most common first. */
/**
 * The team's latest line-up: the five players of its newest round on this map (by match date, then
 * map number and round), and how many rounds on this side all five of them played.
 */
export function latestLineup(c: CoachData, side: Side): { names: string[]; rounds: number } | null {
  if (!c.rounds.length) return null;
  const key = (r: CoachRound) => `${c.games[r.g]?.date ?? ""}|${String(c.games[r.g]?.num ?? 0).padStart(2, "0")}|${String(r.n).padStart(2, "0")}`;
  const last = c.rounds.reduce((a, r) => (key(r) > key(a) ? r : a));
  const names = last.pl.map((p) => p[0]);
  if (names.length < 5) return null;
  const rounds = c.rounds.filter((r) => r.s === side && names.every((n) => r.pl.some((p) => p[0] === n))).length;
  return { names, rounds };
}

export function filterOptions(c: CoachData, side: Side) {
  const rs = c.rounds.filter((r) => r.s === side);
  const count = (f: (r: CoachRound) => string[]) => {
    const m = new Map<string, number>();
    for (const r of rs) for (const v of new Set(f(r))) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  return {
    rounds: rs.length,
    lineup: latestLineup(c, side),
    buys: (["pistol", "full", "eco"] as Buy[]).map((b) => [b, rs.filter((r) => buyOf(r) === b).length] as [Buy, number]),
    players: count((r) => r.pl.map((p) => p[0])),
    agents: count((r) => r.pl.map((p) => p[1])),
    comps: count((r) => [compOf(r)]).filter(([, n]) => n >= 3),
    patches: count((r) => [r.p]).sort((a, b) => (a[0] < b[0] ? 1 : -1)),
    weapons: count((r) => r.pl.flatMap((p) => p[2]).filter((w) => SCOUTED_GUNS.includes(w))),
    abilities: count((r) => r.ab ?? []).filter(([, n]) => n >= 3),
  };
}

/** The filters in words, for the report ("their last 6 months, with zekken, patch 10.01"). */
export function pickWords(p: Pick): string[] {
  const out: string[] = [];
  if (p.recent) out.push("their last 6 months");
  if (p.buy) out.push({ pistol: "pistol rounds", full: "full buys", eco: "ecos" }[p.buy]);
  if (p.players.length) out.push(`with ${p.players.join(" and ")}`);
  if (p.agents.length) out.push(`with ${p.agents.map(agentName).join(" and ")}`);
  if (p.comp) out.push(`comp ${p.comp.split(",").map(agentName).join(", ")}`);
  if (p.patches.length) out.push(`patch ${p.patches.join(", ")}`);
  if (p.weapons.length) out.push(`rounds with ${p.weapons.map((w) => (w === "operator" ? "an Operator" : `a ${w.charAt(0).toUpperCase()}${w.slice(1)}`)).join(" or ")}`);
  if (p.abilities.length) out.push(`rounds with ${p.abilities.map(abilityLabel).join(" or ")}`);
  return out;
}

export const SCOUTED_GUNS = ["operator", "odin", "marshal", "outlaw", "judge", "bucky", "ares"];

/* ---------------- statistics ---------------- */

export type Change = "new" | "growing" | "fading";

export const CHANGE_ALPHA = 0.05;

/**
 * Not shown in the app: on this data, marks were barely more common than with the matches shuffled
 * in time (see scripts/tasks/coach.task.test.ts and docs/decisions.md). With B = 0 it only counts
 * the older and newer rounds, which the habits use for "9 of their last 12 rounds".
 *
 * Did a habit change in the team's newest third of rounds? Rounds of one match aren't independent
 * (same opponent, same plan), so the test shuffles whole matches: in what share of random orders
 * of their matches is the gap between the newest third and the rest at least as big as the real
 * one? Marked when that share is under `alpha`, with at least 8 older and 6 newer rounds.
 * `games`: for each match, its date, all its rounds (for the cut) and the habit's rounds and hits.
 */
export function changeByGames(games: { date: string; g: number; rounds: number; n: number; k: number }[], seed: number, alpha = CHANGE_ALPHA, B = 400): { change: Change | null; p: number; older: [number, number]; newer: [number, number] } {
  const order = [...games].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.g - b.g));
  const total = order.reduce((a, x) => a + x.rounds, 0);
  const split = (gs: typeof order) => {
    let acc = 0;
    let kO = 0;
    let nO = 0;
    let kN = 0;
    let nN = 0;
    for (const x of gs) {
      // a match goes to the newest third once two thirds of all rounds come before it
      if (acc >= (total * 2) / 3) {
        kN += x.k;
        nN += x.n;
      } else {
        kO += x.k;
        nO += x.n;
      }
      acc += x.rounds;
    }
    return { kO, nO, kN, nN };
  };
  const o = split(order);
  const res = { older: [o.kO, o.nO] as [number, number], newer: [o.kN, o.nN] as [number, number] };
  if (B === 0 || o.nO < 8 || o.nN < 6) return { change: null, p: 1, ...res };
  const gap = o.kN / o.nN - o.kO / o.nO;
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let hits = 0;
  const g = [...order];
  for (let b = 0; b < B; b++) {
    for (let i = g.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [g[i], g[j]] = [g[j], g[i]];
    }
    const q = split(g);
    if (!q.nO || !q.nN) continue;
    if (Math.abs(q.kN / q.nN - q.kO / q.nO) >= Math.abs(gap) - 1e-9) hits++;
  }
  const p = (hits + 1) / (B + 1);
  if (p >= alpha) return { change: null, p, ...res };
  return { change: gap > 0 ? (o.kO === 0 ? "new" : "growing") : "fading", p, ...res };
}

/** Per match: its date, all its rounds, the rounds they played `agent` and the rounds with the habit. */
export function habitGames(c: CoachData, rs: CoachRound[], agent: string, hit: Set<string>) {
  const per = new Map<number, { date: string; g: number; rounds: number; n: number; k: number }>();
  for (const r of rs) {
    const e = per.get(r.g) ?? { date: c.games[r.g].date, g: r.g, rounds: 0, n: 0, k: 0 };
    e.rounds++;
    if (r.pl.some((p) => p[1] === agent)) {
      e.n++;
      if (hit.has(r.k)) e.k++;
    }
    per.set(r.g, e);
  }
  return [...per.values()];
}

export const hashSeed = (t: string) => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
};

/* ---------------- habits ---------------- */

export interface Habit {
  id: string;
  cat: Cat | "site";
  label: string;
  agent?: string;
  ability?: string;
  at?: string;
  k: number;
  n: number;
  older: [number, number];
  newer: [number, number];
  /** rounds where it happened */
  keys: string[];
  /** when it usually goes up (s from the round start, median) */
  t?: number;
  sites?: { letter: string; k: number; n: number; league: number | null }[];
}

export const ABILITY: Record<string, string> = {
  trapwire: "Trapwire", alarmbot: "Alarmbot", turret: "Turret", nanoswarm: "Nanoswarm", shear: "Shear", razorvine: "Razorvine",
  trademark: "Trademark", "sonic-sensor": "Sonic Sensor", "recon-bolt": "Recon Bolt", "owl-drone": "Owl Drone", spycam: "Spycam",
  haunt: "Haunt", prowler: "Prowler", "dark-cover": "Dark Cover", "cyber-cage": "Cyber Cage", "poison-cloud": "Poison Cloud",
  "toxic-screen": "Toxic Screen", "nebula-dissipate": "Nebula", "snake-bite": "Snake Bite", "fault-line": "Fault Line",
  aftershock: "Aftershock", flashpoint: "Flashpoint", paranoia: "Paranoia", blindside: "Blindside", "guiding-light": "Guiding Light",
  "arc-rose": "Arc Rose", "special-delivery": "Special Delivery", "guided-salvo": "Guided Salvo", "stealth-drone": "Stealth Drone",
  trailblazer: "Trailblazer", seekers: "Seekers", wingman: "Wingman", "sky-smoke": "Sky Smoke", cloudburst: "Cloudburst",
  ruse: "Ruse", cove: "Cove", "high-tide": "High Tide", "slow-orb": "Slow Orb", "barrier-orb": "Barrier Orb", gravnet: "GravNet",
  "barrier-mesh": "Barrier Mesh", "mosh-pit": "Mosh Pit", molly: "Molly", incendiary: "Incendiary", "paint-shells": "Paint Shells",
  "gravity-well": "Gravity Well", "nova-pulse": "Nova Pulse", curveball: "Curveball", dizzy: "Dizzy", leer: "Leer",
  "flash-drive": "Flash/Drive", refract: "Refract",
};
export const abName = (a: string) => ABILITY[a] ?? a.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
export const agentName = (a: string) => (a === "kay/o" ? "KAY/O" : a.charAt(0).toUpperCase() + a.slice(1));
export const abilityLabel = (id: string) => {
  const [ag, ab] = id.split(":");
  return `${agentName(ag)} ${abName(ab)}`;
};

/**
 * The team's habits on the rounds left: for each ability, the place they use it most, as
 * "k of n rounds" where n is the rounds they played that agent. Placed traps count at any time;
 * other utility in the first 40 s. Strongest first, placed traps before the rest.
 */
export function habits(c: CoachData, casts: Cast[], rs: CoachRound[], league: { letter: string; empty?: number }[] = [], max = 6): Habit[] {
  const keys = new Set(rs.map((r) => r.k));
  const side = rs[0]?.s ?? "d";
  const agentRounds = new Map<string, string[]>();
  for (const r of rs) for (const p of r.pl) agentRounds.set(p[1], [...(agentRounds.get(p[1]) ?? []), r.k]);
  const groups = new Map<string, { cat: Cat; rounds: Set<string>; ts: number[] }>();
  for (const x of casts) {
    if (x.side !== side || !keys.has(x.r) || (x.cat !== "trap" && x.t > 40)) continue;
    // thrown from spawn in the buy phase: we know where they stood, not where it landed
    if (/Spawn$/.test(x.at)) continue;
    const id = `${x.agent}|${x.ab}|${x.at}`;
    const g = groups.get(id) ?? { cat: x.cat, rounds: new Set<string>(), ts: [] };
    if (!g.rounds.has(x.r)) g.ts.push(x.t);
    g.rounds.add(x.r);
    groups.set(id, g);
  }
  const best = new Map<string, Habit>();
  for (const [id, g] of groups) {
    const [agent, ab, at] = id.split("|");
    const pool = agentRounds.get(agent) ?? [];
    const k = g.rounds.size;
    if (k < 5 || pool.length < 8) continue;
    const prev = best.get(`${agent}:${ab}`);
    if (prev && prev.k >= k) continue;
    const ch = changeByGames(habitGames(c, rs, agent, g.rounds), 0, CHANGE_ALPHA, 0);
    const ts = [...g.ts].sort((a, b) => a - b);
    best.set(`${agent}:${ab}`, {
      id: `u:${id}`,
      cat: g.cat,
      label: `${abilityLabel(`${agent}:${ab}`)} at ${at}`,
      agent,
      ability: ab,
      at,
      k,
      n: pool.length,
      older: ch.older,
      newer: ch.newer,

      keys: [...g.rounds],
      t: ts[Math.floor(ts.length / 2)],
    });
  }
  const list = [...best.values()]
    .filter((h) => h.k / h.n >= 0.2)
    .sort((a, b) => Number(isStale(a)) - Number(isStale(b)) || Number(b.cat === "trap") - Number(a.cat === "trap") || recentRate(b) - recentRate(a))
    .slice(0, max);
  // sites left empty at 0:20 (defence only)
  const def = rs.filter((r) => r.empty !== undefined);
  if (side === "d" && def.length >= 8) {
    const letters = [...new Set(league.map((l) => l.letter))].sort();
    list.push({
      id: "sites",
      cat: "site",
      label: "Sites left empty 20 s in",
      k: 0,
      n: def.length,
      older: [0, 0],
      newer: [0, 0],
      keys: [],
      sites: letters.map((L) => ({ letter: L, k: def.filter((r) => r.empty!.includes(L)).length, n: def.length, league: league.find((l) => l.letter === L)?.empty ?? null })),
    });
  }
  return list;
}

/** The rate that counts for "now": their newest third when it has enough rounds, else all rounds. */
export const recentRate = (h: Habit) => (h.newer[1] >= 6 ? h.newer[0] / h.newer[1] : h.k / h.n);
/** A habit they've stopped: not once in their newest 6 or more rounds with that agent. */
export const isStale = (h: Habit) => h.newer[1] >= 6 && h.newer[0] === 0;

/* ---------------- the Operator ---------------- */

export interface OpProfile {
  rounds: number;
  op: number;
  odin: number;
  holders: { name: string; agent: string; n: number }[];
  picked: number;
  /** for each time: the top places as [place, k], and how many op rounds had a known position */
  where: { t: number; n: number; places: [string, number][] }[];
  /** walking metres to the attackers' spawn at 15 s, and the rank among teams (1 = furthest forward) */
  forward: { m: number; rank: number; of: number; league: number } | null;
}

export function opProfile(c: CoachData, rs: CoachRound[]): OpProfile {
  const op = rs.filter((r) => r.op);
  const holders = new Map<string, { agent: string; n: number }>();
  for (const r of op) {
    const p = r.pl[r.op!.who];
    const h = holders.get(p[0]) ?? { agent: p[1], n: 0 };
    h.n++;
    holders.set(p[0], h);
  }
  const where = OP_TIMES.map((t, i) => {
    const m = new Map<string, number>();
    let n = 0;
    for (const r of op) {
      const a = r.op!.at[i];
      if (!a) continue;
      n++;
      m.set(a[0], (m.get(a[0]) ?? 0) + 1);
    }
    return { t, n, places: [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3) as [string, number][] };
  });
  let forward: OpProfile["forward"] = null;
  const side = rs[0]?.s ?? "d";
  const xs = op.map((r) => r.op!.at[1]?.[1]).filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
  const others = (c.opLeague["15"] ?? []).filter((x) => x[0] !== c.team);
  if (side === "d" && xs.length >= 5 && others.length >= 5) {
    const m = xs[Math.floor(xs.length / 2)];
    const all = others.map((x) => x[1]).sort((a, b) => a - b);
    forward = { m, rank: others.filter((x) => x[1] < m).length + 1, of: others.length + 1, league: all[Math.floor(all.length / 2)] };
  }
  return {
    rounds: rs.length,
    op: op.length,
    odin: rs.filter((r) => r.pl.some((p) => p[2].includes("odin"))).length,
    holders: [...holders.entries()].map(([name, h]) => ({ name, ...h })).sort((a, b) => b.n - a.n),
    picked: op.filter((r) => r.op!.picked).length,
    where,
    forward,
  };
}

/* ---------------- rounds worth watching ---------------- */

export interface Watch {
  round: CoachRound;
  game: CoachGame;
  /** seconds from the round start of the moment to watch (may be before 0: the buy phase) */
  t: number;
  why: string;
  habits: string[];
  broke: boolean;
}

/** "1:12" on the round clock (100 s from the barrier drop), or "buy phase" before it. */
export function roundClock(t: number): string {
  if (t < 0) return "buy phase";
  const left = Math.max(0, Math.round(100 - t));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/**
 * The few rounds that best show the team's main habits (each habit at least once, several in one
 * round where possible, from different games, newest first), plus up to two recent rounds where
 * they broke their strongest pattern.
 */
export function roundsToWatch(c: CoachData, casts: Cast[], rs: CoachRound[], hs: Habit[], op: OpProfile, maxShow = 4, maxBreak = 2): Watch[] {
  const main = hs.filter((h) => h.cat !== "site" && h.k / h.n >= 0.4).slice(0, 4);
  const topOp = op.where[1]?.places[0];
  const opHabit = op.op >= 5 && op.op / Math.max(1, op.rounds) >= 0.25 && topOp && topOp[1] >= 3 ? { label: `Operator at ${topOp[0]}`, place: topOp[0] } : null;
  const date = (r: CoachRound) => c.games[r.g].date;
  const newest = [...rs].sort((a, b) => (date(a) < date(b) ? 1 : date(a) > date(b) ? -1 : b.n - a.n));
  const rank = new Map(newest.map((r, i) => [r.k, i]));
  const castsBy = new Map<string, Cast[]>();
  for (const x of casts) castsBy.set(x.r, [...(castsBy.get(x.r) ?? []), x]);
  const shows = (r: CoachRound) => {
    const out: { label: string; t: number }[] = [];
    for (const h of main) {
      if (!h.keys.includes(r.k)) continue;
      const x = (castsBy.get(r.k) ?? []).find((q) => q.agent === h.agent && q.ab === h.ability && q.at === h.at);
      out.push({ label: h.label, t: x ? x.t : (h.t ?? 0) });
    }
    if (opHabit && r.op?.at[1]?.[0] === opHabit.place) out.push({ label: opHabit.label, t: 15 });
    return out;
  };
  const want = [...main.map((h) => h.label), ...(opHabit ? [opHabit.label] : [])];
  const covered = new Set<string>();
  const usedGames = new Set<number>();
  const picked: Watch[] = [];
  // each pick shows at least one habit not yet shown: most new habits first, then most habits, then newest
  while (picked.length < maxShow && covered.size < want.length) {
    let best: { r: CoachRound; s: { label: string; t: number }[]; score: number } | null = null;
    for (const r of newest) {
      if (usedGames.has(r.g)) continue;
      const s = shows(r);
      const fresh = s.filter((x) => !covered.has(x.label)).length;
      if (!fresh) continue;
      const score = fresh * 10 + s.length * 2 - (rank.get(r.k)! / Math.max(1, newest.length)) * 3;
      if (!best || score > best.score) best = { r, s, score };
    }
    if (!best) break;
    for (const x of best.s) covered.add(x.label);
    usedGames.add(best.r.g);
    const first = best.s.reduce((a, b) => (b.t < a.t ? b : a));
    picked.push({ round: best.r, game: c.games[best.r.g], t: first.t, why: best.s.map((x) => x.label).join(", "), habits: best.s.map((x) => x.label), broke: false });
  }
  // broke the pattern: their strongest habits skipped, in a recent round where they played the agent
  for (const h of main.filter((q) => q.k / q.n >= 0.6).slice(0, maxBreak)) {
    const r = newest.find((q) => !h.keys.includes(q.k) && q.pl.some((p) => p[1] === h.agent) && !picked.some((w) => w.round.k === q.k));
    if (!r) continue;
    picked.push({ round: r, game: c.games[r.g], t: h.t ?? 0, why: `No ${h.label} (they did it in ${h.k} of ${h.n})`, habits: [], broke: true });
  }
  return picked;
}

/** Why a round is worth watching, short: the first two habits it shows, and how many more. */
export function whyText(w: Watch): string {
  if (w.broke) return `Broke the pattern: ${w.why}`;
  const hs = w.habits;
  return hs.length <= 2 ? hs.join(", ") : `${hs.slice(0, 2).join(", ")} and ${hs.length - 2} more`;
}

/** How long it takes to watch the picks (their action phases) against all their games, both in seconds. */
export function timeSaved(c: CoachData, rs: CoachRound[], picks: Watch[]): { watch: number; all: number; games: number } {
  const gs = new Set(rs.map((r) => r.g));
  let all = 0;
  for (const g of gs) all += c.games[g].secs ?? 0;
  return { watch: picks.reduce((a, w) => a + w.round.len, 0), all, games: gs.size };
}

export const cleanTeam = (s: string) => s.replace(/\s*\(\d+\)$/, "");
