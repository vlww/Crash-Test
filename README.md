# Crash Test

**Rehearse a VALORANT attack against every round an opponent really defended.**

Pick a map, a route and an opponent, then press Launch. The attacker runs the route against every round that team defended on that map, all at once. Each round stops the moment one of their recorded players could have seen you. The result is one number: how far along the route you get, on average, before they spot you. Then *Improve this attack* tries hundreds of other routes and shows the best one, scored on rounds it never used.

Built for Sky's The Limit 2026, the Cloud9 x JetBrains hackathon (Category 1, VALORANT scouting).

![The Lab: an attack on Haven through A Long against G2 Esports](docs/img/lab.png)

## What's in it

- **Lab.** "Attack [Haven] through [A Long] against [G2 Esports]", then Launch. A live count of the rounds that haven't spotted you yet, orange marks where they do, and where they usually spot you (only when one place really is the most common). Draw your own route, add smokes, change timing, send five players, filter rounds. *Improve this attack* shows the better route next to yours.
- **Black Box.** "Where does [team] get spotted on [map]?" Any team's real attacks, each replayed only against rounds its opponent had played *before* that match. One chart of every attack, rounds you can click to replay, and "Try it" to rehearse the same attack in the Lab.
- **Scout.** "How does [team] defend [map]?" One ranked list of habits with their evidence (k of n rounds, and whether it still held in the team's newest rounds), a heatmap of where they use utility, an Operator view with a time slider, and *Every team* for league-wide patterns.
- **Crash Report.** A one-page PDF of a Lab run: the score, the route on the map, where they spot you most with the real rounds behind it, your route against the better one, and the limits.
- **How it works.** A full-screen scrolling story, opened from the **?** at the top right. The app was never given a map: thousands of real fights draw it.

![Black Box and Scout](docs/img/blackbox-scout.png)

| How it works | Crash Report |
|---|---|
| ![The proof step of How it works](docs/img/how-it-works.png) | ![A Crash Report](docs/img/crash-report.png) |

## How it works

1. **Ground.** Walkable ground is wherever players have stood in the recorded rounds, traced into an outline. Bomb sites come from plant positions; their letters and place names come from the public callout list at valorant-api.com.
2. **Sightlines.** Ground is split into 1.5 m cells. Two cells can see each other when enough real kills and gun hits happened between them, spread along each shot, *and* opponents who stood in those cells usually fought. The second rule uses 727 to 1,391 hours of "stood there and nothing happened" per map and removes false sightlines, such as the two spawns. Stored as a bit matrix of about 1 MB per map.
3. **Launch.** Every quarter second, for every recorded round: could a living defender whose position is known (a real sample within 4 s) see the attacker's cell, with no smoke in between? The first time one could, that round has spotted you. A few hundred thousand bit lookups per launch, a few milliseconds.
4. **The score.** Rounds often end, or lose track of a defender, before your route is finished. Those rounds only tell us you weren't spotted *up to there*. A Kaplan–Meier curve over distance along the route combines them, and the headline is its restricted mean: the average share of the route covered before being spotted. Where fewer than 15% of rounds (at least 5) are still being followed, the curve counts as zero, so a few long rounds can't lift the score. A test in `web/tests/progress.test.ts` shows a plan that simply waits for late rounds fooling the old "clean rounds" score (0% to 37.5%) but not this one.
5. **Improve this attack.** Candidates come from real pro routes with a similar start and end, plus time shifts, holds and detours that stay on walkable ground and don't double back. Leave times and holds are capped at what 90% of real pro routes on that map do. The search sees only the opponent's older rounds; the number shown is the score on their newest rounds.

The browser engine (TypeScript) and a Python reference implementation give identical results on a shared synthetic fixture (`tests/fixtures/contact_cases.json`), including the censoring.

## Results

All learned on older matches and measured on newer ones.

| | Haven | Lotus | Pearl |
|---|---:|---:|---:|
| Sightline AUC: a real duel vs another opponent pair at the same moment | 0.930 | 0.932 | 0.924 |
| Real duels covered by a learned sightline | 97.5% | 96.9% | 97.3% |
| Later rounds tested | 2,093 | 1,613 | 853 |

- **Improve this attack holds up on rounds it never saw.** 17 real routes against 30 opponents, 170 searches, scored on 7,096 newer rounds. The original routes got **35%** of the way on average; the better routes got **60%**. An average alternative from the same search got 48%. The better route beat the original in 167 searches and did worse in 3. (`npm run task:search`)
- **Where they spot you.** For real attack paths that ran into a fight, the place where the rehearsal most often spots that path was where the player's first fight really happened 18% / 22% / 32% of the time (Haven / Lotus / Pearl), against 17% / 11% / 14% for always guessing the map's most common place. Barely better on Haven, clearly better on Lotus and Pearl. (`npm run task:score`, details in `docs/score-test.md`)
- **Honest about the trade-off.** Per moment, the new building block ranks danger less sharply than the old exposure measure (AUC 0.60 vs 0.69 on Haven), because it only counts first sightings. It stays ordered: Haven moments rated under 5% led to a kill within 6 s 6.0% of the time, moments of 40% or more 17.0%.

## Limits

- **It doesn't predict wins.** In the quarter of later Haven rounds where the attackers' real paths were most exposed, an attacker died in the first 30 s 75% of the time (vs 47%), but attackers still won 53.5% (vs 52.7%). It measures how far you get before being spotted.
- **It doesn't predict what an opponent will do next.** It's a rehearsal against what they really did.
- **Recorded defenders can't react to you**, so each round stops at the first sighting. Smokes are modeled; the recorded defenders never saw them.
- **GRID records positions only when something happens.** A defender counts as known within 4 s of a real sample, which covers 84–90% of round-seconds, so some sightings are missed.
- **GRID never records the ultimates** of Astra, Jett, Neon, Phoenix and Reyna. Scout says so instead of reporting them as unused.
- **Three maps:** Haven, Lotus and Pearl.

## Run it

You need Python 3.14 with [uv](https://docs.astral.sh/uv/), Node 24, and the hackathon data repository cloned **next to** this one:

```
hackathon/
├── stl-hackathon-2026-grid-starter/   (GRID data, never commit it)
└── Crash-Test/                        (this repo)
```

If the data repository isn't next to this one, run `export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter` (the folder that contains `meta/` and `val/`) in the same shell before the commands below. Everything the pipeline writes goes to `data/`, which git ignores; the app shows no map until `data/build/` exists.

```bash
# 1. pipeline: about 2.5 minutes to extract, 4 to build three maps, 1 to evaluate (14-core laptop)
cd pipeline
uv sync
uv run python run.py extract                              # stream the feeds once -> data/cache/
uv run python run.py build                                # per-map bundles -> data/build/
uv run python run.py evaluate --maps haven,lotus,pearl    # sightline tests -> data/build/how.json
uv run python -m ct.league                                # league-wide Scout rows -> data/build/league.json

# 2. app
cd ../web
npm install
npm run task:blackbox     # every team's attacks, replayed -> data/build/<map>/blackbox/
npm run task:search       # Improve this attack on unseen rounds -> data/build/search-eval.json
npm run minimaps          # optional, needs internet: official minimaps from valorant-api.com (not committed)
npm run dev               # http://localhost:5199
```

Add `?demo=1` to the URL for a fixed, repeatable 2½-minute sequence for recording; it presses Launch within 5 s.

**Tests:** `cd pipeline && uv run pytest` (pipeline and parity) and `cd web && npm test` (engine parity, the score and its exploit test, the Black Box date guard). `npm run task:score` and `npm run task:walls` rerun the score evaluation and check that no preset or improved route crosses a wall.

**Hosted demo:** `npm run build:demo` copies only the processed files for the teams in `demo.config.json` (10 per map, 30 matchups; never GRID's originals) into `web/public/data` and builds `web/dist`. The first screen fetches only what it shows (about 2 MB) and each matchup loads when picked. Nothing is deployed automatically.

## Credits and license

Code is MIT licensed (see `LICENSE`). Match data provided by GRID, used under the hackathon data license and never included in this repository. Place names and the optional minimaps come from valorant-api.com, a community API. Font: Archivo (SIL Open Font License). This project isn't endorsed by Riot Games, Cloud9 or JetBrains. VALORANT is a trademark of Riot Games, Inc.
