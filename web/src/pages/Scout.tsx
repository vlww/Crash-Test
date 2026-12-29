import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DATA_ROOT, loadMapCached, loadTeam } from "../engine/load";
import { markAt, onFloor as snapFloor, Walker } from "../engine/route";
import { drawLabels, placeLabels, type LabelBox } from "../render/labels";
import type { MapData, TeamData } from "../engine/types";
import { lab } from "../lab/store";
import { DEF, SPOT } from "../lab/stage";
import { copy } from "../copy";
import { Header } from "../ui/Header";
import { Icon } from "../ui/Icon";
import { IslandCanvas } from "../ui/IslandCanvas";
import { loadProblem, Problem } from "../ui/Problem";
import { SkyBackdrop } from "../ui/SkyBackdrop";
import { Dropdown, keepInside, MapMenu, TeamMenu, cap } from "../ui/Sentence";
import { shortName } from "../ui/teams";
import type { View } from "../render/view";
import { fz } from "../ui/scale";
import { FilterPanel } from "../coach/FilterPanel";
import {
  abilityLabel,
  agentName,
  cleanTeam,
  habits as findHabits,
  isStale,
  loadCoach,
  NO_PICK,
  OP_TIMES,
  opProfile,
  pickRounds,
  roundClock,
  roundsToWatch,
  timeSaved,
  type Cast,
  type Cat,
  type CoachData,
  type Habit,
  type Pick,
  type Watch,
  whyText,
} from "../coach/model";
import { drawReplay, replayTags, type Replay } from "../coach/replay";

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
export const loadLeague = () =>
  (leagueCache ??= fetch(`${DATA_ROOT}/league.json`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null));

const CATS: { id: Cat; label: string; color: string }[] = [
  { id: "trap", label: "Traps", color: "#FF4B2B" },
  { id: "recon", label: "Recon", color: "#2E6BE6" },
  { id: "smoke", label: "Smokes", color: "#5D6788" },
  { id: "stall", label: "Stalls", color: "#D99100" },
  { id: "flash", label: "Flashes", color: "#0B1F4B" },
];
export const color = (c: string) => CATS.find((x) => x.id === c)?.color ?? SPOT;
const INK_TEXT = "#0B1F4B";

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

type ViewName = "habits" | "op" | "watch";
const teamFiles = new Map<string, Promise<TeamData | null>>();
const teamFile = (map: MapData, id: string) => {
  const k = `${map.map}/${id}`;
  if (!teamFiles.has(k)) teamFiles.set(k, loadTeam(map, id).catch(() => null));
  return teamFiles.get(k)!;
};
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortEvent = (e: string) => e.replace(/^Champions Tour 2025: /, "").replace(/ 20\d\d$/, "");

export function Scout() {
  const [mapName, setMapName] = useState("haven");
  const [teamId, setTeamId] = useState("96"); // G2 Esports: enough rounds for every view and for Beat this setup
  const [map, setMap] = useState<MapData | null>(null);
  const [casts, setCasts] = useState<Cast[] | null>(null);
  const [coach, setCoach] = useState<CoachData | null>(null);
  const [pick, setPick] = useState<Pick>(NO_PICK);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<ViewName>("habits");
  const [opT, setOpT] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const [abSel, setAbSel] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!more) return;
    const out = (e: MouseEvent) => moreRef.current && !moreRef.current.contains(e.target as Node) && setMore(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("mousedown", out);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", out);
      window.removeEventListener("keydown", key);
    };
  }, [more]);
  const [league, setLeague] = useState<League | null>(null);
  const [watchSel, setWatchSel] = useState(-1);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [replayOff, setReplayOff] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [fail, setFail] = useState<unknown>(null);
  const clock = useRef<{ from: number; at: number; t: number }>({ from: 0, at: 0, t: 0 });
  const clockEl = useRef<HTMLSpanElement>(null);
  const scrubEl = useRef<HTMLInputElement>(null);
  const every = teamId === "all";
  const side = pick.side;
  useEffect(() => {
    loadLeague().then(setLeague);
  }, []);

  useEffect(() => {
    loadMapCached(mapName).then((m) => {
      setMap(m);
      if (teamId !== "all" && !m.teams.find((t) => t.id === teamId)) setTeamId(m.teams[0].id);
    }, setFail);
  }, [mapName]);
  useEffect(() => {
    setCasts(null);
    setCoach(null);
    setSel(null);
    setAbSel(null);
    setWatchSel(-1);
    setReplay(null);
    setPick((p) => ({ ...NO_PICK, side: p.side }));
    if (teamId === "all") return;
    let alive = true;
    fetch(`${DATA_ROOT}/${mapName}/teams/${teamId}.scout.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setCasts(d?.abilities ?? []))
      .catch(() => alive && setCasts([]));
    loadCoach(mapName, teamId).then((c) => alive && setCoach(c));
    return () => {
      alive = false;
    };
  }, [mapName, teamId]);

  // the rounds the filters leave, and everything read off them
  const rs = useMemo(() => (coach ? pickRounds(coach, pick) : []), [coach, pick]);
  const keys = useMemo(() => new Set(rs.map((r) => r.k)), [rs]);
  const leagueSites = league?.maps[mapName]?.sites ?? [];
  const habits = useMemo<Habit[]>(() => (coach && casts ? findHabits(coach, casts, rs, leagueSites, 5) : []), [coach, casts, rs, leagueSites]);
  const op = useMemo(() => (coach ? opProfile(coach, rs) : null), [coach, rs]);
  const watch = useMemo<Watch[]>(() => (coach && casts && op ? roundsToWatch(coach, casts, rs, habits, op) : []), [coach, casts, rs, habits, op]);
  const saved = useMemo(() => (coach ? timeSaved(coach, rs, watch) : null), [coach, rs, watch]);

  // where the player stood, drawn inside the island: moved up to 4 m in from its edge; a position
  // farther off the map than that wasn't really on it and is left out
  const walker = useMemo(() => (map ? new Walker(map) : null), [map]);
  const standAt = (x: number, y: number): [number, number] | null => (map ? markAt(map, x, y) : null);
  const placed = useMemo(() => {
    if (!casts || !map) return [];
    const out: (Cast & { fx: number; fy: number })[] = [];
    for (const c of casts) {
      if (c.side !== side || !keys.has(c.r)) continue;
      const p = standAt(c.x, c.y);
      if (p) out.push({ ...c, fx: p[0], fy: p[1] });
    }
    return out;
  }, [casts, map, side, keys]);

  // the abilities they used most, for one-at-a-time chips under the map
  const abilities = useMemo(() => {
    const by = new Map<string, { id: string; cat: Cat; label: string; rounds: Set<string> }>();
    for (const c of placed) {
      const id = `${c.agent}:${c.ab}`;
      const e = by.get(id) ?? { id, cat: c.cat, label: abilityLabel(id), rounds: new Set<string>() };
      e.rounds.add(c.r);
      by.set(id, e);
    }
    return [...by.values()].sort((a, b) => b.rounds.size - a.rounds.size).slice(0, 8);
  }, [placed]);
  const selected = habits.find((h) => h.id === sel) ?? null;
  const lit = habits.find((h) => h.id === hover) ?? selected;
  const strongest = habits.find((h) => h.agent);
  const ability = (lit?.agent ? `${lit.agent}:${lit.ability}` : abSel ?? (strongest ? `${strongest.agent}:${strongest.ability}` : abilities[0]?.id)) || null;
  const shown = useMemo(() => placed.filter((c) => `${c.agent}:${c.ab}` === ability), [placed, ability]);
  const litMatch = (c: Cast) => !!lit?.agent && c.agent === lit.agent && c.ab === lit.ability && c.at === lit.at;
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
      if (litMatch(c)) e.lit++;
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

  // ability chips that fit on one line; the rest go under "More"
  const chipsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(99);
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

  // a round to watch: load whichever file holds its tracks and play the moment
  const playRound = async (i: number) => {
    const w = watch[i];
    if (!w || !map || !casts || !coach) return;
    setWatchSel(i);
    setReplay(null);
    setReplayOff(false);
    const holder = w.round.s === "d" ? teamId : w.game.oppId;
    const file = map.teams.some((t) => t.id === holder) ? await teamFile(map, holder) : null;
    const r = file ? file.rounds.findIndex((m) => m.key === w.round.k) : -1;
    if (!file || r < 0) {
      setReplayOff(true);
      return;
    }
    // on the drawn floor, or moved onto it from within 2 m; farther is left out (as in Habits)
    const rc = casts
      .filter((c) => c.r === w.round.k && c.side === w.round.s)
      .flatMap((c) => {
        const p = standAt(c.x, c.y);
        return p ? [{ ...c, x: p[0], y: p[1] }] : [];
      });
    const moment = Math.max(0, w.t);
    clock.current = { from: Math.max(0, moment - 10), at: performance.now(), t: Math.max(0, moment - 10) };
    setReplay({ team: file, r, ours: w.round.s === "d" ? 0 : 5, casts: rc, moment, end: file.rounds[r].end });
    setPlaying(true);
  };
  useEffect(() => {
    if (view !== "watch") {
      setPlaying(false);
      return;
    }
    if (watchSel < 0 && watch.length) playRound(0);
  }, [view, watch]);

  const labelsRef = useRef<{ key: string; boxes: LabelBox[] }>({ key: "", boxes: [] });
  /** Place names on open floor, clear of the site letters and of `avoid`. */
  const names = (ctx: CanvasRenderingContext2D, v: View, key: string, avoid: { x: number; y: number; w: number; h: number }[], hide: { x: number; y: number; w: number; h: number }[] = []) => {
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
    // a label that a player or a player's name is on right now steps aside for them
    const under = (l: LabelBox) => hide.some((h) => Math.abs(l.x - h.x) * 2 < l.w + h.w && Math.abs(l.y - h.y) * 2 < l.h + h.h);
    drawLabels(ctx, hide.length ? labelsRef.current.boxes.filter((l) => !under(l)) : labelsRef.current.boxes);
  };

  // every team: the most common trap spots across the league
  const leagueHabits = useMemo(() => {
    const traps = league?.maps[mapName]?.traps ?? [];
    const seen = new Set<string>();
    const out: { id: string; label: string; k: number; n: number; agent: string; at: string }[] = [];
    for (const t of traps) {
      const key = `${t.agent}:${t.ability}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: `L:${key}:${t.at}`, label: `${abilityLabel(key)} at ${t.at}`, k: t.rounds, n: t.agentRounds, agent: abilityLabel(key).split(" ")[0], at: t.at });
      if (out.length >= 7) break;
    }
    return out;
  }, [league, mapName]);

  const draw = (ctx: CanvasRenderingContext2D, v: View) => {
    const z = fz(1);
    if (every && map) {
      names(ctx, v, "every", []);
      const max = Math.max(...leagueHabits.map((h) => h.k / h.n), 0.01);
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
    if (!coach || !map) return;
    if (view === "watch") {
      if (!replay) {
        names(ctx, v, "watch", []);
        return;
      }
      const c = clock.current;
      const stop = Math.min(replay.end, Math.max(replay.moment + 8, 20));
      if (playing) {
        c.t = Math.min(stop, c.from + ((performance.now() - c.at) / 1000) * 2);
        if (c.t >= stop) setPlaying(false);
      }
      if (clockEl.current) clockEl.current.textContent = roundClock(c.t);
      if (scrubEl.current && document.activeElement !== scrubEl.current) scrubEl.current.value = String(c.t);
      names(ctx, v, "watch", [], replayTags(ctx, v, map, replay, c.t, z));
      drawReplay(ctx, v, map, replay, c.t, z, glyph, color);
      return;
    }
    if (view === "op") {
      const counts = new Map<string, number>();
      for (const r of rs) {
        const a = r.op?.at[opT];
        if (a) counts.set(a[0], (counts.get(a[0]) ?? 0) + 1);
      }
      const max = Math.max(1, ...counts.values());
      const marks: { x: number; y: number; r: number; n: number }[] = [];
      for (const [name, n] of counts) {
        const c = map.callouts.find((q) => q.name === name);
        if (!c) continue;
        const [fx, fy] = snapFloor(map, c.x, c.y) ?? [c.x, c.y];
        const [x0, y] = v.toScreen(fx, fy);
        const r = (5 + Math.sqrt(n / max) * 16) * z;
        // on a site, beside the letter rather than under it
        const x = c.region === "Site" ? x0 + Math.max(16, v.scale * 900) * 0.6 + r : x0;
        marks.push({ x, y, r, n });
      }
      // names first, kept clear of the circles
      names(ctx, v, `op:${opT}:${rs.length}`, marks.map((m) => ({ x: m.x, y: m.y, w: m.r * 2 + 6, h: m.r * 2 + 6 })));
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
    names(ctx, v, `u:${ability}:${rs.length}`, [
      ...tops.map((t) => {
        const [x, y] = v.toScreen(t.x, t.y);
        return { x: x + 28 * z, y: y - 18 * z, w: 50 * z, h: 28 * z };
      }),
      ...squares.map((q) => {
        const [x, y] = v.toScreen(q.x + 100, q.y + 100);
        const w = 200 * v.scale + 2;
        return { x, y, w, h: w };
      }),
    ]);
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
  const name = info ? shortName(info) : "";
  const small = rs.length < 40;

  /** Beat this setup: their setup as an area in the Lab, then a search around it. */
  const beat = (h: Habit) => {
    const mine = placed.filter((c) => c.agent === h.agent && c.ab === h.ability && c.at === h.at);
    if (!mine.length) return;
    const xs = mine.map((c) => c.fx).sort((a, b) => a - b);
    const ys = mine.map((c) => c.fy).sort((a, b) => a - b);
    const cx = xs[Math.floor(xs.length / 2)];
    const cy = ys[Math.floor(ys.length / 2)];
    // the area: where 80% of the placements were, plus 4 m, between 4 and 12 m across
    const d = mine.map((c) => Math.hypot(c.fx - cx, c.fy - cy)).sort((a, b) => a - b);
    const r = Math.max(400, Math.min(1200, d[Math.floor(d.length * 0.8)] + 400));
    const up: Record<string, number> = {};
    for (const c of mine) up[c.r] = Math.min(up[c.r] ?? Infinity, c.t);
    const [px, py] = snapFloor(map!, cx, cy) ?? [cx, cy];
    lab.beatSetup({ map: mapName, team: teamId, label: `${abilityLabel(`${h.agent}:${h.ability}`)} at ${h.at}`, k: h.k, n: h.n, place: h.at!, x: px, y: py, r, up });
  };

  const report = async () => {
    if (!coach || !casts || !map || !op) return;
    setReporting(true);
    try {
      const { downloadScoutReport } = await import("../report/scoutReport");
      await downloadScoutReport({ map, mapName, teamId, teamName: info?.name ?? name, coach, casts, rs, pick, habits, op, watch, saved: saved!, league: league?.maps[mapName] ?? null, setup: selected });
    } finally {
      setReporting(false);
    }
  };

  const viewTabs = !every && (
    <div className="scout-bar">
      <div className="seg2 seg3" role="group" aria-label="View">
        {(["habits", "op", "watch"] as ViewName[]).map((k) => (
          <button key={k} className="view-btn" aria-pressed={view === k} onClick={() => setView(k)}>
            {copy.coach.views[k]}
          </button>
        ))}
      </div>
      <FilterPanel coach={coach} side={side} pick={pick} onChange={setPick} left={rs.length} />
    </div>
  );

  const habitsView = coach && casts && (
    <>
      <ol className="habits">
        {habits.map((h) => (
          <li key={h.id}>
            <button
              className={`habit${isStale(h) ? " stale" : ""}`}
              aria-pressed={sel === h.id}
              onClick={() => {
                setSel(sel === h.id ? null : h.id);
                if (h.agent) setAbSel(`${h.agent}:${h.ability}`);
              }}
              onMouseEnter={() => h.cat !== "site" && setHover(h.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => h.cat !== "site" && setHover(h.id)}
              onBlur={() => setHover(null)}
            >
              <GlyphIcon cat={h.cat} />
              <span className="habit-label">{h.label}</span>
              {h.sites ? (
                <span className="sites-mini" aria-label={h.sites.map((s) => `${s.letter} ${s.k} of ${s.n}${s.league !== null ? `, league ${Math.round(s.league * 100)}%` : ""}`).join("; ")}>
                  {h.sites.map((s) => (
                    <span key={s.letter} className="site-mini">
                      <b>{s.letter}</b>
                      <span className="bar2">
                        <i style={{ width: `${(s.k / Math.max(1, s.n)) * 100}%` }} />
                        {s.league !== null && <em style={{ left: `${s.league * 100}%` }} />}
                      </span>
                      <span>{Math.round((s.k / Math.max(1, s.n)) * 100)}%</span>
                    </span>
                  ))}
                  {h.sites.some((s) => s.league !== null) && (
                    <span className="tick-key" aria-hidden="true">
                      <em /> {copy.scout.leagueTick}
                    </span>
                  )}
                </span>
              ) : (
                <>
                  <span className="bar2" aria-hidden="true">
                    <i style={{ width: `${(h.k / Math.max(1, h.n)) * 100}%`, background: h.cat === "trap" ? color("trap") : undefined }} />
                  </span>
                  <span className="habit-n">
                    {h.agent ? copy.scout.agentRounds(h.k, h.n, agentName(h.agent)) : copy.scout.rounds(h.k, h.n)}
                    {h.newer[1] >= 5 && <small>{copy.scout.newest(h.newer[0], h.newer[1])}</small>}
                  </span>
                </>
              )}
            </button>
          </li>
        ))}
      </ol>
      {habits.length === 0 && <p className="lab-line">{copy.coach.noHabits}</p>}
    </>
  );

  const opView = coach && op && (
    <div className="op-prof">
      <h1 className="page-h wide">{copy.coach.opHead(op.op, op.rounds)}</h1>
      <p className="lab-line">
        {copy.coach.opSub(Math.round((op.op / Math.max(1, op.rounds)) * 100), side === "d" && league?.maps[mapName]?.operator ? Math.round(league.maps[mapName].operator!.rate * 100) : null)} {copy.coach.odin(op.odin, op.rounds)}
      </p>
      {op.op >= 3 && op.op < 10 && <p className="op-small">{copy.coach.fewOp}</p>}
      {op.op >= 3 ? (
        <>
          <div className="op-block">
            <p className="op-h">{copy.coach.holders}</p>
            <p className="op-holders">{op.holders.slice(0, 3).map((h) => `${h.name} (${agentName(h.agent)}) ${h.n}`).join(", ")}</p>
            {op.picked > 0 && <p className="op-small">{copy.coach.changed(op.picked, op.op)}</p>}
          </div>
          <div className="op-block">
            <p className="op-h">{copy.coach.where}</p>
            <ol className="op-where">
              {op.where.map((w, i) => (
                <li key={w.t}>
                  <button aria-pressed={opT === i} onClick={() => setOpT(i)}>
                    <span className="op-t">{copy.coach.secIn(w.t)}</span>
                    <span className="op-p">{w.places[0] ? w.places[0][0] : "–"}</span>
                    <span className="op-k">{w.places[0] ? copy.coach.whereRow(w.places[0][1], w.n) : ""}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          {op.forward && (
            <div className="op-block">
              <p className="op-h">{copy.coach.forward}</p>
              <div className="fwd" aria-label={copy.coach.forwardLine(op.forward.rank, op.forward.of, op.forward.m, op.forward.league)}>
                <span className="fwd-track">
                  {(coach.opLeague["15"] ?? []).map(([id, m]) => {
                    const all = (coach.opLeague["15"] ?? []).map((x) => x[1]);
                    const lo = Math.min(...all);
                    const hi = Math.max(...all);
                    const u = hi > lo ? (hi - m) / (hi - lo) : 0.5;
                    return <i key={id} className={id === teamId ? "me" : undefined} style={{ left: `${u * 100}%` }} />;
                  })}
                </span>
                <span className="fwd-ends">
                  <span>{copy.coach.back}</span>
                  <span>{copy.coach.up}</span>
                </span>
              </div>
              <p className="op-small">{copy.coach.forwardLine(op.forward.rank, op.forward.of, op.forward.m, op.forward.league)}</p>
            </div>
          )}
        </>
      ) : (
        <p className="lab-line">{copy.coach.noOp}</p>
      )}
    </div>
  );

  const watchView = coach && saved && (
    <div className="watch">
      <h1 className="page-h wide">{watch.length ? copy.coach.watchHead(watch.length) : copy.coach.noWatch}</h1>
      {watch.length > 0 && <p className="lab-line">{copy.coach.watchSaved(Math.max(1, Math.round(saved.watch / 60)), fmtHours(saved.all), saved.games)}</p>}
      <ol className="watch-list">
        {watch.map((w, i) => (
          <li key={w.round.k}>
            <button aria-pressed={watchSel === i} onClick={() => playRound(i)}>
              <span className="w-top">
                {copy.coach.watchRow(w.round.n, w.game.num, cleanTeam(w.game.opp), roundClock(w.t))}
              </span>
              <span className="w-mid">
                {shortEvent(w.game.event)}, {fmtDate(w.game.date)}
              </span>
              <span className={`w-why${w.broke ? " broke" : ""}`}>{whyText(w)}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <div className="page fixed">
      {fail ? <Problem {...loadProblem(fail)} retry={() => window.location.reload()} /> : null}
      <SkyBackdrop altitude={0.3} cloudsLeftOf={0.6} />
      <Header page="scout" />
      <main className="split">
        <section className={`split-map${every ? "" : " with-filters"}`}>
          {map && <IslandCanvas map={map} draw={draw} labels="sites" className="split-canvas" ariaLabel="Where this team uses utility" />}
          {!every && view === "watch" && replay && (
            <div className="replay-clock" aria-live="off">
              <span ref={clockEl} className="wide" />
            </div>
          )}
          {!every && (
            <div className="map-filters">
              {view === "habits" && (
                <div className="chips-line" role="group" aria-label="Ability shown">
                  <div className="chips one-row" ref={chipsRef}>
                    {abilities.map((c, i) => (
                      <button key={c.id} className="chip2" aria-pressed={ability === c.id} onClick={() => (setAbSel(c.id), setSel(null))} tabIndex={i < fit ? undefined : -1} aria-hidden={i < fit ? undefined : true}>
                        <GlyphIcon cat={c.cat} />
                        {c.label}
                      </button>
                    ))}
                  </div>
                  {abilities.length > fit && (
                    <span className="more" ref={moreRef}>
                      <button className="chip2" aria-expanded={more} onClick={() => setMore(!more)}>
                        {copy.scout.more}
                      </button>
                      {more && (
                        <span
                          className="more-panel"
                          ref={(el) => {
                            if (el) keepInside(el);
                          }}
                        >
                          {abilities.slice(fit).map((c) => (
                            <button key={c.id} className="chip2 light" aria-pressed={ability === c.id} onClick={() => (setAbSel(c.id), setSel(null), setMore(false))}>
                              <GlyphIcon cat={c.cat} />
                              {c.label}
                            </button>
                          ))}
                        </span>
                      )}
                    </span>
                  )}
                </div>
              )}
              {view === "op" && <p className="map-note">{copy.coach.opMapNote(OP_TIMES[opT])}</p>}
              {view === "watch" && replay && (
                <div className="replay-bar">
                  <button
                    className="play-btn"
                    aria-label={playing ? copy.coach.pause : copy.coach.play}
                    onClick={() => {
                      const c = clock.current;
                      if (!playing && c.t >= Math.min(replay.end, Math.max(replay.moment + 8, 20)) - 0.05) c.t = Math.max(0, replay.moment - 10);
                      c.from = c.t;
                      c.at = performance.now();
                      setPlaying(!playing);
                    }}
                  >
                    <Icon name={playing ? "pause" : "play"} size={18} />
                  </button>
                  <input
                    className="range-soft"
                    ref={scrubEl}
                    type="range"
                    min={0}
                    max={Math.round(replay.end)}
                    step={0.5}
                    defaultValue={clock.current.t}
                    aria-label="Time in the round"
                    onChange={(e) => {
                      const c = clock.current;
                      c.t = Number(e.target.value);
                      c.from = c.t;
                      c.at = performance.now();
                    }}
                  />
                </div>
              )}
              {view === "watch" && replayOff && <p className="map-note">{copy.coach.replayOff}</p>}
            </div>
          )}
        </section>
        <section className="split-side scout-side">
          {map && (
            <div className="sentence sentence-small">
              <span className="sw">{copy.scout.how}</span>{" "}
              <Dropdown label="Team" size="small" value={every ? copy.scout.allTeams : name}>
                {(close) => <TeamMenu map={map} current={teamId} close={close} onPick={setTeamId} extra={{ id: "all", label: copy.scout.everyTeam, rounds: map.league.defenseRounds }} />}
              </Dropdown>{" "}
              {every ? (
                <span className="sw">{copy.scout.defend}</span>
              ) : (
                <Dropdown label="Side" size="small" value={side === "d" ? copy.coach.defend : copy.coach.attack}>
                  {(close) => (
                    <span className="dd-list" role="listbox" aria-label="Side">
                      {(["d", "a"] as const).map((s) => (
                        <li
                          key={s}
                          role="option"
                          aria-selected={side === s}
                          className={side === s ? "current" : undefined}
                          onClick={() => {
                            close();
                            setPick({ ...NO_PICK, side: s });
                            setSel(null);
                            setAbSel(null);
                            setWatchSel(-1);
                            setReplay(null);
                          }}
                        >
                          <span>{s === "d" ? copy.coach.defend : copy.coach.attack}</span>
                        </li>
                      ))}
                    </span>
                  )}
                </Dropdown>
              )}{" "}
              <Dropdown label="Map" size="small" value={cap(mapName)}>
                {(close) => <MapMenu current={mapName} close={close} onPick={setMapName} />}
              </Dropdown>
              <span className="sw q">{copy.scout.q}</span>
            </div>
          )}
          {!every && coach && rs.length > 0 && <p className="scout-sample">{sampleLine(coach, rs)}</p>}
          {viewTabs}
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
          {!every && view === "habits" && habitsView}
          {!every && view === "op" && opView}
          {!every && view === "watch" && watchView}
          {!every && coach && (
            <div className="scout-foot">
              <p className="legend-line">
                {small && <span className="small-tag">{copy.scout.smallTeam(rs.length)}</span>} {view === "habits" ? copy.scout.squares : ""}
              </p>
              {view === "habits" && selected?.agent && (
                <button className="btn primary" onClick={() => beat(selected)}>
                  {copy.coach.beat}
                </button>
              )}
              <button className="btn dark report-btn" aria-busy={reporting || undefined} onClick={report}>
                <Icon name="report" size={18} />
                {copy.coach.report}
              </button>
            </div>
          )}
          {!every && !coach && casts && <p className="lab-line">{copy.coach.noData}</p>}
        </section>
      </main>
    </div>
  );
}

/** "130 rounds from 12 matches, Feb 9 to Aug 22, 2025": the sample behind every number on the page. */
function sampleLine(c: CoachData, rs: { g: number }[]): string {
  const gs = [...new Set(rs.map((r) => r.g))];
  const ds = gs.map((g) => c.games[g].date).sort();
  const a = fmtDate(ds[0]);
  const b = fmtDate(ds[ds.length - 1]);
  const span = a === b ? a : a.slice(-4) === b.slice(-4) ? `${a.slice(0, -6)} to ${b}` : `${a} to ${b}`;
  return copy.coach.sample(rs.length, gs.length, span);
}

function fmtHours(s: number): string {
  const h = s / 3600;
  return h >= 1.5 ? `${Math.round(h)} hours` : `${Math.round(s / 60)} minutes`;
}
