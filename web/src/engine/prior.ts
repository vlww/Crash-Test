import type { RoundMeta } from "./types";

/**
 * Rounds a Black Box replay may use: the opponent's rounds from strictly earlier dates,
 * never from the same series. Anything on or after the match date is excluded.
 */
export function priorMask(rounds: Pick<RoundMeta, "date" | "series">[], matchDate: string, matchSeries: string): Uint8Array {
  const out = new Uint8Array(rounds.length);
  const day = matchDate.slice(0, 10);
  rounds.forEach((m, i) => {
    if (m.series !== matchSeries && m.date.slice(0, 10) < day) out[i] = 1;
  });
  return out;
}
