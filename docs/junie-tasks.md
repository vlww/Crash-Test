# Tasks for JetBrains Junie

Three self-contained tasks that don't block the main build. Each lists context, files and how to tell it's done.

## 1. Add Split and Ascent

**Context.** The pipeline builds Haven, Lotus and Pearl. Split (221 maps played) and Ascent (184) are next by volume. Callout names and points for both are already in `pipeline/ct/callouts.json`. Site letters are assigned from plant positions by the nearest "Site" callout, and the build log prints how unambiguous that is.

**Files.** `pipeline/ct/config.py` (`MAPS`), `web/src/lab/Lab.tsx` and `web/src/pages/Scout.tsx`, `web/src/pages/BlackBox.tsx` (the `MAPS` lists), `demo.config.json`.

**Steps.** Add the maps to `MAPS`, run `uv run python run.py extract --maps split,ascent`, then `uv run python run.py build --maps split,ascent` and `uv run python run.py evaluate --maps split,ascent`. Add them to the web map lists.

**Done when:**
- the build log shows each site's median plant within 20 m of its callout and a margin over 20 m to the next site;
- `how.json` has an AUC of at least 0.9 for both maps;
- the Lab opens Split with at least three presets, and Launch shows crashes;
- `uv run pytest` and `npm test` pass;
- no file under `data/` is staged.

## 2. Accessibility pass on Scout and Black Box

**Context.** The Lab has keyboard shortcuts and visible focus. Scout's utility map and Black Box's round grid are mouse-first: a cast on the map can only be inspected by clicking near it.

**Files.** `web/src/pages/Scout.tsx`, `web/src/pages/BlackBox.tsx`, `web/src/styles.css`.

**Steps.** Add a keyboard-reachable list view of the casts currently shown (player, ability, time, place), synced with the map highlight. Make the round buttons arrow-key navigable. Announce the selected round in an `aria-live` region. Check contrast of the `.dim` text on the sky background.

**Done when:**
- every control on both pages can be reached and used with Tab, Enter and the arrow keys, with visible focus;
- a Lighthouse accessibility score of at least 95 on `#/scout` and `#/blackbox`;
- nothing that carries meaning is shown by color alone. The category glyphs already differ by shape, so keep that true for any new marks.

## 3. Tests for the words and the danger spots

**Context.** `describeChange` turns two plans into plain sentences ("Leave 6 s later", "Go through A Sewer instead of A Long"). `dangerSpots` groups crashes into the three most dangerous moments. Both feed the Lab and the Crash Report, and neither has tests.

**Files.** `web/src/lab/describe.ts`, `web/src/lab/danger.ts`, new `web/tests/describe.test.ts` and `web/tests/danger.test.ts`.

**Steps.** Build a tiny synthetic `MapData` (a few callouts, no match data) and synthetic plans and results. Cover these cases:
- leaving later and earlier;
- an added hold and a removed hold;
- a path through different callouts;
- a wider line with the same callouts;
- no change;
- three crash clusters in time order, a tie, and fewer than two crashes.

**Done when:**
- `npm test` passes;
- every branch in `describeChange` is hit;
- the fixtures contain no data copied from the GRID files.
