import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lab } from "./store";
import { Stage, stageLayout } from "./stage";
import { describeChange } from "./describe";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { Picker } from "../ui/Picker";
import { Icon, type IconName } from "../ui/Icon";
import { shortName } from "../ui/teams";
import type { Route } from "../engine/types";

const DEFAULT_MAP = "haven";
const DEFAULT_TEAM = "96"; // G2 Esports
let opened = false;
type Panel = "timing" | "filters" | "team" | null;

function returning(): boolean {
  try {
    return window.localStorage.getItem("ct-launched") === "1";
  } catch {
    return false;
  }
}

export function Lab({ visible = true }: { visible?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [panel, setPanel] = useState<Panel>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [, setWave] = useState(0);
  useSyncExternalStore(lab.subscribe, lab.getVersion);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const setDraw = (on: boolean) => {
    setDrawMode(on);
    if (stageRef.current) stageRef.current.drawMode = on;
  };

  useEffect(() => {
    const stage = new Stage(canvasRef.current!, lab);
    stageRef.current = stage;
    stage.onFrame = (_alt, left, total) => {
      if (countRef.current) countRef.current.textContent = copy.lab.flying(left, total);
    };
    stage.onWave = (w) => setWave(w);
    stage.onSettle = () => {
      try {
        window.localStorage.setItem("ct-launched", "1");
      } catch {
        /* storage blocked */
      }
    };
    stage.onSketch = (pts) => {
      const route = sketchToRoute(pts);
      if (route) {
        lab.setRoute(route);
        lab.launch();
      }
      setDraw(false);
    };
    const onResize = () => {
      stage.resize();
      setSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    if (!opened) {
      opened = true;
      lab.launched = returning();
      lab.open(DEFAULT_MAP, DEFAULT_TEAM, 0);
    }
    return () => {
      window.removeEventListener("resize", onResize);
      stage.destroy();
    };
  }, []);

  useEffect(() => {
    if (stageRef.current) {
      stageRef.current.paused = !visible;
      if (visible) window.setTimeout(() => stageRef.current?.resize(), 0);
    }
  }, [visible]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!visibleRef.current || e.key !== "Escape") return;
      setPanel(null);
      setDraw(false);
      lab.selectedPoint = -1;
      lab.emit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const L = stageLayout(size.w, size.h);
  const map = lab.map;
  const team = lab.team;
  const plan = lab.plan;
  const info = map?.teams.find((t) => t.id === lab.teamId);
  const name = info ? shortName(info) : "";
  const pb = lab.playback;
  const flying = pb.mode === "flying";
  const search = lab.search;
  const searching = search.phase === "running" || search.phase === "animating";
  const showTools = lab.launched && !flying && !searching;
  if (stageRef.current) stageRef.current.editable = showTools;

  const launch = () => {
    setPanel(null);
    lab.launch();
  };

  const side = () => {
    if (!map || !team || !plan) return null;
    if (searching) {
      const res = search.result;
      const t = search.t;
      const W = 2.8;
      const title = !res || t < W ? copy.lab.trying(res ? res.evaluated : 600) : t < 2 * W ? copy.lab.fewer(16) : t < 3 * W ? copy.lab.fewer(5) : copy.lab.found;
      return <h1 className="lab-q wide balance">{title}</h1>;
    }
    if (search.phase === "done" && search.result && search.original) {
      const res = search.result;
      const o = res.original.test ?? 0;
      const b = res.best.test ?? 0;
      const better = b > o + 0.02;
      const ratio = o > 0 ? b / o : 0;
      const line =
        ratio >= 1.85 && ratio <= 2.2
          ? copy.lab.twice
          : ratio > 2.2
            ? copy.lab.further(`${ratio.toFixed(1)} times`)
            : copy.lab.furtherPct(Math.round(o * 100), Math.round(b * 100));
      const changes = better ? describeChange(map, search.original, search.originalXY!, res.best.route, res.best.xy!).slice(0, 3) : [];
      return (
        <>
          <h1 className="lab-q wide balance">{better ? copy.lab.found : copy.lab.noBetter}</h1>
          {better && (
            <p className="lab-line balance" title={copy.lab.recentNote(name, res.split.testCount)}>
              {line}
            </p>
          )}
          {changes.length > 0 && <p className="lab-small">{copy.lab.changed}</p>}
          {changes.length > 0 && (
            <ul className="lab-changes">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <div className="lab-actions">
            <button className="btn primary" onClick={launch}>
              {copy.lab.launch}
            </button>
            {better && (
              <button
                className="btn quiet"
                onClick={() => {
                  lab.useOriginal();
                  lab.closeSearch();
                }}
              >
                {copy.lab.backToMine}
              </button>
            )}
          </div>
        </>
      );
    }
    if (flying) {
      return (
        <>
          <h1 className="lab-q wide balance">{copy.lab.question(name)}</h1>
          <p className="lab-count">
            <span ref={countRef} />
          </p>
        </>
      );
    }
    if (lab.launched && (pb.mode === "done" || lab.progress)) {
      if (pb.mode === "idle" && !pb.id) {
        // a returning visitor who hasn't launched yet this visit
        return (
          <>
            <h1 className="lab-q wide balance">{copy.lab.question(name)}</h1>
            <div className="lab-actions">
              <button className="btn primary big" onClick={launch}>
                {copy.lab.launch}
              </button>
            </div>
          </>
        );
      }
      const top = lab.spots[0];
      const pr = lab.progress;
      const ts = lab.teamStats;
      const share = Math.round((ts ? ts.rate : (pr?.share ?? 0)) * 100);
      return (
        <>
          <h1 className="lab-q wide balance">{top ? copy.lab.usuallySpots(name, top.place) : copy.lab.rarelySpots(name)}</h1>
          <p className="lab-line balance" title={info ? `${info.rounds} rounds on ${info.games} maps, ${fmtMonth(info.first)} to ${fmtMonth(info.last)}` : undefined}>
            {copy.lab.howFar(share)}
          </p>
          {pr && <p className="lab-small">{copy.lab.reached(pr.reached, pr.rounds)}</p>}
          <div className="lab-actions">
            <button className="btn primary" onClick={() => lab.improve()}>
              {copy.lab.improve}
            </button>
            <button className="btn quiet" onClick={launch}>
              {copy.lab.launchAgain}
            </button>
          </div>
        </>
      );
    }
    return (
      <>
        <h1 className="lab-q wide balance">{copy.lab.question(name)}</h1>
        <div className="lab-actions">
          <button className="btn primary big" onClick={launch}>
            {copy.lab.launch}
          </button>
        </div>
      </>
    );
  };

  const toolbar = showTools && map && plan && (
    <div className="toolbar-wrap" style={{ left: L.map.x + L.map.w / 2, top: L.strip.y + 50 }}>
      {panel && (
        <div className="tool-panel" role="dialog" aria-label={panel}>
          {panel === "timing" && (
            <div className="tp-row">
              <label htmlFor="leave">{copy.tools.leave}</label>
              <input id="leave" type="range" min={0} max={20} step={0.5} value={plan.route.leave} onChange={(e) => lab.setLeave(Number(e.target.value))} />
              <b className="mono">{plan.route.leave.toFixed(1)} s</b>
            </div>
          )}
          {panel === "filters" && (
            <>
              <label className="tp-check">
                <input type="checkbox" checked={lab.filters.recentOnly} onChange={(e) => lab.setFilters({ recentOnly: e.target.checked })} />
                {copy.tools.recent}
              </label>
              <label className="tp-check" title={copy.tools.operatorHint}>
                <input type="checkbox" checked={lab.filters.operatorOnly} onChange={(e) => lab.setFilters({ operatorOnly: e.target.checked })} />
                {copy.tools.operator}
              </label>
            </>
          )}
          {panel === "team" && (
            <>
              {(map.teamPresets ?? []).map((tp) => (
                <button
                  key={tp.id}
                  className="btn quiet small"
                  onClick={() => {
                    lab.loadTeamPreset(tp);
                    setPanel(null);
                    lab.launch();
                  }}
                >
                  {tp.title}
                </button>
              ))}
              {lab.plans.length < 5 && (
                <button className="btn quiet small" onClick={() => lab.addPlayer()}>
                  {copy.tools.addTeammate}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="toolbar" role="toolbar" aria-label="Tools">
        <Tool icon="draw" label={copy.tools.draw} on={drawMode} onClick={() => setDraw(!drawMode)} />
        <Tool
          icon="smoke"
          label={copy.tools.smoke}
          onClick={() => {
            const top = lab.spots[0];
            if (top) lab.addSmoke(top.x, top.y);
          }}
        />
        <Tool icon="timing" label={copy.tools.timing} on={panel === "timing"} onClick={() => setPanel(panel === "timing" ? null : "timing")} />
        <Tool icon="team" label={copy.tools.team} on={panel === "team"} onClick={() => setPanel(panel === "team" ? null : "team")} />
        <Tool icon="filters" label={copy.tools.filters} on={panel === "filters"} onClick={() => setPanel(panel === "filters" ? null : "filters")} />
        <Tool
          icon="report"
          label={copy.tools.report}
          busy={reporting}
          onClick={async () => {
            setReporting(true);
            try {
              const { downloadReport } = await import("../report/report");
              await downloadReport(lab);
            } finally {
              setReporting(false);
            }
          }}
        />
      </div>
    </div>
  );

  return (
    <div className="app">
      <canvas ref={canvasRef} className="stage" aria-label="Map of your attack and the opponent's recorded rounds" />
      <Header
        page="lab"
        right={
          map &&
          info && (
            <Picker
              mapName={lab.mapName}
              map={map}
              teamId={lab.teamId}
              onPick={(m, t) => (m !== lab.mapName ? lab.setMapTeam(m, t) : lab.setTeam(t))}
            />
          )
        }
      />
      {map && team && plan && (
        <section className="lab-side" style={{ left: L.side.x, top: L.side.y, width: L.side.w }} aria-live="polite">
          {side()}
        </section>
      )}
      {toolbar}
      {drawMode && (
        <div className="draw-hint" style={{ left: L.map.x + L.map.w / 2, top: L.map.y + 8 }}>
          {copy.tools.drawHint}
        </div>
      )}
      {lab.loading && !map && <div className="loading">Loading</div>}
      {lab.error && <div className="loading">{lab.error}</div>}
    </div>
  );
}

function Tool({ icon, label, on, busy, onClick }: { icon: IconName; label: string; on?: boolean; busy?: boolean; onClick: () => void }) {
  return (
    <button className="tool" aria-pressed={on ?? undefined} aria-busy={busy || undefined} onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}

function fmtMonth(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "";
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
  return points.length < 2 ? null : { leave: 0, points };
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
