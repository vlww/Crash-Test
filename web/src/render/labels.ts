import type { MapData } from "../engine/types";
import type { Walker } from "../engine/route";
import type { View } from "./view";
import { fz } from "../ui/scale";

export interface LabelBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Place names that sit on open floor, clear of each other and of `avoid` (screen boxes, centre x/y),
 * so no name lands on a wall, an edge or a mark.
 */
/** What a map shows for a callout: the short name ("Long"), or the full one ("A Link") when the short one repeats. */
export function calloutLabel(map: MapData, c: MapData["callouts"][number]): string {
  if (c.super === "Attacker Side") return "Attacker spawn";
  if (c.super === "Defender Side") return "Defender spawn";
  const dup = map.callouts.filter((o) => o.region === c.region && o.region !== "Site").length > 1;
  return dup ? c.name : c.region;
}

export function placeLabels(ctx: CanvasRenderingContext2D, map: MapData, view: View, walker: Walker, avoid: { x: number; y: number; w: number; h: number }[] = []): LabelBox[] {
  ctx.font = `600 ${fz(11)}px "Archivo Variable", sans-serif`;
  const placed: LabelBox[] = [];
  for (const c of map.callouts) {
    if (c.region === "Site") continue;
    const text = calloutLabel(map, c);
    const w = ctx.measureText(text).width + 6;
    const h = 14;
    const [cx, cy] = view.toScreen(c.x, c.y);
    for (const [ox, oy] of [[0, 0], [0, -16], [0, 16], [-24, 0], [24, 0], [0, -30], [0, 30]]) {
      const l = { text, x: cx + ox, y: cy + oy, w, h };
      let ok = true;
      for (const [px, py] of [[l.x - w / 2, l.y - h / 2], [l.x + w / 2, l.y - h / 2], [l.x - w / 2, l.y + h / 2], [l.x + w / 2, l.y + h / 2], [l.x, l.y]]) {
        const [wx, wy] = view.toWorld(px, py);
        if (!walker.walkable(wx, wy)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (avoid.some((a) => Math.abs(a.x - l.x) < (a.w + w) / 2 + 4 && Math.abs(a.y - l.y) < (a.h + h) / 2 + 2)) continue;
      if (placed.some((p) => Math.abs(p.x - l.x) < (p.w + w) / 2 + 4 && Math.abs(p.y - l.y) < (p.h + h) / 2 + 2)) continue;
      placed.push(l);
      break;
    }
  }
  return placed;
}

export function drawLabels(ctx: CanvasRenderingContext2D, labels: LabelBox[]) {
  ctx.font = `600 ${fz(11)}px "Archivo Variable", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const l of labels) {
    ctx.strokeStyle = "rgba(255,253,248,0.95)";
    ctx.lineWidth = 3;
    ctx.strokeText(l.text, l.x, l.y);
    ctx.fillStyle = "rgba(15, 32, 70, 0.78)";
    ctx.fillText(l.text, l.x, l.y);
  }
}
