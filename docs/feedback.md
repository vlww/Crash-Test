# Outside feedback

What someone outside the project said, and what changed because of it. The feedback is quoted exactly as it was given; nothing here paraphrases it.

## The feedback

> [friend's exact words]

## What changed (Dec 29)

Each change is described in full, with its numbers, in [methodology.md](methodology.md) and [decisions.md](decisions.md).

- **Team against the league average, tested first.** The question (does a team's difference from the league average on older rounds predict its difference on newer rounds?) and its pass rule were written into the methodology and committed before the test ran. Both measures passed: how far a route gets, and where a team spots you. After Launch the Lab now shows the league average and how far this team is from it ("League average: 36%. G2 is about 5 points harder."), the place line shows the league average beside the team's rate, "Find the best way in" shows each route's difference from the league average, and the Crash Report prints the same.
- **Crossfires.** After Launch, and in the Crash Report: "Two or more defenders see you in 22 of 130 rounds." The methodology says what this counts and that it doesn't predict who wins the fight.
- **Latest line-up.** A one-click filter in the Lab and Scout with its round count and the five names, and a warning when the sample is small. All rounds stay the default.
- **Honest numbers.** The Lab opens on the demo's attack (C Garage). How It Works shows the better plans without the smokes Improve added, on the same rounds. The plant, the post-plant, sound and rotations are listed as limits.
- **Ready for recording.** `?demo=1&captions=0`, `window.__demo`, timing from the clock a recorder controls, and a build that runs from a static server with its data.
