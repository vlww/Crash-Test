# Decisions

Short notes on choices made without asking, and why.

- **Positions are event-driven, not sampled.** GRID attaches every player's position to other events, so gaps of 8–12 s are normal. A defender counts as "known" at a moment only if a real sample is within 4 s; otherwise that defender cannot crash a round at that moment. Coverage is reported, not hidden.
- **Place names from the public callout list.** Site letters and plain-language names ("A Long", "Garage") come from the community callout list at valorant-api.com (names and a point per callout, stored as a small JSON). All geometry (walkable ground, outline, sightlines, sites) is learned from match data. GRID coordinates match game coordinates, which is what makes the names line up.
- **`.idea/` is ignored.** It held only local IDE state.
- **No real data in tests.** Committed test fixtures are synthetic. Tests that need real data read the ignored `data/` folder and skip when it is missing.
