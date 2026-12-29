# Crash Test

**Pro VALORANT coaches plan their attack on a whiteboard and only find out on stage whether it gets past the opponent's defense. They have hours of match video and no way to try the plan first. Crash Test runs the plan against every round that opponent really defended, so the coach can decide which way in, when to go and where to smoke before the match, not during it.**

**On rounds it never saw, it took 280 attacks from 33% to 71% of the way before the opponent spotted them.**

**Live demo: [crash-test-cloud9.vercel.app](https://crash-test-cloud9.vercel.app)**, in Chrome on a computer. No account needed.

<!-- Video link goes here once it's up. -->

For a coach, in three lines:
- Test your attack against what this opponent really did, and get a better plan, checked on their newest rounds (a plan tuned on other teams does as well, so the gain is in the plan, not in this opponent).
- Scout their habits, their Operator and the few rounds worth watching, each with the rounds it's based on.
- Print a one-page report for the meeting.

Built for Sky's The Limit 2026, the Cloud9 x JetBrains hackathon (Category 1, VALORANT scouting).

![One example: an attack into C around G2's Razorvine, from 27% to 85% of the way on their newest 42 rounds](docs/submission/img/5-lab-beat-setup.jpg)

*One example (above), as the build shows it: through C Garage against G2, Launch gets 28% of the way (League average: 36%), and two or more defenders see you in 22 of 130 rounds. Around their Razorvine at C Window, Improve takes it from 27% to 85% of the way on G2's newest 42 rounds, or 66% without the smokes it added. The 33% to 71% above is the average over 280 attacks.*

| Category 1 asks for | Where it is |
|---|---|
| Tactical scouting | **Scout**: habits with their evidence, filters, the rounds worth watching, a scouting report |
| Utility placement | **Scout**: one ability at a time on the map, where the player stood; **Beat this setup** tests an attack around it |
| Operator profiler | **Scout, Operator**: how often, who holds it, where it stands as the round goes on, how far forward |

The full table, with every goal, is in [docs/submission/requirements.md](docs/submission/requirements.md).

## What's in it

Three pages, one question each, and two printable reports.

- **Lab: "Attack [Haven] through [C Garage] against [G2 Esports]."** Launch runs the route against every round G2 defended on Haven, all at once; each round stops the moment one of their recorded players could have seen you. The result is how far you get, on average, before they spot you, with the league average beside it ("League average: 36%. G2 is about 5 points harder."), the league average beside the place they usually spot you, and crossfires ("Two or more defenders see you in 22 of 130 rounds"). Every edit (a dragged waypoint, a smoke placed where you click, a later start, a teammate, a filter such as their latest line-up) updates it at once: "43% to 52%".
  - **Improve this attack** searches routes, timing and up to two smokes on the opponent's older rounds and shows the better plan, scored on their newest rounds, with the same plan's result without the smokes it added. Tuning on this opponent adds nothing measurable: a plan tuned on other teams scores as well (see Results).
  - **Find the best way in** ranks every real pro route to every site, picked on older rounds and scored on newer ones, with each route's difference from the league average.
- **Scout: "How does [G2] [defend] [Haven]?"** Three views over the same rounds and one filter panel (their latest line-up in one click, when, buy, players, agents, comp, patch, weapon, ability), which always says how many rounds are left.
  - **Habits** with their evidence ("Vyse Razorvine at C Window, 59 of 130 rounds"), one ability at a time on the map. Select one and **Beat this setup** opens the Lab with it as an area and searches for a way around it.
  - **Operator**: how often (and the Odin), who holds it, where it stands as the round goes on, and how far forward compared with every other team.
  - **Watch**: the few rounds that show every main habit, plus one or two where they broke the pattern, with event, date, opponent, map number, round and the time on the round clock. A click replays the round on our map. For G2 on Haven: "3 min of play instead of 9 hours of 12 matches."
- **Black Box: "Where does [Sentinels] get spotted on [Lotus]?"** Any team's real attacks, each replayed only against rounds its opponent had played before that match, ranked by place.
- **Crash Report** (Lab) and **scouting report** (Scout): one US Letter page each, fits A4, with the evidence behind every line.
- **How It Works** (the **?** at the top right): the story in eleven steps, one scroll each. The app was never given a map: thousands of real fights draw it.

| Scout: habits | Scout: rounds to watch |
|---|---|
| ![G2's habits on Haven, the Razorvine selected](docs/submission/img/2-scout-habits.jpg) | ![The rounds worth watching, one replaying](docs/submission/img/4-scout-watch.jpg) |
| **How It Works** | **The reports** |
| ![The fights glowing into the map](docs/submission/img/6-how-it-works.jpg) | ![A Crash Report and a scouting report](docs/submission/img/8-reports.jpg) |

## How it works

The short version is below; [docs/methodology.md](docs/methodology.md) has the method, every test with its sample size, and the limits.

1. **Ground.** Walkable ground is wherever players have stood in the recorded rounds, traced into an outline. Sites come from plant positions; place names from the public callout list at valorant-api.com.
2. **Sightlines.** Two 1.5 m cells can see each other when enough real kills and hits happened between them and opponents who stood there usually fought. Stored as a bit matrix of about 1 MB per map.
3. **Launch.** Every quarter second, for every recorded round: could a living defender whose position is known see the attacker's cell, with no smoke in between? A few hundred thousand bit lookups: the result is ready in a few milliseconds, which is why every edit updates at once; the launch animation then plays it out in about seven seconds.
4. **The score.** A Kaplan–Meier curve over distance along the route, so rounds that end early count up to where they ended; the headline is the average share of the route covered before being spotted.
5. **Improve and the best way in** choose on the opponent's older two thirds of rounds and report on the newest third, which they never used.
6. **Scout** counts every habit in the rounds they played that agent, and treats a setup as an area, because GRID records where the player stood, not where the ability landed.

## Results

In plain words: the app learns who can see whom on older matches and gets it right on newer ones; the better plans it suggests hold up on rounds they were never chosen on; and it says so when something didn't hold up. Everything is learned or chosen on older matches and measured on newer ones, and `npm run numbers` reproduces it all.

| | Haven | Lotus | Pearl | Split | Ascent |
|---|---:|---:|---:|---:|---:|
| Sightline AUC: a real duel vs another opponent pair at the same moment | 0.930 | 0.932 | 0.924 | 0.940 | 0.919 |
| Real duels covered by a learned sightline | 97.5% | 96.9% | 97.3% | 98.1% | 96.8% |
| Later rounds tested | 2,093 | 1,613 | 853 | 1,145 | 892 |

- **Improve this attack holds up on rounds it never saw.** 28 real routes against the 50 opponents with the most rounds (ten per map): 280 searches, scored on 10,626 newer rounds. Original routes got 33% of the way; the better plans 71%, or 57% with route and timing alone. An average alternative from the same search got 45%. The better plan won in 278 of 280. Where the search added smokes, the same plans without them got 57%, so the smokes carry much of the gain, and they are modeled (the recorded defenders never saw them). Against every team in the picker (2,169 searches), 1,389 have too few rounds to test (245 of the 384 teams), and the Lab says so; it finds a better plan in 730 of the other 780 and nothing in 50.
- **It isn't about the opponent.** On each team's unseen rounds, a plan tuned on all the other teams (the same number of rounds, from the same period) got 70% of the way, against 68% for a plan tuned on that team, across 141 teams. The gain comes from the map and the plan, not from reading this opponent (`npm run task:opponent`, details in the methodology).
- **A team's difference from the league average holds up, a little.** Planned and committed before it ran: does a team's difference from the league average on its older rounds predict its difference on its newer rounds? Yes, for how far a route gets and for where it is spotted (141 teams, 28 routes; both 95% intervals, resampled by match, exclude zero), but the differences are small: the squared error drops 8% and 5%. The Lab shows the difference pulled toward the league average for small samples (`npm run task:league`).
- **Find the best way in holds up, but it's about the map.** The route that leads on a team's older rounds gets 77% of the way on its newer rounds (top 1% of all routes) and the leading way stays in the top three for 48 of 50 teams. The route best against the other 49 teams does as well (78%), so the panel is titled for the map.
- **Rounds worth watching.** Across 239 teams, every main habit is shown in 3.8 minutes of play instead of 5.6 hours of matches on average, from the real lengths in the feed.
- **Where they spot you.** The place the rehearsal most often spots a real attack path was where that player's first fight really happened 19% / 23% / 31% / 29% / 39% of the time (Haven / Lotus / Pearl / Split / Ascent), against 17% / 11% / 14% / 15% / 23% for always guessing the most common place.
- **Honest about the trade-off.** Per moment, the building block ranks danger less sharply than the old exposure measure (AUC 0.60 vs 0.69 on Haven). It stays ordered: Haven moments rated under 5% led to a kill within 6 s 6.1% of the time, moments of 40% or more 17.7%.
- **Tested and left out:** marks for habits that changed lately. They weren't clearly more common than with the matches shuffled in time (see the methodology).

## Limits

- **It doesn't predict wins.** In the quarter of later Haven rounds where the attackers' real paths were most exposed, an attacker died in the first 30 s 75% of the time (vs 47%), but attackers still won 53.5% (vs 52.7%).
- **It doesn't predict what an opponent will do next.** It's a rehearsal against what they really did.
- **Recorded defenders can't react to you**, so each round stops at the first sighting. Smokes are modeled: the recorded defenders never saw them, which is why a well-placed smoke helps so much.
- **GRID records positions only when something happens.** A defender counts as known within 4 s of a real sample (84–90% of round-seconds), so some sightings are missed. Positions that land inside a wall move to the nearest floor within 2 m or are dropped (0.6%).
- **Small samples.** Under 20 rounds the filter button turns amber; Improve and the best way in won't call a plan better on fewer than 15 newer rounds.
- **Scout shows where the player stood**, not where the ability landed, and GRID never records the ultimates of Astra, Jett, Neon, Phoenix and Reyna.
- **Five maps:** Haven, Lotus, Pearl, Split and Ascent.

## Built with JetBrains

- **WebStorm** for the whole project, with shared run configurations in `.run/`: open the folder and press Run on **Pipeline: build**, **App**, **Checks**, **Unit tests (Vitest)**, **Pipeline: lint and tests**, **Demo build** or **Numbers**.
- **JetBrains Air** ran the coding agent (Claude Code) as an agent session on the project.
- **Junie** works in its own git worktrees on separate tasks (UI tests, sharing a plan as a link, Split and Ascent), following `.junie/guidelines.md`, the project's real rules.
- The full account, with what each tool did, is in [AI_SHOWCASE.md](AI_SHOWCASE.md).

## Run it

You need Python 3.14 with [uv](https://docs.astral.sh/uv/), Node 24, and the hackathon data repository cloned **next to** this one:

```
hackathon/
├── stl-hackathon-2026-grid-starter/   (GRID data, never commit it)
└── Crash-Test/                        (this repo)
```

If the data repository isn't next to this one, run `export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter` (the folder that contains `meta/` and `val/`) in the same shell. Everything the pipeline writes goes to `data/`, which git ignores; without `data/build/` the app explains what's missing.

```bash
# 1. pipeline: extract once, build all five maps, and evaluate sightlines on later matches
cd pipeline
uv sync
uv run python run.py extract                              # stream the feeds once -> data/cache/
uv run python run.py build                                # per-map bundles and coach data -> data/build/
uv run python run.py evaluate --maps haven,lotus,pearl,split,ascent  # sightline tests -> data/build/how.json
uv run python -m ct.league                                # league-wide Scout rows -> data/build/league.json

# 2. app
cd ../web
npm install
npm run task:blackbox     # every team's attacks, replayed -> data/build/<map>/blackbox/
npm run task:search       # Improve this attack on unseen rounds -> data/build/search-eval.json
npm run task:league       # the league average test, and the league files the Lab uses -> data/build/
npm run dev               # http://localhost:5199
```

In WebStorm, the shared run configurations in `.run/` do the same (see Built with JetBrains above).

Add `?demo=1` to the URL for a fixed, repeatable sequence for recording the video (it follows `docs/submission/video-script.md`).

**Tests:** `npm run check` (types, lint, and unit tests: engine parity, the score and its exploit test, the winner pick, setup areas, the coach numbers, How It Works' one-step scrolling, the report's overlap check) and, in `pipeline/`, `uv run ruff check . && uv run pytest`. Both run in CI (`.github/workflows/checks.yml`) without the match data.

With the data built: `npm run numbers` re-runs every test that produces a published number (about 10 minutes on a 14-core laptop, including a rebuild of `web/dist` to read the demo from it) and checks that the README and docs agree, `npm run task:walls` checks that nothing sits on a wall, and `npm run test:ui` (Junie's suite, `tests/ui/`) opens every page, menu, panel and How It Works step at nine window sizes (five wide, and four narrow ones down to 768x1024 where pages stack and may scroll) and checks scrolling, clipped, covered or overlapping text, the side panel's band staying off the map, and keyboard reach. With the app running (`web/scripts/`):

| Script | Checks |
|---|---|
| `report-check.mjs` | 34 crash and scouting reports on all five maps, no overlapping text, rendered to PNG |
| `audit.mjs` | every screen, menu and panel at six window sizes: nothing clipped, nothing off screen, no stranded words |
| `a11y.mjs` | axe-core (WCAG 2.1 AA) on every main state, and a visible focus ring on every control reached with Tab |
| `contrast.mjs` | text contrast measured on the rendered page, where the sky is a canvas a checker can't see |
| `resilience.mjs` | no blank screen with no data, no network, an old browser or a slow connection |
| `how-steps.mjs` | How It Works: one slide per gesture (a flick, a steady, slow, uneven or 5 s scroll, one huge delta), down and up, and two gestures 600 ms apart are two; keys, dots and touch |
| `share-link.mjs` | Copy link: every part of a plan comes back in a fresh browser, and broken links fall back safely |
| `demo-captions.mjs` | `?demo=1`: every caption on one line, covering nothing, and the report's close-ups |
| `first-minute.mjs` | the first minute as a new visitor, five times, with real clicks |
| `perf.mjs` | frame times of every animation and the speed of edits, Improve and the best way in (on the production build) |

**Build:** `npm run build` copies only the processed files for the teams in `demo.config.json` (never GRID's originals) into `web/public/data` and builds `web/dist`. It ships 120 pro routes per site (360 pro routes on Haven, against 1,200 in the full data), so Improve there can find a different plan than the evaluations, which use them all; the demo's numbers above are the build's, and `npm run numbers` reads them from the build itself. The folder runs from any static server at its root (for example `cd web/dist && python3 -m http.server`) with its data included: about 86 MB, 84 MB of it data. The first screen fetches about 2 MB; each matchup loads when picked. Without the data built (as in CI) it builds the app alone. Nothing is deployed automatically.

**Recording:** `?demo=1` plays the video's sequence by itself; `?demo=1&captions=0` plays it with no captions. `window.__demo` gives `{ step, of, name, done }`. All its timing comes from `setTimeout`, `requestAnimationFrame` and `performance.now`, so a recorder that controls the clock controls the demo, and a step that waits (for the search worker or the report) pushes the rest back instead of rushing them. `node scripts/demo-repeat.mjs` plays it twice and checks both runs say and show the same at every step.

## Credits and license

Code is MIT licensed (see `LICENSE`). Match data provided by GRID, used under the hackathon data license and never included in this repository. Place names come from valorant-api.com, a community API. Smoke sizes and durations from the VALORANT wiki (Dark Cover) and GameRiv's smoke table. Font: Archivo (SIL Open Font License). This project isn't endorsed by Riot Games, Cloud9 or JetBrains. VALORANT is a trademark of Riot Games, Inc.
