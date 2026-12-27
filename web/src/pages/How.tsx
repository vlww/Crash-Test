import { useEffect, useRef, useState } from "react";
import { attackerCells, simulate } from "../engine/contact";
import { DATA_ROOT, loadMapCached, loadTeam } from "../engine/load";
import { distances, progressOf } from "../engine/progress";
import { buildPath, STEP, timeRoute, Walker } from "../engine/route";
import type { MapData, RoundResult, TeamData } from "../engine/types";
import { drawIsland, type IslandLayer } from "../render/island";
import { Sky } from "../render/sky";
import { mapBounds, View } from "../render/view";
import { drawAttacker, drawDefender, SPOT, GOLD } from "../lab/stage";
import { defenderPos } from "../lab/danger";
import { straighten } from "../lab/store";
import { copy } from "../copy";
import { Header } from "../ui/Header";

const STEPS = 10;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (u: number) => u * u * (3 - 2 * u);

interface Scene {
  map: MapData;
  team: TeamData;
  lines: number[][];
  route: { pos: Float32Array; steps: number; xy: Float64Array; dist: Float64Array; length: number };
  results: RoundResult[];
  focus: number; // the one round that spots you in step 6
  swarm: { xy: Float64Array; share: number }[];
  best: number;
  proof: { from: number; to: number; rounds: number; teams: number } | null;
}

export function How() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [step, setStep] = useState(0);
  const [credits, setCredits] = useState(false);
  const progress = useRef(0);

  // load everything the story needs: Haven, G2's rounds, the kill lines and the test results
  useEffect(() => {
    let alive = true;
    (async () => {
      const [map, how, se] = await Promise.all([
        loadMapCached("haven"),
        fetch(`${DATA_ROOT}/how.json`).then((r) => (r.ok ? r.json() : null)),
        fetch(`${DATA_ROOT}/search-eval.json`).then((r) => (r.ok ? r.json() : null)),
      ]);
      const team = await loadTeam(map, "96");
      const w = new Walker(map);
      const preset = straighten(map.presets[0]);
      const path = buildPath(w, preset);
      const timed = timeRoute(path, preset);
      const dist = distances(timed.pos, timed.steps);
      const include = new Uint8Array(team.rounds.length).fill(1);
      const sim = { pos: timed.pos, steps: timed.steps, cells: attackerCells(map, timed.pos, timed.steps), end: timed.end };
      const { results } = simulate(map, team, include, [sim], []);
      const res = results.map((r) => ({ ...r }));
      // the round for step 6: one that spots you halfway, so there's something to see first
      let focus = 0;
      let bestGap = Infinity;
      res.forEach((r, i) => {
        if (r.outcome !== "crash") return;
        const d = dist[Math.min(dist.length - 1, r.step)] / dist[dist.length - 1];
        if (Math.abs(d - 0.45) < bestGap) {
          bestGap = Math.abs(d - 0.45);
          focus = i;
        }
      });
      // the swarm: real pro routes to the same site, each stopping where it's usually spotted
      const swarm = map.library
        .filter((l) => l.site === map.presets[0].site)
        .slice(0, 90)
        .map((l) => {
          const r = straighten(l);
          const p = buildPath(w, r);
          const t = timeRoute(p, r);
          const s = { pos: t.pos, steps: t.steps, cells: attackerCells(map, t.pos, t.steps), end: t.end };
          const d = distances(t.pos, t.steps);
          const pr = progressOf(simulate(map, team, include, [s], []).results, include, d, d[t.steps - 1]);
          return { xy: p.xy, share: pr.share };
        });
      const best = swarm.reduce((b, s, i) => (s.share > swarm[b].share ? i : b), 0);
      const lines = (how?.maps?.haven?.killLines as number[][] | undefined) ?? [];
      const proof = se?.summary ? { from: se.summary.original, to: se.summary.best, rounds: se.summary.unseenRounds, teams: se.summary.opponents } : null;
      if (alive)
        setScene({
          map,
          team,
          lines,
          route: { pos: timed.pos, steps: timed.steps, xy: path.xy, dist, length: dist[dist.length - 1] },
          results: res,
          focus,
          swarm,
          best,
          proof,
        });
    })();
    return () => {
      alive = false;
    };
  }, []);

  // scroll position -> story progress (0..STEPS-1, continuous)
  useEffect(() => {
    const el = scroller.current!;
    const on = () => {
      const p = el.scrollTop / Math.max(1, el.clientHeight);
      progress.current = p;
      setStep(Math.min(STEPS - 1, Math.round(p)));
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);

  // the fixed canvas: everything is a function of progress, so scrolling back plays it backwards
  useEffect(() => {
    if (!scene) return;
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    const sky = new Sky();
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let island: IslandLayer | null = null;
    let view: View | null = null;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = c.clientWidth;
      h = c.clientHeight;
      if (!w || !h) return;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      sky.resize(w, h);
      sky.cloudClip = { x: 0, y: 0, w, h: h * 0.18 };
      const rect = w > 1100 ? { x: w * 0.36, y: 70, w: w * 0.6, h: h - 110 } : { x: 10, y: 70, w: w - 20, h: h * 0.62 };
      view = new View(scene.map.transform, rect, mapBounds(scene.map), 0.02);
      island = drawIsland(scene.map, view, w, h, dpr);
    };
    size();
    window.addEventListener("resize", size);
    let raf = 0;
    let shown = 0;
    let t = 0;
    let last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      t += dt;
      // ease the drawn progress toward the scroll position for smooth motion both ways
      shown += (progress.current - shown) * (reduced ? 1 : Math.min(1, dt * 6));
      // each step's picture is centred on its own scroll position
      const p = shown + 0.5;
      const v = view!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const night = clamp(1 - (p - 2.6) / 1.2);
      sky.draw(ctx, 0.35 + night * 0.65, t, reduced);
      ctx.fillStyle = `rgba(3, 8, 30, ${night * 0.55})`;
      ctx.fillRect(0, 0, w, h);

      // 2-3: kill lines, one, then a hundred, then all of them
      const n = p < 1 ? 0 : p < 2 ? 1 : Math.floor(Math.pow(clamp(p - 2), 1.8) * scene.lines.length) + 1;
      const glow = clamp(1 - (p - 3.2) / 0.8);
      if (n > 0 && glow > 0) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const a = n <= 1 ? 0.9 : Math.max(0.05, 0.55 / Math.sqrt(n / 40));
        ctx.strokeStyle = `rgba(150, 205, 255, ${a * glow})`;
        ctx.lineWidth = n <= 1 ? 2.5 : 1;
        ctx.beginPath();
        for (let i = 0; i < Math.min(n, scene.lines.length); i++) {
          const [ax, ay, bx, by] = scene.lines[i];
          const [px, py] = v.toScreen(ax, ay);
          const [qx, qy] = v.toScreen(bx, by);
          ctx.moveTo(px, py);
          ctx.lineTo(qx, qy);
        }
        ctx.stroke();
        ctx.restore();
        if (n === 1) {
          const [ax, ay, bx, by] = scene.lines[0];
          const [px, py] = v.toScreen(ax, ay);
          const [qx, qy] = v.toScreen(bx, by);
          drawAttacker(ctx, px, py, Math.atan2(qx - px, -(qy - py)), 7);
          drawDefender(ctx, qx, qy, 6, 1);
        }
      }
      // 4: the glow hardens into the island
      const isl = ease(clamp((p - 2.9) / 1.0));
      if (isl > 0 && island) {
        ctx.globalAlpha = isl;
        if (w && h) ctx.drawImage(island.canvas as HTMLCanvasElement, 0, 0, w, h);
        ctx.globalAlpha = 1;
      }
      const r = scene.route;
      const routeAt = (k: number) => {
        const kk = Math.max(0, Math.min(r.steps - 1, k));
        return v.toScreen(r.pos[2 * kk], r.pos[2 * kk + 1]);
      };
      // 5: an attacker runs the route
      if (p > 4 && p < 7.6) {
        const u = clamp((p - 4) / 0.5);
        const showTo = Math.floor(u * (r.steps - 1));
        const fade = clamp(1 - (p - 7) / 0.6);
        ctx.globalAlpha = fade;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 8;
        ctx.beginPath();
        for (let k = 0; k <= showTo; k++) {
          const [x, y] = routeAt(k);
          if (k) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.stroke();
        ctx.strokeStyle = "#0B1F4B";
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // 6: one real round; one of its defenders spots you
      if (p > 5 && p < 7.6) {
        const u = clamp((p - 5) / 0.3);
        const res = scene.results[scene.focus];
        const kStop = res.step;
        const k = Math.floor(u * kStop);
        const tt = k * STEP;
        for (let d = 0; d < 5; d++) {
          const dp = defenderPos(scene.map, scene.team, scene.focus, d, tt);
          if (!dp) continue;
          const [x, y] = v.toScreen(dp[0], dp[1]);
          drawDefender(ctx, x, y, 5, clamp(1 - (p - 6.5)));
        }
        const [ax, ay] = routeAt(k);
        const [bx, by] = routeAt(k + 2);
        if (u >= 1) {
          const dp = defenderPos(scene.map, scene.team, scene.focus, res.defender, kStop * STEP);
          if (dp) {
            const [dx, dy] = v.toScreen(dp[0], dp[1]);
            ctx.strokeStyle = SPOT;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(dx, dy);
            ctx.lineTo(ax, ay);
            ctx.stroke();
          }
        }
        drawAttacker(ctx, ax, ay, Math.atan2(bx - ax, -(by - ay)), 8, u >= 1 ? SPOT : "#0B1F4B");
      } else if (p > 4 && p <= 5) {
        const u = clamp((p - 4) / 0.5);
        const k = Math.floor(u * (r.steps - 1));
        const [ax, ay] = routeAt(k);
        const [bx, by] = routeAt(k + 2);
        drawAttacker(ctx, ax, ay, Math.atan2(bx - ax, -(by - ay)), 8);
      }
      // 7: every round; the orange marks build up
      if (p > 6 && p < 8.6) {
        const u = clamp((p - 6) / 0.5);
        const fade = clamp(1 - (p - 7.9) / 0.4);
        ctx.fillStyle = `rgba(255, 106, 31, ${0.75 * fade})`;
        scene.results.forEach((res, i) => {
          if (res.outcome !== "crash" || res.step > u * (r.steps - 1)) return;
          const [x, y] = routeAt(res.step);
          ctx.beginPath();
          ctx.arc(x + (((i * 7919) % 11) - 5) * 0.8, y + (((i * 104729) % 11) - 5) * 0.8, 3.4, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      // 8: the swarm finds a better way
      if (p > 7 && p < 9.6) {
        const u = clamp((p - 7) / 0.6);
        // the others fade once the proof comes up; the winner stays until the last step
        const fade = clamp(1 - (p - 7.9) / 0.4);
        const winFade = clamp(1 - (p - 9.1) / 0.5);
        scene.swarm.forEach((s, i) => {
          if (fade <= 0 && i !== scene.best) return;
          const pts: [number, number][] = [];
          for (let k = 0; k < s.xy.length; k += 2) pts.push(v.toScreen(s.xy[k], s.xy[k + 1]));
          let total = 0;
          for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
          const win = i === scene.best;
          const stop = win ? total : total * Math.max(0.05, s.share);
          let d = Math.min(stop, total * u);
          ctx.strokeStyle = win ? GOLD : `rgba(30, 70, 160, ${0.4 * fade})`;
          ctx.lineWidth = win ? 5 : 1.5;
          ctx.globalAlpha = win ? winFade : 1;
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          let acc = 0;
          let hx = pts[0][0];
          let hy = pts[0][1];
          for (let k = 1; k < pts.length; k++) {
            const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
            if (acc + seg >= d) {
              const f = seg ? (d - acc) / seg : 0;
              hx = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f;
              hy = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f;
              ctx.lineTo(hx, hy);
              break;
            }
            ctx.lineTo(pts[k][0], pts[k][1]);
            acc += seg;
            hx = pts[k][0];
            hy = pts[k][1];
          }
          ctx.stroke();
          ctx.globalAlpha = 1;
          if (win) {
            ctx.globalAlpha = winFade;
            drawAttacker(ctx, hx, hy, 0, 7);
            ctx.globalAlpha = 1;
          }
          else {
            ctx.beginPath();
            ctx.arc(hx, hy, 2.6, 0, Math.PI * 2);
            ctx.fillStyle = d >= stop - 0.5 && u > 0.2 ? SPOT : "#0B1F4B";
            ctx.globalAlpha = fade;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          void d;
          d = 0;
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
    };
  }, [scene]);

  const proof = scene?.proof;
  return (
    <div className="how2">
      <canvas ref={canvas} className="how2-canvas" aria-hidden="true" />
      <Header page="how" />
      <div className="how2-scroll" ref={scroller}>
        {Array.from({ length: STEPS }, (_, i) => (
          <section key={i} className={`how2-step${i === step ? " on" : ""}`} aria-current={i === step ? "step" : undefined}>
            {i < 8 && copy.how.steps[i] && <h2 className="how2-line wide">{copy.how.steps[i]}</h2>}
            {i === 5 && <p className="how2-small">{copy.how.cantReact}</p>}
            {i === 8 && proof && (
              <div className="proof">
                {[
                  [copy.how.proofPros, proof.from, ""],
                  [copy.how.proofBetter, proof.to, " best"],
                ].map(([label, v, cls]) => (
                  <div key={label as string} className={`proof-row${cls}`}>
                    <span className="proof-n wide">{Math.round((v as number) * 100)}%</span>
                    <span className="proof-bar">
                      <span className="proof-lab">{label as string}</span>
                      <span className="proof-track">
                        <i style={{ width: `${(v as number) * 100}%` }} />
                      </span>
                    </span>
                  </div>
                ))}
                <h2 className="how2-line wide">{copy.how.proofLine(Math.round(proof.from * 100), Math.round(proof.to * 100))}</h2>
                <p className="how2-small">{copy.how.proofSmall(proof.rounds.toLocaleString(), proof.teams)}</p>
              </div>
            )}
            {i === 9 && (
              <div className="how2-end">
                <a className="btn primary big" href="#/lab">
                  {copy.how.try}
                </a>
                <button className="linkish" onClick={() => setCredits(!credits)}>
                  {copy.how.credits}
                </button>
                {credits && (
                  <div className="credits2">
                    {copy.how.creditsText.map((c) => (
                      <p key={c}>{c}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
            {i === 0 && <p className="how2-small">{copy.how.intro}</p>}
            {i === 0 && <span className="how2-hint">{copy.how.scroll}</span>}
          </section>
        ))}
      </div>
    </div>
  );
}
