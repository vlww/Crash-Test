![Crash Test](devpost/banners/hero.avif)

> **Crash Test** tests a VALORANT attack against every round the opponent really defended on that map: how far you get before they spot you, where they spot you, and a better plan, scored on rounds the search never used. A Python pipeline learns each map from GRID's match feeds, and a TypeScript engine runs every round in your browser in a few milliseconds.

| Live demo | Write-up | Methodology | AI workflow |
|:---:|:---:|:---:|:---:|
| [**Open Crash Test**](https://crash-test-cloud9.vercel.app) | [Devpost write-up](devpost/DEVPOST.md) | [How every number was tested](docs/methodology.md) | [AI_SHOWCASE.md](AI_SHOWCASE.md) |

![Launching an attack against G2's rounds on Haven](devpost/clips/launch.avif)
*Launch: one route against all 130 rounds G2 defended on Haven at once. Each round stops at the first moment one of their recorded players could have seen you.*

<!-- Video link goes here once it's up. -->

Built for Sky's The Limit 2026, the Cloud9 x JetBrains hackathon (Category 1, VALORANT scouting). The live demo runs in Chrome on a computer, with no account.

**Contents:** [What it does](#what-it-does) · [Quick start](#quick-start) · [Architecture](#architecture) · [Under the hood](#under-the-hood) · [Technology](#technology) · [Testing](#testing) · [Limits](#limits) · [Credits](#credits-and-license)

---

![What it does](devpost/banners/what-it-does.avif)

## What it does

Three pages, each one question, and two printable reports. Every number on screen comes with the rounds it's based on.

| Page | The question | Where the code is |
|---|---|---|
| **Lab** | "Attack [Haven] through [C Garage] against [G2 Esports]": how far you get, where they spot you, and a better plan | `web/src/lab/`, `web/src/engine/` |
| **Scout** | "How does [G2] [defend] [Haven]?": habits with their counts, the Operator, and the few rounds worth watching | `web/src/pages/Scout.tsx`, `web/src/coach/` |
| **Black Box** | "Where does [Sentinels] get spotted on [Lotus]?": a team's own attacks, replayed against earlier rounds | `web/src/pages/BlackBox.tsx` |
| **Reports** | A Crash Report (Lab) and a scouting report (Scout), one US Letter page each that also fits A4 | `web/src/report/` |
| **How It Works** | The method in eleven steps, one scroll each, behind the **?** at the top right | `web/src/pages/How.tsx` |

**One example**, as the production build shows it: through C Garage against G2, Launch gets 28% of the way (League average: 36%), and two or more defenders see you in 22 of 130 rounds. Around their Razorvine at C Window, Improve takes it from 27% to 85% of the way on G2's newest 42 rounds, or 66% without the smokes it added. The build ships 360 pro routes on Haven (the full data has 1,200), and `npm run numbers` reads these from the build itself.

| Lab: around their Razorvine | Scout: their habits |
|---|---|
| ![An attack into C around G2's Razorvine](docs/submission/img/5-lab-beat-setup.jpg) | ![G2's habits on Haven, the Razorvine selected](docs/submission/img/2-scout-habits.jpg) |
| **Black Box** | **The reports** |
| ![Where a team's own attacks get spotted](docs/submission/img/7-black-box.jpg) | ![A Crash Report and a scouting report](docs/submission/img/8-reports.jpg) |

Every Category 1 goal and where it is in the app: [docs/submission/requirements.md](docs/submission/requirements.md).

---

![Quick start](docs/readme/quick-start.avif)

## Quick start

### Try it online

**[crash-test-cloud9.vercel.app](https://crash-test-cloud9.vercel.app)** has the five maps and the demo matchups. Add `?demo=1` to watch the demo play by itself, and use **Copy link** in the Lab to share a plan.

### Run it locally

| You need | Version | For |
|---|---|---|
| [Node](https://nodejs.org) | 24 | the app, its tests and the browser checks |
| Python with [uv](https://docs.astral.sh/uv/) | 3.14 | the pipeline |
| Google Chrome | recent | the browser checks (Playwright drives your installed Chrome) |
| The hackathon's GRID data | `stl-hackathon-2026-grid-starter` | everything the app shows |

Clone the data repository **next to** this one:

```
hackathon/
├── stl-hackathon-2026-grid-starter/   (GRID data, never commit it)
└── Crash-Test/                        (this repo)
```

If it's somewhere else, run `export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter` (the folder that contains `meta/` and `val/`) in the same shell.

```bash
# 1. pipeline: read the feeds once, learn all five maps, test the sightlines on later matches
cd pipeline
uv sync
uv run python run.py extract                                          # -> data/cache/
uv run python run.py build                                            # -> data/build/<map>/
uv run python run.py evaluate --maps haven,lotus,pearl,split,ascent   # -> data/build/how.json
uv run python -m ct.league                                            # -> data/build/league.json

# 2. app
cd ../web
npm install
npm run task:blackbox     # every team's attacks, replayed        -> data/build/<map>/blackbox/
npm run task:search       # Improve on unseen rounds (about 3 min) -> data/build/search-eval.json
npm run task:league       # the league average test and its files -> data/build/
npm run dev               # http://localhost:5199
```

Everything the pipeline writes goes to `data/`, which git ignores. Without `data/build/` the app still opens and says what's missing.

### In WebStorm

Open the folder and the shared run configurations in `.run/` are ready:

| Run configuration | Runs |
|---|---|
| **Pipeline: build** | `uv sync`, extract, build, evaluate (five maps) and the league file |
| **App** | `npm run dev` |
| **Checks** | `npm run check`: types, lint and unit tests |
| **Unit tests (Vitest)** | the Vitest suite, in WebStorm's test runner |
| **Pipeline: lint and tests** | `uv run ruff check . && uv run pytest` |
| **Demo build** | `npm run build:demo` |
| **Numbers** | `npm run numbers`: every published number, recomputed and checked |

### Build and deploy

`npm run build` copies the processed files for the matchups in `demo.config.json` (never GRID's originals) into `web/public/data` and builds `web/dist`, about 55 MB with its data. Every `.bin` ships gzipped (50.5 MB of data instead of 76.7 MB). `web/dist` runs from any static server at its root, for example `cd web/dist && python3 -m http.server`. Without the data built (as in CI), it builds the app alone.

The live demo is that folder on Vercel, deployed with the CLI and never from git, so the data never goes near the repository:

```bash
cd web && npm run build && npx vercel deploy dist --prod
```

- `web/public/vercel.json` turns off Vercel's own build and sets the caching. `/assets` files have hashed names and are cached for a year. Data URLs carry `?v=` and a hash of every data file, so they're cached for a year too and never go stale.
- The app unpacks `.bin.gz` with `DecompressionStream`, only when the file starts with gzip's two magic bytes. A host that unpacks them first still works.
- The first screen loads in order: the page and font, Haven's map and route, G2's rounds, then the league sample once the page is idle. The HTML preloads the first map's files and carries the stylesheet inline, and the sky and header paint from plain HTML before the script runs. Launch pressed before the rounds arrive starts as soon as they do.

| First visit, measured with `web/scripts/first-load.mjs` | Slow 4G | Fast wifi |
|---|---:|---:|
| Sky and header painted | 0.51 s | 0.41 s |
| Launch can be clicked | 3.08 s | 0.78 s |
| Downloaded once the page is idle | 1.39 MB | 1.39 MB |

### Demo mode and recording

`?demo=1` plays the video's sequence by itself (it follows `docs/submission/video-script.md`), and `?demo=1&captions=0` plays it without captions. `window.__demo` gives `{ step, of, name, done }`. All its timing comes from `setTimeout`, `requestAnimationFrame` and `performance.now`, so a recorder that controls the clock controls the demo. `node scripts/demo-repeat.mjs` plays it twice and checks both runs say and show the same at every step.

---

![Architecture](docs/readme/architecture.avif)

## Architecture

![From raw match feeds to one number](devpost/img/architecture.jpg)

Everything heavy happens once, offline, in Python. The browser gets compact files per map and team and does all of the scoring itself, so the app is static files and needs no server.

| Stage | Code | Writes |
|---|---|---|
| **Extract.** Read each GRID series once, replay it with GRID's undo events applied, keep compact per-round records | `ct/feed.py`, `ct/extract.py` | `data/cache/series/` |
| **Clean.** Keep rounds with five a side, a known end and positions on the map; rebuild every player's track every 0.5 s | `ct/rounds.py`, `ct/tracks.py` | `data/cache/maps/` |
| **Learn the map.** The floor, the sites, place names, and who can see whom | `ct/geo.py`, `ct/sight.py` | `map.json`, `vis.bin` |
| **Routes and teams.** Real attacker routes matched to the floor; every team's defensive rounds; Scout and coach data | `ct/routes.py`, `ct/scout.py`, `ct/coach.py`, `ct/bundle.py` | `teams/<id>.json` and `.bin`, `.scout.json`, `.coach.json` |
| **Evaluate.** Learn on older matches, test on newer ones | `ct/evaluate.py`, `web/scripts/tasks/` | `how.json`, `*-eval.json` |
| **Ship.** Copy the demo's matchups, gzip the binaries, version the URLs | `web/scripts/demo-data.mjs`, `web/vite.config.ts` | `web/dist` |

What the browser loads for the first screen (Haven, against G2), raw and as sent:

| File | What's in it | Size |
|---|---|---:|
| `haven/map.json` | outline, sites, callouts, cells, presets, the route library, the team list | 615 kB, 38 kB compressed |
| `haven/vis.bin.gz` | the sightline bit matrix: one row of bits per 1.5 m cell | 877 kB, 92 kB gzipped |
| `haven/teams/96.json` | G2's 130 defensive rounds: date, event, opponent, patch, players, kills and result | 202 kB, 29 kB compressed |
| `haven/teams/96.bin.gz` | all ten players' positions every 0.5 s, as int16 decimetres | 1.04 MB, 385 kB gzipped |
| `haven/league-sample.bin.gz` | 400 rounds from across the league, loaded once the page is idle | 1.6 MB, 520 kB gzipped |

### Repository layout

```
Crash-Test/
├── pipeline/             Python (uv): GRID feeds -> per-map files
│   ├── run.py            extract | build | evaluate | coach
│   ├── ct/               feed, extract, rounds, tracks, geo, sight, routes, scout, coach,
│   │                     bundle, evaluate, league, and contact.py (the reference engine)
│   └── tests/            pytest
├── web/                  the app: Vite, React and TypeScript
│   ├── src/engine/       the contact rule, the score, the search and its worker, routes, loading
│   ├── src/lab/          the Lab: its store, the drawing of the stage, share links
│   ├── src/pages/        Scout, Black Box, How It Works
│   ├── src/coach/        Scout's model, the filter panel, round replays
│   ├── src/render/       the island, the sky, place labels, the view transform
│   ├── src/report/       the Crash Report and the scouting report (pdf-lib)
│   ├── src/ui/           the header, the sentence pickers, menus, scaling
│   ├── scripts/          demo data, numbers, browser checks, the evaluations (tasks/), banners
│   └── tests/            Vitest
├── tests/fixtures/       the engine fixture shared by TypeScript and Python
├── tests/ui/             Junie's layout suite
├── docs/                 methodology, decisions, every number, submission, README banners
├── devpost/              the Devpost write-up and its media
├── .run/                 WebStorm run configurations
├── .junie/               Junie's guidelines
└── data/                 everything the pipeline writes (git-ignored, never committed)
```

---

![Under the hood](docs/readme/under-the-hood.avif)

## Under the hood

### Learning the map from fights

The app was never given a map. The floor is wherever players have stood in enough rounds, traced into an outline (`ct/geo.py`). Sites come from where the spike was planted, and place names from the public callout list.

![Real fights drawing the map of Haven](devpost/clips/learned-map.avif)
*Real fights drawing the map of Haven*

For sightlines (`ct/sight.py`), the floor is split into 1.5 m cells and every real kill and gun hit is spread along its shot. That alone trusts a few odd shots too much, so the pipeline also counts the seconds two opponents stood in two cells at the same time (559 to 1,047 hours per map). Two cells can see each other when they had enough fights for the time spent there:

$$\frac{\mathrm{fights}(a,b)}{\mathrm{seconds}(a,b) + 10} \ge \frac{1}{10}$$

The result is a square bit matrix, one row per cell, written as little-endian `uint32` words: `vis.bin`, about 1 MB a map.

### Tracks

GRID records a position when something happens (a shot, an ability, a kill), not continuously. `ct/tracks.py` rebuilds each track every 0.5 s with straight lines between real samples. A position counts as known only within 4 s of a real sample, and positions that land in a wall move to the nearest floor within 2 m or are dropped.

### The contact rule

`web/src/engine/contact.ts`, identical to `pipeline/ct/contact.py`: every quarter second of your route, for every recorded round, for every defender who is alive and whose position is known, look up the bit for (your cell, their cell). If it's set and no active smoke crosses the line between you (a segment-circle test), that round has spotted you and stops there, because recorded players can't react. A round that ends or loses a defender first is censored: it only tells us you weren't spotted up to there. A Beat this setup area spots you inside it once it's up, smoke or not. For 130 rounds that's a few hundred thousand bit lookups, which is why an edit re-scores in about 5 ms.

![Placing two smokes](devpost/clips/live-edit.avif)
*Placing two smokes: every edit re-scores all 130 rounds*

### The score

Censored rounds can't count as passes or failures, so `web/src/engine/progress.ts` uses a Kaplan–Meier curve over distance along the route, where *s(d)* is the rounds that spotted you at distance *d* and *n(d)* the rounds still running:

$$S(x) = \prod_{d \le x} \left( 1 - \frac{s(d)}{n(d)} \right) \qquad \mathrm{score} = \frac{1}{L} \int_{0}^{L} S(x)\,dx$$

The headline is that restricted mean: the average share of the route covered before being spotted. Where fewer than 15% of rounds (at least 5) are still followed, the curve counts as zero, so a few long rounds can't lift the score.

### Improve this attack and the best way in

Both run in a module Web Worker (`web/src/engine/search.worker.ts`), so the page keeps drawing while they search. The opponent's rounds are split by date on a match boundary: the older two thirds choose, the newest third reports. Candidates are real pro routes with a similar start and end, changes of timing, waits and detours that stay on the floor, then one or two smokes on the sightlines that spot the plan. A plan is chosen only if it gains in each of three chronological slices of the older rounds, also with its timing 1.5 s early or late. It counts as better only with at least 15 newer and 30 older rounds and a gain of 2 points or more on the newer ones.

![Improving an attack](devpost/clips/improve.avif)
*Searching for a better plan and comparing it with the original*

### The league average

A team's difference from the league is pulled toward zero when it has few rounds: shown = n / (n + 80) × (team − league), with 80 chosen on older rounds. The difference is computed against precomputed averages for the standard routes (the team left out), or the 400-round league sample for anything else.

### Drawing

Everything on screen is Canvas 2D, drawn from the learned map: no map images. The island is drawn once to an offscreen canvas per size; the sky's pixel clouds are drawn once each into small canvases with their edges on whole device pixels, so they stay crisp at 125% and 150% scaling. Animations run on frame time, at 120 fps on a laptop with a 120 Hz screen.

### Reports and share links

The reports are built in the browser with pdf-lib and fontkit, with Archivo embedded; `node scripts/report-check.mjs` builds 34 of them and checks for overlapping text. **Copy link** packs the whole plan into the URL hash (`web/src/lab/share.ts`): versioned, URL-safe, coordinates in 10 cm units.

---

![Technology](devpost/banners/technology.avif)

## Technology

| Layer | What it uses |
|---|---|
| **App** | React 19, TypeScript 6, Vite 8 |
| **Engine** | TypeScript on typed arrays, a module Web Worker for the search, the same rule in Python as a reference |
| **Drawing** | Canvas 2D, offscreen layers, no map images |
| **Reports** | pdf-lib, @pdf-lib/fontkit, Archivo (SIL Open Font License) |
| **Data** | JSON and packed binaries per map, gzipped and unpacked with `DecompressionStream`, versioned URLs |
| **Pipeline** | Python 3.14 with uv, NumPy, SciPy, scikit-image |
| **Checks** | Vitest, pytest, ruff, ESLint, Playwright with Chrome, axe-core |
| **Hosting** | Vercel, static files from `web/dist` |
| **CI** | GitHub Actions, without the match data |

### Built with JetBrains

- **WebStorm** for the whole project, with the shared run configurations above.
- **JetBrains Air** ran the coding agent, Claude Code, as an agent session on the project.
- **Junie** worked in its own git worktrees on separate tasks (UI tests, sharing a plan as a link, Split and Ascent), following `.junie/guidelines.md`, the project's real rules.

![Claude Code and Junie in JetBrains Air](devpost/clips/jetbrains-air.avif)
*Claude Code and Junie working on the project in JetBrains Air*

The full account, with what each tool did, is in [AI_SHOWCASE.md](AI_SHOWCASE.md).

---

![Testing](docs/readme/testing.avif)

## Testing

**On every push (CI, no match data):** `npm run check` (types, lint, and unit tests: engine parity, the score and its exploit test, the winner pick, setup areas, the coach numbers, How It Works' one-step scrolling, the report's overlap check), a Vite build, and in `pipeline/`, `uv run ruff check . && uv run pytest`. See `.github/workflows/checks.yml`.

**With the data built:**

- `npm run numbers` re-runs every test that produces a published number (about 10 minutes on a 14-core laptop, including a rebuild of `web/dist` to read the demo from it), writes `docs/numbers.md`, and fails if this README, the methodology or the write-ups quote a number the tests no longer produce.
- `npm run task:walls` checks that nothing sits on a wall: routes, plans, every recorded position and the map marks, on all five maps.
- `npm run test:ui` (Junie's suite, `tests/ui/`) opens every page, menu, panel and How It Works step at nine window sizes and checks scrolling, clipped, covered or overlapping text, the side panel's band staying off the map, and keyboard reach.

**Browser checks** (`web/scripts/`, against the dev server, the build or a URL):

| Script | Checks |
|---|---|
| `report-check.mjs` | 34 crash and scouting reports on all five maps, no overlapping text, rendered to PNG |
| `audit.mjs` | every screen, menu and panel at six window sizes: nothing clipped, nothing off screen, no stranded words |
| `a11y.mjs` | axe-core (WCAG 2.1 AA) on every main state, and a visible focus ring on every control reached with Tab |
| `contrast.mjs` | text contrast measured on the rendered page, where the sky is a canvas a checker can't see |
| `resilience.mjs` | no blank screen with no data, no network, an old browser or a slow connection |
| `how-steps.mjs` | How It Works: one slide per gesture (a flick, a steady, slow, uneven or 5 s scroll, one huge delta), down and up; keys, dots and touch |
| `share-link.mjs` | Copy link: every part of a plan comes back in a fresh browser, and broken links fall back safely |
| `demo-captions.mjs` | `?demo=1`: every caption on one line, covering nothing, and the report's close-ups |
| `first-minute.mjs` | the first minute as a new visitor, five times, with real clicks |
| `perf.mjs` | frame times of every animation and the speed of edits, Improve and the best way in, on the production build |
| `first-load.mjs` | a first visit on throttled networks: first paint, Launch, bytes, and the order the data arrives |
| `live-check.mjs` | the deployed site: every map and team, every page, both reports, no failed request or console error |

### Validation

Everything is learned or chosen on older matches and measured on newer ones. Each line below is reproduced by `npm run numbers`; [docs/methodology.md](docs/methodology.md) has every test with its sample size.

| | Haven | Lotus | Pearl | Split | Ascent |
|---|---:|---:|---:|---:|---:|
| Sightline AUC: a real duel vs another opponent pair at the same moment | 0.930 | 0.932 | 0.924 | 0.940 | 0.919 |
| Real duels covered by a learned sightline | 97.5% | 96.9% | 97.3% | 98.1% | 96.8% |
| Later rounds tested | 2,093 | 1,613 | 853 | 1,145 | 892 |

| Test | Result | Reproduce |
|---|---|---|
| **Improve on rounds it never saw** | 28 real routes against the 50 opponents with the most rounds (ten per map): 280 searches, scored on 10,626 newer rounds. Original routes 33% of the way, better plans 71%, or 57% with route and timing alone; an average alternative from the same search 45%. The better plan won in 278 of 280. The same plans without the smokes the search added: 57%. | `npm run task:search` |
| **Every team in the picker** | 2,169 searches: 1,389 have too few rounds to test (245 of the 384 teams), and the Lab says so. It finds a better plan in 730 of the other 780 and nothing in 50. | `npm run task:search` |
| **Tuned on the opponent, or on everyone else** | A plan tuned on all the other teams gets 70% of the way on a team's unseen rounds, against 68% for one tuned on that team: the gain is in the map and the plan, not in reading this opponent. | `npm run task:opponent` |
| **Best way in** | The route leading on older rounds gets 77% on newer rounds (top 1% of all routes), and the leading way stays in the top three for 48 of 50 teams. The route best against the other 49 teams gets 78%. | `npm run task:ways` |
| **Where they spot you** | The place the rehearsal most often spots a real attack path was where that player's first fight really happened 19% / 23% / 31% / 29% / 39% of the time (Haven / Lotus / Pearl / Split / Ascent), against 17% / 11% / 14% / 15% / 23% for always guessing the most common place. | `npm run task:score` |
| **Per moment** | The building block ranks danger less sharply than the old exposure measure (AUC 0.60 vs 0.69 on Haven) but stays ordered: Haven moments rated under 5% led to a kill within 6 s 6.1% of the time, moments of 40% or more 17.7%. | `npm run task:score` |
| **Rounds worth watching** | Across 239 teams, every main habit is shown in 3.8 minutes of play instead of 5.6 hours of matches on average. | `npm run task:coach` |

![Average distance reached on rounds the search never used](devpost/img/results.jpg)

---

## Limits

- **It doesn't predict wins.** In the quarter of later Haven rounds where the attackers' real paths were most exposed, an attacker died in the first 30 s 75% of the time (vs 47%), but attackers still won 53.5% (vs 52.7%).
- **It doesn't predict what an opponent will do next.** It's a rehearsal against what they really did, and the recorded defenders can't react to you, so each round stops at the first sighting.
- **Smokes are modeled.** The recorded defenders never saw them, which is why a well-placed smoke helps so much, and why Improve also shows every plan without the smokes it added.
- **GRID records positions only when something happens**, so a defender counts only within 4 s of a real sample (84–90% of round-seconds) and some sightings are missed.
- **Small samples.** Under 20 rounds the filter button turns amber; Improve and the best way in won't call a plan better on fewer than 15 newer rounds.
- **Scout shows where the player stood**, not where the ability landed, and GRID never records the ultimates of Astra, Jett, Neon, Phoenix and Reyna.
- **Five maps:** Haven, Lotus, Pearl, Split and Ascent.

## Credits and license

Code is MIT licensed (see `LICENSE`). Match data provided by GRID, used under the hackathon data license and never included in this repository. Place names come from valorant-api.com, a community API. Smoke sizes and durations from the VALORANT wiki (Dark Cover) and GameRiv's smoke table. Font: Archivo (SIL Open Font License). This project isn't endorsed by Riot Games, Cloud9 or JetBrains. VALORANT is a trademark of Riot Games, Inc.
