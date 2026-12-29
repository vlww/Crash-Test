import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lab } from "./store";
import { Stage, stageLayout } from "./stage";
import { describeChange, smokesDoMost } from "./describe";
import { isBetter, tooThin } from "../engine/search";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { FilterBody } from "../coach/FilterPanel";
import { Loader, loadProblem, Problem } from "../ui/Problem";
import { isPicked, NO_PICK } from "../coach/model";
import { Icon, type IconName } from "../ui/Icon";
import { Dropdown, keepInside, MapMenu, RouteMenu, TeamMenu, cap, type RouteChoice } from "../ui/Sentence";
import { pickerTeams, shortName } from "../ui/teams";
import type { Preset, Route } from "../engine/types";
import { decodePlan, encodePlan, hasPlanLink, restorePlan } from "./share";

const DEFAULT_MAP = "haven";
const DEFAULT_TEAM = "96"; // G2 Esports
/** the first attack anyone sees: the same as the demo's */
const DEFAULT_ROUTE = "C site via Garage";
let opened = false;
type Panel = "timing" | "filters" | "team" | null;

/** "A site via Long" -> "A Long"; "B site via Mid Courtyard" -> "Mid Courtyard". */
export function routeLabel(p: Pick<Preset, "title" | "site">): string {
  const via = p.title.split(" via ")[1] ?? p.title;
  return /^(Mid|A|B|C)\b/.test(via) ? via : `${p.site} ${via}`;
}

// a focus ring after Launch only for people using the keyboard
let keyboardUser = false;
window.addEventListener("keydown", () => (keyboardUser = true), true);
window.addEventListener("pointerdown", () => (keyboardUser = false), true);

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
  const [smokeMode, setSmokeMode] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fallbackLink, setFallbackLink] = useState("");
  const [shareWarning, setShareWarning] = useState("");
  const [, setWave] = useState(0);
  const [hasTools, setHasTools] = useState(returning());
  const shareInputRef = useRef<HTMLInputElement>(null);
  const copiedTimer = useRef<number | null>(null);
  useSyncExternalStore(lab.subscribe, lab.getVersion);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const setDraw = (on: boolean) => {
    setDrawMode(on);
    if (on) {
      setSmoke(false);
      setPanel(null);
    }
    if (stageRef.current) stageRef.current.drawMode = on;
  };
  const setSmoke = (on: boolean) => {
    setSmokeMode(on);
    if (on) {
      setDrawMode(false);
      if (stageRef.current) stageRef.current.drawMode = false;
      setPanel(null);
    }
    if (stageRef.current) stageRef.current.smokeMode = on;
  };

  /** a tool panel and a map mode never both look active */
  const openPanel = (p: Panel) => {
    setPanel(p);
    if (p) {
      setSmoke(false);
      setDraw(false);
    }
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
        (document.querySelector(".lab-side .lab-actions .btn") as HTMLElement | null)?.focus({ preventScroll: true, focusVisible: keyboardUser } as FocusOptions);
      });
      try {
        window.localStorage.setItem("ct-launched", "1");
      } catch {
        /* storage blocked */
      }
    };
    stage.onSmoke = (x, y) => {
      lab.addSmoke(x, y);
      setSmoke(false);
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
      const shared = decodePlan(window.location.hash);
      if (shared) {
        void restorePlan(lab, shared).then((how) => {
          if (!lab.map || !lab.team) void lab.open(DEFAULT_MAP, DEFAULT_TEAM, DEFAULT_ROUTE);
          if (how !== "ok") setShareWarning(how === "missingTeam" ? copy.lab.missingTeam : copy.lab.brokenLink);
        });
      } else {
        // a link that can't be read opens the usual Lab, and says so
        if (hasPlanLink(window.location.hash)) setShareWarning(copy.lab.brokenLink);
        void lab.open(DEFAULT_MAP, DEFAULT_TEAM, DEFAULT_ROUTE);
      }
    }
    return () => {
      window.removeEventListener("resize", onResize);
      stage.destroy();
    };
  }, []);

  useEffect(() => {
    if (!fallbackLink) return;
    shareInputRef.current?.focus();
    shareInputRef.current?.select();
  }, [fallbackLink]);

  useEffect(() => () => {
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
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
      setSmoke(false);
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
  const launchedNow = pb.mode !== "idle" || search.phase !== "idle" || !!lab.ways;
  const showTools = (hasTools || launchedNow) && !flying && !searching && !lab.ways;
  if (stageRef.current) stageRef.current.editable = showTools;

  const launch = () => {
    setPanel(null);
    lab.launch();
  };

  // the sentence: Attack [map] through [route] against [team]
  const routeChoices: RouteChoice[] = map
    ? [
        { id: "ways", label: copy.lab.bestWay, ...(lab.waysTooThin ? { hint: copy.lab.waysThinShort, disabled: true } : {}) },
        ...map.presets.map((p) => ({ id: p.id, label: routeLabel(p), hint: `${p.count.toLocaleString("en-US")} pro rounds` })),
        ...(map.teamPresets ?? []).map((t) => ({ id: t.id, label: `${t.site} with five players`, hint: "5 routes" })),
        { id: "draw", label: copy.lab.drawOwn },
      ]
    : [];
  const preset = map?.presets.find((p) => p.id === lab.presetId);
  const teamPreset = map?.teamPresets?.find((t) => t.id === lab.presetId);
  const routeText = lab.ways ? copy.lab.bestWayValue : preset ? routeLabel(preset) : teamPreset ? `${teamPreset.site} with five players` : lab.wayTitle || copy.lab.yourRoute;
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
              if (id === "ways") return lab.findWays();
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

  const finish = (
    <div className="lab-finish">
      <div className="lab-finish-actions">
        <button
          className="btn dark report-btn"
          aria-busy={reporting || undefined}
          onClick={async () => {
            setReporting(true);
            try {
              const { downloadReport } = await import("../report/report");
              await downloadReport(lab);
            } finally {
              setReporting(false);
            }
          }}
        >
          <Icon name="report" size={18} />
          {copy.lab.report}
        </button>
        <button
          className="btn quiet"
          onClick={async () => {
            const link = `${window.location.href.split("#")[0]}#/lab?p=${encodePlan(lab)}`;
            setFallbackLink("");
            try {
              if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
              await navigator.clipboard.writeText(link);
              setCopied(true);
              if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
              copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
              setFallbackLink(link);
            }
          }}
        >
          {copied ? copy.lab.copied : copy.lab.copyLink}
        </button>
        {fallbackLink && <input ref={shareInputRef} className="share-link" aria-label={copy.lab.copyLink} value={fallbackLink} readOnly />}
      </div>
    </div>
  );

  const result = () => {
    if (!map || !plan) return null;
    // Launch shows with the map and the route; pressed before their rounds arrive, it starts when they do
    if (pb.mode === "idle" && search.phase === "idle" && !lab.ways) {
      return (
        <>
          {!lab.launched && <p className="lab-pitch">{copy.lab.pitch(name)}</p>}
          <div className="lab-actions">
            <button className="btn primary big launch" onClick={launch} aria-busy={lab.pendingLaunch || undefined}>
              {lab.pendingLaunch ? copy.lab.launchWaiting : copy.lab.launch}
            </button>
          </div>
        </>
      );
    }
    if (!team) return null;
    if (flying) {
      return (
        <div className="live">
          <span className="live-n wide" ref={countRef} />
          <span className="live-l">{copy.lab.stillUnseen(lab.progress?.rounds ?? lab.score.tested)}</span>
          <span className="live-key">{copy.lab.flyingKey}</span>
          <button className="btn quiet small skip" onClick={() => lab.skipFlight()}>
            {copy.lab.skip}
          </button>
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
    if (lab.ways) {
      const w = lab.ways;
      const res = w.result;
      if (!res) return <h1 className="lab-h wide">{copy.lab.waysRunning(map.library.length + map.presets.length)}</h1>;
      return (
        <>
          <h1 className="lab-h wide">{copy.lab.waysTitle(cap(lab.mapName))}</h1>
          <ol className="ways" onMouseLeave={() => ((w.hover = -1), lab.emit())}>
            {/* five rows when each carries its league average line, so the panel still fits without scrolling */}
            {res.groups.slice(0, w.league ? 5 : 6).map((g, i) => (
              <li key={`${g.site}${g.name}`}>
                <button
                  className={`way${i === 0 ? " top" : ""}`}
                  onMouseEnter={() => ((w.hover = i), lab.emit())}
                  onFocus={() => ((w.hover = i), lab.emit())}
                  onClick={() => lab.pickWay(i)}
                >
                  <span className="way-site">{g.site}</span>
                  <span className="way-name">
                    <b>{wayLabel(g)}</b> {copy.lab.wayGets} {Math.round(g.share * 100)}% {copy.lab.ofTheWay}
                    <small className="way-reach">{copy.lab.wayReach(g.reached, g.tested)}</small>
                    {w.league?.[i] != null && <small className="way-league">{copy.lab.wayLeague(Math.round(w.league[i]! * 100))}</small>}
                  </span>
                  {res.yours && res.yours.site === g.site && res.yours.name === g.name && <span className="way-yours">{copy.lab.yours(Math.round(res.yours.share * 100))}</span>}
                </button>
              </li>
            ))}
          </ol>
          <p className="lab-line soft">
            {copy.lab.waysNote(res.routes.length, name, res.rounds)}
            {w.league && lab.leagueSample ? ` ${copy.lab.waysLeagueNote(lab.leagueSample.rounds.length)}` : ""}
          </p>
        </>
      );
    }
    if (search.phase === "done" && search.result && search.original) {
      const res = search.result;
      const o = res.original.test ?? 0;
      const b = res.best.test ?? 0;
      const better = isBetter(res);
      if (!better) {
        const thin = tooThin(res);
        return (
          <>
            <h1 className="lab-h wide">{thin ? copy.lab.thin : copy.lab.noBetter}</h1>
            <BigShare share={lab.share} team={!!lab.teamStats} />
            <p className="lab-line">{thin ? copy.lab.thinLine(name, res.split.trainCount + res.split.testCount) : copy.lab.noBetterLine(name, res.split.testCount)}</p>
            <div className="lab-actions">
              {!lab.waysTooThin && (
                <button className="btn primary" onClick={() => lab.findWays()}>
                  {copy.lab.bestWay}
                </button>
              )}
              <button className={`btn ${lab.waysTooThin ? "primary" : "quiet"}`} onClick={() => setSmoke(true)}>
                {copy.lab.addSmoke}
              </button>
            </div>
            {finish}
          </>
        );
      }
      const changes = describeChange(map, search.original, search.originalXY!, res.best.route, res.best.xy!, res.best.smokes, lab.setup ? 3 : 4);
      const smoked = res.best.smokes.some((q) => q.id.startsWith("auto"));
      return (
        <>
          <h1 className="lab-h wide">{copy.lab.found}</h1>
          <p className="lab-line">{lab.setup ? copy.lab.beatLine(lab.setup.label, lab.setup.k, lab.setup.n, name, res.split.testCount) : copy.lab.latest(name, res.split.testCount)}</p>
          <FromTo from={o} to={b} delay={lab.smokeFx ? 1.4 : 0} key={`ft${res.ms}`} />
          {res.withoutAdded && (
            <p className="lab-line without-smokes">
              {withoutSmokesLine(o, b, res.withoutAdded.test)} <span className="soft">{copy.lab.smokesModeled}</span>
            </p>
          )}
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
          {smoked && !res.withoutAdded && <p className="lab-line soft">{copy.lab.smokesModeled}</p>}
          <div className="lab-actions">
            <button className="btn quiet" onClick={launch}>
              {copy.lab.launchAgain}
            </button>
          </div>
          {finish}
        </>
      );
    }
    const top = lab.usualSpot;
    const lg = lab.league;
    const pr = lab.progress;
    const ts = lab.teamStats;
    const share = Math.round((ts ? ts.rate : (pr?.share ?? 0)) * 100);
    const total = pr ? pr.rounds : lab.score.tested;
    const short = plan.length < 300;
    const late = !short && !ts && (pr?.share ?? 0) < 0.05 && lab.spottedRounds < total * 0.5;
    const change = lab.change;
    const changeLine = change && (
      <>
        <p className="lab-line">{copy.lab.afterChange[change.what]}</p>
        <FromTo from={change.from} to={change.to} delay={lab.smokeFx && lab.smokeFx.to === change.to ? 1.4 : 0} key={`c${change.from}:${change.to}`} />
      </>
    );
    if (short || late) {
      return (
        <>
          <h1 className="lab-h wide">{short ? copy.lab.tooShort : copy.lab.tooLate}</h1>
          <p className="lab-line">{short ? copy.lab.tooShortLine : copy.lab.tooLateLine}</p>
          {changeLine}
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
        {top && !rare && (
          <p className="lab-line">
            {lg?.placesPass ? copy.lab.spotsThereLeague(top.count, total, mostFrom(top), lg.places?.[top.place] ?? null) : copy.lab.spotsThere(top.count, total, mostFrom(top))}
          </p>
        )}
        {changeLine || <BigShare share={share / 100} team={!!ts} title={info ? `${info.rounds} rounds on ${info.games} maps, ${fmtMonth(info.first)} to ${fmtMonth(info.last)}` : undefined} />}
        {lg && !changeLine && (
          <p className="lab-line league-line">
            {lg.distancePass ? copy.lab.leagueLine(Math.round(lg.share * 100), name, Math.round(lg.diff * 100), lg.sample) : copy.lab.leagueApart(name)}
          </p>
        )}
        {pr && (
          <p className="lab-line soft">
            {lab.endsOnSite ? copy.lab.reached(pr.reached, pr.rounds) : copy.lab.reachedEnd(pr.reached, pr.rounds)}
            {lab.crossfire ? ` ${copy.lab.crossfire(lab.crossfire.k, lab.crossfire.n)}` : ""}
            {lab.opFirst >= 3 ? ` ${copy.lab.opFirst(lab.opFirst)}` : ""}
          </p>
        )}
        {lab.evalSet === "unseen" && lab.unseenBy === "way" && <p className="lab-line soft">{copy.lab.waysUnseen(name, lab.unseenCount)}</p>}
        {lab.smokes.length > 0 && <p className="lab-line soft">{copy.lab.smokesModeled}</p>}
        <div className="lab-actions">
          <button className="btn primary" onClick={() => lab.improve()}>
            {copy.lab.improve}
          </button>
          <button className="btn quiet" onClick={launch}>
            {copy.lab.launchAgain}
          </button>
        </div>
        {finish}
      </>
    );
  };

  const toolbar = showTools && map && plan && (
    <div className="toolbar-wrap" style={{ left: L.tools.x, top: L.tools.y }}>
      {panel && (
        <div
          className={`tool-panel${panel === "filters" ? " filters" : ""}`}
          role="dialog"
          aria-label={panel}
          ref={(el) => {
            if (el) keepInside(el);
          }}
        >
          {panel === "timing" && (
            <div className="tp-row">
              <label htmlFor="leave">{copy.tools.leave}</label>
              <input id="leave" type="range" min={0} max={20} step={0.5} value={plan.route.leave} onChange={(e) => lab.setLeave(Number(e.target.value))} />
              <b>{plan.route.leave.toFixed(1)} s</b>
            </div>
          )}
          {panel === "filters" && (
            <FilterBody
              coach={lab.coach}
              side="d"
              pick={lab.filters.pick}
              onChange={(pick) => lab.setFilters(pick === NO_PICK || !isPicked(pick) ? { pick: NO_PICK, subset: null, before: null } : { pick })}
              left={lab.include.reduce((a, b) => a + b, 0)}
              extra={
                (lab.filters.subset || lab.filters.before) && (
                  <button type="button" className="fchip" aria-pressed="true" onClick={() => lab.setFilters({ subset: null, before: null })}>
                    {copy.filters.only((lab.filters.subset ?? lab.filters.before)!.label)} ✕
                  </button>
                )
              }
            />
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
        <Tool icon="smoke" label={copy.tools.smoke} on={smokeMode} onClick={() => setSmoke(!smokeMode)} />
        <Tool icon="timing" label={copy.tools.timing} on={panel === "timing"} onClick={() => openPanel(panel === "timing" ? null : "timing")} />
        <Tool icon="team" label={copy.tools.team} on={panel === "team"} onClick={() => openPanel(panel === "team" ? null : "team")} />
        <Tool icon="filters" label={copy.tools.filters} on={panel === "filters"} onClick={() => openPanel(panel === "filters" ? null : "filters")} />
      </div>
    </div>
  );

  return (
    <div className={`app${L.compact ? " scroll" : ""}`}>
      <canvas ref={canvasRef} className="stage" aria-label="Map of your attack and the opponent's recorded rounds" />
      <Header page="lab" />
      {/* the dark band behind the panel's text, beside the map; when stacked it is the panel's own
          background (.lab-side.compact::before), so it never covers the map and grows with the text */}
      {!L.compact && <div className="side-band" style={{ left: L.side.x - 90 }} aria-hidden="true" />}
      {/* the panel comes with the map and the route; the result inside it waits for their rounds */}
      {map && plan && (
        <section
          className={`lab-side${L.compact ? " compact" : ""}`}
          style={L.compact ? { left: L.side.x, top: L.side.y, width: L.side.w, minHeight: L.side.h } : { left: L.side.x, top: L.side.y, width: L.side.w, height: L.side.h }}
          aria-live="polite"
        >
          {shareWarning && <p className="share-warning" role="status">{shareWarning}</p>}
          {sentence}
          {lab.setup && !(search.phase === "done" && search.result && isBetter(search.result)) && (
            <p className="setup-line">
              {copy.lab.setupLine(lab.setup.label, lab.setup.k, lab.setup.n)}{" "}
              <button type="button" className="linkish" onClick={() => lab.clearSetup()}>
                {copy.lab.setupRemove}
              </button>
            </p>
          )}
          <div className="lab-result">{result()}</div>
        </section>
      )}
      {toolbar}
      {(drawMode || smokeMode) && (
        <div className="draw-hint" style={{ left: L.map.x + L.map.w / 2, top: L.tools.y - 46 }}>
          {drawMode ? copy.tools.drawHint : copy.tools.smokeHint}
        </div>
      )}
      {lab.loading && !map && !lab.error && <Loader what={lab.mapName ? cap(lab.mapName) : "the map"} />}
      {lab.error && <Problem {...loadProblem(lab.failure)} retry={() => lab.retry()} home={false} />}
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

/** "A Long", or "Mid Courtyard to B" when the place doesn't name the site. */
function wayLabel(g: { name: string; site: string }) {
  return g.name.startsWith(`${g.site} `) ? g.name : `${g.name} to ${g.site}`;
}

/** The headline number, big: "42% of the way to the site, on average, before they spot you". */
function BigShare({ share, team, title }: { share: number; team: boolean; title?: string }) {
  return (
    <p className="big-share" title={title}>
      <b>{Math.round(share * 100)}%</b> <span>{team ? copy.lab.shareTeam : lab.endsOnSite ? copy.lab.shareLine : copy.lab.shareLineEnd}</span>
    </p>
  );
}

/** "43% to 52% of the way", counting up so the change is felt. */
/** The same better plan without the smokes Improve added, on the same newer rounds; says so plainly when they do most of the work. */
export function withoutSmokesLine(from: number, to: number, without: number): string {
  const w = Math.round(without * 100);
  return smokesDoMost(from, to, without) ? `${copy.lab.withoutSmokes(w)}. ${copy.lab.smokesDoMost}` : `${copy.lab.withoutSmokes(w)}.`;
}

function FromTo({ from, to }: { from: number; to: number; delay?: number }) {
  // the result is known at once, so it shows at once: no count-up, no placeholder
  const a = Math.round(from * 100);
  const b = Math.round(to * 100);
  if (a === b)
    return (
      <p className="from-to">
        {copy.lab.still} <b>{a}%</b> <span className="ft-way">{copy.lab.ofTheWay}</span>
      </p>
    );
  return (
    <p className="from-to" aria-label={`${a}% ${copy.lab.fromTo} ${b}% ${copy.lab.ofTheWay}`}>
      <span className="ft-from">{a}%</span> <span className="ft-to-word">{copy.lab.fromTo}</span>{" "}
      <b className={`${b >= a ? "ft-up" : "ft-down"} ft-new`} key={`${a}-${b}`}>
        {b}%
      </b>{" "}
      <span className="ft-way">{copy.lab.ofTheWay}</span>
    </p>
  );
}

function mostFrom(top: { place: string; count: number; from?: Map<string, number> }): string | null {
  const best = [...(top.from ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= top.count / 2 && best[0] !== top.place ? best[0] : null;
}

function fmtMonth(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "";
}

/** A freehand sketch (world coords) to a route: simplify to waypoints, snap to walkable ground. */
function sketchToRoute(pts: [number, number][]): Route | null {
  const w = lab.walker;
  if (!w || pts.length < 2) return null;
  // a stroke shorter than 8 m is a slip, not a new route
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (len < 800) return null;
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
