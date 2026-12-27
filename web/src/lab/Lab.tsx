import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { lab } from "./store";
import { fmtTime, LabScene, type FrameInfo } from "./scene";
import { labLayout } from "./layout";
import type { Route } from "../engine/types";

const DEFAULT_MAP = "haven";
const DEFAULT_TEAM = "96"; // G2 Esports
let opened = false;

export function Lab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LabScene | null>(null);
  const bigRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [drawMode, setDrawMode] = useState(false);
  useSyncExternalStore(lab.subscribe, lab.getVersion);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new LabScene(canvas, lab);
    sceneRef.current = scene;
    scene.onFrame = (f: FrameInfo) => paintScore(f);
    scene.onSketch = (pts) => {
      const route = sketchToRoute(pts);
      if (route) lab.setRoute(route);
      setDrawMode(false);
      scene.drawMode = false;
    };
    const onResize = () => {
      scene.resize();
      setSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    if (!opened) {
      opened = true;
      lab.open(DEFAULT_MAP, DEFAULT_TEAM, 0).then(() => {
        window.setTimeout(() => lab.launch(), 900);
      });
    }
    return () => {
      window.removeEventListener("resize", onResize);
      scene.destroy();
    };
  }, []);

  const paintScore = (f: FrameInfo) => {
    if (!bigRef.current || !lineRef.current) return;
    const pct = Math.round(f.altitude * 100);
    bigRef.current.textContent = String(pct);
    if (f.mode === "flying") {
      lineRef.current.textContent = `${f.flying} of ${f.tested} rounds still clean at ${fmtTime(f.simT)}`;
    } else {
      lineRef.current.textContent = `${f.clean} of ${f.tested} rounds stayed clean`;
    }
  };

  const L = useMemo(() => labLayout(size.w, size.h), [size]);
  const map = lab.map;
  const team = lab.team;
  const plan = lab.plan;
  const teamInfo = map?.teams.find((t) => t.id === lab.teamId);
  const flying = lab.playback.mode === "flying";
  const danger = sceneRef.current?.dangerList ?? [];
  const short = lab.score.short;

  return (
    <div className="app">
      <canvas ref={canvasRef} className="stage" aria-label="Map with your attack route and the opponent's recorded rounds" />
      <header className="header">
        <a className="wordmark wide" href="#/lab" aria-label="Crash Test">
          <Mark /> CRASH TEST
        </a>
        <nav className="nav" aria-label="Sections">
          <a href="#/lab" aria-current="page">Lab</a>
          <a href="#/blackbox">Black Box</a>
          <a href="#/scout">Scout</a>
          <a href="#/how">How it works</a>
        </nav>
        {map && (
          <div className="matchup">
            <span>Your attack on</span>
            <select aria-label="Map" value={lab.mapName} onChange={() => {}}>
              <option value="haven">Haven</option>
            </select>
            <span>against</span>
            <select aria-label="Opponent" value={lab.teamId} onChange={(e) => lab.setTeam(e.target.value)}>
              {map.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.rounds})
                </option>
              ))}
            </select>
          </div>
        )}
      </header>

      {map && team && plan && (
        <div className="panel" style={{ left: L.panel.x, top: L.panel.y, width: L.panel.w, height: L.panel.h }}>
          <div className="score wide" aria-live="polite">
            <span ref={bigRef}>{Math.round(lab.score.rate * 100)}</span>
            <span className="unit">%</span>
          </div>
          <div ref={lineRef} className="score-line">
            {lab.score.clean} of {lab.score.tested} rounds stayed clean
          </div>
          <div className="score-sub">
            {teamInfo?.name} defending {cap(map.map)} · {teamInfo?.games} maps · {teamInfo?.first.slice(0, 7)} to {teamInfo?.last.slice(0, 7)}
            {short > 0 && <> · {short} ended before your attack finished, not counted</>}
          </div>
          <div style={{ height: L.formation.y - L.panel.y - 150 }} />
          <div style={{ marginTop: "auto" }} />
          <div style={{ position: "absolute", top: L.formation.y - L.panel.y + L.formation.h + 10, left: 0, right: 0, display: "flex", flexDirection: "column", gap: 18 }}>
            <div className="formation-legend">
              <span><i style={{ background: "#fff" }} />still clean</span>
              <span><i style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,.6)" }} />caught · click to open</span>
            </div>
            <div className="btn-row">
              <button className="btn primary" onClick={() => lab.launch()} disabled={flying}>
                {flying ? "Flying…" : "Launch"}
              </button>
              <button className="btn" aria-pressed={drawMode} onClick={() => {
                const next = !drawMode;
                setDrawMode(next);
                if (sceneRef.current) sceneRef.current.drawMode = next;
              }}>Draw route</button>
              <button className="btn" onClick={() => {
                const pts = plan.route.points;
                const mid = pts[Math.floor(pts.length / 2)];
                lab.addSmoke(mid.x, mid.y);
              }}>Drop smoke</button>
            </div>
            {danger.length > 0 && !flying && (
              <div>
                <h3 className="section-title">Where it gets caught</h3>
                <ol className="danger-list">
                  {danger.map((d) => (
                    <li key={d.rank}>
                      <span className="rank">{d.rank}</span>
                      <span>
                        <b>{d.at}</b> at {fmtTime(d.t)}: caught in {d.rounds.length} rounds, mostly by someone at {d.from}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <div>
              <h3 className="section-title">Real pro attacks on {cap(map.map)}</h3>
              <div className="presets">
                {map.presets.map((p) => (
                  <button key={p.id} className="preset" aria-pressed={lab.presetId === p.id} onClick={() => { lab.loadPreset(p); lab.launch(); }}>
                    <span className="t">{p.title}</span>
                    <span className="n">{p.count.toLocaleString()} players</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {map && plan && !L.compact && (
        <div className="timeline-label" style={{ left: L.timeline.x, top: L.timeline.y - 4 }}>
          Leave spawn at <b>{fmtTime(plan.route.leave)}</b> · reach the site at <b>{fmtTime(plan.timed.arrive[plan.timed.arrive.length - 1] ?? 0)}</b> · each red block is a round caught at that moment
        </div>
      )}
      {lab.loading && !map && <div className="loading">Loading recorded rounds…</div>}
      {lab.error && <div className="loading">Could not load data: {lab.error}</div>}
    </div>
  );
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Mark() {
  return (
    <svg width="26" height="26" viewBox="0 0 13 13" aria-hidden="true">
      <path d="M1 9h2v2H1zM3 7h2v2H3zM5 5h2v2H5zM7 3h2v2H7zM9 1h2v2H9z" fill="#fff" />
      <path d="M9 9h2v2H9zM7 7h2v2H7z" fill="#FF4B2B" />
    </svg>
  );
}

/** A freehand sketch (world coords) to a route: simplify to waypoints, snap to walkable ground. */
function sketchToRoute(pts: [number, number][]): Route | null {
  const w = lab.walker;
  if (!w || pts.length < 2) return null;
  const keep = simplify(pts, 220);
  const points = keep.map(([x, y]) => {
    const [sx, sy] = w.snap(x, y);
    return { x: sx, y: sy, hold: 0 };
  });
  if (points.length < 2) return null;
  return { leave: 0, points };
}

function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1;
    let bd = tol;
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const L = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
