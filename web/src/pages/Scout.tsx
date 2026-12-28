import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DATA_ROOT, loadMapCached } from "../engine/load";
import { onFloor as snapFloor, Walker } from "../engine/route";
import { drawLabels, placeLabels, type LabelBox } from "../render/labels";
import type { MapData } from "../engine/types";
import { lab } from "../lab/store";
import { DEF, SPOT } from "../lab/stage";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { IslandCanvas } from "../ui/IslandCanvas";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import { Dropdown, keepInside, MapMenu, TeamMenu, cap } from "../ui/Sentence";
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
  /** the same habit in the team's newest games: k of n, when there are enough */
  newer: [number, number] | null;
  ability?: string;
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
const INK_TEXT = "#0B1F4B";
const ABILITY: Record<string, string> = {
  trapwire: "Trapwire", alarmbot: "Alarmbot", turret: "Turret", nanoswarm: "Nanoswarm", shear: "Shear", razorvine: "Razorvine",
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
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<"utility" | "op">("utility");
  const [opT, setOpT] = useState<"5" | "15" | "30" | "45">("15");
  const [sel, setSel] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  // ability chips that fit on one line; the rest go under "More"
  const chipsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(99);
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

  // where the player stood: on the drawn floor, or moved onto it from within 2 m; farther is dropped
  const placed = useMemo(() => {
    if (!data || !map) return [];
    const out: (Cast & { fx: number; fy: number })[] = [];
    for (const c of data.abilities) {
      const p = snapFloor(map, c.x, c.y);
      if (p) out.push({ ...c, fx: p[0], fy: p[1] });
    }
    return out;
  }, [data, map]);
  // the team's newest defense rounds (the newest third, as the findings use)
  const newest = useMemo(() => {
    if (!data) return { set: new Set<string>(), n: 0 };
    const n = data.findings.find((f) => f.newer?.[1])?.newer[1] ?? Math.round(data.defenseRounds / 3);
    const rounds = [...new Map(data.abilities.filter((c) => c.side === "d").map((c) => [c.r, c.date])).entries()].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0));
    return { set: new Set(rounds.slice(0, n).map((r) => r[0])), n };
  }, [data]);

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
        newer: f.newer && f.newer[1] >= 5 ? f.newer : null,
        ability: `${d.agent}:${d.ability}`,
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
          newer: newest.n >= 5 ? [[...rs].filter((r) => newest.set.has(r)).length, newest.n] : null,
          ability: `${agent}:${ab}`,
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
        newer: null,
        small: empties[0].n < 40,
        keys: [],
        match: () => false,
        sites: empties.map((f) => ({ letter: f.text.match(/left (\w) site/)?.[1] ?? "?", rate: f.rate, league: f.league ?? 0 })).sort((a, b) => a.letter.localeCompare(b.letter)),
      });
    }
    return out.sort((a, b) => (a.cat === "site" ? 1 : b.cat === "site" ? -1 : 0) || Number(b.cat === "trap") - Number(a.cat === "trap") || b.k / b.n - a.k / a.n).slice(0, 7);
  }, [data, newest]);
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
  const lit = habits.find((h) => h.id === hover) ?? selected;
  // one ability at a time: the one in focus, else the team's strongest habit
  const strongest = habits.find((h) => h.ability);
  const ability = (lit?.ability ?? (sel?.startsWith("ab:") ? sel.slice(3) : strongest?.ability)) || null;
  const shown = useMemo(() => placed.filter((c) => c.side === side && `${c.agent}:${c.ab}` === ability), [placed, side, ability]);
  // crisp 2 m squares, stronger where it happens more
  const squares = useMemo(() => {
    if (!map) return [];
    const S = 200;
    const by = new Map<string, { x: number; y: number; n: number; lit: number }>();
    for (const c of shown) {
      const gx = Math.floor((c.fx - map.grid.x0) / S);
      const gy = Math.floor((c.fy - map.grid.y0) / S);
      const k = `${gx},${gy}`;
      const e = by.get(k) ?? { x: map.grid.x0 + gx * S, y: map.grid.y0 + gy * S, n: 0, lit: 0 };
      e.n++;
      if (lit?.match(c)) e.lit++;
      by.set(k, e);
    }
    return [...by.values()];
  }, [shown, map, lit]);
  // the top places for that ability, marked with its icon and a count of rounds
  const tops = useMemo(() => {
    if (!map) return [];
    const by = new Map<string, { rounds: Set<string>; x: number; y: number; n: number; cat: Cat }>();
    for (const c of shown) {
      const e = by.get(c.at) ?? { rounds: new Set<string>(), x: 0, y: 0, n: 0, cat: c.cat };
      e.rounds.add(c.r);
      e.x += c.fx;
      e.y += c.fy;
      e.n++;
      by.set(c.at, e);
    }
    return [...by.entries()]
      .map(([at, e]) => {
        const p = snapFloor(map, e.x / e.n, e.y / e.n) ?? [e.x / e.n, e.y / e.n];
        return { at, k: e.rounds.size, cat: e.cat, x: p[0], y: p[1] };
      })
      .sort((a, b) => b.k - a.k)
      .slice(0, 3)
      .filter((t) => t.k >= 2);
  }, [shown, map]);

  const walker = useMemo(() => (map ? new Walker(map) : null), [map]);
  const labelsRef = useRef<{ key: string; boxes: LabelBox[] }>({ key: "", boxes: [] });
  /** Place names on open floor, clear of the site letters and of `avoid`. */
  const names = (ctx: CanvasRenderingContext2D, v: View, key: string, avoid: { x: number; y: number; w: number; h: number }[]) => {
    if (!map || !walker) return;
    const k = `${map.map}:${key}:${v.scale}:${v.ox}:${v.oy}`;
    if (labelsRef.current.key !== k) {
      const letters = map.sites.map((st) => {
        const [x, y] = v.toScreen(st.center[0], st.center[1]);
        const size = Math.max(16, v.scale * 900);
        return { x, y, w: size * 1.1, h: size * 1.1 };
      });
      labelsRef.current = { key: k, boxes: placeLabels(ctx, map, v, walker, [...letters, ...avoid]) };
    }
    drawLabels(ctx, labelsRef.current.boxes);
  };
  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    if (every && map) {
      names(ctx, v, "every", []);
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
      const marks: { x: number; y: number; r: number; n: number }[] = [];
      for (const [name, n] of counts) {
        const c = map.callouts.find((q) => q.name === name);
        if (!c) continue;
        const [fx, fy] = snapFloor(map, c.x, c.y) ?? [c.x, c.y];
        const [x, y] = v.toScreen(fx, fy);
        marks.push({ x, y, r: 5 + Math.sqrt(n / max) * 16, n });
      }
      // names first, kept clear of the circles
      names(ctx, v, `op:${opT}`, marks.map((m) => ({ x: m.x, y: m.y, w: m.r * 2 + 6, h: m.r * 2 + 6 })));
      for (const m of marks) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fillStyle = DEF;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#FFFFFF";
        ctx.stroke();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = `800 ${fz(12)}px "Archivo Variable", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(m.n), m.x, m.y);
      }
      return;
    }
    const z0 = fz(1);
    names(
      ctx,
      v,
      `u:${ability}`,
      tops.map((t) => {
        const [x, y] = v.toScreen(t.x, t.y);
        return { x: x + 28 * z0, y: y - 18 * z0, w: 50 * z0, h: 28 * z0 };
      }),
    );
    // one ability: crisp squares on the floor, one color, stronger where it happens more
    const max = Math.max(1, ...squares.map((q) => q.n));
    const anyLit = !!lit && squares.some((q) => q.lit > 0);
    for (const q of squares) {
      const [x0, y0] = v.toScreen(q.x, q.y);
      const [x1, y1] = v.toScreen(q.x + 200, q.y + 200);
      const x = Math.min(x0, x1);
      const y = Math.min(y0, y1);
      const w = Math.abs(x1 - x0) - 1;
      const h = Math.abs(y1 - y0) - 1;
      const a = 0.22 + 0.7 * Math.sqrt(q.n / max);
      ctx.fillStyle = `rgba(255, 106, 31, ${anyLit && !q.lit ? a * 0.35 : a})`;
      ctx.fillRect(x, y, w, h);
      if (anyLit && q.lit) {
        ctx.strokeStyle = "rgba(11, 31, 75, 0.9)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
      }
    }
    const z = fz(1);
    for (const t of tops) {
      const [x, y] = v.toScreen(t.x, t.y);
      const label = String(t.k);
      ctx.font = `800 ${fz(12)}px "Archivo Variable", sans-serif`;
      const tw = ctx.measureText(label).width;
      const w = 30 * z + tw;
      const h = 24 * z;
      const bx = x + 10 * z;
      const by = y - h - 6 * z;
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.roundRect(bx, by, w, h, h / 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(11,31,75,0.25)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(bx + 8 * z, by + h);
      ctx.strokeStyle = "rgba(11,31,75,0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      glyph(ctx, t.cat, bx + 12 * z, by + h / 2, 4.5 * z, color(t.cat));
      ctx.fillStyle = INK_TEXT;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, bx + 22 * z, by + h / 2 + 0.5);
    }
  };

  const info = map?.teams.find((t) => t.id === teamId);
  // the abilities this team uses most on defense, for the picker under the map
  const abilities = useMemo(() => {
    const by = new Map<string, { id: string; cat: Cat; label: string; rounds: Set<string> }>();
    for (const c of placed) {
      if (c.side !== side) continue;
      const id = `${c.agent}:${c.ab}`;
      const e = by.get(id) ?? { id, cat: c.cat, label: `${agentName(c.agent)} ${abName(c.ab)}`, rounds: new Set<string>() };
      e.rounds.add(c.r);
      by.set(id, e);
    }
    return [...by.values()].sort((a, b) => b.rounds.size - a.rounds.size).slice(0, 5);
  }, [placed, side]);
  const pickAbility = (id: string) => {
    const h = habits.find((x) => x.ability === id);
    setSel(h ? h.id : `ab:${id}`);
  };
  const abilityShown = ability ?? abilities[0]?.id ?? null;
  useLayoutEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const measure = () => {
      const kids = [...el.children] as HTMLElement[];
      if (!kids.length) return;
      const top = kids[0].offsetTop;
      const n = kids.findIndex((k) => k.offsetTop > top + 2);
      setFit(n < 0 ? kids.length : n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [abilities, view, every]);

  return (
    <div className="page fixed">
      <SkyBackdrop altitude={0.3} cloudsLeftOf={0.6} />
      <Header page="scout" />
      <main className="split">
        <section className={`split-map${every ? "" : " with-filters"}`}>
          {map && <IslandCanvas map={map} draw={draw} labels="sites" className="split-canvas" ariaLabel="Where this team uses utility" />}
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
              <div className="chips-line" role="group" aria-label="Ability shown">
                <div className="chips one-row" ref={chipsRef}>
                  {abilities.map((c, i) => (
                    <button key={c.id} className="chip2" aria-pressed={abilityShown === c.id} onClick={() => pickAbility(c.id)} tabIndex={i < fit ? undefined : -1} aria-hidden={i < fit ? undefined : true}>
                      <GlyphIcon cat={c.cat} />
                      {c.label}
                    </button>
                  ))}
                </div>
                <span className="more">
                  <button className="chip2" aria-expanded={more} onClick={() => setMore(!more)}>
                    {copy.scout.more}
                  </button>
                  {more && (
                    <span className="more-panel" ref={(el) => { if (el) keepInside(el); }}>
                      {abilities.slice(fit).map((c) => (
                        <button key={c.id} className="chip2 light" aria-pressed={abilityShown === c.id} onClick={() => pickAbility(c.id)}>
                          <GlyphIcon cat={c.cat} />
                          {c.label}
                        </button>
                      ))}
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
                <span>{opT} s in</span>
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
                    <button className="habit" aria-pressed={sel === h.id} onClick={() => setSel(sel === h.id ? null : h.id)} onMouseEnter={() => h.cat !== "site" && setHover(h.id)} onMouseLeave={() => setHover(null)} onFocus={() => h.cat !== "site" && setHover(h.id)} onBlur={() => setHover(null)}>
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
                            {copy.scout.rounds(h.k, h.n)}
                            {h.newer && <small>{copy.scout.newest(h.newer[0], h.newer[1])}</small>}
                          </span>
                        </>
                      )}
                    </button>
                    {sel === h.id && h.keys.length > 0 && (
                      <button className="btn primary try" onClick={() => lab.send({ map: mapName, team: teamId, launch: false, filters: { subset: { keys: h.keys, label: h.label } } })}>
                        {copy.scout.try}
                      </button>
                    )}
                    {h.small && (data?.defenseRounds ?? 0) >= 40 && <span className="small-tag">{copy.scout.small}</span>}
                  </li>
                ))}
              </ol>
              <p className="legend-line">
                {copy.scout.squares}
                {data.defenseRounds < 40 && (
                  <>
                    {" "}
                    <b className="small-tag">{copy.scout.smallTeam(data.defenseRounds)}</b>
                  </>
                )}
              </p>
            </>
          )}
          {data && !every && view === "op" && (
            <div>
              <h1 className="page-h wide">{copy.scout.opShare(data.operator.length, data.defenseRounds)}</h1>
              <p className="lab-line">{copy.scout.opLeague(Math.round((map?.league.opRate ?? 0) * 100))}</p>
              <p className="lab-small">
                {copy.scout.opWhere(opT)}
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
