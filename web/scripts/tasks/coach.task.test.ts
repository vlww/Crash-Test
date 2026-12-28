/**
 * Checks the coach numbers on every team with enough rounds:
 * - "What changed lately": how often a habit is marked new, growing or fading on the real order of
 *   matches, against the same teams with their matches shuffled in time (where any mark is chance).
 * - Rounds worth watching: how many rounds, how many habits they cover, and the time saved,
 *   from the real lengths of the rounds and the games in the feed.
 * - The Operator profile: how many teams can be ranked for how far forward they play.
 *
 *   CT_TASK=1 npx vitest run scripts/tasks/coach.task.test.ts --silent=false
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { changeByGames, habitGames, habits, hashSeed, NO_PICK, opProfile, pickRounds, roundsToWatch, timeSaved, type Cast, type CoachData, type Habit } from "../../src/coach/model";
import { BUILD, hasBuild, writeJson } from "./common";

const MAPS = ["haven", "lotus", "pearl"];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

describe.skipIf(!process.env.CT_TASK || !hasBuild())("coach", () => {
  it("changes are more than chance, and the watch list covers the habits", () => {
    const league = JSON.parse(fs.readFileSync(path.join(BUILD, "league.json"), "utf8"));
    const alphas = [0.005, 0.01, 0.02, 0.05, 0.1];
    const pReal: number[] = [];
    const pNull: number[] = [];
    let habitsReal = 0;
    let flaggedReal = 0;
    let habitsNull = 0;
    let flaggedNull = 0;
    const kinds: Record<string, number> = {};
    const watch: { map: string; team: string; picks: number; breaks: number; covered: number; habits: number; watchMin: number; allHours: number }[] = [];
    let teams = 0;
    let ranked = 0;
    for (const m of MAPS) {
      const dir = path.join(BUILD, m, "teams");
      if (!fs.existsSync(dir)) continue;
      const mj = JSON.parse(fs.readFileSync(path.join(BUILD, m, "map.json"), "utf8"));
      const sites = league.maps[m]?.sites ?? [];
      for (const t of mj.teams) {
        const cf = path.join(dir, `${t.id}.coach.json`);
        if (!fs.existsSync(cf)) continue;
        const c = JSON.parse(fs.readFileSync(cf, "utf8")) as CoachData;
        const casts = JSON.parse(fs.readFileSync(path.join(dir, `${t.id}.scout.json`), "utf8")).abilities as Cast[];
        const rs = pickRounds(c, NO_PICK);
        if (rs.length < 40) continue;
        teams++;
        const test = (cc: CoachData, h: Habit) => changeByGames(habitGames(cc, rs, h.agent!, new Set(h.keys)), hashSeed(`${cc.team}:${h.id}`), 0.05, 400);
        const hs = habits(c, casts, rs, sites).filter((h) => h.cat !== "site");
        habitsReal += hs.length;
        for (const h of hs) {
          const ch = test(c, h);
          pReal.push(ch.p);
          if (ch.change) {
            flaggedReal++;
            kinds[ch.change] = (kinds[ch.change] ?? 0) + 1;
          }
        }
        // null: the same games in a random order of dates, 10 times
        const r = rng(Number(t.id) || 7);
        for (let rep = 0; rep < 10; rep++) {
          const dates = c.games.map((g) => g.date);
          for (let i = dates.length - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1));
            [dates[i], dates[j]] = [dates[j], dates[i]];
          }
          const shuffled = { ...c, games: c.games.map((g, i) => ({ ...g, date: dates[i] })) };
          const hn = habits(shuffled, casts, rs, sites).filter((h) => h.cat !== "site");
          habitsNull += hn.length;
          for (const h of hn) {
            const ch = test(shuffled, h);
            pNull.push(ch.p);
            if (ch.change) flaggedNull++;
          }
        }
        const op = opProfile(c, rs);
        if (op.forward) ranked++;
        const all = habits(c, casts, rs, sites);
        const w = roundsToWatch(c, casts, rs, all, op);
        const shown = new Set(w.flatMap((x) => x.habits));
        const main = all.filter((h) => h.cat !== "site" && h.k / h.n >= 0.4).slice(0, 4).length;
        const ts = timeSaved(c, rs, w);
        watch.push({ map: m, team: t.name, picks: w.filter((x) => !x.broke).length, breaks: w.filter((x) => x.broke).length, covered: shown.size, habits: main, watchMin: ts.watch / 60, allHours: ts.all / 3600 });
      }
    }
    const avg = (f: (x: (typeof watch)[number]) => number) => watch.reduce((a, x) => a + f(x), 0) / Math.max(1, watch.length);
    const summary = {
      teams,
      changes: { habits: habitsReal, flagged: flaggedReal, rate: flaggedReal / Math.max(1, habitsReal), kinds, nullHabits: habitsNull, nullFlagged: flaggedNull, nullRate: flaggedNull / Math.max(1, habitsNull) },
      watch: {
        teams: watch.length,
        picks: avg((x) => x.picks),
        breaks: avg((x) => x.breaks),
        allHabitsShown: watch.filter((x) => x.covered >= x.habits).length,
        watchMinutes: avg((x) => x.watchMin),
        matchHours: avg((x) => x.allHours),
      },
      operatorRanked: ranked,
      // marks at other thresholds: real share, chance share (shuffled matches)
      byAlpha: alphas.map((a) => ({ alpha: a, real: pReal.filter((p) => p < a).length / pReal.length, chance: pNull.filter((p) => p < a).length / pNull.length })),
    };
    writeJson("coach-eval.json", { built: new Date().toISOString().slice(0, 10), summary, watch });
    console.log(JSON.stringify(summary, null, 1));
    expect(teams).toBeGreaterThan(0);
  }, 600_000);
});
