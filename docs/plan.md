# Crash Test: plan

## What the data actually looks like (checked on real files, Dec 26)

- Positions are not a steady sample rate. Every player's position rides along on other events (kills, damage, ability casts, plants, clock ticks). In three Haven series, 47–54% of round-seconds have a sample within 1 s, 65–74% within 2 s and 84–90% within 4 s. Gaps of 8–12 s happen when nothing is going on. The engine has to know when it does not know where a defender is.
- `round-ended-freezetime` carries a full state: side, agent, inventory, position for all ten players. The Operator's ID is `operator`.
- Kill and damage events carry both players' positions. Damage events outnumber kills about 3:1, and gun damage also proves a sightline, so the sightline model can learn from both.
- GRID coordinates are the game's own coordinates in centimetres. A Haven plant at (6155, −9205) sits 155 cm from the public "A Site" callout at (6309, −9226). That gives a way to verify site letters and to name places in plain words ("A Long", "Garage") without ever being given a map shape.

## Architecture

```
../stl-hackathon-2026-grid-starter   (data, read-only, path from STL_DATA_DIR)
          │
pipeline/  Python 3.14, uv
  extract    stream each series once → per-round records (sides, positions, kills,
             plants, abilities, weapons) → data/cache/  (ignored, resumable, parallel)
  mapgeo     walkable ground from where players stood → smooth vector outline;
             bomb sites from plant positions, letters checked against callouts
  sight      1.5 m cells; two cells see each other if a real kill or gun hit
             happened near both → bit matrix per map (an aggregate)
  routes     real attacker paths, snapped to walkable ground → named presets
  evaluate   honest numbers on later matches (AUC, calibration, search holdout)
  bundle     compact per-map files for the browser → data/build/  (ignored)
          │
web/  TypeScript, Vite, React
  engine     pure TS: route timing, A* on walkable cells, contact test, smokes.
             Same results as the Python reference (tested on shared fixtures).
  worker     "Improve this attack" search off the main thread
  render     custom Canvas 2D: map island, ghosts, crashes, sky
  screens    Lab · Black Box · Scout · How it works · Crash Report (vector PDF)
```

**Contact test.** For each recorded round and each quarter second: where is the attacker on the route, which defenders are alive and known (a real sample within 4 s), and does any of them share a learned sightline with the attacker that no smoke blocks? The first hit crashes the round. 100 rounds × 400 steps × 5 defenders is about 200,000 bit lookups, a couple of milliseconds, so dragging can re-run everything every frame.

**Improve this attack.** Candidates come from real pro paths to the same site, plus time shifts, holds and small detours that stay on walkable ground. The winner is picked on the opponent's older rounds. The number shown is its score on newer rounds the search never saw.

**Hosted demo.** A config file lists the matchups to ship. The build copies only those processed per-map files. GRID's original files are never shipped or committed.

## Visual direction

- The sky is the interface. A higher clean-round score lifts the scene from daylight to deep blue and stars, smoothly. The best variation found draws a ceiling line.
- The map is a floating island drawn from the learned outline: smooth edges, a slight extruded side, a soft shadow on the clouds below. It is a drawing, not a grid of blocks.
- Every recorded round is a small square in a formation. When a defender spots the attacker, the map flashes, a line joins the two players, and that round's square falls out of the formation in pixel debris while the big number drops. When many rounds crash together, time slows.
- Pixel squares are only an accent (clouds, impacts, debris, transitions). Everything a coach reads stays clean.
- Type: Archivo Expanded Black for the one big number, Archivo for reading, Departure Mono for small data. All OFL, hosted locally.
- No charting library. Each chart is drawn for what it shows.

## Milestones

1. **Setup.** Git rules, ignore list, plan, decision and build logs.
2. **Pipeline + sightlines on Haven.** Extract, walkable map, sites, sightline matrix. Reproduce the prototype numbers (AUC ~0.84, risk calibration).
3. **Thin Lab.** One map, one opponent, one real preset, Launch, real crashes. End to end.
4. **Lab depth.** Draw and drag, timing and holds, smokes, instant re-scoring, filters (map, opponent, recent, Operator), click a crash to open the real round.
5. **Improve this attack.** Worker search with a visible search animation, honest held-out score, side-by-side in words, "Beat it".
6. **Polish pass.** Screenshots at 1440×900 and 1920×1080 including mid-animation, at least two critique-and-fix rounds. Reduced motion, keyboard, tablet.
7. **Lotus and Pearl.**
8. **Team mode.** Measure how the clean-round score collapses with five routes, then pick a team metric that stays meaningful.
9. **Black Box.** Cloud9 and Cloud9 GC attacks replayed against strictly earlier rounds, with hits and misses.
10. **Scout.** Utility map, Operator profile, evidence on every finding, Send to Lab. Findings checked on later matches.
11. **Crash Report PDF.** Vector, one or two pages, rendered to an image and checked.
12. **How it works.** Kill lines accumulate until the map appears, plus the honest test results.
13. **Finish.** `?demo=1`, README, Junie tasks, demo bundle config, fresh-clone run-through.
