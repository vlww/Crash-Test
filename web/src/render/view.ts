import type { MapData } from "../engine/types";

/**
 * World (game cm) <-> screen. Uses the standard minimap orientation:
 * u = y * xMultiplier + xScalarToAdd, v = x * yMultiplier + yScalarToAdd.
 */
export class View {
  ox = 0;
  oy = 0;
  s = 1;
  constructor(
    private readonly tf: MapData["transform"],
    public rect: { x: number; y: number; w: number; h: number },
    bounds: { u0: number; v0: number; u1: number; v1: number },
    pad = 0.04,
  ) {
    const du = bounds.u1 - bounds.u0;
    const dv = bounds.v1 - bounds.v0;
    this.s = Math.min(rect.w / (du * (1 + 2 * pad)), rect.h / (dv * (1 + 2 * pad)));
    this.ox = rect.x + rect.w / 2 - ((bounds.u0 + bounds.u1) / 2) * this.s;
    this.oy = rect.y + rect.h / 2 - ((bounds.v0 + bounds.v1) / 2) * this.s;
  }

  sx(_x: number, y: number): number {
    return this.ox + (y * this.tf.xMultiplier + this.tf.xScalarToAdd) * this.s;
  }

  sy(x: number, _y?: number): number {
    return this.oy + (x * this.tf.yMultiplier + this.tf.yScalarToAdd) * this.s;
  }

  toScreen(x: number, y: number): [number, number] {
    return [this.sx(x, y), this.sy(x, y)];
  }

  toWorld(px: number, py: number): [number, number] {
    const y = ((px - this.ox) / this.s - this.tf.xScalarToAdd) / this.tf.xMultiplier;
    const x = ((py - this.oy) / this.s - this.tf.yScalarToAdd) / this.tf.yMultiplier;
    return [x, y];
  }

  /** screen pixels per world cm */
  get scale(): number {
    return Math.abs(this.tf.xMultiplier) * this.s;
  }
}

export function mapBounds(map: MapData) {
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  const t = map.transform;
  for (const ring of map.outline) {
    for (const [x, y] of ring) {
      const u = y * t.xMultiplier + t.xScalarToAdd;
      const v = x * t.yMultiplier + t.yScalarToAdd;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
  }
  return { u0, v0, u1, v1 };
}
