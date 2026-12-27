# Crash Test

**Test your attack against real pro rounds before you play it.**

A coach draws a VALORANT attack on a map and presses Launch. It runs against every round that opponent really defended on that map, all at once. The moment a recorded defender could have seen the attacker, that round crashes and drops away. What's left is a number anyone understands: *"10 of 130 rounds stayed clean."* Then the coach improves the plan: leave later, drop a smoke, or let the app try hundreds of variations and show the best one, scored on rounds it never saw.

Built for Sky's The Limit 2026, the Cloud9 x JetBrains hackathon (Category 1, VALORANT scouting).

![The Lab: an attack on Haven against G2 Esports' 130 recorded defending rounds](docs/img/lab.png)

## What's in it

- **Lab.** Draw or load a real pro attack, drag its points, set when to leave and where to hold, drop smokes, and watch every recorded round run at once. Click any crash to replay that real round. *Improve this attack* searches variations on the opponent's older rounds and reports the winner's score on their newer ones. Team mode runs up to five routes and shows who gets caught first. Filters: map, opponent, last 6 months, only rounds where they had an Operator (the long-range sniper rifle).
- **Black Box.** Cloud9's and Cloud9 GC's real attacks, replayed against only what each opponent had shown *before* that match: where each player got caught, patterns across matches, and the cases where the engine was wrong.
- **Scout.** Where a team puts utility (traps first, then recon, smokes, stalls, flashes), filterable by side, player, patch and round time; an Operator profile; and findings that each show their evidence, the league rate, and whether they held up in the team's newer rounds. Any finding opens in the Lab as "attack into this".
- **Crash Report.** A one-page vector PDF: altitude score, map with the route, the three most dangerous moments with real-round evidence, original vs improved, sample size and limits, and a *cleared for takeoff* or *grounded* stamp.
- **How it works.** The app was never given a map: kill lines accumulate until the corridors appear, followed by the honest test results.

## How it works

1. **Ground.** Walkable ground is wherever players have stood (4.3 million position samples on Haven). It's traced into a smooth outline. Bomb sites come from 5,650 plant positions, and their letters are checked against the public callout list.
2. **Sightlines.** Walkable ground is split into 1.5 m cells. Two cells can see each other when enough real kills and gun hits happened between them (spread along each shot), *and* opponents who stood in those two cells usually fought. That second rule uses 1,391 hours of "stood there and nothing happened" on Haven. It removed false sightlines such as the two spawns at round start. Stored as a bit matrix, under 1 MB per map.
3. **Rehearsal.** Every quarter second, for every recorded round: is a living defender, whose position is known within 4 s, able to see the attacker's cell, with no smoke on the line between them? The first hit crashes the round. That's about 200,000 bit lookups per launch, so dragging re-scores everything on every frame.
4. **Improve this attack.** Candidates come from real pro routes with a similar start and end, plus time shifts, holds and detours that stay on walkable ground. A few generations keep the best and mutate them. The search sees only the opponent's older two thirds of rounds, and the number shown is the score on the newest third.

The browser engine (TypeScript) and a Python reference implementation give identical results on a shared synthetic fixture (`tests/fixtures/contact_cases.json`).

## Results (all learned on older matches, measured on newer ones)

| | Haven | Lotus | Pearl |
|---|---:|---:|---:|
| Sightline AUC: real duel vs another opponent pair at the same moment | 0.930 | 0.932 | 0.924 |
| Real duels covered by a learned sightline | 97.5% | 96.9% | 97.3% |
| Later rounds tested | 2,090 | 1,608 | 853 |

- **Risk is calibrated.** On Haven, moments rated 0–20% risk led to a gunfight within 6 s 11% of the time; 60–80% led to one 45% of the time (101,000+ attacker moments).
- **Improve this attack holds up on unseen rounds.** 17 real routes × 30 opponents = 170 searches, scored on 7,096 rounds the searches never saw. Clean rounds went from **10.0% to 20.7%**; an average alternative scored 15.6%. The winner beat the original in 146 searches and did worse in 13.
- **On Cloud9's own matches**, using only data from before each match, moments rated 0–20% risk led to a kill involving that player within 6 s 3.1% of the time, rising to 11.8% at 40–60% and 20.7% at 80–100% (203 moments).

## Limits

- **It doesn't predict wins.** In Haven's riskiest quarter of later rounds an attacker died in the first 30 s 75% of the time (vs 47%), but attackers won 53.5% (vs 52.7%). It measures the chance of getting caught.
- **It doesn't predict what an opponent will do next.** It's a rehearsal against what they really did.
- **Recorded defenders can't react**, so each round stops at first contact, and smokes are modelled.
- **GRID records positions only when something happens.** A defender counts as known within 4 s of a real sample, which covers 84–90% of round-seconds, so some contacts are missed.
- **Three maps:** Haven, Lotus, Pearl. On Lotus, risk calibration is flatter above 20%.

## Run it

You need Python 3.14 with [uv](https://docs.astral.sh/uv/), Node 24, and the hackathon data repository cloned **next to** this one:

```
hackathon/
├── stl-hackathon-2026-grid-starter/   ← GRID data (never commit it)
└── Crash-Test/                        ← this repo
```

Set `STL_DATA_DIR` if the data lives elsewhere. Everything the pipeline writes goes to `data/`, which git ignores.

```bash
# 1. pipeline: about 3 minutes to extract, 5 to build three maps, 4 to evaluate (14-core laptop)
cd pipeline
uv sync
uv run python run.py extract                 # stream the feeds once -> data/cache/
uv run python run.py build                   # per-map bundles -> data/build/
uv run python run.py evaluate --maps haven,lotus,pearl   # honest test numbers -> data/build/how.json

# 2. app
cd ../web
npm install
npm run task:blackbox                        # Cloud9 replays -> data/build/blackbox.json
npm run task:search                          # search holdout -> data/build/search-eval.json
npm run dev                                  # http://localhost:5199
```

Add `?demo=1` to the URL for a fixed, repeatable sequence for recording.

**Tests:** `cd pipeline && uv run pytest` (pipeline and parity) and `cd web && npm test` (engine parity, Black Box date guard).

**Hosted demo:** `npm run build:demo` copies only the matchups listed in `demo.config.json` (processed files, never GRID's originals) into `web/public/data` and builds `web/dist`. Nothing is deployed automatically.

## Credits and license

Code is MIT licensed (see `LICENSE`). Match data provided by GRID, used under the hackathon data license and never included in this repository. Place names come from the community callout list at valorant-api.com. Fonts: Archivo and Departure Mono (SIL Open Font License). This project isn't endorsed by Riot Games, Cloud9 or JetBrains. VALORANT is a trademark of Riot Games, Inc.
