# Build log

Short factual notes. Tool: Claude Code (Claude Opus 5.5) unless noted.

## 2026-12-26

- Read BRIEF.md, the data repo's README, AGENTS.md, LICENSE.md and the ability supplement README.
- Looked at real feeds (Haven: 2748745, 2748747, 2877137). Found that positions arrive only attached to events. Measured coverage: a sample within 4 s for 84–90% of round-seconds, within 1 s for 47–54%.
- Confirmed the Operator's item ID is `operator`, kill weapons are in `actor.stateDelta.game.weaponKills`, and the round's full state at `round-ended-freezetime` has sides, agents, inventory and positions.
- Confirmed GRID coordinates match the public callout coordinates (Haven plant 155 cm from "A Site").
- Wrote docs/plan.md. Set up `.claude/settings.json` attribution off, a `commit-msg` hook in `.githooks/` (tested on a sample message), `core.hooksPath`, and `.gitignore` with the data README's entries plus `data/` and `BRIEF.md`.
