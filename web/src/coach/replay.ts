import { markAt } from "../engine/route";
import type { MapData, TeamData } from "../engine/types";
import type { View } from "../render/view";
import type { Cast } from "./model";

/** One real round replayed on our map: the team's five players, their opponents, utility and kills. */
export interface Replay {
  team: TeamData;
  /** round index in the team file */
  r: number;
  /** players 0-4 are the defenders in the file, 5-9 the attackers: which five are the scouted team */
  ours: 0 | 5;
  casts: Cast[];
  /** the moment to watch, seconds from the round start */
  moment: number;
  end: number;
}

export const OURS = "#FF6A1F";
export const THEIRS = "rgba(11, 31, 75, 0.55)";

function pos(map: MapData, team: TeamData, r: number, p: number, t: number): [number, number] | null {
  const n = team.n;
  const f = Math.max(0, t / team.step);
  const s = Math.min(n - 1, Math.floor(f));
  const s2 = Math.min(n - 1, s + 1);
  const i = ((r * 10 + p) * n + s) * 2;
  const j = ((r * 10 + p) * n + s2) * 2;
  const bad = (v: number) => v === map.track.unknown || v === map.track.dead;
  if (bad(team.tracks[i])) return null;
  const u = bad(team.tracks[j]) ? 0 : f - s;
  const x = team.tracks[i] + (team.tracks[j] - team.tracks[i]) * u;
  const y = team.tracks[i + 1] + (team.tracks[j + 1] - team.tracks[i + 1]) * u;
  return [map.grid.x0 + x * 10, map.grid.y0 + y * 10];
}

export function drawReplay(
  ctx: CanvasRenderingContext2D,
  v: View,
  map: MapData,
  rp: Replay,
  t: number,
  z: number,
  glyph: (ctx: CanvasRenderingContext2D, cat: string, x: number, y: number, s: number, fill: string) => void,
  catColor: (c: string) => string,
) {
  const meta = rp.team.rounds[rp.r];
  // their utility so far, where the player stood
  for (const c of rp.casts) {
    if (c.t > t) continue;
    const [x, y] = v.toScreen(c.x, c.y);
    const fresh = t - Math.max(0, c.t) < 1.2;
    ctx.globalAlpha = fresh ? 1 : 0.75;
    ctx.beginPath();
    ctx.arc(x, y, (fresh ? 11 : 9) * z, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fill();
    glyph(ctx, c.cat, x, y, 4.5 * z, catColor(c.cat));
    ctx.globalAlpha = 1;
  }
  // kills in the last 4 seconds, drawn inside the island (a few are recorded off it: moved up to 4 m in, else left out)
  for (const k of meta.kills) {
    if (k[0] > t || t - k[0] > 4) continue;
    const at = markAt(map, k[5], k[6]);
    if (!at) continue;
    const [x, y] = v.toScreen(at[0], at[1]);
    const s = 5 * z;
    ctx.strokeStyle = "rgba(11, 31, 75, 0.85)";
    ctx.lineWidth = 2.2 * z;
    ctx.beginPath();
    ctx.moveTo(x - s, y - s);
    ctx.lineTo(x + s, y + s);
    ctx.moveTo(x + s, y - s);
    ctx.lineTo(x - s, y + s);
    ctx.stroke();
  }
  // players: theirs faint, ours bright
  for (let p = 0; p < 10; p++) {
    const mine = p >= rp.ours && p < rp.ours + 5;
    const q = pos(map, rp.team, rp.r, p, Math.max(0, t));
    if (!q) continue;
    const [x, y] = v.toScreen(q[0], q[1]);
    ctx.beginPath();
    ctx.arc(x, y, (mine ? 6.5 : 4.5) * z, 0, Math.PI * 2);
    ctx.fillStyle = mine ? OURS : THEIRS;
    ctx.fill();
    if (mine) {
      ctx.lineWidth = 2 * z;
      ctx.strokeStyle = "#FFFFFF";
      ctx.stroke();
      const name = meta.players[p]?.name;
      if (name) {
        ctx.font = `700 ${Math.round(10.5 * z)}px "Archivo Variable", sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(255,253,248,0.95)";
        ctx.lineWidth = 3;
        ctx.strokeText(name, x + 9 * z, y);
        ctx.fillStyle = "#9A3A06";
        ctx.fillText(name, x + 9 * z, y);
      }
    }
  }
  // the moment: a ring that pulses around it
  const dt = t - rp.moment;
  if (dt > -0.5 && dt < 3) {
    const c = rp.casts.find((q) => Math.abs(q.t - rp.moment) < 0.01);
    if (c) {
      const [x, y] = v.toScreen(c.x, c.y);
      ctx.beginPath();
      ctx.arc(x, y, (16 + Math.max(0, dt) * 6) * z, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 106, 31, ${Math.max(0, 1 - Math.max(0, dt) / 3)})`;
      ctx.lineWidth = 3 * z;
      ctx.stroke();
    }
  }
}

/** Where the replay's players and our players' names are at time t, so map labels under them can be hidden. */
export function replayTags(ctx: CanvasRenderingContext2D, v: View, map: MapData, rp: Replay, t: number, z: number): { x: number; y: number; w: number; h: number }[] {
  const meta = rp.team.rounds[rp.r];
  const out: { x: number; y: number; w: number; h: number }[] = [];
  ctx.font = `700 ${Math.round(10.5 * z)}px "Archivo Variable", sans-serif`;
  for (let p = 0; p < 10; p++) {
    const q = pos(map, rp.team, rp.r, p, Math.max(0, t));
    if (!q) continue;
    const [x, y] = v.toScreen(q[0], q[1]);
    const mine = p >= rp.ours && p < rp.ours + 5;
    const r = (mine ? 8.5 : 5.5) * z;
    out.push({ x, y, w: 2 * r, h: 2 * r });
    const name = mine ? meta.players[p]?.name : undefined;
    if (name) {
      const w = ctx.measureText(name).width + 4;
      out.push({ x: x + 9 * z + w / 2, y, w, h: 14 * z });
    }
  }
  return out;
}
