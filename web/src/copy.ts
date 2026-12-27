/**
 * Every visible string in the app, by screen. docs/copy.md mirrors this file.
 * One idea, one word: a defender *spots* you, or you go *unseen*.
 */

export const copy = {
  brand: "CRASH TEST",
  nav: { lab: "Lab", blackbox: "Black Box", scout: "Scout", how: "How It Works" },

  lab: {
    attack: "Attack",
    through: "through",
    against: "against",
    yourRoute: "your route",
    drawOwn: "Draw your own",
    stillUnseen: (total: number) => `of ${total} rounds haven't spotted you`,
    spotsThere: (n: number, total: number) => `They spot you there in ${n} of ${total} rounds.`,
    allAlong: (team: string) => `${team} spots you all along this route.`,
    latest: (team: string, n: number, to: number, from: number) => `Against ${team}'s latest ${n} rounds, you get ${to}% of the way, up from ${from}%.`,
    mine: "Your route",
    better: "Better route",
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

  bb: {
    where: "Where does",
    getSpotted: "get spotted on",
    q: "?",
    keeps: (team: string, place: string) => `${team} keeps getting spotted at ${place}.`,
    spread: (team: string) => `${team} gets spotted in many places.`,
    howOften: (n: number, total: number) => `${n} of ${total} attacks`,
    chart: "Every dot is a real attack",
    early: "In a fight in the first 20 seconds",
    far: "No fight in the first 20 seconds",
    leftAxis: "Expected to be spotted early",
    rightAxis: "Expected to get far",
    rounds: "Rounds",
    roundTip: (opp: string, date: string, n: number, win: boolean) => `${date} vs ${opp}, round ${n}, ${win ? "won" : "lost"}`,
    open: "Try it",
    none: "Not enough attacks with earlier rounds to compare against.",
  },

  scout: {
    how: "How does",
    defend: "defend",
    q: "?",
    allTeams: "every team",
    utility: "Utility",
    operator: "Operator",
    more: "More",
    attackSide: "On attack",
    rounds: (k: number, n: number) => `${k} of ${n} rounds`,
    league: (pct: number) => `League ${pct}%`,
    small: "Small sample",
    smallTeam: (n: number) => `Small sample: ${n} rounds`,
    heldLegend: "Filled: still true in their newest rounds",
    sites: "Sites left empty at 0:20",
    opShare: (k: number, n: number) => `They had the Operator in ${k} of ${n} rounds.`,
    opLeague: (pct: number) => `Every team on this map: ${pct}%.`,
    opWhere: "Where the Operator stood",
    try: "Try it",
    ults: "GRID doesn't record the ultimates of Astra, Jett, Neon, Phoenix and Reyna.",
    castFrom: "Marks show where the player stood, not where it landed.",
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
