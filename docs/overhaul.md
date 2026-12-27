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
