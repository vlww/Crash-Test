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

**Without the smokes.** The search added smokes to 274 of the 280 better plans. The same plans with those smokes taken out, on the same newer rounds, got 57% of the way, against 71% with them; in 88 of 274 the smokes make up most of the gain. The Lab and the Crash Report show this number for every better plan with added smokes ("Without smokes: 51%"), and say so plainly when the smokes do most of the work. Smokes are modeled: the recorded players never saw them and can't react, which is why a well-placed smoke helps so much.

### It isn't about the opponent

Run once, offline (`npm run task:opponent`). For each of the 141 teams with enough rounds to test (30 older and 15 newer, the Lab's rule) and each preset route on its map, two plans were scored on the team's newer rounds, which neither search saw:
- tuned on the team: Improve exactly as the Lab runs it, on the team's older rounds;
- tuned on everyone else: the same search on the same number of rounds, drawn at random from all the other teams on that map and played before the team's cut date.

Across 141 teams (780 comparisons), the plan tuned on the team got 68% of the way and the plan tuned on everyone else 70%. Per team, tuning on the team itself was -2.0 points (-3.4 to -0.7), a 95% bootstrap interval over teams; 54, 74 and 13 teams did better with their own plan, with the others' plan and the same. Both searches score the original route identically on the same rounds (checked on every comparison). So Improve's gain comes from the map and the plan, not from reading this opponent: nothing in the app, the reports or these documents should be read as a plan made for a weakness of this team. Launch and Scout are different: they show what this team really did, and that is specific to them.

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
- Three maps: Haven, Lotus and Pearl.

## Reproduce

With the data built (see the README): `cd web && npm run numbers`. It re-runs every test above, writes [numbers.md](numbers.md) and fails if this page, the README or the submission text quote a number the tests no longer produce. `npm run numbers:check` does the last two steps only.
