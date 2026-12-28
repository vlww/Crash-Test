# Tasks for JetBrains Junie

Self-contained tasks that don't block the main build. Each lists context, files and how to tell it's done.

**Status (Dec 27):** Junie is working on task 1 (Split and Ascent), task 4 (Copy link) and the UI tests in `tests/ui/`, in its own worktrees. Most of task 2 is done (`scripts/a11y.mjs` and `scripts/contrast.mjs` pass on every page); what's left of it is the roving tabindex and the map descriptions. Half of task 3 is done (`web/tests/describe.test.ts` covers the words); the spot grouping still has no test.

Since these tasks were written, the Lab's filters became one object, `filters.pick` (see `web/src/coach/model.ts`, `Pick`), instead of `recentOnly` and `operatorOnly`; a shared plan's filters are that object.

## 1. Add Split and Ascent

**Context.** The pipeline builds Haven, Lotus and Pearl. Split (221 maps played) and Ascent (184) are next by volume. Callout names and points for both are already in `pipeline/ct/callouts.json`. Site letters are assigned from plant positions by the nearest "Site" callout, and the build log prints how unambiguous that is.

**Files.** `pipeline/ct/config.py` (`MAPS`), `web/src/ui/Picker.tsx` (`MAPS`), the map lists in `web/scripts/demo-data.mjs`, `web/scripts/report-check.mjs` and `web/scripts/tasks/*.task.test.ts`.

**Steps.** Add the maps to `MAPS`. In `pipeline`, run `uv run python run.py extract --maps split,ascent`, `uv run python run.py build --maps split,ascent`, `uv run python run.py evaluate --maps split,ascent` and `uv run python -m ct.league`. In `web`, add them to the lists above and run `npm run task:blackbox`, `npm run task:walls` and `npm run task:ways`.

**Done when:**
- the build log shows each site's median plant within 20 m of its callout and a margin over 20 m to the next site;
- `how.json` has an AUC of at least 0.9 for both maps;
- the Lab offers Split and Ascent in the map dropdown with at least three routes each, and Launch shows where they spot you;
- `npm run task:walls` reports no route on a wall;
- `uv run pytest` and `npm test` pass;
- no file under `data/` or `web/public/` is staged.

## 2. Accessibility pass on Scout and Black Box

**Context.** The Lab works with the keyboard, and `node scripts/audit.mjs` checks layout at five window sizes. Scout's squares and Black Box's map are pictures; the habit list, the ability chips and the places chart are buttons.

**Files.** `web/src/pages/Scout.tsx`, `web/src/pages/BlackBox.tsx`, `web/src/styles.css`.

**Steps.** Make the places chart and the ability chips single Tab stops moved with the arrow keys (roving tabindex), announce the selected place and ability in an `aria-live` region, describe what the map shows in its `aria-label` (the ability, the top places and their counts), and give the Operator slider a visible value that screen readers read as a time. Check the contrast of `.dim`, `.legend-line` and `.lab-line.soft` text on the sky.

**Done when:**
- every control on both pages can be reached and used with Tab, Enter and the arrow keys, with visible focus;
- a Lighthouse accessibility score of at least 95 on `#/scout` and `#/blackbox`;
- nothing that carries meaning is shown by color alone (the utility glyphs differ by shape, and the squares' counts are in the badges and the list; keep that true for any new marks);
- `node scripts/audit.mjs` still reports 0 issues.

## 3. Tests for the words and the spot grouping

**Context.** `describeChange` turns two routes into short sentences ("Leave 6 seconds later", "Wait 3 seconds at C Lobby"). `spotsByPlace` groups sightings by place for the Crash Report, the same way the Lab names where they usually spot you. Both feed what people read, and neither has tests.

**Files.** `web/src/lab/describe.ts`, `web/src/lab/danger.ts`, new `web/tests/describe.test.ts` and `web/tests/danger.test.ts`.

**Steps.** Build a tiny synthetic `MapData` (a few callouts, no match data) and synthetic routes and results. Cover these cases:
- leaving later and earlier;
- an added wait, a removed wait, and two waits at the same place (they should add up);
- a path through different places;
- a wider line through the same places;
- no change;
- sightings at three places, a tie, and a place with only one sighting (left out).

**Done when:**
- `npm test` passes;
- every branch in `describeChange` is hit;
- the fixtures contain no data copied from the GRID files.

## 4. Copy link: the whole plan in the URL

**Context.** A coach builds a plan in the Lab (map, opponent, route, timing, smokes) and wants to send it to players. Today the plan lives only in memory. The Lab's state is in `LabStore` (`web/src/lab/store.ts`): `mapName`, `teamId`, `plans[].route` (`leave` and `points` with `x`, `y`, `hold`), `smokes` (`x`, `y`, `t0`, `t1`), `filters` and, for presets, `presetId`.

**Files.** `web/src/lab/store.ts`, `web/src/lab/Lab.tsx`, `web/src/copy.ts` (and `docs/copy.md` via `node scripts/copy-doc.mjs`), `web/src/styles.css`, a new `web/src/lab/share.ts` and `web/tests/share.test.ts`.

**Steps.**
- In `share.ts`, write `encodePlan(store)` and `decodePlan(hash)`. Keep it short and readable: the map, the team id, then each route as `leave` and its points rounded to 10 cm with holds, then smokes rounded to 10 cm with `t0` and `t1` to 0.25 s, then the filters. Use the hash (`#/lab?p=...`) so nothing reaches a server. Add a version number at the front.
- On load, if the hash has a plan, open that map and team, load the routes and smokes, and stay idle (nothing runs before Launch, as now).
- Add a "Copy link" button beside "Get report", in the same place and only once there's a result. Copy with `navigator.clipboard.writeText`, then change the label to "Copied" for 2 s. If the clipboard is blocked, select the link in a small text field instead.
- A team that isn't in the public demo's picker must not load: show the map's first team and say "That team isn't in this demo."

**Done when:**
- a plan with two players, two smokes, a hold and the "Last 6 months" filter survives a round trip through the URL and gives the same result to the rounded precision (`npm test`);
- a link with a bad or old version, a missing team or a broken route opens the Lab normally instead of erroring;
- the link for a five-player plan with two smokes is under 1,000 characters;
- the button appears only after Launch, and `node scripts/audit.mjs` still reports 0 issues.

