import { useEffect, useMemo, useState } from "react";
import { DATA_ROOT, loadMap } from "../engine/load";
import type { MapData, Route } from "../engine/types";
import { lab } from "../lab/store";
import { Header } from "../ui/Header";
import { IslandCanvas } from "../ui/IslandCanvas";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import type { View } from "../render/view";

interface BBAttacker {
  name: string;
  agent: string;
  clean: number;
  tested: number;
  caughtAt: string | null;
  caughtT: number | null;
  realFight: number | null;
  died: number | null;
  path: number[];
}
interface BBRound {
  key: string;
  map: string;
  team: string;
  opponent: string;
  opponentId: string;
  event: string;
  date: string;
  n: number;
  win: boolean;
  plant: string | null;
  prior: number;
  attackers: BBAttacker[];
}
interface BBVariation {
  key: string;
  player: string;
  original: number;
  best: number;
  tested: number;
  route: Route;
}
interface BBData {
  summary: { paths: number; flagged: [number, number]; cleared: [number, number] };
  rounds: BBRound[];
  variations: BBVariation[];
  minPrior: number;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtT = (t: number | null) => (t === null ? "–" : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const riskColor = (c: number) => (c < 0.25 ? "#FF4B2B" : c < 0.6 ? "#F0A020" : "#2E9BFF");

export function BlackBox() {
  const [data, setData] = useState<BBData | null>(null);
  const [missing, setMissing] = useState(false);
  const [team, setTeam] = useState("Cloud9 GC");
  const [mapName, setMapName] = useState("lotus");
  const [map, setMap] = useState<MapData | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${DATA_ROOT}/blackbox.json`).then((r) => (r.ok ? r.json() : Promise.reject())).then(setData).catch(() => setMissing(true));
  }, []);
  useEffect(() => {
    loadMap(mapName).then(setMap);
    setSel(null);
  }, [mapName]);

  const rounds = useMemo(() => (data ? data.rounds.filter((r) => r.team === team && r.map === mapName).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n)) : []), [data, team, mapName]);
  const matches = useMemo(() => {
    const m = new Map<string, BBRound[]>();
    for (const r of rounds) {
      const k = `${r.date.slice(0, 10)} ${r.opponent}`;
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()];
  }, [rounds]);
  const paths = rounds.flatMap((r) => r.attackers.map((a) => ({ r, a })));
  const spots = useMemo(() => {
    const m = new Map<string, number>();
    for (const { a } of paths) if (a.caughtAt && a.clean < 0.5) m.set(a.caughtAt, (m.get(a.caughtAt) ?? 0) + 1);
    return [...m.entries()].sort((x, y) => y[1] - x[1]);
  }, [paths]);
  const selRound = rounds.find((r) => r.key === sel) ?? null;
  const flaggedFine = paths.filter(({ a }) => a.tested >= 15 && a.clean < 0.25 && (a.realFight === null || a.realFight > 30)).slice(0, 4);
  const clearedBad = paths.filter(({ a }) => a.tested >= 15 && a.clean >= 0.6 && a.died !== null && a.died <= 20).slice(0, 4);
  const counts = { maps: new Set(rounds.map((r) => r.key.split(":")[1])).size };

  const draw = (ctx: CanvasRenderingContext2D, view: View) => {
    if (!map) return;
    if (!selRound) {
      for (const [name, n] of spots) {
        const c = map.callouts.find((q) => q.name === name);
        if (!c) continue;
        const [px, py] = view.toScreen(c.x, c.y);
        const total = Math.max(1, paths.length);
        const r = 6 + Math.sqrt(n / total) * 34;
        ctx.fillStyle = "rgba(255,75,43,0.82)";
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
        ctx.fillStyle = "#fff";
        ctx.font = `800 12px "Archivo Variable", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(n), px, py);
      }
      return;
    }
    for (const a of selRound.attackers) {
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 6;
      ctx.lineJoin = "round";
      const pts: [number, number][] = [];
      for (let i = 0; i < a.path.length; i += 2) pts.push(view.toScreen(a.path[i], a.path[i + 1]));
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.strokeStyle = riskColor(a.clean);
      ctx.lineWidth = 3;
      ctx.stroke();
      const [ex, ey] = pts[pts.length - 1];
      ctx.fillStyle = "#0B1F4D";
      ctx.font = `700 11px "Archivo Variable", sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "rgba(251,248,241,0.95)";
      ctx.lineWidth = 3;
      ctx.strokeText(`${a.name} ${pct(a.clean)}`, ex + 7, ey);
      ctx.fillText(`${a.name} ${pct(a.clean)}`, ex + 7, ey);
      if (a.caughtAt && a.clean < 0.6) {
        const c = map.callouts.find((q) => q.name === a.caughtAt);
        if (c) {
          const [cx, cy] = view.toScreen(c.x, c.y);
          ctx.fillStyle = "#FF4B2B";
          ctx.fillRect(cx - 4, cy - 4, 8, 8);
        }
      }
    }
  };

  const openInLab = (r: BBRound, a: BBAttacker) => {
    const pts: Route["points"] = [];
    for (let i = 0; i < a.path.length; i += 12) pts.push({ x: a.path[i], y: a.path[i + 1], hold: 0 });
    pts.push({ x: a.path[a.path.length - 2], y: a.path[a.path.length - 1], hold: 0 });
    lab.send({
      map: r.map,
      team: r.opponentId,
      route: { leave: 0, points: pts },
      filters: { before: { date: r.date, series: r.key.split(":")[0], label: `Only what ${r.opponent} showed before ${fmtDate(r.date)}` } },
    });
  };

  return (
    <div className="page">
      <SkyBackdrop altitude={0.6} />
      <Header page="blackbox" />
      <main className="page-main blackbox">
        <div className="scout-title">
          <h1 className="wide">Black Box</h1>
          <p className="lede">
            Cloud9's real attacks, replayed against only what each opponent had shown before that match. Where each player got caught, and what else was
            open.
          </p>
          <div className="toolbar">
            <div className="seg" role="group" aria-label="Team">
              {["Cloud9 GC", "Cloud9"].map((t) => (
                <button key={t} aria-pressed={team === t} onClick={() => { setTeam(t); setSel(null); }}>
                  {t}
                </button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Map">
              {["haven", "lotus", "pearl"].map((m) => (
                <button key={m} aria-pressed={mapName === m} onClick={() => setMapName(m)}>
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {missing && <p>Black Box data isn't built yet. Run the Black Box task (see README).</p>}
        {data && (
          <div className="scout-grid">
            <section className="scout-map">
              {map && <IslandCanvas map={map} draw={draw} className="scout-canvas" ariaLabel={selRound ? "The five real attack paths of the selected round, colored by risk" : "Where Cloud9 attackers got caught most often"} />}
              <p className="note">
                {selRound ? (
                  <>
                    Each line is a real Cloud9 path until the player died, planted or 40 s passed. The percentage is how many of {selRound.opponent}'s{" "}
                    {selRound.prior} earlier defending rounds it got through clean. <Legend />
                  </>
                ) : (
                  <>Squares: where paths that were caught in more than half of the earlier rounds got caught most often. Pick a round to see its paths.</>
                )}
              </p>
            </section>
            <aside className="scout-side">
              {rounds.length === 0 ? (
                <p>
                  No {team} attack rounds on {mapName} against an opponent with at least {data.minPrior} earlier defending rounds in the data.
                </p>
              ) : (
                <>
                  <div className="bb-summary">
                    <span className="wide big">{rounds.length}</span> attack rounds on {counts.maps} maps,{" "}
                    {paths.length} player paths
                  </div>
                  {spots.length > 0 && (() => {
                    const half = Math.floor(rounds.length / 2);
                    const count = (rr: BBRound[]) => rr.reduce((n, r) => n + r.attackers.filter((a) => a.caughtAt === spots[0][0] && a.clean < 0.5).length, 0);
                    const paths = (rr: BBRound[]) => rr.reduce((n, r) => n + r.attackers.length, 0);
                    const o = [count(rounds.slice(0, half)), paths(rounds.slice(0, half))];
                    const nw = [count(rounds.slice(half)), paths(rounds.slice(half))];
                    return (
                      <div className="finding">
                        <div className="finding-text">
                          {team}'s attack paths on {mapName.charAt(0).toUpperCase() + mapName.slice(1)} got caught most at {spots[0][0]}
                        </div>
                        <div className="evidence">
                          <span className="wide big">{Math.round((spots[0][1] / Math.max(1, paths(rounds))) * 100)}%</span>
                          <span>{spots[0][1]} of {paths(rounds)} paths{spots[1] && <> · next: {spots[1][0]} ({spots[1][1]})</>}</span>
                        </div>
                        <div className="checks">
                          <span className={o[1] && nw[1] && nw[0] / nw[1] >= 0.6 * (o[0] / o[1]) ? "ok" : "warn"}>
                            Older matches: {o[0]} of {o[1]} · newer: {nw[0]} of {nw[1]}
                          </span>
                          {rounds.length < 20 && <span className="warn">Small sample</span>}
                        </div>
                      </div>
                    );
                  })()}
                  {selRound && (
                    <div className="card">
                      <div className="card-kicker">
                        Round {selRound.n} vs {selRound.opponent} · {fmtDate(selRound.date)} · {selRound.win ? "won" : "lost"}
                        {selRound.plant ? `, planted ${selRound.plant}` : ""}
                      </div>
                      <table className="compare small">
                        <tbody>
                          {selRound.attackers.map((a) => {
                            const v = data.variations.find((x) => x.key === selRound.key && x.player === a.name);
                            return (
                              <tr key={a.name}>
                                <td>
                                  <b>{a.name}</b> <span className="dim">{a.agent}</span>
                                  <div className="dim small">
                                    {a.caughtAt && a.clean < 0.6 ? `caught most at ${a.caughtAt}, around ${fmtT(a.caughtT)}` : "rarely caught"}
                                    {" · "}
                                    {a.realFight !== null ? `real first fight at ${fmtT(a.realFight)}` : "no fight in the data"}
                                    {v && v.best > v.original && <> · a variation went {pct(v.original)} → {pct(v.best)} on the same earlier rounds</>}
                                  </div>
                                </td>
                                <td className="num" style={{ color: riskColor(a.clean) }}>{pct(a.clean)}</td>
                                <td>
                                  <button className="btn small" onClick={() => openInLab(selRound, a)}>Lab →</button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <h3 style={{ marginTop: 20 }}>Rounds</h3>
                  <div className="bb-list">
                    {matches.map(([k, rs]) => (
                      <div key={k} className="bb-match">
                        <div className="bb-match-head">
                          {fmtDate(rs[0].date)} vs <b>{rs[0].opponent}</b> <span className="dim">· {rs[0].event}</span>
                        </div>
                        <div className="bb-rounds">
                          {rs.map((r) => (
                            <button key={r.key} className="bb-round" aria-pressed={sel === r.key} onClick={() => setSel(sel === r.key ? null : r.key)} title={`Round ${r.n}: ${r.win ? "won" : "lost"}`}>
                              <span className="mono">{r.n}</span>
                              <span className="bb-bars" aria-hidden="true">
                                {r.attackers.map((a) => (
                                  <i key={a.name} style={{ height: `${8 + a.clean * 18}px`, background: riskColor(a.clean) }} />
                                ))}
                              </span>
                              <span className={r.win ? "w" : "l"}>{r.win ? "W" : "L"}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <h3 style={{ marginTop: 20 }}>Where the engine was wrong</h3>
                  <p className="dim">Honest misses, so you know how far to trust it.</p>
                  <ul className="misses">
                    {flaggedFine.map(({ r, a }) => (
                      <li key={r.key + a.name}>
                        <b>Flagged, went fine:</b> {a.name}, round {r.n} vs {r.opponent} ({fmtDate(r.date)}): {pct(a.clean)} clean on earlier rounds, but no
                        fight in the first 30 s.
                      </li>
                    ))}
                    {clearedBad.map(({ r, a }) => (
                      <li key={r.key + a.name + "c"}>
                        <b>Cleared, went badly:</b> {a.name}, round {r.n} vs {r.opponent} ({fmtDate(r.date)}): {pct(a.clean)} clean on earlier rounds, died
                        at {fmtT(a.died)}.
                      </li>
                    ))}
                    {flaggedFine.length + clearedBad.length === 0 && <li className="dim">None on this map.</li>}
                  </ul>
                </>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

function Legend() {
  return (
    <span className="legend-inline">
      <i style={{ background: "#FF4B2B" }} /> under 25% clean <i style={{ background: "#F0A020" }} /> 25–60% <i style={{ background: "#2E9BFF" }} /> 60% or more
    </span>
  );
}
