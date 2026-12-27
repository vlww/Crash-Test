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
- **Lab opening:** the sentence "Attack [map] through [route] against [team]" replaces the question; the header picker is gone. Nothing runs until Launch. Returning visitors get the toolbar, never stale results.
- **Markers, not planes, on maps:** attacker = dot with a facing wedge; defenders = smaller red dots. Planes stay in the logo and the sky.
- **"Usually spots you at X"** is shown only when X has at least 3 spots, at least 1.25 times the next place, and at least 20% of all spots. Otherwise "spots you all along this route" (or "rarely" when under 20% of rounds spot you).
- **Launch vs Improve numbers:** Launch uses every round; Improve compares on the opponent's latest third (rounds the search didn't use) and says so in the sentence ("Against G2's latest 43 rounds...").
- **Routes keep off walls:** A* costs more next to walls; straight-line shortcuts need one fine cell (50 cm) of clearance; waypoints hugging a wall move up to 1 m into open floor. Checked with `npm run task:walls`: all presets and team presets clear; 1 of 951 library routes touches a wall for about 1% of its length.
- **Routes use the drawn floor.** The walkable grid knows a few thin spots players can stand on (box tops, railings) that the smoothed outline draws as wall. Routing now uses only cells that are both walkable and inside the drawn floor, so no route ever appears to cross a wall. `npm run task:walls`: 951 presets, team presets and library routes on three maps, none on a wall.
- **Black Box for any team** (`npm run task:blackbox`): every team's attacks with at least 15 earlier opponent rounds; 101 teams on Haven, 98 on Lotus, 53 on Pearl. Default example: Cloud9 on Lotus. Its chart colours each real attack by whether that player was in a kill in the first 20 seconds; "before halfway along the path" was abandoned because a real path ends where the player dies, which hides early fights.
- **Public demo:** 10 teams per map (the tier-one teams with the most rounds, plus G2, Cloud9, Cloud9 GC, Sentinels and NRG): 30 matchups, 45 MB in all. The first screen fetches only Haven and G2 (2.3 MB) and was usable after 0.91 s on a simulated 30 Mbit/s connection with 30 ms latency (`node scripts/load-time.mjs`). Pickers only offer included teams, and Black Box's "Try it" appears only when the opponent is included.
- **No monospace anywhere:** Departure Mono is gone from the app and the PDF.
