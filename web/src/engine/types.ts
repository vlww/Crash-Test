export interface GridInfo {
  x0: number;
  y0: number;
  fine: number;
  cell: number;
  nx: number;
  ny: number;
  cnx: number;
  cny: number;
}

export interface Site {
  letter: string;
  center: [number, number];
  hull: [number, number][];
  plants: number;
}

export interface Callout {
  name: string;
  super: string;
  region: string;
  x: number;
  y: number;
}

export interface RoutePoint {
  x: number;
  y: number;
  hold: number;
}

export interface Route {
  leave: number;
  points: RoutePoint[];
}

export interface Preset extends Route {
  id: string;
  title: string;
  path: string;
  site: string;
  count: number;
  medianArrive: number;
  source: string;
  sourcePlayer: string;
}

export interface TeamPreset {
  id: string;
  title: string;
  site: string;
  source: string;
  executes: number;
  routes: (Route & { agent: string })[];
}

export interface LibraryRoute extends Route {
  site: string;
  date: string;
  team: string;
  arrive: number;
}

export interface TeamInfo {
  id: string;
  name: string;
  rounds: number;
  games: number;
  first: string;
  last: string;
  events: string[];
  op: number;
}

export interface MapJson {
  map: string;
  built: string;
  grid: GridInfo;
  transform: { xMultiplier: number; yMultiplier: number; xScalarToAdd: number; yScalarToAdd: number };
  fine: string;
  coarse: string;
  cells: number;
  nearest: string;
  outline: [number, number][][];
  sites: Site[];
  siteCheck: Record<string, unknown>;
  callouts: Callout[];
  sight: { shots: number; threshold: number; density: number };
  presets: Preset[];
  teamPresets?: TeamPreset[];
  library: LibraryRoute[];
  teams: TeamInfo[];
  league: { defenseRounds: number; games: number; opRate: number; attackWin: number };
  track: { step: number; n: number; unknown: number; dead: number };
  cleaning: Record<string, number>;
}

export interface MapData extends Omit<MapJson, "fine" | "coarse" | "nearest"> {
  fineMask: Uint8Array; // nx*ny, index i*ny + j
  coarseMask: Uint8Array; // cnx*cny
  nearestCell: Int16Array; // cnx*cny -> walkable cell index or -1
  words: number;
  vis: Uint32Array; // cells * words
}

export interface RoundPlayer {
  id: string;
  name: string;
  agent: string;
  side: "d" | "a";
  op: boolean;
  death: number | null;
}

export interface RoundMeta {
  key: string;
  series: string;
  game: string;
  n: number;
  date: string;
  event: string;
  stage: string;
  patch: string;
  attack: string;
  attackName: string;
  defense: string;
  defenseName: string;
  win: "attacker" | "defender" | null;
  end: number;
  plant: [number, number, number, string | null] | null;
  defuse: number | null;
  op: boolean;
  players: RoundPlayer[]; // 5 defenders then 5 attackers
  kills: [number, number, number, number, number, number, number, string | null][];
}

export interface TeamData {
  team: string;
  rounds: RoundMeta[];
  tracks: Int16Array; // rounds * 10 players * n steps * 2
  n: number;
  step: number;
  /** walkable cell of each defender per track step, -1 if unknown or dead: rounds*5*n */
  defCells: Int16Array;
  /** seconds into each round when the data loses track of a defender (Infinity if never) */
  lostAt: Float32Array;
}

export interface Smoke {
  id: string;
  x: number;
  y: number;
  r: number;
  t0: number;
  t1: number;
}

/**
 * A defender's setup treated as an area (we only know where the player stood when they placed it):
 * in a round where it was placed, walking into the circle after it went up counts as being spotted.
 */
export interface TrapZone {
  id: string;
  label: string;
  x: number;
  y: number;
  r: number;
  /** per team round: when it went up (s from the round start, may be before 0), NaN if not placed */
  up: Float32Array;
}

export type Outcome = "crash" | "clean" | "short";

export interface RoundResult {
  outcome: Outcome;
  /** sim step index of first contact (crash) */
  step: number;
  /** defender index 0..4 that made contact, -1 if none */
  defender: number;
  /** which route (team mode) was caught, -1 if none */
  route: number;
  /** caught by a setup area (index into the traps) rather than a defender's sightline */
  trap?: number;
  /** for "short": the last step the round could still be checked (ended or lost track) */
  censor?: number;
}
