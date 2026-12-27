/**
 * The sky behind everything. Altitude 0 is bright daylight; altitude 1 is deep blue with stars.
 * Pixel clouds drift slowly; they are built from small squares with a white outline.
 */

type RGB = [number, number, number];

const DAY_TOP: RGB = [46, 155, 255];
const DAY_BOTTOM: RGB = [150, 214, 255];
const DUSK_TOP: RGB = [24, 78, 190];
const DUSK_BOTTOM: RGB = [86, 150, 238];
const NIGHT_TOP: RGB = [7, 14, 48];
const NIGHT_BOTTOM: RGB = [26, 48, 122];

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function css(c: RGB, a = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}

export function skyColors(alt: number): { top: RGB; bottom: RGB } {
  const a = Math.max(0, Math.min(1, alt));
  if (a < 0.5) {
    const t = a / 0.5;
    return { top: mix(DAY_TOP, DUSK_TOP, t), bottom: mix(DAY_BOTTOM, DUSK_BOTTOM, t) };
  }
  const t = (a - 0.5) / 0.5;
  return { top: mix(DUSK_TOP, NIGHT_TOP, t), bottom: mix(DUSK_BOTTOM, NIGHT_BOTTOM, t) };
}

interface Star {
  x: number;
  y: number;
  s: number;
  tw: number;
}

interface Cloud {
  x: number;
  y: number;
  cell: number;
  shape: Uint8Array;
  w: number;
  h: number;
  speed: number;
  depth: number;
}

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function cloudShape(r: () => number, w: number, h: number): Uint8Array {
  // union of a few blobs on a small grid, flattened at the bottom
  const g = new Uint8Array(w * h);
  const blobs = 3 + Math.floor(r() * 3);
  for (let b = 0; b < blobs; b++) {
    const cx = (0.2 + r() * 0.6) * w;
    const cy = h * (0.45 + r() * 0.35);
    const rx = w * (0.16 + r() * 0.2);
    const ry = h * (0.32 + r() * 0.3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1 && y < h - 0) g[y * w + x] = 1;
      }
    }
  }
  return g;
}

/** One distant plane crossing the sky, with a contrail. Its schedule depends only on time. */
const PLANE_EVERY = 26; // seconds between departures
const PLANE_DUR = 46; // seconds to cross

export class Sky {
  private stars: Star[] = [];
  private clouds: Cloud[] = [];
  private far: Cloud[] = [];
  private w = 0;
  private h = 0;

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    const r = rand(1234);
    this.stars = Array.from({ length: Math.round((w * h) / 5200) }, () => ({
      x: r() * w,
      y: r() * h * 0.92,
      s: r() < 0.12 ? 2 : 1,
      tw: r() * Math.PI * 2,
    }));
    const rc = rand(99);
    const n = Math.max(5, Math.round(w / 230));
    this.clouds = Array.from({ length: n }, (_, i) => {
      const depth = rc();
      const cell = Math.round(5 + depth * 5);
      const cw = 14 + Math.floor(rc() * 16);
      const ch = 5 + Math.floor(rc() * 4);
      return {
        x: (i / n) * w + rc() * 120,
        y: h * (0.55 + depth * 0.42) - ch * cell,
        cell,
        shape: cloudShape(rc, cw, ch),
        w: cw,
        h: ch,
        speed: 3 + depth * 7,
        depth,
      };
    });
    this.clouds.sort((a, b) => a.depth - b.depth);
    // a far, faint layer: small and slow, higher up
    const rf = rand(7);
    const nf = Math.max(6, Math.round(w / 180));
    this.far = Array.from({ length: nf }, (_, i) => {
      const cw = 10 + Math.floor(rf() * 12);
      const ch = 3 + Math.floor(rf() * 3);
      return {
        x: (i / nf) * w + rf() * 160,
        y: h * (0.3 + rf() * 0.3),
        cell: 3,
        shape: cloudShape(rf, cw, ch),
        w: cw,
        h: ch,
        speed: 1.2 + rf() * 0.8,
        depth: 0,
      };
    });
  }

  /** Pointer position in -1..1, for a slight parallax on the clouds. */
  pointer: [number, number] = [0, 0];
  private px = 0;
  private py = 0;

  /** Optional box the clouds must stay inside (keeps them away from text). */
  cloudClip: { x: number; y: number; w: number; h: number } | null = null;

  draw(ctx: CanvasRenderingContext2D, alt: number, time: number, reduced: boolean) {
    const { w, h } = this;
    const { top, bottom } = skyColors(alt);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, css(top));
    g.addColorStop(1, css(bottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // stars fade in above mid altitude
    const starA = Math.max(0, Math.min(1, (alt - 0.45) / 0.4));
    if (starA > 0) {
      for (const s of this.stars) {
        const tw = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(time * 1.3 + s.tw);
        ctx.fillStyle = `rgba(255,255,255,${(starA * tw * (1 - s.y / h) * 1.1).toFixed(3)})`;
        ctx.fillRect(Math.round(s.x), Math.round(s.y), s.s, s.s);
      }
    }

    // square-dot pattern near the top, banner-like, fading out with night
    const dotA = 0.1 * (1 - starA);
    if (dotA > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${dotA})`;
      for (let y = 18; y < 120; y += 14) {
        for (let x = (y / 14) % 2 ? 7 : 0; x < w; x += 14) {
          if (((x * 7 + y * 13) % 97) < 30) ctx.fillRect(x, y, 3, 3);
        }
      }
    }

    // pixel clouds; they sink as the scene climbs
    const cloudA = 1 - starA * 0.55;
    this.px += (this.pointer[0] - this.px) * 0.04;
    this.py += (this.pointer[1] - this.py) * 0.04;
    const sink = alt * h * 0.12;
    ctx.save();
    if (this.cloudClip) {
      ctx.beginPath();
      ctx.rect(this.cloudClip.x, this.cloudClip.y, this.cloudClip.w, this.cloudClip.h);
      ctx.clip();
    }
    for (const c of this.far) {
      const span = w + c.w * c.cell * 2;
      const x = ((c.x + (reduced ? 0 : time * c.speed)) % span) - c.w * c.cell - this.px * 3;
      this.drawCloud(ctx, c, Math.round(x), Math.round(c.y + sink * 0.3), cloudA * 0.32, alt);
    }
    if (alt < 0.6) this.drawPlanes(ctx, reduced ? 30 : time, cloudA * (1 - alt));
    for (const c of this.clouds) {
      const span = w + c.w * c.cell * 2;
      const par = reduced ? 0 : (0.3 + c.depth) * 14;
      const x = ((c.x + (reduced ? 0 : time * c.speed)) % span) - c.w * c.cell - this.px * par;
      const y = c.y + sink * (0.5 + c.depth) - this.py * par * 0.5;
      this.drawCloud(ctx, c, Math.round(x), Math.round(y), cloudA * (0.55 + c.depth * 0.45), alt);
    }
    ctx.restore();
  }

  /** Distant planes with contrails, far behind everything. */
  private drawPlanes(ctx: CanvasRenderingContext2D, time: number, a: number) {
    const { w, h } = this;
    const box = this.cloudClip ?? { x: 0, y: 0, w, h };
    const last = Math.floor(time / PLANE_EVERY);
    for (let k = last - 2; k <= last; k++) {
      const u = (time - k * PLANE_EVERY) / PLANE_DUR;
      if (k < 0 || u < 0 || u > 1) continue;
      const r = rand(500 + k);
      const dir = r() < 0.5 ? 1 : -1;
      const y0 = box.y + box.h * (0.04 + r() * 0.82);
      const climb = (r() - 0.5) * box.h * 0.12;
      const len = w * (0.22 + r() * 0.12);
      const x0 = dir > 0 ? box.x - 40 : box.x + box.w + 40;
      const x = x0 + dir * u * (box.w + 80);
      const y = y0 + climb * u;
      const slope = climb / (box.w + 80);
      // contrail: two lines that drift apart and fade
      const tx = x - dir * len;
      const ty = y - slope * dir * len;
      for (const off of [-1.5, 1.5]) {
        const g = ctx.createLinearGradient(x, y, tx, ty);
        g.addColorStop(0, `rgba(255,255,255,${(0.7 * a).toFixed(3)})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - dir * 6, y + off);
        ctx.lineTo(tx, ty + off * 2.4);
        ctx.stroke();
      }
      // the plane: a few pixels
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, a + 0.1).toFixed(3)})`;
      const px = Math.round(x);
      const py = Math.round(y);
      ctx.fillRect(px - 5, py - 1, 10, 2); // body
      ctx.fillRect(px - dir * 1 - 1, py - 5, 3, 10); // wings
      ctx.fillRect(px - dir * 5 - 1, py - 3, 2, 6); // tail
    }
  }

  private drawCloud(ctx: CanvasRenderingContext2D, c: Cloud, x: number, y: number, a: number, alt: number) {
    const { cell, shape, w, h } = c;
    const shade = alt > 0.5 ? "rgba(170,190,235," : "rgba(214,236,255,";
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        if (!shape[j * w + i]) continue;
        const px = x + i * cell;
        const py = y + j * cell;
        const lower = j > h * 0.55;
        ctx.fillStyle = lower ? `${shade}${a})` : `rgba(255,255,255,${a})`;
        ctx.fillRect(px, py, cell, cell);
      }
    }
    // white outline along the top edge of each column
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, a + 0.2)})`;
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) {
        if (shape[j * w + i]) {
          ctx.fillRect(x + i * cell, y + j * cell - 2, cell, 2);
          break;
        }
      }
    }
  }
}
