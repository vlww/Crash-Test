import { copy, poss } from "../copy";
/**
 * The scouting report: one US Letter page (two at most) a coach can print and take into a meeting.
 * Main habits, the Operator, the best way in, one setup to beat and the rounds worth watching,
 * each with its evidence, in the Crash Report's design. Every piece of text is recorded as a box
 * so `scripts/report-check.mjs` can prove nothing overlaps.
 */
import { PDFDocument, rgb } from "pdf-lib";
import { loadTeam } from "../engine/load";
import { Walker } from "../engine/route";
import { markAt, onFloor } from "../engine/route";
import type { MapData } from "../engine/types";
import type { WaysResult } from "../engine/ways";
import { calloutLabel } from "../render/labels";
import { classifyRings } from "../render/island";
import { straighten } from "../lab/store";
import { agentName, cleanTeam, isStale, OP_TIMES, pickWords, roundClock, whyText, type Cast, type CoachData, type CoachRound, type Habit, type OpProfile, type Pick, type Watch } from "../coach/model";
import { H, M, overlaps, W, type Box } from "./boxes";
import { BLOCK, cap, CRASH, CW, drawMark, embedFonts, eventName, INK, INK_SOFT, ORANGE, PAPER, projector, ringPath, Sheet, SKY, wrap } from "./report";

export interface ScoutInput {
  map: MapData;
  mapName: string;
  teamId: string;
  teamName: string;
  coach: CoachData;
  casts: Cast[];
  rs: CoachRound[];
  pick: Pick;
  habits: Habit[];
  op: OpProfile;
  watch: Watch[];
  saved: { watch: number; all: number; games: number };
  league: { operator?: { rate: number; rounds: number } | null } | null;
  /** the habit selected in Scout, if any: it becomes the setup to beat */
  setup?: Habit | null;
  /** for tests: skip the ways ranking (it runs the search engine in a worker) */
  ways?: WaysResult | null;
}

const DEF_NAVY = rgb(0.13, 0.25, 0.55);
const fmtDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Find the best way in for the report, with the same worker, split and rule as the Lab. */
async function rankWays(map: MapData, teamId: string, rs: CoachRound[]): Promise<WaysResult | null> {
  const team = await loadTeam(map, teamId).catch(() => null);
  if (!team) return null;
  const keys = new Set(rs.map((r) => r.k));
  const include = new Uint8Array(team.rounds.length);
  team.rounds.forEach((m, i) => (include[i] = keys.has(m.key) ? 1 : 0));
  const routes = [...map.presets.map((p) => ({ ...straighten(p), site: p.site })), ...map.library.map((l) => ({ ...straighten(l), site: l.site }))];
  const w = new Worker(new URL("../engine/search.worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<WaysResult | null>((resolve) => {
      w.onmessage = (e) => resolve(e.data.ways ?? null);
      w.onerror = () => resolve(null);
      w.postMessage({ id: 1, kind: "ways", key: `report:${map.map}:${teamId}`, map, team, route: routes[0], others: [], include, smokes: [], library: [], routes, current: null, seed: 7 });
    });
  } finally {
    w.terminate();
  }
}

export async function buildScoutReport(input: ScoutInput): Promise<{ bytes: Uint8Array; boxes: Box[]; problems: string[]; pages: number }> {
  const { map, coach, rs, habits, op, watch, saved, pick } = input;
  const side = pick.side;
  const ways = input.ways !== undefined ? input.ways : side === "d" ? await rankWays(map, input.teamId, rs) : null;
  const doc = await PDFDocument.create();
  const f = await embedFonts(doc);
  const teamName = cleanTeam(input.teamName);
  doc.setTitle(`Scouting report: ${teamName} on ${cap(input.mapName)}`);
  doc.setProducer("Crash Test");
  doc.setCreator("Crash Test");
  const pages = [doc.addPage([W, H])];
  pages[0].drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
  const sheets = [new Sheet(pages[0], f)];
  let sh = sheets[0];
  let page = pages[0];
  const today = new Date();
  const ymd = `${String(today.getFullYear()).slice(2)}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}`;
  const fileNo = `CT-SC-${input.mapName.slice(0, 3).toUpperCase()}-${input.teamId.padStart(5, "0")}-${ymd}`;
  const games = new Set(rs.map((r) => r.g));
  const dates = [...games].map((g) => coach.games[g].date).sort();
  const span = dates.length ? (dates[0] === dates[dates.length - 1] ? fmtDate(dates[0]) : `${fmtDate(dates[0])} to ${fmtDate(dates[dates.length - 1])}`) : "";
  const filters = pickWords(pick);

  const header = (pg: typeof page, s: Sheet) => {
    drawMark(pg, M + 13, 30, 30);
    s.text("CRASH TEST", M + 34, 22, 17, f.black, INK);
    s.text("Scouting report", W - M - f.bold.widthOfTextAtSize("Scouting report", 9), 19, 9, f.bold, INK_SOFT);
    const fl = `File ${fileNo}`;
    s.text(fl, W - M - f.reg.widthOfTextAtSize(fl, 9), 32, 9, f.reg, INK_SOFT);
    pg.drawRectangle({ x: M, y: H - 58, width: CW, height: 1.6, color: SKY });
  };
  header(page, sh);

  // ---- title
  let y = 72;
  const title = `${teamName} on ${cap(input.mapName)}, ${side === "d" ? "on defense" : "on attack"}`;
  for (const l of wrap(title, f.xbold, 20, CW)) {
    sh.text(l, M, y, 20, f.xbold);
    y += 24;
  }
  y = sh.para(`${rs.length} rounds from ${games.size} game${games.size === 1 ? "" : "s"}${span ? `, ${span}` : ""}${filters.length ? ` (${filters.join(", ")})` : ""}.`, M, y + 2, 10.5, f.reg, CW, INK_SOFT);
  y += 12;

  // ---- the map: the setup to beat where the player stood, and the Operator at 15 s
  // the setup to beat: a trap they still use, else their strongest current habit
  const setup = (input.setup?.agent ? input.setup : null) ?? habits.find((h) => h.cat === "trap" && h.k / h.n >= 0.3 && !isStale(h)) ?? habits.find((h) => h.agent && !isStale(h));
  const mapBox = { x: M, y, w: 288, h: 262 };
  const { P, back, k: ppc } = projector(map, { x: mapBox.x + 6, y: mapBox.y + 6, w: mapBox.w - 12, h: mapBox.h - 12 });
  page.drawRectangle({ x: mapBox.x, y: H - mapBox.y - mapBox.h, width: mapBox.w, height: mapBox.h, color: rgb(0.86, 0.93, 1) });
  const { outer, holes } = classifyRings(map);
  for (const i of outer) {
    const pts = map.outline[i].map(([a, c]) => P(a, c));
    page.drawSvgPath(ringPath(pts.map(([u, v]) => [u, v + 3])), { x: 0, y: H, color: rgb(0.18, 0.4, 0.79) });
    page.drawSvgPath(ringPath(pts), { x: 0, y: H, color: rgb(1, 1, 1), borderColor: rgb(0.86, 0.83, 0.77), borderWidth: 0.4 });
  }
  for (const i of holes) page.drawSvgPath(ringPath(map.outline[i].map(([a, c]) => P(a, c))), { x: 0, y: H, color: BLOCK });
  for (const s of map.sites) {
    page.drawSvgPath(ringPath(s.hull.map(([a, c]) => P(a, c))), { x: 0, y: H, color: CRASH, opacity: 0.1, borderColor: CRASH, borderOpacity: 0.5, borderWidth: 0.6, borderDashArray: [2, 2] });
  }
  // where the player stood for the setup: 2 m squares
  const keys = new Set(rs.map((r) => r.k));
  if (setup) {
    const S = 200;
    const by = new Map<string, { x: number; y: number; n: number }>();
    for (const c of input.casts) {
      if (c.side !== side || !keys.has(c.r) || c.agent !== setup.agent || c.ab !== setup.ability || c.at !== setup.at) continue;
      const p = markAt(map, c.x, c.y);
      if (!p) continue;
      const gx = Math.floor((p[0] - map.grid.x0) / S);
      const gy = Math.floor((p[1] - map.grid.y0) / S);
      const e = by.get(`${gx},${gy}`) ?? { x: map.grid.x0 + gx * S, y: map.grid.y0 + gy * S, n: 0 };
      e.n++;
      by.set(`${gx},${gy}`, e);
    }
    const max = Math.max(1, ...[...by.values()].map((e) => e.n));
    for (const e of by.values()) {
      const [x0, y0] = P(e.x, e.y);
      const [x1, y1] = P(e.x + S, e.y + S);
      page.drawRectangle({ x: Math.min(x0, x1), y: H - Math.max(y0, y1), width: Math.abs(x1 - x0) * 0.9, height: Math.abs(y1 - y0) * 0.9, color: ORANGE, opacity: 0.3 + 0.65 * Math.sqrt(e.n / max) });
    }
  }
  // the Operator at 15 s: circles sized by rounds
  const opCounts = new Map<string, number>();
  for (const r of rs) {
    const a = r.op?.at[1];
    if (a) opCounts.set(a[0], (opCounts.get(a[0]) ?? 0) + 1);
  }
  const opMax = Math.max(1, ...opCounts.values());
  for (const [name, n] of [...opCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)) {
    const c = map.callouts.find((q) => q.name === name);
    if (!c) continue;
    const [fx, fy] = onFloor(map, c.x, c.y) ?? [c.x, c.y];
    const [x0, yy] = P(fx, fy);
    let x = x0;
    const r = 4 + Math.sqrt(n / opMax) * 7;
    // on a site, sit beside the letter instead of under it
    if (c.region === "Site") x += 14 + r;
    // a smaller place too close to a bigger one is left out rather than drawn on top of it
    if (!sh.free(x - r, yy - r, r * 2, r * 2, 1)) continue;
    page.drawCircle({ x, y: H - yy, size: r, color: DEF_NAVY, borderColor: rgb(1, 1, 1), borderWidth: 1 });
    const t = String(n);
    const tw = f.black.widthOfTextAtSize(t, 7);
    page.drawText(t, { x: x - tw / 2, y: H - yy - 2.6, size: 7, font: f.black, color: rgb(1, 1, 1) });
    sh.reserve(x - r, yy - r, r * 2, r * 2, `op ${name}`);
  }
  for (const s of map.sites) {
    const [cx0, cy0] = P(s.center[0], s.center[1]);
    const lw = f.black.widthOfTextAtSize(s.letter, 18);
    page.drawText(s.letter, { x: cx0 - lw / 2, y: H - cy0 - 7, size: 18, font: f.black, color: CRASH, opacity: 0.85 });
    sh.reserve(cx0 - lw / 2, cy0 - 7, lw, 16, `site ${s.letter}`);
  }
  const walker = new Walker(map);
  const onGround = (x0: number, y0: number, w: number, h: number) => {
    for (const [px, py] of [[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h], [x0 + w / 2, y0 + h / 2]]) {
      const [wx, wy] = back(px, py);
      if (!walker.walkable(wx, wy)) return false;
    }
    return true;
  };
  for (const c of map.callouts) {
    if (c.region === "Site") continue;
    const label = calloutLabel(map, c);
    const size = 6.4;
    const w = f.reg.widthOfTextAtSize(label, size);
    const h = size * 0.96;
    const [px, py] = P(c.x, c.y);
    for (const [ox, oy] of [[0, 0], [0, -7], [0, 7], [-10, 0], [10, 0], [0, -13], [0, 13]]) {
      const x0 = px - w / 2 + ox;
      const y0 = py - h / 2 + oy;
      if (x0 < mapBox.x + 3 || x0 + w > mapBox.x + mapBox.w - 3 || y0 < mapBox.y + 3 || y0 + h > mapBox.y + mapBox.h - 3) continue;
      if (!onGround(x0 - 1, y0 - 1, w + 2, h + 2)) continue;
      if (!sh.free(x0, y0, w, h, 2)) continue;
      sh.text(label, x0, y0, size, f.reg, INK_SOFT);
      break;
    }
  }
  void ppc;
  // the key under the map
  let ky = mapBox.y + mapBox.h + 6;
  if (setup) {
    page.drawRectangle({ x: M, y: H - ky - 7, width: 7, height: 7, color: ORANGE });
    ky = sh.para(`${setup.label}: where the player stood`, M + 11, ky, 7.5, f.reg, mapBox.w - 11, INK_SOFT) + 2;
  }
  if (opCounts.size) {
    page.drawCircle({ x: M + 3.5, y: H - ky - 3.5, size: 3.5, color: DEF_NAVY });
    ky = sh.para("Operator 15 s in, rounds per place", M + 11, ky, 7.5, f.reg, mapBox.w - 11, INK_SOFT) + 2;
  }

  // ---- right column: main habits
  const rx = M + mapBox.w + 22;
  const rw = W - M - rx;
  let ry = mapBox.y;
  sh.text("Main habits", rx, ry, 10, f.bold, INK_SOFT);
  ry += 17;
  const main = habits.filter((h) => h.cat !== "site").slice(0, 5);
  if (!main.length) ry = sh.para("No habit shows up in enough of these rounds.", rx, ry, 9.5, f.reg, rw);
  for (const h of main) {
    page.drawRectangle({ x: rx, y: H - ry - 9, width: 8, height: 8, color: h.cat === "trap" ? CRASH : DEF_NAVY });
    ry = sh.para(h.label, rx + 14, ry, 10.5, f.bold, rw - 14, INK, 1.2);
    const ev = `${h.k} of ${h.n} rounds they played ${agentName(h.agent!)}${h.newer[1] >= 5 ? `; ${h.newer[0]} of their last ${h.newer[1]}` : ""}`;
    ry = sh.para(ev, rx + 14, ry + 1, 8.5, f.reg, rw - 14, INK_SOFT) + 7;
  }
  const sites = habits.find((h) => h.cat === "site");
  if (sites?.sites) {
    const t = `Sites left empty 20 s in: ${sites.sites.map((q) => `${q.letter} ${q.k} of ${q.n}`).join(", ")}`;
    ry = sh.para(t, rx, ry + 2, 8.5, f.reg, rw, INK_SOFT) + 6;
  }
  // one setup to beat
  if (setup) {
    ry += 4;
    sh.text("One setup to beat", rx, ry, 10, f.bold, INK_SOFT);
    ry += 16;
    ry = sh.para(`${setup.label}, ${setup.k} of ${setup.n} rounds.`, rx, ry, 10.5, f.bold, rw, INK, 1.2);
    ry = sh.para("We only know where the player stood, so treat it as an area. Beat this setup in the Lab searches for a route, timing and smokes around it.", rx, ry + 2, 8.5, f.reg, rw, INK_SOFT) + 4;
  }

  // ---- the Operator (left) and the best way in (right)
  y = Math.max(ky + 8, ry + 6, mapBox.y + mapBox.h + 26);
  const colW = (CW - 22) / 2;
  let oy = y;
  sh.text("The Operator", M, oy, 10, f.bold, INK_SOFT);
  oy += 16;
  const lr = side === "d" && input.league?.operator ? `; every team ${Math.round(input.league.operator.rate * 100)}%` : "";
  oy = sh.para(`In ${op.op} of ${op.rounds} rounds (${Math.round((op.op / Math.max(1, op.rounds)) * 100)}%${lr}). Odin in ${op.odin}.`, M, oy, 10, f.bold, colW, INK, 1.2) + 2;
  if (op.op >= 3) {
    oy = sh.para(`Held by ${op.holders.slice(0, 3).map((h) => `${h.name} (${agentName(h.agent)}) ${h.n}`).join(", ")}.${op.picked ? ` Changed hands mid-round in ${op.picked}.` : ""}`, M, oy, 8.5, f.reg, colW, INK) + 2;
    // where it stands as the round goes on: one short line per time
    for (const w of op.where.filter((q) => q.places[0])) {
      sh.text(`${w.t} s in`, M, oy, 8.5, f.bold, INK);
      sh.text(`${w.places[0][0]}, ${w.places[0][1]} of ${w.n} rounds`, M + 40, oy, 8.5, f.reg, INK);
      oy += 11;
    }
    oy += 2;
    if (op.forward) oy = sh.para(copy.coach.forwardLine(op.forward.rank, op.forward.of, op.forward.m, op.forward.league), M, oy, 8.5, f.reg, colW, INK_SOFT) + 2;
  }
  void OP_TIMES;
  const wx = M + colW + 22;
  let wy = y;
  if (side === "d") {
    sh.text("Best way in", wx, wy, 10, f.bold, INK_SOFT);
    wy += 16;
    if (!ways || ways.thin || !ways.groups.length) {
      wy = sh.para(`Too few rounds to rank the ways in: it needs 30 older rounds to pick on and 15 newer ones to check.`, wx, wy, 8.5, f.reg, colW, INK);
    } else {
      for (const g of ways.groups.slice(0, 3)) {
        const name = g.name.startsWith(`${g.site} `) ? g.name : `${g.name} to ${g.site}`;
        wy = sh.para(`${name}: ${Math.round(g.share * 100)}% of the way unseen`, wx, wy, 10, f.bold, colW, INK, 1.2) + 2;
      }
      wy = sh.para(`Best of ${ways.routes.length.toLocaleString("en-US")} pro routes, picked on ${poss(teamName)} older rounds, scored on their newest ${ways.rounds}. Against other teams the order is about the same.`, wx, wy + 2, 8.5, f.reg, colW, INK_SOFT);
    }
  }
  y = Math.max(oy, wy) + 12;

  // ---- rounds worth watching
  const footTop = H - 62;
  const rowH = 26;
  const need = 36 + watch.length * rowH;
  if (y + need > footTop - 4) {
    const pg = doc.addPage([W, H]);
    pg.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
    pages.push(pg);
    const s2 = new Sheet(pg, f);
    sheets.push(s2);
    header(pg, s2);
    sh = s2;
    page = pg;
    y = 72;
  }
  sh.text("Rounds worth watching", M, y, 10, f.bold, INK_SOFT);
  const savedLine = watch.length ? `${watch.length} rounds, ${Math.max(1, Math.round(saved.watch / 60))} min of play, instead of ${hours(saved.all)} of ${saved.games} matches` : "No habit is strong enough to pick rounds for.";
  sh.text(savedLine, M + f.bold.widthOfTextAtSize("Rounds worth watching", 10) + 12, y + 1, 9, f.reg, INK_SOFT);
  y += 18;
  const cols = [M, M + 150, M + 300, M + 350];
  for (const w of watch) {
    page.drawRectangle({ x: M, y: H - y - rowH + 4, width: CW, height: 0.4, color: INK_SOFT, opacity: 0.3 });
    wrap(`Round ${w.round.n}${w.game.num ? `, map ${w.game.num}` : ""} vs ${cleanTeam(w.game.opp)}`, f.bold, 9, cols[1] - cols[0] - 8)
      .slice(0, 2)
      .forEach((l, i) => sh.text(l, cols[0], y + 2 + i * 10.5, 9, f.bold));
    // the event on one line (shortened if it must be), the date under it
    const evW = cols[2] - cols[1] - 8;
    let ev = eventName(w.game.event);
    while (f.reg.widthOfTextAtSize(ev, 8.5) > evW && ev.length > 4) ev = `${ev.slice(0, -2).trimEnd()}…`;
    sh.text(ev, cols[1], y + 2, 8.5, f.reg, INK_SOFT);
    sh.text(fmtDate(w.game.date), cols[1], y + 12, 8.5, f.reg, INK_SOFT);
    sh.text(roundClock(w.t), cols[2], y + 2, 9, f.bold);
    const why = wrap(whyText(w), f.reg, 8.5, W - M - cols[3]);
    why.slice(0, 2).forEach((l, i) => sh.text(l, cols[3], y + 2 + i * 10, 8.5, f.reg, w.broke ? CRASH : INK));
    y += rowH;
  }
  if (watch.length) sh.text("Times are on the round clock (1:40 from the barrier).", M, y + 2, 7.5, f.reg, INK_SOFT);

  // ---- footer on the last page
  page.drawRectangle({ x: M, y: H - footTop, width: CW, height: 0.6, color: INK_SOFT, opacity: 0.45 });
  sh.para(`Every number counts real rounds from the GRID data; habits count the rounds they played that agent. Small samples are hints, not rules.`, M, footTop + 9, 8.5, f.reg, CW, INK);
  const credit = "Match data provided by GRID. Not endorsed by Riot Games, Cloud9 or JetBrains.";
  sh.text(credit, M, H - 30, 7, f.reg, INK_SOFT);
  sh.text(fileNo, W - M - f.reg.widthOfTextAtSize(fileNo, 7), H - 30, 7, f.reg, INK_SOFT);

  const bytes = await doc.save();
  const boxes = sheets.flatMap((s, i) => s.boxes.map((b) => ({ ...b, s: `p${i + 1}:${b.s}` })));
  const problems = sheets.flatMap((s) => overlaps(s.boxes.filter((b) => !b.s.startsWith("site "))));
  return { bytes, boxes, problems, pages: pages.length };
}

function hours(s: number): string {
  const h = s / 3600;
  return h >= 1.5 ? `${Math.round(h)} hours` : `${Math.round(s / 60)} minutes`;
}

export async function downloadScoutReport(input: ScoutInput) {
  const { bytes } = await buildScoutReport(input);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `scouting-report-${input.mapName}-${input.teamId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
