import { useEffect, useMemo, useRef, useState } from "react";
import { DATA_ROOT, loadMapCached } from "../engine/load";
import type { MapData, TeamInfo } from "../engine/types";
import { lab } from "../lab/store";
import { drawAttacker, SPOT, INK } from "../lab/stage";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { IslandCanvas } from "../ui/IslandCanvas";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import { Dropdown, MapMenu, TeamMenu, cap } from "../ui/Sentence";
import { shortName } from "../ui/teams";
import type { View } from "../render/view";
import { buildPath, Walker } from "../engine/route";
import { fz } from "../ui/scale";

interface BBPlayer {
  name: string;
  agent: string;
  share: number; // how far the earlier rounds expected this path to get, 0..1
  spot: number; // callout index where it was usually spotted, -1 if never
  fight: number | null; // share of the real path at the first kill involving this player
  ft: number | null; // seconds into the round of that first kill
  died: number | null;
  path: number[]; // x,y every second
}
interface BBRound {
  key: string;
  date: string;
  opp: string;
  oppId: string;
  event: string;
  n: number;
  win: boolean;
  plant: string | null;
  prior: number;
  players: BBPlayer[];
}
interface BBTeam {
  team: string;
  name: string;
  paths: number;
  spots: { place: string; x: number; y: number; n: number }[];
  rounds: BBRound[];
}
interface BBIndex {
  teams: { id: string; name: string; rounds: number; paths: number }[];
}

const BLUE = "#2E86F0";
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function BlackBox() {
  const [mapName, setMapName] = useState("lotus");
  const [teamId, setTeamId] = useState("79"); // Cloud9
  const [map, setMap] = useState<MapData | null>(null);
  const [index, setIndex] = useState<BBIndex | null>(null);
  const [data, setData] = useState<BBTeam | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    loadMapCached(mapName).then(setMap);
    fetch(`${DATA_ROOT}/${mapName}/blackbox/index.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((ix: BBIndex) => {
        setIndex(ix);
        setMissing(false);
        if (!ix.teams.find((t) => t.id === teamId)) setTeamId([...ix.teams].sort((a, b) => b.rounds - a.rounds)[0]?.id ?? teamId);
      })
      .catch(() => setMissing(true));
  }, [mapName]);
  useEffect(() => {
    setData(null);
    setSel(null);
    fetch(`${DATA_ROOT}/${mapName}/blackbox/${teamId}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => setData(null));
  }, [mapName, teamId]);

  const allowed = useMemo(() => new Set(index?.teams.map((t) => t.id) ?? []), [index]);
  const include = useMemo(() => (id: string) => allowed.has(id), [allowed]);
  const info: TeamInfo | undefined = map?.teams.find((t) => t.id === teamId);
  const name = info ? shortName(info) : shortName({ name: data?.name ?? "" });
  const paths = data ? data.rounds.flatMap((r) => r.players) : [];
  const spotted = data ? data.spots.reduce((a, s) => a + s.n, 0) : 0;
  const top = data?.spots[0];
  const dominant = !!top && top.n >= 3 && top.n >= 1.25 * (data?.spots[1]?.n ?? 0) && top.n >= 0.15 * spotted;
  const round = data?.rounds.find((r) => r.key === sel) ?? null;
  // real paths are sampled once a second; route them along the corridors so they never cross walls
  const walker = useMemo(() => (map ? new Walker(map) : null), [map]);
  const routed = useMemo(() => {
    if (!round || !walker) return [];
    return round.players.map((p) => {
      const points = [];
      for (let i = 0; i < p.path.length; i += 4) points.push({ x: p.path[i], y: p.path[i + 1], hold: 0 });
      if (p.path.length >= 2) points.push({ x: p.path[p.path.length - 2], y: p.path[p.path.length - 1], hold: 0 });
      return buildPath(walker, { leave: 0, points }).xy;
    });
  }, [round, walker]);

  const draw = (ctx: CanvasRenderingContext2D, view: View, t: number) => {
    if (!data || !map) return;
    if (!round) {
      const max = Math.max(1, ...data.spots.map((s) => s.n));
      data.spots.slice(0, 8).forEach((s, i) => {
        const [x, y] = view.toScreen(s.x, s.y);
        const r = 6 + Math.sqrt(s.n / max) * 22;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 && dominant ? "rgba(255,106,31,0.85)" : "rgba(255,106,31,0.42)";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#FFFFFF";
        ctx.stroke();
        if (i < 3) {
          const text = `${s.place}  ${s.n}`;
          ctx.font = `700 ${fz(12.5)}px "Archivo Variable", sans-serif`;
          const tw = ctx.measureText(text).width + 14;
          ctx.fillStyle = i === 0 && dominant ? "#FF6A1F" : "rgba(11,31,75,0.85)";
          ctx.beginPath();
          ctx.roundRect(x + r + 4, y - 11, tw, 22, 11);
          ctx.fill();
          ctx.fillStyle = "#FFFFFF";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(text, x + r + 11, y + 0.5);
        }
      });
      return;
    }
    // replay: the five real paths, each drawn by an attacker dot
    const phase = (t * 0.18) % 1.15;
    round.players.forEach((p, pi) => {
      const xy = routed[pi];
      if (!xy) return;
      const pts: [number, number][] = [];
      for (let i = 0; i < xy.length; i += 2) pts.push(view.toScreen(xy[i], xy[i + 1]));
      if (pts.length < 2) return;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 6;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.strokeStyle = p.ft !== null && p.ft <= 20 ? SPOT : INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      let total = 0;
      for (let q = 1; q < pts.length; q++) total += Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
      let d = Math.min(1, phase) * total;
      let q = 1;
      for (; q < pts.length; q++) {
        const seg = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
        if (d <= seg) break;
        d -= seg;
      }
      q = Math.min(pts.length - 1, q);
      const seg = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]) || 1;
      const ax = pts[q - 1][0] + ((pts[q][0] - pts[q - 1][0]) * d) / seg;
      const ay = pts[q - 1][1] + ((pts[q][1] - pts[q - 1][1]) * d) / seg;
      drawAttacker(ctx, ax, ay, Math.atan2(pts[q][0] - pts[q - 1][0], -(pts[q][1] - pts[q - 1][1])), 5.5);
      if (p.spot >= 0) {
        const c = map.callouts[p.spot];
        const [cx, cy] = view.toScreen(c.x, c.y);
        ctx.beginPath();
        ctx.arc(cx, cy, 9, 0, Math.PI * 2);
        ctx.strokeStyle = SPOT;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    });
  };

  return (
    <div className="page fixed">
      <SkyBackdrop altitude={0.55} cloudsLeftOf={0.6} />
      <Header page="blackbox" />
      <main className="split">
        <section className="split-map">{map && <IslandCanvas map={map} draw={draw} labels="sites" className="split-canvas" ariaLabel="Where this team gets spotted" />}</section>
        <section className="split-side">
          {map && (
            <div className="sentence sentence-small">
              <span className="sw">{copy.bb.where}</span>{" "}
              <Dropdown label="Team" size="small" value={name}>
                {(close) => <TeamMenu map={map} current={teamId} close={close} include={include} onPick={setTeamId} />}
              </Dropdown>{" "}
              <span className="sw">{copy.bb.getSpotted}</span>{" "}
              <Dropdown label="Map" size="small" value={cap(mapName)}>
                {(close) => <MapMenu current={mapName} close={close} onPick={setMapName} />}
              </Dropdown>
              <span className="sw">{copy.bb.q}</span>
            </div>
          )}
          {missing && <p className="lab-line">{copy.bb.none}</p>}
          {data && (
            <>
              <div>
                <h1 className="page-h wide">{dominant && top ? copy.bb.keeps(name, top.place) : copy.bb.spread(name)}</h1>
                {dominant && top && <p className="lab-line">{copy.bb.howOften(top.n, paths.length)}</p>}
              </div>
              <Swarm data={data} />
              <RoundStrip data={data} sel={sel} onSel={setSel} />
              {(
                <div className="lab-actions" style={{ visibility: round && map?.teams.some((t) => t.id === round.oppId) ? "visible" : "hidden" }}>
                  <button
                    className="btn primary"
                    onClick={() => {
                      if (!round) return;
                      const p = round.players[0];
                      const pts = [];
                      for (let i = 0; i < p.path.length; i += 8) pts.push({ x: p.path[i], y: p.path[i + 1], hold: 0 });
                      pts.push({ x: p.path[p.path.length - 2], y: p.path[p.path.length - 1], hold: 0 });
                      lab.send({
                        map: mapName,
                        team: round.oppId,
                        route: { leave: 0, points: pts },
                        launch: false,
                        filters: { before: { date: round.date, series: round.key.split(":")[0], label: `Before ${fmtDay(round.date)}` } },
                      });
                    }}
                  >
                    {copy.bb.open}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

/** Every real attack as a dot: across, how far the earlier rounds expected it to get; color, what really happened. */
function Swarm({ data }: { data: BBTeam }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const ps = data.rounds.flatMap((r) => r.players);
    const bins = 26;
    const cols: boolean[][] = Array.from({ length: bins }, () => []);
    for (const p of ps) cols[Math.min(bins - 1, Math.floor(p.share * bins))].push(p.ft !== null && p.ft <= 20);
    const maxStack = Math.max(1, ...cols.map((col) => col.length));
    const base = h - 24;
    const colW = (w - 8) / bins;
    const r = Math.min(4, colW * 0.3);
    const cell = Math.min(r * 2.2, (base - 4) / maxStack);
    cols.forEach((col, b) => {
      col.sort((a, b2) => Number(a) - Number(b2));
      col.forEach((early, i) => {
        ctx.beginPath();
        ctx.arc(4 + (b + 0.5) * ((w - 8) / bins), base - (i + 0.5) * cell, r, 0, Math.PI * 2);
        ctx.fillStyle = early ? SPOT : BLUE;
        ctx.fill();
      });
    });
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.font = `600 ${fz(12.5)}px "Archivo Variable", sans-serif`;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(copy.bb.leftAxis, 4, base + 7);
    ctx.textAlign = "right";
    ctx.fillText(copy.bb.rightAxis, w - 4, base + 7);
  }, [data]);
  return (
    <figure className="swarm">
      <figcaption>
        <b>{copy.bb.chart}</b>
        <span>
          <i style={{ background: SPOT }} />
          {copy.bb.early}
        </span>
        <span>
          <i style={{ background: BLUE }} />
          {copy.bb.far}
        </span>
      </figcaption>
      <canvas ref={ref} role="img" aria-label="Real attacks placed by how far the tool expected them to get, colored by what happened" />
    </figure>
  );
}

/** One small bar per round, grouped by match: height = how far the earlier rounds expected the team to get. */
function RoundStrip({ data, sel, onSel }: { data: BBTeam; sel: string | null; onSel: (k: string | null) => void }) {
  const rounds = data.rounds.slice(-150);
  let lastMatch = "";
  return (
    <figure className="strip-fig">
    <div className="strip" role="listbox" aria-label={copy.bb.rounds}>
      {rounds.map((r) => {
        const match = `${r.date}${r.opp}`;
        const gap = match !== lastMatch;
        lastMatch = match;
        const avg = r.players.reduce((a, p) => a + p.share, 0) / Math.max(1, r.players.length);
        return (
          <button
            key={r.key}
            role="option"
            aria-selected={sel === r.key}
            aria-label={copy.bb.roundTip(r.opp, fmtDay(r.date), r.n, r.win)}
            className={`strip-bar${gap ? " gap" : ""}${r.win ? " win" : ""}`}
            title={copy.bb.roundTip(r.opp, fmtDay(r.date), r.n, r.win)}
            style={{ height: `${10 + avg * 40}px` }}
            onClick={() => onSel(sel === r.key ? null : r.key)}
          />
        );
      })}
    </div>
    <figcaption>{copy.bb.stripCap}</figcaption>
    </figure>
  );
}
