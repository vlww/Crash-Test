import { useEffect, useMemo, useState } from "react";
import { DATA_ROOT, loadMap } from "../engine/load";
import type { MapData } from "../engine/types";
import { lab } from "../lab/store";
import { Header } from "../ui/Header";
import { IslandCanvas } from "../ui/IslandCanvas";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import type { View } from "../render/view";

export interface Cast {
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
  vx: number | null;
  vy: number | null;
  at: string;
}
type Cat = "trap" | "recon" | "smoke" | "stall" | "flash";
interface Finding {
  kind: string;
  text: string;
  k: number;
  n: number;
  rate: number;
  league: number | null;
  leagueN: number;
  older: [number, number];
  newer: [number, number];
  held: boolean | null;
  small: boolean;
  score: number;
  send: { label: string; operatorOnly?: boolean } | null;
  keys: string[];
}
interface ScoutData {
  team: string;
  name: string;
  abilities: Cast[];
  findings: Finding[];
  operator: { r: string; date: string; player: string | null; "5": [string, number] | null; "15": [string, number] | null; "30": [string, number] | null; "45": [string, number] | null }[];
  attackRounds: number;
  defenseRounds: number;
}

const CATS: { id: Cat; label: string; color: string; hint: string }[] = [
  { id: "trap", label: "Traps", color: "#FF4B2B", hint: "trapwires, alarm bots, turrets, Vyse walls, Chamber trips" },
  { id: "recon", label: "Recon", color: "#2E6BE6", hint: "recon darts, drones, cameras" },
  { id: "smoke", label: "Smokes", color: "#5D6788", hint: "anything that blocks vision" },
  { id: "stall", label: "Stalls", color: "#D99100", hint: "slows, stuns, molotovs, walls that delay a push" },
  { id: "flash", label: "Flashes", color: "#0B1F4D", hint: "blinds" },
];
const TIMES: { id: string; label: string; lo: number; hi: number }[] = [
  { id: "buy", label: "Buy phase", lo: -60, hi: 0 },
  { id: "early", label: "0–20 s", lo: 0, hi: 20 },
  { id: "mid", label: "20–45 s", lo: 20, hi: 45 },
  { id: "late", label: "After 45 s", lo: 45, hi: 999 },
];
const MAPS = ["haven", "lotus", "pearl"];
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function glyph(ctx: CanvasRenderingContext2D, cat: Cat, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  switch (cat) {
    case "trap":
      ctx.strokeRect(x - s, y - s, s * 2, s * 2);
      ctx.beginPath();
      ctx.moveTo(x - s, y - s);
      ctx.lineTo(x + s, y + s);
      ctx.moveTo(x + s, y - s);
      ctx.lineTo(x - s, y + s);
      ctx.stroke();
      break;
    case "recon":
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.3);
      ctx.lineTo(x + s * 1.3, y);
      ctx.lineTo(x, y + s * 1.3);
      ctx.lineTo(x - s * 1.3, y);
      ctx.closePath();
      ctx.fill();
      break;
    case "smoke":
      ctx.beginPath();
      ctx.arc(x, y, s * 1.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "stall":
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.3);
      ctx.lineTo(x + s * 1.2, y + s);
      ctx.lineTo(x - s * 1.2, y + s);
      ctx.closePath();
      ctx.fill();
      break;
    case "flash":
      ctx.fillRect(x - s * 1.3, y - 1, s * 2.6, 2);
      ctx.fillRect(x - 1, y - s * 1.3, 2, s * 2.6);
      ctx.fillRect(x - s * 0.6, y - s * 0.6, s * 1.2, s * 1.2);
      break;
  }
}

export function Scout() {
  const [mapName, setMapName] = useState(lab.mapName || "haven");
  const [map, setMap] = useState<MapData | null>(null);
  const [teamId, setTeamId] = useState(lab.teamId || "96");
  const [data, setData] = useState<ScoutData | null>(null);
  const [cats, setCats] = useState<Set<Cat>>(new Set(["trap"]));
  const [side, setSide] = useState<"d" | "a">("d");
  const [times, setTimes] = useState<Set<string>>(new Set(TIMES.map((t) => t.id)));
  const [player, setPlayer] = useState("");
  const [patch, setPatch] = useState("");
  const [showOp, setShowOp] = useState(false);
  const [hover, setHover] = useState<Cast | null>(null);

  useEffect(() => {
    loadMap(mapName).then((m) => {
      setMap(m);
      if (!m.teams.find((t) => t.id === teamId)) setTeamId(m.teams[0].id);
    });
  }, [mapName]);
  useEffect(() => {
    setData(null);
    fetch(`${DATA_ROOT}/${mapName}/teams/${teamId}.scout.json`).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null));
    setPlayer("");
    setPatch("");
  }, [mapName, teamId]);

  const casts = useMemo(() => {
    if (!data) return [];
    return data.abilities.filter((c) => {
      if (c.side !== side || !cats.has(c.cat)) return false;
      if (player && c.player !== player) return false;
      if (patch && c.patch !== patch) return false;
      const tm = TIMES.find((x) => c.t >= x.lo && c.t < x.hi);
      return !!tm && times.has(tm.id);
    });
  }, [data, side, cats, player, patch, times]);
  const roundsInView = useMemo(() => new Set(casts.map((c) => c.r)).size, [casts]);
  const players = useMemo(() => (data ? [...new Set(data.abilities.filter((c) => c.side === side).map((c) => `${c.player}|${c.agent}`))].sort() : []), [data, side]);
  const patches = useMemo(() => (data ? [...new Set(data.abilities.map((c) => c.patch))].sort() : []), [data]);
  const totalRounds = side === "d" ? data?.defenseRounds ?? 0 : data?.attackRounds ?? 0;
  const team = map?.teams.find((t) => t.id === teamId);
  const opRounds = data?.operator ?? [];

  const draw = (ctx: CanvasRenderingContext2D, view: View) => {
    if (showOp) {
      const spots = new Map<string, { n: number; x: number; y: number }>();
      for (const o of opRounds) {
        const s = o["15"];
        if (!s) continue;
        const c = map!.callouts.find((q) => q.name === s[0]);
        if (!c) continue;
        const v = spots.get(s[0]) ?? { n: 0, x: c.x, y: c.y };
        v.n++;
        spots.set(s[0], v);
      }
      for (const [name, v] of spots) {
        const [px, py] = view.toScreen(v.x, v.y);
        const r = 8 + Math.sqrt(v.n) * 5;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(11,31,77,0.85)";
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = `800 12px "Archivo Variable", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(v.n), px, py);
        void name;
      }
      return;
    }
    for (const c of casts) {
      const [px, py] = view.toScreen(c.x, c.y);
      const cat = CATS.find((k) => k.id === c.cat)!;
      if (c.vx !== null && c.vy !== null) {
        // aim: a short line in the direction the caster was looking
        const [qx, qy] = view.toScreen(c.x + c.vx * 260, c.y + c.vy * 260);
        ctx.strokeStyle = cat.color + "66";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(qx, qy);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.8;
      glyph(ctx, c.cat, px, py, 3.2, cat.color);
      ctx.globalAlpha = 1;
    }
    if (hover) {
      const [px, py] = view.toScreen(hover.x, hover.y);
      ctx.strokeStyle = "#FFB020";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  return (
    <div className="page">
      <SkyBackdrop altitude={0.25} />
      <Header page="scout" />
      <main className="page-main scout">
        <div className="scout-title">
          <h1 className="wide">Scout</h1>
          <div className="matchup big">
            <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              {map?.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <span>on</span>
            <select aria-label="Map" value={mapName} onChange={(e) => setMapName(e.target.value)}>
              {MAPS.map((m) => (
                <option key={m} value={m}>
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </div>
          {team && (
            <p className="dim">
              {team.rounds} defending rounds and {data?.attackRounds ?? "…"} attacking rounds on {team.games} maps, {team.first} to {team.last}
            </p>
          )}
        </div>
        <div className="scout-grid">
          <section className="scout-map">
            <div className="toolbar">
              <div className="seg" role="group" aria-label="Side">
                <button aria-pressed={side === "d"} onClick={() => setSide("d")}>On defence</button>
                <button aria-pressed={side === "a"} onClick={() => setSide("a")}>On attack</button>
              </div>
              <div className="seg" role="group" aria-label="Kinds of utility">
                {CATS.map((c) => (
                  <button key={c.id} aria-pressed={cats.has(c.id)} title={c.hint} onClick={() => { setShowOp(false); setCats(toggle(cats, c.id)); }}>
                    <Glyph cat={c.id} color={cats.has(c.id) ? c.color : "#fff"} /> {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="toolbar">
              <div className="seg" role="group" aria-label="Round time">
                {TIMES.map((t) => (
                  <button key={t.id} aria-pressed={times.has(t.id)} onClick={() => setTimes(toggle(times, t.id))}>
                    {t.label}
                  </button>
                ))}
              </div>
              <select className="pill" aria-label="Player" value={player} onChange={(e) => setPlayer(e.target.value)}>
                <option value="">All players</option>
                {players.map((p) => {
                  const [name, agent] = p.split("|");
                  return (
                    <option key={p} value={name}>
                      {name} ({agent})
                    </option>
                  );
                })}
              </select>
              <select className="pill" aria-label="Patch" value={patch} onChange={(e) => setPatch(e.target.value)}>
                <option value="">All patches</option>
                {patches.map((p) => (
                  <option key={p} value={p}>
                    Patch {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="scout-canvas-wrap">
              {map && <IslandCanvas map={map} draw={draw} className="scout-canvas" ariaLabel="Map of where this team used utility" onClickWorld={(x, y) => {
                let best: Cast | null = null;
                let bd = 400 * 400;
                for (const c of casts) {
                  const d = (c.x - x) ** 2 + (c.y - y) ** 2;
                  if (d < bd) {
                    bd = d;
                    best = c;
                  }
                }
                setHover(best);
              }} />}
            </div>
            <p className="note">
              {showOp
                ? `Where their Operator player stood 15 s into the round, in ${opRounds.length} Operator rounds.`
                : `${casts.length.toLocaleString()} casts in ${roundsInView} of ${totalRounds} rounds. Marks show where the player stood when they cast it and which way they were looking; where it landed isn't recorded.`}
              {hover && !showOp && (
                <>
                  {" "}
                  <b>
                    {hover.player} ({hover.agent}), {hover.ab.replace(/-/g, " ")} at {fmtT(hover.t)} from {hover.at}, {hover.date}.
                  </b>
                </>
              )}
            </p>
          </section>
          <aside className="scout-side">
            <h2 className="wide">What stands out</h2>
            {!data && <p className="dim">Loading…</p>}
            {data && data.findings.length === 0 && <p className="dim">Not enough rounds for findings.</p>}
            <ol className="findings">
              {data?.findings.slice(0, 6).map((f, i) => (
                <li key={i} className="finding">
                  <div className="finding-text">{f.text}</div>
                  <div className="evidence">
                    <span className="wide big">{pct(f.rate)}</span>
                    <span>
                      {f.k} of {f.n} rounds
                      {f.league !== null && (
                        <>
                          {" "}· {f.rate >= f.league ? "more" : "less"} often than the league ({pct(f.league)} of {f.leagueN.toLocaleString()})
                        </>
                      )}
                    </span>
                  </div>
                  <div className="checks">
                    {f.held === true && <span className="ok">Held up in their newer rounds: {f.newer[0]} of {f.newer[1]}</span>}
                    {f.held === false && <span className="warn">Did not hold up in newer rounds: {f.newer[0]} of {f.newer[1]}</span>}
                    {f.held === null && <span className="dim">Too few newer rounds to check</span>}
                    {f.small && <span className="warn">Small sample</span>}
                  </div>
                  {f.send && (
                    <button
                      className="btn small"
                      onClick={() =>
                        lab.send({
                          map: mapName,
                          team: teamId,
                          filters: f.send!.operatorOnly ? { operatorOnly: true } : { subset: { keys: f.keys, label: f.send!.label } },
                        })
                      }
                    >
                      Attack into this in the Lab →
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <h2 className="wide" style={{ marginTop: 32 }}>Operator</h2>
            <OperatorProfile data={data} league={map?.league.opRate ?? 0} mapName={mapName} onShow={() => setShowOp(!showOp)} showing={showOp} />
          </aside>
        </div>
      </main>
    </div>
  );
}

function fmtT(t: number) {
  if (t < 0) return "buy phase";
  return `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
}

function Glyph({ cat, color }: { cat: Cat; color: string }) {
  return (
    <canvas
      width={14}
      height={14}
      style={{ width: 14, height: 14, verticalAlign: -2 }}
      aria-hidden="true"
      ref={(c) => {
        if (!c) return;
        const ctx = c.getContext("2d")!;
        ctx.clearRect(0, 0, 14, 14);
        glyph(ctx, cat, 7, 7, 4, color);
      }}
    />
  );
}

function OperatorProfile({ data, league, mapName, onShow, showing }: { data: ScoutData | null; league: number; mapName: string; onShow: () => void; showing: boolean }) {
  if (!data) return null;
  const n = data.operator.length;
  const holders = new Map<string, number>();
  for (const o of data.operator) if (o.player) holders.set(o.player, (holders.get(o.player) ?? 0) + 1);
  const hs = [...holders.entries()].sort((a, b) => b[1] - a[1]);
  const fwd = (["5", "15", "30", "45"] as const).map((t) => {
    const v = data.operator.map((o) => o[t]?.[1]).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
    return { t, med: v.length ? v[Math.floor(v.length / 2)] : null, n: v.length };
  });
  const maxF = Math.max(1, ...fwd.map((f) => f.med ?? 0));
  return (
    <div className="op">
      <p>
        <span className="wide big">{pct(n / Math.max(1, data.defenseRounds))}</span> of defending rounds: {n} of {data.defenseRounds}. Every team on{" "}
        {mapName.charAt(0).toUpperCase() + mapName.slice(1)}: {pct(league)}.
        {data.defenseRounds < 20 && <span className="warn"> Small sample.</span>}
      </p>
      {hs.length > 0 && (
        <div className="op-holders">
          {hs.slice(0, 4).map(([name, k]) => (
            <div key={name} className="op-row">
              <span>{name}</span>
              <span className="bar" style={{ width: `${(k / n) * 100}%` }} />
              <span className="mono">{k}</span>
            </div>
          ))}
        </div>
      )}
      <div className="op-forward" role="img" aria-label={fwd.map((f) => `${f.t} s: ${f.med ?? "unknown"} m from their spawn`).join(", ")}>
        <div className="dim">How far from their own spawn the Operator stood (median metres)</div>
        {fwd.map((f) => (
          <div key={f.t} className="op-row">
            <span className="mono">0:{f.t.padStart(2, "0")}</span>
            <span className="bar dark" style={{ width: `${((f.med ?? 0) / maxF) * 100}%` }} />
            <span className="mono">{f.med ?? "–"} m</span>
          </div>
        ))}
      </div>
      <button className="btn small" aria-pressed={showing} onClick={onShow}>
        {showing ? "Back to utility" : "Show where they stood at 0:15"}
      </button>
    </div>
  );
}
