import fontkit from "@pdf-lib/fontkit";
import { degrees, PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import blackUrl from "../assets/pdf-fonts/Archivo-ExpandedBlack.ttf?url";
import boldUrl from "../assets/pdf-fonts/Archivo-Bold.ttf?url";
import regUrl from "../assets/pdf-fonts/Archivo-Regular.ttf?url";
import xboldUrl from "../assets/pdf-fonts/Archivo-ExpandedBold.ttf?url";
import { STEP } from "../engine/route";
import type { MapData } from "../engine/types";
import { classifyRings } from "../render/island";
import { dangerSpots, defenderPos, nearestCallout } from "../lab/danger";
import { describeChange } from "../lab/describe";
import type { LabStore } from "../lab/store";

const INK = rgb(11 / 255, 31 / 255, 77 / 255);
const INK_SOFT = rgb(0.34, 0.4, 0.53);
const PAPER = rgb(251 / 255, 248 / 255, 241 / 255);
const SKY = rgb(46 / 255, 155 / 255, 1);
const CRASH = rgb(1, 75 / 255, 43 / 255);
const ORANGE = rgb(1, 106 / 255, 31 / 255);

/** The Crash Test mark, dark version (src/assets/brand/crash-test-mark-dark.svg), centred at (cx, top+size/2). */
function drawMark(page: PDFPage, cx: number, cyTop: number, size: number) {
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
const BLOCK = rgb(0.79, 0.85, 0.93);
const GOLD = rgb(1, 176 / 255, 32 / 255);
const W = 595.28;
const H = 841.89;
const M = 36;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtT = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

interface Fonts {
  black: PDFFont;
  xbold: PDFFont;
  bold: PDFFont;
  reg: PDFFont;
}

function text(page: PDFPage, s: string, x: number, yTop: number, size: number, font: PDFFont, color = INK) {
  page.drawText(s, { x, y: H - yTop - size * 0.78, size, font, color });
}

/** Wrap text to a width; returns the lines. */
function wrap(s: string, font: PDFFont, size: number, width: number): string[] {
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
  return lines;
}

function para(page: PDFPage, s: string, x: number, yTop: number, size: number, font: PDFFont, width: number, color = INK, lead = 1.35): number {
  const lines = wrap(s, font, size, width);
  lines.forEach((l, i) => text(page, l, x, yTop + i * size * lead, size, font, color));
  return yTop + lines.length * size * lead;
}

/** Maps world cm into a rectangle on the page (top-left based, y down). */
function projector(map: MapData, box: { x: number; y: number; w: number; h: number }) {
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
  return (x: number, y: number): [number, number] => [ox + (y * t.xMultiplier + t.xScalarToAdd) * s, oy + (x * t.yMultiplier + t.yScalarToAdd) * s];
}

function ringPath(pts: [number, number][]): string {
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + " Z";
}

export async function crashReport(lab: LabStore): Promise<Blob> {
  const map = lab.map!;
  const team = lab.team!;
  const teamInfo = map.teams.find((t) => t.id === lab.teamId)!;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const load = (u: string) => fetch(u).then((r) => r.arrayBuffer());
  const [b, xb, bo, re] = await Promise.all([load(blackUrl), load(xboldUrl), load(boldUrl), load(regUrl)]);
  const f: Fonts = {
    black: await doc.embedFont(b, { subset: true }),
    xbold: await doc.embedFont(xb, { subset: true }),
    bold: await doc.embedFont(bo, { subset: true }),
    reg: await doc.embedFont(re, { subset: true }),
  };
  doc.setTitle(`Crash Report: ${teamInfo.name} on ${cap(map.map)}`);
  doc.setProducer("Crash Test");
  doc.setCreator("Crash Test");
  const page = doc.addPage([W, H]);
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });

  const team5 = lab.plans.length > 1 && lab.teamStats;
  const rate = team5 ? lab.teamStats!.rate : (lab.progress?.share ?? 0);
  const good = rate >= 0.5;
  const preset = lab.routeTitle;
  const today = new Date();
  const ymd = `${String(today.getFullYear()).slice(2)}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}`;
  const fileNo = `CT-${map.map.slice(0, 3).toUpperCase()}-${lab.teamId.padStart(5, "0")}-${ymd}`;

  // header band
  page.drawRectangle({ x: 0, y: H - 66, width: W, height: 2, color: SKY });
  drawMark(page, M + 13, 32, 30);
  text(page, "CRASH TEST", M + 34, 24, 17, f.black, INK);
  text(page, "Crash report", W - M - f.bold.widthOfTextAtSize("Crash report", 9), 21, 9, f.bold, INK_SOFT);
  text(page, `File ${fileNo}`, W - M - f.reg.widthOfTextAtSize(`File ${fileNo}`, 9), 34, 9, f.reg, INK_SOFT);

  // title
  let y = 84;
  text(page, `${preset}`, M, y, 20, f.xbold);
  y += 26;
  text(page, `Attacking ${teamInfo.name} on ${cap(map.map)}, ${today.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`, M, y, 10.5, f.reg, INK_SOFT);
  y += 26;

  // big altitude
  const big = String(Math.round(rate * 100));
  text(page, big, M - 4, y, 112, f.black);
  const bw = f.black.widthOfTextAtSize(big, 112);
  text(page, "%", M + bw, y + 8, 40, f.black);
  const sline = team5
    ? `On average each player gets ${Math.round(rate * 100)}% of the way unseen`
    : `of the way, on average, before they spot you`;
  text(page, sline, M + bw + 46, y + 44, 13, f.bold);
  para(page, `Each round is one ${teamInfo.name} really defended on ${cap(map.map)} (${fmtDate(teamInfo.first)} to ${fmtDate(teamInfo.last)}). It stops the moment one of their players could have seen you.`, M + bw + 46, y + 62, 9, f.reg, 250, INK_SOFT);

  // stamp
  const stamp = good ? "CLEARED FOR TAKEOFF" : "GROUNDED";
  const sc = good ? SKY : CRASH;
  const sw = f.black.widthOfTextAtSize(stamp, good ? 14 : 20) + 24;
  const sx = W - M - sw - 14;
  const sy = H - 132;
  page.drawRectangle({ x: sx, y: sy, width: sw, height: 40, borderColor: sc, borderWidth: 2.5, rotate: degrees(-7) });
  page.drawRectangle({ x: sx + 4, y: sy + 4, width: sw - 8, height: 32, borderColor: sc, borderWidth: 1, rotate: degrees(-7) });
  page.drawText(stamp, { x: sx + 12 + (good ? 0 : 2), y: sy + 13, size: good ? 14 : 20, font: f.black, color: sc, rotate: degrees(-7) });
  y += 124;

  // map
  const mapBox = { x: M, y, w: 300, h: 330 };
  const P = projector(map, { x: mapBox.x + 6, y: mapBox.y + 6, w: mapBox.w - 12, h: mapBox.h - 12 });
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
    const [cx, cy] = P(s.center[0], s.center[1]);
    page.drawText(s.letter, { x: cx - 6, y: H - cy - 7, size: 18, font: f.black, color: CRASH, opacity: 0.85 });
  }
  for (const c of map.callouts) {
    if (c.region === "Site") continue;
    const [cx, cy] = P(c.x, c.y);
    const label = c.super === "Attacker Side" ? "Attacker spawn" : c.super === "Defender Side" ? "Defender spawn" : c.region;
    const w = f.reg.widthOfTextAtSize(label, 5.5);
    page.drawText(label, { x: cx - w / 2, y: H - cy - 2, size: 5.5, font: f.reg, color: INK_SOFT });
  }
  // crash marks
  lab.results.forEach((res, r) => {
    if (!lab.incl[r] || res.outcome !== "crash") return;
    const plan = lab.plans[Math.max(0, res.route)];
    const k = Math.min(plan.timed.steps - 1, res.step);
    const [cx, cy] = P(plan.timed.pos[2 * k], plan.timed.pos[2 * k + 1]);
    const j = ((r * 7919) % 7) - 3;
    const i2 = ((r * 104729) % 7) - 3;
    page.drawCircle({ x: cx + j * 0.6, y: H - cy + i2 * 0.6, size: 1.7, color: ORANGE, opacity: 0.8 });
  });
  // routes
  lab.plans.forEach((plan) => {
    const xy = plan.path.xy;
    const pts: [number, number][] = [];
    for (let k = 0; k < xy.length; k += 2) pts.push(P(xy[k], xy[k + 1]));
    const d = pts.map(([u, v], i) => `${i ? "L" : "M"}${u.toFixed(2)} ${v.toFixed(2)}`).join(" ");
    page.drawSvgPath(d, { x: 0, y: H, borderColor: rgb(1, 1, 1), borderWidth: 4.2, borderLineCap: 1 });
    page.drawSvgPath(d, { x: 0, y: H, borderColor: INK, borderWidth: 2, borderLineCap: 1 });
    const [sx0, sy0] = pts[0];
    page.drawCircle({ x: sx0, y: H - sy0, size: 3.2, color: INK });
    const [ex, ey] = pts[pts.length - 1];
    page.drawRectangle({ x: ex - 3, y: H - ey - 3, width: 6, height: 6, color: rgb(1, 1, 1), borderColor: INK, borderWidth: 1.2 });
  });
  if (lab.search.phase === "done" && lab.search.originalXY) {
    const xy = lab.search.originalXY;
    const d: string[] = [];
    for (let k = 0; k < xy.length; k += 2) {
      const [u, v] = P(xy[k], xy[k + 1]);
      d.push(`${k ? "L" : "M"}${u.toFixed(2)} ${v.toFixed(2)}`);
    }
    page.drawSvgPath(d.join(" "), { x: 0, y: H, borderColor: INK, borderWidth: 1.2, borderDashArray: [2, 3], borderOpacity: 0.6 });
  }
  const spots = dangerSpots(map, team, lab.plans, lab.results, lab.incl);
  for (const s of spots) {
    const [cx, cy] = P(s.x, s.y);
    page.drawRectangle({ x: cx + 5, y: H - cy + 3, width: 11, height: 11, color: CRASH });
    page.drawText(String(s.rank), { x: cx + 8, y: H - cy + 5.5, size: 8, font: f.black, color: rgb(1, 1, 1) });
  }
  text(page, "Orange dots: where a recorded round spotted you.", mapBox.x, mapBox.y + mapBox.h + 6, 7.5, f.reg, INK_SOFT);

  // three most dangerous moments
  const cx0 = M + 320;
  const cw = W - M - cx0;
  let ry = y;
  text(page, "Where they spot you most", cx0, ry, 10, f.bold, INK_SOFT);
  ry += 16;
  if (!spots.length) ry = para(page, "No place spotted you more than once.", cx0, ry, 10, f.reg, cw);
  for (const s of spots) {
    page.drawRectangle({ x: cx0, y: H - ry - 14, width: 14, height: 14, color: CRASH });
    text(page, String(s.rank), cx0 + 4, ry + 2.5, 10, f.black, rgb(1, 1, 1));
    text(page, `${s.at} at ${fmtT(s.t)}`, cx0 + 22, ry, 12, f.bold);
    ry += 17;
    ry = para(page, `Spotted there in ${s.rounds.length} of ${lab.progress?.rounds ?? lab.score.tested} rounds, mostly by a player at ${s.from}.`, cx0 + 22, ry, 9.5, f.reg, cw - 22);
    // evidence: two real rounds
    const at = (r: number) => {
      const res = lab.results[r];
      const p = defenderPos(map, team, r, res.defender, res.step * STEP);
      return p ? nearestCallout(map, p[0], p[1]).name : "";
    };
    const picks = [...s.rounds.filter((r) => at(r) === s.from), ...s.rounds.filter((r) => at(r) !== s.from)].slice(0, 2);
    const ex = picks.map((r) => {
      const m = team.rounds[r];
      const res = lab.results[r];
      const d = m.players[res.defender];
      const p = defenderPos(map, team, r, res.defender, res.step * STEP);
      const where = p ? nearestCallout(map, p[0], p[1]).name : "";
      return `${eventName(m.event)}, ${fmtDate(m.date)}, round ${m.n}: ${d?.name ?? "a defender"} (${cap(d?.agent ?? "")}) at ${where}`;
    });
    for (const e of ex) ry = para(page, e, cx0 + 22, ry + 1, 7.5, f.reg, cw - 22, INK_SOFT, 1.3);
    ry += 10;
  }

  // original vs improved
  ry += 4;
  text(page, "Your route and the better one", cx0, ry, 10, f.bold, INK_SOFT);
  ry += 16;
  const sr = lab.search.result;
  if (lab.search.phase === "done" && sr && lab.search.original && lab.search.originalXY && (sr.best.test ?? 0) > (sr.original.test ?? 0) + 0.02) {
    const rows: [string, number | undefined, number | undefined][] = [
      ["Your route", sr.original.test, sr.original.testTested],
      ["Better route", sr.best.test, sr.best.testTested],
    ];
    for (const [label, v, n] of rows) {
      text(page, label, cx0, ry + 4, 10, f.bold, label === "Better route" ? rgb(0.72, 0.43, 0) : INK);
      const s = v === undefined ? "–" : pct(v);
      text(page, s, cx0 + 120 - f.black.widthOfTextAtSize(s, 18), ry, 18, f.black, label === "Better route" ? rgb(0.85, 0.51, 0) : INK);
      text(page, "of the way", cx0 + 128, ry + 5, 8, f.reg, INK_SOFT);
      void n;
      ry += 24;
    }
    const changes = describeChange(map, lab.search.original, lab.search.originalXY!, sr.best.route, sr.best.xy!);
    for (const c of changes) {
      page.drawRectangle({ x: cx0, y: H - ry - 8, width: 4, height: 4, color: ORANGE });
      ry = para(page, c, cx0 + 10, ry, 9.5, f.bold, cw - 10);
    }
    ry = para(page, `Against ${teamInfo.name}'s latest ${sr.split.testCount} rounds, which the search didn't use. It tried ${sr.evaluated} routes on their ${sr.split.trainCount} older rounds.`, cx0, ry + 4, 7.5, f.reg, cw, INK_SOFT);
  } else {
    ry = para(page, lab.search.phase === "done" ? "Improve this attack found no better route on their latest rounds." : "Run Improve this attack in the Lab to add a better route.", cx0, ry, 9, f.reg, cw, INK_SOFT);
  }

  // altimeter strip along the right edge
  const ax = W - 14;
  const aTop = 90;
  const aBot = H - 70;
  page.drawLine({ start: { x: ax, y: H - aTop }, end: { x: ax, y: H - aBot }, thickness: 0.8, color: INK_SOFT });
  for (let i = 0; i <= 10; i++) {
    const yy = H - (aBot - (aBot - aTop) * (i / 10));
    page.drawLine({ start: { x: ax - (i % 5 ? 3 : 6), y: yy }, end: { x: ax, y: yy }, thickness: 0.6, color: INK_SOFT });
  }
  const my = H - (aBot - (aBot - aTop) * rate);
  page.drawSvgPath(`M0 0 L-8 -4 L-8 4 Z`, { x: ax - 1, y: my, color: INK });
  if (lab.ceiling !== null) {
    const cy = H - (aBot - (aBot - aTop) * lab.ceiling);
    page.drawLine({ start: { x: ax - 30, y: cy }, end: { x: ax, y: cy }, thickness: 0.8, color: GOLD, dashArray: [2, 2] });
  }

  // sample and limits
  let ly = Math.max(ry + 18, mapBox.y + mapBox.h + 150);
  page.drawLine({ start: { x: M, y: H - ly + 8 }, end: { x: W - M - 20, y: H - ly + 8 }, thickness: 0.6, color: INK_SOFT, opacity: 0.4 });
  text(page, "Sample and limits", M, ly + 4, 10, f.bold, INK_SOFT);
  ly += 20;
  const filters = [lab.filters.recentOnly && "last 6 months only", lab.filters.operatorOnly && "only rounds with an Operator", lab.filters.subset && lab.filters.subset.label, lab.filters.before && lab.filters.before.label].filter(Boolean).join(", ");
  const limits = [
    `${lab.progress?.rounds ?? lab.score.tested} rounds${filters ? ` (${filters})` : ""} from ${teamInfo.games} maps. Rounds that ended early count up to where they ended.${lab.score.tested < 30 ? " Small sample: treat this as a hint." : ""}`,
    "Recorded defenders can't react to you, so each round stops at the first sighting. It measures how far you get before they spot you, not whether you win.",
    `Sightlines were learned from ${map.sight.shots.toLocaleString()} real shots and kills on ${cap(map.map)}, no map file was used. A defender counts as known only within 4 s of a recorded position.${lab.smokes.length ? " Smokes are modelled: the recorded defenders never saw them." : ""}`,
  ];
  const colW = (W - 2 * M - 40) / 3;
  limits.forEach((l, i) => para(page, l, M + i * (colW + 20), ly, 8, f.reg, colW, INK));
  // when rounds crash: one bar per second
  const ty = mapBox.y + mapBox.h + 26;
  text(page, "Where along the route", M, ty, 10, f.bold, INK_SOFT);
  const tw = mapBox.w;
  const base = ty + 62;
  const plan0 = lab.plan!;
  const nb = 40;
  const bins = new Array(nb).fill(0);
  lab.results.forEach((res, r) => {
    if (!lab.incl[r] || res.outcome !== "crash") return;
    const pl = lab.plans[Math.max(0, res.route)];
    const d = pl.dist[Math.min(pl.dist.length - 1, res.step)] / Math.max(1, pl.length);
    bins[Math.min(nb - 1, Math.floor(d * nb))]++;
  });
  const bmax = Math.max(1, ...bins);
  bins.forEach((n, i) => {
    if (!n) return;
    page.drawRectangle({ x: M + (i / nb) * tw, y: H - base, width: Math.max(1, tw / nb - 1.2), height: (n / bmax) * 46, color: ORANGE });
  });
  page.drawLine({ start: { x: M, y: H - base }, end: { x: M + tw, y: H - base }, thickness: 0.7, color: INK });
  text(page, "Start", M, base + 5, 7, f.reg, INK_SOFT);
  text(page, "Site", M + tw - f.reg.widthOfTextAtSize("Site", 7), base + 5, 7, f.reg, INK_SOFT);
  if (lab.progress) {
    const x = M + lab.progress.share * tw;
    page.drawLine({ start: { x, y: H - base + 52 }, end: { x, y: H - base - 4 }, thickness: 1.2, color: INK });
  }
  para(page, `Each bar counts the rounds that spotted you at that point. The line marks how far you get on average.`, M, base + 18, 7, f.reg, tw, INK_SOFT);
  void plan0;

  text(page, "Match data provided by GRID. Not endorsed by Riot Games, Cloud9 or JetBrains.", M, H - 34, 7, f.reg, INK_SOFT);
  text(page, fileNo, W - M - 20 - f.reg.widthOfTextAtSize(fileNo, 7), H - 34, 7, f.reg, INK_SOFT);

  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

/** "VALORANT Masters - Masters Toronto" -> "Masters Toronto"; "VCT Americas - Stage 1 2025" -> "VCT Americas Stage 1 2025". */
export function eventName(e: string): string {
  const [a, b] = e.split(" - ");
  if (!b) return e;
  return b.startsWith(a.split(" ").slice(-1)[0]) ? b : `${a} ${b}`;
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export async function downloadReport(lab: LabStore) {
  const blob = await crashReport(lab);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `crash-report-${lab.mapName}-${lab.teamId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
