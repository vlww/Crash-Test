# Category 1: what's asked, and where Crash Test covers it

Category 1 is "VALORANT / Game Changers: Tactical Scouting, Utility Placement & Operator Profiler". The Devpost pages couldn't be read automatically, so this table follows the brief as it was given to us (utility map, Operator profile, evidence for every finding, send a finding to a test) and the goals added since. **Check it against the Submission Specifics tab on Devpost before submitting.**

## Required

| Asked for | Where | How to see it |
|---|---|---|
| A scouting tool for pro VALORANT and Game Changers coaches | The whole app | Every Game Changers and VCT team in the data is in the team menus (Cloud9 GC included) |
| **Utility map:** where an opponent uses abilities, placed traps first, then recon, smokes, stalls and flashes | Scout, Habits | "How does [G2] [defend] [Haven]?": the habits list (traps first) and one ability at a time on the map, as 2 m squares with the top places marked and counted |
| Filter by player, agent, map, side, patch and round time | Scout, Filters and the sentence | Map and side are dropdowns in the sentence; players, agents, line-up, patch, weapon, ability and "last 6 months" are in the filter panel, which always says how many rounds are left. Round time: utility counts in the first 40 s, traps at any time; the Operator view and replays go through the round |
| **Operator profile:** how often they have it | Scout, Operator | "Operator in 35 of 130 rounds", with every team's rate; the Odin too |
| ... who holds it | Scout, Operator | "Who holds it": player, agent, rounds; "Changed hands mid-round in k of n" |
| ... where they stand with it, and how that changes during the round | Scout, Operator | The map at 5, 15, 30 and 45 s, and "Where it stands" with the top place at each time as "k of n" |
| ... how far forward | Scout, Operator | "How far forward": walking distance to the attackers' spawn at 15 s, every team as a dot, "Plays further forward than k of n teams" |
| **Every finding shows its evidence**, with the league rate and a warning for small samples | Everywhere | "30 of 38 rounds" and "9 of their last 12" on every habit; league rates for the Operator and empty sites; "Small sample" tags; the filter button turns amber under 20 rounds |
| **Send to the Lab:** a finding loads as a test ("attack into this setup") | Scout, Beat this setup | Select a habit, press Beat this setup: the Lab opens against that team with the setup as an area, launches, and searches for a way around it |
| At least one useful, data-backed tactical insight for Cloud9 | Scout and Black Box, `docs/cloud9-findings.md` | Cloud9 GC's Cypher Trapwire at C Site on Haven in 30 of 38 rounds (9 of their last 12); Cloud9's Lotus attacks spotted most at A Lobby. Checked on later matches |

## Submission (as far as we know it; confirm on Devpost)

| Asked for | Where |
|---|---|
| A public repository with an open-source licence | This repository, MIT (`LICENSE`) |
| A working demo judges can open | `npm run build` builds `web/dist`, which runs from any static server with its data (five maps, the top teams of each); hosting it is a manual step |
| A description of the JetBrains tools used | `AI_SHOWCASE.md`, `.run/` (WebStorm run configurations), `.junie/guidelines.md` |
| A short methodology write-up | `docs/methodology.md`, with every number in `docs/numbers.md` |
| A demo video of up to three minutes | `docs/submission/video-script.md` (2:40), played by `?demo=1` |
| Bonus: the AI-powered workflow story | `AI_SHOWCASE.md` (with gaps for your own words) |

## Goals beyond the brief

| Goal | Where | How to see it |
|---|---|---|
| Cut manual video review | Scout, Watch | The few rounds that show every main habit, plus one or two where they broke the pattern, each with event, date, opponent, map number, round and the time on the round clock; a click replays it on our map. "3 min of play instead of 9 hours of 12 matches" (G2 on Haven), calculated from the feed |
| Test an attack against everything a team really did | Lab | Launch runs a route against every round the team defended; the number is how far you get before they spot you |
| A better plan that holds up | Lab, Improve this attack | Chosen on older rounds, scored on newer ones: 33% to 71% of the way on 10,626 newer rounds (57% without the smokes it added); a plan tuned on other teams does as well, so it's about the map |
| The best way in | Lab, route menu | Every pro route ranked, picked on older rounds and scored on newer ones |
| A report to print for a meeting | Lab: Crash Report; Scout: scouting report | One US Letter page each, fits A4 |
| Their own attacks, honestly | Black Box | Each attack replayed only against rounds its opponent had played before that match |
| Show the method | How It Works (the ?) | The map drawn from thousands of real fights; the test results |
| What changed lately | Tested, left out | Marks for new, growing and fading habits weren't clearly more common than with the matches shuffled (`docs/methodology.md`) |
