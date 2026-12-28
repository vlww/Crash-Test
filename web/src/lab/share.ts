import type { Filters, LabStore } from "./store";
import { SMOKE_RADIUS } from "./store";
import type { Route, RoutePoint, Smoke } from "../engine/types";
import { MAPS } from "../ui/Picker";
const VERSION = 1;

export interface SharedRoute {
  route: Route;
  label?: string;
}

export interface SharedPlan {
  map: string;
  teamId: string;
  routes: SharedRoute[];
  smokes: Pick<Smoke, "x" | "y" | "t0" | "t1">[];
  filters: Filters;
  active: number;
}

function filterData(filters: Filters) {
  const p = filters.pick;
  return [
    [p.side, p.recent ? 1 : 0, p.players, p.agents, p.comp, p.patches, p.weapons, p.abilities, p.buy],
    filters.subset ? [filters.subset.keys, filters.subset.label] : null,
    filters.before ? [filters.before.date, filters.before.series, filters.before.label] : null,
  ];
}

function base64UrlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(text: string): string | null {
  if (!/^[\w-]+$/.test(text)) return null;
  try {
    const padded = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function string(value: unknown, max = 120): value is string {
  return typeof value === "string" && value.length <= max;
}

function strings(value: unknown, maxCount = 100): value is string[] {
  return Array.isArray(value) && value.length <= maxCount && value.every((item) => string(item));
}

function readFilters(value: unknown): Filters | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [pick, subset, before] = value;
  // links made before the buy filter have 8 fields
  if (!Array.isArray(pick) || (pick.length !== 8 && pick.length !== 9)) return null;
  const [side, recent, players, agents, comp, patches, weapons, abilities, buy = null] = pick;
  if (buy !== null && buy !== "pistol" && buy !== "full" && buy !== "eco") return null;
  if ((side !== "d" && side !== "a") || (recent !== 0 && recent !== 1)) return null;
  if (!strings(players) || !strings(agents) || !strings(patches) || !strings(weapons) || !strings(abilities)) return null;
  if (comp !== null && !string(comp)) return null;

  let decodedSubset: Filters["subset"] = null;
  if (subset !== null) {
    if (!Array.isArray(subset) || subset.length !== 2 || !strings(subset[0], 2000) || !string(subset[1])) return null;
    decodedSubset = { keys: subset[0], label: subset[1] };
  }

  let decodedBefore: Filters["before"] = null;
  if (before !== null) {
    if (!Array.isArray(before) || before.length !== 3 || !string(before[0]) || !string(before[1]) || !string(before[2])) return null;
    decodedBefore = { date: before[0], series: before[1], label: before[2] };
  }

  return {
    pick: { side, recent: recent === 1, buy, players, agents, comp, patches, weapons, abilities },
    subset: decodedSubset,
    before: decodedBefore,
  };
}

/** Pack the plan into a URL-safe, versioned value for the hash. Coordinates use 10 cm units. */
export function encodePlan(store: LabStore): string {
  const data = [
    VERSION,
    store.mapName,
    store.teamId,
    store.plans.map((plan) => [
      plan.route.leave,
      plan.route.points.map((point) => [Math.round(point.x / 10), Math.round(point.y / 10), point.hold]),
      plan.label ?? null,
    ]),
    store.smokes.map((smoke) => [Math.round(smoke.x / 10), Math.round(smoke.y / 10), Math.round(smoke.t0 * 4), Math.round(smoke.t1 * 4)]),
    filterData(store.filters),
    store.active,
  ];
  return base64UrlEncode(JSON.stringify(data));
}

/** Decode a shared hash. Unknown versions and edited or malformed data are ignored. */
export function decodePlan(hash: string): SharedPlan | null {
  if (hash.length > 20000) return null;
  const q = hash.indexOf("?");
  if (q < 0) return null;
  const packed = new URLSearchParams(hash.slice(q + 1)).get("p");
  if (!packed || packed.length > 16000) return null;
  const text = base64UrlDecode(packed);
  if (!text) return null;

  try {
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data) || data.length !== 7) return null;
    const [version, map, teamId, routes, smokes, filtersValue, active] = data;
    if (version !== VERSION || !MAPS.includes(map) || !string(teamId) || !teamId) return null;
    if (!Array.isArray(routes) || routes.length < 1 || routes.length > 5) return null;
    const decodedRoutes: SharedRoute[] = [];
    for (const item of routes) {
      if (!Array.isArray(item) || item.length !== 3 || !finite(item[0], 0, 60) || !Array.isArray(item[1]) || item[1].length < 2 || item[1].length > 200) return null;
      const points: RoutePoint[] = [];
      for (const point of item[1]) {
        if (!Array.isArray(point) || point.length !== 3 || !Number.isInteger(point[0]) || !Number.isInteger(point[1])) return null;
        if (!finite(point[0], -100000, 100000) || !finite(point[1], -100000, 100000) || !finite(point[2], 0, 30)) return null;
        points.push({ x: point[0] * 10, y: point[1] * 10, hold: point[2] });
      }
      if (item[2] !== null && !string(item[2], 100)) return null;
      decodedRoutes.push({ route: { leave: item[0], points }, ...(item[2] ? { label: item[2] } : {}) });
    }
    if (!Array.isArray(smokes) || smokes.length > 20) return null;
    const decodedSmokes: SharedPlan["smokes"] = [];
    for (const smoke of smokes) {
      if (!Array.isArray(smoke) || smoke.length !== 4 || !Number.isInteger(smoke[0]) || !Number.isInteger(smoke[1])) return null;
      if (!finite(smoke[0], -100000, 100000) || !finite(smoke[1], -100000, 100000) || !Number.isInteger(smoke[2]) || !Number.isInteger(smoke[3])) return null;
      if (!finite(smoke[2], -400, 480) || !finite(smoke[3], -400, 480) || smoke[3] < smoke[2]) return null;
      decodedSmokes.push({ x: smoke[0] * 10, y: smoke[1] * 10, t0: smoke[2] / 4, t1: smoke[3] / 4 });
    }
    const filters = readFilters(filtersValue);
    if (!filters || !Number.isInteger(active) || active < 0 || active >= routes.length) return null;
    return { map, teamId, routes: decodedRoutes, smokes: decodedSmokes, filters, active };
  } catch {
    return null;
  }
}

/** A link with a plan in it, whether or not the plan can be read. */
export const hasPlanLink = (hash: string) => /[?&]p=/.test(hash);

/**
 * Apply a validated plan; if its team is absent, use this map's first available team.
 * "broken" means the plan couldn't be placed on the map and the Lab keeps its usual plan.
 */
export async function restorePlan(store: LabStore, shared: SharedPlan): Promise<"ok" | "missingTeam" | "broken"> {
  try {
    await store.open(shared.map, shared.teamId, 0);
    if (!store.map) return "broken";
    let missingTeam = !store.map.teams.some((team) => team.id === shared.teamId);
    if (missingTeam || !store.team || store.error) {
      const first = store.map.teams[0];
      if (!first) return "broken";
      await store.open(shared.map, first.id, 0);
      missingTeam = true;
    }
    if (!store.map || !store.team || !store.walker) return "broken";

    const { x0, y0, nx, ny, fine } = store.map.grid;
    const inside = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + nx * fine && y < y0 + ny * fine;
    const routePlans = shared.routes.map(({ route, label }) => {
      const points = route.points.map((point) => {
        if (!inside(point.x, point.y)) throw new Error("route outside map");
        const [x, y] = store.walker!.snap(point.x, point.y);
        if (!store.walker!.walkable(x, y)) throw new Error("route point is not on the map");
        return { ...point, x, y };
      });
      return { ...store.makePlan({ ...route, points }), ...(label ? { label } : {}) };
    });
    const smokes = shared.smokes.map((smoke, i) => {
      if (!inside(smoke.x, smoke.y)) throw new Error("smoke outside map");
      const [x, y] = store.walker!.snap(smoke.x, smoke.y);
      if (!store.walker!.walkable(x, y)) throw new Error("smoke is not on the map");
      return { ...smoke, x, y, id: `s${i}`, r: SMOKE_RADIUS };
    });

    store.resetRun();
    store.plans = routePlans;
    store.active = shared.active;
    store.presetId = null;
    store.originTitle = "";
    store.wayTitle = "";
    store.smokes = smokes;
    store.selectedPoint = -1;
    store.selectedSmoke = -1;
    store.setFilters(shared.filters);
    return missingTeam ? "missingTeam" : "ok";
  } catch {
    return "broken";
  }
}