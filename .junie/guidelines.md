# Guidelines for Junie

Crash Test rehearses a VALORANT attack against every round an opponent really defended. It's an entry for the Cloud9 x JetBrains "Sky's The Limit" hackathon (Category 1, VALORANT scouting). Read `README.md` first, then `docs/methodology.md` for how the numbers are made.

## Rules that never bend

- **The match data never enters git.** The GRID data lives in `../stl-hackathon-2026-grid-starter` (or `STL_DATA_DIR`). Everything built from it goes to `data/` and `web/public/data/`, both ignored. Never commit, upload or paste anything that contains or could rebuild the data: extracts, caches, team files, copies of `meta/`. Screenshots and aggregate numbers are fine. List staged files before every commit; never `git add -A` or `git add .`.
- **Never fake a number.** Every number on screen or in a doc comes from real rounds. No placeholder that looks real, no hard-coded result. If a test fails or a result looks too good, find the cause.
- **Choose on older rounds, report on newer ones.** Anything that picks the best of many (routes, plans, places) is picked on a team's older two thirds of rounds (split by date on a match boundary, `splitByDate` in `web/src/engine/search.ts`) and reported on the newest third. Under 15 newer or 30 older rounds, say "too few rounds" instead.
- **Every finding shows its count**, such as "30 of 38 rounds", and small samples say so.
- **Never claim** the app predicts wins, predicts what an opponent will do next, or that defenders would react the same way. Recorded defenders can't react; smokes are modeled; say so once where it matters.
- **Cloud9 findings are useful patterns, not criticism.** Don't mention Cloud9 leaving VALORANT or imply a current roster or an upcoming match. Players appear by in-game nickname only.
- **Git:** never add yourself as an author, co-author or contributor (no `Co-Authored-By`, no "Generated with", no session links). Commit messages are about three lowercase words, no prefix, no period, no body (`.githooks/commit-msg` checks this). Don't push, don't deploy, don't change the git identity.
- **Ports:** the main dev server is 5199. Use 5299 for your own server or preview.
- `BRIEF.md` and `BRIEF-2.md` stay out of git and are never edited.

## Writing in the app

- All interface text lives in `web/src/copy.ts`; after changing it, run `node scripts/copy-doc.mjs` to regenerate `docs/copy.md`.
- Plain words, short sentences, no jargon a coach wouldn't use. One idea, one word: a defender *spots* you, or you go *unseen*. Times read "13 s in"; the round clock reads "1:12".
- Use correct VALORANT names for agents, abilities and places.
- Three pages (Lab, Black Box, Scout), no new page in the nav, no scrolling on those pages, very little text.

## Layout of the code

- `pipeline/` (Python 3.14, uv): `ct/extract.py` streams the feeds once, `ct/build.py` and `ct/bundle.py` build each map (floor, sites, sightlines, team files), `ct/coach.py` writes the per-team coach data, `ct/evaluate.py` tests the sightlines on later matches.
- `web/src/engine/`: the contact rule (`contact.ts`, identical to `pipeline/ct/contact.py`), the score (`progress.ts`), routing (`route.ts`), Improve (`search.ts`, run in `search.worker.ts`), the best way in (`ways.ts`).
- `web/src/lab/`: the Lab's state (`store.ts`), the canvas (`stage.ts`) and the panel (`Lab.tsx`).
- `web/src/coach/`: filters, habits, the Operator profile and rounds to watch (`model.ts`), the filter panel, replays.
- `web/src/pages/`: Scout, Black Box, How It Works. `web/src/report/`: the Crash Report and the scouting report (pdf-lib).

## Checking your work

- `cd web && npm run check` (types, ESLint, unit tests) and `cd pipeline && uv run ruff check . && uv run pytest`. CI runs both.
- With the data built: `npm run task:walls`, and `npm run numbers:check` if you touched a published number or a doc that quotes one.
- With the app running: `node scripts/audit.mjs` (every screen, menu and panel at six sizes), `node scripts/report-check.mjs` (no overlapping text in 27 reports), `node scripts/a11y.mjs` and `node scripts/contrast.mjs` (accessibility, measured on the rendered page), `node scripts/resilience.mjs` (no blank screen).
- Look at your change in the browser at 1359x769 and 1512x827 before calling it done.
