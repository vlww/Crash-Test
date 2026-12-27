/**
 * Every visible string in the app, by screen. docs/copy.md mirrors this file.
 * One idea, one word: a defender *spots* you, or you go *unseen*.
 */

export const copy = {
  brand: "CRASH TEST",
  nav: { lab: "Lab", blackbox: "Black Box", scout: "Scout", how: "How It Works" },

  lab: {
    question: (team: string) => `Will this attack work against ${team}?`,
    launch: "Launch",
    launchAgain: "Launch again",
    start: "You start here",
    goal: "Plant the bomb here",
    flying: (left: number, total: number) => `${left} of ${total} rounds`,
    // result
    usuallySpots: (team: string, place: string) => `${team} usually spots you at ${place}.`,
    rarelySpots: (team: string) => `${team} rarely spots you on this route.`,
    howFar: (pct: number) => `On average you get ${pct}% of the way before they spot you.`,
    strip: "Where they spot you",
    stripStart: "Start",
    stripEnd: "Site",
    changed: "What changed",
    reached: (n: number, total: number) => `Reached the site unseen in ${n} of ${total} rounds.`,
    improve: "Improve this attack",
    // improve
    trying: (n: number) => `Trying ${n} routes`,
    fewer: (n: number) => `${n} left`,
    found: "Found a better way",
    twice: "You get twice as far.",
    further: (times: string) => `You get ${times} as far.`,
    furtherPct: (from: number, to: number) => `You get ${to}% of the way instead of ${from}%.`,
    noBetter: "No better route found.",
    recentNote: (team: string, n: number) => `Tested on ${team}'s ${n} most recent rounds, which the search didn't use.`,
    keepNew: "Keep this route",
    backToMine: "Back to mine",
    // spot pin on the map
    usuallyHere: "Usually spotted here",
    // round replay
    watchRound: "Watch this round",
  },

  tools: {
    draw: "Draw",
    smoke: "Smoke",
    timing: "Timing",
    team: "Teammates",
    filters: "Filters",
    report: "Report",
    leave: "Leave",
    recent: "Last 6 months",
    operator: "Operator rounds",
    operatorHint: "Rounds where they had the Operator, the long-range sniper rifle",
    smokeNote: "Recorded players never saw this smoke.",
    drawHint: "Drag from your start to a site",
    addTeammate: "Add a teammate",
  },

  picker: {
    label: "Change map or team",
    search: "Search teams",
    rounds: (n: number) => `${n} rounds`,
    more: "More teams",
    none: "No team by that name",
  },

  units: {
    seconds: (s: number) => `${s} second${s === 1 ? "" : "s"}`,
  },
};

export type Copy = typeof copy;
