import { copy, poss } from "../copy";
import fontkit from "@pdf-lib/fontkit";
import { pickWords } from "../coach/model";
import { degrees, PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import blackUrl from "../assets/pdf-fonts/Archivo-ExpandedBlack.ttf?url";
import boldUrl from "../assets/pdf-fonts/Archivo-Bold.ttf?url";
import regUrl from "../assets/pdf-fonts/Archivo-Regular.ttf?url";
import xboldUrl from "../assets/pdf-fonts/Archivo-ExpandedBold.ttf?url";
import { STEP } from "../engine/route";
import { simulate } from "../engine/contact";
import type { MapData, RoundResult, Smoke } from "../engine/types";
import { classifyRings } from "../render/island";
import { spotsByPlace, defenderPos, nearestCallout } from "../lab/danger";
import { describeChange, smokesDoMost } from "../lab/describe";
import type { LabStore, Plan } from "../lab/store";
import { wayName } from "../engine/ways";
import { isBetter } from "../engine/search";
import { H, M, overlaps, W, type Box } from "./boxes";
import { calloutLabel } from "../render/labels";

export type { Box };

export const INK = rgb(11 / 255, 31 / 255, 77 / 255);
export const INK_SOFT = rgb(0.34, 0.4, 0.53);
export const PAPER = rgb(251 / 255, 248 / 255, 241 / 255);
export const SKY = rgb(46 / 255, 155 / 255, 1);
export const CRASH = rgb(1, 75 / 255, 43 / 255);
export const ORANGE = rgb(1, 106 / 255, 31 / 255);
export const GOLD = rgb(0.85, 0.55, 0.02);
const SMOKE = rgb(0.5, 0.54, 0.65);

/** The Crash Test mark, dark version (src/assets/brand/crash-test-mark-dark.svg), centered at (cx, top+size/2). */
export function drawMark(page: PDFPage, cx: number, cyTop: number, size: number) {
  const L: [number, number][] = [[0, -48], [-5, -44], [-8, -36], [-8, -14], [-45, 15], [-45, 25], [-8, 14], [-6.2, 31], [-20, 41], [-20, 47.5], [-4, 43.5], [0, 49]];
  const R = L.map(([x, y]) => [-x, y] as [number, number]);
  const k = size / 108;
  const a = Math.PI / 4;
  const tf = ([x, y]: [number, number]): [number, number] => {
    const sx = x * 0.98;
    const sy = y * 0.98;
    const rx = sx * Math.cos(a) - sy * Math.sin(a) + 7.6;
    const ry = sx * Math.sin(a) + sy * Math.cos(a) - 7.6;
    return [cx + rx * k, cyTop + ry * k];
  };
  for (const [pts, color] of [[L, rgb(11 / 255, 31 / 255, 75 / 255)], [R, rgb(46 / 255, 95 / 255, 184 / 255)]] as const) {
    const d = pts.map((p, i) => `${i ? "L" : "M"}${tf(p)[0].toFixed(2)} ${tf(p)[1].toFixed(2)}`).join(" ") + " Z";
    page.drawSvgPath(d, { x: 0, y: H, color });
  }
}
export const BLOCK = rgb(0.79, 0.85, 0.93);
export const CW = W - 2 * M;

// every date in UTC, as the data records them, so the app and the reports always agree
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export interface Fonts {
  black: PDFFont;
  xbold: PDFFont;
  bold: PDFFont;
  reg: PDFFont;
}

export class Sheet {
  boxes: Box[] = [];
  constructor(
    public page: PDFPage,
    public f: Fonts,
  ) {}

  /** Draw one line of text with its top at yTop, and remember the box it covers. */
  text(s: string, x: number, yTop: number, size: number, font: PDFFont, color = INK, opts: { opacity?: number } = {}) {
    this.page.drawText(s, { x, y: H - yTop - size * 0.78, size, font, color, opacity: opts.opacity });
    this.boxes.push({ x, y: yTop, w: font.widthOfTextAtSize(s, size), h: size * 0.96, s });
  }

  /** A box that text must not cover (markers, the stamp). */
  reserve(x: number, y: number, w: number, h: number, s: string) {
    this.boxes.push({ x, y, w, h, s });
  }

  free(x: number, y: number, w: number, h: number, pad = 1.5) {
    return !this.boxes.some((b) => x < b.x + b.w + pad && x + w + pad > b.x && y < b.y + b.h + pad && y + h + pad > b.y);
  }

  para(s: string, x: number, yTop: number, size: number, font: PDFFont, width: number, color = INK, lead = 1.32): number {
    const lines = wrap(s, font, size, width);
    lines.forEach((l, i) => this.text(l, x, yTop + i * size * lead, size, font, color));
    return yTop + lines.length * size * lead;
  }
}

/** Wrap text to a width; returns the lines. */
export function wrap(s: string, font: PDFFont, size: number, width: number): string[] {
  const words = s.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) > width && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  // nothing stranded on the last line: pull words down until it is at least a third of the width
  while (lines.length > 1 && font.widthOfTextAtSize(lines[lines.length - 1], size) < width / 3) {
    const prev = lines[lines.length - 2].split(" ");
    if (prev.length < 3) break;
    const moved = `${prev[prev.length - 1]} ${lines[lines.length - 1]}`;
    if (font.widthOfTextAtSize(moved, size) > width) break;
    prev.pop();
    lines[lines.length - 2] = prev.join(" ");
    lines[lines.length - 1] = moved;
  }
  return lines;
}

/** Maps world cm into a rectangle on the page (top-left based, y down), and back. */
export function projector(map: MapData, box: { x: number; y: number; w: number; h: number }) {
  const t = map.transform;
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const ring of map.outline)
    for (const [x, y] of ring) {
      const u = y * t.xMultiplier + t.xScalarToAdd;
      const v = x * t.yMultiplier + t.yScalarToAdd;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
  const s = Math.min(box.w / (u1 - u0), box.h / (v1 - v0));
  const ox = box.x + (box.w - (u1 - u0) * s) / 2 - u0 * s;
  const oy = box.y + (box.h - (v1 - v0) * s) / 2 - v0 * s;
  const P = (x: number, y: number): [number, number] => [ox + (y * t.xMultiplier + t.xScalarToAdd) * s, oy + (x * t.yMultiplier + t.yScalarToAdd) * s];
  const back = (px: number, py: number): [number, number] => [((py - oy) / s - t.yScalarToAdd) / t.yMultiplier, ((px - ox) / s - t.xScalarToAdd) / t.xMultiplier];
  // page points per cm
  const k = Math.abs(s * t.xMultiplier);
  return { P, back, k };
}

export function ringPath(pts: [number, number][]): string {
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + " Z";
}

export function linePath(pts: [number, number][]): string {
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
}

/** The other plan after Improve (the one not on screen), scored on the same rounds. */
function otherPlan(lab: LabStore): { label: "Original" | "Improved"; plan: Plan; smokes: Smoke[]; results: RoundResult[] } | null {
  const sr = lab.search.result;
  if (lab.search.phase !== "done" || !sr || !lab.search.original || !lab.search.originalXY) return null;
  if (!isBetter(sr)) return null;
  const showingBetter = lab.showing === "better";
  const route = showingBetter ? lab.search.original : sr.best.route;
  const smokes = showingBetter ? lab.originalSmokes : sr.best.smokes;
  const plan = lab.makePlan(route);
  const { results } = simulate(lab.map!, lab.team!, lab.incl, [plan.sim], smokes, undefined, lab.traps);
  return { label: showingBetter ? "Original" : "Improved", plan, smokes, results: results.map((r) => ({ ...r })) };
}

export interface BuiltReport {
  bytes: Uint8Array;
  boxes: Box[];
  problems: string[];
}

export async function buildReport(lab: LabStore): Promise<BuiltReport> {
  const map = lab.map!;
  const team = lab.team!;
  const teamInfo = map.teams.find((t) => t.id === lab.teamId)!;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await embedFonts(doc);
  doc.setTitle(`Crash Report: ${teamInfo.name.replace(/\s*\(\d+\)\s*$/, "")} on ${cap(map.map)}`);
  doc.setProducer("Crash Test");
  doc.setCreator("Crash Test");
  const page = doc.addPage([W, H]);
  const sh = new Sheet(page, f);
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });

  const team5 = lab.plans.length > 1 && lab.teamStats;
  const rate = team5 ? lab.teamStats!.rate : (lab.progress?.share ?? 0);
  const pctNum = Math.round(rate * 100);
  const other = otherPlan(lab);
  const improved = other ? other.label === "Original" : false;
  // ?demo=1 dates the report with the data's build date, so every take of the demo is the same
  const demoDate = (globalThis as { __demoDate?: string }).__demoDate;
  const today = demoDate ? new Date(`${demoDate}T12:00:00Z`) : new Date();
  const ymd = `${String(today.getUTCFullYear()).slice(2)}${String(today.getUTCMonth() + 1).padStart(2, "0")}${String(today.getUTCDate()).padStart(2, "0")}`;
  const fileNo = `CT-${map.map.slice(0, 3).toUpperCase()}-${lab.teamId.padStart(5, "0")}-${ymd}`;
  const N = lab.progress?.rounds ?? lab.score.tested;
  const used = team.rounds.filter((_, r) => lab.incl[r]);
  const games = new Set(used.map((m) => m.game)).size;
  const dates = used.map((m) => m.date).sort();
  const d0 = dates[0] ?? "";
  const d1 = dates[dates.length - 1] ?? "";
  const span = !dates.length ? "" : fmtDate(d0) === fmtDate(d1) ? fmtDate(d0) : d0.slice(0, 4) === d1.slice(0, 4) ? `${fmtDay(d0)} to ${fmtDate(d1)}` : `${fmtDate(d0)} to ${fmtDate(d1)}`;
  const secs = (t: number) => `${Math.max(0, Math.round(t))} s in`;
  const teamName = teamInfo.name.replace(/\s*\(\d+\)\s*$/, "");

  // ---- header
  drawMark(page, M + 13, 30, 30);
  sh.text("CRASH TEST", M + 34, 22, 17, f.black, INK);
  const fileLine = `File ${fileNo}`;
  sh.text("Crash report", W - M - f.bold.widthOfTextAtSize("Crash report", 9), 19, 9, f.bold, INK_SOFT);
  sh.text(fileLine, W - M - f.reg.widthOfTextAtSize(fileLine, 9), 32, 9, f.reg, INK_SOFT);
  page.drawRectangle({ x: M, y: H - 58, width: CW, height: 1.6, color: SKY });

  // ---- the stamp, top right, beside the title
  // one neutral stamp on every report: it says the plan was tested, never how it went
  const stamp = "FLIGHT TESTED";
  const sc = SKY;
  const ss = 13;
  const sw = f.black.widthOfTextAtSize(stamp, ss) + 22;
  const shh = 32;
  const c7 = Math.cos((7 * Math.PI) / 180);
  const s7 = Math.sin((7 * Math.PI) / 180);
  const bbW = sw * c7 + shh * s7;
  const bbH = sw * s7 + shh * c7;
  const sx = W - M - bbW;
  const stampTop = 74;
  // pdf-lib rotates around the bottom-left corner; local (a, b) lands at corner + (a cos + b sin, b cos - a sin)
  const corner = { x: sx, y: H - stampTop - shh * c7 };
  const at = (a2: number, b2: number) => ({ x: corner.x + a2 * c7 + b2 * s7, y: corner.y + b2 * c7 - a2 * s7 });
  page.drawRectangle({ ...corner, width: sw, height: shh, borderColor: sc, borderWidth: 2.2, rotate: degrees(-7) });
  page.drawRectangle({ ...at(3.5, 3.5), width: sw - 7, height: shh - 7, borderColor: sc, borderWidth: 0.9, rotate: degrees(-7) });
  page.drawText(stamp, { ...at(11, (shh - ss * 0.72) / 2), size: ss, font: f.black, color: sc, rotate: degrees(-7) });
  sh.reserve(sx, stampTop, bbW, bbH, stamp);
  const cap2 = `Against ${N.toLocaleString("en-US")} real rounds`;
  const c2w = f.reg.widthOfTextAtSize(cap2, 7.5);
  sh.text(cap2, W - M - c2w, stampTop + bbH + 5, 7.5, f.reg, INK_SOFT);
  const stampBottom = stampTop + bbH + 14;

  // ---- title
  let y = 72;
  for (const k of ["head", "map", "compare"] as const) delete reportLayout[k];
  const headTop = 52;
  const titleW = sx - 20 - M;
  const title = improved ? `${lab.routeTitle}, improved` : lab.routeTitle;
  for (const l of wrap(title, f.xbold, 20, titleW)) {
    sh.text(l, M, y, 20, f.xbold);
    y += 24;
  }
  y = sh.para(`Attacking ${teamName} on ${cap(map.map)}, ${fmtDate(today.toISOString())}`, M, y + 2, 10.5, f.reg, titleW, INK_SOFT);
  y = Math.max(y + 10, stampBottom);

  // ---- the number and the line beside it
  const big = String(pctNum);
  sh.text(big, M, y, 92, f.black);
  const bw = f.black.widthOfTextAtSize(big, 92);
  sh.text("%", M + bw + 2, y + 8, 34, f.black);
  const pw = f.black.widthOfTextAtSize("%", 34);
  const lineX = M + bw + 2 + pw + 18;
  const sline = team5 ? "of the way, on average, before they spot each player" : "of the way to the site, on average, before they spot you";
  const afterLine = sh.para(sline, lineX, y + 26, 14, f.bold, Math.min(300, W - M - lineX), INK, 1.25);
  // the league average (as in the Lab, only where its comparison passed its test) and crossfires
  const lg = lab.league;
  const extra = [
    lg ? (lg.distancePass ? copy.lab.leagueLine(Math.round(lg.share * 100), teamName, Math.round(lg.diff * 100), lg.sample) : copy.lab.leagueApart(teamName)) : "",
    lab.crossfire ? copy.lab.crossfire(lab.crossfire.k, lab.crossfire.n) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const afterExtra = extra ? sh.para(extra, lineX, afterLine + 4, 9, f.reg, Math.min(300, W - M - lineX), INK_SOFT, 1.3) : afterLine;
  y = Math.max(y + 92, afterExtra + 8);
  reportLayout.head = { x: M, y: headTop, w: W - 2 * M, h: y - headTop };

  // ---- the plan: everything that went into this result
  const chips: string[] = [];
  if (lab.plans.length > 1) {
    lab.plans.forEach((p, i) => chips.push(`${p.label ? cap(p.label) : `Player ${i + 1}`}: ${wayName(map, p.path.xy, siteOf(map, p))}, leave ${secs(p.route.leave)}`));
  } else {
    const p = lab.plan!;
    chips.push(`Leave ${secs(p.route.leave)}`);
    const waits = new Map<string, number>();
    p.route.points.forEach((q) => {
      if (q.hold >= 0.5) waits.set(nearestCallout(map, q.x, q.y).name, (waits.get(nearestCallout(map, q.x, q.y).name) ?? 0) + q.hold);
    });
    for (const [at, s] of waits) chips.push(`Wait ${Math.round(s)} s at ${at}`);
  }
  // smokes in time order; two at the same place and time read as one step
  const smokeLines = [...lab.smokes].sort((a, b) => a.t0 - b.t0).map((s) => `${nearestCallout(map, s.x, s.y).name}, ${Math.round(s.t0)} to ${Math.round(s.t1)} s in`);
  for (const l of new Set(smokeLines)) chips.push(`${smokeLines.filter((x) => x === l).length > 1 ? "Two smokes" : "Smoke"} ${l}`);
  // the rounds: filters go with the sample line at the bottom
  const fl = lab.filters;
  const filters = [...pickWords(fl.pick), fl.subset && fl.subset.label, fl.before && fl.before.label, lab.setup && `against their ${lab.setup.label}`].filter(Boolean) as string[];
  sh.text("The plan", M, y, 9, f.bold, INK_SOFT);
  const chipX = M + f.bold.widthOfTextAtSize("The plan", 9) + 10;
  let cx = chipX;
  let cy = y - 3;
  for (const c of chips) {
    const size = 8.5;
    const tw = Math.min(CW - 16, f.bold.widthOfTextAtSize(c, size));
    const label = tw < f.bold.widthOfTextAtSize(c, size) ? wrap(c, f.bold, size, CW - 16)[0] : c;
    const w = f.bold.widthOfTextAtSize(label, size) + 14;
    if (cx + w > W - M) {
      cx = chipX;
      cy += 20;
    }
    page.drawRectangle({ x: cx, y: H - cy - 16, width: w, height: 16, color: rgb(1, 1, 1), borderColor: rgb(0.82, 0.85, 0.9), borderWidth: 0.6 });
    sh.text(label, cx + 7, cy + 4.2, size, f.bold);
    cx += w + 6;
  }
  y = cy + 30;

  // ---- the map
  const chartH = 112;
  const footTop = H - 70;
  const chartTop = footTop - 16 - chartH;
  const mapBox = { x: M, y, w: 300, h: Math.max(220, chartTop - 22 - y) };
  reportLayout.map = { ...mapBox };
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
    page.drawSvgPath(ringPath(s.hull.map(([a, c]) => P(a, c))), { x: 0, y: H, color: CRASH, opacity: 0.12, borderColor: CRASH, borderOpacity: 0.6, borderWidth: 0.6, borderDashArray: [2, 2] });
    const [cx0, cy0] = P(s.center[0], s.center[1]);
    const lw = f.black.widthOfTextAtSize(s.letter, 18);
    page.drawText(s.letter, { x: cx0 - lw / 2, y: H - cy0 - 7, size: 18, font: f.black, color: CRASH, opacity: 0.85 });
    sh.reserve(cx0 - lw / 2, cy0 - 7, lw, 16, `site ${s.letter}`);
  }
  // their setup as an area (Beat this setup): we only know where the player stood
  for (const tz of lab.traps) {
    const [tx, ty] = P(tz.x, tz.y);
    page.drawCircle({ x: tx, y: H - ty, size: tz.r * ppc, color: CRASH, opacity: 0.14, borderColor: CRASH, borderOpacity: 0.85, borderWidth: 1, borderDashArray: [3, 2] });
  }
  // smokes
  for (const s of lab.smokes) {
    const [sx1, sy1] = P(s.x, s.y);
    page.drawCircle({ x: sx1, y: H - sy1, size: s.r * ppc, color: SMOKE, opacity: 0.5, borderColor: rgb(1, 1, 1), borderWidth: 0.8 });
    const rr = s.r * ppc;
    sh.reserve(sx1 - rr, sy1 - rr, rr * 2, rr * 2, "smoke");
  }
  // where each round spotted you
  lab.results.forEach((res, r) => {
    if (!lab.incl[r] || res.outcome !== "crash") return;
    const plan = lab.plans[Math.max(0, res.route)];
    const k = Math.min(plan.timed.steps - 1, res.step);
    const [px, py] = P(plan.timed.pos[2 * k], plan.timed.pos[2 * k + 1]);
    const j = ((r * 7919) % 7) - 3;
    const i2 = ((r * 104729) % 7) - 3;
    page.drawCircle({ x: px + j * 0.6, y: H - py + i2 * 0.6, size: 1.7, color: ORANGE, opacity: 0.8 });
  });
  // routes: the other plan dashed, then this one
  const routePts: [number, number][] = [];
  const drawRoute = (xy: Float64Array, color: typeof INK, dashed: boolean) => {
    const pts: [number, number][] = [];
    for (let k = 0; k < xy.length; k += 2) pts.push(P(xy[k], xy[k + 1]));
    for (let k = 1; k < pts.length; k++) {
      const n = Math.max(1, Math.ceil(Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) / 2.5));
      for (let i = 0; i <= n; i++) routePts.push([pts[k - 1][0] + ((pts[k][0] - pts[k - 1][0]) * i) / n, pts[k - 1][1] + ((pts[k][1] - pts[k - 1][1]) * i) / n]);
    }
    const d = linePath(pts);
    if (dashed) {
      page.drawSvgPath(d, { x: 0, y: H, borderColor: color, borderWidth: 1.6, borderDashArray: [3, 3], borderLineCap: 1 });
      return pts;
    }
    page.drawSvgPath(d, { x: 0, y: H, borderColor: rgb(1, 1, 1), borderWidth: 4.2, borderLineCap: 1 });
    page.drawSvgPath(d, { x: 0, y: H, borderColor: color, borderWidth: 2, borderLineCap: 1 });
    return pts;
  };
  if (other) drawRoute(other.plan.path.xy, other.label === "Improved" ? GOLD : INK, true);
  lab.plans.forEach((plan) => {
    const pts = drawRoute(plan.path.xy, improved ? GOLD : INK, false);
    const [sx0, sy0] = pts[0];
    page.drawCircle({ x: sx0, y: H - sy0, size: 3.2, color: INK });
    const [ex, ey] = pts[pts.length - 1];
    page.drawRectangle({ x: ex - 3, y: H - ey - 3, width: 6, height: 6, color: rgb(1, 1, 1), borderColor: INK, borderWidth: 1.2 });
  });
  // numbered markers where they spot you most
  const spots = spotsByPlace(map, team, lab.plans, lab.results, lab.incl);
  for (const s of spots) {
    const [mx, my] = P(s.x, s.y);
    const bx = Math.min(mapBox.x + mapBox.w - 14, mx + 5);
    page.drawRectangle({ x: bx, y: H - my + 3, width: 11, height: 11, color: CRASH });
    page.drawText(String(s.rank), { x: bx + 3, y: H - my + 5.5, size: 8, font: f.black, color: rgb(1, 1, 1) });
    sh.reserve(bx, my - 14, 11, 11, `marker ${s.rank}`);
  }
  // place names: only where they sit on open ground, clear of the route, markers and each other
  const walker = lab.walker!;
  const onGround = (x0: number, y0: number, w: number, h: number) => {
    for (const [px, py] of [[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h], [x0 + w / 2, y0 + h / 2], [x0 + w / 2, y0], [x0 + w / 2, y0 + h]]) {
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
      if (routePts.some(([rx, ry]) => rx > x0 - 3 && rx < x0 + w + 3 && ry > y0 - 3 && ry < y0 + h + 3)) continue;
      if (!sh.free(x0, y0, w, h, 2)) continue;
      sh.text(label, x0, y0, size, f.reg, INK_SOFT);
      break;
    }
  }

  // ---- right column: where they spot you most, then the improved plan
  const rx = M + mapBox.w + 22;
  const rw = W - M - rx;
  const usedSeries = new Set<string>();
  const right = (examples: number, dry: boolean): number => {
    const T = dry ? new Sheet(page, f) : sh;
    const put = dry ? () => {} : (fn: () => void) => fn();
    let ry = y;
    if (!dry) T.text("Where they spot you most", rx, ry, 10, f.bold, INK_SOFT);
    ry += 17;
    if (!spots.length) {
      ry = dry ? ry + 14 : T.para("No place spotted you more than once.", rx, ry, 9.5, f.reg, rw);
    }
    for (const s of spots) {
      put(() => {
        page.drawRectangle({ x: rx, y: H - ry - 13, width: 13, height: 13, color: CRASH });
        page.drawText(String(s.rank), { x: rx + 3.6, y: H - ry - 10, size: 9, font: f.black, color: rgb(1, 1, 1) });
        sh.reserve(rx, ry, 13, 13, `rank ${s.rank}`);
      });
      const head = `${s.at}, ${secs(s.t)}`;
      ry = dry ? ry + wrap(head, f.bold, 11.5, rw - 20).length * 14 : T.para(head, rx + 20, ry, 11.5, f.bold, rw - 20, INK, 1.2);
      // with several players, say who they spot there most
      const who = lab.plans.length > 1 ? (() => {
        const n = new Map<number, number>();
        for (const r of s.rounds) n.set(lab.results[r].route, (n.get(lab.results[r].route) ?? 0) + 1);
        const q = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
        return lab.plans[q]?.label ? cap(lab.plans[q].label!) : `player ${q + 1}`;
      })() : "";
      // the league average beside it, as in the Lab (one player, where the places comparison passed its test)
      const lgp = lab.league?.placesPass && lab.league.places ? (lab.league.places[s.at] ?? (lab.league.sample ? 0 : null)) : undefined;
      const lgText = lgp === undefined ? "" : `. League average: ${lgp === null ? "under 2" : Math.round(lgp * 100)}%`;
      const line = `${s.rounds.length} of ${N} rounds${who ? `, mostly ${who}` : ""}${s.from ? `, ${who ? "from" : "mostly from"} ${s.from}` : ""}${lgText}`;
      ry = dry ? ry + 2 + wrap(line, f.reg, 9, rw - 20).length * 9 * 1.32 : T.para(line, rx + 20, ry + 2, 9, f.reg, rw - 20);
      // real rounds behind it: one or two, from different matches, newest first
      // newest first, a different match for each example, and other matches than earlier spots when possible
      const newest = [...s.rounds].sort((a, b) => (team.rounds[b].date > team.rounds[a].date ? 1 : -1));
      const picked: number[] = [];
      for (const pass of [0, 1]) {
        for (const r of newest) {
          if (picked.length >= examples) break;
          const ser = team.rounds[r].series;
          if (picked.includes(r) || picked.some((q) => team.rounds[q].series === ser)) continue;
          if (pass === 0 && usedSeries.has(ser)) continue;
          picked.push(r);
        }
      }
      if (!dry) for (const r of picked) usedSeries.add(team.rounds[r].series);
      for (const r of picked) {
        const m = team.rounds[r];
        const res = lab.results[r];
        const d = m.players[res.defender];
        const pos = defenderPos(map, team, r, res.defender, res.step * STEP);
        const where = pos ? nearestCallout(map, pos[0], pos[1]).name : "";
        const ex = `${fmtDate(m.date)} vs ${m.attackName.replace(/\s*\(\d+\)$/, "")}, round ${m.n}: ${d?.name ?? "a defender"} (${cap(d?.agent ?? "")})${where ? ` at ${where}` : ""}`;
        ry = dry ? ry + 1.5 + wrap(ex, f.reg, 7.5, rw - 20).length * 7.5 * 1.3 : T.para(ex, rx + 20, ry + 1.5, 7.5, f.reg, rw - 20, INK_SOFT, 1.3);
      }
      ry += 9;
    }
    if (other) {
      const sr = lab.search.result!;
      ry += 2;
      const compareTop = ry;
      if (!dry) T.text("Original and improved", rx, ry, 10, f.bold, INK_SOFT);
      ry += 16;
      const rows: [string, number, typeof INK][] = [
        ["Original", sr.original.test ?? 0, INK],
        ["Improved", sr.best.test ?? 0, GOLD],
      ];
      // the same improved plan without the smokes the search added, on the same rounds
      const wo = sr.withoutAdded;
      if (wo) rows.push(["Without smokes", wo.test, INK_SOFT]);
      // the numbers line up right of the longest label
      const numRight = rx + Math.max(...rows.map(([label]) => f.bold.widthOfTextAtSize(label, 10))) + 12 + f.black.widthOfTextAtSize("100%", 17);
      for (const [label, v, color] of rows) {
        if (!dry) {
          T.text(label, rx, ry + 4, 10, f.bold, color);
          const sv = `${Math.round(v * 100)}%`;
          T.text(sv, numRight - f.black.widthOfTextAtSize(sv, 17), ry, 17, f.black, color);
        }
        ry += 21;
      }
      const most = wo && smokesDoMost(sr.original.test ?? 0, sr.best.test ?? 0, wo.test);
      const note = `On their latest ${sr.split.testCount} rounds, which the search didn't use${most ? ". Most of the gain comes from the smokes." : ""}`;
      ry = dry ? ry + wrap(note, f.reg, 7.5, rw).length * 7.5 * 1.3 : T.para(note, rx, ry, 7.5, f.reg, rw, INK_SOFT, 1.3);
      ry += 5;
      const orig = lab.search.original!;
      const changes = describeChange(map, orig, lab.search.originalXY!, sr.best.route, sr.best.xy!, sr.best.smokes).slice(0, 4);
      for (const c of changes) {
        put(() => page.drawRectangle({ x: rx, y: H - ry - 7.5, width: 4, height: 4, color: GOLD }));
        ry = dry ? ry + wrap(c, f.bold, 9, rw - 10).length * 9 * 1.32 : T.para(c, rx + 10, ry, 9, f.bold, rw - 10);
      }
      if (!dry) reportLayout.compare = { x: rx - 4, y: compareTop - 4, w: rw + 8, h: ry - compareTop + 8 };
    }
    return ry;
  };
  let examples = 2;
  while (examples > 0 && right(examples, true) > chartTop - 10) examples--;
  right(examples, false);

  // ---- rounds where you're still unseen, along the route (one line per plan)
  const ct = chartTop;
  const chartTitle = team5 ? "Rounds where each player is still unseen, on average" : "Rounds where you're still unseen";
  sh.text(chartTitle, M, ct, 10, f.bold, INK_SOFT);
  sh.text("Rounds that end before the site drop out too.", M + f.bold.widthOfTextAtSize(chartTitle, 10) + 8, ct + 1.5, 7.5, f.reg, INK_SOFT);
  const gx = M + 26;
  const gw = W - M - gx - 62;
  const gTop = ct + 22;
  const gH = chartH - 44;
  const gBase = gTop + gH;
  page.drawLine({ start: { x: gx, y: H - gBase }, end: { x: gx + gw, y: H - gBase }, thickness: 0.7, color: INK });
  page.drawLine({ start: { x: gx, y: H - gTop }, end: { x: gx + gw, y: H - gTop }, thickness: 0.4, color: INK_SOFT, opacity: 0.35, dashArray: [2, 2] });
  const nStr = String(N);
  sh.text(nStr, gx - 6 - f.reg.widthOfTextAtSize(nStr, 7.5), gTop - 3.5, 7.5, f.reg, INK_SOFT);
  sh.text("0", gx - 6 - f.reg.widthOfTextAtSize("0", 7.5), gBase - 3.5, 7.5, f.reg, INK_SOFT);
  sh.text("Start", gx, gBase + 5, 7.5, f.reg, INK_SOFT);
  sh.text("Site", gx + gw - f.reg.widthOfTextAtSize("Site", 7.5), gBase + 5, 7.5, f.reg, INK_SOFT);
  // rounds still unseen and still recorded: a round drops out where they spot you, or where it
  // ends or loses track before the site, so the line ends at the Lab's "reached the site unseen"
  const dropAt = (res: RoundResult, pl: Plan): number | null => {
    const k = res.outcome === "crash" ? res.step : res.outcome === "short" ? (res.censor ?? -1) : -1;
    if (k < 0) return null;
    return pl.dist[Math.min(pl.dist.length - 1, k)] / Math.max(1, pl.length);
  };
  const curve = (results: RoundResult[], plans: Plan[]) => {
    const ds: number[] = [];
    results.forEach((res, r) => {
      if (!lab.incl[r]) return;
      const d = dropAt(res, plans[Math.max(0, res.route)] ?? plans[0]);
      if (d !== null) ds.push(d);
    });
    ds.sort((a, b) => a - b);
    const pts: [number, number][] = [[gx, gTop]];
    let left = N;
    for (const d of ds) {
      const x = gx + Math.min(1, d) * gw;
      pts.push([x, gBase - (left / Math.max(1, N)) * gH]);
      left--;
      pts.push([x, gBase - (left / Math.max(1, N)) * gH]);
    }
    pts.push([gx + gw, gBase - (left / Math.max(1, N)) * gH]);
    return { pts, left };
  };
  // with several players: each player's own count of rounds still unseen, averaged (like the headline)
  const teamCurve = () => {
    const P = lab.plans.length;
    const ds: number[] = [];
    for (const pl of lab.plans) {
      const { results } = simulate(map, team, lab.incl, [pl.sim], lab.smokes, undefined, lab.traps);
      results.forEach((res, r) => {
        if (!lab.incl[r]) return;
        const d = dropAt(res, pl);
        if (d !== null) ds.push(d);
      });
    }
    ds.sort((a, b) => a - b);
    const pts: [number, number][] = [[gx, gTop]];
    let left = N;
    for (const d of ds) {
      const x = gx + Math.min(1, d) * gw;
      pts.push([x, gBase - (left / Math.max(1, N)) * gH]);
      left -= 1 / P;
      pts.push([x, gBase - (left / Math.max(1, N)) * gH]);
    }
    pts.push([gx + gw, gBase - (left / Math.max(1, N)) * gH]);
    return { pts, left: Math.round(left) };
  };
  const mine = team5 ? teamCurve() : curve(lab.results, lab.plans);
  let legendX = W - M;
  const legend = (label: string, color: typeof INK, dashed: boolean) => {
    const lw = f.bold.widthOfTextAtSize(label, 8);
    legendX -= lw;
    sh.text(label, legendX, ct + 1, 8, f.bold, color);
    page.drawLine({ start: { x: legendX - 22, y: H - ct - 5 }, end: { x: legendX - 6, y: H - ct - 5 }, thickness: 2, color, dashArray: dashed ? [3, 2] : undefined });
    legendX -= 36;
  };
  if (other) {
    const o = curve(other.results, [other.plan]);
    page.drawSvgPath(linePath(o.pts), { x: 0, y: H, borderColor: other.label === "Improved" ? GOLD : INK, borderWidth: 1.6, borderDashArray: [3, 2] });
    legend(other.label, other.label === "Improved" ? GOLD : INK, true);
    legend(improved ? "Improved" : "Original", improved ? GOLD : INK, false);
  }
  page.drawSvgPath(linePath(mine.pts), { x: 0, y: H, borderColor: improved ? GOLD : INK, borderWidth: 2 });
  // how many reach the site unseen, at the end of each line
  const ends: [number, number, typeof INK][] = [[mine.left, mine.pts[mine.pts.length - 1][1], improved ? GOLD : INK]];
  if (other) {
    const o = curve(other.results, [other.plan]);
    ends.push([o.left, o.pts[o.pts.length - 1][1], other.label === "Improved" ? GOLD : INK]);
  }
  ends.sort((a2, b2) => a2[1] - b2[1]);
  let lastEnd = -Infinity;
  for (const [n, yy, color] of ends) {
    const t2 = `${n} unseen`;
    const top = Math.max(yy - 4, lastEnd + 10);
    sh.text(t2, gx + gw + 6, top, 7.5, f.bold, color);
    lastEnd = top;
  }
  for (const s of spots) {
    const pl = lab.plans[0];
    const kk = Math.min(pl.timed.steps - 1, Math.round(s.t / STEP));
    const d = lab.plans.length > 1 ? 0 : pl.dist[kk] / Math.max(1, pl.length);
    if (lab.plans.length > 1) continue;
    const x = gx + d * gw;
    const yy = gBase - 13;
    if (!sh.free(x - 5.5, yy, 11, 11, 0.5)) continue;
    page.drawRectangle({ x: x - 5.5, y: H - yy - 11, width: 11, height: 11, color: CRASH });
    page.drawText(String(s.rank), { x: x - 2.4, y: H - yy - 8.5, size: 8, font: f.black, color: rgb(1, 1, 1) });
    sh.reserve(x - 5.5, yy, 11, 11, `chart ${s.rank}`);
  }

  // ---- footer: one line on the sample, then the credits
  page.drawRectangle({ x: M, y: H - footTop, width: CW, height: 0.6, color: INK_SOFT, opacity: 0.45 });
  const which = lab.evalSet === "unseen" && lab.search.result ? `${poss(teamName)} latest ${N} rounds, which the search never used` : `${N} real rounds`;
  const sample = `Based on ${which}, from ${games} game${games === 1 ? "" : "s"}${span ? `, ${span}` : ""}${filters.length ? ` (${filters.join(", ")})` : ""}. Recorded defenders can't react, so each round stops at the first sighting.${lab.smokes.length || other?.smokes.length ? " Smokes are modeled." : ""}`;
  const fy = sh.para(sample, M, footTop + 9, 8.5, f.reg, CW, INK);
  const credit = "Match data provided by GRID. Not endorsed by Riot Games, Cloud9 or JetBrains.";
  const lastLine = Math.max(fy + 6, H - 30);
  sh.text(credit, M, lastLine, 7, f.reg, INK_SOFT);
  const fw = f.reg.widthOfTextAtSize(fileNo, 7);
  const cwid = f.reg.widthOfTextAtSize(credit, 7);
  sh.text(fileNo, W - M - fw, M + cwid + 12 > W - M - fw ? lastLine + 10 : lastLine, 7, f.reg, INK_SOFT);

  const bytes = await doc.save();
  return { bytes, boxes: sh.boxes, problems: overlaps(sh.boxes.filter((b2) => !b2.s.startsWith("site ") && b2.s !== "smoke")) };
}

/** The report fonts: Archivo in four weights, subset into the PDF. */
export async function embedFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const load = (u: string) => fetch(u).then((r) => r.arrayBuffer());
  const [b, xb, bo, re] = await Promise.all([load(blackUrl), load(xboldUrl), load(boldUrl), load(regUrl)]);
  return {
    black: await doc.embedFont(b, { subset: true }),
    xbold: await doc.embedFont(xb, { subset: true }),
    bold: await doc.embedFont(bo, { subset: true }),
    reg: await doc.embedFont(re, { subset: true }),
  };
}

function siteOf(map: MapData, p: Plan): string {
  const xy = p.path.xy;
  const x = xy[xy.length - 2];
  const yv = xy[xy.length - 1];
  let best = map.sites[0];
  let bd = Infinity;
  for (const s of map.sites) {
    const d = (s.center[0] - x) ** 2 + (s.center[1] - yv) ** 2;
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best.letter;
}

export async function crashReport(lab: LabStore): Promise<Blob> {
  const { bytes } = await buildReport(lab);
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

/** "VALORANT Masters - Masters Toronto" -> "Masters Toronto"; "VCT Americas - Stage 1 2025" -> "VCT Americas Stage 1 2025". */
export function eventName(e: string): string {
  const [a, b] = e.split(" - ");
  if (!b) return e;
  return b.startsWith(a.split(" ").slice(-1)[0]) ? b : `${a} ${b}`;
}

export function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** In the recorded demo, the report is shown on screen for a few seconds instead of downloaded. */
/** A block of the last report drawn, in points from the page's top left (for the demo's close-ups). */
export interface ReportBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const reportLayout: { head?: ReportBox; map?: ReportBox; compare?: ReportBox } = {};

/**
 * ?demo=1 only: show the report instead of downloading it. The whole page first, then close-ups
 * of `views` (the headline, the map, the before and after), each readable in a video.
 */
export function showForDemo(blob: Blob, ms = 9000, views: ReportBox[] = []): boolean {
  if (!new URLSearchParams(window.location.search).has("demo")) return false;
  const url = URL.createObjectURL(blob);
  const box = document.createElement("div");
  box.className = "demo-pdf";
  document.body.appendChild(box);
  const show = (hash: string, zoomed: boolean) => {
    const frame = document.createElement("iframe");
    frame.src = `${url}#toolbar=0&navpanes=0&${hash}`;
    frame.title = "Report";
    frame.className = zoomed ? "zoomed" : "";
    box.appendChild(frame);
    // the old view stays under the new one until it has drawn, so nothing flashes
    window.setTimeout(() => {
      while (box.children.length > 1) box.firstElementChild!.remove();
    }, 900);
  };
  show("view=FitV", false);
  const step = ms / (views.length + 1);
  views.forEach((v, i) =>
    window.setTimeout(() => {
      const W = Math.min(1240, window.innerWidth * 0.92);
      const H = (window.innerHeight - 64) * 0.86;
      // Chrome's viewer: at 100% a point is 4/3 px, and left and top are in those px from the page's top left
      const pad = 10;
      const z = Math.floor(Math.min(W / ((v.w + 2 * pad) * (4 / 3)), H / ((v.h + 2 * pad) * (4 / 3))) * 100);
      const at = (pt: number) => Math.max(0, Math.round((pt - pad) * (4 / 3)));
      show(`zoom=${Math.min(400, z)},${at(v.x)},${at(v.y)}`, true);
    }, step * (i + 1)),
  );
  window.setTimeout(() => {
    box.remove();
    URL.revokeObjectURL(url);
  }, ms);
  return true;
}

export async function downloadReport(lab: LabStore) {
  const blob = await crashReport(lab);
  const L = reportLayout;
  if (showForDemo(blob, 10500, [L.head, L.map, L.compare].filter((b): b is ReportBox => !!b))) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `crash-report-${lab.mapName}-${lab.teamId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
