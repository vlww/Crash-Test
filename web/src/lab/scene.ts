import { STEP } from "../engine/route";
import { drawIsland, type IslandLayer } from "../render/island";
import { Sky } from "../render/sky";
import { mapBounds, View } from "../render/view";
import { dangerSpots, defenderPos, type DangerSpot } from "./danger";
import { labLayout, type LabLayout } from "./layout";
import type { LabStore } from "./store";

const INK = "#0B1F4D";
const GEN_DUR = 1.15;
const SEARCH_TOTAL = GEN_DUR * 4 + 1.4;
const CRASH = "#FF4B2B";
const GHOST = "rgba(214, 52, 38, 0.42)";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  g: number;
}

interface Faller {
  r: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  life: number;
}

interface CrashFx {
  r: number;
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  age: number;
}

export interface FrameInfo {
  altitude: number; // 0..1 shown altitude
  flying: number; // rounds still in the air during a launch
  clean: number;
  tested: number;
  mode: "idle" | "flying" | "done";
  simT: number;
}

export class LabScene {
  private ctx: CanvasRenderingContext2D;
  private sky = new Sky();
  private island: IslandLayer | null = null;
  private islandKey = "";
  view: View | null = null;
  layout: LabLayout;
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private time = 0;
  private alt = 0.4;
  private particles: Particle[] = [];
  private fallers: Faller[] = [];
  private fx: CrashFx[] = [];
  private fired = new Uint8Array(0);
  private playId = -1;
  private speed = 5;
  private shake = 0;
  private hover = -1;
  private drag: { kind: "point" | "smoke" | "leave"; i: number } | null = null;
  private danger: DangerSpot[] = [];
  private trailCache = new Map<number, Path2D>();
  private trailFor = "";
  private dangerVersion = -1;
  reduced = false;
  onFrame: ((f: FrameInfo) => void) | null = null;
  onSelectRound: ((r: number) => void) | null = null;
  onSettle: (() => void) | null = null;
  drawMode = false;
  private sketch: [number, number][] | null = null;
  onSketch: ((pts: [number, number][]) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private store: LabStore,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.layout = labLayout(1440, 900);
    this.reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("dblclick", this.onDbl);
    canvas.addEventListener("contextmenu", this.onContext);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointerdown", this.onDown);
    this.canvas.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("dblclick", this.onDbl);
    this.canvas.removeEventListener("contextmenu", this.onContext);
  }

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.layout = labLayout(w, h);
    this.sky.resize(w, h);
    const L = this.layout;
    this.sky.cloudClip = L.compact ? { x: 0, y: L.map.y, w, h: L.map.h } : { x: 0, y: L.map.y, w: L.panel.x - 24, h: L.timeline.y - L.map.y - 34 };
    this.islandKey = "";
  }

  private ensureIsland() {
    const map = this.store.map;
    if (!map) return;
    const L = this.layout;
    const key = `${map.map}:${L.w}x${L.h}:${this.dpr}`;
    if (key === this.islandKey) return;
    this.view = new View(map.transform, L.map, mapBounds(map), 0.03);
    this.island = drawIsland(map, this.view, L.w, L.h, this.dpr);
    this.islandKey = key;
  }

  // ---------- frame loop ----------

  paused = false;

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
    const pb = s.playback;
    const team = s.team;
    if (!team) return;
    const R = team.rounds.length;
    if (this.fired.length !== R) this.fired = new Uint8Array(R);
    if (pb.id !== this.playId) {
      this.playId = pb.id;
      this.fired.fill(0);
      this.fx = [];
      this.fallers = [];
      this.particles = [];
      this.speed = 5;
    }
    let flying = 0;
    if (pb.mode === "flying") {
      const dur = s.duration + 0.75;
      // crash density just ahead sets the pace: quiet stretches fly by, big hits slow down
      let ahead = 0;
      for (let r = 0; r < R; r++) {
        if (!s.incl[r] || this.fired[r]) continue;
        const res = s.results[r];
        if (res.outcome === "crash") {
          const tc = res.step * STEP;
          if (tc >= pb.t && tc < pb.t + 1.2) ahead++;
        }
      }
      // fixed real-time budget (about 7 s), slowed on the big hits
      const base = Math.max(3, Math.min(12, dur / 6.2));
      const target = this.reduced ? base * 1.4 : base * (ahead >= 8 ? 0.3 : ahead >= 4 ? 0.45 : ahead >= 1 ? 0.75 : 1.5);
      this.speed += (target - this.speed) * Math.min(1, dt * 6);
      pb.real += dt;
      pb.t = Math.min(dur, pb.t + dt * this.speed);
      let burst = 0;
      for (let r = 0; r < R; r++) {
        if (!s.incl[r]) continue;
        const res = s.results[r];
        if (res.outcome === "crash" && !this.fired[r] && res.step * STEP <= pb.t) {
          this.fired[r] = 1;
          this.fire(r);
          burst++;
        }
      }
      if (burst >= 4 && !this.reduced) this.shake = Math.min(6, this.shake + burst * 0.6);
      if (pb.t >= dur) {
        pb.mode = "done";
        this.onSettle?.();
        s.emit();
      }
    }
    for (let r = 0; r < R; r++) {
      if (!s.incl[r]) continue;
      const res = s.results[r];
      if (res.outcome === "short") continue;
      if (pb.mode === "flying" && !this.fired[r]) flying++;
    }
    if (s.search.phase === "animating") {
      s.search.t += dt * (this.reduced ? 6 : 1);
      if (s.search.t >= SEARCH_TOTAL) s.finishSearch();
    }
    const score = s.score;
    let target = s.teamStats ? s.teamStats.rate : score.rate;
    if (pb.mode === "flying") target = score.tested ? Math.min(1, flying / score.tested) : 0;
    if (s.search.phase === "animating" && s.search.result) target = this.searchAltitude(s.search.t);
    this.alt += (target - this.alt) * Math.min(1, dt * (pb.mode === "flying" ? 10 : 4));
    this.shake *= Math.pow(0.02, dt);

    for (const p of this.particles) {
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.fallers) {
      f.vy += 900 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.vr * dt;
      f.life -= dt;
    }
    this.fallers = this.fallers.filter((f) => f.life > 0 && f.y < this.layout.h + 40);
    for (const c of this.fx) c.age += dt;
    this.fx = this.fx.filter((c) => c.age < 1.4);

    this.onFrame?.({
      altitude: this.alt,
      flying,
      clean: score.clean,
      tested: score.tested,
      mode: pb.mode,
      simT: pb.t,
    });
  }

  private fire(r: number) {
    const s = this.store;
    const view = this.view;
    if (!view || !s.team || !s.map) return;
    const res = s.results[r];
    const plan = s.plans[Math.max(0, res.route)];
    const k = Math.min(plan.timed.steps - 1, res.step);
    const ax = plan.timed.pos[2 * k];
    const ay = plan.timed.pos[2 * k + 1];
    const dp = defenderPos(s.map, s.team, r, res.defender, res.step * STEP);
    const [sx, sy] = view.toScreen(ax, ay);
    const [dx, dy] = dp ? view.toScreen(dp[0], dp[1]) : [sx, sy];
    this.fx.push({ r, ax: sx, ay: sy, dx, dy, age: 0 });
    if (!this.reduced) {
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
        const v = 60 + Math.random() * 110;
        this.particles.push({
          x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.5 + Math.random() * 0.4, max: 0.9,
          size: Math.random() < 0.3 ? 4 : 3, color: Math.random() < 0.5 ? CRASH : "#FFD447", g: 380,
        });
      }
    }
    // the round's square drops out of the formation
    const slot = this.reduced ? null : this.slot(r);
    if (slot) {
      this.fallers.push({
        r, x: slot.x, y: slot.y, vx: (Math.random() - 0.5) * 90, vy: -120 - Math.random() * 60,
        rot: 0, vr: (Math.random() - 0.5) * 9, life: 2.4,
      });
      if (!this.reduced) {
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: slot.x + slot.s / 2, y: slot.y + slot.s / 2, vx: (Math.random() - 0.5) * 140, vy: -Math.random() * 120,
            life: 0.7, max: 0.7, size: 2, color: "#FFFFFF", g: 600,
          });
        }
      }
    }
  }

  // ---------- formation ----------

  private formationGrid() {
    const s = this.store;
    const team = s.team;
    if (!team) return null;
    const idx: number[] = [];
    for (let r = 0; r < team.rounds.length; r++) if (s.incl[r]) idx.push(r);
    const F = this.layout.formation;
    const n = Math.max(1, idx.length);
    // largest square (up to 22 px) that fits n squares in the box
    let size = 22;
    let cols = Math.max(1, Math.floor(F.w / size));
    while (size > 6 && Math.ceil(n / cols) * size > F.h) {
      size--;
      cols = Math.max(1, Math.floor(F.w / size));
    }
    const gap = Math.max(2, Math.round(size * 0.22));
    const usedH = Math.ceil(n / cols) * size;
    if (usedH !== this.formationH) {
      this.formationH = usedH;
      this.onFormation?.(usedH);
    }
    const pos = new Map<number, number>();
    idx.forEach((r, i) => pos.set(r, i));
    return { idx, cols, size, gap, pos, F };
  }

  private slot(r: number): { x: number; y: number; s: number } | null {
    const g = this.formationGrid();
    if (!g) return null;
    const i = g.pos.get(r);
    if (i === undefined) return null;
    const col = i % g.cols;
    const row = Math.floor(i / g.cols);
    return { x: g.F.x + col * g.size, y: g.F.y + row * g.size, s: g.size - g.gap };
  }

  slotAt(px: number, py: number): number {
    const g = this.formationGrid();
    if (!g) return -1;
    const col = Math.floor((px - g.F.x) / g.size);
    const row = Math.floor((py - g.F.y) / g.size);
    if (col < 0 || col >= g.cols || row < 0) return -1;
    const i = row * g.cols + col;
    return g.idx[i] ?? -1;
  }

  // ---------- drawing ----------

  private draw() {
    const ctx = this.ctx;
    const s = this.store;
    const L = this.layout;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.sky.draw(ctx, this.alt, this.time, this.reduced);
    if (!s.map || !s.team) return;
    this.ensureIsland();
    const view = this.view!;
    ctx.save();
    if (this.shake > 0.2) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    if (this.island) ctx.drawImage(this.island.canvas as HTMLCanvasElement, 0, 0, L.w, L.h);
    this.drawLabels(ctx);
    const pb = s.playback;
    if (pb.mode !== "flying") this.drawCrashMarks(ctx);
    this.drawSmokes(ctx);
    if (s.search.phase === "animating") this.drawSearch(ctx);
    if (s.search.phase === "done" && s.search.originalXY) this.drawGhostPath(ctx, s.search.originalXY);
    s.plans.forEach((_p, i) => this.drawRoute(ctx, i, i === s.active));
    if (pb.mode === "flying") {
      this.drawGhosts(ctx, pb.t);
      this.drawFx(ctx);
      s.plans.forEach((p) => this.drawAttacker(ctx, p.timed.pos, p.timed.steps, pb.t));
    } else if (s.selectedRound >= 0 && s.team && s.selectedRound < s.team.rounds.length) {
      this.drawReplay(ctx, s.selectedRound);
    } else {
      this.drawDanger(ctx);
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
    ctx.restore();
    this.drawParticles(ctx);
    this.drawFormation(ctx);
    this.drawTape(ctx);
    this.drawTimeline(ctx);
    void view;
  }

  private drawLabels(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const site of s.map!.sites) {
      const [x, y] = view.toScreen(site.center[0], site.center[1]);
      ctx.font = `900 ${Math.round(Math.max(22, view.scale * 1100))}px "Archivo Variable", sans-serif`;
      ctx.fillStyle = "rgba(226, 85, 43, 0.85)";
      ctx.fillText(site.letter, x, y);
    }
    ctx.font = `600 11px "Archivo Variable", sans-serif`;
    ctx.lineJoin = "round";
    for (const c of s.map!.callouts) {
      if (c.region === "Site") continue;
      const [x, y] = view.toScreen(c.x, c.y);
      const label = c.super === "Attacker Side" ? "Attacker spawn" : c.super === "Defender Side" ? "Defender spawn" : c.region;
      ctx.strokeStyle = "rgba(251, 248, 241, 0.9)";
      ctx.lineWidth = 3;
      ctx.strokeText(label, x, y);
      ctx.fillStyle = "rgba(22, 40, 84, 0.72)";
      ctx.fillText(label, x, y);
    }
  }

  private drawRoute(ctx: CanvasRenderingContext2D, i: number, active: boolean) {
    const s = this.store;
    const view = this.view!;
    const plan = s.plans[i];
    const xy = plan.path.xy;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const pathScreen = new Path2D();
    for (let k = 0; k < xy.length; k += 2) {
      const [x, y] = view.toScreen(xy[k], xy[k + 1]);
      if (k === 0) pathScreen.moveTo(x, y);
      else pathScreen.lineTo(x, y);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = active ? 9 : 6;
    ctx.stroke(pathScreen);
    ctx.strokeStyle = active ? INK : "rgba(11,31,77,0.55)";
    ctx.lineWidth = active ? 4.5 : 3;
    ctx.stroke(pathScreen);
    // direction chevrons
    ctx.fillStyle = "#FFFFFF";
    const total = plan.path.length;
    const every = 900;
    let acc = 0;
    let next = every / 2;
    for (let k = 2; k < xy.length && active; k += 2) {
      const seg = Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]);
      while (next <= acc + seg && next < total - 300) {
        const f = (next - acc) / seg;
        const wx = xy[k - 2] + (xy[k] - xy[k - 2]) * f;
        const wy = xy[k - 1] + (xy[k + 1] - xy[k - 1]) * f;
        const [px, py] = view.toScreen(wx, wy);
        const [qx, qy] = view.toScreen(xy[k], xy[k + 1]);
        const a = Math.atan2(qy - py, qx - px);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(3, 0);
        ctx.lineTo(-2, -2.6);
        ctx.lineTo(-2, 2.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        next += every;
      }
      acc += seg;
    }
    if (s.plans.length > 1) {
      const last = plan.route.points[plan.route.points.length - 1];
      const [ex, ey] = view.toScreen(last.x, last.y);
      ctx.fillStyle = active ? INK : "rgba(11,31,77,0.7)";
      ctx.fillRect(ex + 6, ey - 20, 16, 16);
      ctx.fillStyle = "#fff";
      ctx.font = `800 11px "Archivo Variable", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), ex + 14, ey - 12);
    }
    if (!active) return;
    // waypoints
    plan.route.points.forEach((p, k) => {
      const [x, y] = view.toScreen(p.x, p.y);
      const isEnd = k === plan.route.points.length - 1;
      const isStart = k === 0;
      const sel = k === s.selectedPoint;
      const hov = k === this.hover;
      const r = isStart || isEnd ? 8 : 6;
      if (p.hold > 0) {
        ctx.beginPath();
        ctx.arc(x, y, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.min(1, p.hold / 15) * Math.PI * 2);
        ctx.strokeStyle = "#FFB020";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.beginPath();
      if (isEnd) {
        ctx.rect(x - r, y - r, r * 2, r * 2);
      } else {
        ctx.arc(x, y, r + (hov || sel ? 2 : 0), 0, Math.PI * 2);
      }
      ctx.fillStyle = isStart ? INK : "#FFFFFF";
      ctx.fill();
      ctx.lineWidth = sel ? 3.5 : 2.5;
      ctx.strokeStyle = sel ? "#FFB020" : INK;
      ctx.stroke();
    });
  }

  private drawAttacker(ctx: CanvasRenderingContext2D, pos: Float32Array, steps: number, t: number) {
    const view = this.view!;
    const f = t / STEP;
    const k = Math.min(steps - 1, Math.floor(f));
    const k2 = Math.min(steps - 1, k + 1);
    const u = Math.min(1, f - k);
    const x = pos[2 * k] + (pos[2 * k2] - pos[2 * k]) * u;
    const y = pos[2 * k + 1] + (pos[2 * k2 + 1] - pos[2 * k + 1]) * u;
    const [px, py] = view.toScreen(x, y);
    const kb = Math.max(0, k - 4);
    const [bx, by] = view.toScreen(pos[2 * kb], pos[2 * kb + 1]);
    const a = Math.atan2(py - by, px - bx) || 0;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -8);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#FFFFFF";
    ctx.stroke();
    ctx.restore();
  }

  private drawGhosts(ctx: CanvasRenderingContext2D, t: number) {
    const s = this.store;
    const view = this.view!;
    const team = s.team!;
    const map = s.map!;
    const n = team.n;
    const f = t / team.step;
    const k = Math.min(n - 1, Math.floor(f));
    const k2 = Math.min(n - 1, k + 1);
    const u = f - k;
    const unk = map.track.unknown;
    const dead = map.track.dead;
    ctx.fillStyle = GHOST;
    for (let r = 0; r < team.rounds.length; r++) {
      if (!s.incl[r] || this.fired[r]) continue;
      if (t > team.rounds[r].end) continue;
      for (let d = 0; d < 5; d++) {
        const base = (r * 10 + d) * n * 2;
        const x1 = team.tracks[base + k * 2];
        if (x1 === unk || x1 === dead) continue;
        let xv = x1;
        let yv = team.tracks[base + k * 2 + 1];
        const x2 = team.tracks[base + k2 * 2];
        if (x2 !== unk && x2 !== dead) {
          xv = x1 + (x2 - x1) * u;
          yv = yv + (team.tracks[base + k2 * 2 + 1] - yv) * u;
        }
        const [px, py] = view.toScreen(map.grid.x0 + xv * 10, map.grid.y0 + yv * 10);
        ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    }
  }

  private drawFx(ctx: CanvasRenderingContext2D) {
    for (const c of this.fx) {
      const a = Math.max(0, 1 - c.age / 1.4);
      // sightline
      ctx.strokeStyle = `rgba(255, 75, 43, ${a * 0.9})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(c.dx, c.dy);
      ctx.lineTo(c.ax, c.ay);
      ctx.stroke();
      // defender who saw it
      ctx.fillStyle = `rgba(214, 52, 38, ${a})`;
      ctx.fillRect(c.dx - 3.5, c.dy - 3.5, 7, 7);
      // flash
      if (c.age < 0.35) {
        const f = c.age / 0.35;
        ctx.strokeStyle = `rgba(255, 255, 255, ${1 - f})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(c.ax, c.ay, 6 + f * 22, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = `rgba(255, 75, 43, ${a})`;
      drawX(ctx, c.ax, c.ay, 5);
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / (p.max * 0.6)));
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawCrashMarks(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    ctx.fillStyle = "rgba(255, 75, 43, 0.55)";
    s.results.forEach((res, r) => {
      if (!s.incl[r] || res.outcome !== "crash") return;
      const plan = s.plans[Math.max(0, res.route)];
      const k = Math.min(plan.timed.steps - 1, res.step);
      const [x, y] = view.toScreen(plan.timed.pos[2 * k], plan.timed.pos[2 * k + 1]);
      const jitter = ((r * 7919) % 9) - 4;
      drawX(ctx, x + jitter * 0.8, y + (((r * 104729) % 9) - 4) * 0.8, 3.2);
    });
  }

  private drawDanger(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    if (this.dangerVersion !== s.version) {
      this.danger = s.map && s.team ? dangerSpots(s.map, s.team, s.plans, s.results, s.incl) : [];
      this.dangerVersion = s.version;
    }
    const view = this.view!;
    for (const d of this.danger) {
      const [x, y] = view.toScreen(d.x, d.y);
      const ox = x + 18;
      const oy = y - 18;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(ox, oy);
      ctx.stroke();
      ctx.fillStyle = CRASH;
      ctx.fillRect(ox - 10, oy - 10, 20, 20);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `800 12px "Archivo Variable", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(d.rank), ox, oy + 0.5);
    }
  }

  get dangerList(): DangerSpot[] {
    const s = this.store;
    if (this.dangerVersion !== s.version) {
      this.danger = s.map && s.team ? dangerSpots(s.map, s.team, s.plans, s.results, s.incl) : [];
      this.dangerVersion = s.version;
    }
    return this.danger;
  }

  private drawSmokes(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const view = this.view!;
    const t = s.playback.mode === "flying" ? s.playback.t : -1;
    s.smokes.forEach((sm, i) => {
      const [x, y] = view.toScreen(sm.x, sm.y);
      const r = sm.r * view.scale;
      const active = t < 0 || (t >= sm.t0 && t < sm.t1);
      const cell = Math.max(4, Math.round(r / 6));
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.clip();
      for (let yy = -r; yy < r; yy += cell) {
        for (let xx = -r; xx < r; xx += cell) {
          const d = Math.hypot(xx + cell / 2, yy + cell / 2) / r;
          if (d > 1) continue;
          const n = ((Math.floor(xx / cell) * 31 + Math.floor(yy / cell) * 17) & 7) / 7;
          const a = (active ? 0.72 : 0.25) * (1 - d * d * 0.5) * (0.8 + n * 0.2);
          ctx.fillStyle = `rgba(120, 128, 160, ${a})`;
          ctx.fillRect(Math.round(x + xx), Math.round(y + yy), cell, cell);
        }
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = i === s.selectedSmoke ? "#FFB020" : "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2;
      ctx.setLineDash(active ? [] : [3, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  private drawFormation(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const g = this.formationGrid();
    if (!g) return;
    const pb = s.playback;
    const done = pb.mode !== "flying";
    g.idx.forEach((r, i) => {
      const col = i % g.cols;
      const row = Math.floor(i / g.cols);
      const x = g.F.x + col * g.size;
      const y = g.F.y + row * g.size;
      const sz = g.size - g.gap;
      const res = s.results[r];
      const crashedNow = res.outcome === "crash" && (done || this.fired[r]);
      if (res.outcome === "short") {
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(x + 0.5, y + 0.5, sz - 1, sz - 1);
        ctx.setLineDash([]);
        return;
      }
      if (crashedNow) {
        ctx.strokeStyle = "rgba(255,255,255,0.4)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, sz - 1, sz - 1);
        if (this.hoverSlot === r) {
          ctx.fillStyle = "rgba(255,75,43,0.8)";
          ctx.fillRect(x, y, sz, sz);
        }
        return;
      }
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(x, y, sz, sz);
      if (done && res.outcome === "clean") {
        ctx.fillStyle = "rgba(46,155,255,0.9)";
        ctx.fillRect(x + sz * 0.3, y + sz * 0.3, sz * 0.4, sz * 0.4);
      }
    });
    for (const f of this.fallers) {
      const sz = g.size - g.gap;
      ctx.save();
      ctx.translate(f.x + sz / 2, f.y + sz / 2);
      ctx.rotate(f.rot);
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.fillStyle = CRASH;
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  hoverSlot = -1;
  formationH = 0;
  onFormation: ((h: number) => void) | null = null;

  // ---------- replay of one real round around the moment it crashed ----------

  replayT = 0;

  private drawReplay(ctx: CanvasRenderingContext2D, r: number) {
    const s = this.store;
    const team = s.team!;
    const map = s.map!;
    const view = this.view!;
    const res = s.results[r];
    if (res.outcome !== "crash") return;
    const tc = res.step * STEP;
    const span = 7;
    const t = Math.max(0, tc - 5) + ((this.time * (this.reduced ? 0 : 0.9)) % span);
    this.replayT = t;
    const plan = s.plans[Math.max(0, res.route)];
    const meta = team.rounds[r];
    ctx.save();
    ctx.fillStyle = "rgba(251, 248, 241, 0.55)";
    if (this.island) ctx.fill(this.island.floorPath, "evenodd");
    ctx.restore();
    const n = team.n;
    const f = t / team.step;
    const k = Math.min(n - 1, Math.floor(f));
    const k2 = Math.min(n - 1, k + 1);
    const u = f - k;
    ctx.font = `600 10.5px "Archivo Variable", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (let pl = 0; pl < 10; pl++) {
      const base = (r * 10 + pl) * n * 2;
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
      const isDef = pl < 5;
      const spotter = isDef && pl === res.defender;
      ctx.fillStyle = isDef ? (spotter ? CRASH : "rgba(214,52,38,0.85)") : "#2E6BE6";
      const sz = spotter ? 9 : 7;
      ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px - sz / 2, py - sz / 2, sz, sz);
      ctx.fillStyle = isDef ? "rgba(150,30,20,0.95)" : "rgba(20,50,130,0.95)";
      ctx.fillText(meta.players[pl].name, px, py - 7);
    }
    // your attacker at the same moment, and the sightline at the crash
    const kk = Math.min(plan.timed.steps - 1, Math.round(t / STEP));
    const [ax, ay] = view.toScreen(plan.timed.pos[2 * kk], plan.timed.pos[2 * kk + 1]);
    if (t >= tc) {
      const dp = defenderPos(map, team, r, res.defender, tc);
      const kc = Math.min(plan.timed.steps - 1, res.step);
      const [cx, cy] = view.toScreen(plan.timed.pos[2 * kc], plan.timed.pos[2 * kc + 1]);
      if (dp) {
        const [dx, dy] = view.toScreen(dp[0], dp[1]);
        ctx.strokeStyle = CRASH;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(cx, cy);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = CRASH;
      drawX(ctx, cx, cy, 7);
    } else {
      this.drawAttacker(ctx, plan.timed.pos, plan.timed.steps, t);
    }
    void ax;
    void ay;
  }

  // ---------- Improve this attack ----------

  private trail(id: number, xy: Float64Array): Path2D {
    const key = `${this.islandKey}`;
    if (key !== this.trailFor) {
      this.trailCache.clear();
      this.trailFor = key;
    }
    let p = this.trailCache.get(id);
    if (!p) {
      p = new Path2D();
      const view = this.view!;
      for (let k = 0; k < xy.length; k += 2) {
        const [x, y] = view.toScreen(xy[k], xy[k + 1]);
        if (k === 0) p.moveTo(x, y);
        else p.lineTo(x, y);
      }
      this.trailCache.set(id, p);
    }
    return p;
  }

  private searchAltitude(t: number): number {
    const res = this.store.search.result!;
    const g = Math.min(res.generations.length - 1, Math.floor(t / GEN_DUR));
    const best = Math.max(...res.generations[g].map((c) => c.train));
    if (t >= GEN_DUR * res.generations.length) return res.best.test ?? best;
    return best;
  }

  private drawSearch(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const res = s.search.result!;
    const t = s.search.t;
    const G = res.generations.length;
    const g = Math.min(G - 1, Math.floor(t / GEN_DUR));
    const u = Math.min(1, (t - g * GEN_DUR) / GEN_DUR);
    const final = t >= GEN_DUR * G;
    const kept = new Set(res.survivors[g]);
    const T = this.layout.tape;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (!final) {
      const pool = res.generations[g];
      pool.forEach((c, i) => {
        if (!c.xy) return;
        const appear = Math.min(1, Math.max(0, (u * 3 - (i / pool.length) * 0.8)));
        const isKept = kept.has(c.id);
        let a = 0.22 * appear;
        let dy = 0;
        if (u > 0.45 && !isKept) {
          const f = (u - 0.45) / 0.4;
          a *= Math.max(0, 1 - f);
          dy = f * f * 60;
        }
        if (isKept && u > 0.45) a = 0.25 + 0.5 * Math.min(1, (u - 0.45) / 0.3);
        if (a <= 0.01) return;
        ctx.save();
        ctx.translate(0, dy);
        ctx.strokeStyle = isKept && u > 0.45 ? `rgba(255, 176, 32, ${Math.min(1, a * 1.4)})` : `rgba(46, 107, 230, ${Math.min(1, a * 2.2)})`;
        ctx.lineWidth = isKept && u > 0.45 ? 2.6 : 1.4;
        ctx.stroke(this.trail(c.id, c.xy));
        ctx.restore();
        // altitude marker on the tape
        const y = T.y + T.h * (1 - c.train);
        ctx.fillStyle = isKept ? "rgba(255, 210, 90, 0.95)" : `rgba(255,255,255,${0.7 * (u > 0.45 ? Math.max(0, 1 - (u - 0.45) / 0.4) : appear)})`;
        ctx.fillRect(T.x - 26 - (i % 7) * 3, y + (u > 0.45 && !isKept ? ((u - 0.45) / 0.4) ** 2 * 80 : 0), 3, 3);
      });
    } else {
      const f = Math.min(1, (t - GEN_DUR * G) / (SEARCH_TOTAL - GEN_DUR * G));
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 9;
      ctx.stroke(this.trail(res.best.id, res.best.xy!));
      ctx.strokeStyle = `rgba(255, 176, 32, ${0.6 + 0.4 * f})`;
      ctx.lineWidth = 4.5;
      ctx.stroke(this.trail(res.best.id, res.best.xy!));
    }
  }

  private drawGhostPath(ctx: CanvasRenderingContext2D, xy: Float64Array) {
    const view = this.view!;
    ctx.save();
    ctx.setLineDash([3, 7]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(11, 31, 77, 0.5)";
    ctx.beginPath();
    for (let k = 0; k < xy.length; k += 2) {
      const [x, y] = view.toScreen(xy[k], xy[k + 1]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawTape(ctx: CanvasRenderingContext2D) {
    const T = this.layout.tape;
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.fillRect(T.x, T.y, 2, T.h);
    for (let i = 0; i <= 10; i++) {
      const y = T.y + T.h * (1 - i / 10);
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.fillRect(T.x - (i % 5 === 0 ? 8 : 4), Math.round(y), i % 5 === 0 ? 10 : 6, 1);
    }
    const y = T.y + T.h * (1 - this.alt);
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.moveTo(T.x - 4, y);
    ctx.lineTo(T.x - 14, y - 6);
    ctx.lineTo(T.x - 14, y + 6);
    ctx.closePath();
    ctx.fill();
    const c = this.store.ceiling;
    if (c !== null) {
      const cy = T.y + T.h * (1 - c);
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(this.layout.map.x, cy);
      ctx.lineTo(T.x, cy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private drawTimeline(ctx: CanvasRenderingContext2D) {
    const s = this.store;
    const T = this.layout.timeline;
    const plan = s.plan;
    if (!plan) return;
    const span = Math.max(30, Math.ceil((s.duration + 5) / 10) * 10);
    const tx = (t: number) => T.x + (t / span) * T.w;
    const base = T.y + T.h - 18;
    // axis
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillRect(T.x, base, T.w, 1.5);
    ctx.font = `400 11px "Departure Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let t = 0; t <= span; t += 10) {
      ctx.fillRect(tx(t), base, 1, 5);
      ctx.fillText(fmtTime(t), tx(t), base + 7);
    }
    // crash histogram: one pixel stack per half second
    const bins = new Map<number, number>();
    s.results.forEach((res, r) => {
      if (!s.incl[r] || res.outcome !== "crash") return;
      const b = Math.floor((res.step * STEP) / 0.5);
      bins.set(b, (bins.get(b) ?? 0) + 1);
    });
    const bw = Math.max(2, (0.5 / span) * T.w - 1);
    let maxBin = 1;
    for (const n of bins.values()) maxBin = Math.max(maxBin, n);
    const unit = Math.min(3, 44 / maxBin);
    for (const [b, n] of bins) {
      const x = tx(b * 0.5);
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 2 ? "rgba(255,75,43,0.85)" : "rgba(255,110,80,0.95)";
        ctx.fillRect(x, base - 3 - (i + 1) * unit, bw, Math.max(0.6, unit - (unit > 1.6 ? 1 : 0.3)));
      }
    }
    // route phases: waiting, moving, holding
    const y = base - 2;
    ctx.fillStyle = "rgba(11,31,77,0.35)";
    ctx.fillRect(tx(0), y, tx(plan.route.leave) - tx(0), 2);
    // leave handle
    const lx = tx(plan.route.leave);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(lx, base + 1);
    ctx.lineTo(lx - 7, base + 12);
    ctx.lineTo(lx + 7, base + 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // playhead
    if (s.playback.mode === "flying") {
      const px = tx(s.playback.t);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(px - 1, T.y + 4, 2, base - T.y - 4);
    }
    this.timelineScale = { x: T.x, w: T.w, span, base };
  }

  timelineScale = { x: 0, w: 1, span: 60, base: 0 };

  // ---------- pointer ----------

  private local(e: PointerEvent | MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private hitPoint(px: number, py: number): number {
    const plan = this.store.plan;
    const view = this.view;
    if (!plan || !view) return -1;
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

  private hitSmoke(px: number, py: number): number {
    const view = this.view;
    if (!view) return -1;
    let hit = -1;
    this.store.smokes.forEach((sm, i) => {
      const [x, y] = view.toScreen(sm.x, sm.y);
      if (Math.hypot(x - px, y - py) < sm.r * view.scale) hit = i;
    });
    return hit;
  }

  private onDown = (e: PointerEvent) => {
    const [px, py] = this.local(e);
    const s = this.store;
    if (!this.view) return;
    const T = this.timelineScale;
    if (py > T.base - 40 && py < T.base + 20 && px > T.x - 10 && px < T.x + T.w + 10 && py > this.layout.timeline.y - 10) {
      this.drag = { kind: "leave", i: 0 };
      this.canvas.setPointerCapture(e.pointerId);
      this.onMove(e);
      return;
    }
    if (this.drawMode && px < this.layout.map.x + this.layout.map.w) {
      this.sketch = [[px, py]];
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    const p = this.hitPoint(px, py);
    if (p >= 0) {
      s.selectedPoint = p;
      s.selectedSmoke = -1;
      this.drag = { kind: "point", i: p };
      this.canvas.setPointerCapture(e.pointerId);
      s.emit();
      return;
    }
    const sm = this.hitSmoke(px, py);
    if (sm >= 0) {
      s.selectedSmoke = sm;
      s.selectedPoint = -1;
      this.drag = { kind: "smoke", i: sm };
      this.canvas.setPointerCapture(e.pointerId);
      s.emit();
      return;
    }
    const slot = this.slotAt(px, py);
    if (slot >= 0 && s.results[slot]?.outcome === "crash") {
      this.onSelectRound?.(slot);
      return;
    }
    if (s.selectedPoint >= 0 || s.selectedSmoke >= 0) {
      s.selectedPoint = -1;
      s.selectedSmoke = -1;
      s.emit();
    }
  };

  private onMove = (e: PointerEvent) => {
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
      if (this.drag.kind === "leave") {
        const T = this.timelineScale;
        const t = ((px - T.x) / T.w) * T.span;
        s.setLeave(Math.round(t * 2) / 2);
        return;
      }
      const [wx, wy] = view.toWorld(px, py);
      if (this.drag.kind === "point") s.movePoint(this.drag.i, wx, wy);
      else s.moveSmoke(this.drag.i, wx, wy);
      return;
    }
    const h = this.hitPoint(px, py);
    const slot = this.slotAt(px, py);
    this.hoverSlot = slot >= 0 && s.results[slot]?.outcome === "crash" ? slot : -1;
    this.hover = h;
    this.canvas.style.cursor = this.drawMode ? "crosshair" : h >= 0 || this.hitSmoke(px, py) >= 0 ? "grab" : this.hoverSlot >= 0 ? "pointer" : "default";
  };

  private onUp = () => {
    if (this.sketch) {
      const pts = this.sketch;
      this.sketch = null;
      if (pts.length > 3 && this.view) {
        const world = pts.map(([x, y]) => this.view!.toWorld(x, y));
        this.onSketch?.(world);
      }
    }
    this.drag = null;
  };

  private onDbl = (e: MouseEvent) => {
    // insert a waypoint on the nearest segment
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
      const d = distToSeg(px, py, ax, ay, bx, by);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) return;
    const [wx, wy] = view.toWorld(px, py);
    const [sx, sy] = s.walker!.snap(wx, wy);
    const next = [...pts.slice(0, best + 1), { x: sx, y: sy, hold: 0 }, ...pts.slice(best + 1)];
    s.setRoute({ ...plan.route, points: next });
    s.selectedPoint = best + 1;
  };

  private onContext = (e: MouseEvent) => {
    const [px, py] = this.local(e);
    const p = this.hitPoint(px, py);
    const s = this.store;
    const plan = s.plan;
    if (p > 0 && plan && plan.route.points.length > 2 && p < plan.route.points.length - 1) {
      e.preventDefault();
      s.setRoute({ ...plan.route, points: plan.route.points.filter((_, i) => i !== p) });
      s.selectedPoint = -1;
    }
  };
}

function drawX(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const w = Math.max(1.5, r * 0.45);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-r, -w / 2, r * 2, w);
  ctx.fillRect(-w / 2, -r, w, r * 2);
  ctx.restore();
}

function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}

export function fmtTime(t: number): string {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
