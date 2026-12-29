import type { MapData, Route } from "./types";

export const STEP = 0.25; // seconds per simulation step
export const RUN_SPEED = 540; // cm/s, running with a rifle
export const MAX_T = 100; // a round's action phase

const SQ2 = Math.SQRT2;

/** Fine-grid helpers: walkable lookup, snapping, A*, and string pulling. */
export class Walker {
  readonly nx: number;
  readonly ny: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly f: number;
  private readonly mask: Uint8Array;
  private g: Float64Array;
  private prev: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private gen = 1;
  private cache = new Map<string, Float64Array>();
  /** fine cells to the nearest non-walkable cell (capped), so paths can keep off walls */
  private clearance: Uint8Array;

  constructor(map: MapData) {
    this.nx = map.grid.nx;
    this.ny = map.grid.ny;
    this.x0 = map.grid.x0;
    this.y0 = map.grid.y0;
    this.f = map.grid.fine;
    // route only where the floor is walkable AND drawn as floor, so routes never cross a drawn wall
    this.mask = drawnFloor(map);
    const n = this.nx * this.ny;
    this.g = new Float64Array(n);
    this.prev = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.clearance = clearanceMap(this.mask, this.nx, this.ny, 6);
  }

  /** Fine cells of room a straightened segment keeps from the walls (2 = about a metre), so a drawn route never touches one. */
  room = 2;

  /** True if (x, y) is walkable and at least `cells` fine cells from any wall. */
  roomy(x: number, y: number, cells = 1): boolean {
    const i = Math.floor((x - this.x0) / this.f);
    const j = Math.floor((y - this.y0) / this.f);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return false;
    return this.clearance[i * this.ny + j] > cells;
  }

  walkable(x: number, y: number): boolean {
    const i = Math.floor((x - this.x0) / this.f);
    const j = Math.floor((y - this.y0) / this.f);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return false;
    return this.mask[i * this.ny + j] === 1;
  }

  /** Nearest walkable fine-cell centre to (x, y), searching outward in rings. */
  snap(x: number, y: number): [number, number] {
    const ci = Math.floor((x - this.x0) / this.f);
    const cj = Math.floor((y - this.y0) / this.f);
    if (this.inMask(ci, cj)) return [x, y];
    for (let r = 1; r < 60; r++) {
      let best = -1;
      let bd = Infinity;
      for (let di = -r; di <= r; di++) {
        for (let dj = -r; dj <= r; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di;
          const j = cj + dj;
          if (!this.inMask(i, j)) continue;
          const d = di * di + dj * dj;
          if (d < bd) {
            bd = d;
            best = i * this.ny + j;
          }
        }
      }
      if (best >= 0) return this.center(best);
    }
    return [x, y];
  }

  /** Move a point that hugs a wall up to `maxCells` fine cells into open floor (unchanged if none). */
  roomySnap(x: number, y: number, maxCells = 2): [number, number] {
    if (this.roomy(x, y, 1)) return [x, y];
    const ci = Math.floor((x - this.x0) / this.f);
    const cj = Math.floor((y - this.y0) / this.f);
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let di = -maxCells; di <= maxCells; di++)
      for (let dj = -maxCells; dj <= maxCells; dj++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= this.nx || j >= this.ny || this.clearance[i * this.ny + j] <= 1) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = this.center(i * this.ny + j);
        }
      }
    return best ?? [x, y];
  }

  private inMask(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.nx && j < this.ny && this.mask[i * this.ny + j] === 1;
  }

  private center(idx: number): [number, number] {
    const i = Math.floor(idx / this.ny);
    const j = idx - i * this.ny;
    return [this.x0 + (i + 0.5) * this.f, this.y0 + (j + 0.5) * this.f];
  }

  /**
   * True if the straight segment stays on walkable ground with room to spare (sampled every 20 cm).
   * The ends may sit close to a wall; the middle must keep at least one fine cell of clearance,
   * so a straightened route never cuts a corner the map draws as a wall.
   */
  clear(ax: number, ay: number, bx: number, by: number): boolean {
    const L = Math.hypot(bx - ax, by - ay);
    const m = Math.max(2, Math.floor(L / 20) + 1);
    for (let k = 0; k < m; k++) {
      const t = k / (m - 1);
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const nearEnd = t * L < 60 || (1 - t) * L < 60;
      if (nearEnd ? !this.walkable(x, y) : !this.roomy(x, y, this.room)) return false;
    }
    return true;
  }

  /** Walkable polyline from a to b (both snapped), as [x0,y0,x1,y1,...]. Cached by endpoints. */
  path(ax: number, ay: number, bx: number, by: number): Float64Array {
    const key = `${Math.round(ax)},${Math.round(ay)},${Math.round(bx)},${Math.round(by)}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    let out: Float64Array;
    if (this.clear(ax, ay, bx, by)) {
      out = new Float64Array([ax, ay, bx, by]);
    } else {
      const cells = this.astar(ax, ay, bx, by);
      if (!cells) {
        out = new Float64Array([ax, ay, bx, by]);
      } else {
        const pts: number[] = [ax, ay];
        for (let k = 1; k < cells.length - 1; k++) {
          const [cx, cy] = this.center(cells[k]);
          pts.push(cx, cy);
        }
        pts.push(bx, by);
        out = this.pull(pts);
      }
    }
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(key, out);
    return out;
  }

  private pull(pts: number[]): Float64Array {
    const n = pts.length / 2;
    if (n <= 2) return new Float64Array(pts);
    const out: number[] = [pts[0], pts[1]];
    let i = 0;
    while (i < n - 1) {
      let j = n - 1;
      while (j > i + 1 && !this.clear(pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1])) j--;
      out.push(pts[2 * j], pts[2 * j + 1]);
      i = j;
    }
    return new Float64Array(out);
  }

  private astar(ax: number, ay: number, bx: number, by: number): number[] | null {
    const { nx, ny, mask } = this;
    const ai = Math.floor((ax - this.x0) / this.f);
    const aj = Math.floor((ay - this.y0) / this.f);
    const bi = Math.floor((bx - this.x0) / this.f);
    const bj = Math.floor((by - this.y0) / this.f);
    if (!this.inMask(ai, aj) || !this.inMask(bi, bj)) return null;
    const start = ai * ny + aj;
    const goal = bi * ny + bj;
    const gen = ++this.gen;
    const heap = new MinHeap();
    this.g[start] = 0;
    this.stamp[start] = gen;
    this.prev[start] = -1;
    heap.push(start, octile(ai, aj, bi, bj));
    while (heap.size) {
      const cur = heap.pop();
      if (cur === goal) {
        const out: number[] = [];
        let c = cur;
        while (c !== -1) {
          out.push(c);
          c = this.prev[c];
        }
        return out.reverse();
      }
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      const ci = Math.floor(cur / ny);
      const cj = cur - ci * ny;
      const gc = this.g[cur];
      for (let k = 0; k < 8; k++) {
        const di = DI[k];
        const dj = DJ[k];
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        const nIdx = ni * ny + nj;
        if (!mask[nIdx]) continue;
        if (di && dj && (!mask[(ci + di) * ny + cj] || !mask[ci * ny + cj + dj])) continue;
        const room = this.clearance[nIdx];
        const ng = gc + (di && dj ? SQ2 : 1) * (room <= 1 ? 2.2 : room === 2 ? 1.4 : 1);
        if (this.stamp[nIdx] !== gen || ng < this.g[nIdx]) {
          this.stamp[nIdx] = gen;
          this.g[nIdx] = ng;
          this.prev[nIdx] = cur;
          heap.push(nIdx, ng + octile(ni, nj, bi, bj));
        }
      }
    }
    return null;
  }
}

const floors = new WeakMap<MapData, { floor: Uint8Array; near: Int32Array }>();

/**
 * The drawn floor, and for every cell within `reach` fine cells of it the nearest floor cell
 * (-1 farther away). Cached per map.
 */
export function floorIndex(map: MapData, reach = 4): { floor: Uint8Array; near: Int32Array } {
  const hit = floors.get(map);
  if (hit) return hit;
  const { nx, ny } = map.grid;
  const floor = drawnFloor(map);
  const near = new Int32Array(nx * ny).fill(-1);
  const dist = new Uint8Array(nx * ny).fill(255);
  let frontier: number[] = [];
  for (let c = 0; c < nx * ny; c++)
    if (floor[c]) {
      near[c] = c;
      dist[c] = 0;
      frontier.push(c);
    }
  for (let d = 1; d <= reach && frontier.length; d++) {
    const next: number[] = [];
    for (const c of frontier) {
      const i = Math.floor(c / ny);
      const j = c - i * ny;
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          const a = i + di;
          const b = j + dj;
          if ((!di && !dj) || a < 0 || b < 0 || a >= nx || b >= ny) continue;
          const cc = a * ny + b;
          if (dist[cc] <= d) continue;
          dist[cc] = d;
          near[cc] = near[c];
          next.push(cc);
        }
    }
    frontier = next;
  }
  const out = { floor, near };
  floors.set(map, out);
  return out;
}

/** (x, y) if it is on the drawn floor, else the nearest floor cell centre within 2 m, else null. */
export function onFloor(map: MapData, x: number, y: number): [number, number] | null {
  const { nx, ny, x0, y0, fine } = map.grid;
  const i = Math.floor((x - x0) / fine);
  const j = Math.floor((y - y0) / fine);
  if (i < 0 || j < 0 || i >= nx || j >= ny) return null;
  const { floor, near } = floorIndex(map);
  const c = i * ny + j;
  if (floor[c]) return [x, y];
  const n = near[c];
  if (n < 0) return null;
  const a = Math.floor(n / ny);
  return [x0 + (a + 0.5) * fine, y0 + (n - a * ny + 0.5) * fine];
}

/**
 * Where to draw a mark for a recorded position: the nearest point within `reach` cm whose whole
 * neighbourhood (`clear` cm each way) is drawn floor, so the mark sits inside the island rather
 * than on its edge. Null when there is none: the position wasn't really on the map.
 */
export function markAt(map: MapData, x: number, y: number, reach = 400, clear = 100): [number, number] | null {
  const { nx, ny, x0, y0, fine } = map.grid;
  const { floor } = floorIndex(map);
  const ci = Math.floor((x - x0) / fine);
  const cj = Math.floor((y - y0) / fine);
  const k = Math.max(1, Math.round(clear / fine));
  const inside = (i: number, j: number) => {
    if (i - k < 0 || j - k < 0 || i + k >= nx || j + k >= ny) return false;
    for (let a = i - k; a <= i + k; a++) for (let b = j - k; b <= j + k; b++) if (!floor[a * ny + b]) return false;
    return true;
  };
  if (inside(ci, cj)) return [x, y];
  const R = Math.ceil(reach / fine);
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (let di = -R; di <= R; di++)
    for (let dj = -R; dj <= R; dj++) {
      const d = di * di + dj * dj;
      if (d >= bd || d > R * R || !inside(ci + di, cj + dj)) continue;
      bd = d;
      best = [x0 + (ci + di + 0.5) * fine, y0 + (cj + dj + 0.5) * fine];
    }
  return best;
}

/** Like onFloor, but searches as far as needed: for markers that sum up many positions. */
export function nearestFloor(map: MapData, x: number, y: number): [number, number] {
  const p = onFloor(map, x, y);
  if (p) return p;
  const { nx, ny, x0, y0, fine } = map.grid;
  const { floor } = floorIndex(map);
  const ci = Math.floor((x - x0) / fine);
  const cj = Math.floor((y - y0) / fine);
  for (let r = 1; r < 200; r++) {
    let best = -1;
    let bd = Infinity;
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const a = ci + di;
        const b = cj + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny || !floor[a * ny + b]) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = a * ny + b;
        }
      }
    if (best >= 0) {
      const a = Math.floor(best / ny);
      return [x0 + (a + 0.5) * fine, y0 + (best - a * ny + 0.5) * fine];
    }
  }
  return [x, y];
}

/** Fine cells that are walkable and inside the drawn island (outer rings minus wall blocks), even-odd scanline. */
export function drawnFloor(map: MapData): Uint8Array {
  const { nx, ny, x0, y0, fine } = map.grid;
  const out = new Uint8Array(nx * ny);
  const edges: number[] = [];
  for (const ring of map.outline) {
    for (let k = 0; k < ring.length; k++) {
      const [ax, ay] = ring[k];
      const [bx, by] = ring[(k + 1) % ring.length];
      edges.push(ax, ay, bx, by);
    }
  }
  const ys: number[] = [];
  for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * fine;
    ys.length = 0;
    for (let e = 0; e < edges.length; e += 4) {
      const ax = edges[e];
      const bx = edges[e + 2];
      if ((ax <= x) === (bx <= x)) continue;
      const ay = edges[e + 1];
      const by = edges[e + 3];
      ys.push(ay + ((x - ax) * (by - ay)) / (bx - ax));
    }
    ys.sort((a, b) => a - b);
    for (let q = 0; q + 1 < ys.length; q += 2) {
      const j0 = Math.max(0, Math.ceil((ys[q] - y0) / fine - 0.5));
      const j1 = Math.min(ny - 1, Math.floor((ys[q + 1] - y0) / fine - 0.5));
      for (let j = j0; j <= j1; j++) out[i * ny + j] = map.fineMask[i * ny + j];
    }
  }
  return out;
}

/** Chamfer distance (in cells, capped) from each walkable cell to the nearest non-walkable one. */
function clearanceMap(mask: Uint8Array, nx: number, ny: number, cap: number): Uint8Array {
  const d = new Uint8Array(nx * ny);
  for (let k = 0; k < d.length; k++) d[k] = mask[k] ? cap : 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const k = i * ny + j;
      if (!d[k]) continue;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - ny] + 1);
      if (j > 0) v = Math.min(v, d[k - 1] + 1);
      if (i === 0 || j === 0) v = Math.min(v, 1);
      d[k] = v;
    }
  for (let i = nx - 1; i >= 0; i--)
    for (let j = ny - 1; j >= 0; j--) {
      const k = i * ny + j;
      if (!d[k]) continue;
      let v = d[k];
      if (i < nx - 1) v = Math.min(v, d[k + ny] + 1);
      if (j < ny - 1) v = Math.min(v, d[k + 1] + 1);
      if (i === nx - 1 || j === ny - 1) v = Math.min(v, 1);
      d[k] = v;
    }
  return d;
}

const DI = [1, -1, 0, 0, 1, 1, -1, -1];
const DJ = [0, 0, 1, -1, 1, -1, 1, -1];

function octile(ai: number, aj: number, bi: number, bj: number): number {
  const dx = Math.abs(ai - bi);
  const dy = Math.abs(aj - bj);
  return dx + dy + (SQ2 - 2) * Math.min(dx, dy);
}

class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, key: number) {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lastKey) break;
        ids[i] = ids[c];
        keys[i] = keys[c];
        i = c;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

/** The full walkable polyline of a route, plus the vertex index where each waypoint sits. */
export interface BuiltPath {
  xy: Float64Array; // x0,y0,x1,y1...
  at: number[]; // index (in points) of each waypoint in xy
  length: number;
}

export function buildPath(w: Walker, route: Route): BuiltPath {
  const pts = route.points.map((p) => {
    const [sx, sy] = w.walkable(p.x, p.y) ? [p.x, p.y] : w.snap(p.x, p.y);
    const [x, y] = w.roomySnap(sx, sy);
    return { ...p, x, y };
  });
  const xy: number[] = [];
  const at: number[] = [];
  let length = 0;
  for (let k = 0; k < pts.length; k++) {
    if (k === 0) {
      xy.push(pts[0].x, pts[0].y);
      at.push(0);
      continue;
    }
    const seg = w.path(pts[k - 1].x, pts[k - 1].y, pts[k].x, pts[k].y);
    for (let q = 2; q < seg.length; q += 2) {
      const lx = xy[xy.length - 2];
      const ly = xy[xy.length - 1];
      length += Math.hypot(seg[q] - lx, seg[q + 1] - ly);
      xy.push(seg[q], seg[q + 1]);
    }
    at.push(xy.length / 2 - 1);
  }
  return { xy: new Float64Array(xy), at, length };
}

/** Attacker position every STEP seconds: leave, then run along the path, holding at waypoints. */
export interface Timed {
  pos: Float32Array; // x,y per step
  steps: number;
  arrive: number[]; // time the attacker reaches each waypoint
  end: number; // seconds when the route finishes (after the last hold)
}

export function timeRoute(path: BuiltPath, route: Route, speed = RUN_SPEED, maxT = MAX_T): Timed {
  // Build (time, x, y) keyframes.
  const kt: number[] = [0];
  const kx: number[] = [path.xy[0]];
  const ky: number[] = [path.xy[1]];
  let t = Math.max(0, route.leave);
  kt.push(t);
  kx.push(path.xy[0]);
  ky.push(path.xy[1]);
  const arrive: number[] = [t];
  let wp = 1;
  const nPts = path.xy.length / 2;
  for (let v = 1; v < nPts; v++) {
    const d = Math.hypot(path.xy[2 * v] - path.xy[2 * v - 2], path.xy[2 * v + 1] - path.xy[2 * v - 1]);
    t += d / speed;
    kt.push(t);
    kx.push(path.xy[2 * v]);
    ky.push(path.xy[2 * v + 1]);
    while (wp < path.at.length && path.at[wp] === v) {
      arrive.push(t);
      const h = route.points[wp].hold;
      if (h > 0) {
        t += h;
        kt.push(t);
        kx.push(path.xy[2 * v]);
        ky.push(path.xy[2 * v + 1]);
      }
      wp++;
    }
  }
  const end = Math.min(t, maxT);
  const steps = Math.floor(end / STEP) + 1;
  const pos = new Float32Array(steps * 2);
  let q = 0;
  for (let k = 0; k < steps; k++) {
    const tk = k * STEP;
    while (q < kt.length - 2 && kt[q + 1] <= tk) q++;
    const t0 = kt[q];
    const t1 = kt[q + 1] ?? t0;
    const f = t1 > t0 ? Math.min(1, Math.max(0, (tk - t0) / (t1 - t0))) : 1;
    pos[2 * k] = kx[q] + ((kx[q + 1] ?? kx[q]) - kx[q]) * f;
    pos[2 * k + 1] = ky[q] + ((ky[q + 1] ?? ky[q]) - ky[q]) * f;
  }
  return { pos, steps, arrive, end };
}
