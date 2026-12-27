import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { lab } from "./store";
import { fmtTime, LabScene, type FrameInfo } from "./scene";
import { labLayout } from "./layout";
import { describeChange } from "./describe";
import { nearestCallout } from "./danger";
import { STEP } from "../engine/route";
import type { Route } from "../engine/types";
import { Header } from "../ui/Header";

const DEFAULT_MAP = "haven";
const DEFAULT_TEAM = "96"; // G2 Esports
const MAPS = ["haven", "lotus", "pearl"];
let opened = false;

export function Lab({ visible = true }: { visible?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LabScene | null>(null);
  const bigRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [drawMode, setDrawMode] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [formH, setFormH] = useState(0);
  useSyncExternalStore(lab.subscribe, lab.getVersion);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.paused = !visible;
    if (visible) window.setTimeout(() => sceneRef.current?.resize(), 0);
  }, [visible]);

  const setDraw = (on: boolean) => {
    setDrawMode(on);
    if (sceneRef.current) sceneRef.current.drawMode = on;
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new LabScene(canvas, lab);
    sceneRef.current = scene;
    scene.onFrame = (f: FrameInfo) => paintScore(f);
    scene.onSelectRound = (r) => lab.selectRound(r);
    scene.onFormation = (h) => setFormH(h);
    scene.onSketch = (pts) => {
      const route = sketchToRoute(pts);
      if (route) {
        lab.setRoute(route);
        lab.launch();
      }
      setDraw(false);
    };
    const onResize = () => {
      scene.resize();
      setSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    if (!opened) {
      opened = true;
      lab.open(DEFAULT_MAP, DEFAULT_TEAM, 0).then(() => {
        // opens alive; the demo recorder drives its own timing
        if (!new URLSearchParams(window.location.search).has("demo")) window.setTimeout(() => lab.launch(), 900);
      });
    }
    return () => {
      window.removeEventListener("resize", onResize);
      scene.destroy();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!visibleRef.current) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
      const plan = lab.plan;
      if (e.key === " " && tag !== "BUTTON") {
        e.preventDefault();
        lab.launch();
      } else if (e.key === "i" || e.key === "I") lab.improve();
      else if (e.key === "d" || e.key === "D") setDraw(!sceneRef.current?.drawMode);
      else if (e.key === "s" || e.key === "S") dropSmoke();
      else if (e.key === "Escape") {
        lab.selectedPoint = -1;
        lab.selectedSmoke = -1;
        lab.selectRound(-1);
        setDraw(false);
        setPresetsOpen(false);
      } else if ((e.key === "Delete" || e.key === "Backspace") && lab.selectedSmoke >= 0) lab.removeSmoke(lab.selectedSmoke);
      else if ((e.key === "," || e.key === ".") && plan) {
        const n = plan.route.points.length;
        const cur = lab.selectedPoint < 0 ? (e.key === "." ? -1 : 0) : lab.selectedPoint;
        lab.selectedPoint = (cur + (e.key === "." ? 1 : -1) + n) % n;
        lab.selectedSmoke = -1;
        lab.emit();
      } else if (e.key === "[") plan && lab.setLeave(plan.route.leave - 0.5);
      else if (e.key === "]") plan && lab.setLeave(plan.route.leave + 0.5);
      else if (e.key.startsWith("Arrow") && plan && lab.selectedPoint >= 0) {
        e.preventDefault();
        const p = plan.route.points[lab.selectedPoint];
        const d = e.shiftKey ? 300 : 100;
        // screen-relative nudges: convert through the view so "up" moves up on screen
        const view = sceneRef.current?.view;
        if (!view) return;
        const [sx, sy] = view.toScreen(p.x, p.y);
        const px = d * view.scale;
        const [nx, ny] = view.toWorld(sx + (e.key === "ArrowRight" ? px : e.key === "ArrowLeft" ? -px : 0), sy + (e.key === "ArrowDown" ? px : e.key === "ArrowUp" ? -px : 0));
        lab.movePoint(lab.selectedPoint, nx, ny);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const paintScore = (f: FrameInfo) => {
    if (!bigRef.current || !lineRef.current) return;
    bigRef.current.textContent = String(Math.round(f.altitude * 100));
    const sr = lab.search;
    if (sr.phase === "animating" && sr.result) {
      lineRef.current.textContent = `Best so far on ${sr.result.split.trainCount} older rounds`;
    } else if (f.mode === "flying" && lab.teamStats) {
      lineRef.current.textContent = `First contact in ${f.tested - f.flying} of ${f.tested} rounds by ${fmtTime(f.simT)}`;
    } else if (f.mode === "flying") lineRef.current.textContent = `${f.flying} of ${f.tested} rounds still clean at ${fmtTime(f.simT)}`;
    else if (lab.teamStats) lineRef.current.textContent = `On average ${lab.teamStats.perRound.toFixed(1)} of ${lab.teamStats.players} players reached their spot unseen`;
    else lineRef.current.textContent = `${f.clean} of ${f.tested} ${lab.evalSet === "unseen" ? "unseen " : ""}rounds stayed clean`;
  };

  const dropSmoke = () => {
    const plan = lab.plan;
    const scene = sceneRef.current;
    if (!plan || !scene) return;
    // drop it where the plan gets caught most, otherwise mid-route
    const d = scene.dangerList[0];
    if (d) lab.addSmoke(d.x, d.y);
    else {
      const mid = plan.route.points[Math.floor(plan.route.points.length / 2)];
      lab.addSmoke(mid.x, mid.y);
    }
  };

  const L = useMemo(() => labLayout(size.w, size.h), [size]);
  const map = lab.map;
  const team = lab.team;
  const plan = lab.plan;
  const teamInfo = map?.teams.find((t) => t.id === lab.teamId);
  const flying = lab.playback.mode === "flying";
  const danger = sceneRef.current?.dangerList ?? [];
  const search = lab.search;
  const selRound = lab.selectedRound >= 0 && team ? team.rounds[lab.selectedRound] : null;

  const contextBlock = () => {
    if (!map || !team || !plan) return null;
    if (search.phase === "running" || search.phase === "animating") {
      const n = search.result?.evaluated;
      return (
        <div className="card">
          <div className="card-kicker">Improve this attack</div>
          <div className="card-big">{n ? `Testing ${n} variations` : "Building variations…"}</div>
          <p className="note">Real pro routes to the same site, plus changes to timing, holds and path. Weak ones fall away; the best climb.</p>
        </div>
      );
    }
    if (search.phase === "done" && search.result && search.original) {
      const res = search.result;
      const changes = describeChange(map, search.original, search.originalXY!, res.best.route, res.best.xy!);
      const o = res.original;
      const b = res.best;
      const cut = res.split.cutDate.slice(0, 10);
      return (
        <div className="card">
          <div className="card-kicker">Scored on {res.split.testCount} newer rounds the search never saw</div>
          <table className="compare">
            <tbody>
              <tr>
                <td>Your plan</td>
                <td className="num">{pct(o.test)}</td>
                <td className="mono dim">{count(o.test, o.testTested)}</td>
              </tr>
              <tr className="best">
                <td>Best found</td>
                <td className="num">{pct(b.test)}</td>
                <td className="mono dim">{count(b.test, b.testTested)}</td>
              </tr>
              <tr className="avg">
                <td>Average variation</td>
                <td className="num">{pct(res.averageTest)}</td>
                <td />
              </tr>
            </tbody>
          </table>
          <ul className="changes">
            {changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="note">
            Picked from {res.evaluated} variations using {res.split.trainCount} older rounds (before {cut}). {(b.testTested ?? 0) < 25 && "Small sample: treat as a hint."}
          </p>
          <div className="btn-row">
            <button className="btn small" onClick={() => { lab.useOriginal(); lab.launch(); }}>Fly mine</button>
            <button className="btn small" onClick={() => { lab.useBest(); lab.launch(); }}>Fly best</button>
            <button className="btn small gold" onClick={() => { lab.beatIt = true; setDraw(true); lab.emit(); }}>Beat it</button>
            <button className="btn small" onClick={() => lab.closeSearch()}>Done</button>
          </div>
        </div>
      );
    }
    if (selRound) {
      const res = lab.results[lab.selectedRound];
      const d = selRound.players[res.defender];
      const tc = res.step * STEP;
      const kk = Math.min(plan.timed.steps - 1, res.step);
      const at = nearestCallout(map, plan.timed.pos[2 * kk], plan.timed.pos[2 * kk + 1]).name;
      return (
        <div className="card">
          <div className="card-kicker">Real round · replaying on the map</div>
          <div className="card-title">
            {selRound.defenseName} vs {selRound.attackName}
          </div>
          <div className="note">
            {selRound.event} · {selRound.stage} · {fmtDate(selRound.date)} · round {selRound.n}
          </div>
          <p>
            Your attacker would have been seen at <b>{at}</b> at <b>{fmtTime(tc)}</b> by <b>{d?.name}</b> ({cap(d?.agent ?? "")}).
          </p>
          <p className="note">
            What really happened: {selRound.win === "attacker" ? "the attackers won" : "the defenders won"}
            {selRound.plant ? `, spike planted on ${selRound.plant[3] ?? "a site"} at ${fmtTime(selRound.plant[0])}` : ", no plant"}.
            Blue squares are the real attackers, red the defenders.
          </p>
          <button className="btn small" onClick={() => lab.selectRound(-1)}>Close</button>
        </div>
      );
    }
    if (lab.selectedPoint >= 0) {
      const p = plan.route.points[lab.selectedPoint];
      return (
        <div className="card">
          <div className="card-kicker">Point {lab.selectedPoint + 1} of {plan.route.points.length} · {nearestCallout(map, p.x, p.y).name}</div>
          {lab.selectedPoint > 0 ? (
            <div className="hold">
              <span>Hold here</span>
              <button className="btn small" aria-label="Hold one second less" onClick={() => lab.setHold(lab.selectedPoint, p.hold - 1)}>−</button>
              <b className="mono">{p.hold.toFixed(1)} s</b>
              <button className="btn small" aria-label="Hold one second more" onClick={() => lab.setHold(lab.selectedPoint, p.hold + 1)}>+</button>
            </div>
          ) : (
            <p className="note">This is where the attacker starts. Drag the triangle on the timeline to leave later.</p>
          )}
          <p className="note">Drag to move. Double-click the route to add a point; right-click a point to remove it. Keyboard: , and . pick a point, arrows move it, [ and ] change when you leave, Space launches, I improves.</p>
        </div>
      );
    }
    return (
      danger.length > 0 &&
      !flying && (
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
      )
    );
  };

  return (
    <div className={`app${L.compact ? " scroll" : ""}`}>
      {L.compact && <div aria-hidden="true" style={{ height: L.panel.y + 640 }} />}
      <canvas ref={canvasRef} className="stage" aria-label="Map with your attack route and the opponent's recorded rounds" />
      <Header
        page="lab"
        right={map && (
          <div className="matchup">
            <span>Your attack on</span>
            <select aria-label="Map" value={lab.mapName} onChange={(e) => lab.setMap(e.target.value)}>
              {MAPS.map((m) => (
                <option key={m} value={m}>{cap(m)}</option>
              ))}
            </select>
            <span>against</span>
            <select aria-label="Opponent" value={lab.teamId} onChange={(e) => lab.setTeam(e.target.value)}>
              {map.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.rounds} rounds
                </option>
              ))}
            </select>
          </div>
        )}
      />

      {map && plan && (
        <div className="maptools" style={{ left: L.map.x + 4, top: L.compact ? L.header : L.header + 2 }}>
          <div className="picker">
            <button className="picker-btn" aria-expanded={presetsOpen} onClick={() => setPresetsOpen(!presetsOpen)}>
              <span className="dim">Plan</span> <b>{lab.planTitle}</b> <span aria-hidden="true">▾</span>
            </button>
            {presetsOpen && (
              <div className="picker-menu" role="menu">
                <div className="picker-head">Real pro attacks on {cap(map.map)}, by how many players took them</div>
                {map.presets.map((p) => (
                  <button key={p.id} role="menuitem" className="preset" aria-pressed={lab.presetId === p.id} onClick={() => { lab.loadPreset(p); setPresetsOpen(false); lab.launch(); }}>
                    <span className="t">{p.title}</span>
                    <span className="n">{p.count.toLocaleString()}</span>
                    <span className="p">{p.path}</span>
                  </button>
                ))}
                {(map.teamPresets ?? []).length > 0 && <div className="picker-head">Real five-player executes</div>}
                {(map.teamPresets ?? []).map((tp) => (
                  <button key={tp.id} role="menuitem" className="preset" aria-pressed={lab.presetId === tp.id} onClick={() => { lab.loadTeamPreset(tp); setPresetsOpen(false); lab.launch(); }}>
                    <span className="t">{tp.title}</span>
                    <span className="n">{tp.routes.length} players</span>
                    <span className="p">One of {tp.executes} real rounds where four or more attackers reached {tp.site} together</span>
                  </button>
                ))}
                <button role="menuitem" className="preset" onClick={() => { setPresetsOpen(false); setDraw(true); }}>
                  <span className="t">Draw your own…</span>
                </button>
              </div>
            )}
          </div>
          {lab.filters.subset && (
            <button className="chip on" onClick={() => lab.setFilters({ subset: null })} aria-label="Remove this filter">
              Attacking into: {lab.filters.subset.label} ✕
            </button>
          )}
          {lab.filters.before && (
            <button className="chip on" onClick={() => lab.setFilters({ before: null })} aria-label="Remove this filter">
              {lab.filters.before.label} ✕
            </button>
          )}
          <label className="chip">
            <input type="checkbox" checked={lab.filters.recentOnly} onChange={(e) => lab.setFilters({ recentOnly: e.target.checked })} />
            Last 6 months only
          </label>
          <label className="chip">
            <input type="checkbox" checked={lab.filters.operatorOnly} onChange={(e) => lab.setFilters({ operatorOnly: e.target.checked })} />
            Only rounds with an Operator <span className="dim">(the long-range sniper rifle)</span>
          </label>
        </div>
      )}

      {drawMode && (
        <div className="draw-hint" style={{ left: L.map.x + L.map.w / 2, top: L.header + 52 }}>
          {lab.beatIt && lab.ceiling !== null ? `Draw a route from spawn to a site. Beat ${pct(lab.ceiling)} on the same unseen rounds.` : "Press and drag from spawn to a site. Release to launch."}
        </div>
      )}

      {map && team && plan && (
        <div className={`panel${L.compact ? " compact" : ""}`} style={{ left: L.panel.x, top: L.panel.y, width: L.compact ? L.panel.w * 0.5 : L.panel.w, height: L.panel.h }}>
          <div className="score wide" aria-live="polite">
            <span ref={bigRef}>{Math.round(lab.score.rate * 100)}</span>
            <span className="unit">%</span>
          </div>
          <div ref={lineRef} className="score-line">
            {lab.score.clean} of {lab.score.tested} rounds stayed clean
          </div>
          <div className="score-sub">
            {lab.evalSet === "unseen" ? "Newer rounds only, so you can compare with the search" : `${teamInfo?.name} defending ${cap(map.map)} · ${teamInfo?.games} maps · ${fmtMonth(teamInfo?.first)} to ${fmtMonth(teamInfo?.last)}`}
            {lab.score.short > 0 && <> · {lab.score.short} ended before your attack finished, not counted</>}
            {lab.score.tested < 30 && <> · <b>small sample</b></>}
          </div>
          <div className="explain">
            Each square is one round {teamInfo?.name ?? "they"} really defended. A round crashes the moment one of their players could have seen your attacker.
          </div>
          {lab.ceiling !== null && (
            <div className="ceiling-note">
              <span className="dash" /> Best found: {pct(lab.ceiling)} on unseen rounds
              {lab.beatIt && lab.evalSet === "unseen" && lab.score.rate > lab.ceiling && <b> · You beat it!</b>}
            </div>
          )}
          <div className="below-formation" style={{ top: L.compact ? Math.max((formH || L.formation.h) + 28, 236) : L.formation.y - L.panel.y + (formH || L.formation.h) + 10, bottom: L.compact ? undefined : 0 }}>
            <div className="formation-legend">
              <span><i style={{ background: "#fff" }} />one recorded round, still clean</span>
              <span><i style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,.7)" }} />caught · click to replay</span>
            </div>
            <div className="btn-row">
              <button className="btn primary" onClick={() => lab.launch()} disabled={flying} title="Space">
                {flying ? "Flying…" : "Launch"}
              </button>
              <button className="btn primary alt" onClick={() => lab.improve()} disabled={search.phase === "running" || search.phase === "animating"} title="I">
                Improve this attack
              </button>
            </div>
            <div className="btn-row">
              <button className="btn small" aria-pressed={drawMode} onClick={() => setDraw(!drawMode)} title="D">Draw route</button>
              <button className="btn small" onClick={dropSmoke} title="S">Drop smoke</button>
              <button className="btn small" disabled={flying || reporting} onClick={async () => {
                setReporting(true);
                try {
                  const { downloadReport } = await import("../report/report");
                  await downloadReport(lab);
                } finally {
                  setReporting(false);
                }
              }}>{reporting ? "Writing…" : "Crash report PDF"}</button>
              {lab.smokes.length > 0 && (
                <button className="btn small" onClick={() => lab.removeSmoke(lab.selectedSmoke >= 0 ? lab.selectedSmoke : lab.smokes.length - 1)}>Remove smoke</button>
              )}
            </div>
            {lab.teamStats && (
              <div className="team-block">
                <div className="section-title">Who gets caught first</div>
                {lab.plans.map((p, i) => (
                  <div key={i} className={`team-row${i === lab.active ? " on" : ""}`}>
                    <button className="team-pick" aria-pressed={i === lab.active} onClick={() => lab.setActive(i)}>
                      <span className="badge">{i + 1}</span> {p.label ? `${cap(p.label)} → ` : ""}{nearestCallout(map, p.route.points.at(-1)!.x, p.route.points.at(-1)!.y).name}
                    </button>
                    <span className="mono" title="This player's own clean rate, and how often they were the first one seen">{Math.round(lab.teamStats!.perPlayer[i] * 100)}% · first seen in {lab.teamStats!.firstCaught[i]}</span>
                    <button className="x" aria-label={`Remove player ${i + 1}`} onClick={() => lab.removePlayer(i)}>✕</button>
                  </div>
                ))}
                <p className="note">
                  With several players nearly every round has some contact (here the first comes at {lab.teamStats.medianContact !== null ? fmtTime(lab.teamStats.medianContact) : "–"} in a typical round),
                  so "every player clean" would almost always read zero. The big number is the share of players who reached their own end point unseen.
                </p>
              </div>
            )}
            {lab.plans.length < 5 && (
              <button className="linkish" onClick={() => lab.addPlayer()}>+ Add a player for a team plan ({lab.plans.length} of 5)</button>
            )}
            {lab.smokes.length > 0 && (
              <p className="note">Smoke is modelled: it blocks sight lines through it for 15 s, starting shortly before you pass it. The recorded defenders didn't react to it.</p>
            )}
            <div className="context">
              {contextBlock()}
            </div>
          </div>
        </div>
      )}
      {map && plan && !L.compact && (
        <div className="timeline-label" style={{ left: L.timeline.x, top: L.timeline.y - 6 }}>
          Leave spawn at <b>{fmtTime(plan.route.leave)}</b> · reach the end at <b>{fmtTime(plan.timed.end)}</b> · every red block is one round caught at that second
        </div>
      )}
      {lab.loading && !map && <div className="loading">Loading recorded rounds…</div>}
      {lab.error && <div className="loading">Could not load data: {lab.error}</div>}
    </div>
  );
}

function pct(x: number | undefined | null) {
  return x === undefined || x === null ? "–" : `${Math.round(x * 100)}%`;
}

function count(rate: number | undefined, tested: number | undefined) {
  if (rate === undefined || !tested) return "";
  return `${Math.round(rate * tested)} of ${tested}`;
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function fmtMonth(iso?: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" });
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
