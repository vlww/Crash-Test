import { attackerCells, simulate, type Score, type SimRoute } from "../engine/contact";
import { loadMap, loadMapCached, loadTeam } from "../engine/load";
import { buildPath, STEP, timeRoute, Walker, type BuiltPath, type Timed } from "../engine/route";
import type { MapData, Preset, Route, RoundResult, Smoke, TeamData, TeamPreset } from "../engine/types";
import type { SearchResult } from "../engine/search";
import { distances, progressOf, type Progress } from "../engine/progress";
import { nearestCallout } from "./danger";

export interface Filters {
  recentOnly: boolean;
  operatorOnly: boolean;
  /** only these round keys (from a Scout finding) */
  subset: { keys: string[]; label: string } | null;
  /** only rounds strictly before this date (Black Box: what the opponent had shown before the match) */
  before: { date: string; series: string; label: string } | null;
}

export interface Plan {
  label?: string;
  route: Route;
  path: BuiltPath;
  timed: Timed;
  sim: SimRoute;
  /** cumulative distance per step, and the route length (cm) */
  dist: Float64Array;
  length: number;
}

export interface SpotPlace {
  place: string;
  count: number;
  x: number;
  y: number;
}

/** Drop waypoints where a route doubles back on itself (turns of more than 110 degrees). */
export function straighten(route: Route): Route {
  let pts = route.points.map((p) => ({ ...p }));
  for (let pass = 0; pass < 6; pass++) {
    let removed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const c = pts[i + 1];
      const v1x = b.x - a.x;
      const v1y = b.y - a.y;
      const v2x = c.x - b.x;
      const v2y = c.y - b.y;
      const L = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
      if (!L) continue;
      const cos = (v1x * v2x + v1y * v2y) / L;
      if (cos < Math.cos((110 * Math.PI) / 180) || Math.hypot(v1x, v1y) < 120) {
        pts = [...pts.slice(0, i), ...pts.slice(i + 1)];
        removed = true;
        break;
      }
    }
    if (!removed) break;
  }
  return { leave: route.leave, points: pts };
}

export interface Playback {
  mode: "idle" | "flying" | "done";
  /** sim seconds */
  t: number;
  /** real seconds since launch */
  real: number;
  /** id that changes on every launch so the scene can reset effects */
  id: number;
}

export const SMOKE_RADIUS = 420; // cm; a typical controller smoke is about 8 m across
export const SMOKE_DURATION = 15; // s

export const RECENT_DAYS = 183;

export interface SearchState {
  phase: "idle" | "running" | "animating" | "done";
  result: SearchResult | null;
  /** the plan before Improve, kept for the side-by-side */
  original: Route | null;
  originalXY: Float64Array | null;
  /** real seconds into the search animation */
  t: number;
  error: string | null;
}

type Listener = () => void;

export class LabStore {
  map: MapData | null = null;
  walker: Walker | null = null;
  team: TeamData | null = null;
  teamId = "";
  mapName = "";
  filters: Filters = { recentOnly: false, operatorOnly: false, subset: null, before: null };
  include = new Uint8Array(0);
  plans: Plan[] = [];
  active = 0; // which plan is being edited (team mode)
  presetId: string | null = null;
  smokes: Smoke[] = [];
  results: RoundResult[] = [];
  score: Score = { clean: 0, crashed: 0, short: 0, tested: 0, rate: 0 };
  /** the headline: how far you get before they spot you */
  progress: Progress | null = null;
  /** where they spot you, most common first */
  spots: SpotPlace[] = [];
  /** the place they usually spot you, only when one place clearly stands out */
  usualSpot: SpotPlace | null = null;
  /** rounds that spotted you (for "how often" next to the usual place) */
  spottedRounds = 0;
  /** after Improve: which of the two routes is on the map */
  showing: "mine" | "better" = "mine";
  /** team mode: several routes at once */
  teamStats: {
    entry: number;
    reached: number; // player-rounds that reached their end point unseen
    tested: number; // player-rounds tested
    rate: number;
    perRound: number; // average players unseen per round
    players: number;
    perPlayer: number[]; // each player's own clean rate
    firstCaught: number[];
    medianContact: number | null;
  } | null = null;
  /** best clean rate found by Improve this attack, on unseen rounds */
  ceiling: number | null = null;
  playback: Playback = { mode: "idle", t: 0, real: 0, id: 0 };
  selectedPoint = -1;
  selectedSmoke = -1;
  /** a crashed round opened for replay */
  selectedRound = -1;
  beatIt = false;
  search: SearchState = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
  /** "all" rounds, or only the newer rounds the search never saw */
  evalSet: "all" | "unseen" = "all";
  private worker: Worker | null = null;
  private workerKey = "";
  private reqId = 0;
  loading = true;
  error: string | null = null;
  /** has this visitor launched before (they get the tools straight away) */
  launched = false;
  version = 0;
  private listeners = new Set<Listener>();

  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = () => this.version;

  emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  async open(mapName: string, teamId: string, presetIndex = 0) {
    this.loading = true;
    this.error = null;
    this.emit();
    try {
      if (mapName !== this.mapName || !this.map) {
        this.map = await loadMap(mapName);
        this.map.presets = this.map.presets.map((p) => ({ ...p, ...straighten(p) }));
        this.walker = new Walker(this.map);
        this.mapName = mapName;
      }
      this.team = await loadTeam(this.map, teamId);
      this.teamId = teamId;
      this.applyFilters();
      const preset = this.map.presets[presetIndex] ?? this.map.presets[0];
      this.loadPreset(preset, false);
      this.loading = false;
      this.emit();
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.loading = false;
      this.emit();
    }
  }

  async setMap(mapName: string) {
    if (mapName === this.mapName) return;
    this.loading = true;
    this.emit();
    this.map = await loadMap(mapName);
    this.map.presets = this.map.presets.map((p) => ({ ...p, ...straighten(p) }));
    this.walker = new Walker(this.map);
    this.mapName = mapName;
    const keep = this.map.teams.find((t) => t.id === this.teamId);
    const teamId = keep ? this.teamId : this.map.teams[0].id;
    this.team = await loadTeam(this.map, teamId);
    this.teamId = teamId;
    this.selectedRound = -1;
    this.applyFilters();
    this.loadPreset(this.map.presets[0], false);
    this.loading = false;
    this.emit();
  }

  /** Open a map + opponent with a filter, from Scout or Black Box. */
  async send(opts: { map: string; team: string; filters?: Partial<Filters>; route?: Route; launch?: boolean }) {
    this.filters = { recentOnly: false, operatorOnly: false, subset: null, before: null, ...opts.filters };
    if (opts.map !== this.mapName || !this.map) {
      this.loading = true;
      this.emit();
      this.map = await loadMapCached(opts.map);
      this.map.presets = this.map.presets.map((p) => ({ ...p, ...straighten(p) }));
      this.walker = new Walker(this.map);
      this.mapName = opts.map;
    }
    this.team = await loadTeam(this.map, opts.team);
    this.teamId = opts.team;
    this.selectedRound = -1;
    this.applyFilters();
    if (opts.route) {
      this.plans = [this.makePlan(opts.route)];
      this.active = 0;
      this.presetId = null;
      this.smokes = [];
      this.ceiling = null;
      this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
      this.evalSet = "all";
      this.recompute();
    } else {
      this.loadPreset(this.map.presets[0], false);
    }
    this.loading = false;
    this.emit();
    window.location.hash = "#/lab";
    this.playback = { mode: "idle", t: 0, real: 0, id: this.playback.id };
    if (opts.launch !== false) window.setTimeout(() => this.launch(), 500);
  }

  selectRound(r: number) {
    this.selectedRound = r;
    this.emit();
  }

  async setTeam(teamId: string) {
    if (!this.map) return;
    this.loading = true;
    this.emit();
    this.team = await loadTeam(this.map, teamId);
    this.teamId = teamId;
    this.resetRun();
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.evalSet = "all";
    this.applyFilters();
    this.recompute();
    this.loading = false;
    this.emit();
  }

  setFilters(f: Partial<Filters>) {
    this.filters = { ...this.filters, ...f };
    this.ceiling = null;
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.evalSet = "all";
    this.applyFilters();
    this.recompute();
    this.emit();
  }

  private applyFilters() {
    const team = this.team;
    if (!team) return;
    const R = team.rounds.length;
    this.include = new Uint8Array(R);
    const last = team.rounds.reduce((m, r) => (r.date > m ? r.date : m), "");
    const cutoff = new Date(new Date(last).getTime() - RECENT_DAYS * 86400e3).toISOString();
    const subset = this.filters.subset ? new Set(this.filters.subset.keys) : null;
    for (let r = 0; r < R; r++) {
      const m = team.rounds[r];
      if (this.filters.recentOnly && m.date < cutoff) continue;
      if (this.filters.operatorOnly && !m.op) continue;
      if (subset && !subset.has(m.key)) continue;
      if (this.filters.before && !(m.series !== this.filters.before.series && m.date.slice(0, 10) < this.filters.before.date.slice(0, 10))) continue;
      this.include[r] = 1;
    }
    this.results = Array.from({ length: R }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }));
  }

  /** Where the current plan came from, in words. */
  originTitle = "";

  /** The route as the Lab's sentence names it ("A Long"). */
  get routeTitle(): string {
    const p = this.map?.presets.find((x) => x.id === this.presetId);
    if (p) {
      const via = p.title.split(" via ")[1] ?? p.title;
      return /^(Mid|A|B|C)\b/.test(via) ? via : `${p.site} ${via}`;
    }
    const t = this.map?.teamPresets?.find((x) => x.id === this.presetId);
    if (t) return `${t.site} with five players`;
    return this.search.phase === "done" && this.showing === "better" ? "The better route" : "Your route";
  }

  get planTitle(): string {
    const p = this.map?.presets.find((x) => x.id === this.presetId) ?? this.map?.teamPresets?.find((x) => x.id === this.presetId);
    if (p) return p.title;
    if (this.search.phase === "done" && this.originTitle) return `${this.originTitle}, improved`;
    if (this.originTitle) return `${this.originTitle}, edited`;
    return this.plans.length > 1 ? `${this.plans.length}-player plan` : "Your route";
  }

  /** Back to the calm state: nothing has run, no results on screen. */
  resetRun() {
    this.playback = { mode: "idle", t: 0, real: 0, id: this.playback.id + 1 };
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.showing = "mine";
    this.ceiling = null;
    this.selectedRound = -1;
  }

  loadPreset(p: Preset, emit = true) {
    this.resetRun();
    this.presetId = p.id;
    this.originTitle = p.title;
    this.plans = [this.makePlan({ leave: p.leave, points: p.points.map((q) => ({ ...q })) })];
    this.active = 0;
    this.smokes = [];
    this.ceiling = null;
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.evalSet = "all";
    this.selectedPoint = -1;
    this.recompute();
    if (emit) this.emit();
  }

  loadTeamPreset(tp: TeamPreset) {
    this.resetRun();
    this.presetId = tp.id;
    this.originTitle = tp.title;
    this.plans = tp.routes.map((r) => ({ ...this.makePlan({ leave: r.leave, points: r.points.map((q) => ({ ...q })) }), label: r.agent }));
    this.active = 0;
    this.smokes = [];
    this.ceiling = null;
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.evalSet = "all";
    this.selectedPoint = -1;
    this.recompute();
    this.emit();
  }

  addPlayer() {
    if (!this.map || this.plans.length >= 5) return;
    // start from a real route to a different site than the ones already planned, if there is one
    const used = new Set(this.plans.map((p) => p.route.points[p.route.points.length - 1]));
    const pick = this.map.presets.find((p) => !this.plans.some((q) => Math.hypot(q.route.points.at(-1)!.x - p.points.at(-1)!.x, q.route.points.at(-1)!.y - p.points.at(-1)!.y) < 500)) ?? this.map.presets[0];
    void used;
    this.plans.push(this.makePlan({ leave: pick.leave, points: pick.points.map((q) => ({ ...q })) }));
    this.active = this.plans.length - 1;
    this.presetId = null;
    this.recompute();
    this.emit();
  }

  removePlayer(i: number) {
    if (this.plans.length <= 1) return;
    this.plans.splice(i, 1);
    this.active = Math.min(this.active, this.plans.length - 1);
    this.presetId = null;
    this.recompute();
    this.emit();
  }

  setActive(i: number) {
    this.active = i;
    this.selectedPoint = -1;
    this.emit();
  }

  makePlan(route: Route): Plan {
    const w = this.walker!;
    const map = this.map!;
    const path = buildPath(w, route);
    const timed = timeRoute(path, route);
    const cells = attackerCells(map, timed.pos, timed.steps);
    const dist = distances(timed.pos, timed.steps);
    return { route, path, timed, sim: { pos: timed.pos, steps: timed.steps, cells, end: timed.end }, dist, length: dist[timed.steps - 1] };
  }

  get plan(): Plan | undefined {
    return this.plans[this.active];
  }

  setRoute(route: Route, index = this.active) {
    this.plans[index] = this.makePlan(route);
    this.presetId = null;
    this.recompute();
    this.emit();
  }

  movePoint(i: number, x: number, y: number) {
    const plan = this.plan;
    if (!plan || !this.walker) return;
    const [sx, sy] = this.walker.snap(x, y);
    const points = plan.route.points.map((p, k) => (k === i ? { ...p, x: sx, y: sy } : p));
    this.plans[this.active] = { ...this.makePlan({ ...plan.route, points }), label: plan.label };
    this.presetId = null;
    this.retimeSmokes();
    this.recompute();
    this.emit();
  }

  setLeave(leave: number) {
    const plan = this.plan;
    if (!plan) return;
    this.plans[this.active] = this.makePlan({ ...plan.route, leave: Math.max(0, Math.min(60, leave)) });
    this.retimeSmokes();
    this.recompute();
    this.emit();
  }

  setHold(i: number, hold: number) {
    const plan = this.plan;
    if (!plan) return;
    const points = plan.route.points.map((p, k) => (k === i ? { ...p, hold: Math.max(0, Math.min(30, hold)) } : p));
    this.plans[this.active] = this.makePlan({ ...plan.route, points });
    this.retimeSmokes();
    this.recompute();
    this.emit();
  }

  /** A smoke is up from shortly before the attacker passes it, for SMOKE_DURATION seconds. */
  private smokeTiming(x: number, y: number): [number, number] {
    let best = Infinity;
    let bestK = 0;
    for (const plan of this.plans) {
      const pos = plan.timed.pos;
      for (let k = 0; k < plan.timed.steps; k++) {
        const d = Math.hypot(pos[2 * k] - x, pos[2 * k + 1] - y);
        if (d < best) {
          best = d;
          bestK = k;
        }
      }
    }
    const tPass = bestK * STEP;
    const t0 = Math.max(0, tPass - 6);
    return [t0, t0 + SMOKE_DURATION];
  }

  private retimeSmokes() {
    this.smokes = this.smokes.map((s) => {
      const [t0, t1] = this.smokeTiming(s.x, s.y);
      return { ...s, t0, t1 };
    });
  }

  addSmoke(x: number, y: number) {
    const [t0, t1] = this.smokeTiming(x, y);
    this.smokes = [...this.smokes, { id: `s${Date.now()}`, x, y, r: SMOKE_RADIUS, t0, t1 }];
    this.selectedSmoke = this.smokes.length - 1;
    this.recompute();
    this.emit();
  }

  moveSmoke(i: number, x: number, y: number) {
    const [t0, t1] = this.smokeTiming(x, y);
    this.smokes = this.smokes.map((s, k) => (k === i ? { ...s, x, y, t0, t1 } : s));
    this.recompute();
    this.emit();
  }

  removeSmoke(i: number) {
    this.smokes = this.smokes.filter((_, k) => k !== i);
    this.selectedSmoke = -1;
    this.recompute();
    this.emit();
  }

  /** Rounds that count right now: the filters, and in "unseen" mode only the search's test rounds. */
  incl: Uint8Array = new Uint8Array(0);

  private computeInclude(): Uint8Array {
    const res = this.search.result;
    if (this.evalSet !== "unseen" || !res) return this.include;
    const m = new Uint8Array(this.include.length);
    for (let i = 0; i < m.length; i++) m[i] = this.include[i] & res.split.test[i];
    return m;
  }

  recompute() {
    if (!this.map || !this.team || !this.plans.length) return;
    this.incl = this.computeInclude();
    const { results, score } = simulate(this.map, this.team, this.incl, this.plans.map((p) => p.sim), this.smokes, this.results);
    this.results = results;
    if (this.evalSet === "unseen") {
      // same rule as the search: rounds that ended before the plan finished count as not clean
      const all = score.tested + score.short;
      this.score = { ...score, tested: all, short: 0, rate: all ? score.clean / all : 0 };
    } else {
      this.score = score;
    }
    this.teamStats = this.plans.length > 1 ? this.computeTeamStats() : null;
    const plan = this.plans[this.active];
    this.progress = this.teamStats ? null : progressOf(results, this.incl, plan.dist, plan.length);
    const by = new Map<string, SpotPlace>();
    results.forEach((res, r) => {
      if (!this.incl[r] || res.outcome !== "crash") return;
      const p = this.plans[Math.max(0, res.route)];
      const k = Math.min(p.timed.steps - 1, res.step);
      const x = p.timed.pos[2 * k];
      const y = p.timed.pos[2 * k + 1];
      const name = nearestCallout(this.map!, x, y).name;
      const e = by.get(name) ?? { place: name, count: 0, x: 0, y: 0 };
      e.x = (e.x * e.count + x) / (e.count + 1);
      e.y = (e.y * e.count + y) / (e.count + 1);
      e.count++;
      by.set(name, e);
    });
    this.spots = [...by.values()].sort((a, b) => b.count - a.count);
    this.spottedRounds = this.spots.reduce((a, b) => a + b.count, 0);
    const [top, second] = this.spots;
    // "usually" only when one place is clearly the most common: well ahead of the next, and a real share
    const included = this.incl.reduce((n, v) => n + v, 0);
    this.usualSpot =
      top && top.count >= 3 && top.count >= 1.25 * (second?.count ?? 0) && top.count >= 0.2 * this.spottedRounds && this.spottedRounds >= 0.2 * included ? top : null;
  }

  /**
   * Team metric. With several players nearly every round has some contact, so "all clean" collapses
   * to zero. Instead: the share of players who reached their own end point unseen, judging each
   * route on its own against the same recorded rounds.
   */
  private computeTeamStats() {
    const map = this.map!;
    const team = this.team!;
    const R = team.rounds.length;
    const entry = Math.min(...this.plans.map((p) => p.timed.arrive[p.timed.arrive.length - 1] ?? p.timed.end));
    const per = this.plans.map((p) => simulate(map, team, this.incl, [p.sim], this.smokes).results);
    const shares = this.plans.map((p, q) => progressOf(per[q], this.incl, p.dist, p.length).share);
    let reached = 0;
    let tested = 0;
    let rounds = 0;
    const perPlayer = this.plans.map(() => [0, 0]);
    for (let r = 0; r < R; r++) {
      if (!this.incl[r]) continue;
      let any = false;
      per.forEach((res, q) => {
        const o = res[r].outcome;
        if (o === "short") return;
        any = true;
        tested++;
        perPlayer[q][1]++;
        if (o === "clean") {
          reached++;
          perPlayer[q][0]++;
        }
      });
      if (any) rounds++;
    }
    const firstCaught = this.plans.map(() => 0);
    const contacts: number[] = [];
    this.results.forEach((res, r) => {
      if (!this.incl[r] || res.outcome !== "crash") return;
      firstCaught[res.route]++;
      contacts.push(res.step * STEP);
    });
    contacts.sort((a, b) => a - b);
    return {
      entry,
      reached,
      tested,
      rate: shares.reduce((a, b) => a + b, 0) / shares.length,
      perRound: rounds ? reached / rounds : 0,
      players: this.plans.length,
      perPlayer: shares,
      firstCaught,
      medianContact: contacts.length ? contacts[Math.floor(contacts.length / 2)] : null,
    };
  }

  /** Run "Improve this attack" in a worker. */
  improve() {
    if (!this.map || !this.team || !this.plan) return;
    if (!this.worker) {
      this.worker = new Worker(new URL("../engine/search.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e) => this.onSearch(e.data);
    }
    const key = `${this.mapName}:${this.teamId}`;
    const first = key !== this.workerKey;
    this.workerKey = key;
    const id = ++this.reqId;
    this.search = { phase: "running", result: null, original: this.plan.route, originalXY: this.plan.path.xy, t: 0, error: null };
    this.evalSet = "all";
    this.ceiling = null;
    this.playback = { ...this.playback, mode: "idle" };
    this.worker.postMessage({
      id,
      key,
      map: first ? this.map : undefined,
      team: first ? this.team : undefined,
      route: this.plan.route,
      others: this.plans.filter((_, i) => i !== this.active).map((p) => p.route),
      include: this.include,
      smokes: this.smokes,
      library: this.map.library,
      seed: 7,
    });
    this.emit();
  }

  private onSearch(msg: { id: number; result?: SearchResult; error?: string }) {
    if (msg.id !== this.reqId) return;
    if (msg.error || !msg.result) {
      this.search = { ...this.search, phase: "idle", error: msg.error ?? "search failed" };
      this.emit();
      return;
    }
    this.search = { ...this.search, phase: "animating", result: msg.result, t: 0 };
    this.emit();
  }

  /** Called by the scene when the search animation ends. */
  finishSearch() {
    const res = this.search.result;
    if (!res) return;
    this.search = { ...this.search, phase: "done" };
    this.evalSet = "all";
    const better = (res.best.test ?? 0) > (res.original.test ?? 0) + 0.02;
    if (!better) {
      // nothing beat your plan on the rounds the search didn't use: keep yours, and its result
      this.search = { ...this.search, phase: "done", originalXY: null };
      this.playback = { ...this.playback, mode: "done" };
      this.recompute();
      this.emit();
      return;
    }
    this.plans[this.active] = this.makePlan(res.best.route);
    this.showing = "better";
    this.playback = { ...this.playback, mode: "done" };
    this.retimeSmokes();
    this.recompute();
    this.ceiling = this.progress?.share ?? null;
    this.emit();
  }

  useOriginal() {
    const o = this.search.original;
    if (!o) return;
    this.plans[this.active] = this.makePlan(o);
    this.showing = "mine";
    this.playback = { ...this.playback, mode: "done" };
    this.recompute();
    this.emit();
  }

  useBest() {
    const res = this.search.result;
    if (!res) return;
    this.plans[this.active] = this.makePlan(res.best.route);
    this.showing = "better";
    this.playback = { ...this.playback, mode: "done" };
    this.recompute();
    this.emit();
  }

  closeSearch() {
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.evalSet = "all";
    this.recompute();
    this.emit();
  }

  async setMapTeam(mapName: string, teamId: string) {
    await this.send({ map: mapName, team: teamId, launch: false });
  }

  launch() {
    this.launched = true;
    this.playback = { mode: "flying", t: 0, real: 0, id: this.playback.id + 1 };
    this.emit();
  }

  /** End time of the longest plan in sim seconds. */
  get duration(): number {
    let e = 0;
    for (const p of this.plans) e = Math.max(e, p.timed.end);
    return e;
  }
}

export const lab = new LabStore();

// handy for scripted checks and the demo recorder
(globalThis as unknown as { __lab: LabStore }).__lab = lab;
