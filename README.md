# Crash Test

**Rehearse a VALORANT attack against every round an opponent really defended.**

Pick a map, a route and an opponent, then press Launch. The attacker runs the route against every round that team defended on that map, all at once. Each round stops the moment one of their recorded players could have seen you. The result is one number: how far along the route you get, on average, before they spot you. Then *Improve this attack* tries hundreds of other plans, smokes included, and shows the best one, scored on rounds it never used.

Built for Sky's The Limit 2026, the Cloud9 x JetBrains hackathon (Category 1, VALORANT scouting).

![The Lab: an attack on Haven through A Long against G2 Esports, improved](docs/img/lab.png)

## What's in it

- **Lab.** "Attack [Haven] through [A Long] against [G2 Esports]", then Launch. A live count of the rounds that haven't spotted you yet, defenders shown only when they spot you, and where they usually spot you (only when one place really is the most common). Every edit (a dragged waypoint, a smoke placed where you click, a later start, a teammate, a filter) updates the result at once and shows before and after: "43% to 52%".
- **Improve this attack.** Searches routes, timing and up to two smokes on the opponent's older rounds, then shows the better plan next to yours, scored on their newest rounds. The smokes land on the map, the sightlines through them are cut, and the number climbs. When nothing does better it says so and offers a next step.
- **Find the best way in.** The first choice in the route menu. Every real pro route we have, to every site, run against the chosen team at once and ranked ("A Long gets 69% of the way"). Click one to load it.
- **Black Box.** "Where does [team] get spotted on [map]?" Any team's real attacks, each replayed only against rounds its opponent had played *before* that match. One ranked chart of places; click one to see those attacks on the map and try the newest in the Lab.
- **Scout.** "How does [team] defend [map]?" One ranked list of habits with their evidence ("30 of 38 rounds", "9 of the newest 12"), one ability at a time on the map as crisp squares with the top spots marked, an Operator view with a time slider, and *Every team* for league-wide patterns.
- **Crash Report.** A one-page PDF (US Letter, fits A4) of a Lab run: the score, everything in the plan, the route (and the improved one) on the map, where they spot you most with real rounds behind it, and the rounds still unseen along the route.
- **How It Works.** A full-screen scrolling story, opened from the **?** at the top right. The app was never given a map: thousands of real fights draw it.

![Black Box and Scout](docs/img/blackbox-scout.png)

| How It Works | Crash Report |
|---|---|
| ![The fights glowing in How It Works](docs/img/how-it-works.png) | ![A Crash Report](docs/img/crash-report.png) |

## How it works

1. **Ground.** Walkable ground is wherever players have stood in the recorded rounds, traced into an outline. Bomb sites come from plant positions; their letters and place names come from the public callout list at valorant-api.com.
2. **Sightlines.** Ground is split into 1.5 m cells. Two cells can see each other when enough real kills and gun hits happened between them, spread along each shot, *and* opponents who stood in those cells usually fought. The second rule uses 727 to 1,391 hours of "stood there and nothing happened" per map and removes false sightlines, such as the two spawns. Stored as a bit matrix of about 1 MB per map.
3. **Launch.** Every quarter second, for every recorded round: could a living defender whose position is known (a real sample within 4 s) see the attacker's cell, with no smoke in between? The first time one could, that round has spotted you. A few hundred thousand bit lookups per launch, a few milliseconds.
4. **The score.** Rounds often end, or lose track of a defender, before your route is finished. Those rounds only tell us you weren't spotted *up to there*. A Kaplan–Meier curve over distance along the route combines them, and the headline is its restricted mean: the average share of the route covered before being spotted. Where fewer than 15% of rounds (at least 5) are still being followed, the curve counts as zero, so a few long rounds can't lift the score. A test in `web/tests/progress.test.ts` shows a plan that simply waits for late rounds fooling the old "clean rounds" score (0% to 37.5%) but not this one.
5. **Improve this attack.** Candidates come from real pro routes with a similar start and end, plus time shifts, holds and detours that stay on the floor and don't double back. Leave times and holds are capped at what 90% of real pro routes on that map do. For the strongest routes it then tries one smoke and a second one, on the sightlines that spot them. Everything is picked on the opponent's older two thirds of rounds; a plan wins only if it gains in each of three chronological slices of those rounds, also with its timing 1.5 s early or late. The number shown is the score on their newest third, and a plan counts as better only when it gains 2 points or more there.
6. **Smokes.** A smoke is a 4.1 m circle (Omen's Dark Cover and Brimstone's Sky Smoke) that blocks every sightline through it for 15 s, and can't be up before 0:03. Yours go up just before the sightlines through them would first spot you.

The browser engine (TypeScript) and a Python reference implementation give identical results on a shared synthetic fixture (`tests/fixtures/contact_cases.json`), including the censoring.

## Results

All learned on older matches and measured on newer ones.

| | Haven | Lotus | Pearl | Split | Ascent |
|---|---:|---:|---:|---:|---:|
| Sightline AUC: a real duel vs another opponent pair at the same moment | 0.930 | 0.932 | 0.924 | 0.940 | 0.919 |
| Real duels covered by a learned sightline | 97.5% | 96.9% | 97.3% | 98.1% | 96.8% |
| Later rounds tested | 2,093 | 1,613 | 853 | 1,145 | 892 |

- **Improve this attack holds up on rounds it never saw.** 17 real routes against the 30 opponents with the most rounds, 170 searches, scored on 7,096 newer rounds, run exactly as the Lab runs it. The original routes got **36%** of the way on average; the better plans got **74%**, or **60%** with route and timing alone. An average alternative from the same search got 48%. The better plan beat the original in 170 of 170 searches. Against every team in the picker (1,419 searches): 857 have too few rounds to test (under 15 newer or 30 older rounds; 150 of the 251 teams), and the Lab says so. Of the other 562, it finds a better plan in 536 and nothing in 26. (`npm run task:search`)
- **Find the best way in holds up, but it isn't about the team.** For each of those 30 teams, the route that leads on its older rounds lands in the top 1% of all routes on its newer rounds (75% of the way), and the leading way in stays in the top three for 28 of 30. The route that does best against the other 29 teams does just as well (75%), so the ranking shows what works on the map against anyone; the Lab says so. (`npm run task:ways`)
- **Where they spot you.** For real attack paths that ran into a fight, the place where the rehearsal most often spots that path was where the player's first fight really happened 19% / 23% / 31% of the time (Haven / Lotus / Pearl), against 17% / 11% / 14% for always guessing the map's most common place. Barely better on Haven, clearly better on Lotus and Pearl. (`npm run task:score`, details in `docs/score-test.md`)
- **Honest about the trade-off.** Per moment, the new building block ranks danger less sharply than the old exposure measure (AUC 0.60 vs 0.69 on Haven), because it only counts first sightings. It stays ordered: Haven moments rated under 5% led to a kill within 6 s 6.1% of the time, moments of 40% or more 17.7%.

## Limits

- **It doesn't predict wins.** In the quarter of later Haven rounds where the attackers' real paths were most exposed, an attacker died in the first 30 s 75% of the time (vs 47%), but attackers still won 53.5% (vs 52.7%). It measures how far you get before being spotted.
- **It doesn't predict what an opponent will do next.** It's a rehearsal against what they really did.
- **Recorded defenders can't react to you**, so each round stops at the first sighting. Smokes are modeled: the recorded defenders never saw them, which is why a well-placed smoke helps so much.
- **GRID records positions only when something happens.** A defender counts as known within 4 s of a real sample, which covers 84–90% of round-seconds, so some sightings are missed. Between samples the tracks use straight lines; a position that lands inside a wall moves to the nearest floor within 2 m, or is dropped (0.6% of positions).
- **Small samples.** A team with few rounds gives noisy numbers; the Lab and Scout mark small samples, and Improve won't call a plan better on fewer than 15 newer rounds. Rounds that end early count up to where they ended.
- **Filters change the sample.** "Last 6 months", "Operator rounds", a Scout habit or a Black Box date all narrow the rounds, and the report lists which were on.
- **GRID never records the ultimates** of Astra, Jett, Neon, Phoenix and Reyna. Scout says so instead of reporting them as unused. Scout's marks show where the player stood, not where the utility landed.
- **Five maps:** Haven, Lotus, Pearl, Split and Ascent.

## Run it

You need Python 3.14 with [uv](https://docs.astral.sh/uv/), Node 24, and the hackathon data repository cloned **next to** this one:

```
hackathon/
├── stl-hackathon-2026-grid-starter/   (GRID data, never commit it)
└── Crash-Test/                        (this repo)
```

If the data repository isn't next to this one, run `export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter` (the folder that contains `meta/` and `val/`) in the same shell before the commands below. Everything the pipeline writes goes to `data/`, which git ignores; the app shows no map until `data/build/` exists.

```bash
# 1. pipeline: extract once, build all five maps, and evaluate sightlines on later matches
cd pipeline
uv sync
uv run python run.py extract                              # stream the feeds once -> data/cache/
uv run python run.py build                                # per-map bundles -> data/build/
uv run python run.py evaluate --maps haven,lotus,pearl,split,ascent  # sightline tests -> data/build/how.json
uv run python -m ct.league                                # league-wide Scout rows -> data/build/league.json

# 2. app
cd ../web
npm install
npm run task:blackbox     # every team's attacks, replayed -> data/build/<map>/blackbox/
npm run task:search       # Improve this attack on unseen rounds -> data/build/search-eval.json
npm run dev -- --port 5299  # http://localhost:5299
```

Add `?demo=1` to the URL for a fixed, repeatable 2½-minute sequence for recording: Launch within 4 s, Improve with smokes, a smoke of your own, Find the best way in, then Black Box, Scout and How It Works.

**Tests:** `cd pipeline && uv run pytest` (pipeline and parity) and `cd web && npm test` (engine parity, the score and its exploit test, the winner pick, positions inside walls, the report's overlap check). With the data built: `npm run task:walls` (nothing on a wall: routes, improved plans, every recorded position and the map marks), `npm run task:score`, `npm run task:ways`, and, with the app running, `node scripts/report-check.mjs` (18 Crash Reports, no overlapping text) and `node scripts/audit.mjs` (every screen at five window sizes).

**Hosted demo:** `npm run build:demo` copies only the processed files for the teams in `demo.config.json` (10 per map, 30 matchups; never GRID's originals) into `web/public/data` and builds `web/dist`. The first screen fetches only what it shows (about 2 MB) and each matchup loads when picked. Nothing is deployed automatically.

## Credits and license

Code is MIT licensed (see `LICENSE`). Match data provided by GRID, used under the hackathon data license and never included in this repository. Place names come from valorant-api.com, a community API. Smoke sizes and durations from the VALORANT wiki (Dark Cover) and GameRiv's smoke table. Font: Archivo (SIL Open Font License). This project isn't endorsed by Riot Games, Cloud9 or JetBrains. VALORANT is a trademark of Riot Games, Inc.
