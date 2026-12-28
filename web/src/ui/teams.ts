import type { TeamInfo } from "../engine/types";

/** Tier-one leagues: teams from these events go first in the picker. */
const TOP_EVENTS = ["VCT Americas", "VALORANT Masters"];

const REGION: Record<string, string> = {
  "Game Changers NA": "Game Changers NA",
  "Game Changers BR": "Game Changers Brazil",
  "Game Changers LATAM": "Game Changers LATAM",
  "Game Changers EMEA": "Game Changers EMEA",
  "Game Changers JPN": "Game Changers Japan",
  "Game Changers KR": "Game Changers Korea",
  "Game Changers SEA": "Game Changers SEA",
  "Game Changers Pacific": "Game Changers Pacific",
  "Game Changers Oceania": "Game Changers Oceania",
  "Game Changers Championship": "Game Changers",
};

export interface PickerTeam extends TeamInfo {
  label: string;
  top: boolean;
  /** plays in Game Changers */
  gc: boolean;
}

/** Clean display names: drop "(2)"-style suffixes, and tell real duplicates apart by league. */
export function pickerTeams(teams: TeamInfo[]): PickerTeam[] {
  const base = (n: string) => n.replace(/\s*\(\d+\)\s*$/, "").trim();
  const counts = new Map<string, number>();
  for (const t of teams) counts.set(base(t.name), (counts.get(base(t.name)) ?? 0) + 1);
  const out = teams.map((t) => {
    const top = t.events.some((e) => TOP_EVENTS.includes(e));
    let label = base(t.name);
    if ((counts.get(label) ?? 0) > 1 && !top) {
      const league = t.events.map((e) => REGION[e]).find(Boolean);
      if (league) label = `${label}, ${league}`;
    }
    return { ...t, label, top, gc: t.events.some((e) => e.startsWith("Game Changers")) };
  });
  return out.sort((a, b) => Number(b.top) - Number(a.top) || b.rounds - a.rounds);
}

/** The main list: tier-one teams, then the Game Changers teams with the most rounds. The rest are behind the search. */
export function mainList(teams: PickerTeam[]): PickerTeam[] {
  const top = teams.filter((t) => t.top || (!t.gc && t.rounds >= 120)).slice(0, 10);
  const gc = teams.filter((t) => t.gc && !top.includes(t)).sort((a, b) => b.rounds - a.rounds).slice(0, 6);
  return [...top, ...gc];
}

export function shortName(t: { name: string }): string {
  return t.name.replace(/\s*\(\d+\)\s*$/, "").replace(/\s+Esports$/, "").trim();
}
