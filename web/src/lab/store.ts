import { attackerCells, simulate, type Score, type SimRoute } from "../engine/contact";
import { loadMap, loadTeam } from "../engine/load";
import { buildPath, STEP, timeRoute, Walker, type BuiltPath, type Timed } from "../engine/route";
import type { MapData, Preset, Route, RoundResult, Smoke, TeamData } from "../engine/types";

export interface Filters {
  recentOnly: boolean;
  operatorOnly: boolean;
}

export interface Plan {
  route: Route;
  path: BuiltPath;
  timed: Timed;
  sim: SimRoute;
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

type Listener = () => void;

export class LabStore {
  map: MapData | null = null;
  walker: Walker | null = null;
  team: TeamData | null = null;
  teamId = "";
  mapName = "";
  filters: Filters = { recentOnly: false, operatorOnly: false };
  include = new Uint8Array(0);
  plans: Plan[] = [];
  active = 0; // which plan is being edited (team mode)
  presetId: string | null = null;
  smokes: Smoke[] = [];
  results: RoundResult[] = [];
  score: Score = { clean: 0, crashed: 0, short: 0, tested: 0, rate: 0 };
  /** best clean rate found by Improve this attack, on unseen rounds */
  ceiling: number | null = null;
  playback: Playback = { mode: "idle", t: 0, real: 0, id: 0 };
  selectedPoint = -1;
  selectedSmoke = -1;
  loading = true;
  error: string | null = null;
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

  async setTeam(teamId: string) {
    if (!this.map) return;
    this.loading = true;
    this.emit();
    this.team = await loadTeam(this.map, teamId);
    this.teamId = teamId;
    this.ceiling = null;
    this.applyFilters();
    this.recompute();
    this.loading = false;
    this.emit();
  }

  setFilters(f: Partial<Filters>) {
    this.filters = { ...this.filters, ...f };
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
    for (let r = 0; r < R; r++) {
      const m = team.rounds[r];
      if (this.filters.recentOnly && m.date < cutoff) continue;
      if (this.filters.operatorOnly && !m.op) continue;
      this.include[r] = 1;
    }
    this.results = Array.from({ length: R }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }));
  }

  loadPreset(p: Preset, emit = true) {
    this.presetId = p.id;
    this.plans = [this.makePlan({ leave: p.leave, points: p.points.map((q) => ({ ...q })) })];
    this.active = 0;
    this.smokes = [];
    this.ceiling = null;
    this.selectedPoint = -1;
    this.recompute();
    if (emit) this.emit();
  }

  makePlan(route: Route): Plan {
    const w = this.walker!;
    const map = this.map!;
    const path = buildPath(w, route);
    const timed = timeRoute(path, route);
    const cells = attackerCells(map, timed.pos, timed.steps);
    return { route, path, timed, sim: { pos: timed.pos, steps: timed.steps, cells, end: timed.end } };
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
    this.plans[this.active] = this.makePlan({ ...plan.route, points });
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

  recompute() {
    if (!this.map || !this.team || !this.plans.length) return;
    const { results, score } = simulate(this.map, this.team, this.include, this.plans.map((p) => p.sim), this.smokes, this.results);
    this.results = results;
    this.score = score;
  }

  launch() {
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
