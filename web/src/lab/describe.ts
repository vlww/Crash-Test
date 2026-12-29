import { nearestCallout } from "./danger";
import type { MapData, Route, Smoke } from "../engine/types";

/** Callout names visited along a polyline, in order, without repeats. */
export function regionsAlong(map: MapData, xy: Float64Array, every = 150): string[] {
  const out: string[] = [];
  const push = (x: number, y: number) => {
    const c = nearestCallout(map, x, y);
    const name = c.super === "Attacker Side" ? "spawn" : c.name;
    if (out[out.length - 1] !== name) out.push(name);
  };
  push(xy[0], xy[1]);
  for (let k = 2; k < xy.length; k += 2) {
    const ax = xy[k - 2];
    const ay = xy[k - 1];
    const L = Math.hypot(xy[k] - ax, xy[k + 1] - ay);
    const n = Math.max(1, Math.ceil(L / every));
    for (let i = 1; i <= n; i++) push(ax + ((xy[k] - ax) * i) / n, ay + ((xy[k + 1] - ay) * i) / n);
  }
  // drop one-off blips between two equal names
  return out.filter((n, i) => !(i > 0 && i < out.length - 1 && out[i - 1] === out[i + 1] && n !== out[i - 1]));
}

function farthest(a: Float64Array, b: Float64Array): { d: number; x: number; y: number } {
  let best = { d: 0, x: b[0], y: b[1] };
  for (let i = 0; i < b.length; i += 2) {
    let dm = Infinity;
    for (let j = 2; j < a.length; j += 2) {
      const d = segDist(b[i], b[i + 1], a[j - 2], a[j - 1], a[j], a[j + 1]);
      if (d < dm) dm = d;
    }
    if (dm > best.d) best = { d: dm, x: b[i], y: b[i + 1] };
  }
  return best;
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}

/** What changed between two plans, in plain words. */
export function describeChange(map: MapData, a: Route, axy: Float64Array, b: Route, bxy: Float64Array, smokes: Smoke[] = [], max = 4): string[] {
  const out: string[] = [];
  // smokes in time order; two at the same place and second read as one line
  const lines = smokes
    .filter((q) => q.id.startsWith("auto"))
    .sort((p, q) => p.t0 - q.t0)
    .map((q) => `${nearestCallout(map, q.x, q.y).name} ${Math.round(q.t0)} s in`);
  const added = [...new Set(lines)].map((l) => (lines.filter((x) => x === l).length > 1 ? `Two smokes ${l}` : `Smoke ${l}`));
  const dl = Math.round((b.leave - a.leave) * 2) / 2;
  if (Math.abs(dl) >= 2) out.push(dl > 0 ? `Leave ${fmt(dl)} later` : `Leave ${fmt(-dl)} sooner`);
  const ra = regionsAlong(map, axy);
  const rb = regionsAlong(map, bxy);
  const newOnes = rb.filter((r) => !ra.includes(r) && r !== "spawn");
  const dropped = ra.filter((r) => !rb.includes(r) && r !== "spawn");
  if (newOnes.length && dropped.length) out.push(`Go through ${list(newOnes)} instead of ${list(dropped)}`);
  else if (newOnes.length) out.push(`Pass through ${list(newOnes)}`);
  else if (dropped.length) out.push(`Skip ${list(dropped)}`);
  else {
    const f = farthest(axy, bxy);
    if (f.d > 220) out.push(`Go ${Math.round(f.d / 100)} m wider near ${nearestCallout(map, f.x, f.y).name}`);
  }
  // holds, added up per place
  const waits = new Map<string, number>();
  b.points.forEach((p) => {
    if (p.hold < 1) return;
    const match = a.points.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 120 && Math.abs(q.hold - p.hold) < 1);
    if (match) return;
    const at = nearestCallout(map, p.x, p.y).name;
    waits.set(at, (waits.get(at) ?? 0) + p.hold);
  });
  for (const [at, s] of waits) out.push(`Wait ${fmt(s)} at ${at}`);
  a.points.forEach((p) => {
    if (p.hold < 1) return;
    const still = b.points.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 120 && q.hold >= 1);
    if (!still) out.push(`Don't stop at ${nearestCallout(map, p.x, p.y).name}`);
  });
  if (!out.length && !added.length) out.push("No change: your plan was already the best variation found");
  return [...out.slice(0, max - Math.min(2, added.length)), ...added.slice(0, 2)];
}

/** Seconds into the round as 0:12. */
export function clock(t: number) {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function fmt(s: number) {
  const v = Math.round(s);
  return `${v} second${v === 1 ? "" : "s"}`;
}

function list(xs: string[]) {
  const u = [...new Set(xs)].slice(0, 3);
  return u.length <= 1 ? u.join("") : `${u.slice(0, -1).join(", ")} and ${u[u.length - 1]}`;
}

/** True when the smokes Improve added make up more than half of the gain (the same plan, on the same newer rounds). */
export function smokesDoMost(from: number, to: number, without: number): boolean {
  return to - from > 0 && to - without > (to - from) / 2;
}
