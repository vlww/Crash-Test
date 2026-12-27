import type { MapData } from "../engine/types";
import type { View } from "./view";

/**
 * Optional official minimap under the routes. The images come from valorant-api.com at build
 * time (`npm run minimaps`) into public/minimaps/, which is never committed. Without them the
 * toggle doesn't appear and nothing else changes.
 */
const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
const KEY = "ct-minimap";

let on = false;
try {
  on = localStorage.getItem(KEY) === "1";
} catch {
  /* storage blocked */
}
const listeners = new Set<() => void>();
const images = new Map<string, HTMLImageElement>();
let available: Promise<string[]> | null = null;

export function minimapsAvailable(): Promise<string[]> {
  available ??= fetch(`${BASE}minimaps/index.json`)
    .then((r) => (r.ok ? r.json() : { maps: [] }))
    .then((d) => (Array.isArray(d?.maps) ? (d.maps as string[]) : []))
    .catch(() => []);
  return available;
}

export const minimapOn = () => on;

export function setMinimap(v: boolean) {
  on = v;
  try {
    localStorage.setItem(KEY, v ? "1" : "0");
  } catch {
    /* storage blocked */
  }
  listeners.forEach((f) => f());
}

export function onMinimapChange(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

function image(map: string): HTMLImageElement {
  let im = images.get(map);
  if (!im) {
    im = new Image();
    im.onload = () => listeners.forEach((f) => f());
    im.src = `${BASE}minimaps/${map}.png`;
    images.set(map, im);
  }
  return im;
}

const clips = new WeakMap<View, Path2D>();
function islandPath(view: View, map: MapData): Path2D {
  let p = clips.get(view);
  if (!p) {
    p = new Path2D();
    for (const ring of map.outline) {
      ring.forEach(([x, y], i) => {
        const [sx, sy] = view.toScreen(x, y);
        if (i) p!.lineTo(sx, sy);
        else p!.moveTo(sx, sy);
      });
      p.closePath();
    }
    clips.set(view, p);
  }
  return p;
}

/** The minimap image covers minimap space 0..1, which the view maps to screen. Clipped to the island. */
export function drawMinimap(ctx: CanvasRenderingContext2D, view: View, map: MapData, alpha = 0.45) {
  if (!on) return;
  const im = image(map.map);
  if (!im.complete || !im.naturalWidth) return;
  ctx.save();
  ctx.clip(islandPath(view, map), "evenodd");
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(im, view.ox, view.oy, view.s, view.s);
  ctx.restore();
}
