import { drawPlane, SPOTTED_COLORS } from "../brand";
import { STEP } from "../engine/route";
import { survival } from "../engine/progress";
import type { MapData } from "../engine/types";
import { drawIsland, pointInRing, type IslandLayer } from "../render/island";
import { Sky } from "../render/sky";
import { mapBounds, View } from "../render/view";
import { copy } from "../copy";
import { defenderPos } from "./danger";
import type { LabStore } from "./store";

const INK = "#0B1F4B";
const SPOT = "#FF6A1F";
const GOLD = "#FFB020";

export interface StageLayout {
  w: number;
  h: number;
  map: { x: number; y: number; w: number; h: number };
  side: { x: number; y: number; w: number; h: number };
  tape: { x: number; y: number; h: number };
  strip: { x: number; y: number; w: number };
  compact: boolean;
}

export function stageLayout(w: number, h: number): StageLayout {
  const compact = w < 1100;
  const header = 64;
  if (compact) {
    const mh = Math.min(h * 0.56, w);
    return {
      w,
      h,
      compact,
      map: { x: 12, y: header + 8, w: w - 24, h: mh },
      side: { x: 20, y: header + mh + 30, w: w - 40, h: h - header - mh - 40 },
      tape: { x: w - 10, y: header + 20, h: mh - 40 },
      strip: { x: 24, y: header + mh + 14, w: w - 48 },
    };
  }
  const sideW = Math.max(360, Math.min(520, w * 0.3));
  const bottom = 128;
  const map = { x: 32, y: header + 8, w: w - sideW - 96, h: h - header - bottom - 8 };
  return {
    w,
    h,
    compact,
    map,
    side: { x: map.x + map.w + 40, y: header + 24, w: sideW, h: h - header - 48 },
    tape: { x: w - 18, y: header + 30, h: h - header - 80 },
    strip: { x: map.x + 24, y: h - bottom + 4, w: map.w - 48 },
  };
}

interface Label {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Wreck {
  r: number;
  x: number;
  y: number;
  heading: number;
  dx: number;
  dy: number;
  age: number;
}

/** Deterministic per-round formation offsets, so the swarm looks the same every launch. */
function formation(r: number) {
  const a = Math.sin(r * 12.9898) * 43758.5453;
  const b = Math.sin(r * 78.233) * 12543.123;
  return { side: (a - Math.floor(a)) * 2 - 1, lag: b - Math.floor(b) };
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
  alt = 0.35;
  private fired = new Uint8Array(0);
  private wrecks: Wreck[] = [];
  private playId = -1;
  private speed = 4;
  private labels: Label[] = [];
  private siteCenters: { letter: string; x: number; y: number }[] = [];
  private trails = new Map<number, Path2D>();
  private drag: { kind: "point" | "smoke"; i: number } | null = null;
  private sketch: [number, number][] | null = null;
  hover = -1;
  paused = false;
  reduced = false;
  editable = false;
  drawMode = false;
  onSketch: ((pts: [number, number][]) => void) | null = null;
  onFrame: ((alt: number, left: number, total: number) => void) | null = null;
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
    this.sky.cloudClip = L.compact ? { x: 0, y: L.map.y, w, h: L.map.h } : { x: 0, y: 0, w: L.side.x - 20, h: L.strip.y - 14 };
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
    this.view = new View(map.transform, L.map, mapBounds(map), 0.03);
    this.island = drawIsland(map, this.view, L.w, L.h, this.dpr);
    this.siteCenters = siteCentres(map);
    this.labels = [];
    this.trails.clear();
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
      this.wrecks = [];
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
      const base = Math.max(2.5, Math.min(10, dur / 5.6));
      const target = this.reduced ? base * 1.6 : base * (ahead >= 8 ? 0.5 : ahead >= 3 ? 0.7 : ahead >= 1 ? 0.9 : 1.5);
      this.speed += (target - this.speed) * Math.min(1, dt * 5);
      pb.t = Math.min(dur, pb.t + dt * this.speed);
      for (let r = 0; r < R; r++) {
        if (!s.incl[r]) continue;
        const res = s.results[r];
        if (res.outcome === "crash" && !this.fired[r] && res.step * STEP <= pb.t) {
          this.fired[r] = 1;
          this.spot(r);
        }
      }
      if (pb.t >= dur) {
        pb.mode = "done";
        this.onSettle?.();
        s.emit();
      }
    }
    for (let r = 0; r < R; r++) {
      if (!s.incl[r]) continue;
      total++;
      if (!(s.results[r].outcome === "crash" && (this.fired[r] || pb.mode === "done"))) left++;
    }
    for (const w of this.wrecks) w.age += dt;
    this.wrecks = this.wrecks.filter((w) => w.age < 1.6);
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
    if (pb.mode === "idle" && !s.launched) target = 0.42;
    if (pb.mode === "flying" && s.progress) {
      const plan = s.plan!;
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
    this.onFrame?.(this.alt, left, total);
  }

  private spot(r: number) {
    const s = this.store;
    const view = this.view;
    if (!view || !s.map || !s.team) return;
    const res = s.results[r];
    const plan = s.plans[Math.max(0, res.route)];
    const pos = this.planePos(plan, res.step * STEP, r);
    const dp = defenderPos(s.map, s.team, r, res.defender, res.step * STEP);
    const [dx, dy] = dp ? view.toScreen(dp[0], dp[1]) : [pos.x, pos.y];
    this.wrecks.push({ r, x: pos.x, y: pos.y, heading: pos.heading, dx, dy, age: 0 });
  }

  /** Screen position and heading of round r's plane at time t along a plan, in formation. */
  private planePos(plan: NonNullable<LabStore["plan"]>, t: number, r: number) {
    const view = this.view!;
    const f = formation(r);
    const tt = Math.max(0, t - f.lag * 0.45);
    const k = Math.min(plan.timed.steps - 1, Math.floor(tt / STEP));
    const k2 = Math.min(plan.timed.steps - 1, k + 1);
    const u = Math.min(1, tt / STEP - k);
    const wx = plan.timed.pos[2 * k] + (plan.timed.pos[2 * k2] - plan.timed.pos[2 * k]) * u;
    const wy = plan.timed.pos[2 * k + 1] + (plan.timed.pos[2 * k2 + 1] - plan.timed.pos[2 * k + 1]) * u;
    const kb = Math.max(0, k - 3);
    const kf = Math.min(plan.timed.steps - 1, k + 3);
    const [bx, by] = view.toScreen(plan.timed.pos[2 * kb], plan.timed.pos[2 * kb + 1]);
    const [fx, fy] = view.toScreen(plan.timed.pos[2 * kf], plan.timed.pos[2 * kf + 1]);
    let heading = Math.atan2(fx - bx, -(fy - by));
    if (!Number.isFinite(heading) || (fx === bx && fy === by)) heading = this.startHeading(plan);
    const [x, y] = view.toScreen(wx, wy);
    const spread = 11;
    return { x: x + Math.cos(heading) * f.side * spread, y: y + Math.sin(heading) * f.side * spread, heading };
  }

  private startHeading(plan: NonNullable<LabStore["plan"]>) {
    const view = this.view!;
    const xy = plan.path.xy;
    const [ax, ay] = view.toScreen(xy[0], xy[1]);
    const j = Math.min(xy.length - 2, 4);
    const [bx, by] = view.toScreen(xy[j], xy[j + 1]);
    return Math.atan2(bx - ax, -(by - ay));
  }

  // ---------- drawing ----------

  private draw() {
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
    this.drawSmokes(ctx);
    if (searching) {
      this.drawRoute(ctx, s.active, true, 0.25);
      this.drawWaves(ctx);
    } else {
      if (s.search.phase === "done" && s.search.originalXY) this.drawGhostRoute(ctx, s.search.originalXY);
      s.plans.forEach((_p, i) => this.drawRoute(ctx, i, i === s.active, 1));
    }
    this.drawCallouts(ctx);
    if (!searching) {
      if (pb.mode === "flying") {
        this.drawDefenders(ctx, pb.t);
        this.drawSwarm(ctx, pb.t);
      } else if (pb.mode === "done" || s.launched) {
        this.drawSurvivors(ctx);
        this.drawSpotPin(ctx);
      } else {
        const plan = s.plan;
        const [x, y] = view.toScreen(plan.path.xy[0], plan.path.xy[1]);
        const bob = this.reduced ? 0 : Math.sin(this.time * 2.2) * 1.5;
        drawPlane(ctx, x, y + bob - 4, this.startHeading(plan), 40);
      }
      this.drawWrecks(ctx);
      if (pb.mode !== "flying") this.drawEnds(ctx);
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
    if (s.launched || pb.mode !== "idle") this.drawStrip(ctx);
  }

  private drawSiteLetters(ctx: CanvasRenderingContext2D) {
    const view = this.view!;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${Math.round(Math.max(20, view.scale * 1000))}px "Archivo Variable", sans-serif`;
    ctx.fillStyle = "rgba(226, 85, 43, 0.82)";
    for (const c of this.siteCenters) {
      const [x, y] = view.toScreen(c.x, c.y);
      ctx.fillText(c.letter, x, y + 2);
    }
  }

  /** Callout names, placed so they don't hit walls, the route, the site letters or each other. */
  private drawCallouts(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    const map = s.map!;
    ctx.font = `600 11px "Archivo Variable", sans-serif`;
    if (!this.labels.length) {
      const placed: Label[] = [];
      const routePts: [number, number][] = [];
      for (const p of s.plans) for (let k = 0; k < p.path.xy.length; k += 2) routePts.push(view.toScreen(p.path.xy[k], p.path.xy[k + 1]));
      const sites = this.siteCenters.map((c) => view.toScreen(c.x, c.y));
      for (const c of map.callouts) {
        if (c.region === "Site") continue;
        const text = c.super === "Attacker Side" ? "Attacker spawn" : c.super === "Defender Side" ? "Defender spawn" : c.region;
        const w = ctx.measureText(text).width + 6;
        const h = 14;
        let best: Label | null = null;
        for (const [ox, oy] of [[0, 0], [0, -16], [0, 16], [-24, 0], [24, 0], [0, -30], [0, 30]]) {
          const [cx, cy] = view.toScreen(c.x, c.y);
          const lb = { text, x: cx + ox, y: cy + oy, w, h };
          if (!this.labelFits(lb, routePts, sites, placed)) continue;
          best = lb;
          break;
        }
        if (best) placed.push(best);
      }
      this.labels = placed;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const l of this.labels) {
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
    ctx.setLineDash(active ? [] : [6, 5]);
    ctx.stroke(p);
    ctx.setLineDash([]);
    if (active && this.editable && s.playback.mode !== "flying") {
      plan.route.points.forEach((pt, k) => {
        if (k === 0 || k === plan.route.points.length - 1) return;
        const [x, y] = view.toScreen(pt.x, pt.y);
        const on = k === s.selectedPoint || k === this.hover;
        ctx.beginPath();
        ctx.arc(x, y, on ? 7 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = on ? GOLD : INK;
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  private drawGhostRoute(ctx: CanvasRenderingContext2D, xy: Float64Array) {
    const view = this.view!;
    ctx.save();
    ctx.setLineDash([3, 7]);
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(11, 31, 75, 0.45)";
    ctx.beginPath();
    for (let k = 0; k < xy.length; k += 2) {
      const [x, y] = view.toScreen(xy[k], xy[k + 1]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** "You start here" and "Plant the bomb here". */
  private drawEnds(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    if (s.plans.length > 1) return;
    const view = this.view!;
    const plan = s.plan!;
    const xy = plan.path.xy;
    const [sx, sy] = view.toScreen(xy[0], xy[1]);
    const [ex, ey] = view.toScreen(xy[xy.length - 2], xy[xy.length - 1]);
    // goal marker
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(-7, -7, 14, 14);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.strokeRect(-7, -7, 14, 14);
    ctx.restore();
    tag(ctx, copy.lab.start, sx, sy + 30, "below");
    tag(ctx, copy.lab.goal, ex, ey - 18, "above");
  }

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
    ctx.fillStyle = "rgba(214, 52, 38, 0.32)";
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
        ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    }
  }

  private drawSwarm(ctx: CanvasRenderingContext2D, t: number) {
    const s = this.store;
    const team = s.team!;
    for (let r = 0; r < team.rounds.length; r++) {
      if (!s.incl[r] || this.fired[r]) continue;
      const res = s.results[r];
      const plan = s.plans[res.route >= 0 ? res.route : s.active];
      const p = this.planePos(plan, t, r);
      drawPlane(ctx, p.x, p.y, p.heading, 17, undefined, 1, true);
    }
  }

  private drawWrecks(ctx: CanvasRenderingContext2D) {
    for (const w of this.wrecks) {
      const snap = Math.min(1, w.age / 0.12);
      const lineA = Math.max(0, 1 - w.age / 0.9);
      if (lineA > 0) {
        ctx.strokeStyle = `rgba(255, 106, 31, ${lineA})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(w.dx, w.dy);
        ctx.lineTo(w.dx + (w.x - w.dx) * snap, w.dy + (w.y - w.dy) * snap);
        ctx.stroke();
        ctx.fillStyle = `rgba(214, 52, 38, ${lineA})`;
        ctx.fillRect(w.dx - 3, w.dy - 3, 6, 6);
      }
      const fade = w.age < 0.35 ? 1 : Math.max(0, 1 - (w.age - 0.35) / 1.2);
      drawPlane(ctx, w.x, w.y, w.heading, 17, SPOTTED_COLORS, fade, false);
    }
  }

  /** After a launch: the planes that got all the way, parked at the goal. */
  private drawSurvivors(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const team = s.team!;
    const plan = s.plan!;
    let n = 0;
    for (let r = 0; r < team.rounds.length; r++) if (s.incl[r] && s.results[r].outcome !== "crash") n++;
    if (!n) return;
    for (let r = 0, i = 0; r < team.rounds.length && i < 24; r++) {
      if (!s.incl[r] || s.results[r].outcome === "crash") continue;
      const p = this.planePos(plan, plan.timed.end, r);
      drawPlane(ctx, p.x, p.y, p.heading, 17, undefined, 1, true);
      i++;
    }
  }

  /** The one place they usually spot you. */
  private drawSpotPin(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const top = s.spots[0];
    if (!top || s.plans.length > 1 || s.search.phase === "animating") return;
    const view = this.view!;
    const [x, y] = view.toScreen(top.x, top.y);
    const pulse = this.reduced ? 0 : (Math.sin(this.time * 2.4) + 1) / 2;
    ctx.beginPath();
    ctx.arc(x, y, 13 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = SPOT;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = SPOT;
    ctx.fill();
    tag(ctx, copy.lab.usuallyHere, x, y - 24, "above", SPOT);
  }

  private drawSmokes(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    const t = s.playback.mode === "flying" ? s.playback.t : -1;
    s.smokes.forEach((sm, i) => {
      const [x, y] = view.toScreen(sm.x, sm.y);
      const r = sm.r * view.scale;
      const active = t < 0 || (t >= sm.t0 && t < sm.t1);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = active ? "rgba(110, 120, 150, 0.62)" : "rgba(110, 120, 150, 0.2)";
      ctx.fill();
      ctx.strokeStyle = i === s.selectedSmoke ? GOLD : "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  // ---------- Improve this attack ----------

  private trail(id: number, xy: Float64Array): Path2D {
    let p = this.trails.get(id);
    if (!p) {
      const view = this.view!;
      p = new Path2D();
      for (let k = 0; k < xy.length; k += 2) {
        const [x, y] = view.toScreen(xy[k], xy[k + 1]);
        if (k === 0) p.moveTo(x, y);
        else p.lineTo(x, y);
      }
      this.trails.set(id, p);
    }
    return p;
  }

  /** Waves of planes fly candidate routes in place. Each stops where that route usually gets spotted. */
  private drawWaves(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const res = s.search.result!;
    const t = s.search.t;
    const waves = searchWaves(res);
    const w = Math.min(waves.length - 1, Math.floor(t / WAVE));
    const tw = t - w * WAVE;
    const fly = WAVE * 0.8;
    const view = this.view!;
    const wave = waves[w];
    const final = w === waves.length - 1;
    wave.forEach((c, i) => {
      if (!c.xy) return;
      const xy = c.xy;
      // screen polyline length
      const pts: [number, number][] = [];
      for (let k = 0; k < xy.length; k += 2) pts.push(view.toScreen(xy[k], xy[k + 1]));
      let total = 0;
      for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const stopAt = final ? total : total * Math.max(0.04, Math.min(1, c.train));
      // every plane flies at the same speed; the ones that go further are the better routes
      const progress = final ? easeOut(Math.min(1, tw / fly)) : Math.min(1, tw / fly) * (0.96 + (i % 5) * 0.01);
      const travelled = Math.min(stopAt, total * progress);
      const stopped = !final && travelled >= stopAt - 0.5;
      const sinceStop = stopped ? tw - (stopAt / total) * fly : 0;
      const fade = final ? 1 : stopped ? Math.max(0, 1 - sinceStop / 1.6) : 1;
      // the line it has drawn so far
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = final ? GOLD : `rgba(46, 95, 184, ${0.55 * fade})`;
      ctx.lineWidth = final ? 5 : 2;
      ctx.setLineDash([travelled, 1e6]);
      ctx.stroke(this.trail(c.id, xy));
      ctx.restore();
      // the plane
      const p = along(pts, travelled);
      if (!p) return;
      if (stopped && !final) {
        const orange = sinceStop < 0.4;
        if (fade > 0) drawPlane(ctx, p.x, p.y, p.heading, 15, orange ? SPOTTED_COLORS : undefined, fade, true);
      } else {
        drawPlane(ctx, p.x, p.y, p.heading, final ? 26 : 15, undefined, 1, true);
      }
    });
  }

  // ---------- altitude tape and the route strip ----------

  /** "When they spot you": the route from start to goal, with a tick for each round, at the distance it was spotted. */
  private drawStrip(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const S = this.layout.strip;
    const plan = s.plan;
    if (!plan || s.plans.length > 1) return;
    const pb = s.playback;
    const y = S.y + 20;
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.fillRect(S.x, y, S.w, 2);
    const bins = new Map<number, number>();
    const nb = 60;
    s.results.forEach((res, r) => {
      if (!s.incl[r] || res.outcome !== "crash") return;
      if (pb.mode === "flying" && !this.fired[r]) return;
      const d = plan.dist[Math.min(plan.dist.length - 1, res.step)] / Math.max(1, plan.length);
      const b = Math.min(nb - 1, Math.floor(d * nb));
      bins.set(b, (bins.get(b) ?? 0) + 1);
    });
    let max = 1;
    for (const v of bins.values()) max = Math.max(max, v);
    const bw = S.w / nb;
    for (const [b, v] of bins) {
      const h = Math.max(2, (v / max) * 26);
      ctx.fillStyle = SPOT;
      ctx.fillRect(S.x + b * bw + 1, y - h - 2, Math.max(1, bw - 2), h);
    }
    // start and goal ends
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(S.x - 1, y - 6, 2, 14);
    ctx.save();
    ctx.translate(S.x + S.w, y + 1);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-4, -4, 8, 8);
    ctx.restore();
    ctx.font = `600 12px "Archivo Variable", sans-serif`;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText(copy.lab.strip, S.x + S.w / 2 - ctx.measureText(copy.lab.strip).width / 2, y + 10);
    ctx.fillText(copy.lab.stripStart, S.x - 4, y + 10);
    ctx.textAlign = "right";
    ctx.fillText(copy.lab.stripEnd, S.x + S.w + 6, y + 10);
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
    this.canvas.style.cursor = this.drawMode ? "crosshair" : this.hover >= 0 || this.hitSmoke(px, py) >= 0 ? "grab" : "default";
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
  const pick = (arr: typeof res.generations[0], n: number) => {
    const step = Math.max(1, Math.floor(arr.length / n));
    return arr.filter((_, i) => i % step === 0).slice(0, n);
  };
  const w1 = pick(res.generations[0], 56);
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

function tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, where: "above" | "below", color = INK) {
  ctx.font = `700 12.5px "Archivo Variable", sans-serif`;
  const w = ctx.measureText(text).width + 16;
  const h = 22;
  const top = where === "above" ? y - h : y;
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
