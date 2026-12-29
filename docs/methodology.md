# Methodology

How Crash Test works, how each result was tested, and what it can't tell you. Every number here is produced by `npm run numbers` and checked against this page; the full tables are in [numbers.md](numbers.md).

## The problem

Before a match, a coach decides how to attack the opponent's defense: which way into which site, when to go, where to smoke. Today that means hours of match video and a whiteboard, and the plan meets the opponent for the first time on stage. A plan can't be tried against the opponent before it's played.

Crash Test lets a coach try it. The attack runs against every round that team really defended on that map, and the answer is one number: how far along the route you get, on average, before one of their players could have seen you. Then the app looks for a better plan, scores it only on rounds it never used, and Scout and the reports say what the team does and which rounds are worth watching.

## The data

GRID's VALORANT feed: 857 series, about 2,080 maps. We use five maps: Haven, Lotus and Pearl, the three with the most matches and the most Cloud9 and Cloud9 GC games, and Split and Ascent, added later by Junie. A round is kept when it has five players a side, a known end and positions on the map (8,003 rounds on Haven, 6,651 on Lotus, 3,459 on Pearl, 4,524 on Split, 3,517 on Ascent).

GRID records a player's position when something happens (a shot, an ability, a kill, a pickup), not continuously. Tracks are rebuilt every 0.5 s with straight lines between real samples, and a position counts as known only within 4 s of a real sample. A straight line can cut a wall corner: such positions move to the nearest floor within 2 m, or are dropped (0.6% of positions).

## The approach

1. **Ground.** The floor is wherever players have stood in enough rounds and games, traced into an outline. Sites come from where the spike was planted. Place names come from the public callout list.
2. **Sightlines.** The floor is split into 1.5 m cells. Two cells can see each other when enough real kills and hits happened between them, spread along each shot, and when opponents who stood in those two cells at the same time usually fought. The second rule uses 559 to 1,047 hours of "stood there and nothing happened" per map to remove false sightlines.
3. **Launch.** Every quarter second, for every recorded round of the opponent: could one of their living players, whose position is known, see the attacker's cell, with no smoke on the line between them? The first time one could, that round has spotted you. Recorded players can't react to you, so each round stops there.
4. **The score.** A round that ends, or loses track of a player, before your route is done only tells us you weren't spotted up to there. A Kaplan–Meier curve over distance along the route combines all rounds, and the headline is its restricted mean: the average share of the route covered before being spotted. Where fewer than 15% of rounds (at least 5) are still followed, the curve counts as zero, so a few long rounds can't lift the score.
5. **Improve this attack.** The opponent's rounds are split by date, on a match boundary: the older two thirds to choose on, the newest third to report on. Candidates are real pro routes with a similar start and end, plus changes of timing, waits and detours that stay on the floor; then one or two smokes (4.1 m across, 15 s, not before 0:03) on the sightlines that spot the plan. A plan is chosen only if it gains in each of three chronological slices of the older rounds, also with its timing 1.5 s early or late. It counts as better only with at least 15 newer and 30 older rounds and a gain of 2 points or more on the newer ones.
6. **Find the best way in.** Every route we have, presets and the route library (1,205 on Haven), is grouped by the last place before the site. Each place's route is the strongest on the older rounds and is scored on the newest third.
7. **Scout.** For the rounds the filters leave: habits ("Cypher Trapwire at C Site, 30 of 38 rounds they played Cypher"), the Operator (how often, who, where at 5, 15, 30 and 45 s, how far forward by walking distance to the attackers' spawn, ranked against every team), and the rounds worth watching (the fewest rounds that show every main habit, newest first and from different matches, plus up to two where they broke their strongest pattern).
8. **Beat this setup.** We only know where a player stood when they used an ability, not where it landed, so a setup is an area: centered on the median position, as wide as the closest 80% of positions plus 4 m. In rounds where they placed it, walking into it after it went up counts as being spotted, and smokes don't hide you from it. Improve then searches around it with the same split and rule.

## How each result was tested

### The sightlines are real

Learned on each map's older matches, tested on the newest ones (cut by date). AUC compares a real duel with another opponent pair at the same moment (0.5 = guessing).

| | Haven | Lotus | Pearl | Split | Ascent |
|---|---:|---:|---:|---:|---:|
| AUC | 0.930 | 0.932 | 0.924 | 0.940 | 0.919 |
| Later real duels covered by a learned sightline | 97.5% | 96.9% | 97.3% | 98.1% | 96.8% |
| Later rounds tested | 2,093 | 1,613 | 853 | 1,145 | 892 |

### Being spotted early matters, but it isn't winning

In the quarter of later Haven rounds where the attackers' real paths were most exposed, an attacker died in the first 30 s 75% of the time (vs 47%) for the rest. Attackers still won 53.5% (vs 52.7%). Crash Test measures how far you get before being spotted. It doesn't predict wins.

### Where they spot you

For real attack paths that ran into a fight (the newest third of 15 teams per map), the place where the rehearsal most often spots that path was where the player's first fight really happened 19% / 23% / 31% / 29% / 39% of the time (Haven / Lotus / Pearl / Split / Ascent), against 17% / 11% / 14% / 15% / 23% for always guessing the map's most common place. Per moment, the building block ranks danger less sharply than the old exposure measure (AUC 0.60 vs 0.69 on Haven), because it only counts first sightings, but it stays ordered: Haven moments rated under 5% led to a kill within 6 s 6.1% of the time, moments of 40% or more 17.7%. A synthetic test (`web/tests/progress.test.ts`) shows a plan that just waits for the longest rounds fooling the old "clean rounds" score (0% to 37.5%) but not this one.

### Improve this attack holds up on rounds it never saw

28 real routes against the 50 opponents with the most rounds (ten per map): 280 searches, scored on 10,626 newer rounds, run exactly as the Lab runs them. Original routes: 33% of the way. Better plans: 71%, or 57% with route and timing alone (no smokes). An average alternative from the same search: 45%. The better plan beat the original in 278 of 280.

Against every team in the picker (2,169 searches): 1,389 have too few rounds to test, from 245 of the 384 teams, and the Lab says so. Of the others, it finds a better plan in 730 of the other 780, and nothing in 50; the Lab then says the plan is already strong. The search's settings were tuned on teams ranked 11 to 22 by rounds on the first three maps, not on these.

**The build judges open.** The production build ships 120 pro routes per site (360 pro routes on Haven, against 1,200 in the full data), so Improve there can find a different plan from these evaluations, which use them all. For the demo's attack around G2's Razorvine it goes from 27% to 85% on G2's newest 42 rounds (66% without the smokes it added), where the full data gives 83% (59%). `npm run numbers` plays the demo on the build and checks the README and the video script against what it shows.

**Without the smokes.** Across all 280 searches, the better plans with the smokes the search added taken out get 57% of the way on the same newer rounds, against 71% with them; How It Works shows it beside the 33% and 71%. The search added smokes to 274 of the 280 better plans. The same plans with those smokes taken out, on the same newer rounds, got 57% of the way, against 71% with them; in 88 of 274 the smokes make up most of the gain. The Lab and the Crash Report show this number for every better plan with added smokes ("Without smokes: 51%"), and say so plainly when the smokes do most of the work. Smokes are modeled: the recorded players never saw them and can't react, which is why a well-placed smoke helps so much.

### It isn't about the opponent

Run once, offline (`npm run task:opponent`). For each of the 141 teams with enough rounds to test (30 older and 15 newer, the Lab's rule) and each preset route on its map, two plans were scored on the team's newer rounds, which neither search saw:
- tuned on the team: Improve exactly as the Lab runs it, on the team's older rounds;
- tuned on everyone else: the same search on the same number of rounds, drawn at random from all the other teams on that map and played before the team's cut date.

Across 141 teams (780 comparisons), the plan tuned on the team got 68% of the way and the plan tuned on everyone else 70%. Per team, tuning on the team itself was -2.0 points (-3.4 to -0.7), a 95% bootstrap interval over teams; 54, 74 and 13 teams did better with their own plan, with the others' plan and the same. Both searches score the original route identically on the same rounds (checked on every comparison). So Improve's gain comes from the map and the plan, not from reading this opponent: nothing in the app, the reports or these documents should be read as a plan made for a weakness of this team. Launch and Scout are different: they show what this team really did, and that is specific to them.

### Crossfires

After Launch the Lab counts, for one player, the rounds in which two or more defenders can see you within one second of the first sighting: the step that spotted you and the four quarter-second steps after it, following the same route with the same smokes ("Two or more defenders see you in 22 of 130 rounds" for the demo's attack). The Crash Report prints the same line. Sightlines are learned from where kills and hits happened, so this counts the fights you could be in; it doesn't predict who wins them.

### Team against the league average (method and pass rule written on Dec 29, before the test was run)

**Question.** Does a team's difference from the league average on its older rounds predict its difference on its newer rounds? If it does, the Lab can say how a team differs from the league; if it doesn't, it must not.

**Routes and teams.** The standard routes: every preset route on all five maps, straightened as the Lab sends them, with no smokes. Every team with at least 30 older and 15 newer rounds on the map (the Lab's rule for testing a plan). Each team's rounds are split by date on a match boundary into the older two thirds and the newest third, as for Improve.

**League average.** For a team, the league average pools the defense rounds of all the other teams on that map from the same period: for the older part, from the team's first round to its cut date; for the newer part, from the cut date to its last round. The team's own rounds are never in it.

**Two measures**, each per team and route:
- **Distance**: how far the route gets before the first sighting (the Lab's score: the Kaplan-Meier average share of the way).
- **Places**: for each place, the share of rounds in which the first sighting is there (the Lab's "55 of 130 rounds"), for every place where the league average spots that route in at least 5% of rounds in the older period.

**Prediction.** Team on newer rounds = league average on newer rounds + w × (team on older rounds − league average on older rounds), with w = n / (n + k) and n the team's number of older rounds, so small samples are pulled toward the league average. k is chosen from {0, 5, 10, 20, 40, 80, 160, 320, 640, no team effect (w = 0)} using older rounds only: each team's older rounds are split again by date (older two thirds, newest third, on a match boundary), with the league average from the same sub-periods, and k is the value that predicts the newest third of the older rounds with the lowest error. Distance and places each get their own k.

**Baseline.** The team plays like the league: team on newer rounds = league average on newer rounds.

**Error.** The mean squared error over all (team, route) pairs for distance, and over all (team, route, place) triples for places, each counted once.

**Pass rule.** A measure passes when, on newer rounds, the prediction's error is lower than the baseline's, and the 95% interval of (baseline error − prediction error) excludes zero. The interval resamples by match: 2,000 draws, each resampling with replacement the matches of every team's newer rounds (each team keeps its number of matches) and recomputing the team's newer values; the league averages, k and the predictions stay as they are; the interval is the 2.5th to 97.5th percentile. If "no team effect" is chosen, the prediction is the baseline and the measure fails. Both results are reported whatever they are, and this rule is not changed after the test is run.

**Result (run after the rule above was committed; `npm run task:league`).** 141 teams, 28 routes, five maps. Both measures pass.
- **Distance** (780 team and route pairs): k = 80, chosen on older rounds. Mean squared error on newer rounds 0.0083 with the prediction against 0.0090 assuming the team plays like the league (a typical miss of 9.1 points against 9.5); the gain is 0.00071, 95% interval 0.00037 to 0.00090, resampled by match.
- **Places** (2,237 team, route and place triples): k = 80. Error 0.0124 against 0.0130 (a typical miss of 11.2 points against 11.4); the gain is 0.00061, 95% interval 0.00022 to 0.00090.

The differences are real but small: knowing a team's past difference cuts the squared error by 8% for distance and 5% for places. For the demo's attack (Haven, C Garage, against G2's 130 rounds) the route gets 28% of the way; League average: 36%, so G2 is about 5 points harder after the pull (8 points before it). With k = 80, a team with 130 rounds keeps 62% of its observed difference and a team with 40 rounds 33%; the rest is pulled toward the league average. The app shows the difference after that pull, never the raw one.

**What the app does with the result.** If distance passes, the Lab shows the league average after Launch and how far this team is from it, and "Find the best way in" shows each route's difference from the league average (still sorted by how far you get). If places pass, the place line shows the league average beside the team's rate. A measure that fails is not shown as a finding about the team; the Lab says once that the team can't be told apart from the league average there.

**What the app shows (both passed).** After Launch, for one player on all of a team's rounds (no filters and no setup, which change the rounds): "League average: 36%. G2 is about 5 points harder.", and the place line "They spot you there in 55 of 130 rounds, 42%, mostly from C Window. League average: 31%." The Crash Report prints the same. On a standard route the league average is precomputed from every other team's rounds in the same period; on a route you draw or change, or with smokes, it comes from a sample of 400 league rounds per map, drawn at random from every team's defense rounds and labeled "from a sample of 400 rounds". "Find the best way in" uses the sample too (its routes are pro routes, not the standard ones), shows each route's difference ("3 points easier than the league average") and lists five ways instead of six so the panel still fits. The sample adds 8 MB to the data (1.6 MB a map, defenders only).

### Find the best way in holds up, but it's about the map

For each of the same 50 teams, the route that leads on its older rounds gets 77% of the way on its newer rounds, in the top 1% of all routes there, and the leading way stays in the top three for 48 of 50. But the route that does best against the other 49 teams gets 78% on this team's newer rounds, so the ranking shows what works on the map against anyone; the panel's title says so. Picking and scoring on the same rounds, as an earlier version did, gave 79%.

### Rounds worth watching and the Operator

On the 239 teams with 40 or more defense rounds (team and map pairs, five maps): every main habit is shown for 239 of 239, in 1.7 rounds on average plus 1.2 where they broke a pattern. That is 3.8 minutes of play instead of 5.6 hours of matches, calculated from the real length of each round and each game in the feed (first barrier drop to the last round's end), never estimated. The Operator can be ranked for how far forward it plays for 203 of 239 teams (it needs 5 Operator rounds).

### What changed lately: tested, left out

A mark for habits that are new, growing or fading in the newest third of a team's rounds, only when the change is bigger than chance. Rounds of one match aren't independent, so the test shuffles whole matches. On the real order of matches 1.8% of habits were marked; with the matches shuffled in time, where any mark is chance, 0.9%. Too many marks would be false, so the app doesn't show them.

### The engine and the reports

- The browser engine (TypeScript) and a Python reference give identical results on a shared synthetic fixture, censoring included (`tests/fixtures/contact_cases.json`).
- Nothing touches a wall: routes, improved plans, every recorded position and the map marks, on all five maps (`npm run task:walls`).
- 23 crash reports and 11 scouting reports on all five maps (long names, long events, 0%, 50%, 100%, five players, smokes, filters, a thin team, both sides) are built and checked for overlapping text (`node scripts/report-check.mjs`).

## Limits

- It doesn't predict wins, or what an opponent will do next. It's a rehearsal against what they really did.
- Recorded defenders can't react, so each round stops at the first sighting, and smokes are modeled.
- Positions are known only near real events (84 to 90% of round-seconds), so some sightings are missed.
- Small teams give noisy numbers. The app marks small samples, and Improve and the best way in refuse to call a plan better on fewer than 15 newer rounds.
- Scout shows where a player stood when they used an ability, not where it landed. GRID never records the ultimates of Astra, Jett, Neon, Phoenix and Reyna.
- **It stops at the site.** The score ends when you reach the site unseen. The plant, the post-plant and retakes aren't modeled, so a plan that arrives unseen can still lose the site.
- **No sound.** Recorded defenders react to nothing, including footsteps, abilities and gunfire you'd make; a real defender who hears you rotates or peeks.
- **No rotations.** Each recorded defender moves as they really did in that round, whatever your plan does; a defense that would rotate to your hit doesn't here.
- **Crossfires count fights you could be in, not who wins them.** Sightlines are learned from where kills and hits happened, so "two or more defenders see you" means more than one could shoot at you within a second of the first sighting. It doesn't say who would win the fight, or whether a teammate could trade.
- **The league average is about routes, not teams.** It compares how far a route gets and where it is spotted; the differences that held up on newer rounds are small (see "Team against the league average").
- Five maps: Haven, Lotus, Pearl, Split and Ascent.

## Reproduce

With the data built (see the README): `cd web && npm run numbers`. It re-runs every test above, writes [numbers.md](numbers.md) and fails if this page, the README or the submission text quote a number the tests no longer produce. `npm run numbers:check` does the last two steps only.
