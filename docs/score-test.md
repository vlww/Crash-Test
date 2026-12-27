# The new score, tested on later matches

The score is now **how far you get before you're spotted**: for each recorded round, the distance along your route at which a defender first could see you. Rounds that end, or lose track of a defender (no position for 12 s), before your route is finished are censored: we only know they hadn't spotted you up to there. A Kaplan–Meier curve over distance combines them. The headline is the restricted mean: the average share of the route you cover before being spotted. Where fewer than 15% of rounds (at least 5) are still being followed, the curve counts as zero, so a few lucky long rounds can't lift the score.

Each opponent's older two thirds of defending rounds were the reference. Every real attacker path in its newest third was scored against them (15 teams per map with at least 60 rounds). Data: `data/build/score-eval.json`, produced by `npm run task:score`.

## Moment by moment (the fair test)

Every 2 s of each real path until that player's first kill or death. Both measures use only what happened up to that moment. Outcome: was the player in a kill in the next 6 s? AUC, 0.5 = guessing.

| | Haven | Lotus | Pearl |
|---|---:|---:|---:|
| Old: share of reference rounds that would see you here | 0.694 | 0.655 | 0.695 |
| New: chance they spot you in the last 2 s, if they hadn't before | 0.598 | 0.557 | 0.620 |
| Moments | 49,264 | 45,650 | 26,753 |

The new measure's building block is less sharp per moment. It is still ordered: on Haven, moments under 5% led to a kill within 6 s 6.0% of the time, moments of 40% or more 17.0%.

## Whole route

Harrell's concordance index: does the score rank two real paths in the order they really got? (0.5 = guessing)

| | Haven | Lotus | Pearl |
|---|---:|---:|---:|
| New: distance before spotted | 0.629 | 0.635 | 0.723 |
| Old: never spotted on the whole route | 0.375 | 0.438 | 0.433 |
| Route length alone | 0.791 | 0.815 | 0.823 |

The old score ranks real paths worse than guessing, because a long route is almost never unseen from start to end. **This test is flawed**, though: a real path stops when the player dies, so its length already contains the answer, and length alone scores best. It shows the old score's structural problem. It is not clean evidence for the new one.

## Where they spot you

The most common place the reference rounds spot a path, compared with where that player's first fight really was:

| | Haven | Lotus | Pearl |
|---|---:|---:|---:|
| Right place | 255 of 1,379 (18%) | 234 of 1,043 (22%) | 182 of 572 (32%) |
| Always guessing the most common place | 235 (17%) | 113 (11%) | 78 (14%) |

## Can a plan exploit censored rounds?

Tested directly in `web/tests/progress.test.ts`. A synthetic corridor: a defender covers the far half. In the 10% longest rounds he is dead late, so a plan that waits until those are the only rounds still running looks perfectly safe. The old "unseen among finished rounds" score rose from 0% to 37.5% by leaving 45 s late. The distance score did not rise. Improve this attack also caps leave times and holds at the 90th percentile of real pro routes on that map.
