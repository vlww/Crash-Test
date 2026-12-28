import { useEffect, useMemo, useRef, useState } from "react";
import { DATA_ROOT, loadMapCached } from "../engine/load";
import type { MapData, TeamInfo } from "../engine/types";
import { lab } from "../lab/store";
import { drawAttacker, INK } from "../lab/stage";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { IslandCanvas } from "../ui/IslandCanvas";
import { loadProblem, Problem } from "../ui/Problem";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import { Dropdown, MapMenu, TeamMenu, cap } from "../ui/Sentence";
import { shortName } from "../ui/teams";
import type { View } from "../render/view";
import { buildPath, nearestFloor, Walker } from "../engine/route";
import { drawLabels, placeLabels, type LabelBox } from "../render/labels";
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

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function BlackBox() {
  const [mapName, setMapName] = useState("lotus");
  const [teamId, setTeamId] = useState("1079"); // Sentinels
  const [map, setMap] = useState<MapData | null>(null);
  const [index, setIndex] = useState<BBIndex | null>(null);
  const [data, setData] = useState<BBTeam | null>(null);
  const [sel, setSel] = useState<number>(0);
  const [hover, setHover] = useState<number>(-1);
  const [missing, setMissing] = useState(false);
  const [fail, setFail] = useState<unknown>(null);

  useEffect(() => {
    loadMapCached(mapName).then(setMap, setFail);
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
    setSel(0);
    fetch(`${DATA_ROOT}/${mapName}/blackbox/${teamId}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => setData(null));
  }, [mapName, teamId]);

  const allowed = useMemo(() => new Set(index?.teams.map((t) => t.id) ?? []), [index]);
  const include = useMemo(() => (id: string) => allowed.has(id), [allowed]);
  const info: TeamInfo | undefined = map?.teams.find((t) => t.id === teamId);
  const name = info ? shortName(info) : shortName({ name: data?.name ?? "" });
  const paths = data ? data.rounds.flatMap((r) => r.players.map((p) => ({ p, r }))) : [];
  const spotted = data ? data.spots.reduce((a, s) => a + s.n, 0) : 0;
  const top = data?.spots[0];
  const dominant = !!top && top.n >= 3 && top.n >= 1.25 * (data?.spots[1]?.n ?? 0) && top.n >= 0.15 * spotted;
  const walker = useMemo(() => (map ? new Walker(map) : null), [map]);
  // each place's mark sits on the floor (the average of many positions can fall inside a wall)
  const places = useMemo(() => (data && map ? data.spots.slice(0, 6).map((s) => ({ ...s, xy: nearestFloor(map, s.x, s.y) })) : []), [data, map]);
  const place = places[sel];
  // the attacks spotted at the chosen place, newest first, routed along the corridors
  const attacks = useMemo(() => {
    if (!place || !map || !walker) return [];
    const idx = map.callouts.findIndex((c) => c.name === place.place);
    return paths
      .filter(({ p }) => p.spot === idx && p.path.length >= 4)
      .sort((a, b) => (a.r.date < b.r.date ? 1 : -1))
      .slice(0, 24)
      .map(({ p, r }) => {
        const points = [];
        for (let i = 0; i < p.path.length; i += 4) points.push({ x: p.path[i], y: p.path[i + 1], hold: 0 });
        points.push({ x: p.path[p.path.length - 2], y: p.path[p.path.length - 1], hold: 0 });
        return { p, r, xy: buildPath(walker, { leave: 0, points }).xy };
      });
  }, [place, map, walker, data]);
  const newest = attacks[0];
  const labelsRef = useRef<{ key: string; boxes: LabelBox[] }>({ key: "", boxes: [] });

  const draw = (ctx: CanvasRenderingContext2D, view: View, t: number) => {
    if (!data || !map || !walker) return;
    const max = Math.max(1, ...places.map((s) => s.n));
    const marks = places.map((s) => {
      const [x, y] = view.toScreen(s.xy[0], s.xy[1]);
      return { x, y, r: 6 + Math.sqrt(s.n / max) * 22 };
    });
    // place names, kept clear of the marks
    const key = `${map.map}:${data.team}:${view.scale}:${view.ox}:${view.oy}`;
    if (labelsRef.current.key !== key) {
      const letters = map.sites.map((st) => {
        const [x, y] = view.toScreen(st.center[0], st.center[1]);
        const size = Math.max(16, view.scale * 900);
        return { x, y, w: size * 1.1, h: size * 1.1 };
      });
      labelsRef.current = { key, boxes: placeLabels(ctx, map, view, walker, [...letters, ...marks.map((m) => ({ x: m.x, y: m.y, w: m.r * 2 + 8, h: m.r * 2 + 8 }))]) };
    }
    // the place pills first (where they go), so no place name sits under one
    const tags: { x: number; y: number; w: number; h: number }[] = [];
    const pills: { box: { x: number; y: number; w: number; h: number }; text: string; on: boolean; y: number }[] = [];
    const order = [...places.keys()].sort((a, b) => Number(b === sel || b === hover) - Number(a === sel || a === hover));
    for (const i of order) {
      const s = places[i];
      const { x, y, r } = marks[i];
      const on = i === sel || i === hover;
      const text = on ? `${s.place}  ${s.n}` : s.place;
      ctx.font = `700 ${fz(on ? 12.5 : 11.5)}px "Archivo Variable", sans-serif`;
      const tw = ctx.measureText(text).width + 14;
      const th = on ? 22 : 19;
      const box = { x: x + r + 4, y: y - th / 2, w: tw, h: th };
      if (!on && tags.some((t) => box.x < t.x + t.w && box.x + box.w > t.x && box.y < t.y + t.h && box.y + box.h > t.y)) continue;
      tags.push(box);
      pills.push({ box, text, on, y });
    }
    const clear = (l: LabelBox) => !tags.some((t) => l.x + l.w / 2 > t.x - 3 && l.x - l.w / 2 < t.x + t.w + 3 && l.y + l.h / 2 > t.y - 3 && l.y - l.h / 2 < t.y + t.h + 3);
    drawLabels(ctx, labelsRef.current.boxes.filter(clear));
    // the chosen place's attacks: each path up to where it was spotted
    attacks.forEach((a, i) => {
      const pts: [number, number][] = [];
      for (let k = 0; k < a.xy.length; k += 2) pts.push(view.toScreen(a.xy[k], a.xy[k + 1]));
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = i === 0 ? INK : "rgba(11,31,75,0.22)";
      ctx.lineWidth = i === 0 ? 2.5 : 1.4;
      ctx.beginPath();
      pts.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    });
    places.forEach((_s, i) => {
      const { x, y, r } = marks[i];
      const on = i === sel || i === hover;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = on ? "#FF6A1F" : "#FFC2A1";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#FFFFFF";
      ctx.stroke();
    });
    // every place named on the map, the chosen one in orange; a name that would cover another is left out
    for (const { box, text, on, y } of pills) {
      ctx.font = `700 ${fz(on ? 12.5 : 11.5)}px "Archivo Variable", sans-serif`;
      ctx.fillStyle = on ? "#FF6A1F" : "rgba(11,31,75,0.85)";
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, box.h / 2);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, box.x + 7, y + 0.5);
    }
    // the newest of them, replayed by an attacker dot
    if (newest) {
      const xy = newest.xy;
      const pts: [number, number][] = [];
      for (let k = 0; k < xy.length; k += 2) pts.push(view.toScreen(xy[k], xy[k + 1]));
      if (pts.length >= 2) {
        let total = 0;
        for (let q = 1; q < pts.length; q++) total += Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
        let d = Math.min(1, (t * 0.16) % 1.2) * total;
        let q = 1;
        for (; q < pts.length; q++) {
          const seg = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
          if (d <= seg) break;
          d -= seg;
        }
        q = Math.min(pts.length - 1, q);
        const seg = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]) || 1;
        drawAttacker(ctx, pts[q - 1][0] + ((pts[q][0] - pts[q - 1][0]) * d) / seg, pts[q - 1][1] + ((pts[q][1] - pts[q - 1][1]) * d) / seg, Math.atan2(pts[q][0] - pts[q - 1][0], -(pts[q][1] - pts[q - 1][1])), 5.5);
      }
    }
  };

  const tryIt = () => {
    if (!newest) return;
    const { p, r } = newest;
    const pts = [];
    for (let i = 0; i < p.path.length; i += 8) pts.push({ x: p.path[i], y: p.path[i + 1], hold: 0 });
    pts.push({ x: p.path[p.path.length - 2], y: p.path[p.path.length - 1], hold: 0 });
    lab.send({
      map: mapName,
      team: r.oppId,
      route: { leave: 0, points: pts },
      launch: false,
      filters: { before: { date: r.date, series: r.key.split(":")[0], label: `Before ${fmtDay(r.date)}` } },
    });
  };
  const canTry = !!newest && !!map?.teams.some((t) => t.id === newest.r.oppId);
  const maxN = Math.max(1, ...places.map((s) => s.n));

  return (
    <div className="page fixed">
      {fail ? <Problem {...loadProblem(fail)} retry={() => window.location.reload()} /> : null}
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
              <span className="sw q">{copy.bb.q}</span>
            </div>
          )}
          {missing && <p className="lab-line">{copy.bb.none}</p>}
          {data && (
            <>
              <div>
                <h1 className="page-h wide">{dominant && top ? copy.bb.most(name, top.place) : copy.bb.spread(name)}</h1>
                {dominant && top && <p className="lab-line">{copy.bb.howOften(top.n, paths.length)}</p>}
              </div>
              <figure className="places">
                <figcaption>{copy.bb.chart}</figcaption>
                <ol onMouseLeave={() => setHover(-1)}>
                  {places.map((s, i) => (
                    <li key={s.place}>
                      <button aria-pressed={i === sel} onClick={() => setSel(i)} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}>
                        <span className="pl-name">{s.place}</span>
                        <span className="pl-bar">
                          <i style={{ width: `${(s.n / maxN) * 100}%` }} />
                        </span>
                        <span className="pl-n">{s.n}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </figure>
              <div className="bb-try" style={{ visibility: newest ? "visible" : "hidden" }}>
                <p className="lab-line soft">{newest ? copy.bb.newest(fmtDay(newest.r.date), shortName({ name: newest.r.opp }), newest.r.n) : " "}</p>
                {canTry && (
                  <button className="btn primary" onClick={tryIt}>
                    {copy.bb.open}
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
