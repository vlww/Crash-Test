import { attackerCells, seenWithin, segmentHitsCircle, simulate, type Score, type SimRoute } from "../engine/contact";
import { dataUrl, loadLeagueRoutes, loadLeagueSample, loadMap, loadMapCached, loadTeam, prefetch, rememberMap, whenIdle, type LeagueRoutes } from "../engine/load";
import { buildPath, nearestFloor, STEP, timeRoute, Walker, type BuiltPath, type Timed } from "../engine/route";
import type { MapData, Preset, Route, RoundResult, Smoke, TeamData, TeamPreset, TrapZone } from "../engine/types";
import { isBetter, SMOKE_EARLIEST, SMOKE_R, SMOKE_S, splitByDate, tooThin, type SearchResult } from "../engine/search";
import { waysThin, type WaysResult } from "../engine/ways";
import { isPicked, loadCoach, NO_PICK, pickRounds, type CoachData, type Pick } from "../coach/model";
import { distances, progressOf, type Progress } from "../engine/progress";
import { defenderPos, nearestCallout } from "./danger";

export interface Filters {
  /** the filter panel: when, players, agents, composition, patch, weapon, ability */
  pick: Pick;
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
  /** where the defenders who spot you there stood, by rounds */
  from?: Map<string, number>;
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

export const SMOKE_RADIUS = SMOKE_R; // cm: about 4.1 m, like Omen's and Brimstone's smokes
export const SMOKE_DURATION = SMOKE_S; // s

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

/** What a smoke did: the sightlines it blocks, drawn and then cut as it lands. */
export interface SmokeFx {
  id: number;
  smokes: Smoke[];
  lines: { ax: number; ay: number; dx: number; dy: number }[];
  from: number;
  to: number;
}

export interface WaysState {
  phase: "running" | "done";
  result: WaysResult | null;
  hover: number;
  /** each group's difference from the league average (after the pull toward it), from the league sample */
  league?: (number | null)[];
}

export type EditKind = "route" | "timing" | "smoke" | "team";

type Listener = () => void;

export class LabStore {
  map: MapData | null = null;
  walker: Walker | null = null;
  team: TeamData | null = null;
  teamId = "";
  mapName = "";
  filters: Filters = { pick: NO_PICK, subset: null, before: null };
  /** the opponent's coach data (filters and the round details) */
  coach: CoachData | null = null;
  /** setups treated as areas that spot you (Beat this setup), and what they are */
  traps: TrapZone[] = [];
  setup: { label: string; k: number; n: number; place: string } | null = null;
  /** run Improve as soon as the launch ends (Beat this setup) */
  private autoImprove = false;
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
  /** rounds where the first player to spot you had their Operator */
  opFirst = 0;
  /** Crossfires: rounds where two or more defenders see you within a second of the first sighting (one player). */
  crossfire: { k: number; n: number } | null = null;
  /** the league test's output and the league sample for this map (null until loaded, or when absent) */
  leagueRoutes: LeagueRoutes | null = null;
  leagueSample: (TeamData & { of: number; teams: number }) | null = null;
  /**
   * This team against the league average on the current plan (one player, all rounds, no setup).
   * `diff` is the team's difference after the pull toward the league average (w = n / (n + k));
   * `sample` is the number of sampled league rounds when the route isn't a standard one.
   */
  league: { share: number; diff: number; sample: number; places: Record<string, number> | null; distancePass: boolean; placesPass: boolean } | null = null;
  private leagueFor = "";
  /** the league files for this map have been asked for and answered (found or not) */
  leagueReady = false;
  private smokeSeq = 0;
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
  /** the result just before the last edit, and after it ("43% to 52%") */
  change: { from: number; to: number; what: EditKind } | null = null;
  private editKind: EditKind = "route";
  private editFrom: number | null = null;
  /** the last smoke effect to show */
  smokeFx: SmokeFx | null = null;
  private fxId = 0;
  /** "Find the best way in" */
  ways: WaysState | null = null;
  /** your smokes before Improve, for the Mine / Better switch */
  originalSmokes: Smoke[] = [];
  /** "all" rounds, or only the newer rounds the search (or the ways ranking) never used */
  evalSet: "all" | "unseen" = "all";
  /** the newer rounds for "unseen", and what picked the plan on the older ones */
  testMask: Uint8Array | null = null;
  unseenBy: "search" | "way" = "search";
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

  /** what failed to load, and what was asked for, so it can be retried */
  failure: unknown = null;
  private want: { map: string; team: string; preset: number | string } = { map: "haven", team: "96", preset: "C site via Garage" };

  retry() {
    this.map = null;
    this.error = null;
    this.failure = null;
    this.open(this.want.map, this.want.team, this.want.preset);
  }

  private fail(e: unknown) {
    this.failure = e;
    this.error = e instanceof Error ? e.message : String(e);
    this.loading = false;
    this.emit();
  }

  /** Open a map and team on a preset route, by index or by its title (the first one if it isn't there). */
  async open(mapName: string, teamId: string, presetIndex: number | string = 0) {
    this.want = { map: mapName, team: teamId, preset: presetIndex };
    this.loading = true;
    this.error = null;
    this.failure = null;
    this.emit();
    try {
      if (mapName !== this.mapName || !this.map) {
        this.map = await loadMap(mapName);
        this.map.presets = this.map.presets.map((p) => ({ ...p, ...straighten(p) }));
        this.walker = new Walker(this.map);
        this.mapName = mapName;
        rememberMap(mapName, this.map);
      }
      if (!this.map.teams.some((t) => t.id === teamId)) teamId = [...this.map.teams].sort((a, b) => b.rounds - a.rounds)[0].id;
      const preset = (typeof presetIndex === "string" ? this.map.presets.find((p) => p.title === presetIndex) : this.map.presets[presetIndex]) ?? this.map.presets[0];
      // first the map and the route, with Launch, while their rounds load (a Launch pressed now waits for them)
      if (this.teamId !== teamId || this.team?.team !== teamId) this.team = null;
      this.teamId = teamId;
      this.loadPreset(preset, false);
      this.emit();
      // then their rounds: the first screen is ready, and a waiting Launch goes
      this.team = await loadTeam(this.map, teamId);
      this.applyFilters();
      this.recompute();
      this.loading = false;
      this.emit();
      if (this.pendingLaunch) {
        this.pendingLaunch = false;
        this.launch();
      }
      // then what the first screen doesn't need: their coach data (for the filters), and the league
      this.coach = await loadCoach(mapName, teamId);
      if (isPicked(this.filters.pick)) this.applyFilters();
      this.emit();
      this.loadLeague();
    } catch (e) {
      this.fail(e);
    }
  }

  /** Load the league data for the current map in the background, then compare again. */
  private loadLeague() {
    const map = this.map;
    if (!map || this.leagueFor === map.map) return;
    this.leagueFor = map.map;
    this.leagueRoutes = null;
    this.leagueSample = null;
    this.leagueReady = false;
    // the small file of league averages first (the Launch line needs it); the 400-round sample, only for
    // routes you draw, once the first screen is idle; then, quietly, what Scout needs for this team
    loadLeagueRoutes(map.map).then((routes) => {
      if (this.map !== map) return;
      this.leagueRoutes = routes;
      this.leagueReady = true;
      this.computeLeague();
      this.emit();
      whenIdle(() =>
        loadLeagueSample(map).then((sample) => {
          if (this.map !== map) return;
          this.leagueSample = sample;
          this.computeLeague();
          this.emit();
          whenIdle(() => prefetch([`${map.map}/teams/${this.teamId}.scout.json`, "league.json"]));
        }),
      );
    });
  }

  /** This team against the league average, for one player on all rounds (see docs/methodology.md). */
  private computeLeague() {
    this.league = null;
    const lr = this.leagueRoutes;
    const map = this.map;
    const pr = this.progress;
    if (!lr || !map || !pr || this.plans.length !== 1 || this.traps.length || this.evalSet === "unseen") return;
    if (isPicked(this.filters.pick) || this.filters.subset || this.filters.before) return;
    const plan = this.plans[0];
    const preset = map.presets.find((p) => p.id === this.presetId);
    const standard =
      !!preset &&
      !this.smokes.length &&
      plan.route.leave === preset.leave &&
      plan.route.points.length === preset.points.length &&
      plan.route.points.every((q, i) => q.x === preset.points[i].x && q.y === preset.points[i].y && q.hold === preset.points[i].hold);
    const entry = standard ? lr.routes[preset.id]?.teams[this.teamId] : undefined;
    let share: number;
    let places: Record<string, number> | null;
    let sample = 0;
    if (entry) {
      share = entry.league;
      places = entry.places;
    } else if (this.leagueSample) {
      // a route you drew or changed: a sample of league rounds, labeled as one
      const S = this.leagueSample;
      const all = new Uint8Array(S.rounds.length).fill(1);
      const { results } = simulate(map, S, all, [plan.sim], this.smokes, undefined, []);
      share = progressOf(results, all, plan.dist, plan.length).share;
      const count = new Map<string, number>();
      results.forEach((res) => {
        if (res.outcome !== "crash") return;
        const k = Math.min(plan.timed.steps - 1, res.step);
        const name = nearestCallout(map, plan.timed.pos[2 * k], plan.timed.pos[2 * k + 1]).name;
        count.set(name, (count.get(name) ?? 0) + 1);
      });
      places = Object.fromEntries([...count].map(([name, c]) => [name, c / S.rounds.length]));
      sample = S.rounds.length;
    } else return;
    const k = lr.k.distance;
    const w = k === "none" ? 0 : pr.rounds / (pr.rounds + k);
    this.league = { share, diff: w * (pr.share - share), sample, places, distancePass: lr.pass.distance, placesPass: lr.pass.places };
  }

  async setMap(mapName: string) {
    if (mapName === this.mapName) return;
    this.want = { map: mapName, team: this.teamId, preset: 0 };
    this.loading = true;
    this.emit();
    try {
      await this.setMapInner(mapName);
    } catch (e) {
      this.fail(e);
    }
  }

  private async setMapInner(mapName: string) {
    this.map = await loadMap(mapName);
    this.map.presets = this.map.presets.map((p) => ({ ...p, ...straighten(p) }));
    this.walker = new Walker(this.map);
    this.mapName = mapName;
    this.loadLeague();
    const keep = this.map.teams.find((t) => t.id === this.teamId);
    const teamId = keep ? this.teamId : this.map.teams[0].id;
    this.team = await loadTeam(this.map, teamId);
    this.teamId = teamId;
    this.coach = await loadCoach(mapName, teamId);
    this.traps = [];
    this.setup = null;
    this.filters = { ...this.filters, pick: NO_PICK };
    this.selectedRound = -1;
    this.applyFilters();
    this.loadPreset(this.map.presets[0], false);
    this.loading = false;
    this.emit();
  }

  /** Open a map + opponent with a filter, from Scout or Black Box. */
  async send(opts: { map: string; team: string; filters?: Partial<Filters>; route?: Route; launch?: boolean }) {
    this.want = { map: opts.map, team: opts.team, preset: 0 };
    try {
      await this.sendInner(opts);
    } catch (e) {
      this.fail(e);
    }
  }

  private async sendInner(opts: { map: string; team: string; filters?: Partial<Filters>; route?: Route; launch?: boolean }) {
    this.error = null;
    this.failure = null;
    this.filters = { pick: NO_PICK, subset: null, before: null, ...opts.filters };
    this.traps = [];
    this.setup = null;
    if (opts.map !== this.mapName || !this.map) {
      this.loading = true;
      this.emit();
      this.map = await loadMapCached(opts.map);
      this.map.presets = this.map.presets.map((p) => ({ ...p, ...straighten(p) }));
      this.walker = new Walker(this.map);
      this.mapName = opts.map;
    }
    this.loadLeague();
    // a team that never played this map: the map's team with the most rounds instead
    if (!this.map.teams.some((t) => t.id === opts.team)) opts = { ...opts, team: [...this.map.teams].sort((a, b) => b.rounds - a.rounds)[0].id };
    this.team = await loadTeam(this.map, opts.team);
    this.teamId = opts.team;
    this.coach = await loadCoach(opts.map, opts.team);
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
    this.want = { map: this.mapName, team: teamId, preset: 0 };
    this.loading = true;
    this.emit();
    try {
      await this.setTeamInner(teamId);
    } catch (e) {
      this.fail(e);
    }
  }

  private async setTeamInner(teamId: string) {
    this.team = await loadTeam(this.map!, teamId);
    this.teamId = teamId;
    this.coach = await loadCoach(this.mapName, teamId);
    this.traps = [];
    this.setup = null;
    this.filters = { ...this.filters, pick: NO_PICK };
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
    const subset = this.filters.subset ? new Set(this.filters.subset.keys) : null;
    const picked = this.coach && isPicked(this.filters.pick) ? new Set(pickRounds(this.coach, { ...this.filters.pick, side: "d" }).map((x) => x.k)) : null;
    for (let r = 0; r < R; r++) {
      const m = team.rounds[r];
      if (picked && !picked.has(m.key)) continue;
      if (subset && !subset.has(m.key)) continue;
      if (this.filters.before && !(m.series !== this.filters.before.series && m.date.slice(0, 10) < this.filters.before.date.slice(0, 10))) continue;
      this.include[r] = 1;
    }
    this.results = Array.from({ length: R }, () => ({ outcome: "clean", step: -1, defender: -1, route: -1 }));
  }

  /** Where the current plan came from, in words. */
  originTitle = "";
  /** the name of a way in picked from "Find the best way in" */
  wayTitle = "";

  /** The route as the Lab's sentence names it ("A Long"). */
  get routeTitle(): string {
    const p = this.map?.presets.find((x) => x.id === this.presetId);
    if (p) {
      const via = p.title.split(" via ")[1] ?? p.title;
      return /^(Mid|A|B|C)\b/.test(via) ? via : `${p.site} ${via}`;
    }
    const t = this.map?.teamPresets?.find((x) => x.id === this.presetId);
    if (t) return `${t.site} with five players`;
    if (this.wayTitle) return this.wayTitle;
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
    this.change = null;
    this.editFrom = null;
    this.smokeFx = null;
    this.ways = null;
    this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
    this.showing = "mine";
    this.ceiling = null;
    this.selectedRound = -1;
  }

  loadPreset(p: Preset, emit = true) {
    this.resetRun();
    this.wayTitle = "";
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
    this.wayTitle = "";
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
    this.beforeEdit("team");
    this.plans.push(this.makePlan({ leave: pick.leave, points: pick.points.map((q) => ({ ...q })) }));
    this.active = this.plans.length - 1;
    this.presetId = null;
    this.recompute();
    this.afterEdit();
    this.commitEdit();
    this.emit();
  }

  removePlayer(i: number) {
    if (this.plans.length <= 1) return;
    this.beforeEdit("team");
    this.plans.splice(i, 1);
    this.active = Math.min(this.active, this.plans.length - 1);
    this.presetId = null;
    this.recompute();
    this.afterEdit();
    this.commitEdit();
    this.emit();
  }

  setActive(i: number) {
    this.active = i;
    this.selectedPoint = -1;
    this.emit();
  }

  /** Does the active route end on a bomb site (within 8 m of its plants)? Else the words say "your end point". */
  get endsOnSite(): boolean {
    const p = this.plan;
    if (!p || !this.map) return true;
    const e = p.route.points[p.route.points.length - 1];
    return this.map.sites.some((s) => Math.hypot(s.center[0] - e.x, s.center[1] - e.y) < 1500 || pointInHull(s.hull, e.x, e.y));
  }

  /** The headline number right now: how far you get, or the team's average. */
  get share(): number {
    return this.teamStats ? this.teamStats.rate : (this.progress?.share ?? 0);
  }

  /** Before an edit: remember the result on screen, once per gesture. */
  private beforeEdit(kind: EditKind = "route") {
    this.editKind = kind;
    this.wayTitle = "";
    if (this.playback.mode === "flying") this.playback = { ...this.playback, mode: "done" };
    if (this.playback.mode !== "done" && this.search.phase !== "done") return;
    if (this.search.phase === "done" || this.evalSet === "unseen") {
      // the plan is yours again: its numbers are on all rounds, like any launch, and "before" too
      this.search = { phase: "idle", result: null, original: null, originalXY: null, t: 0, error: null };
      this.showing = "mine";
      this.evalSet = "all";
      this.playback = { ...this.playback, mode: "done" };
      this.recompute();
    }
    if (this.editFrom === null) this.editFrom = this.share;
  }

  /** After an edit has been recomputed. */
  private afterEdit() {
    if (this.editFrom !== null) this.change = { from: this.editFrom, to: this.share, what: this.editKind };
  }

  /** A drag or a slider gesture has ended: the next edit compares against this result. */
  commitEdit() {
    this.editFrom = null;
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
    this.beforeEdit();
    this.plans[index] = this.makePlan(route);
    this.presetId = null;
    this.retimeSmokes();
    this.recompute();
    this.afterEdit();
    this.commitEdit();
    this.emit();
  }

  movePoint(i: number, x: number, y: number) {
    const plan = this.plan;
    if (!plan || !this.walker) return;
    const [sx, sy] = this.walker.snap(x, y);
    this.beforeEdit();
    const points = plan.route.points.map((p, k) => (k === i ? { ...p, x: sx, y: sy } : p));
    this.plans[this.active] = { ...this.makePlan({ ...plan.route, points }), label: plan.label };
    this.presetId = null;
    this.retimeSmokes();
    this.recompute();
    this.afterEdit();
    this.emit();
  }

  setLeave(leave: number) {
    const plan = this.plan;
    if (!plan) return;
    this.beforeEdit("timing");
    this.plans[this.active] = { ...this.makePlan({ ...plan.route, leave: Math.max(0, Math.min(60, leave)) }), label: plan.label };
    this.retimeSmokes();
    this.recompute();
    this.afterEdit();
    this.emit();
  }

  setHold(i: number, hold: number) {
    const plan = this.plan;
    if (!plan) return;
    this.beforeEdit("timing");
    const points = plan.route.points.map((p, k) => (k === i ? { ...p, hold: Math.max(0, Math.min(30, hold)) } : p));
    this.plans[this.active] = { ...this.makePlan({ ...plan.route, points }), label: plan.label };
    this.retimeSmokes();
    this.recompute();
    this.afterEdit();
    this.emit();
  }

  /**
   * When a smoke goes up: just before the first sightlines through it would spot you (checked on the
   * plan without smokes), for SMOKE_DURATION seconds. If no sightline crosses it, shortly before
   * the attacker passes closest to it.
   */
  private smokeTiming(x: number, y: number): [number, number] {
    const map = this.map;
    const team = this.team;
    if (map && team && this.plans.length) {
      const { results } = simulate(map, team, this.incl, this.plans.map((p) => p.sim), [], undefined, this.traps);
      const ts: number[] = [];
      results.forEach((res, r) => {
        if (!this.incl[r] || res.outcome !== "crash") return;
        const p = this.plans[Math.max(0, res.route)];
        const k = Math.min(p.timed.steps - 1, res.step);
        const dp = defenderPos(map, team, r, res.defender, res.step * STEP);
        if (dp && segmentHitsCircle(p.timed.pos[2 * k], p.timed.pos[2 * k + 1], dp[0], dp[1], x, y, SMOKE_RADIUS)) ts.push(res.step * STEP);
      });
      if (ts.length) {
        ts.sort((a, b) => a - b);
        const t0 = Math.max(SMOKE_EARLIEST, ts[Math.floor(ts.length * 0.1)] - 2);
        return [t0, t0 + SMOKE_DURATION];
      }
    }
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
    const t0 = Math.max(SMOKE_EARLIEST, bestK * STEP - 6);
    return [t0, t0 + SMOKE_DURATION];
  }

  private retimeSmokes() {
    this.smokes = this.smokes.map((s) => {
      if (s.id.startsWith("auto")) return s; // the search timed these itself
      const [t0, t1] = this.smokeTiming(s.x, s.y);
      return { ...s, t0, t1 };
    });
  }

  addSmoke(x: number, y: number) {
    if (!this.walker) return;
    const [sx, sy] = this.walker.snap(x, y);
    this.beforeEdit("smoke");
    const [t0, t1] = this.smokeTiming(sx, sy);
    const before = this.results.map((r) => ({ ...r }));
    const from = this.share;
    const sm = { id: `s${++this.smokeSeq}`, x: sx, y: sy, r: SMOKE_RADIUS, t0, t1 };
    this.smokes = [...this.smokes, sm];
    this.selectedSmoke = this.smokes.length - 1;
    this.recompute();
    this.afterEdit();
    this.commitEdit();
    if (this.playback.mode === "done") this.makeSmokeFx(before, [sm], from);
    this.emit();
  }

  moveSmoke(i: number, x: number, y: number) {
    this.beforeEdit("smoke");
    const [t0, t1] = this.smokeTiming(x, y);
    this.smokes = this.smokes.map((s, k) => (k === i ? { ...s, x, y, t0, t1, id: s.id.startsWith("auto") ? `s${s.id}` : s.id } : s));
    this.recompute();
    this.afterEdit();
    this.emit();
  }

  removeSmoke(i: number) {
    this.beforeEdit("smoke");
    this.smokes = this.smokes.filter((_, k) => k !== i);
    this.selectedSmoke = -1;
    this.recompute();
    this.afterEdit();
    this.commitEdit();
    this.emit();
  }

  /** The sightlines a new smoke blocks: rounds that spotted you before it and don't, or later, with it. */
  private makeSmokeFx(before: RoundResult[], smokes: Smoke[], from: number) {
    const map = this.map;
    const team = this.team;
    if (!map || !team) return;
    const lines: SmokeFx["lines"] = [];
    before.forEach((b, r) => {
      if (!this.incl[r] || b.outcome !== "crash" || lines.length >= 40) return;
      const a = this.results[r];
      if (a.outcome === "crash" && a.step <= b.step) return;
      const p = this.plans[Math.max(0, b.route)];
      if (!p) return;
      const k = Math.min(p.timed.steps - 1, b.step);
      const dp = defenderPos(map, team, r, b.defender, b.step * STEP);
      if (!dp) return;
      lines.push({ ax: p.timed.pos[2 * k], ay: p.timed.pos[2 * k + 1], dx: dp[0], dy: dp[1] });
    });
    this.smokeFx = { id: ++this.fxId, smokes, lines, from, to: this.share };
  }

  /** Rounds that count right now: the filters, and in "unseen" mode only the search's test rounds. */
  incl: Uint8Array = new Uint8Array(0);

  private computeInclude(): Uint8Array {
    const t = this.testMask;
    if (this.evalSet !== "unseen" || !t || t.length !== this.include.length) return this.include;
    const m = new Uint8Array(this.include.length);
    for (let i = 0; i < m.length; i++) m[i] = this.include[i] & t[i];
    return m;
  }

  /** Newest rounds that count in "unseen" mode. */
  get unseenCount(): number {
    let n = 0;
    if (this.evalSet === "unseen") for (let i = 0; i < this.incl.length; i++) n += this.incl[i];
    return n;
  }

  /** Too few rounds to rank the ways in (pick on older rounds, report on newer). */
  get waysTooThin(): boolean {
    if (!this.team) return true;
    const sp = splitByDate(this.team, this.include);
    return waysThin(sp.trainCount, sp.testCount);
  }

  recompute() {
    if (!this.map || !this.team || !this.plans.length) return;
    this.incl = this.computeInclude();
    const { results, score } = simulate(this.map, this.team, this.incl, this.plans.map((p) => p.sim), this.smokes, this.results, this.traps);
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
    let opFirst = 0;
    results.forEach((res, r) => {
      if (!this.incl[r] || res.outcome !== "crash") return;
      const p = this.plans[Math.max(0, res.route)];
      const k = Math.min(p.timed.steps - 1, res.step);
      const x = p.timed.pos[2 * k];
      const y = p.timed.pos[2 * k + 1];
      const name = nearestCallout(this.map!, x, y).name;
      const e = by.get(name) ?? { place: name, count: 0, x: 0, y: 0, from: new Map<string, number>() };
      e.x = (e.x * e.count + x) / (e.count + 1);
      e.y = (e.y * e.count + y) / (e.count + 1);
      e.count++;
      const dp = defenderPos(this.map!, this.team!, r, res.defender, res.step * STEP);
      if (dp) {
        const f = nearestCallout(this.map!, dp[0], dp[1]).name;
        e.from!.set(f, (e.from!.get(f) ?? 0) + 1);
      }
      by.set(name, e);
      // the first sighting came from their Operator
      if (res.defender >= 0 && this.team!.rounds[r].players[res.defender]?.op) opFirst++;
    });
    this.opFirst = opFirst;
    // crossfires: one player only, so the line means the same thing every time
    if (this.plans.length === 1) {
      const sim = this.plans[0].sim;
      let k = 0;
      let n = 0;
      results.forEach((res, r) => {
        if (!this.incl[r]) return;
        n++;
        if (res.outcome === "crash" && seenWithin(this.map!, this.team!, r, sim, res.step, this.smokes) >= 2) k++;
      });
      this.crossfire = { k, n };
    } else this.crossfire = null;
    // a place's mark sits at the average of its sightings, which can fall inside a wall: move it onto the floor
    this.spots = [...by.values()].sort((a, b) => b.count - a.count).map((sp) => {
      const [x, y] = nearestFloor(this.map!, sp.x, sp.y);
      return { ...sp, x, y };
    });
    this.spottedRounds = this.spots.reduce((a, b) => a + b.count, 0);
    const [top, second] = this.spots;
    // "usually" only when one place is clearly the most common: well ahead of the next, and a real share
    const included = this.incl.reduce((n, v) => n + v, 0);
    this.usualSpot =
      top && top.count >= 3 && top.count >= 1.25 * (second?.count ?? 0) && top.count >= 0.2 * this.spottedRounds && this.spottedRounds >= 0.2 * included ? top : null;
    this.computeLeague();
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
    const per = this.plans.map((p) => simulate(map, team, this.incl, [p.sim], this.smokes, undefined, this.traps).results);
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

  private ensureWorker() {
    if (!this.worker) {
      this.worker = new Worker(new URL("../engine/search.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e) => (e.data.ways ? this.onWays(e.data) : this.onSearch(e.data));
    }
    const key = `${this.mapName}:${this.teamId}`;
    const first = key !== this.workerKey;
    this.workerKey = key;
    return { worker: this.worker, key, first };
  }

  /** "Find the best way in": every real pro route to every site, against this team's rounds. */
  findWays() {
    if (!this.map || !this.team) return;
    this.resetRun();
    const { worker, key, first } = this.ensureWorker();
    const id = ++this.reqId;
    this.presetId = "ways";
    this.ways = { phase: "running", result: null, hover: -1 };
    // real routes with their loops taken out, as presets are
    const routes = [...this.map.presets.map((p) => ({ ...straighten(p), site: p.site })), ...this.map.library.map((l) => ({ ...straighten(l), site: l.site }))];
    const cur = this.plans.length === 1 ? this.plans[0].route : null;
    const end = cur?.points[cur.points.length - 1];
    const site = end ? this.map.sites.reduce((b, q) => (Math.hypot(q.center[0] - end.x, q.center[1] - end.y) < Math.hypot(b.center[0] - end.x, b.center[1] - end.y) ? q : b)).letter : "";
    const current = cur ? { ...cur, site } : null;
    worker.postMessage({ id, kind: "ways", key, map: first ? this.map : undefined, team: first ? this.team : undefined, route: this.plan?.route, others: [], include: this.include, smokes: [], library: [], routes, current, traps: this.traps, seed: 7 });
    this.emit();
  }

  private onWays(msg: { id: number; ways: WaysResult }) {
    if (msg.id !== this.reqId || !this.ways) return;
    this.ways = { phase: "done", result: msg.ways, hover: -1, league: this.waysLeague(msg.ways) };
    this.emit();
  }

  /**
   * Each way's difference from the league average: the team on every round in view against the league
   * sample, pulled toward the league average like the Launch line. Nothing when the distance comparison
   * didn't pass its test, or when filters or a setup change the rounds.
   */
  private waysLeague(res: WaysResult): (number | null)[] | undefined {
    const lr = this.leagueRoutes;
    const S = this.leagueSample;
    const map = this.map;
    const team = this.team;
    if (!lr?.pass.distance || lr.k.distance === "none" || !S || !map || !team || this.traps.length) return undefined;
    if (isPicked(this.filters.pick) || this.filters.subset || this.filters.before) return undefined;
    const k = lr.k.distance;
    const all = new Uint8Array(S.rounds.length).fill(1);
    return res.groups.map((g) => {
      const plan = this.makePlan(res.routes[g.best].route);
      const mine = progressOf(simulate(map, team, this.incl, [plan.sim], [], undefined, []).results, this.incl, plan.dist, plan.length);
      const lg = progressOf(simulate(map, S, all, [plan.sim], [], undefined, []).results, all, plan.dist, plan.length);
      if (!mine.rounds) return null;
      return (mine.rounds / (mine.rounds + k)) * (mine.share - lg.share);
    });
  }

  /** Load one of the ways in as your route. */
  pickWay(group: number) {
    const res = this.ways?.result;
    const g = res?.groups[group];
    if (!res || !g || !this.map) return;
    const w = res.routes[g.best];
    this.resetRun();
    this.presetId = null;
    this.originTitle = g.name;
    this.wayTitle = g.name;
    this.plans = [this.makePlan({ leave: w.route.leave, points: w.route.points.map((p) => ({ ...p })) })];
    this.active = 0;
    this.smokes = [];
    this.selectedPoint = -1;
    // scored on the newest rounds, like the row it came from, so the two numbers match
    this.evalSet = "unseen";
    this.testMask = res.test;
    this.unseenBy = "way";
    this.recompute();
    this.emit();
  }

  /** Called by the stage when a launch has played out. */
  landed() {
    if (!this.autoImprove) return;
    this.autoImprove = false;
    window.setTimeout(() => this.improve(), 900);
  }

  /**
   * Beat this setup (from a Scout habit): open the Lab against the team, put their setup on the map
   * as an area (we only know where the player stood when they placed it), load a real route that
   * runs into it, launch, then search for a plan that avoids it or gets closer to the site unseen.
   */
  async beatSetup(opts: { map: string; team: string; label: string; k: number; n: number; place: string; x: number; y: number; r: number; up: Record<string, number> }) {
    await this.send({ map: opts.map, team: opts.team, launch: false });
    const map = this.map;
    const team = this.team;
    if (!map || !team) return;
    const up = new Float32Array(team.rounds.length).fill(NaN);
    team.rounds.forEach((m, i) => {
      if (opts.up[m.key] !== undefined) up[i] = opts.up[m.key];
    });
    this.traps = [{ id: "setup", label: opts.label, x: opts.x, y: opts.y, r: opts.r, up }];
    this.setup = { label: opts.label, k: opts.k, n: opts.n, place: opts.place };
    // the real route that comes closest to the setup, most common first among equals
    const near = (p: Preset) => {
      let d = Infinity;
      const xy = buildPath(this.walker!, p).xy;
      for (let k = 0; k < xy.length; k += 2) d = Math.min(d, Math.hypot(xy[k] - opts.x, xy[k + 1] - opts.y));
      return d;
    };
    const scored = map.presets.map((p) => ({ p, d: near(p) }));
    const pick = scored.reduce((a, b) => (b.d < a.d - 200 || (Math.abs(b.d - a.d) <= 200 && b.p.count > a.p.count) ? b : a));
    this.loadPreset(pick.p, false);
    this.emit();
    // with too few rounds to test a better plan, show the setup and the launch, and stop there
    this.autoImprove = !this.waysTooThin;
    window.setTimeout(() => this.launch(), 700);
  }

  /** Stop treating the setup as an area. */
  clearSetup() {
    this.traps = [];
    this.setup = null;
    this.resetRun();
    this.evalSet = "all";
    this.recompute();
    this.emit();
  }

  /** Run "Improve this attack" in a worker. */
  improve() {
    if (!this.map || !this.team || !this.plan) return;
    const { key, first } = this.ensureWorker();
    const id = ++this.reqId;
    this.search = { phase: "running", result: null, original: this.plan.route, originalXY: this.plan.path.xy, t: 0, error: null };
    this.originalSmokes = this.smokes;
    this.change = null;
    this.editFrom = null;
    this.smokeFx = null;
    this.ways = null;
    this.evalSet = "all";
    this.ceiling = null;
    this.playback = { ...this.playback, mode: "idle" };
    this.worker!.postMessage({
      id,
      kind: "improve",
      key,
      map: first ? this.map : undefined,
      team: first ? this.team : undefined,
      route: this.plan.route,
      others: this.plans.filter((_, i) => i !== this.active).map((p) => p.route),
      include: this.include,
      smokes: this.smokes,
      library: this.map.library,
      traps: this.traps,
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
    // too few rounds to test a better plan: say so at once instead of playing the search
    if (tooThin(msg.result)) {
      this.finishSearch();
      return;
    }
    this.emit();
  }

  /** Called by the scene when the search animation ends. */
  finishSearch() {
    const res = this.search.result;
    if (!res) return;
    this.search = { ...this.search, phase: "done" };
    this.evalSet = "all";
    const better = isBetter(res);
    if (!better) {
      // nothing beat your plan on the rounds the search didn't use: keep yours, and its result
      this.search = { ...this.search, phase: "done", originalXY: null };
      this.playback = { ...this.playback, mode: "done" };
      this.recompute();
      this.emit();
      return;
    }
    // from here on, everything on screen (numbers, marks, dots, the report) uses the newest rounds
    // the search never used, the same rounds as "Against G2's latest 42 rounds"
    this.evalSet = "unseen";
    this.testMask = res.split.test;
    this.unseenBy = "search";
    // the better route first, without the search's smokes, so the smokes can be seen landing
    const added = res.best.smokes.filter((q) => q.id.startsWith("auto"));
    this.plans[this.active] = this.makePlan(res.best.route);
    this.smokes = res.best.smokes.filter((q) => !q.id.startsWith("auto"));
    this.recompute();
    const before = this.results.map((r) => ({ ...r }));
    const from = this.share;
    this.smokes = res.best.smokes;
    this.showing = "better";
    this.playback = { ...this.playback, mode: "done" };
    this.recompute();
    if (added.length) this.makeSmokeFx(before, added, from);
    this.ceiling = this.progress?.share ?? null;
    this.emit();
  }

  useOriginal() {
    const o = this.search.original;
    if (!o) return;
    this.plans[this.active] = this.makePlan(o);
    this.smokes = this.originalSmokes;
    this.showing = "mine";
    this.smokeFx = null;
    this.playback = { ...this.playback, mode: "done" };
    this.recompute();
    this.emit();
  }

  useBest() {
    const res = this.search.result;
    if (!res) return;
    this.plans[this.active] = this.makePlan(res.best.route);
    this.smokes = res.best.smokes;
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

  /** Jump to the end of a launch: the result is already known. */
  skipFlight() {
    if (this.playback.mode !== "flying") return;
    this.playback = { ...this.playback, t: this.duration + 1 };
    this.emit();
  }

  /** pressed before the team's rounds arrived: Launch starts the moment they do */
  pendingLaunch = false;

  launch() {
    if (!this.team) {
      this.pendingLaunch = true;
      this.emit();
      return;
    }
    this.launched = true;
    this.change = null;
    this.editFrom = null;
    this.smokeFx = null;
    this.ways = null;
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

function pointInHull(hull: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
    const [xi, yi] = hull[i];
    const [xj, yj] = hull[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const lab = new LabStore();

// handy for scripted checks and the demo recorder
(globalThis as unknown as { __lab: LabStore }).__lab = lab;
// for the check and screenshot scripts: the report modules, loaded on demand (they work in a build too)
(globalThis as unknown as { __ctModules: Record<string, () => Promise<unknown>> }).__ctModules = {
  report: () => import("../report/report"),
  scoutReport: () => import("../report/scoutReport"),
  coach: () => import("../coach/model"),
  // the data URLs, for scripts that fetch files the way the app does (already in the main bundle)
  load: async () => ({ dataUrl }),
};
