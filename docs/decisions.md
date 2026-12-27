# Decisions

Short notes on choices made without asking, and why.

- **Positions are event-driven, not sampled.** GRID attaches every player's position to other events, so gaps of 8–12 s are normal. A defender counts as "known" at a moment only if a real sample is within 4 s; otherwise that defender cannot crash a round at that moment. Coverage is reported, not hidden.
- **Place names from the public callout list.** Site letters and plain-language names ("A Long", "Garage") come from the community callout list at valorant-api.com (names and a point per callout, stored as a small JSON). All geometry (walkable ground, outline, sightlines, sites) is learned from match data. GRID coordinates match game coordinates, which is what makes the names line up.
- **`.idea/` is ignored.** It held only local IDE state.
- **No real data in tests.** Committed test fixtures are synthetic. Tests that need real data read the ignored `data/` folder and skip when it is missing.
- **Sightlines use negative evidence.** A cell pair counts as visible only with enough fights (8 per 150,000 shots of data) and at least one fight per 10 s that opponents spent in those two cells. Chosen on Haven's older matches; it removed false contacts at round start.
- **Rounds that end before a plan finishes** are left out of the Lab's score (and said so on screen). In the search and the unseen comparison they count as not clean, so leaving late can't game the result.
- **Team metric:** "reached the site unseen": no player seen before the first player reaches the end of their route. With five routes nearly every round has some contact eventually, so a clean-round score collapses.
- **Black Box uses only the opponent's rounds from earlier days**, never the same series or the same day (tested).
- **PDF fonts:** static TTF instances of Archivo and a TrueType copy of Departure Mono live in `web/src/assets/pdf-fonts` with their OFL licenses.
