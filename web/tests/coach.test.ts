import { describe, expect, it } from "vitest";
import { changeByGames, habits, latestLineup, NO_PICK, opProfile, pickRounds, pickWords, roundClock, roundsToWatch, timeSaved, whyText, type Cast, type CoachData, type CoachRound } from "../src/coach/model";

// a small made-up team: 12 games of 4 defence rounds, Cypher in every round, a Trapwire at C Site in
// the first three rounds of each game, an Operator in two rounds per game
const games = Array.from({ length: 12 }, (_, g) => ({
  id: `g${g}`, series: `s${g}`, num: 1 + (g % 3), date: `2025-0${1 + Math.floor(g / 3)}-1${g % 3}`, event: "Test Cup - Stage 1", stage: "", opp: `Opp ${g} (2)`, oppId: `o${g}`, secs: 2400 + g * 60, rounds: 4,
}));
const rounds: CoachRound[] = [];
const casts: Cast[] = [];
games.forEach((_, g) => {
  for (let n = 1; n <= 4; n++) {
    const k = `s${g}:g${g}:${n}`;
    const op = n <= 2;
    rounds.push({
      k, s: "d", g, n, p: g < 6 ? "10.01" : "10.02", len: 80 + n, w: n % 2 ? 1 : 0,
      pl: [["ace", "cypher", op ? ["operator"] : ["vandal"]], ["bo", "omen", ["vandal"]], ["cy", "sova", ["vandal"]], ["di", "jett", g === 11 ? ["odin"] : ["phantom"]], ["ed", "killjoy", ["vandal"]]],
      plant: null, empty: n === 4 ? "A" : "",
      ...(op ? { op: { by: [0], who: 0, picked: 0 as const, at: [["A Long", 60], ["A Long", 55], ["A Site", 70], null] as ([string, number] | null)[] } } : {}),
      ab: n <= 3 ? ["cypher:trapwire"] : [],
    });
    if (n <= 3) casts.push({ r: k, side: "d", date: games[g].date, patch: "", player: "ace", agent: "cypher", ab: "trapwire", cat: "trap", t: -10, x: 0, y: 0, at: "C Site" });
  }
});
const coach: CoachData = { team: "t1", games, rounds, opLeague: { "15": [["t1", 55, 24], ...Array.from({ length: 9 }, (_, i): [string, number, number] => [`x${i}`, 60 + i * 3, 10])] } };

describe("filters", () => {
  it("leave the rounds that match, on one side", () => {
    expect(pickRounds(coach, NO_PICK)).toHaveLength(48);
    expect(pickRounds(coach, { ...NO_PICK, side: "a" })).toHaveLength(0);
    expect(pickRounds(coach, { ...NO_PICK, weapons: ["operator"] })).toHaveLength(24);
    expect(pickRounds(coach, { ...NO_PICK, patches: ["10.02"] })).toHaveLength(24);
    expect(pickRounds(coach, { ...NO_PICK, abilities: ["cypher:trapwire"], weapons: ["odin"] })).toHaveLength(3);
    // the last 6 months, counted back from their newest game (April), still holds January
    expect(pickRounds(coach, { ...NO_PICK, recent: true }).length).toBe(48);
  });
  it("find the latest line-up, its rounds and its names", () => {
    // the last match has a substitute: only the rounds with all five count
    const sub: CoachData = { ...coach, rounds: coach.rounds.map((r) => (r.g === 11 ? { ...r, pl: r.pl.map((p, i): [string, string, string[]] => (i === 4 ? ["fy", p[1], p[2]] : p)) } : r)) };
    expect(latestLineup(coach, "d")).toEqual({ names: ["ace", "bo", "cy", "di", "ed"], rounds: 48 });
    expect(latestLineup(sub, "d")).toEqual({ names: ["ace", "bo", "cy", "di", "fy"], rounds: 4 });
    expect(pickRounds(sub, { ...NO_PICK, players: latestLineup(sub, "d")!.names })).toHaveLength(4);
  });
  it("tell pistol rounds, full buys and ecos apart by the guns they had", () => {
    expect(pickRounds(coach, { ...NO_PICK, buy: "pistol" })).toHaveLength(12);
    expect(pickRounds(coach, { ...NO_PICK, buy: "full" })).toHaveLength(36);
    expect(pickRounds(coach, { ...NO_PICK, buy: "eco" })).toHaveLength(0);
  });
  it("read as words in the report", () => {
    expect(pickWords({ ...NO_PICK, recent: true, weapons: ["operator"], players: ["ace"] })).toEqual(["their last 6 months", "with ace", "rounds with an Operator"]);
  });
});

describe("habits", () => {
  const rs = pickRounds(coach, NO_PICK);
  const hs = habits(coach, casts, rs, [{ letter: "A", empty: 0.3 }, { letter: "B", empty: 0.2 }]);
  it("count the rounds they played the agent, with the newest third", () => {
    const t = hs.find((h) => h.ability === "trapwire")!;
    expect(t.label).toBe("Cypher Trapwire at C Site");
    expect([t.k, t.n]).toEqual([36, 48]);
    // the newest third is the last four games: 12 of their 16 rounds
    expect(t.newer).toEqual([12, 16]);
    expect(t.older).toEqual([24, 32]);
  });
  it("include the sites left empty", () => {
    const s = hs.find((h) => h.cat === "site")!;
    expect(s.sites!.find((q) => q.letter === "A")!.k).toBe(12);
  });
});

describe("the Operator", () => {
  const op = opProfile(coach, pickRounds(coach, NO_PICK));
  it("says how often, who, where and how far forward", () => {
    expect(op.op).toBe(24);
    expect(op.odin).toBe(4);
    expect(op.holders[0]).toMatchObject({ name: "ace", agent: "cypher", n: 24 });
    expect(op.where[1].places[0]).toEqual(["A Long", 24]);
    expect(op.where[3].n).toBe(0);
    // 55 m from the attackers' spawn: closer than every other team
    expect(op.forward).toMatchObject({ m: 55, rank: 1, of: 10 });
  });
});

describe("rounds worth watching", () => {
  const rs = pickRounds(coach, NO_PICK);
  const hs = habits(coach, casts, rs);
  const op = opProfile(coach, rs);
  const w = roundsToWatch(coach, casts, rs, hs, op);
  it("show every main habit, newest first, from different games, then a break in the pattern", () => {
    const shown = w.filter((x) => !x.broke);
    expect(shown.length).toBeGreaterThan(0);
    expect(new Set(shown.map((x) => x.round.g)).size).toBe(shown.length);
    expect(shown.flatMap((x) => x.habits)).toEqual(expect.arrayContaining(["Cypher Trapwire at C Site", "Operator at A Long"]));
    // the newest game first
    expect(shown[0].game.id).toBe("g11");
    const broke = w.find((x) => x.broke)!;
    expect(broke.round.n).toBe(4);
    expect(whyText(broke)).toContain("Broke the pattern: No Cypher Trapwire at C Site (they did it in 36 of 48)");
  });
  it("count the time saved from real lengths", () => {
    const ts = timeSaved(coach, rs, w);
    expect(ts.all).toBe(games.reduce((a, g) => a + g.secs, 0));
    expect(ts.watch).toBe(w.reduce((a, x) => a + x.round.len, 0));
    expect(ts.games).toBe(12);
  });
});

describe("the round clock", () => {
  it("counts down from 1:40, and says buy phase before the barrier drops", () => {
    expect(roundClock(0)).toBe("1:40");
    expect(roundClock(28)).toBe("1:12");
    expect(roundClock(100)).toBe("0:00");
    expect(roundClock(-5)).toBe("buy phase");
  });
});

describe("a change in the newest matches", () => {
  const per = (hitNew: number) => Array.from({ length: 12 }, (_, g) => ({ date: games[g].date, g, rounds: 4, n: 4, k: g >= 8 ? hitNew : 1 }));
  it("is marked when the newest matches differ by more than shuffling matches gives", () => {
    expect(changeByGames(per(4), 7, 0.05, 400).change).toBe("growing");
  });
  it("isn't marked when they don't", () => {
    expect(changeByGames(per(1), 7, 0.05, 400).change).toBeNull();
  });
  it("only counts when asked to test nothing", () => {
    expect(changeByGames(per(4), 7, 0.05, 0)).toMatchObject({ change: null, newer: [16, 16], older: [8, 32] });
  });
});
