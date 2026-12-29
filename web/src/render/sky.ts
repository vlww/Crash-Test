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
  /** the cloud drawn once per device pixel ratio and sky shade (see Sky.sprite) */
  sprites?: Map<string, { body: HTMLCanvasElement; line: HTMLCanvasElement }>;
}

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * A cumulus on a small grid: rounded bumps standing on a flat base, the biggest near the middle.
 * Each cloud gets its own number and size of bumps, so no two look alike. Returns the shape and
 * its height in cells.
 */
function cloudShape(r: () => number, w: number): { shape: Uint8Array; h: number } {
  const bumps = 3 + Math.floor(r() * 3);
  const parts: { cx: number; rad: number }[] = [];
  for (let i = 0; i < bumps; i++) {
    const t = i / (bumps - 1);
    const mid = 1 - Math.abs(t - 0.5) * 1.5;
    parts.push({ cx: w * (0.18 + 0.64 * t) + (r() - 0.5) * w * 0.06, rad: w * (0.11 + 0.15 * mid) * (0.75 + r() * 0.45) });
  }
  const h = Math.ceil(Math.max(...parts.map((p) => p.rad))) + 2;
  const g = new Uint8Array(w * h);
  const base = h - 1.5;
  for (const p of parts) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - p.cx) / (p.rad * 1.05);
        const dy = (y + 0.5 - base) / p.rad;
        if (dx * dx + dy * dy <= 1) g[y * w + x] = 1;
      }
    }
  }
  // a flat bottom joining the bumps
  const x0 = Math.floor(parts[0].cx - parts[0].rad * 0.6);
  const x1 = Math.ceil(parts[bumps - 1].cx + parts[bumps - 1].rad * 0.6);
  for (let y = h - 2; y < h; y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) g[y * w + x] = 1;
  return { shape: g, h };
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
    // near layer: a few large clouds; cells of 6 to 8 px, at least 30 cells wide. Every cloud in a
    // layer drifts at the same speed over the same loop, spaced wider than the widest cloud, so no
    // two ever run into each other.
    const rc = rand(99);
    let n = Math.max(3, Math.round(w / 420));
    const near = Array.from({ length: n }, () => {
      const depth = rc();
      const cell = Math.round(6 + depth * 2);
      const cw = 30 + Math.floor(rc() * 16);
      const { shape, h: ch } = cloudShape(rc, cw);
      return { depth, cell, cw, shape, ch, jit: rc() };
    });
    const nearMax = Math.max(...near.map((c) => c.cw * c.cell));
    this.nearSpan = w + nearMax * 2 + 120;
    n = Math.max(1, Math.min(n, Math.floor(this.nearSpan / (nearMax + 90))));
    const gapN = this.nearSpan / n;
    this.nearOff = nearMax + 60;
    this.clouds = near.slice(0, n).map((c, i) => ({
      x: i * gapN + c.jit * Math.max(0, gapN - c.cw * c.cell - 90),
      y: h * (this.band[0] + c.depth * (this.band[1] - this.band[0])) - c.ch * c.cell * 0.5,
      cell: c.cell,
      shape: c.shape,
      w: c.cw,
      h: c.ch,
      speed: 6,
      depth: c.depth,
    }));
    // far layer: fainter and slower, never small (cells of 5 px, at least 28 wide), and always
    // above the near clouds, so the two layers never overlap; left out when there is no room
    const nearTop = Math.min(...this.clouds.map((c) => c.y));
    const rf = rand(7);
    let nf = Math.max(3, Math.round(w / 360));
    const far = Array.from({ length: nf }, () => {
      const cw = 28 + Math.floor(rf() * 12);
      const { shape, h: ch } = cloudShape(rf, cw);
      return { cw, shape, ch, jit: rf(), jy: rf() };
    });
    const farMax = Math.max(...far.map((c) => c.cw * 5));
    const farH = Math.max(...far.map((c) => c.ch * 5));
    const lo = 78;
    const hi = nearTop - farH - 14;
    this.farSpan = w + farMax * 2 + 120;
    nf = Math.min(nf, Math.floor(this.farSpan / (farMax + 80)));
    const gapF = this.farSpan / Math.max(1, nf);
    this.farOff = farMax + 60;
    this.far =
      hi < lo
        ? []
        : far.slice(0, nf).map((c, i) => ({
            x: i * gapF + c.jit * Math.max(0, gapF - c.cw * 5 - 80),
            y: lo + c.jy * (hi - lo),
            cell: 5,
            shape: c.shape,
            w: c.cw,
            h: c.ch,
            speed: 1.8,
            depth: 0,
          }));
  }

  private nearSpan = 1;
  private nearOff = 0;
  private farSpan = 1;
  private farOff = 0;

  /** Pointer position in -1..1, for a slight parallax on the clouds. */
  pointer: [number, number] = [0, 0];
  private px = 0;
  private py = 0;

  /**
   * Where the clouds live: they drift right and dissolve before `right` (the text column), over a
   * soft fade `fade` px wide, and fade in below `top` (the header). Never a hard edge.
   */
  cloudArea: { top: number; right: number; fade: number; bottom?: number } | null = null;
  /** the band (fractions of the height) the near clouds float in; set before resize */
  band: [number, number] = [0.5, 0.9];
  private layer: HTMLCanvasElement | null = null;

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
    const cloudA = 1 - starA * 0.92;
    this.px += (this.pointer[0] - this.px) * 0.04;
    this.py += (this.pointer[1] - this.py) * 0.04;
    const sink = alt * h * 0.12;
    // clouds and planes go on their own layer, which is then faded out toward the text
    const dpr = ctx.getTransform().a || 1;
    if (w < 1 || h < 1) return;
    if (!this.layer) this.layer = document.createElement("canvas");
    const L = this.layer;
    if (L.width !== Math.round(w * dpr) || L.height !== Math.round(h * dpr)) {
      L.width = Math.round(w * dpr);
      L.height = Math.round(h * dpr);
    }
    const lc = L.getContext("2d")!;
    lc.setTransform(dpr, 0, 0, dpr, 0, 0);
    lc.clearRect(0, 0, w, h);
    for (const c of this.far) {
      const x = ((c.x + (reduced ? 0 : time * c.speed)) % this.farSpan) - this.farOff - this.px * 3;
      this.drawCloud(lc, c, Math.round(x), Math.round(c.y + sink * 0.3), cloudA * 0.4, alt);
    }
    if (alt < 0.6) this.drawPlanes(lc, reduced ? 30 : time, cloudA * (1 - alt));
    const par = reduced ? 0 : 10;
    for (const c of this.clouds) {
      const x = ((c.x + (reduced ? 0 : time * c.speed)) % this.nearSpan) - this.nearOff - this.px * par;
      const y = c.y + sink * 0.8 - this.py * par * 0.5;
      this.drawCloud(lc, c, Math.round(x), Math.round(y), cloudA * (0.6 + c.depth * 0.4), alt);
    }
    const area = this.cloudArea;
    if (area) {
      lc.save();
      lc.globalCompositeOperation = "destination-in";
      const gx = lc.createLinearGradient(area.right - area.fade, 0, area.right, 0);
      gx.addColorStop(0, "rgba(0,0,0,1)");
      gx.addColorStop(1, "rgba(0,0,0,0)");
      lc.fillStyle = gx;
      lc.fillRect(0, 0, w, h);
      const gy = lc.createLinearGradient(0, area.top, 0, area.top + 70);
      gy.addColorStop(0, "rgba(0,0,0,0)");
      gy.addColorStop(1, "rgba(0,0,0,1)");
      lc.fillStyle = gy;
      lc.fillRect(0, 0, w, h);
      if (area.bottom !== undefined) {
        const gb = lc.createLinearGradient(0, area.bottom - 90, 0, area.bottom);
        gb.addColorStop(0, "rgba(0,0,0,1)");
        gb.addColorStop(1, "rgba(0,0,0,0)");
        lc.fillStyle = gb;
        lc.fillRect(0, 0, w, h);
      }
      lc.restore();
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(L, 0, 0);
    ctx.restore();
  }

  /** Distant planes with contrails, far behind everything: small, but shaped like planes. */
  private drawPlanes(ctx: CanvasRenderingContext2D, time: number, a: number) {
    const { w, h } = this;
    const top = (this.cloudArea?.top ?? 0) + 40;
    const box = { x: 0, y: top, w: this.cloudArea ? this.cloudArea.right : w, h: (this.cloudArea?.bottom !== undefined ? this.cloudArea.bottom - 120 : h * 0.62) - top };
    const last = Math.floor(time / PLANE_EVERY);
    for (let k = last - 2; k <= last; k++) {
      const u = (time - k * PLANE_EVERY) / PLANE_DUR;
      if (k < 0 || u < 0 || u > 1) continue;
      const r = rand(500 + k);
      const dir = r() < 0.5 ? 1 : -1;
      const y0 = box.y + Math.max(0, box.h) * (0.05 + r() * 0.9);
      const climb = (r() - 0.5) * 60;
      const len = w * (0.2 + r() * 0.1);
      const x0 = dir > 0 ? box.x - 60 : box.x + box.w + 60;
      const x = x0 + dir * u * (box.w + 120);
      const y = y0 + climb * u;
      const ang = Math.atan2(climb * dir, box.w + 120);
      // contrail: two lines that drift apart and fade
      const tx = x - dir * len * Math.cos(ang);
      const ty = y - len * Math.sin(ang) * dir;
      for (const off of [-2.2, 2.2]) {
        const g = ctx.createLinearGradient(x, y, tx, ty);
        g.addColorStop(0, `rgba(255,255,255,${(0.65 * a).toFixed(3)})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(x - dir * 10, y + off);
        ctx.lineTo(tx, ty + off * 2.6);
        ctx.stroke();
      }
      // the plane, seen from below: fuselage, swept wings and a tailplane, about 26 px long
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.scale(dir, 1);
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, a + 0.15).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.quadraticCurveTo(11, -1.8, 6, -1.8);
      ctx.lineTo(1, -1.8);
      ctx.lineTo(-4, -11);
      ctx.lineTo(-7, -11);
      ctx.lineTo(-4, -1.8);
      ctx.lineTo(-9, -1.6);
      ctx.lineTo(-12, -5.5);
      ctx.lineTo(-14, -5.5);
      ctx.lineTo(-12.5, 0);
      ctx.lineTo(-14, 5.5);
      ctx.lineTo(-12, 5.5);
      ctx.lineTo(-9, 1.6);
      ctx.lineTo(-4, 1.8);
      ctx.lineTo(-7, 11);
      ctx.lineTo(-4, 11);
      ctx.lineTo(1, 1.8);
      ctx.lineTo(6, 1.8);
      ctx.quadraticCurveTo(11, 1.8, 13, 0);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * A cloud drawn once, opaque, on its own canvas at the screen's pixel ratio, with every block's
   * edges on whole device pixels. Drawn block by block at fractional ratios (125%, 133%, 150%), the
   * translucent blocks overlapped by part of a pixel and left a faint grid where they met; the
   * sprite is placed on whole device pixels and faded as one piece instead. The white outline along
   * the top of each column is its own sprite, because it is a little more opaque than the body.
   */
  private sprite(c: Cloud, dpr: number, dusk: boolean) {
    const key = `${dpr}:${dusk ? 1 : 0}`;
    c.sprites ??= new Map();
    const hit = c.sprites.get(key);
    if (hit) return hit;
    const { cell, shape, w, h } = c;
    const TOP = 2; // the outline sits 2 px above the top block
    const px = (u: number) => Math.round(u * dpr);
    const make = () => {
      const e = document.createElement("canvas");
      e.width = px(w * cell);
      e.height = px(h * cell + TOP);
      return e;
    };
    const body = make();
    const line = make();
    const bc = body.getContext("2d")!;
    const lc = line.getContext("2d")!;
    const shade = dusk ? "rgb(170,190,235)" : "rgb(214,236,255)";
    const lowerFrom = h - Math.max(2, Math.round(h * 0.3));
    for (let j = 0; j < h; j++) {
      bc.fillStyle = j >= lowerFrom ? shade : "#ffffff";
      for (let i = 0; i < w; i++) {
        if (!shape[j * w + i]) continue;
        const x0 = px(i * cell);
        const y0 = px(TOP + j * cell);
        bc.fillRect(x0, y0, px((i + 1) * cell) - x0, px(TOP + (j + 1) * cell) - y0);
      }
    }
    lc.fillStyle = "#ffffff";
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) {
        if (shape[j * w + i]) {
          const x0 = px(i * cell);
          const y0 = px(TOP + j * cell - 2);
          lc.fillRect(x0, y0, px((i + 1) * cell) - x0, px(TOP + j * cell) - y0);
          break;
        }
      }
    }
    const s = { body, line };
    c.sprites.set(key, s);
    return s;
  }

  private drawCloud(ctx: CanvasRenderingContext2D, c: Cloud, x: number, y: number, a: number, alt: number) {
    const dpr = ctx.getTransform().a || 1;
    const s = this.sprite(c, dpr, alt > 0.5);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dx = Math.round(x * dpr);
    const dy = Math.round((y - 2) * dpr);
    ctx.globalAlpha = a;
    ctx.drawImage(s.body, dx, dy);
    ctx.globalAlpha = Math.min(1, a + 0.2);
    ctx.drawImage(s.line, dx, dy);
    ctx.restore();
  }
}
