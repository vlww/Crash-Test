import { useEffect, useRef, useState } from "react";
import { DATA_ROOT, loadMap } from "../engine/load";
import type { MapData } from "../engine/types";
import { classifyRings, roundedRingPath, screenRing } from "../render/island";
import { mapBounds, View } from "../render/view";
import { Header } from "../ui/Header";
import { SkyBackdrop } from "../ui/SkyBackdrop";

interface Calib {
  lo: number;
  hi: number;
  n: number;
  fight6: number;
  death6: number;
}
interface MapEval {
  cut: string;
  trainRounds: number;
  testRounds: number;
  trainShots: number;
  exposureHours: number;
  testDuels: number;
  testOtherPairs: number;
  auc: number;
  duelRecall: number;
  otherPairsVisible: number;
  earlyRisk: number;
  calibration: Calib[];
  winCheck: { rounds: number; top: { n: number; diedBy30: number; attackWin: number }; rest: { n: number; diedBy30: number; attackWin: number } };
  rounds: number;
  games: number;
  kills: number;
  killLines?: number[][];
}
interface HowData {
  maps: Record<string, MapEval>;
}
interface SearchEval {
  summary: { routes: number; opponents: number; tests: number; unseenRounds: number; original: number; best: number; average: number; improved: number; worse: number };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function How() {
  const [how, setHow] = useState<HowData | null>(null);
  const [search, setSearch] = useState<SearchEval | null>(null);
  const [bb, setBb] = useState<{ summary?: { moments: { lo: number; hi: number; n: number; kill6: number }[] } } | null>(null);
  const [map, setMap] = useState<MapData | null>(null);
  useEffect(() => {
    fetch(`${DATA_ROOT}/how.json`).then((r) => (r.ok ? r.json() : null)).then(setHow).catch(() => setHow(null));
    fetch(`${DATA_ROOT}/search-eval.json`).then((r) => (r.ok ? r.json() : null)).then(setSearch).catch(() => setSearch(null));
    fetch(`${DATA_ROOT}/blackbox.json`).then((r) => (r.ok ? r.json() : null)).then(setBb).catch(() => setBb(null));
    loadMap("haven").then(setMap).catch(() => setMap(null));
  }, []);
  const h = how?.maps.haven;
  const all = how ? Object.entries(how.maps) : [];
  return (
    <div className="page">
      <SkyBackdrop altitude={0.82} />
      <Header page="how" />
      <main className="page-main how">
        <section className="how-hero">
          <div className="how-hero-text">
            <h1 className="wide">The app was never given a map.</h1>
            <p className="lede">
              It learned who can see whom from {map ? map.sight.shots.toLocaleString() : "thousands of"} real shots and kills on Haven. Every line on the right is one of them, drawn from
              the shooter to the player they hit. Draw enough of them and the corridors appear.
            </p>
          </div>
          {map && h?.killLines && <KillLines map={map} lines={h.killLines} grid={(h as unknown as { grid: { x0: number; y0: number } }).grid} />}
        </section>

        <section className="how-steps">
          <h2 className="wide">How a crash test works</h2>
          <ol>
            <li>
              <b>Ground.</b> Wherever pro players have stood is walkable. That cloud of positions becomes the island's outline, and the bomb sites come from
              where the spike was planted.
            </li>
            <li>
              <b>Sightlines.</b> The ground is split into 1.5 m squares. Two squares can see each other if real fights happened between them, and if
              opponents who stood there usually fought. Pairs where players often stood together without a fight, like the two spawns at the start of a
              round, don't count.
            </li>
            <li>
              <b>Rehearsal.</b> Your route runs through every round the opponent really defended on that map, all at once. Every quarter second, if a
              living defender could see you, that round crashes. Recorded defenders can't react to you, so each round stops at first contact.
            </li>
          </ol>
        </section>

        <section className="how-results">
          <h2 className="wide">Tested on matches it never saw</h2>
          <p className="lede small">
            Every number below was learned on older matches and measured on newer ones.
          </p>
          <div className="result-grid">
            {all.map(([name, m]) => (
              <div className="result" key={name}>
                <div className="result-map">{name.charAt(0).toUpperCase() + name.slice(1)}</div>
                <div className="result-big wide">{m.auc.toFixed(2)}</div>
                <p>
                  Given a real duel and another pair of opponents at the same moment, the model rates the duel as more visible {pct(m.auc)} of the time
                  (0.5 is guessing). {m.testDuels.toLocaleString()} duels in {m.testRounds.toLocaleString()} rounds after {m.cut}.
                </p>
                <p className="dim">Real duels covered by a learned sightline: {pct(m.duelRecall)}.</p>
              </div>
            ))}
          </div>
          {h && (
            <div className="calib">
              <h3>Does a risky moment really lead to a fight? (Haven)</h3>
              <p className="dim">
                Haven, later matches. Every 2 s of every attacker until first contact: how many recorded rounds would have caught that spot at that time,
                and whether that player was really in a gunfight within the next 6 seconds.
              </p>
              <CalibChart rows={h.calibration} />
            </div>
          )}
          {search && (
            <div className="calib">
              <h3>Does "Improve this attack" help on rounds it never saw?</h3>
              <p>
                {search.summary.routes} real pro routes against {search.summary.opponents} opponents, {search.summary.tests} searches. Each search picked its
                winner on the opponent's older rounds. On their newer rounds, clean rounds went from <b>{pct(search.summary.original)}</b> to{" "}
                <b>{pct(search.summary.best)}</b>. An average alternative scored {pct(search.summary.average)}. The winner did better than the original in{" "}
                {search.summary.improved} searches and worse in {search.summary.worse}.
              </p>
            </div>
          )}
          {bb?.summary?.moments && (
            <div className="calib">
              <h3>Cloud9's real matches, using only what each opponent had shown before</h3>
              <p className="dim">
                Every 2 s of every real Cloud9 attack path until that player's first kill or death, rated against the opponent's earlier rounds only. Red: how
                often that player was in a kill, either side, within the next 6 seconds.
              </p>
              <CalibChart rows={bb.summary.moments.map((m) => ({ lo: m.lo, hi: m.hi, n: m.n, fight6: m.kill6, death6: 0 }))} />
            </div>
          )}
        </section>

        <section className="how-limits">
          <h2 className="wide">What it does not claim</h2>
          <ul>
            <li>
              <b>It doesn't predict wins.</b>{" "}
              {h
                ? `In the riskiest quarter of Haven's later rounds, an attacker died in the first 30 s ${pct(h.winCheck.top.diedBy30)} of the time against ${pct(h.winCheck.rest.diedBy30)} for the rest, but attackers won ${pct(h.winCheck.top.attackWin)} against ${pct(h.winCheck.rest.attackWin)}.`
                : ""}{" "}
              It measures the chance of getting caught, not of winning.
            </li>
            <li>
              <b>It doesn't predict what an opponent will do next.</b> It's a rehearsal against what they really did.
            </li>
            <li>
              <b>Defenders can't react.</b> A recorded defender doesn't hear you, rotate or peek. That's why each round stops at first contact. Smokes are
              modelled the same way: they block sight, and the recorded players never knew they were there.
            </li>
            <li>
              <b>Position data has gaps.</b> GRID records where players are only when something happens. A defender counts as known only within 4 s of a
              real position, so some contacts are missed.
            </li>
          </ul>
        </section>
        <footer className="credits">
          Match data provided by GRID. Place names from the community callout list. Not endorsed by Riot Games, Cloud9 or JetBrains. Built for Sky's The
          Limit 2026.
        </footer>
      </main>
    </div>
  );
}

function CalibChart({ rows }: { rows: Calib[] }) {
  const max = Math.max(...rows.map((r) => r.fight6), 0.01);
  return (
    <div className="calib-chart" role="img" aria-label={rows.map((r) => `${pct(r.lo)} to ${pct(r.hi)} risk: ${pct(r.fight6)} fought within 6 seconds`).join("; ")}>
      {rows.map((r) => {
        const blocks = Math.round((r.fight6 / max) * 14);
        const thin = r.n < 100;
        return (
          <div className={`calib-col${thin ? " thin" : ""}`} key={r.lo}>
            <div className="calib-val wide">{pct(r.fight6)}</div>
            <div className="calib-stack">
              {Array.from({ length: blocks }, (_, i) => (
                <i key={i} />
              ))}
            </div>
            <div className="calib-label">
              {pct(r.lo)}–{pct(r.hi)}
              <span className="dim mono">{r.n.toLocaleString()} moments{thin ? " · too few to trust" : ""}</span>
            </div>
          </div>
        );
      })}
      <div className="calib-axis">risk the engine gave that moment →</div>
    </div>
  );
}

function KillLines({ map, lines, grid }: { map: MapData; lines: number[][]; grid: { x0: number; y0: number } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    void grid;
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth;
    const hh = c.clientHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(hh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const view = new View(map.transform, { x: 0, y: 0, w, h: hh }, mapBounds(map), 0.05);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const { outer, holes } = classifyRings(map);
    const rings = [...outer, ...holes].map((i) => screenRing(view, map.outline[i]));
    const total = lines.length;
    const dur = reduced ? 0.01 : 6.5;
    let raf = 0;
    let start = 0;
    let drawn = 0;
    ctx.clearRect(0, 0, w, hh);
    const frame = (now: number) => {
      if (!start) start = now;
      const t = (now - start) / 1000;
      const target = Math.min(total, Math.floor(total * Math.pow(Math.min(1, t / dur), 1.6)));
      ctx.globalCompositeOperation = "lighter";
      ctx.lineWidth = 1;
      for (; drawn < target; drawn++) {
        const [ax, ay, bx, by] = lines[drawn];
        const [px, py] = view.toScreen(ax, ay);
        const [qx, qy] = view.toScreen(bx, by);
        ctx.strokeStyle = "rgba(150, 200, 255, 0.07)";
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(qx, qy);
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 120, 90, 0.18)";
        ctx.fillRect(qx - 0.75, qy - 0.75, 1.5, 1.5);
      }
      ctx.globalCompositeOperation = "source-over";
      // the learned outline traces in after the lines
      const o = Math.max(0, Math.min(1, (t - dur * 0.85) / 1.6));
      if (o > 0 && o <= 1) {
        ctx.save();
        ctx.strokeStyle = `rgba(255,255,255,${0.08 + o * 0.08})`;
        ctx.lineWidth = 1.4;
        for (const r of rings) {
          const p = new Path2D();
          roundedRingPath(p, r, 2);
          ctx.stroke(p);
        }
        ctx.restore();
      }
      if (t < dur + 2) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [map, lines, run, grid]);
  return (
    <div className="killlines">
      <canvas ref={ref} role="img" aria-label="Thousands of real kill lines on Haven gradually revealing the map's corridors" />
      <button className="btn small" onClick={() => setRun((x) => x + 1)}>Replay</button>
      <span className="killlines-note dim">{lines.length.toLocaleString()} of the real kill lines, positions only</span>
    </div>
  );
}
