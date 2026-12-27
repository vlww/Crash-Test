import type { RoundResult } from "./types";

/**
 * "How far do you get before they spot you?"
 *
 * Each recorded round gives one observation along the route, measured in distance (not time, so
 * standing still can't help):
 *   spotted   at distance d   -> an event at d
 *   ended / lost track at d   -> censored at d: we only know they hadn't spotted you up to there
 *   reached the end unseen    -> censored at the route length L
 *
 * The Kaplan–Meier estimate S(d) is the chance of still being unseen after covering d. The score is
 * the restricted mean: the area under S from 0 to L, divided by L, i.e. the average share of the
 * route covered before being spotted.
 *
 * Where only a few rounds are still being followed (fewer than MIN_AT_RISK), the curve is set to
 * zero. Thin tails made of a handful of surviving rounds can't inflate the score, so a plan can't
 * win by waiting until most rounds end.
 */

export interface Obs {
  d: number; // distance in cm
  event: boolean; // true = spotted here
}

export interface Curve {
  /** distances where S drops or the curve is cut, ascending */
  d: Float64Array;
  /** S just after each distance */
  s: Float64Array;
  /** rounds still followed just before each distance */
  atRisk: Int32Array;
  /** distance where the curve is cut for lack of rounds (L if never) */
  horizon: number;
}

export function minAtRisk(n: number): number {
  return Math.max(5, Math.ceil(n * 0.15));
}

export function kaplanMeier(obs: Obs[], L: number, floor = minAtRisk(obs.length)): Curve {
  const sorted = [...obs].sort((a, b) => a.d - b.d || (a.event === b.event ? 0 : a.event ? -1 : 1));
  const ds: number[] = [];
  const ss: number[] = [];
  const rs: number[] = [];
  let atRisk = sorted.length;
  let s = 1;
  let horizon = L;
  let i = 0;
  while (i < sorted.length) {
    const d = sorted[i].d;
    if (d >= L) break;
    if (atRisk < floor) {
      horizon = 0;
      break;
    }
    let events = 0;
    let removed = 0;
    while (i < sorted.length && sorted[i].d === d) {
      if (sorted[i].event) events++;
      removed++;
      i++;
    }
    if (events) {
      s *= 1 - events / atRisk;
      ds.push(d);
      ss.push(s);
      rs.push(atRisk);
    }
    atRisk -= removed;
    if (atRisk < floor) {
      // too few rounds left to say anything past here
      horizon = d;
      break;
    }
  }
  return { d: Float64Array.from(ds), s: Float64Array.from(ss), atRisk: Int32Array.from(rs), horizon };
}

/** S(d): chance of still being unseen after distance d (zero beyond the horizon). */
export function survival(c: Curve, d: number): number {
  if (d > c.horizon) return 0;
  let s = 1;
  for (let k = 0; k < c.d.length && c.d[k] <= d; k++) s = c.s[k];
  return s;
}

/** Average share of the route covered before being spotted (restricted mean / L), 0..1. */
export function restrictedMean(c: Curve, L: number): number {
  if (L <= 0) return 0;
  let area = 0;
  let prevD = 0;
  let s = 1;
  const end = Math.min(L, c.horizon);
  for (let k = 0; k < c.d.length && c.d[k] < end; k++) {
    area += s * (c.d[k] - prevD);
    prevD = c.d[k];
    s = c.s[k];
  }
  area += s * Math.max(0, end - prevD);
  return area / L;
}

/** Cumulative distance along a timed route, one value per step. */
export function distances(pos: Float32Array, steps: number): Float64Array {
  const out = new Float64Array(steps);
  for (let k = 1; k < steps; k++) {
    out[k] = out[k - 1] + Math.hypot(pos[2 * k] - pos[2 * k - 2], pos[2 * k + 1] - pos[2 * k - 1]);
  }
  return out;
}

export interface Progress {
  /** average share of the route covered before being spotted, 0..1 (the headline) */
  share: number;
  curve: Curve;
  length: number;
  spotted: number;
  reached: number; // reached the end unseen
  censored: number; // ended or lost track before the end
  rounds: number;
}

/**
 * Score one plan from per-round results. `dist` is the cumulative distance of the plan that matters
 * for each result (the plan that was spotted, or the longest plan for censored rounds).
 */
export function progressOf(results: RoundResult[], include: Uint8Array, dist: Float64Array, length: number): Progress {
  const obs: Obs[] = [];
  let spotted = 0;
  let reached = 0;
  let censored = 0;
  const last = dist.length - 1;
  for (let r = 0; r < results.length; r++) {
    if (!include[r]) continue;
    const res = results[r];
    if (res.outcome === "crash") {
      obs.push({ d: dist[Math.min(last, res.step)], event: true });
      spotted++;
    } else if (res.outcome === "short") {
      obs.push({ d: dist[Math.min(last, Math.max(0, res.censor ?? 0))], event: false });
      censored++;
    } else {
      obs.push({ d: length, event: false });
      reached++;
    }
  }
  const curve = kaplanMeier(obs, length);
  return { share: restrictedMean(curve, length), curve, length, spotted, reached, censored, rounds: obs.length };
}
