import { STEP } from "../engine/route";
import { survival } from "../engine/progress";
import type { MapData } from "../engine/types";
import { drawIsland, pointInRing, type IslandLayer } from "../render/island";
import { Sky } from "../render/sky";
import { mapBounds, View } from "../render/view";
import { copy } from "../copy";
import { defenderPos } from "./danger";
import type { LabStore } from "./store";
import { fz, uiScale } from "../ui/scale";
import { calloutLabel } from "../render/labels";

export const INK = "#0B1F4B";
export const SPOT = "#FF6A1F";
export const GOLD = "#FFB020";
export const DEF = "#D8344A";

export interface StageLayout {
  w: number;
  h: number;
  compact: boolean;
  map: { x: number; y: number; w: number; h: number };
  side: { x: number; y: number; w: number; h: number };
  bar: { x: number; y: number; w: number };
  tools: { x: number; y: number };
}


export function stageLayout(w: number, h: number): StageLayout {
  const compact = w < 1100;
  const z = uiScale(w, h);
  const HEADER = 64 * z;
  if (compact) {
    const bar = { x: 28, y: HEADER + 14, w: w - 56 };
    const mh = Math.min(h * 0.5, w * 0.95);
    const map = { x: 12, y: bar.y + 46, w: w - 24, h: mh };
    return { w, h, compact, map, bar, side: { x: 20, y: map.y + mh + 64, w: w - 40, h: h - map.y - mh - 70 }, tools: { x: w / 2, y: map.y + mh + 6 } };
  }
  const sideW = Math.max(380, Math.min(540, (w / z) * 0.3)) * z;
  const left = 36;
  const right = w - sideW - 64;
  const bar = { x: left + 40, y: HEADER + 16 * z, w: right - left - 80 };
  const toolsH = 70 * z;
  const map = { x: left, y: bar.y + 50 * z, w: right - left, h: h - (bar.y + 50 * z) - toolsH - 8 };
  return {
    w,
    h,
    compact,
    map,
    bar,
    side: { x: right + 40, y: HEADER, w: sideW, h: h - HEADER - 16 },
    tools: { x: left + (right - left) / 2, y: h - toolsH + 6 * z },
  };
}

/** Where a place name may sit relative to its place: on it, then in rings further out. */
const LABEL_OFFSETS: [number, number][] = [[0, 0]];
for (const r of [16, 28, 40]) for (let k = 0; k < 8; k++) LABEL_OFFSETS.push([Math.round(Math.cos((k * Math.PI) / 4 - Math.PI / 2) * r * 1.4), Math.round(Math.sin((k * Math.PI) / 4 - Math.PI / 2) * r)]);

interface Label {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Snap {
  r: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  age: number;
}

/** The attacker on a tactical minimap: a round dot with a small wedge for the way they face. */
export function drawAttacker(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, r = 7, color = INK) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.beginPath();
  ctx.moveTo(0, -r - 6);
  ctx.lineTo(r * 0.75, -r * 0.45);
  ctx.lineTo(-r * 0.75, -r * 0.45);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#FFFFFF";
  ctx.stroke();
}

/** A defender: a smaller dot in the defenders' color. */
export function drawDefender(ctx: CanvasRenderingContext2D, x: number, y: number, r = 3, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = DEF;
  ctx.fill();
  ctx.globalAlpha = 1;
}

export class Stage {
  private ctx: CanvasRenderingContext2D;
  private sky = new Sky();
  private island: IslandLayer | null = null;
  private key = "";
  view: View | null = null;
  layout: StageLayout = stageLayout(1440, 900);
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private time = 0;
  alt = 0.4;
  private fired = new Uint8Array(0);
  private snaps: Snap[] = [];
  private playId = -1;
  private speed = 4;
  private labels: Label[] = [];
  private siteCenters: { letter: string; x: number; y: number }[] = [];
  private drag: { kind: "point" | "smoke"; i: number } | null = null;
  private sketch: [number, number][] | null = null;
  hover = -1;
  paused = false;
  reduced = false;
  editable = false;
  drawMode = false;
  smokeMode = false;
  onSmoke: ((x: number, y: number) => void) | null = null;
  onSketch: ((pts: [number, number][]) => void) | null = null;
  onFrame: ((left: number, total: number) => void) | null = null;
  onSettle: (() => void) | null = null;
  onWave: ((w: number) => void) | null = null;
  private lastWave = -1;

  constructor(
    private canvas: HTMLCanvasElement,
    private store: LabStore,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up);
    canvas.addEventListener("dblclick", this.dbl);
    window.addEventListener("pointermove", this.parallax);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointerdown", this.down);
    this.canvas.removeEventListener("pointermove", this.move);
    window.removeEventListener("pointerup", this.up);
    this.canvas.removeEventListener("dblclick", this.dbl);
    window.removeEventListener("pointermove", this.parallax);
  }

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.layout = stageLayout(w, h);
    this.sky.resize(w, h);
    const L = this.layout;
    this.sky.cloudArea = L.compact ? { top: L.map.y, right: w + 400, fade: 300, bottom: L.map.y + L.map.h } : { top: L.bar.y + 40, right: L.side.x - 12, fade: 280 };
    this.key = "";
  }

  private parallax = (e: PointerEvent) => {
    this.sky.pointer = [(e.clientX / Math.max(1, this.layout.w) - 0.5) * 2, (e.clientY / Math.max(1, this.layout.h) - 0.5) * 2];
  };

  private ensure() {
    const map = this.store.map;
    if (!map) return;
    const L = this.layout;
    const key = `${map.map}:${L.w}x${L.h}:${this.dpr}`;
    if (key === this.key) return;
    this.view = new View(map.transform, L.map, mapBounds(map), 0.02);
    this.island = drawIsland(map, this.view, L.w, L.h, this.dpr);
    this.waysLayer = null;
    this.siteCenters = siteCentres(map);
    this.labels = [];
    this.key = key;
  }

  // ---------- loop ----------

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.paused || this.canvas.clientWidth === 0) {
      this.last = now;
      return;
    }
    if (this.layout.w !== this.canvas.clientWidth || this.layout.h !== this.canvas.clientHeight) this.resize();
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016);
    this.last = now;
    this.time += dt;
    this.step(dt);
    this.draw();
  };

  private step(dt: number) {
    const s = this.store;
    const team = s.team;
    if (!team) return;
    const R = team.rounds.length;
    if (this.fired.length !== R) this.fired = new Uint8Array(R);
    const pb = s.playback;
    if (pb.id !== this.playId) {
      this.playId = pb.id;
      this.fired.fill(0);
      this.snaps = [];
      this.speed = 4;
    }
    let left = 0;
    let total = 0;
    if (pb.mode === "flying") {
      const dur = s.duration + 0.8;
      let ahead = 0;
      for (let r = 0; r < R; r++) {
        if (!s.incl[r] || this.fired[r]) continue;
        const res = s.results[r];
        if (res.outcome === "crash" && res.step * STEP >= pb.t && res.step * STEP < pb.t + 1.2) ahead++;
      }
      const base = Math.max(2.5, Math.min(10, dur / 6.2));
      const target = this.reduced ? base * 1.6 : base * (ahead >= 8 ? 0.45 : ahead >= 3 ? 0.65 : ahead >= 1 ? 0.85 : 1.5);
      this.speed += (target - this.speed) * Math.min(1, dt * 5);
      pb.t = Math.min(dur, pb.t + dt * this.speed);
      for (let r = 0; r < R; r++) {
        if (!s.incl[r]) continue;
        const res = s.results[r];
        if (res.outcome === "crash" && !this.fired[r] && res.step * STEP <= pb.t) {
          this.fired[r] = 1;
          this.snap(r);
        }
      }
      if (pb.t >= dur) {
        pb.mode = "done";
        this.onSettle?.();
        s.emit();
        s.landed();
      }
    }
    for (let r = 0; r < R; r++) {
      if (!s.incl[r]) continue;
      total++;
      if (!(s.results[r].outcome === "crash" && (this.fired[r] || pb.mode === "done"))) left++;
    }
    for (const w of this.snaps) w.age += dt;
    this.snaps = this.snaps.filter((w) => w.age < 1.2);
    if (s.search.phase === "animating" && s.search.result) {
      const w = Math.floor(s.search.t / WAVE);
      if (w !== this.lastWave) {
        this.lastWave = w;
        this.onWave?.(w);
      }
      s.search.t += dt * (this.reduced ? 5 : 1);
      if (s.search.t >= searchTotal()) s.finishSearch();
    }
    // altitude follows how far you get
    let target = s.teamStats ? s.teamStats.rate : (s.progress?.share ?? 0);
    if (pb.mode === "idle") target = 0.45;
    if (pb.mode === "flying" && s.progress && s.plan) {
      const plan = s.plan;
      const k = Math.min(plan.timed.steps - 1, Math.floor(pb.t / STEP));
      const d = plan.dist[k];
      const c = s.progress.curve;
      let area = 0;
      let prev = 0;
      let sv = 1;
      for (let i = 0; i < c.d.length && c.d[i] < d; i++) {
        area += sv * (c.d[i] - prev);
        prev = c.d[i];
        sv = c.s[i];
      }
      area += sv * (d - prev) + survival(c, d) * (plan.length - d);
      target = plan.length ? area / plan.length : 0;
    }
    if (s.search.phase === "animating" && s.search.result) {
      const res = s.search.result;
      const g = Math.min(res.generations.length - 1, Math.floor(s.search.t / WAVE));
      target = Math.max(...res.generations[g].map((c) => c.train));
    }
    this.alt += (target - this.alt) * Math.min(1, dt * (pb.mode === "flying" ? 8 : 3));
    this.onFrame?.(left, total);
  }

  private snap(r: number) {
    const s = this.store;
    const view = this.view;
    if (!view || !s.map || !s.team) return;
    const res = s.results[r];
    const plan = s.plans[Math.max(0, res.route)];
    const k = Math.min(plan.timed.steps - 1, res.step);
    const [x, y] = view.toScreen(plan.timed.pos[2 * k], plan.timed.pos[2 * k + 1]);
    const dp = defenderPos(s.map, s.team, r, res.defender, res.step * STEP);
    const [dx, dy] = dp ? view.toScreen(dp[0], dp[1]) : [x, y];
    this.snaps.push({ r, x, y, dx, dy, age: 0 });
  }

  /** Screen position and heading of the attacker at time t along a plan. */
  private attackerAt(plan: NonNullable<LabStore["plan"]>, t: number) {
    const view = this.view!;
    const k = Math.min(plan.timed.steps - 1, Math.floor(t / STEP));
    const k2 = Math.min(plan.timed.steps - 1, k + 1);
    const u = Math.min(1, t / STEP - k);
    const wx = plan.timed.pos[2 * k] + (plan.timed.pos[2 * k2] - plan.timed.pos[2 * k]) * u;
    const wy = plan.timed.pos[2 * k + 1] + (plan.timed.pos[2 * k2 + 1] - plan.timed.pos[2 * k + 1]) * u;
    let kb = k;
    while (kb > 0 && plan.timed.pos[2 * kb] === plan.timed.pos[2 * k] && plan.timed.pos[2 * kb + 1] === plan.timed.pos[2 * k + 1]) kb--;
    let kf = Math.min(plan.timed.steps - 1, k + 2);
    while (kf < plan.timed.steps - 1 && plan.timed.pos[2 * kf] === plan.timed.pos[2 * k] && plan.timed.pos[2 * kf + 1] === plan.timed.pos[2 * k + 1]) kf++;
    const [bx, by] = view.toScreen(plan.timed.pos[2 * kb], plan.timed.pos[2 * kb + 1]);
    const [fx, fy] = view.toScreen(plan.timed.pos[2 * kf], plan.timed.pos[2 * kf + 1]);
    const heading = fx === bx && fy === by ? this.startHeading(plan) : Math.atan2(fx - bx, -(fy - by));
    const [x, y] = view.toScreen(wx, wy);
    return { x, y, heading };
  }

  private startHeading(plan: NonNullable<LabStore["plan"]>) {
    const view = this.view!;
    const xy = plan.path.xy;
    const [ax, ay] = view.toScreen(xy[0], xy[1]);
    const j = Math.min(xy.length - 2, 2);
    const [bx, by] = view.toScreen(xy[j], xy[j + 1]);
    return Math.atan2(bx - ax, -(by - ay));
  }

  // ---------- drawing ----------

  private draw() {
    this.lastTags = this.tagRects;
    this.tagRects = [];
    const ctx = this.ctx;
    const s = this.store;
    const L = this.layout;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.sky.draw(ctx, this.alt, this.time, this.reduced);
    if (!s.map || !s.team || !s.plan) return;
    this.ensure();
    const view = this.view!;
    if (this.island) ctx.drawImage(this.island.canvas as HTMLCanvasElement, 0, 0, L.w, L.h);
    this.drawSiteLetters(ctx);
    const pb = s.playback;
    const searching = s.search.phase === "animating";
    if (s.ways) {
      this.drawWays(ctx);
      this.drawCallouts(ctx);
      return;
    }
    this.drawTraps(ctx);
    this.drawSmokes(ctx);
    if (searching) {
      this.drawRoute(ctx, s.active, true, 0.3);
      this.drawWaves(ctx);
    } else {
      if (s.search.phase === "done" && s.search.originalXY) this.drawOtherRoute(ctx, s.search.originalXY);
      s.plans.forEach((_p, i) => this.drawRoute(ctx, i, i === s.active, 1));
      this.drawMarks(ctx);
    }
    this.drawCallouts(ctx);
    if (!searching) {
      const plan = s.plan;
      if (pb.mode === "flying") {
        this.drawDefenders(ctx, pb.t);
        this.drawSnaps(ctx);
        s.plans.forEach((p) => {
          const a = this.attackerAt(p, pb.t);
          drawAttacker(ctx, a.x, a.y, a.heading);
        });
      } else {
        s.plans.forEach((p) => {
          const a = pb.mode === "done" ? this.attackerAt(p, p.timed.end) : this.attackerAt(p, 0);
          drawAttacker(ctx, a.x, a.y, a.heading);
        });
        if (pb.mode === "idle") this.drawEnds(ctx);
        else this.drawSpotPin(ctx);
      }
      void plan;
      void view;
    }
    if (this.sketch) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      this.sketch.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    this.drawBar(ctx);
  }

  private drawSiteLetters(ctx: CanvasRenderingContext2D) {
    const view = this.view!;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${Math.round(Math.max(20, view.scale * 1000))}px "Archivo Variable", sans-serif`;
    ctx.fillStyle = "rgba(226, 85, 43, 0.8)";
    for (const c of this.siteCenters) {
      const [x, y] = view.toScreen(c.x, c.y);
      ctx.fillText(c.letter, x, y + 2);
    }
  }

  private drawRoute(ctx: CanvasRenderingContext2D, i: number, active: boolean, alpha: number) {
    const s = this.store;
    const view = this.view!;
    const plan = s.plans[i];
    const xy = plan.path.xy;
    const p = new Path2D();
    for (let k = 0; k < xy.length; k += 2) {
      const [x, y] = view.toScreen(xy[k], xy[k + 1]);
      if (k === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = active ? 8 : 6;
    ctx.stroke(p);
    ctx.strokeStyle = active ? INK : "rgba(11,31,75,0.55)";
    ctx.lineWidth = active ? 3.5 : 2.5;
    ctx.stroke(p);
    if (active && this.editable && s.playback.mode !== "flying") {
      plan.route.points.forEach((pt, k) => {
        if (k === 0 || k === plan.route.points.length - 1) return;
        const [x, y] = view.toScreen(pt.x, pt.y);
        const on = k === s.selectedPoint || k === this.hover;
        ctx.beginPath();
        ctx.arc(x, y, on ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = on ? GOLD : INK;
        ctx.stroke();
      });
    }
    // the goal
    const [ex, ey] = view.toScreen(xy[xy.length - 2], xy[xy.length - 1]);
    ctx.translate(ex, ey);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(-6, -6, 12, 12);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = active ? INK : "rgba(11,31,75,0.55)";
    ctx.strokeRect(-6, -6, 12, 12);
    ctx.restore();
  }

  /** The route you're not looking at (yours or the better one), dashed. */
  private drawOtherRoute(ctx: CanvasRenderingContext2D, xy: Float64Array) {
    const s = this.store;
    const view = this.view!;
    const showingBetter = s.showing === "better";
    const other = showingBetter ? xy : s.search.result?.best.xy;
    if (!other) return;
    ctx.save();
    ctx.setLineDash([4, 7]);
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = showingBetter ? "rgba(11, 31, 75, 0.45)" : "rgba(255, 176, 32, 0.9)";
    ctx.beginPath();
    for (let k = 0; k < other.length; k += 2) {
      const [x, y] = view.toScreen(other[k], other[k + 1]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** "You start here" and "Plant the bomb here", placed off the route. */
  private drawEnds(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    if (s.plans.length > 1) return;
    const view = this.view!;
    const xy = s.plan!.path.xy;
    const [sx, sy] = view.toScreen(xy[0], xy[1]);
    const [ex, ey] = view.toScreen(xy[xy.length - 2], xy[xy.length - 1]);
    this.placeTag(ctx, copy.lab.start, sx, sy, INK);
    this.placeTag(ctx, s.endsOnSite ? copy.lab.goal : copy.lab.endPoint, ex, ey, INK);
  }

  /** Put a tag near (x, y) where it covers neither the route nor a place name. */
  private placeTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
    ctx.font = `700 ${fz(12.5)}px "Archivo Variable", sans-serif`;
    const w = ctx.measureText(text).width + 16 * uiScale();
    const h = 22 * uiScale();
    const route: [number, number][] = [];
    const view = this.view!;
    for (const p of this.store.plans) for (let k = 0; k < p.path.xy.length; k += 2) route.push(view.toScreen(p.path.xy[k], p.path.xy[k + 1]));
    const options: [number, number][] = [[0, -26], [0, 26], [-w / 2 - 16, 0], [w / 2 + 16, 0], [-w / 2 - 10, -22], [w / 2 + 10, -22], [-w / 2 - 10, 22], [w / 2 + 10, 22]];
    let best = options[0];
    let bestBad = Infinity;
    for (const [ox, oy] of options) {
      const cx = x + ox;
      const cy = y + oy;
      let bad = 0;
      for (const [px, py] of route) if (Math.abs(px - cx) < w / 2 + 4 && Math.abs(py - cy) < h / 2 + 4) bad++;
      for (const l of this.labels) if (Math.abs(l.x - cx) < (l.w + w) / 2 && Math.abs(l.y - cy) < (l.h + h) / 2) bad += 3;
      for (const c of this.siteCenters) {
        const [lx, ly] = view.toScreen(c.x, c.y);
        const size = Math.max(20, view.scale * 1000);
        if (Math.abs(lx - cx) < (size + w) / 2 && Math.abs(ly - cy) < (size + h) / 2) bad += 6;
      }
      if (cx - w / 2 < this.layout.map.x || cx + w / 2 > this.layout.map.x + this.layout.map.w) bad += 50;
      if (bad < bestBad) {
        bestBad = bad;
        best = [ox, oy];
      }
      if (!bad) break;
    }
    tag(ctx, text, x + best[0], y + best[1] - h / 2, color);
    this.tagRects.push({ x: x + best[0] - w / 2, y: y + best[1] - h / 2, w, h });
  }

  /** where this frame's tags went, so place names can stay clear of them on the next frame */
  private tagRects: { x: number; y: number; w: number; h: number }[] = [];
  private lastTags: { x: number; y: number; w: number; h: number }[] = [];

  private drawDefenders(ctx: CanvasRenderingContext2D, t: number) {
    const s = this.store;
    const view = this.view!;
    const team = s.team!;
    const map = s.map!;
    const n = team.n;
    const f = t / team.step;
    const k = Math.min(n - 1, Math.floor(f));
    const k2 = Math.min(n - 1, k + 1);
    const u = f - k;
    for (let r = 0; r < team.rounds.length; r++) {
      if (!s.incl[r] || this.fired[r] || t > team.rounds[r].end) continue;
      for (let d = 0; d < 5; d++) {
        const base = (r * 10 + d) * n * 2;
        const x1 = team.tracks[base + k * 2];
        if (x1 === map.track.unknown || x1 === map.track.dead) continue;
        let xv = x1;
        let yv = team.tracks[base + k * 2 + 1];
        const x2 = team.tracks[base + k2 * 2];
        if (x2 !== map.track.unknown && x2 !== map.track.dead) {
          xv += (x2 - x1) * u;
          yv += (team.tracks[base + k2 * 2 + 1] - yv) * u;
        }
        const [px, py] = view.toScreen(map.grid.x0 + xv * 10, map.grid.y0 + yv * 10);
        drawDefender(ctx, px, py, 2.2, 0.1);
      }
    }
  }

  /** A line snaps from the defender to the attacker when a round spots you. */
  private drawSnaps(ctx: CanvasRenderingContext2D) {
    for (const w of this.snaps) {
      const grow = Math.min(1, w.age / 0.1);
      const a = Math.max(0, 1 - w.age / 1.2);
      ctx.strokeStyle = `rgba(255, 106, 31, ${a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w.dx, w.dy);
      ctx.lineTo(w.dx + (w.x - w.dx) * grow, w.dy + (w.y - w.dy) * grow);
      ctx.stroke();
      drawDefender(ctx, w.dx, w.dy, 4.5, a);
    }
  }

  /** Orange marks that stay on the route where each round spotted you. */
  private drawMarks(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const pb = s.playback;
    if (pb.mode === "idle") return;
    const view = this.view!;
    ctx.fillStyle = "rgba(255, 106, 31, 0.75)";
    s.results.forEach((res, r) => {
      if (!s.incl[r] || res.outcome !== "crash") return;
      if (pb.mode === "flying" && !this.fired[r]) return;
      const p = s.plans[Math.max(0, res.route)];
      const k = Math.min(p.timed.steps - 1, res.step);
      const [x, y] = view.toScreen(p.timed.pos[2 * k], p.timed.pos[2 * k + 1]);
      const j = (((r * 7919) % 11) - 5) * 0.7;
      const i = (((r * 104729) % 11) - 5) * 0.7;
      ctx.beginPath();
      ctx.arc(x + j, y + i, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /** The one place they usually spot you, if one place really stands out. */
  private drawSpotPin(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const top = s.usualSpot;
    if (!top || s.plans.length > 1) return;
    const view = this.view!;
    const [x, y] = view.toScreen(top.x, top.y);
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.strokeStyle = SPOT;
    ctx.lineWidth = 3;
    ctx.stroke();
    this.placeTag(ctx, copy.lab.usuallyHere, x, y, SPOT);
  }

  /** Callout names, placed so they don't hit walls, the route, the site letters or each other. */
  private drawCallouts(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    const map = s.map!;
    ctx.font = `600 ${fz(11)}px "Archivo Variable", sans-serif`;
    if (!this.labels.length) {
      const placed: Label[] = [];
      const routePts: [number, number][] = [];
      for (const p of s.plans) for (let k = 0; k < p.path.xy.length; k += 2) routePts.push(view.toScreen(p.path.xy[k], p.path.xy[k + 1]));
      const sites = this.siteCenters.map((c) => view.toScreen(c.x, c.y));
      for (const c of map.callouts) {
        if (c.region === "Site") continue;
        const text = calloutLabel(map, c);
        const w = ctx.measureText(text).width + 6;
        const h = 14;
        let best: Label | null = null;
        const [cx, cy] = view.toScreen(c.x, c.y);
        // near the place first, then further out; if the route fills the corridor, sit on the
        // route rather than leave the place unnamed (the halo keeps it readable)
        for (const strict of [true, false]) {
          for (const [ox, oy] of LABEL_OFFSETS) {
            const lb = { text, x: cx + ox, y: cy + oy, w, h };
            if (!this.labelFits(lb, strict ? routePts : [], sites, placed)) continue;
            best = lb;
            break;
          }
          if (best) break;
        }
        if (best) placed.push(best);
      }
      this.labels = placed;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const tags = [...this.lastTags];
    for (const sm of s.smokes) {
      const [x, y] = view.toScreen(sm.x, sm.y);
      const r = sm.r * view.scale;
      tags.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });
    }
    if (s.usualSpot && s.playback.mode === "done") {
      const [x, y] = view.toScreen(s.usualSpot.x, s.usualSpot.y);
      tags.push({ x: x - 17, y: y - 17, w: 34, h: 34 });
    }
    for (const l of this.labels) {
      if (tags.some((t) => l.x + l.w / 2 > t.x - 2 && l.x - l.w / 2 < t.x + t.w + 2 && l.y + l.h / 2 > t.y - 2 && l.y - l.h / 2 < t.y + t.h + 2)) continue;
      ctx.strokeStyle = "rgba(255,253,248,0.95)";
      ctx.lineWidth = 3;
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = "rgba(15, 32, 70, 0.78)";
      ctx.fillText(l.text, l.x, l.y);
    }
  }

  private labelFits(l: Label, route: [number, number][], sites: [number, number][], placed: Label[]) {
    const view = this.view!;
    const walker = this.store.walker!;
    // every corner on walkable ground
    for (const [px, py] of [[l.x - l.w / 2, l.y - l.h / 2], [l.x + l.w / 2, l.y - l.h / 2], [l.x - l.w / 2, l.y + l.h / 2], [l.x + l.w / 2, l.y + l.h / 2], [l.x, l.y]]) {
      const [wx, wy] = view.toWorld(px, py);
      if (!walker.walkable(wx, wy)) return false;
    }
    for (const [px, py] of route) if (Math.abs(px - l.x) < l.w / 2 + 8 && Math.abs(py - l.y) < l.h / 2 + 8) return false;
    for (const [px, py] of sites) if (Math.abs(px - l.x) < l.w / 2 + 18 && Math.abs(py - l.y) < l.h / 2 + 18) return false;
    for (const p of placed) if (Math.abs(p.x - l.x) < (p.w + l.w) / 2 + 4 && Math.abs(p.y - l.y) < (p.h + l.h) / 2 + 2) return false;
    return true;
  }

  invalidateLabels() {
    this.labels = [];
  }

  private fxStart = 0;
  private fxId = -1;

  /** Their setup as an area: a hatched circle, because we only know where the player stood. */
  private drawTraps(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    for (const tz of s.traps) {
      const [x, y] = view.toScreen(tz.x, tz.y);
      const r = tz.r * view.scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 75, 43, 0.14)";
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = "rgba(255, 75, 43, 0.45)";
      ctx.lineWidth = 1.5;
      for (let d = -r * 2; d < r * 2; d += 7) {
        ctx.beginPath();
        ctx.moveTo(x + d - r, y - r);
        ctx.lineTo(x + d + r, y + r);
        ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "rgba(226, 60, 30, 0.9)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      this.placeTag(ctx, `${tz.label} area`, x, y - r, "#E23C1E");
    }
  }

  private drawSmokes(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    const t = s.playback.mode === "flying" ? s.playback.t : -1;
    const fx = s.smokeFx;
    if (fx && fx.id !== this.fxId) {
      this.fxId = fx.id;
      this.fxStart = this.time;
    }
    const age = fx ? (this.reduced ? 9 : this.time - this.fxStart) : 9;
    s.smokes.forEach((sm, i) => {
      const [x, y] = view.toScreen(sm.x, sm.y);
      const landing = fx && fx.smokes.some((q) => q.id === sm.id);
      // a new smoke lands after its sightlines have been shown: it drops in and spreads
      const u = landing ? Math.max(0, Math.min(1, (age - 0.7) / 0.6)) : 1;
      if (u <= 0) return;
      const grow = 1 - Math.pow(1 - u, 3);
      const r = sm.r * view.scale * (0.35 + 0.65 * grow);
      const active = t < 0 || (t >= sm.t0 && t < sm.t1);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = active ? `rgba(110, 120, 150, ${0.62 * grow})` : "rgba(110, 120, 150, 0.2)";
      ctx.fill();
      ctx.strokeStyle = i === s.selectedSmoke ? GOLD : `rgba(255,255,255,${0.9 * grow})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    // the sightlines it blocks: drawn first, then cut where the smoke lands, then gone
    if (fx && age < 2.6 && s.playback.mode !== "flying") {
      const show = Math.min(1, age / 0.35);
      const cut = Math.max(0, Math.min(1, (age - 1.2) / 0.5));
      const fade = Math.max(0, 1 - (age - 1.9) / 0.7);
      ctx.save();
      ctx.lineCap = "round";
      for (const l of fx.lines) {
        const [ax, ay] = view.toScreen(l.ax, l.ay);
        const [dx, dy] = view.toScreen(l.dx, l.dy);
        ctx.strokeStyle = `rgba(255, 106, 31, ${0.85 * show * (age > 1.9 ? fade : 1)})`;
        ctx.lineWidth = 1.8;
        ctx.setLineDash(cut > 0 ? [6, 5 + 20 * cut] : []);
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx + (ax - dx) * show, dy + (ay - dy) * show);
        ctx.stroke();
        drawDefender(ctx, dx, dy, 4, show * (age > 1.9 ? fade : 1));
      }
      ctx.restore();
    }
  }

  /** "Find the best way in": every route faint, the leaders clear, the strongest in gold. */
  private drawWays(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const res = s.ways?.result;
    if (!res) return;
    const view = this.view!;
    const line = (xy: Float64Array) => {
      ctx.beginPath();
      for (let k = 0; k < xy.length; k += 2) {
        const [x, y] = view.toScreen(xy[k], xy[k + 1]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    };
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (!this.waysLayer || this.waysKey !== res) {
      // every route, drawn once into a layer
      const c = document.createElement("canvas");
      c.width = this.canvas.width;
      c.height = this.canvas.height;
      const g = c.getContext("2d")!;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.lineWidth = 1.2;
      g.strokeStyle = "rgba(11, 31, 75, 0.07)";
      for (const w of res.routes) {
        g.beginPath();
        for (let k = 0; k < w.xy.length; k += 2) {
          const [x, y] = view.toScreen(w.xy[k], w.xy[k + 1]);
          if (k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      this.waysLayer = c;
      this.waysKey = res;
    }
    ctx.drawImage(this.waysLayer, 0, 0, this.layout.w, this.layout.h);
    const top = res.groups.slice(0, 6);
    const hover = s.ways!.hover;
    top.forEach((g, i) => {
      if (i === 0 || i === hover) return;
      line(res.routes[g.best].xy);
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = hover >= 0 ? "rgba(11, 31, 75, 0.35)" : "rgba(11, 31, 75, 0.6)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    });
    for (const i of hover > 0 ? [0, hover] : [0]) {
      const g = top[i];
      if (!g) continue;
      line(res.routes[g.best].xy);
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = i === 0 ? GOLD : INK;
      ctx.lineWidth = 4.5;
      ctx.stroke();
    }
    ctx.restore();
  }
  private waysLayer: HTMLCanvasElement | null = null;
  private waysKey: unknown = null;

  // ---------- Improve this attack ----------

  /** Each candidate route is drawn by a small dot. Spotted: the dot turns orange and its line fades. */
  private drawWaves(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const res = s.search.result!;
    const t = s.search.t;
    const waves = searchWaves(res);
    const w = Math.min(waves.length - 1, Math.floor(t / WAVE));
    const tw = t - w * WAVE;
    const fly = WAVE * 0.9;
    const view = this.view!;
    const wave = waves[w];
    const final = w === waves.length - 1;
    const many = wave.length > 40;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    wave.forEach((c, i) => {
      if (!c.xy) return;
      const pts: [number, number][] = [];
      for (let k = 0; k < c.xy.length; k += 2) pts.push(view.toScreen(c.xy[k], c.xy[k + 1]));
      let total = 0;
      for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const stopAt = final ? total : total * Math.max(0.04, Math.min(1, c.train));
      const progress = final ? easeOut(Math.min(1, tw / fly)) : Math.min(1, tw / fly) * (0.95 + (i % 7) * 0.01);
      const travelled = Math.min(stopAt, total * progress);
      const stopped = !final && travelled >= stopAt - 0.5;
      const since = stopped ? tw - (stopAt / total) * fly : 0;
      const fade = final ? 1 : stopped ? Math.max(0, 1 - since / 2.2) : 1;
      if (fade <= 0) return;
      // the line the dot has drawn so far
      ctx.beginPath();
      let acc = 0;
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) {
        const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (acc + seg >= travelled) {
          const f = seg ? (travelled - acc) / seg : 0;
          ctx.lineTo(pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f);
          break;
        }
        ctx.lineTo(pts[k][0], pts[k][1]);
        acc += seg;
      }
      if (final) {
        ctx.strokeStyle = "rgba(255,255,255,0.95)";
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 5;
      } else {
        ctx.strokeStyle = `rgba(30, 70, 160, ${(many ? 0.42 : 0.7) * fade})`;
        ctx.lineWidth = many ? 1.6 : 2.4;
      }
      ctx.stroke();
      const p = along(pts, travelled);
      if (!p) return;
      if (final) drawAttacker(ctx, p.x, p.y, p.heading, 7, INK);
      else {
        ctx.globalAlpha = fade;
        ctx.beginPath();
        ctx.arc(p.x, p.y, many ? 2.8 : 3.6, 0, Math.PI * 2);
        ctx.fillStyle = stopped ? SPOT : INK;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });
  }

  // ---------- the Start to Site bar above the map ----------

  private drawBar(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const B = this.layout.bar;
    const plan = s.plan;
    if (!plan || s.plans.length > 1) return;
    const pb = s.playback;
    const y = B.y + 18;
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(B.x, y - 1.5, B.w, 3);
    // start and site ends
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(B.x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(B.x + B.w, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
    ctx.font = `600 ${fz(12.5)}px "Archivo Variable", sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.textAlign = "left";
    ctx.fillText(copy.lab.stripStart, B.x - 4, y + 10);
    ctx.textAlign = "right";
    ctx.fillText(copy.lab.stripEnd, B.x + B.w + 6, y + 10);
    if (pb.mode === "idle" || s.search.phase === "animating") return;
    ctx.textAlign = "center";
    ctx.fillText(copy.lab.strip, B.x + B.w / 2, y + 10);
    // one dot for every round that spotted you, where along the route it happened. Dots stack up
    // to a few rows; past that they spread sideways, so every round keeps its own dot.
    const ds: number[] = [];
    s.results.forEach((res, r) => {
      if (!s.incl[r] || res.outcome !== "crash") return;
      if (pb.mode === "flying" && !this.fired[r]) return;
      ds.push(plan.dist[Math.min(plan.dist.length - 1, res.step)] / Math.max(1, plan.length));
    });
    ds.sort((a, b) => a - b);
    const z = uiScale();
    const pitch = 4.6 * z;
    const rows = 6;
    const cols = Math.max(1, Math.floor(B.w / pitch));
    const fill = new Uint8Array(cols + 1);
    ctx.fillStyle = SPOT;
    for (const d of ds) {
      const want = Math.min(cols, Math.round(d * cols));
      let c = want;
      for (let off = 0; off <= cols; off++) {
        const l = want - off;
        const r2 = want + off;
        if (l >= 0 && fill[l] < rows) {
          c = l;
          break;
        }
        if (r2 <= cols && fill[r2] < rows) {
          c = r2;
          break;
        }
      }
      const row = fill[c]++;
      ctx.beginPath();
      ctx.arc(B.x + c * pitch, y - 7 * z - row * pitch, 1.9 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    // where the attacker is now, or how far you get on average
    if (pb.mode === "flying") {
      const k = Math.min(plan.timed.steps - 1, Math.floor(pb.t / STEP));
      drawAttacker(ctx, B.x + (plan.dist[k] / Math.max(1, plan.length)) * B.w, y, Math.PI / 2, 5.5);
    } else if (s.progress) {
      const x = B.x + s.progress.share * B.w;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(x - 1.5, y - 14, 3, 18);
    }
  }

  // ---------- pointer ----------

  private local(e: PointerEvent | MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private hitPoint(px: number, py: number) {
    const plan = this.store.plan;
    const view = this.view;
    if (!plan || !view || !this.editable) return -1;
    let best = -1;
    let bd = 14;
    plan.route.points.forEach((p, i) => {
      const [x, y] = view.toScreen(p.x, p.y);
      const d = Math.hypot(x - px, y - py);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private hitSmoke(px: number, py: number) {
    const view = this.view;
    if (!view) return -1;
    let hit = -1;
    this.store.smokes.forEach((sm, i) => {
      const [x, y] = view.toScreen(sm.x, sm.y);
      if (Math.hypot(x - px, y - py) < sm.r * view.scale) hit = i;
    });
    return hit;
  }

  private down = (e: PointerEvent) => {
    const [px, py] = this.local(e);
    const s = this.store;
    if (this.smokeMode && this.inMap(px, py) && this.view) {
      const [wx, wy] = this.view.toWorld(px, py);
      this.onSmoke?.(wx, wy);
      return;
    }
    if (this.drawMode && this.inMap(px, py)) {
      this.sketch = [[px, py]];
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    const p = this.hitPoint(px, py);
    if (p >= 0) {
      s.selectedPoint = p;
      this.drag = { kind: "point", i: p };
      this.canvas.setPointerCapture(e.pointerId);
      s.emit();
      return;
    }
    const sm = this.hitSmoke(px, py);
    if (sm >= 0) {
      s.selectedSmoke = sm;
      this.drag = { kind: "smoke", i: sm };
      this.canvas.setPointerCapture(e.pointerId);
      s.emit();
    }
  };

  private inMap(px: number, py: number) {
    const M = this.layout.map;
    return px >= M.x && px <= M.x + M.w && py >= M.y && py <= M.y + M.h;
  }

  private move = (e: PointerEvent) => {
    const [px, py] = this.local(e);
    const s = this.store;
    const view = this.view;
    if (!view) return;
    if (this.sketch) {
      const last = this.sketch[this.sketch.length - 1];
      if (Math.hypot(px - last[0], py - last[1]) > 6) this.sketch.push([px, py]);
      return;
    }
    if (this.drag) {
      const [wx, wy] = view.toWorld(px, py);
      if (this.drag.kind === "point") s.movePoint(this.drag.i, wx, wy);
      else s.moveSmoke(this.drag.i, wx, wy);
      this.labels = [];
      return;
    }
    this.hover = this.hitPoint(px, py);
    this.canvas.style.cursor = this.drawMode || this.smokeMode ? "crosshair" : this.hover >= 0 || this.hitSmoke(px, py) >= 0 ? "grab" : "default";
  };

  private up = () => {
    if (this.sketch) {
      const pts = this.sketch;
      this.sketch = null;
      if (pts.length > 3 && this.view) this.onSketch?.(pts.map(([x, y]) => this.view!.toWorld(x, y)));
      this.labels = [];
    }
    this.drag = null;
  };

  private dbl = (e: MouseEvent) => {
    if (!this.editable) return;
    const [px, py] = this.local(e);
    const s = this.store;
    const plan = s.plan;
    const view = this.view;
    if (!plan || !view) return;
    const pts = plan.route.points;
    let best = -1;
    let bd = 16;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = view.toScreen(pts[i].x, pts[i].y);
      const [bx, by] = view.toScreen(pts[i + 1].x, pts[i + 1].y);
      const dx = bx - ax;
      const dy = by - ay;
      const L2 = dx * dx + dy * dy;
      const tt = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
      const d = Math.hypot(ax + dx * tt - px, ay + dy * tt - py);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) return;
    const [wx, wy] = view.toWorld(px, py);
    const [sx, sy] = s.walker!.snap(wx, wy);
    s.setRoute({ ...plan.route, points: [...pts.slice(0, best + 1), { x: sx, y: sy, hold: 0 }, ...pts.slice(best + 1)] });
    s.selectedPoint = best + 1;
    this.labels = [];
  };
}

// ---------- helpers ----------

export const WAVE = 2.8;

export function searchWaves(res: NonNullable<LabStore["search"]["result"]>) {
  const G = res.generations.length;
  const kept = (g: number) => new Set(res.survivors[g]);
  const first = res.generations[0];
  const w1 = first.slice(0, 160);
  const w2 = res.generations[Math.min(1, G - 1)].filter((c) => kept(Math.min(1, G - 1)).has(c.id)).slice(0, 16);
  const last = res.generations[G - 1].filter((c) => kept(G - 1).has(c.id)).sort((a, b) => b.train - a.train).slice(0, 5);
  return [w1, w2, last, [res.best]];
}

export function searchTotal() {
  return WAVE * 4 + 0.6;
}

function easeOut(u: number) {
  return 1 - Math.pow(1 - u, 2.2);
}

function along(pts: [number, number][], d: number) {
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (acc + seg >= d || k === pts.length - 1) {
      const f = seg ? Math.min(1, (d - acc) / seg) : 0;
      const x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f;
      const y = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f;
      const heading = Math.atan2(pts[k][0] - pts[k - 1][0], -(pts[k][1] - pts[k - 1][1]));
      return { x, y, heading };
    }
    acc += seg;
  }
  return null;
}

/** A small rounded label with its top centre at (x, top). */
export function tag(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, color = INK) {
  ctx.font = `700 ${fz(12.5)}px "Archivo Variable", sans-serif`;
  const w = ctx.measureText(text).width + 16 * uiScale();
  const h = 22 * uiScale();
  ctx.fillStyle = color;
  roundRect(ctx, x - w / 2, top, w, h, 11);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, top + h / 2 + 0.5);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Middle of the walkable ground inside each site's outline. */
export function siteCentres(map: MapData) {
  const { nx, ny, x0, y0, fine } = map.grid;
  return map.sites.map((s) => {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < nx; i += 2)
      for (let j = 0; j < ny; j += 2) {
        if (!map.fineMask[i * ny + j]) continue;
        const x = x0 + (i + 0.5) * fine;
        const y = y0 + (j + 0.5) * fine;
        if (!pointInRing(x, y, s.hull)) continue;
        sx += x;
        sy += y;
        n++;
      }
    return { letter: s.letter, x: n ? sx / n : s.center[0], y: n ? sy / n : s.center[1] };
  });
}
