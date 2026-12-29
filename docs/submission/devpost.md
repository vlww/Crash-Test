# Crash Test

**Try your attack against every round they really played, before the match.**

## The problem

A pro VALORANT coach preparing for a match has to decide how to attack the other team's defense: which way into which site, when to go, where to smoke. The plan is drawn on a whiteboard from hours of match video, and the first real test is on stage, against the team itself. There is no way to try it first.

Two things make that worse. Watching enough of an opponent takes hours: one team's matches on one map add up to several hours of video. And what a coach sees in a few rounds can be luck.

## Who has it

Coaches and analysts of pro and Game Changers teams, the night before a match. Players too, when they want to know why a way in keeps getting them caught.

## What it does

**Lab.** Pick a map, a route and an opponent: "Attack Haven through C Garage against G2 Esports". Launch runs the route against every round G2 really defended on Haven, all 130 at once. Each round stops the moment one of their recorded players could have seen you, and the answer is one number: you get 28% of the way to the site, on average, before they spot you; they usually spot you at Mid Doors (55 of 130 rounds, 42%, against a league average of 31%). League average: 36%, so G2 is about 5 points harder than the league on this route, a difference that held up on newer rounds in a test planned before it ran. Two or more defenders see you in 22 of 130 rounds. Drag the route, leave later, drop a smoke where you click, add teammates, filter to their latest line-up, and the numbers update at once. *Improve this attack* searches hundreds of plans, smokes included, and shows a better one, scored only on G2's newest rounds, which the search never used, with the same plan's result without the smokes it added.

**Scout.** "How does G2 defend Haven?" Their habits with the evidence ("Vyse Razorvine at C Window, 59 of 130 rounds"), the Operator (how often, who holds it, where it stands as the round goes on, how far forward compared with every other team), and the few rounds worth watching: each with the event, date, opponent, map number, round and the time on the round clock, and a replay on our map. For G2 on Haven that's 3 minutes of play instead of 9 hours of matches. Select a habit and *Beat this setup* opens the Lab with it on the map and searches for a way around it.

**Black Box.** Where any team's own attacks get spotted, each attack replayed only against rounds its opponent had played before that match.

**Reports.** A one-page Crash Report of a plan and a one-page scouting report of a team, made to be printed and taken into a meeting.

## How it works

We never gave the app a map. It learned the floor from where players have stood, and who can see whom from thousands of real kills and hits, checked against the moments opponents stood in sight of each other and nothing happened. Launch checks every quarter second of every recorded round: could a living defender, whose position is known, see you, with no smoke in between? A survival curve over the route turns rounds that end early into honest partial evidence.

Everything that picks the best of many is picked on a team's older rounds and reported on its newest ones. That's why the numbers hold up:

- Improve takes the plans from 33% to 71% of the way on 10,626 newer rounds the search never saw, across 280 searches against the 50 teams with the most rounds (ten per map); without the smokes it added, the same plans get 57%.
- That gain isn't about the opponent: a plan tuned on every other team does as well on a team's unseen rounds (70%) as one tuned on that team (68%).
- What is about the opponent is smaller and real: a team's difference from the league average on its older rounds predicts its difference on its newer rounds, for how far a route gets and for where it is spotted, both with 95% intervals that exclude zero. The app shows that difference, pulled toward the league average for small samples.
- Across 239 teams, the rounds worth watching show every main habit in 3.8 minutes of play instead of 5.6 hours of matches.
- The learned sightlines tell a real duel from another pair of players at the same moment with an AUC of 0.92 to 0.94 on all five maps.

One command reproduces every number, and the methodology says what each test is and what it can't tell you.

## What we learned

- **Checking beats cleverness.** Our first sightlines said G2 spotted the attacker in 91 of 130 rounds within two seconds; the cause was fights learned from places opponents share quietly at round start. Our first optimizer won by waiting for rounds to end. Our first "best way in" scored routes on the same rounds it picked them on. Each was caught by testing on rounds the method had never seen.
- **Some good ideas don't hold up.** A mark for habits that changed lately sounded essential to coaches; on this data it was barely more common than with the matches shuffled in time, so it isn't in the app.
- **The opponent mattered less than we thought.** We expected a plan tuned on one team to beat that team best. Tested offline against plans tuned on everyone else, it didn't, so the app shows Launch and Scout as what this team really did, and Improve as a better plan for the map.
- **Honesty is a feature.** Recorded defenders can't react, so the app says smokes are modeled; small samples say so; it never claims to predict wins.

## Built with

TypeScript, React and Canvas 2D in the browser (the whole engine runs there, in milliseconds), Python for the data pipeline, pdf-lib for the reports, and GRID's official VALORANT data. Built in WebStorm with JetBrains Air running Claude Code as the coding agent, and JetBrains Junie on separate tasks in its own worktrees; see `AI_SHOWCASE.md`.

## What's next

- More maps beyond the five.
- Defenders who react: today the recorded rounds can't respond to a smoke or a new route, which flatters smokes.
- A search that looks for what is specific to one opponent, now that the check shows the current one finds what works on the map.
