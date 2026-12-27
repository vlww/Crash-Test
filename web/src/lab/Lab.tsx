import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lab } from "./store";
import { Stage, stageLayout } from "./stage";
import { describeChange } from "./describe";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { Icon, type IconName } from "../ui/Icon";
import { Dropdown, MapMenu, RouteMenu, TeamMenu, cap, type RouteChoice } from "../ui/Sentence";
import { pickerTeams, shortName } from "../ui/teams";
import type { Preset, Route } from "../engine/types";

const DEFAULT_MAP = "haven";
const DEFAULT_TEAM = "96"; // G2 Esports
let opened = false;
type Panel = "timing" | "filters" | "team" | null;

/** "A site via Long" -> "A Long"; "B site via Mid Courtyard" -> "Mid Courtyard". */
export function routeLabel(p: Pick<Preset, "title" | "site">): string {
  const via = p.title.split(" via ")[1] ?? p.title;
  return /^(Mid|A|B|C)\b/.test(via) ? via : `${p.site} ${via}`;
}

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
  const [hasTools, setHasTools] = useState(returning());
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
    stage.onFrame = (left) => {
      if (countRef.current) countRef.current.textContent = String(left);
    };
    stage.onWave = (w) => setWave(w);
    stage.onSettle = () => {
      setHasTools(true);
      // Launch disappears while flying; give keyboard users a place to land
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        (document.querySelector(".lab-side .lab-actions .btn") as HTMLElement | null)?.focus({ preventScroll: true });
      });
      try {
        window.localStorage.setItem("ct-launched", "1");
      } catch {
        /* storage blocked */
      }
    };
    stage.onSketch = (pts) => {
      const route = sketchToRoute(pts);
      if (route) {
        lab.resetRun();
        lab.originTitle = "";
        lab.setRoute(route);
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
  const launchedNow = pb.mode !== "idle" || search.phase !== "idle";
  const showTools = (hasTools || launchedNow) && !flying && !searching;
  if (stageRef.current) stageRef.current.editable = showTools;

  const launch = () => {
    setPanel(null);
    lab.launch();
  };

  // the sentence: Attack [map] through [route] against [team]
  const routeChoices: RouteChoice[] = map
    ? [
        ...map.presets.map((p) => ({ id: p.id, label: routeLabel(p), hint: `${p.count.toLocaleString()} pros` })),
        ...(map.teamPresets ?? []).map((t) => ({ id: t.id, label: `${t.site} with five players`, hint: "5 routes" })),
        { id: "draw", label: copy.lab.drawOwn },
      ]
    : [];
  const preset = map?.presets.find((p) => p.id === lab.presetId);
  const teamPreset = map?.teamPresets?.find((t) => t.id === lab.presetId);
  const routeText = preset ? routeLabel(preset) : teamPreset ? `${teamPreset.site} with five players` : copy.lab.yourRoute;
  const teamLabel = map && info ? (pickerTeams(map.teams).find((t) => t.id === info.id)?.label ?? info.name) : "";
  const big = !launchedNow;
  const size2 = big ? "big" : "small";
  const sentence = map && (
    <div className={`sentence sentence-${size2}`}>
      <span className="sw">{copy.lab.attack}</span>{" "}
      <Dropdown label="Map" size={size2} value={cap(lab.mapName)}>
        {(close) => <MapMenu current={lab.mapName} close={close} onPick={(m) => m !== lab.mapName && lab.setMapTeam(m, lab.teamId)} />}
      </Dropdown>{" "}
      <span className="nowrap">
      <span className="sw">{copy.lab.through}</span>{" "}
      <Dropdown label="Route" size={size2} value={routeText}>
        {(close) => (
          <RouteMenu
            choices={routeChoices}
            current={lab.presetId}
            close={close}
            onPick={(id) => {
              if (id === "draw") return setDraw(true);
              const p = map.presets.find((x) => x.id === id);
              if (p) return lab.loadPreset(p);
              const t = map.teamPresets?.find((x) => x.id === id);
              if (t) lab.loadTeamPreset(t);
            }}
          />
        )}
      </Dropdown>
      </span>{" "}
      <span className="nowrap">
      <span className="sw">{copy.lab.against}</span>{" "}
      <Dropdown label="Team" size={size2} value={teamLabel}>
        {(close) => <TeamMenu map={map} current={lab.teamId} close={close} onPick={(id) => lab.setTeam(id)} />}
      </Dropdown>
      </span>
    </div>
  );

  const result = () => {
    if (!map || !team || !plan) return null;
    if (pb.mode === "idle" && search.phase === "idle") {
      return (
        <div className="lab-actions">
          <button className="btn primary big launch" onClick={launch}>
            {copy.lab.launch}
          </button>
        </div>
      );
    }
    if (flying) {
      return (
        <div className="live">
          <span className="live-n wide" ref={countRef} />
          <span className="live-l">{copy.lab.stillUnseen(lab.progress?.rounds ?? lab.score.tested)}</span>
        </div>
      );
    }
    if (searching) {
      const res = search.result;
      const t = search.t;
      const W = 2.8;
      const title = !res || t < W ? copy.lab.trying(res ? res.evaluated : 600) : t < 2 * W ? copy.lab.fewer(16) : t < 3 * W ? copy.lab.fewer(5) : copy.lab.found;
      return <h1 className="lab-h wide">{title}</h1>;
    }
    if (search.phase === "done" && search.result && search.original) {
      const res = search.result;
      const o = res.original.test ?? 0;
      const b = res.best.test ?? 0;
      const better = b > o + 0.02;
      if (!better) {
        return (
          <>
            <h1 className="lab-h wide">{copy.lab.noBetter}</h1>
            <div className="lab-actions">
              <button className="btn primary" onClick={launch}>
                {copy.lab.launchAgain}
              </button>
            </div>
          </>
        );
      }
      const changes = describeChange(map, search.original, search.originalXY!, res.best.route, res.best.xy!).slice(0, 3);
      return (
        <>
          <h1 className="lab-h wide">{copy.lab.found}</h1>
          <p className="lab-line">{copy.lab.latest(name, res.split.testCount, Math.round(b * 100), Math.round(o * 100))}</p>
          <div className="seg2" role="group" aria-label="Which route to show">
            <button aria-pressed={lab.showing === "mine"} onClick={() => lab.useOriginal()}>
              {copy.lab.mine}
            </button>
            <button aria-pressed={lab.showing === "better"} onClick={() => lab.useBest()}>
              {copy.lab.better}
            </button>
          </div>
          {changes.length > 0 && (
            <ul className="lab-changes" aria-label={copy.lab.changed}>
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <div className="lab-actions">
            <button className="btn primary" onClick={launch}>
              {copy.lab.launchAgain}
            </button>
          </div>
        </>
      );
    }
    const top = lab.usualSpot;
    const pr = lab.progress;
    const ts = lab.teamStats;
    const share = Math.round((ts ? ts.rate : (pr?.share ?? 0)) * 100);
    const total = pr ? pr.rounds : lab.score.tested;
    const short = plan.length < 300;
    const late = !short && !ts && (pr?.share ?? 0) < 0.05 && lab.spottedRounds < total * 0.5;
    if (short || late) {
      return (
        <>
          <h1 className="lab-h wide">{short ? copy.lab.tooShort : copy.lab.tooLate}</h1>
          <p className="lab-line">{short ? copy.lab.tooShortLine : copy.lab.tooLateLine}</p>
          <div className="lab-actions">
            <button className="btn primary" onClick={launch}>
              {copy.lab.launchAgain}
            </button>
          </div>
        </>
      );
    }
    const rare = lab.spottedRounds < total * 0.2;
    return (
      <>
        <h1 className="lab-h wide">{rare ? copy.lab.rarelySpots(name) : top ? copy.lab.usuallySpots(name, top.place) : copy.lab.allAlong(name)}</h1>
        {top && !rare && <p className="lab-line">{copy.lab.spotsThere(top.count, total)}</p>}
        <p className="lab-line" title={info ? `${info.rounds} rounds on ${info.games} maps, ${fmtMonth(info.first)} to ${fmtMonth(info.last)}` : undefined}>
          {copy.lab.howFar(share)}
        </p>
        {pr && <p className="lab-line soft">{copy.lab.reached(pr.reached, pr.rounds)}</p>}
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
  };

  const toolbar = showTools && map && plan && (
    <div className="toolbar-wrap" style={{ left: L.tools.x, top: L.tools.y }}>
      {panel && (
        <div className="tool-panel" role="dialog" aria-label={panel}>
          {panel === "timing" && (
            <div className="tp-row">
              <label htmlFor="leave">{copy.tools.leave}</label>
              <input id="leave" type="range" min={0} max={20} step={0.5} value={plan.route.leave} onChange={(e) => lab.setLeave(Number(e.target.value))} />
              <b>{plan.route.leave.toFixed(1)} s</b>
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
                  }}
                >
                  {tp.site} with five players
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
            const at = lab.usualSpot ?? lab.spots[0];
            const p = plan.route.points[Math.floor(plan.route.points.length / 2)];
            lab.addSmoke(at ? at.x : p.x, at ? at.y : p.y);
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
      <Header page="lab" />
      {map && team && plan && (
        <section className={`lab-side${L.compact ? " compact" : ""}`} style={{ left: L.side.x, top: L.side.y, width: L.side.w, height: L.side.h }} aria-live="polite">
          {sentence}
          <div className="lab-result">{result()}</div>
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
