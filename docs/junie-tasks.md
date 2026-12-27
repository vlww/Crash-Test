# Tasks for JetBrains Junie

Three self-contained tasks that don't block the main build. Each lists context, files and how to tell it's done.

## 1. Add Split and Ascent

**Context.** The pipeline builds Haven, Lotus and Pearl. Split (221 maps played) and Ascent (184) are next by volume. Callout names and points for both are already in `pipeline/ct/callouts.json`. Site letters are assigned from plant positions by the nearest "Site" callout, and the build log prints how unambiguous that is.

**Files.** `pipeline/ct/config.py` (`MAPS`), `web/src/ui/Picker.tsx` (`MAPS`), the map lists in `web/scripts/demo-data.mjs`, `web/scripts/minimaps.mjs` and `web/scripts/tasks/*.task.test.ts`.

**Steps.** Add the maps to `MAPS`. In `pipeline`, run `uv run python run.py extract --maps split,ascent`, `uv run python run.py build --maps split,ascent`, `uv run python run.py evaluate --maps split,ascent` and `uv run python -m ct.league`. In `web`, add them to the lists above and run `npm run task:blackbox` and `npm run task:walls`.

**Done when:**
- the build log shows each site's median plant within 20 m of its callout and a margin over 20 m to the next site;
- `how.json` has an AUC of at least 0.9 for both maps;
- the Lab offers Split and Ascent in the map dropdown with at least three routes each, and Launch shows where they spot you;
- `npm run task:walls` reports no route on a wall;
- `uv run pytest` and `npm test` pass;
- no file under `data/` or `web/public/` is staged.

## 2. Accessibility pass on Scout and Black Box

**Context.** The Lab works with the keyboard, and `node scripts/audit.mjs` checks layout at five window sizes. Scout's heatmap and Black Box's attack chart are pictures: the ranked list and the round strip are buttons, but the round strip is one Tab stop per round.

**Files.** `web/src/pages/Scout.tsx`, `web/src/pages/BlackBox.tsx`, `web/src/styles.css`.

**Steps.** Make the round strip a single Tab stop moved with the arrow keys (roving tabindex), announce the selected round in an `aria-live` region, and give the Operator slider a visible value that screen readers read as a time. Check the contrast of `.dim` and `.legend-line` text on the sky.

**Done when:**
- every control on both pages can be reached and used with Tab, Enter and the arrow keys, with visible focus;
- a Lighthouse accessibility score of at least 95 on `#/scout` and `#/blackbox`;
- nothing that carries meaning is shown by color alone (the utility glyphs differ by shape; keep that true for any new marks);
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
