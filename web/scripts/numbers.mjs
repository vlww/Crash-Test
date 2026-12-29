// Every published number, reproduced and checked.
//
//   npm run numbers          re-runs every test that produces a number (about 10 minutes on a
//                            14-core laptop), then writes docs/numbers.md and checks the docs
//   npm run numbers:check    only writes docs/numbers.md from the last run and checks the docs
//
// The check fails if README.md, docs/methodology.md or docs/submission/devpost.md quote a number
// that the tests no longer produce. The app reads its numbers from the same files at run time.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const build = path.join(root, "data", "build");
const web = path.join(root, "web");
const run = process.argv.includes("--run");

if (run) {
  const steps = [
    ["sightline tests", "uv run python run.py evaluate --maps haven,lotus,pearl,split,ascent", path.join(root, "pipeline")],
    ["Black Box replays", "npm run task:blackbox", web],
    ["Improve this attack", "npm run task:search", web],
    ["Find the best way in", "npm run task:ways", web],
    ["where they spot you", "npm run task:score", web],
    ["coach numbers", "npm run task:coach", web],
    ["opponent check", "npm run task:opponent", web],
    ["team against the league average", "npm run task:league", web],
    ["the demo in the production build", "node scripts/build-numbers.mjs --build", web],
  ];
  for (const [name, cmd, cwd] of steps) {
    const t = Date.now();
    console.log(`running ${name}: ${cmd}`);
    execSync(cmd, { cwd, stdio: ["ignore", "ignore", "inherit"] });
    console.log(`  done in ${Math.round((Date.now() - t) / 1000)} s`);
  }
}

const read = (f) => {
  const p = path.join(build, f);
  if (!fs.existsSync(p)) {
    console.error(`missing ${p}: run "npm run numbers" first (it needs the data built, see the README)`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
};
const how = read("how.json");
const se = read("search-eval.json");
const ways = read("ways-eval.json");
const score = read("score-eval.json");
const coach = read("coach-eval.json");
const opp = read("opponent-eval.json").summary;
const lg = read("league-eval.json").summary;
// the demo as judges see it: read from the production build (web/dist), not the full data
const bd = read("build-demo.json");
const f4 = (x) => x.toFixed(4);
const f5 = (x) => x.toFixed(5);
const headTeams = se.rows.filter((r) => r.headline).length ? new Set(se.rows.filter((r) => r.headline).map((r) => `${r.map}|${r.team}`)).size : S.opponents;

const pct = (x) => `${Math.round(x * 100)}%`;
const pct1 = (x) => `${(x * 100).toFixed(1)}%`;
const int = (x) => Math.round(x).toLocaleString("en-US");
const MAPS = ["haven", "lotus", "pearl", "split", "ascent"];
const Cap = (m) => m.charAt(0).toUpperCase() + m.slice(1);
const thinRule = (r) => r.tested < 15 || r.rounds - r.tested < 30;
const rows = se.rows;
const thin = rows.filter(thinRule);
const enough = rows.filter((r) => !thinRule(r));
const pairs = (rs) => new Set(rs.map((r) => `${r.map}|${r.team}`)).size;
const S = se.summary;
const sc = (m) => score.maps[m];

const README = "README.md";
const METHOD = "docs/methodology.md";
const DEVPOST = "docs/submission/devpost.md";
const VIDEO = "docs/submission/video-script.md";
const DEVPOST_PAGE = "devpost/DEVPOST.md";

// [id, what, value as printed, files that must print it, source]
const N = [
  ...MAPS.map((m) => [`auc-${m}`, `Sightline AUC on ${Cap(m)}'s later matches`, how.maps[m].auc.toFixed(3), [README, METHOD], "how.json (evaluate)"]),
  ...MAPS.map((m) => [`recall-${m}`, `Later real duels covered by a learned sightline, ${Cap(m)}`, pct1(how.maps[m].duelRecall), [README, METHOD], "how.json"]),
  ...MAPS.map((m) => [`testrounds-${m}`, `Later rounds tested, ${Cap(m)}`, int(how.maps[m].testRounds), [README, METHOD], "how.json"]),
  ["win-died", "Haven: attackers dead in the first 30 s when their real path was most exposed, against the rest", `${pct(how.maps.haven.winCheck.top.diedBy30)} of the time (vs ${pct(how.maps.haven.winCheck.rest.diedBy30)})`, [README, METHOD], "how.json"],
  ["win-won", "Haven: attackers' win rate in those rounds, against the rest", `${pct1(how.maps.haven.winCheck.top.attackWin)} (vs ${pct1(how.maps.haven.winCheck.rest.attackWin)})`, [README, METHOD], "how.json"],
  ["search-routes-n", "Improve: real routes in the test (every preset on every map)", `${S.routes} real routes`, [README, METHOD], "search-eval.json (task:search)"],
  ["search-teams", "Improve: opponents with the most rounds (ten per map)", `${headTeams} opponents`, [README, METHOD], "search-eval.json"],
  ["search-tests", "Improve: searches on those opponents", `${S.tests} searches`, [README, METHOD], "search-eval.json"],
  ["search-unseen", "Improve: newer rounds the searches never used", `${int(S.unseenRounds)} newer rounds`, [README, METHOD], "search-eval.json"],
  ["search-original", "Improve: original routes, on those rounds", pct(S.original), [README, METHOD, DEVPOST], "search-eval.json"],
  ["search-best", "Improve: the better plans", pct(S.best), [README, METHOD, DEVPOST], "search-eval.json"],
  ["search-routes", "Improve: route and timing only, no smokes", pct(S.routesOnly), [README, METHOD], "search-eval.json"],
  ["smokes-plans", "Improve: better plans where the search added smokes", `${S.addedSmokes.plans} of the ${S.tests}`, [METHOD], "search-eval.json"],
  ["smokes-without", "Improve: those plans without the smokes the search added, same rounds", pct(S.addedSmokes.without), [README, METHOD], "search-eval.json"],
  ["smokes-most", "Improve: plans where the added smokes make up most of the gain", `${S.addedSmokes.smokesDoMost} of ${S.addedSmokes.plans}`, [METHOD], "search-eval.json"],
  ["search-without-all", "Improve: the better plans with the smokes it added taken out, same rounds (all searches)", pct(S.withoutSmokes), [README, METHOD, DEVPOST], "search-eval.json"],
  ["lg-teams", "Team against the league average: teams, routes", `${lg.teams} teams, ${lg.routes} routes`, [METHOD], "league-eval.json (task:league)"],
  ["lg-dist-items", "League test, distance: team and route pairs", `${int(lg.distance.items)} team and route pairs`, [METHOD], "league-eval.json"],
  ["lg-dist-k", "League test, distance: k chosen on older rounds", `k = ${lg.distance.k}`, [METHOD], "league-eval.json"],
  ["lg-dist-err", "League test, distance: error with the prediction against the league average", `${f4(lg.distance.predictionError)} with the prediction against ${f4(lg.distance.baselineError)}`, [METHOD], "league-eval.json"],
  ["lg-dist-gain", "League test, distance: gain and 95% interval (resampled by match)", `${f5(lg.distance.gain)}, 95% interval ${f5(lg.distance.ci[0])} to ${f5(lg.distance.ci[1])}`, [METHOD], "league-eval.json"],
  ["lg-dist-pass", "League test, distance: passes", lg.distance.pass ? "Both measures pass" : "fails", [METHOD], "league-eval.json"],
  ["lg-place-items", "League test, places: team, route and place triples", `${int(lg.places.items)} team, route and place triples`, [METHOD], "league-eval.json"],
  ["lg-place-err", "League test, places: error with the prediction against the league average", `${f4(lg.places.predictionError)} against ${f4(lg.places.baselineError)}`, [METHOD], "league-eval.json"],
  ["lg-place-gain", "League test, places: gain and 95% interval (resampled by match)", `${f5(lg.places.gain)}, 95% interval ${f5(lg.places.ci[0])} to ${f5(lg.places.ci[1])}`, [METHOD], "league-eval.json"],
  ["demo-share", "The demo attack (Haven, C Garage, against G2): how far it gets", pct(lg.demo.share), [METHOD], "league-eval.json"],
  ["demo-league", "The demo attack: league average", `League average: ${pct(lg.demo.league)}`, [METHOD, DEVPOST], "league-eval.json"],
  ["demo-diff", "The demo attack: G2's difference after the pull toward the league average", `about ${Math.abs(Math.round(lg.demo.diff * 100))} points ${lg.demo.diff < 0 ? "harder" : "easier"}`, [METHOD, DEVPOST], "league-eval.json"],
  ["demo-crossfire", "The demo attack: rounds where two or more defenders see you", `${lg.demo.crossfire} of ${lg.demo.rounds} rounds`, [METHOD, DEVPOST], "league-eval.json"],
  ["build-routes", "Production build: pro routes on Haven (the full data has more, so Improve can differ)", `${bd.libraryRoutes} pro routes`, [README, METHOD], "build-demo.json (build-numbers.mjs)"],
  ["build-launch", "Production build, the demo attack after Launch", pct(bd.launch.share), [README, VIDEO], "build-demo.json"],
  ["build-league", "Production build, the demo attack: league average", `League average: ${pct(bd.launch.league.share)}`, [README, VIDEO], "build-demo.json"],
  ["build-crossfire", "Production build, the demo attack: crossfires after Launch", `${bd.launch.crossfire.k} of ${bd.launch.crossfire.n} rounds`, [README, VIDEO], "build-demo.json"],
  ["build-improve", "Production build, Beat this setup and Improve: your route to the better plan, G2's newest rounds", `${pct(bd.improve.original)} to ${pct(bd.improve.best)}`, [README, VIDEO, DEVPOST_PAGE], "build-demo.json"],
  ["build-improve-rounds", "Production build: G2's newest rounds the search never used", `newest ${bd.improve.newest} rounds`, [README, VIDEO], "build-demo.json"],
  ["build-without", "Production build: the better plan without the smokes it added", `Without smokes: ${pct(bd.improve.without)}`, [VIDEO], "build-demo.json"],
  ["build-without-page", "Production build: the better plan without the smokes it added (Devpost page wording)", `Without the smokes it's ${pct(bd.improve.without)}`, [DEVPOST_PAGE], "build-demo.json"],
  ["build-crossfire-better", "Production build: crossfires for the better plan, newest rounds", `${bd.improve.crossfireBetter.k} of ${bd.improve.crossfireBetter.n}`, [VIDEO], "build-demo.json"],
  ["opp-teams", "Opponent check: teams with enough rounds (comparisons)", `${opp.teams} teams (${int(opp.rows)} comparisons)`, [METHOD], "opponent-eval.json (task:opponent)"],
  ["opp-own", "Opponent check: plan tuned on the team, on its unseen rounds", pct(opp.teamTuned), [README, METHOD], "opponent-eval.json"],
  ["opp-others", "Opponent check: plan tuned on all other teams, same rounds", pct(opp.othersTuned), [README, METHOD], "opponent-eval.json"],
  ["opp-diff", "Opponent check: tuned on the team minus tuned on the others, 95% interval over teams", `${(opp.diff * 100).toFixed(1)} points (${(opp.ci[0] * 100).toFixed(1)} to ${(opp.ci[1] * 100).toFixed(1)})`, [METHOD], "opponent-eval.json"],
  ["opp-split", "Opponent check: teams better with their own plan, with the others', the same", `${opp.teamsBetterOwn}, ${opp.teamsBetterOthers} and ${opp.teamsSame}`, [METHOD], "opponent-eval.json"],
  ["search-average", "Improve: an average alternative from the same search", pct(S.average), [README, METHOD], "search-eval.json"],
  ["search-won", "Improve: searches where the better plan beat the original", `${S.improved} of ${S.tests}`, [README, METHOD], "search-eval.json"],
  ["search-all", "Improve: searches against every team in the picker", `${int(rows.length)} searches`, [README, METHOD], "search-eval.json"],
  ["search-thin", "Improve: searches with too few rounds to test", `${int(thin.length)} have too few rounds`, [README, METHOD], "search-eval.json"],
  ["search-thin-teams", "Improve: team and map pairs with too few rounds", `${pairs(thin)} of the ${pairs(rows)} teams`, [README, METHOD], "search-eval.json"],
  ["search-found", "Improve: searches with enough rounds that found a better plan", `${enough.filter((r) => r.found).length} of the other ${enough.length}`, [README, METHOD], "search-eval.json"],
  ["search-nothing", "Improve: searches with enough rounds that found nothing better", `nothing in ${enough.filter((r) => !r.found).length}`, [README, METHOD], "search-eval.json"],
  ["ways-older", "Best way in: the route leading on older rounds, on newer rounds", pct(ways.summary.olderTop), [README, METHOD], "ways-eval.json (task:ways)"],
  ["ways-percentile", "Best way in: where that route lands among all routes on newer rounds", `top ${100 - Math.round(ways.summary.teamPickPercentile * 100)}%`, [README, METHOD], "ways-eval.json"],
  ["ways-top3", "Best way in: leading way still in the top three on newer rounds", `${ways.summary.topGroupInTop3} of ${ways.summary.teams}`, [README, METHOD], "ways-eval.json"],
  ["ways-league", `Best way in: the route best against the other ${ways.summary.teams - 1} teams, on this team's newer rounds`, pct(ways.summary.leaguePickTest), [README, METHOD], "ways-eval.json"],
  ["ways-old-panel", "Best way in: the old panel, picked and scored on the same rounds", pct(ways.summary.oldPanel), [METHOD], "ways-eval.json"],
  ["place-hit", `Where they spot you: right place, ${MAPS.map(Cap).join(" / ")}`, MAPS.map((m) => pct(sc(m).placeHit[0] / sc(m).placeHit[1])).join(" / "), [README, METHOD], "score-eval.json (task:score)"],
  ["place-base", "Where they spot you: always guessing the most common place", MAPS.map((m) => pct(sc(m).placeBaseline[0] / sc(m).placeBaseline[1])).join(" / "), [README, METHOD], "score-eval.json"],
  ["auc-moment", "Per moment on Haven: new building block against the old exposure measure", `AUC ${sc("haven").aucNewHazard.toFixed(2)} vs ${sc("haven").aucOldExposure.toFixed(2)}`, [README, METHOD], "score-eval.json"],
  ["calib-low", "Haven moments rated under 5%: a kill within 6 s", pct1(sc("haven").hazardCalibration[0].fight6), [README, METHOD], "score-eval.json"],
  ["calib-high", "Haven moments rated 40% or more: a kill within 6 s", pct1(sc("haven").hazardCalibration[sc("haven").hazardCalibration.length - 1].fight6), [README, METHOD], "score-eval.json"],
  ["coach-teams", "Teams with 40 or more defense rounds (coach checks)", `${coach.summary.teams} teams`, [README, METHOD], "coach-eval.json (task:coach)"],
  ["watch-time", "Rounds to watch: play time against match time, on average", `${coach.summary.watch.watchMinutes.toFixed(1)} minutes of play instead of ${coach.summary.watch.matchHours.toFixed(1)} hours`, [README, METHOD, DEVPOST], "coach-eval.json"],
  ["watch-covered", "Rounds to watch: teams whose main habits are all shown", `${coach.summary.watch.allHabitsShown} of ${coach.summary.watch.teams}`, [METHOD], "coach-eval.json"],
  ["op-ranked", "Operator: teams that can be ranked for how far forward they play", `${coach.summary.operatorRanked} of ${coach.summary.teams}`, [METHOD], "coach-eval.json"],
  ["change-real", "What changed lately (left out): habits marked on the real order of matches", pct1(coach.summary.changes.rate), [METHOD], "coach-eval.json"],
  ["change-null", "What changed lately (left out): habits marked with the matches shuffled", pct1(coach.summary.changes.nullRate), [METHOD], "coach-eval.json"],
];

// docs/numbers.md: every number, where it comes from
const lines = [
  "# Every published number",
  "",
  "Generated by `npm run numbers` (re-runs every test) or `npm run numbers:check` (from the last run). Do not edit by hand.",
  "",
  `Built from the data on ${how.built ?? se.built}.`,
  "",
  "| Number | Value | Source |",
  "|---|---:|---|",
  ...N.map(([, what, v, , src]) => `| ${what} | ${v} | ${src} |`),
  "",
];
// the detail tables behind them
const row = (label, f) => `| ${label} | ${MAPS.map(f).join(" | ")} |`;
lines.push(
  "## Sightlines, learned on older matches, tested on newer ones",
  "",
  `| | ${MAPS.map(Cap).join(" | ")} |`,
  `|---|${MAPS.map(() => "---:").join("|")}|`,
  row("Matches before the cut", (m) => `${int(how.maps[m].trainRounds)} rounds`),
  row("Shots learned from", (m) => int(how.maps[m].trainShots)),
  row("Hours of \"stood there and nothing happened\"", (m) => int(how.maps[m].exposureHours)),
  row("Later rounds", (m) => int(how.maps[m].testRounds)),
  row("Later real duels", (m) => int(how.maps[m].testDuels)),
  row("AUC: a real duel against another opponent pair at the same moment", (m) => how.maps[m].auc.toFixed(3)),
  row("Real duels covered by a learned sightline", (m) => pct1(how.maps[m].duelRecall)),
  "",
  "## Where they spot you, against the old score (newest third of 15 teams per map)",
  "",
  `| | ${MAPS.map(Cap).join(" | ")} |`,
  `|---|${MAPS.map(() => "---:").join("|")}|`,
  row("Moments (every 2 s of a real path)", (m) => int(sc(m).moments)),
  row("AUC per moment, new building block", (m) => sc(m).aucNewHazard.toFixed(3)),
  row("AUC per moment, old exposure measure", (m) => sc(m).aucOldExposure.toFixed(3)),
  row("Whole route, concordance: distance before spotted", (m) => sc(m).cNewDistance.toFixed(3)),
  row("Whole route, concordance: old \"never spotted\" score", (m) => sc(m).cOldClean.toFixed(3)),
  row("Whole route, concordance: route length alone", (m) => sc(m).cRouteLengthOnly.toFixed(3)),
  row("Right place for the first fight", (m) => `${sc(m).placeHit[0]} of ${int(sc(m).placeHit[1])} (${pct(sc(m).placeHit[0] / sc(m).placeHit[1])})`),
  row("Always guessing the most common place", (m) => `${sc(m).placeBaseline[0]} (${pct(sc(m).placeBaseline[0] / sc(m).placeBaseline[1])})`),
  ...sc("haven").hazardCalibration.map((c, i) => row(`Moments rated ${Math.round(c.lo * 100)} to ${Math.round(c.hi * 100)}%: a kill within 6 s`, (m) => pct1(sc(m).hazardCalibration[i].fight6))),
  "",
  "## Improve this attack, by team size (every team in the picker)",
  "",
  "| Team rounds | Searches | Original | Better plan | Found a better plan |",
  "|---|---:|---:|---:|---:|",
  ...Object.entries(S.bySize ?? {}).map(([k, v]) => `| ${k} | ${int(v.tests)} | ${pct(v.original)} | ${pct(v.best)} | ${int(v.tests - v.foundNothing)} |`),
  "",
);
fs.writeFileSync(path.join(root, "docs", "numbers.md"), lines.join("\n"));

// every doc quotes the same values
let bad = 0;
const texts = {};
for (const [id, what, v, files] of N) {
  for (const f of files) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) {
      if (texts[f] === undefined) {
        bad++;
        console.log(`✗ ${f} doesn't exist`);
      }
      texts[f] = "";
      continue;
    }
    if (texts[f] === "") continue;
    texts[f] ??= fs.readFileSync(p, "utf8").replace(/\s+/g, " ");
    if (!texts[f].includes(v)) {
      bad++;
      console.log(`✗ ${f} doesn't say "${v}" (${id}: ${what})`);
    }
  }
}
console.log(`${N.length} numbers written to docs/numbers.md; ${bad ? `${bad} missing or different in the docs` : "every doc agrees"}`);
process.exit(bad ? 1 : 0);
