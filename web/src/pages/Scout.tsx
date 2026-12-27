import { useEffect, useMemo, useState } from "react";
import { DATA_ROOT, loadMapCached } from "../engine/load";
import { drawnFloor } from "../engine/route";
import type { MapData } from "../engine/types";
import { lab } from "../lab/store";
import { DEF, SPOT } from "../lab/stage";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { IslandCanvas } from "../ui/IslandCanvas";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import { Dropdown, MapMenu, TeamMenu, cap } from "../ui/Sentence";
import { shortName } from "../ui/teams";
import type { View } from "../render/view";
import { fz } from "../ui/scale";

type Cat = "trap" | "recon" | "smoke" | "stall" | "flash";
interface Cast {
  r: string;
  side: "d" | "a";
  date: string;
  patch: string;
  player: string;
  agent: string;
  ab: string;
  cat: Cat;
  t: number;
  x: number;
  y: number;
  at: string;
}
interface Finding {
  kind: string;
  text: string;
  k: number;
  n: number;
  rate: number;
  league: number | null;
  older: [number, number];
  newer: [number, number];
  held: boolean | null;
  small: boolean;
  score: number;
  send: { label: string; operatorOnly?: boolean } | null;
  keys: string[];
  detail?: { agent?: string; ability?: string; at?: string; holder?: string };
}
interface ScoutData {
  team: string;
  name: string;
  abilities: Cast[];
  findings: Finding[];
  operator: { r: string; player: string | null; "5": [string, number] | null; "15": [string, number] | null; "30": [string, number] | null; "45": [string, number] | null }[];
  defenseRounds: number;
}
interface League {
  maps: Record<
    string,
    {
      traps: { agent: string; ability: string; at: string; rounds: number; agentRounds: number }[];
      sites?: { letter: string; empty?: number; stack?: number; rounds: number }[];
      operator?: { rate: number; rounds: number } | null;
    }
  >;
}
let leagueCache: Promise<League | null> | null = null;
const loadLeague = () =>
  (leagueCache ??= fetch(`${DATA_ROOT}/league.json`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null));

interface Habit {
  id: string;
  cat: Cat | "site" | "op";
  label: string;
  k: number;
  n: number;
  held: boolean | null;
  small: boolean;
  match: (c: Cast) => boolean;
  keys: string[];
  sites?: { letter: string; rate: number; league: number }[];
  operatorOnly?: boolean;
}

const CATS: { id: Cat; label: string; color: string }[] = [
  { id: "trap", label: "Traps", color: "#FF4B2B" },
  { id: "recon", label: "Recon", color: "#2E6BE6" },
  { id: "smoke", label: "Smokes", color: "#5D6788" },
  { id: "stall", label: "Stalls", color: "#D99100" },
  { id: "flash", label: "Flashes", color: "#0B1F4B" },
];
const color = (c: string) => CATS.find((x) => x.id === c)?.color ?? SPOT;
const ABILITY: Record<string, string> = {
  trapwire: "trapwire", alarmbot: "Alarmbot", turret: "Turret", nanoswarm: "Nanoswarm", shear: "Shear", razorvine: "Razorvine",
  trademark: "Trademark", "sonic-sensor": "Sonic Sensor", "recon-bolt": "Recon Bolt", "owl-drone": "Owl Drone", spycam: "Spycam",
  haunt: "Haunt", prowler: "Prowler", "dark-cover": "Dark Cover", "cyber-cage": "Cyber Cage", "poison-cloud": "Poison Cloud",
  "toxic-screen": "Toxic Screen", "nebula-dissipate": "Nebula", "snake-bite": "Snake Bite", "fault-line": "Fault Line",
  aftershock: "Aftershock", flashpoint: "Flashpoint", paranoia: "Paranoia", blindside: "Blindside", "guiding-light": "Guiding Light",
};
const abName = (a: string) => ABILITY[a] ?? a.replace(/-/g, " ");
const agentName = (a: string) => (a === "kay/o" ? "KAY/O" : cap(a));

export function glyph(ctx: CanvasRenderingContext2D, cat: string, x: number, y: number, s: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = fill;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (cat === "trap") {
    ctx.rect(x - s, y - s, s * 2, s * 2);
    ctx.moveTo(x - s, y - s);
    ctx.lineTo(x + s, y + s);
    ctx.moveTo(x + s, y - s);
    ctx.lineTo(x - s, y + s);
    ctx.stroke();
    return;
  }
  if (cat === "recon") {
    ctx.moveTo(x, y - s * 1.3);
    ctx.lineTo(x + s * 1.3, y);
    ctx.lineTo(x, y + s * 1.3);
    ctx.lineTo(x - s * 1.3, y);
  } else if (cat === "stall") {
    ctx.moveTo(x, y - s * 1.3);
    ctx.lineTo(x + s * 1.2, y + s);
    ctx.lineTo(x - s * 1.2, y + s);
  } else if (cat === "flash") {
    ctx.rect(x - s * 0.7, y - s * 0.7, s * 1.4, s * 1.4);
  } else {
    ctx.arc(x, y, s * 1.1, 0, Math.PI * 2);
  }
  ctx.closePath();
  ctx.fill();
}

function GlyphIcon({ cat }: { cat: string }) {
  return (
    <canvas
      width={36}
      height={36}
      style={{ width: 18, height: 18 }}
      aria-hidden="true"
      ref={(c) => {
        if (!c) return;
        const ctx = c.getContext("2d")!;
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.clearRect(0, 0, 18, 18);
        glyph(ctx, cat === "site" ? "smoke" : cat === "op" ? "flash" : cat, 9, 9, 5, cat === "site" || cat === "op" ? "#FFFFFF" : color(cat));
      }}
    />
  );
}

export function Scout() {
  const [mapName, setMapName] = useState("haven");
  const [teamId, setTeamId] = useState("3429"); // Cloud9 GC
  const [map, setMap] = useState<MapData | null>(null);
  const [data, setData] = useState<ScoutData | null>(null);
  const [cats, setCats] = useState<Set<Cat>>(new Set(CATS.map((c) => c.id)));
  const [view, setView] = useState<"utility" | "op">("utility");
  const [opT, setOpT] = useState<"5" | "15" | "30" | "45">("15");
  const [sel, setSel] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [side, setSide] = useState<"d" | "a">("d");
  const [league, setLeague] = useState<League | null>(null);
  const every = teamId === "all";
  useEffect(() => {
    loadLeague().then(setLeague);
  }, []);

  useEffect(() => {
    loadMapCached(mapName).then((m) => {
      setMap(m);
      if (teamId !== "all" && !m.teams.find((t) => t.id === teamId)) setTeamId(m.teams[0].id);
    });
  }, [mapName]);
  useEffect(() => {
    setData(null);
    setSel(null);
    if (teamId === "all") return;
    fetch(`${DATA_ROOT}/${mapName}/teams/${teamId}.scout.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => setData(null));
  }, [mapName, teamId]);

  const floor = useMemo(() => (map ? drawnFloor(map) : null), [map]);
  const onFloor = (x: number, y: number) => {
    if (!map || !floor) return true;
    const i = Math.floor((x - map.grid.x0) / map.grid.fine);
    const j = Math.floor((y - map.grid.y0) / map.grid.fine);
    return i >= 0 && j >= 0 && i < map.grid.nx && j < map.grid.ny && floor[i * map.grid.ny + j] === 1;
  };
  const casts = useMemo(() => (data ? data.abilities.filter((c) => c.side === side && cats.has(c.cat) && onFloor(c.x, c.y)) : []), [data, side, cats, floor]);

  // the ranked habits
  const habits = useMemo<Habit[]>(() => {
    if (!data) return [];
    const out: Habit[] = [];
    const byAbility = new Map<string, Finding>();
    for (const f of data.findings) {
      if (f.kind !== "trap" || !f.detail?.agent) continue;
      const key = `${f.detail.agent}:${f.detail.ability}`;
      if (!byAbility.has(key)) byAbility.set(key, f);
    }
    for (const f of byAbility.values()) {
      const d = f.detail!;
      out.push({
        id: `trap:${d.agent}:${d.ability}:${d.at}`,
        cat: "trap",
        label: `${agentName(d.agent!)} ${abName(d.ability!)} at ${d.at}`,
        k: f.k,
        n: f.n,
        held: f.held,
        small: f.n < 40,
        keys: f.keys,
        match: (c) => c.agent === d.agent && c.ab === d.ability && c.at === d.at,
      });
    }
    // recon, smokes, stalls and flashes: the most repeated spot per ability
    const rounds = data.defenseRounds;
    const groups = new Map<string, Set<string>>();
    for (const c of data.abilities) {
      if (c.side !== "d" || c.cat === "trap" || c.t > 40) continue;
      const k = `${c.cat}|${c.agent}|${c.ab}|${c.at}`;
      const g = groups.get(k) ?? new Set<string>();
      g.add(c.r);
      groups.set(k, g);
    }
    const seenAbility = new Set<string>();
    [...groups.entries()]
      .sort((a, b) => b[1].size - a[1].size)
      .forEach(([k, rs]) => {
        const [cat, agent, ab, at] = k.split("|");
        if (seenAbility.has(`${agent}:${ab}`) || rs.size < 8) return;
        seenAbility.add(`${agent}:${ab}`);
        out.push({
          id: `u:${k}`,
          cat: cat as Cat,
          label: `${agentName(agent)} ${abName(ab)} at ${at}`,
          k: rs.size,
          n: rounds,
          held: null,
          small: rounds < 40,
          keys: [...rs],
          match: (c) => c.agent === agent && c.ab === ab && c.at === at,
        });
      });
    const empties = data.findings.filter((f) => f.kind === "empty");
    if (empties.length) {
      out.push({
        id: "sites",
        cat: "site",
        label: copy.scout.sites,
        k: 0,
        n: empties[0].n,
        held: null,
        small: empties[0].n < 40,
        keys: [],
        match: () => false,
        sites: empties.map((f) => ({ letter: f.text.match(/left (\w) site/)?.[1] ?? "?", rate: f.rate, league: f.league ?? 0 })),
      });
    }
    return out.sort((a, b) => (a.cat === "site" ? 1 : b.cat === "site" ? -1 : 0) || Number(b.cat === "trap") - Number(a.cat === "trap") || b.k / b.n - a.k / a.n).slice(0, 7);
  }, [data]);
  // every team: the most common trap spots across the league
  const leagueHabits = useMemo(() => {
    const traps = league?.maps[mapName]?.traps ?? [];
    const seen = new Set<string>();
    const out: { id: string; label: string; k: number; n: number; agent: string; at: string }[] = [];
    for (const t of traps) {
      const key = `${t.agent}:${t.ability}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: `L:${key}:${t.at}`, label: `${agentName(t.agent)} ${abName(t.ability)} at ${t.at}`, k: t.rounds, n: t.agentRounds, agent: agentName(t.agent), at: t.at });
      if (out.length >= 7) break;
    }
    return out;
  }, [league, mapName]);
  const selected = habits.find((h) => h.id === sel) ?? null;

  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    if (every && map) {
      const max = Math.max(...leagueHabits.map((h) => h.k / h.n), 0.01);
      const z = fz(1);
      leagueHabits.forEach((h) => {
        const c = map.callouts.find((q) => q.name === h.at);
        if (!c) return;
        let [x, y] = v.toScreen(c.x, c.y);
        // several habits at one place sit side by side, below the site letter
        const group = leagueHabits.filter((q) => q.at === h.at);
        const i = group.indexOf(h);
        x += (i - (group.length - 1) / 2) * 34 * z;
        if (/Site$/.test(h.at)) y += 34 * z;
        const on = !sel || sel === h.id;
        const r = (8 + Math.sqrt(h.k / h.n / max) * 8) * z;
        ctx.globalAlpha = on ? 1 : 0.3;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fill();
        ctx.lineWidth = sel === h.id ? 3 : 2;
        ctx.strokeStyle = SPOT;
        ctx.stroke();
        glyph(ctx, "trap", x, y, 5 * z, SPOT);
        ctx.globalAlpha = 1;
      });
      return;
    }
    if (!data || !map) return;
    if (view === "op") {
      const counts = new Map<string, number>();
      for (const o of data.operator) {
        const s = o[opT];
        if (s) counts.set(s[0], (counts.get(s[0]) ?? 0) + 1);
      }
      const max = Math.max(1, ...counts.values());
      for (const [name, n] of counts) {
        const c = map.callouts.find((q) => q.name === name);
        if (!c) continue;
        const [x, y] = v.toScreen(c.x, c.y);
        ctx.beginPath();
        ctx.arc(x, y, 5 + Math.sqrt(n / max) * 16, 0, Math.PI * 2);
        ctx.fillStyle = DEF;
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#FFFFFF";
        ctx.font = `800 ${fz(12)}px "Archivo Variable", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(n), x, y);
      }
      return;
    }
    // density heatmap of the casts shown, colored by kind
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    for (const c of casts) {
      const [x, y] = v.toScreen(c.x, c.y);
      const g = ctx.createRadialGradient(x, y, 0, x, y, 16);
      g.addColorStop(0, `${color(c.cat)}38`);
      g.addColorStop(1, `${color(c.cat)}00`);
      ctx.fillStyle = g;
      ctx.fillRect(x - 16, y - 16, 32, 32);
    }
    ctx.restore();
    if (selected) {
      for (const c of data.abilities) {
        if (!selected.match(c) || !onFloor(c.x, c.y)) continue;
        const [x, y] = v.toScreen(c.x, c.y);
        glyph(ctx, c.cat, x, y, 4, color(c.cat));
      }
    }
  };

  const info = map?.teams.find((t) => t.id === teamId);
  const toggle = (c: Cat) => {
    const n = new Set(cats);
    if (n.has(c)) n.delete(c);
    else n.add(c);
    setCats(n);
  };

  return (
    <div className="page fixed">
      <SkyBackdrop altitude={0.3} cloudsLeftOf={0.6} />
      <Header page="scout" />
      <main className="split">
        <section className="split-map">
          {map && <IslandCanvas map={map} draw={draw} className="split-canvas" ariaLabel="Where this team uses utility" />}
          {!every && <div className="map-filters">
            <div className="seg2" role="group" aria-label="View">
              <button aria-pressed={view === "utility"} onClick={() => setView("utility")}>
                {copy.scout.utility}
              </button>
              <button aria-pressed={view === "op"} onClick={() => setView("op")}>
                {copy.scout.operator}
              </button>
            </div>
            {view === "utility" ? (
              <div className="chips" role="group" aria-label="Kinds of utility">
                {CATS.map((c) => (
                  <button key={c.id} className="chip2" aria-pressed={cats.has(c.id)} onClick={() => toggle(c.id)}>
                    <GlyphIcon cat={c.id} />
                    {c.label}
                  </button>
                ))}
                <span className="more">
                  <button className="chip2" aria-expanded={more} onClick={() => setMore(!more)}>
                    {copy.scout.more}
                  </button>
                  {more && (
                    <span className="more-panel">
                      <label className="tp-check">
                        <input type="checkbox" checked={side === "a"} onChange={(e) => setSide(e.target.checked ? "a" : "d")} />
                        {copy.scout.attackSide}
                      </label>
                      <span className="dim">{copy.scout.castFrom}</span>
                      <span className="dim">{copy.scout.ults}</span>
                    </span>
                  )}
                </span>
              </div>
            ) : (
              <label className="op-slider">
                <span>0:{opT.padStart(2, "0")}</span>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={1}
                  value={["5", "15", "30", "45"].indexOf(opT)}
                  onChange={(e) => setOpT((["5", "15", "30", "45"] as const)[Number(e.target.value)])}
                  aria-label="Time in the round"
                />
              </label>
            )}
          </div>}
        </section>
        <section className="split-side">
          {map && (
            <div className="sentence sentence-small">
              <span className="sw">{copy.scout.how}</span>{" "}
              <Dropdown label="Team" size="small" value={every ? copy.scout.allTeams : info ? shortName(info) : ""}>
                {(close) => <TeamMenu map={map} current={teamId} close={close} onPick={setTeamId} extra={{ id: "all", label: copy.scout.everyTeam, rounds: map.league.defenseRounds }} />}
              </Dropdown>{" "}
              <span className="sw">{copy.scout.defend}</span>{" "}
              <Dropdown label="Map" size="small" value={cap(mapName)}>
                {(close) => <MapMenu current={mapName} close={close} onPick={setMapName} />}
              </Dropdown>
              <span className="sw">{copy.scout.q}</span>
            </div>
          )}
          {every && (
            <>
              <ol className="habits">
                {leagueHabits.map((h) => (
                  <li key={h.id}>
                    <button className="habit" aria-pressed={sel === h.id} onClick={() => setSel(sel === h.id ? null : h.id)} onMouseEnter={() => setSel(h.id)}>
                      <GlyphIcon cat="trap" />
                      <span className="habit-label">{h.label}</span>
                      <span className="bar2" aria-hidden="true">
                        <i style={{ width: `${(h.k / Math.max(1, h.n)) * 100}%`, background: color("trap") }} />
                      </span>
                      <span className="habit-n">{copy.scout.agentRounds(h.k, h.n, h.agent)}</span>
                    </button>
                  </li>
                ))}
                {(() => {
                  const L = league?.maps[mapName];
                  return (
                    <>
                      {L?.operator && (
                        <li>
                          <div className="habit static">
                            <GlyphIcon cat="op" />
                            <span className="habit-label">{copy.scout.opRow}</span>
                            <span className="bar2" aria-hidden="true">
                              <i style={{ width: `${L.operator.rate * 100}%` }} />
                            </span>
                            <span className="habit-n">{copy.scout.pctOf(Math.round(L.operator.rate * 100), L.operator.rounds)}</span>
                          </div>
                        </li>
                      )}
                      {L?.sites && L.sites.length > 0 && (
                        <li>
                          <div className="habit static">
                            <GlyphIcon cat="site" />
                            <span className="habit-label">{copy.scout.sites}</span>
                            <span className="sites-mini" aria-label={L.sites.map((x) => `${x.letter} ${Math.round((x.empty ?? 0) * 100)}%`).join("; ")}>
                              {L.sites.map((x) => (
                                <span key={x.letter} className="site-mini">
                                  <b>{x.letter}</b>
                                  <span className="bar2">
                                    <i style={{ width: `${(x.empty ?? 0) * 100}%` }} />
                                  </span>
                                  <span>{Math.round((x.empty ?? 0) * 100)}%</span>
                                </span>
                              ))}
                            </span>
                          </div>
                        </li>
                      )}
                    </>
                  );
                })()}
              </ol>
              {map && <p className="legend-line">{copy.scout.leagueNote(map.league.defenseRounds, map.league.games)}</p>}
            </>
          )}
          {data && !every && view === "utility" && (
            <>
              <ol className="habits">
                {habits.map((h) => (
                  <li key={h.id}>
                    <button className="habit" aria-pressed={sel === h.id} onClick={() => setSel(sel === h.id ? null : h.id)} onMouseEnter={() => h.cat !== "site" && setSel(h.id)}>
                      <GlyphIcon cat={h.cat} />
                      <span className="habit-label">{h.label}</span>
                      {h.sites ? (
                        <span className="sites-mini" aria-label={h.sites.map((s) => `${s.letter} ${Math.round(s.rate * 100)}%, league ${Math.round(s.league * 100)}%`).join("; ")}>
                          {h.sites.map((s) => (
                            <span key={s.letter} className="site-mini">
                              <b>{s.letter}</b>
                              <span className="bar2">
                                <i style={{ width: `${s.rate * 100}%` }} />
                                <em style={{ left: `${s.league * 100}%` }} />
                              </span>
                              <span>{Math.round(s.rate * 100)}%</span>
                            </span>
                          ))}
                        </span>
                      ) : (
                        <>
                          <span className="bar2" aria-hidden="true">
                            <i style={{ width: `${(h.k / Math.max(1, h.n)) * 100}%`, background: h.cat === "trap" ? color("trap") : undefined }} />
                          </span>
                          <span className="habit-n">
                            <span className={`held ${h.held === true ? "on" : h.held === false ? "off" : "na"}`} aria-hidden="true" />
                            {copy.scout.rounds(h.k, h.n)}
                          </span>
                        </>
                      )}
                    </button>
                    {sel === h.id && h.keys.length > 0 && (
                      <button className="btn primary small try" onClick={() => lab.send({ map: mapName, team: teamId, launch: false, filters: { subset: { keys: h.keys, label: h.label } } })}>
                        {copy.scout.try}
                      </button>
                    )}
                    {h.small && (data?.defenseRounds ?? 0) >= 40 && <span className="small-tag">{copy.scout.small}</span>}
                  </li>
                ))}
              </ol>
              <p className="legend-line">
                <span className="held on" /> {copy.scout.heldLegend}
                {data.defenseRounds < 40 && <b className="small-tag">{copy.scout.smallTeam(data.defenseRounds)}</b>}
              </p>
            </>
          )}
          {data && !every && view === "op" && (
            <div>
              <h1 className="page-h wide">{copy.scout.opShare(data.operator.length, data.defenseRounds)}</h1>
              <p className="lab-line">{copy.scout.opLeague(Math.round((map?.league.opRate ?? 0) * 100))}</p>
              <p className="lab-small">
                {copy.scout.opWhere}, 0:{opT.padStart(2, "0")}
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
