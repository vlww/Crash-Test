# How AI was used to build Crash Test

Only facts that `docs/build-log.md`, `docs/decisions.md` and the git history support. Lines marked **[Your words]** are for the human on this team to fill in; nothing here claims work a tool didn't do.

## The tools

- **Claude Code** (Claude Opus 5.5), running as an agent session started from **JetBrains Air**, on the WebStorm project. It wrote the pipeline, the app, the tests, the checks and the docs, working from written briefs and running everything it built.
- **JetBrains Junie**, in separate git worktrees of the same repository, took three self-contained jobs, merged unchanged as three commits:
  - **Copy link** (`ccc1fca`): a plan packed into a versioned, validated link, with a fallback when the clipboard or the team isn't there, and unit tests. On merge, Claude Code put the ports back to 5199, made links work on the new maps and carry the Buy filter, made broken links say so, and tested it in a browser with data, which Junie couldn't do.
  - **Split and Ascent** (`f18fd4b`): the two maps in the pipeline, the picker and the wall check, with a test and the README's sightline numbers for both. The rebuild reproduced those numbers exactly; Claude Code then ran every evaluation on five maps and updated every number that changed.
  - **UI tests** (`9efb02d`): a Chrome suite that opens every page, menu, panel and How It Works step at five window sizes and checks scrolling, clipped or overlapping text, popups and keyboard reach. **Its test caught a real bug**: Scout's Side menu couldn't be used from the keyboard. Claude Code fixed it, adapted the suite to the current app, and fixed what the suite then caught (menus and the filter panel scrolling inside themselves); it passes at all five sizes, and at four narrow ones added later (down to 768x1024). Details in `docs/build-log.md`.
  - **[Your words: how you set Junie's tasks up and what you thought of the result.]**
- **WebStorm**: the project's shared run configurations live in `.run/` (App, Checks, Unit tests, Pipeline, Demo build, Numbers), and `.junie/guidelines.md` gives Junie the project's real rules.
- **[Your words: anything else you used, such as AI Assistant in the editor, and for what.]**

## What the AI did that mattered

These are the moments where checking the work changed the result. Each is recorded with its numbers in the build log or the decisions.

1. **It found out how the data really works before building on it.** GRID sends positions only with events; Claude Code measured coverage (a sample within 4 s for 84–90% of round-seconds) and built tracks that say when a position is unknown instead of guessing.
2. **It caught its own wrong result from a screenshot.** The first launch showed 91 of 130 rounds catching the attacker within 2 s. The cause was sightlines learned from mid-round fights between places that opponents share quietly at round start. Adding "stood there and nothing happened" evidence (1,046 hours of it on Haven) fixed it: AUC 0.907 to 0.932 on later matches.
3. **It found that its own optimizer was cheating, twice.** The first Improve won by leaving late, because rounds that end early dropped out; the score now counts those rounds properly, with a test showing the old score rising from 0% to 37.5% for a plan that just waits. Later, Improve picked a lucky winner on too few rounds and found nothing on the default route; it now has to gain in every slice of the older rounds.
4. **It tested ideas and left out what didn't hold up.** "Find the best way in" turned out to be about the map, not the opponent, so the panel says so. Marks for habits that "changed lately" were barely more common than with the matches shuffled in time, so they aren't in the app. Both are written up in `docs/methodology.md`.
5. **It measured instead of assuming.** Text contrast is measured on the rendered page (the sky is a canvas an accessibility checker can't see): 84 texts failed, now none do. Every published number is reproduced by one command, which also caught the README quoting 75% where the test gives 76%.

## How the work was checked

- Unit tests for the engine, the score, the search, setup areas, the coach numbers and the report layout; pipeline tests on synthetic feeds; a TypeScript engine that matches a Python reference exactly.
- Scripts that open every screen, menu and panel at six window sizes, build 34 reports on five maps and check that no text overlaps, run accessibility and contrast checks, and make sure no failure shows a blank screen.
- Fresh-eyes reviews by new agents who saw only screenshots, and a fresh clone that followed only the README.

## What the human did

- **[Your words: the idea and why you picked it.]**
- **[Your words: the briefs you wrote, the calls you made, and what you overruled or sent back.]**
- **[Your words: how you reviewed the work, and what you'd do differently.]**
