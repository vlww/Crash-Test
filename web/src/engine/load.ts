import type { MapData, MapJson, TeamData } from "./types";
import { floorIndex } from "./route";

export const DATA_ROOT = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL
  ? `${(import.meta as { env: { BASE_URL: string } }).env.BASE_URL}data`
  : "/data";

declare const __DATA_VERSION__: string;
declare const __DATA_PACKED__: boolean;
/**
 * The build's data version (a hash of its data files), added to every data URL so the files can be
 * cached for a year without going stale: new data, new URLs. Empty on the dev server.
 */
const VERSION = typeof __DATA_VERSION__ === "string" && __DATA_VERSION__ ? `?v=${__DATA_VERSION__}` : "";
/** The build ships every .bin file gzipped (vis.bin.gz); the dev server serves them as they are. */
const PACKED = typeof __DATA_PACKED__ === "boolean" && __DATA_PACKED__;

/** A data file's URL, with the build's version. */
export const dataUrl = (path: string) => `${DATA_ROOT}/${path}${VERSION}`;
const versioned = (url: string) => (VERSION && url.startsWith(`${DATA_ROOT}/`) && !url.includes("?") ? url + VERSION : url);

/**
 * A packed .bin arrives gzipped and is unpacked here. If the host already unpacked it on the way
 * (it served the .gz with Content-Encoding: gzip), the bytes no longer start with gzip's magic
 * number and are used as they are; if unpacking fails, too.
 */
async function unpack(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b.length < 2 || b[0] !== 0x1f || b[1] !== 0x8b || typeof DecompressionStream === "undefined") return buf;
  try {
    return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  } catch {
    return buf;
  }
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Unpack little-endian-within-byte bits into one byte per cell. */
export function unpackBits(b64: string, n: number): Uint8Array {
  const bytes = b64ToBytes(b64);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (bytes[i >> 3] >> (i & 7)) & 1;
  return out;
}

export function decodeMap(j: MapJson, visBuf: ArrayBuffer): MapData {
  const { nx, ny, cnx, cny } = j.grid;
  const nb = b64ToBytes(j.nearest);
  const nearestCell = new Int16Array(nb.buffer, nb.byteOffset, nb.byteLength / 2).slice();
  const words = Math.ceil(j.cells / 32);
  const vis = new Uint32Array(visBuf);
  if (vis.length !== j.cells * words) throw new Error(`vis size ${vis.length} != ${j.cells * words}`);
  const { fine, coarse, nearest, ...rest } = j;
  void nearest;
  return {
    ...rest,
    fineMask: unpackBits(fine, nx * ny),
    coarseMask: unpackBits(coarse, cnx * cny),
    nearestCell,
    words,
    vis,
  };
}

const mapCache = new Map<string, Promise<MapData>>();
/** A map already loaded (by the Lab), shared with the other pages. */
export function rememberMap(name: string, map: MapData) {
  if (!mapCache.has(name)) mapCache.set(name, Promise.resolve(map));
}

/** Run when the browser is idle (after the first screen), or soon if it can't tell. */
export function whenIdle(fn: () => void) {
  const w = globalThis as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 4000 });
  else setTimeout(fn, 1200);
}

/** Fetch data files quietly into the browser's cache, at low priority, for a page that may come next. */
export function prefetch(paths: string[]) {
  for (const p of paths) fetch(dataUrl(p), { priority: "low" } as RequestInit).catch(() => undefined);
}

/** Why the data didn't load: not built (or not on this site), or the connection failed. */
export class DataError extends Error {
  constructor(
    public kind: "missing" | "network",
    what: string,
  ) {
    super(`${kind === "missing" ? "missing" : "couldn't fetch"} ${what}`);
  }
}

/** fetch with the two ways data can fail told apart; a page served instead of a file counts as missing. */
async function get(url: string): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(versioned(url));
  } catch {
    throw new DataError("network", url);
  }
  if (!r.ok || (r.headers.get("content-type") ?? "").includes("text/html")) throw new DataError("missing", url);
  return r;
}
export const getJson = <T,>(url: string) => get(url).then((r) => r.json() as Promise<T>);
/** A binary data file: in a build, its gzipped copy (.bin.gz), unpacked. */
export const getBytes = (url: string) =>
  PACKED && url.endsWith(".bin")
    ? get(`${url}.gz`)
        .then((r) => r.arrayBuffer())
        .then(unpack)
    : get(url).then((r) => r.arrayBuffer());

/** loadMap, fetched once per map (a failed load is forgotten, so it can be retried). */
export function loadMapCached(name: string): Promise<MapData> {
  let p = mapCache.get(name);
  if (!p) {
    p = loadMap(name);
    mapCache.set(name, p);
    p.catch(() => mapCache.delete(name));
  }
  return p;
}

const outlineCache = new Map<string, Promise<MapJson>>();
/** Only a map's map.json (its outline, for a thumbnail): the sightlines load when the map is picked. */
export function loadMapJsonCached(name: string): Promise<MapJson> {
  let p = outlineCache.get(name);
  if (!p) {
    p = getJson<MapJson>(`${DATA_ROOT}/${name}/map.json`);
    outlineCache.set(name, p);
    p.catch(() => outlineCache.delete(name));
  }
  return p;
}

export async function loadMap(name: string, root = DATA_ROOT): Promise<MapData> {
  const [j, v] = await Promise.all([getJson<MapJson>(`${root}/${name}/map.json`), getBytes(`${root}/${name}/vis.bin`)]);
  return decodeMap(j, v);
}

export function decodeTeam(map: MapData, meta: { team: string; rounds: TeamData["rounds"] }, buf: ArrayBuffer): TeamData {
  const n = map.track.n;
  const tracks = new Int16Array(buf);
  const R = meta.rounds.length;
  if (tracks.length !== R * 10 * n * 2) throw new Error(`team ${meta.team}: track size mismatch`);
  const defCells = new Int16Array(R * 5 * n).fill(-1);
  const { x0, y0, cell, cnx, cny } = map.grid;
  const unknown = map.track.unknown;
  const dead = map.track.dead;
  fixTracks(map, tracks, R, n);
  for (let r = 0; r < R; r++) {
    for (let d = 0; d < 5; d++) {
      const base = ((r * 10 + d) * n) * 2;
      const out = (r * 5 + d) * n;
      for (let s = 0; s < n; s++) {
        const xv = tracks[base + s * 2];
        if (xv === unknown || xv === dead) continue;
        const yv = tracks[base + s * 2 + 1];
        defCells[out + s] = cellAt(map, x0 + xv * 10, y0 + yv * 10, cell, cnx, cny);
      }
    }
  }
  const lostAt = lostTrackTimes(tracks, R, n, map.track.step, unknown, dead);
  return { team: meta.team, rounds: meta.rounds, tracks, n, step: map.track.step, defCells, lostAt };
}

/**
 * The 0.5 s tracks fill the gaps between GRID's samples with straight lines, which can cut
 * through a wall. Every position off the drawn floor moves to the nearest floor within 2 m (most
 * are players hugging a wall); farther than that it was never a real position, so it becomes
 * unknown. Returns how many positions moved and how many were dropped.
 */
export function fixTracks(map: MapData, tracks: Int16Array, R: number, n: number): { moved: number; dropped: number } {
  const { nx, ny, x0, y0, fine } = map.grid;
  const { floor, near } = floorIndex(map);
  const unknown = map.track.unknown;
  const dead = map.track.dead;
  let moved = 0;
  let dropped = 0;
  for (let k = 0; k < R * 10 * n; k++) {
    const xv = tracks[2 * k];
    if (xv === unknown || xv === dead) continue;
    const x = x0 + xv * 10;
    const y = y0 + tracks[2 * k + 1] * 10;
    const i = Math.floor((x - x0) / fine);
    const j = Math.floor((y - y0) / fine);
    const c = i >= 0 && j >= 0 && i < nx && j < ny ? i * ny + j : -1;
    if (c >= 0 && floor[c]) continue;
    const to = c >= 0 ? near[c] : -1;
    if (to < 0) {
      tracks[2 * k] = unknown;
      tracks[2 * k + 1] = unknown;
      dropped++;
      continue;
    }
    const a = Math.floor(to / ny);
    tracks[2 * k] = Math.round(((a + 0.5) * fine) / 10);
    tracks[2 * k + 1] = Math.round(((to - a * ny + 0.5) * fine) / 10);
    moved++;
  }
  return { moved, dropped };
}

/** A defender with no position for this many track steps (4 s beyond the 4 s window: a 12 s gap) is lost. */
export const LOST_RUN = 8;

/**
 * When each round loses track of a defender: the start of the first run of LOST_RUN or more
 * unknown samples for a defender who isn't dead. After that we can't tell whether they'd see you.
 */
export function lostTrackTimes(tracks: Int16Array, R: number, n: number, step: number, unknown: number, dead: number, minRun = LOST_RUN): Float32Array {
  const out = new Float32Array(R).fill(Infinity);
  for (let r = 0; r < R; r++) {
    for (let d = 0; d < 5; d++) {
      const base = (r * 10 + d) * n * 2;
      let run = 0;
      for (let s = 0; s < n; s++) {
        const v = tracks[base + s * 2];
        if (v === dead) break;
        if (v === unknown) {
          run++;
          if (run === minRun) {
            const t = (s - minRun + 1) * step;
            if (t < out[r]) out[r] = t;
            break;
          }
        } else run = 0;
      }
    }
  }
  return out;
}

export function cellAt(map: MapData, x: number, y: number, cell = map.grid.cell, cnx = map.grid.cnx, cny = map.grid.cny): number {
  const i = Math.floor((x - map.grid.x0) / cell);
  const j = Math.floor((y - map.grid.y0) / cell);
  if (i < 0 || j < 0 || i >= cnx || j >= cny) return -1;
  return map.nearestCell[i * cny + j];
}

export async function loadTeam(map: MapData, teamId: string, root = DATA_ROOT): Promise<TeamData> {
  const [meta, buf] = await Promise.all([getJson<{ team: string; rounds: TeamData["rounds"] }>(`${root}/${map.map}/teams/${teamId}.json`), getBytes(`${root}/${map.map}/teams/${teamId}.bin`)]);
  return decodeTeam(map, meta, buf);
}

/** Each standard route's league average per team (the team's period, the team left out), from the league test. */
export interface LeagueRoutes {
  /** how strongly a team's difference is pulled toward the league average: w = n / (n + k) */
  k: { distance: number | "none"; places: number | "none" };
  /** whether each comparison passed the test in docs/methodology.md */
  pass: { distance: boolean; places: boolean };
  routes: Record<string, { title: string; teams: Record<string, { n: number; league: number; leagueRounds: number; places: Record<string, number> }> }>;
}

/** The league test's output for a map, or null when it hasn't been run (the Lab then shows no league line). */
export function loadLeagueRoutes(map: string, root = DATA_ROOT): Promise<LeagueRoutes | null> {
  return getJson<LeagueRoutes>(`${root}/${map}/league-routes.json`).catch(() => null);
}

/**
 * A sample of league rounds for routes you draw: defenders only on disk, expanded here to the usual
 * ten-player layout with the attackers unknown. Null when it isn't there.
 */
export async function loadLeagueSample(map: MapData, root = DATA_ROOT): Promise<(TeamData & { of: number; teams: number }) | null> {
  try {
    const [meta, buf] = await Promise.all([
      getJson<{ rounds: { end: number }[]; of: number; teams: number }>(`${root}/${map.map}/league-sample.json`),
      getBytes(`${root}/${map.map}/league-sample.bin`),
    ]);
    const n = map.track.n;
    const R = meta.rounds.length;
    const five = new Int16Array(buf);
    if (five.length !== R * 5 * n * 2) return null;
    const ten = new Int16Array(R * 10 * n * 2).fill(map.track.unknown);
    for (let r = 0; r < R; r++) ten.set(five.subarray(r * 5 * n * 2, (r + 1) * 5 * n * 2), r * 10 * n * 2);
    const team = decodeTeam(map, { team: "league", rounds: meta.rounds as unknown as TeamData["rounds"] }, ten.buffer);
    return { ...team, of: meta.of, teams: meta.teams };
  } catch {
    return null;
  }
}
