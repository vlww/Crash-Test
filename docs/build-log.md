# Build log

Short factual notes. Tool: Claude Code (Claude Opus 5.5) unless noted.

## 2026-12-26

- Read BRIEF.md, the data repo's README, AGENTS.md, LICENSE.md and the ability supplement README.
- Looked at real feeds (Haven: 2748745, 2748747, 2877137). Found that positions arrive only attached to events. Measured coverage: a sample within 4 s for 84–90% of round-seconds, within 1 s for 47–54%.
- Confirmed the Operator's item ID is `operator`, kill weapons are in `actor.stateDelta.game.weaponKills`, and the round's full state at `round-ended-freezetime` has sides, agents, inventory and positions.
- Confirmed GRID coordinates match the public callout coordinates (Haven plant 155 cm from "A Site").
- Wrote docs/plan.md. Set up `.claude/settings.json` attribution off, a `commit-msg` hook in `.githooks/` (tested on a sample message), `core.hooksPath`, and `.gitignore` with the data README's entries plus `data/` and `BRIEF.md`.
- Pipeline extract: replays each feed as a stack so `!` undo events cancel the event they reverse (505 of 506 undos in a 4-series test matched on actor and target IDs; across 687 series 13,493 of 13,509 matched exactly). 687 series extracted in 2 min 40 s on 13 processes; 73 rolled-back games dropped.
- Learned Haven's walkable ground from 4.3 M position samples (no map given). Bomb sites from 5,650 plants; each site's median plant sits 2.4–3.0 m from the public "Site" callout, with a 42 m margin to the next site, so the letters are unambiguous.
- Found a far-off cluster of samples (a staging area) stretching the grid; cropped to learned ground and treated off-map samples as unknown (6,617 samples on Haven). Removed a morphological closing that bridged thin walls.
- Sightlines v1 (kills + gun hits, spread along each shot): AUC 0.906 on 2,093 later Haven rounds (14,755 later duels vs 167,712 other opponent pairs at the same moments). Caught a counting bug first (de-duplicated per chunk instead of per event).
- Thin Lab running: Vite + React + Canvas 2D, G2 Esports' 130 defending rounds on Haven, real preset "A site via Long", Launch with crashes and the falling formation.
- First screenshot showed 91 of 130 rounds "caught" in Garden within 2 s. Checked: round-start positions are not stale; timed-out rounds end exactly 100.0 s after `round-ended-freezetime` (136 rounds), so time zero is right. Players are already in setup positions at time zero. The cause was sightlines learned from mid-round fights between cells that opponents share quietly at round start.
- Sightlines v2 add negative evidence: seconds opponents spent in each cell pair, alive and known, without fighting (1,046 h on Haven's earlier matches). Rule: ≥ 8 fights of evidence (scaled by data volume) and ≥ 1 fight per 10 s of exposure. On later matches: AUC 0.932 (was 0.907), real-duel recall 97.5%, average risk in the first 3 s 6.8% (was 18%), and moments rated 60–80% risk led to a fight within 6 s 45% of the time (was 35%) against 11% for 0–20%.
