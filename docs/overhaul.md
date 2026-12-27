# Overhaul notes

Screenshots of every screen before the overhaul: `shots/before/` (not in git).

## What I'd change beyond the brief

- **Every round becomes a plane.** Instead of 130 squares beside the map, 130 small planes fly the route together in a loose formation. When a round's defender would spot you, a line snaps to that plane. The plane stops, turns orange and fades where it was spotted. The swarm thinning out is the result, so the square grid and the falling blocks go away.
- **"Where" before "how much".** The result is written over the map at the place it happens, with one number next to it.
- **A direct opening route.** The current preset doubles back near A Lobby, because the real path it came from wiggles. Presets will drop back-and-forth wiggles, and the opening plan will be one that moves steadily toward the site.
- **Holds move to the timeline.** The orange arcs on waypoints are cryptic.
- **Distance, not seconds, on the "when they spot you" strip,** so it matches the new score.
- **Rounds the data can't follow are set aside honestly.** If a round ends or loses track of a defender (no position for a long stretch), we only know they hadn't spotted you up to there. The score handles that with a survival curve (Kaplan–Meier) instead of guessing.
- **Site letters** sit at the middle of the walkable part of each site. Callout labels are placed where they don't hit walls, the route or each other.
- **Walls vs ground:** ground stays bright; walls become clearly darker raised blocks.
- **Public demo loads in pieces:** the first screen only needs one map and one team (about 2 MB). Everything else loads when picked.

## Plan

1. **Score.** Distance covered before first being spotted, per round. Censored rounds count only up to where they stop. Summaries: the place they usually spot you, and how far you get in a typical round, as a share of the route. Test it on later matches against the old score, and test that Improve can't exploit censored rounds.
2. **Lab, first visit.** Sky, map, one direct route, the plane waiting at the start, "You start here" and "Plant the bomb here", one question, one Launch button.
3. **Launch.** The swarm flies, rounds drop out where they're spotted, and it ends on "G2 usually spots you at A Lobby". Next step: Improve this attack. Then the toolbar.
4. **Improve.** Waves of planes fly candidate routes in place, each wave smaller and better. The winner lights up and becomes your plan, shown beside the original with at most three changes.
5. Stop and show you. Then: picker, Black Box, Scout, How It Works, report, demo mode, copy file, line-break checker, fresh-clone test on three maps.

## Second pass (Dec 27): checklist

Lab, opening
- [x] Sentence of big dropdowns where the headline was: Attack [map] through [route] against [team]; Launch below
- [ ] No picker in the header; same dropdowns in Black Box and Scout
- [x] Nothing runs and no results until Launch, even for returning visitors
- [x] After Launch the dropdowns stay put, smaller, result below

Lab, layout
- [x] Start-to-Site bar above the map, empty track from the start, fills during Launch
- [x] Map centred in its space before and after the toolbar appears
- [x] Right side balanced (not top-heavy)

Lab, markers (no planes on the map)
- [x] Attacker: round dot with a facing wedge; defenders: smaller dots, other colour
- [x] One attacker during Launch; spot = line from defender + orange mark that stays on the route; same marks fill the bar
- [x] Improve: routes drawn by small dots; spotted dot turns orange, line fades; final clearly wins; readable with hundreds

Lab, results
- [x] Live count of rounds that haven't spotted you (large, no monospace anywhere)
- [x] Launch and Improve numbers agree or say plainly which rounds
- [x] "Usually spots you at X" only when X really is most common, with how often
- [x] Improvement shown on map and bar; switch between mine and better
- [x] No route passes through walls (check every preset and improved route)
- [x] Labels never cover the route or place names

Then
- [x] Black Box, Scout, How It Works rebuilt
- [x] PDF and ?demo=1 rebuilt to match
- [ ] Scout: insights across all teams (league.json is built, not yet shown)
- [ ] Polish rounds x3 at 1440x760, 1395x760, 1512x827, 1920x970, 2560x1300, incl. mid-animation
- [ ] Fresh-eyes test on every page
- [ ] Break it: every map, thin teams, odd routes, odd smokes, resizing, keyboard, reduced motion
- [ ] Recheck numbers and claims
- [ ] README, docs/copy.md, fresh-clone x3, demo build (lazy load, more matchups, picker only offers included teams)
- [ ] Junie tasks updated
