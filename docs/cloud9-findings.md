# Findings for Cloud9

Each finding comes from the built data (`data/build/blackbox.json` and the Scout files). The "older / newer" split is by match date, and the newer half was never used to pick the finding. Numbers as of the Dec 26, 2026 build.

## Where Cloud9's attacks get caught (Black Box)

Each real Cloud9 attack path, up to death, plant or 40 s, was replayed against the opponent's defending rounds from *earlier days only*. A path counts as caught at a place when it stayed clean in fewer than half of those earlier rounds and that place was where it was caught most.

| Team, map | Most exposed place | All paths | Older half | Newer half |
|---|---|---:|---:|---:|
| Cloud9, Lotus (Mar–Aug 2025) | A Lobby | 194 of 600 | 83 of 300 | 111 of 300 |
| Cloud9, Haven (Apr–Aug 2025) | A Lobby | 106 of 400 | 53 of 200 | 53 of 200 |
| Cloud9 GC, Lotus (Aug 2026) | C Lobby | 33 of 120 | 15 of 60 | 18 of 60 |

**Use:** A Lobby on Lotus is the most exposed part of Cloud9's attacks, and it got worse over the season. In the Lab, load *A site via Tree* or *A site via Main* against NRG or Sentinels (Cloud9's most frequent Lotus opponents in the data), drop a smoke on the first danger spot, and compare timing with *Improve this attack*.

## What opponents can read from Cloud9 GC's defence (Scout, self-scouting)

| Finding | Rounds | Older | Newer |
|---|---:|---:|---:|
| Cloud9 GC's Cypher placed a trapwire from C Site on Haven | 30 of 38 | 21 of 26 | 9 of 12 |
| Cloud9's Vyse placed a Razorvine from C Main on Lotus (2025) | 42 of 71 | 30 of 48 | 12 of 23 |
| Cloud9's Killjoy placed an alarm bot from B Site on Haven (2025) | 28 of 51 | 21 of 41 | 7 of 10 |

**Use:** these are the setups an opponent scouting Cloud9 would find first. The C-site trapwire on Haven is placed in the same spot in roughly four of five rounds, and it held up in the newer matches.

Positions are "cast from": landing spots are not recorded. Samples are small for Cloud9 GC (one or two matches per map), so read their rows as hints.
