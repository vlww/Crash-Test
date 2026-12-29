import type { MapData } from "../engine/types";
import type { View } from "./view";

export interface IslandTheme {
  floor: string;
  floorEdge: string;
  blockTop: string;
  blockSide: string;
  cliffTop: string;
  cliffBottom: string;
  shadow: string;
  site: string;
  siteText: string;
  label: string;
}

export const ISLAND: IslandTheme = {
  floor: "#FFFDF8",
  floorEdge: "#E0D8C8",
  blockTop: "#8FA3CB",
  blockSide: "#556D9E",
  cliffTop: "#2F67C9",
  cliffBottom: "#173C86",
  shadow: "rgba(8, 28, 78, 0.28)",
  site: "rgba(255, 122, 69, 0.16)",
  siteText: "#E2552B",
  label: "rgba(26, 46, 92, 0.55)",
};

/** Ring classification: a ring nested inside an odd number of rings is a hole (a wall block). */
export function classifyRings(map: Pick<MapData, "outline">): { outer: number[]; holes: number[] } {
  const rings = map.outline;
  const outer: number[] = [];
  const holes: number[] = [];
  rings.forEach((ring, i) => {
    const [px, py] = ring[0];
    let depth = 0;
    rings.forEach((other, j) => {
      if (i !== j && pointInRing(px, py, other)) depth++;
    });
    (depth % 2 === 0 ? outer : holes).push(i);
  });
  return { outer, holes };
}

export function pointInRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Path through screen points with corners rounded by up to `radius` px. */
export function roundedRingPath(path: Path2D, pts: [number, number][], radius: number, dy = 0) {
  const n = pts.length;
  if (n < 3) return;
  const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[n - 1], pts[0]);
  path.moveTo(start[0], start[1] + dy);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    const m = mid(p, q);
    const prev = pts[(i - 1 + n) % n];
    const r = Math.min(radius, Math.hypot(p[0] - prev[0], p[1] - prev[1]) / 2, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2);
    path.arcTo(p[0], p[1] + dy, m[0], m[1] + dy, r);
  }
  path.closePath();
}

export function screenRing(view: View, ring: [number, number][]): [number, number][] {
  return ring.map(([x, y]) => view.toScreen(x, y));
}

export interface IslandLayer {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  floorPath: Path2D;
}

/** Draws the island once to an offscreen canvas (device pixels). */
export function drawIsland(map: MapData, view: View, w: number, h: number, dpr: number, theme = ISLAND): IslandLayer {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * dpr);
  canvas.height = Math.ceil(h * dpr);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  const { outer, holes } = classifyRings(map);
  const sc = view.scale; // px per cm
  const depth = Math.max(10, Math.min(26, 2400 * sc));
  const lift = Math.max(4, Math.min(10, 900 * sc));
  const corner = Math.max(2, 120 * sc);

  const outerPts = outer.map((i) => screenRing(view, map.outline[i]));
  const holePts = holes.map((i) => screenRing(view, map.outline[i]));

  const mk = (rings: [number, number][][], dy: number) => {
    const p = new Path2D();
    for (const r of rings) roundedRingPath(p, r, corner, dy);
    return p;
  };

  // soft shadow cast onto the clouds below
  ctx.save();
  ctx.filter = `blur(${Math.round(depth * 1.1)}px)`;
  ctx.fillStyle = theme.shadow;
  ctx.translate(depth * 0.6, depth * 2.6);
  ctx.fill(mk(outerPts, 0));
  ctx.restore();

  // cliff: stack the outline downward
  const grad = ctx.createLinearGradient(0, view.rect.y, 0, view.rect.y + view.rect.h + depth);
  grad.addColorStop(0, theme.cliffTop);
  grad.addColorStop(1, theme.cliffBottom);
  ctx.fillStyle = grad;
  for (let d = depth; d > 0; d -= 1) ctx.fill(mk(outerPts, d));
  // a slightly lighter lip just under the floor edge
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fill(mk(outerPts, 1.5));

  // floor (holes cut out)
  const floor = new Path2D();
  for (const r of outerPts) roundedRingPath(floor, r, corner);
  for (const r of holePts) roundedRingPath(floor, r, corner);
  ctx.fillStyle = theme.floor;
  ctx.fill(floor, "evenodd");

  // faint floor texture: a sparse dot grid, clipped to the floor
  ctx.save();
  ctx.clip(floor, "evenodd");
  ctx.fillStyle = "rgba(40, 70, 130, 0.055)";
  const step = Math.max(6, 300 * sc);
  for (let y = view.rect.y; y < view.rect.y + view.rect.h; y += step) {
    for (let x = view.rect.x; x < view.rect.x + view.rect.w; x += step) ctx.fillRect(x, y, 1.2, 1.2);
  }
  ctx.restore();

  // raised wall blocks inside the map
  ctx.fillStyle = theme.blockSide;
  for (const r of holePts) {
    const p = new Path2D();
    roundedRingPath(p, r, corner * 0.6);
    ctx.fill(p);
  }
  ctx.fillStyle = theme.blockTop;
  for (const r of holePts) {
    const p = new Path2D();
    roundedRingPath(p, r, corner * 0.6, -lift);
    ctx.fill(p);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 1;
  for (const r of holePts) {
    const p = new Path2D();
    roundedRingPath(p, r, corner * 0.6, -lift);
    ctx.stroke(p);
  }

  // crisp floor edge
  ctx.strokeStyle = theme.floorEdge;
  ctx.lineWidth = 1.2;
  for (const r of outerPts) {
    const p = new Path2D();
    roundedRingPath(p, r, corner);
    ctx.stroke(p);
  }

  // bomb sites
  for (const s of map.sites) {
    const pts = s.hull.map(([x, y]) => view.toScreen(x, y));
    const p = new Path2D();
    roundedRingPath(p, pts, corner * 2);
    ctx.save();
    ctx.clip(floor, "evenodd");
    ctx.fillStyle = theme.site;
    ctx.fill(p);
    // hatch
    ctx.clip(p);
    ctx.strokeStyle = "rgba(226, 85, 43, 0.22)";
    ctx.lineWidth = 1;
    const b = bbox(pts);
    for (let x = b.x0 - (b.y1 - b.y0); x < b.x1; x += 7) {
      ctx.beginPath();
      ctx.moveTo(x, b.y1);
      ctx.lineTo(x + (b.y1 - b.y0), b.y0);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(226, 85, 43, 0.65)";
    ctx.lineWidth = 1.3;
    ctx.stroke(p);
    ctx.restore();
  }
  return { canvas, floorPath: floor };
}

function bbox(pts: [number, number][]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}
