![Crash Test](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/hero.avif)

> **Crash Test** runs your VALORANT attack against every round a team really defended.
> It shows how far you'd get before they spot you, finds a better plan, and scouts the team while you're at it.

| 🚀 Live demo | 🎬 Video | 💻 Code | 🔬 Methodology | 🤖 AI workflow |
|:---:|:---:|:---:|:---:|:---:|
| [**Open Crash Test**](LIVE_DEMO_URL) | [Watch on YouTube](VIDEO_URL) | [GitHub](https://github.com/vlww/Crash-Test) | [How every number was tested](https://github.com/vlww/Crash-Test/blob/main/docs/methodology.md) | [How the agents were used](https://github.com/vlww/Crash-Test/blob/main/AI_SHOWCASE.md) |

![A launch against G2 on Haven](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/launch.avif)
*One attack into C on Haven, run against all 130 rounds G2 defended there. Each orange mark is a round where they'd have spotted you.*

---

![Inspiration](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/inspiration.avif)

## Inspiration

Nobody finds out whether a plane flies by filling it with passengers. It goes in a wind tunnel first.

A VALORANT attack doesn't get a wind tunnel. A coach watches hours of match video, draws a plan on a whiteboard, and the first real test happens on stage, against the team it was meant to beat.

The strange part is that the evidence already exists. If you're about to attack Haven against G2, there are 130 recorded rounds of G2 defending Haven. We know where their players stood, where they were when they set their traps, and when they moved. People use those rounds to *describe* G2. I wanted to use them to *test* something.

So this is the whole idea: **draw the attack, then run it against every round they really played.**

*New to VALORANT? Five attackers try to plant a bomb (the spike) at a site called A, B or C. Five defenders try to stop them. Getting seen early usually means getting shot early.*

---

![What it does](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/what-it-does.avif)

## What It Does

Crash Test has three pages, and each one answers one question.

| Page | The question it answers | What you get |
|---|---|---|
| 🧪 **Lab** | *Would this attack get through?* | How far you get before they spot you, where it happens, and a better plan |
| 🔍 **Scout** | *How does this team play?* | Traps and habits, the Operator, and the few rounds worth watching |
| 📦 **Black Box** | *Where do our own attacks go wrong?* | The places a team's real attacks get spotted most |

### Start with one sentence

You fill in a sentence: *Attack **Haven** through **C Garage** against **G2 Esports***. Then you press **Launch**. For that attack, the answer is:

| What you learn | The answer |
|---|---|
| How far you get before they spot you | **28%** of the way to the site |
| Where they usually spot you | **Mid Doors**, in 55 of 130 rounds |
| Against the rest of the league | The league average is **36%**, so G2 is about **5 points harder** |
| Rounds where two or more defenders can see you | **22** of 130 |

### Change anything, see it right away

Drag the route, leave later, add teammates or drop a smoke. Every change is scored again against all 130 rounds as you make it.

![Dropping two smokes](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/live-edit.avif)
*Two smokes. The first barely helps (28% to 29%). The second one does (29% to 36%).*

### Or ask for a better plan

**Improve this attack** tries hundreds of routes, timings and smokes. It picks a winner using G2's older rounds, then scores it on their 42 newest, which the search never touched.

![Improving the attack](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/improve.avif)
*27% to 85% of the way. Without the smokes it's 66%, and the app tells you that too.*

### Find out what you're walking into

Scout shows a team's habits, and every habit comes with a count: *"Vyse Razorvine at C Window, 59 of 130 rounds."* It also profiles the Operator, the sniper rifle you really don't want to walk into: how often they have it, who holds it, where it stands as the round goes on, and how far forward it plays.

![Scouting G2 on Haven](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/scout.avif)
*Habits, the Operator over time, and the rounds worth watching.*

Then comes my favorite button. Pick a trap and press **Beat this setup**. The trap turns into a danger zone in the Lab, your attack runs into it, and Crash Test looks for a way around.

![Beating a trap](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/beat-setup.avif)
*From "they do this" to "here's a way around it" in one click.*

---

![How I built it](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/how-i-built-it.avif)

## How I Built It

![Architecture](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/img/architecture.jpg)

The match data is official VALORANT data, provided for this hackathon by GRID. A Python pipeline cleans it up. Everything after that runs in your browser: there's no server, no account and no AI model making up answers.

### I never gave it a map

This is the part I'd show someone first.

![The map learns itself](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/learned-map.avif)
*One real fight tells you two spots can see each other. Add thousands more and the map draws itself.*

To know when a defender could spot you, the app has to know who can see whom. Instead of tracing walls by hand, Crash Test learns it:

- **The floor** is wherever players have stood.
- **The sites** are wherever the spike was planted.
- **The sightlines** come from more than **500,000 real shots**. If players at two spots keep hitting each other, those spots can see each other.

Shots alone weren't enough, because a few odd fights can make two spots look connected. So the app also learns from silence: more than **3,600 hours** of opponents standing in two spots at the same time while *nothing* happened. A sightline between spots *a* and *b* only counts if it has seen enough fights there for the time opponents spent in those spots, about one for every ten seconds. The extra 10 stops a pair of spots from counting just because nobody spent much time there:

$$\frac{\mathrm{fights}(a,b)}{\mathrm{seconds}(a,b) + 10} \ge \frac{1}{10}$$

### Turning 130 rounds into one number

Each round stops the first moment a defender could see you. That sounds simple until rounds start ending early. If a round finishes when you're halfway there, you weren't spotted, but you didn't make it either.

Medical studies have the same problem when a patient leaves before the study ends, so I borrowed their answer, the **Kaplan–Meier curve**. At each distance *d* where someone gets spotted, *s* is the number of rounds spotted there and *n* is the number still running:

$$S(x) = \prod_{d \le x} \left( 1 - \frac{s(d)}{n(d)} \right)$$

The headline number is the average height of that curve over a route of length *L*. In plain words, it's how much of the route you cover before being spotted. (The curve is cut off once too few rounds are left to trust it.)

$$\mathrm{score} = \frac{1}{L} \int_{0}^{L} S(x) dx$$

### Comparing a team with the league, fairly

A team with 40 rounds can look special by luck. So the difference between a team and the league average is pulled toward zero, and it's pulled harder when there are fewer rounds (*n*):

$$\mathrm{shown} = \frac{n}{n + 80} \times (\mathrm{team} - \mathrm{league})$$

G2 got 8 points less than the league on that C attack, but with 130 rounds the app only claims 5.

---

![Technology](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/technology.avif)

## Technological Implementation

I built Crash Test in **WebStorm**. **JetBrains Air** ran Claude Code, which wrote most of the code from my briefs, while **Junie** worked beside it on its own branches.

![Agents working in JetBrains Air](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/jetbrains-air.avif)
*Claude Code building failure checks on main in Air, then Junie's finished jobs, each in its own worktree.*

### What each JetBrains tool did

| Tool | Its job | Where to see it |
|---|---|---|
| **JetBrains Air** | Ran Claude Code as the main agent on the project and gave each Junie job its own git worktree, so they could work at once without touching each other's files | The merge history on `main` |
| **Junie** | Took three self-contained jobs from start to commit | `ccc1fca`, `f18fd4b`, `9efb02d` |
| **WebStorm** | One place for the TypeScript app, the Python pipeline and the checks, with seven shared run configurations | `.run/` |
| **Junie guidelines** | The project's real rules, such as "never fake a number", written down so every agent follows them | `.junie/guidelines.md` |

### Junie's three jobs

| Job | What Junie delivered | What happened when it was merged |
|---|---|---|
| 🔗 **Copy link** | A whole plan packed into a link, with every field checked when it's opened | Tested in a real browser: 15 checks that every part of a plan comes back, plus four broken links |
| 🗺️ **Split and Ascent** | Two more maps, from the pipeline to the map picker | A full rebuild gave exactly the same accuracy numbers Junie had reported |
| 🧪 **UI tests** | A test suite that opens every page, menu and panel at five screen sizes | **It caught a real bug:** Scout's attack/defend menu couldn't be used from the keyboard. Fixed, and the suite now passes |

That last one is why I liked this setup. Junie wasn't asked to agree with the app. It was asked to break it, and it did.

### Under the hood

| What | The number |
|---|---|
| Match data processed | 857 series, about 2,080 maps |
| Rounds processed | **26,154**, on five maps |
| Time to score an edit against 130 rounds | **About 5 ms** |
| Animation | 120 frames per second on my laptop |
| Cross-check | The TypeScript engine and a Python reference give identical results on shared test cases |
| Automated checks | Layout at six window sizes, contrast, keyboard use, broken links, 34 test reports, and no route through a wall |
| Published numbers | One command, `npm run numbers`, re-runs every test and fails if the docs quote a number it can't reproduce |

### Does it actually work?

The rule is simple: **anything chosen on older rounds is only scored on newer ones.**

![Results on unseen rounds](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/img/results.jpg)
*280 attacks against the 50 teams with the most rounds, ten per map.*

The map it learned holds up too. Given a real duel and another pair of opponents at the same moment, how often does it rank the real duel higher? A coin flip would get 0.5.

| Test | Haven | Lotus | Pearl | Split | Ascent |
|---|:---:|:---:|:---:|:---:|:---:|
| Accuracy (AUC) on newer matches | 0.930 | 0.932 | 0.924 | 0.940 | 0.919 |
| Real duels on a sightline it had learned | 97.5% | 96.9% | 97.3% | 98.1% | 96.8% |

---

![Design](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/design.avif)

## Design

A coach the night before a match doesn't want a dashboard. They want an answer. So Crash Test is built like a finished product with one rule: **one page, one question, one big number.**

| Choice | Why |
|---|---|
| **A sentence instead of a form** | *"Attack Haven through C Garage against G2"* needs no instructions |
| **An orange mark means "spotted"** | You can read the result off the map before you read a word |
| **The sky follows your attack** | The further you get, the higher you fly and the darker it gets |
| **Pixel clouds and a little airplane** | You're flight testing a plan. It should feel like it |
| **Every number shows its count** | "59 of 130 rounds" is something you can check, and small samples say so |
| **No scrolling on a laptop screen** | The map and the answer sit side by side |

It's also a complete loop. You scout a trap, test an attack against it, improve the plan, then print it. Nothing is a dead end.

![The two reports](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/img/reports.jpg)
*The Crash Report for a plan and the scouting report for a team. Each fits on one page.*

And it works for more people: every main control can be reached from the keyboard, text contrast is measured on the real page, and the motion calms down if your computer asks for less of it.

---

![Impact](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/impact.avif)

## Potential Impact

**The problem:** preparing for an opponent takes hours, and at the end of it you still can't try your plan.

| Who | Today | With Crash Test |
|---|---|---|
| **Head coach** | Picks an attack from memory and a whiteboard | Compares attacks on the opponent's real rounds before choosing |
| **Analyst** | Searches hours of video for patterns | Starts with the habits, the counts and the exact rounds to open |
| **In-game leader** | Hears "watch out for C Window" | Sees the route, the timing and the smokes that get around it |
| **Smaller teams** | May not have an analyst to watch everything | Get a first look in a few minutes |

### Less video, better questions

Crash Test picks the fewest rounds that show all of a team's main habits, plus one or two where they broke the pattern.

| Team | Match video | What to watch instead |
|---|:---:|:---:|
| G2 on Haven | 9 hours | **3 minutes** |
| Average over 239 team and map pairs | 5.6 hours | **3.8 minutes** |

The point isn't to replace watching video. It's to know which three minutes to watch first.

### Something Cloud9 could use

| Finding | Evidence |
|---|---|
| Cloud9 GC's Cypher sets a trapwire at C Site on Haven | 30 of 38 defense rounds, and 9 of the last 12 *(small sample)* |
| Cloud9's attacks on Lotus are most often spotted at A Lobby | 167 of 584 attack paths |

One is a habit an opponent could plan around. The other is a place to try a different smoke or a different timing, and Black Box sends it straight to the Lab.

![Black Box](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/black-box.avif)
*Black Box, here with Sentinels on Lotus. Each attack is only replayed against rounds its opponent had already played.*

### What it won't tell you

I'd rather you trust it for the right things:

- **It doesn't predict wins.** It measures how far you get before being spotted.
- **Recorded defenders can't react.** They won't hear you or rotate, so each round stops the moment they'd see you.
- **Smokes are modeled**, which flatters them. That's why Improve always shows the score without the smokes it added.
- **It ends at the site.** Planting and holding aren't covered yet.

---

![Innovation](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/innovation.avif)

## Quality of the Idea

There are already good tools on both sides of this problem. Strategy boards like [ValoPlant](https://overwolf.com/app/valoplant) let you draw a plan, and it can replay your own matches too. Platforms like [statsIQ](https://statsiq.net/) tell you how an opponent plays. **Crash Test connects the two.** It takes the plan you drew and puts it inside the rounds they played.

| What you can do | Strategy board | Stats platform | **Crash Test** |
|---|:---:|:---:|:---:|
| Draw an attack | ✅ | ❌ | ✅ |
| See how an opponent plays | From matches you played | ✅ | ✅ |
| **Run your attack against their real rounds** | ❌ | ❌ | ✅ |
| **Get a better attack, scored on rounds it never saw** | ❌ | ❌ | ✅ |

*Based on the tools I looked at and how they describe themselves.*

What makes it different:

1. **It tests the future with the past.** Most scouting ends with "here's what they do". Crash Test keeps going to "here's what happens if you do this".
2. **It learned the map from fights.** Nobody drew the walls.
3. **It argues with itself.** It shows the version without smokes, admits when a sample is small, and says so when it can't find anything better.

---

![Demo](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/demo.avif)

## Presentation

The video follows one story from start to end, all in the real app: an attack into C against G2.

| # | What you'll see | What to look for |
|:---:|---|---|
| 1 | **The problem** | A plan that only gets tested on stage |
| 2 | **Launch** | 130 real rounds at once, and one number |
| 3 | **Scout** | The trap that explains it, with its count |
| 4 | **Beat this setup** | The same trap, now a danger zone in the Lab |
| 5 | **Improve** | The better plan, scored on rounds it never saw |
| 6 | **Report** | One page to take into the meeting |
| 7 | **Black Box** | Where G2's own attacks get spotted |
| 8 | **How it works** | Thousands of fights turning into a map |

**In one breath:** VALORANT coaches can't test a plan before a match. Crash Test runs it against every round the opponent really defended, so they can fix it the night before instead of on stage.

---

![Challenges](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/challenges.avif)

## Challenges

The hardest bugs weren't crashes. They were good-looking numbers that turned out to be wrong.

| What went wrong | How I noticed | What fixed it |
|---|---|---|
| **G2 saw far too much.** They spotted the attacker within two seconds in 91 of 130 rounds | The very first screenshot looked wrong | Learning from the moments when nothing happened, not just from fights |
| **The optimizer cheated.** It "won" by standing still until rounds ended | Its best plans all left strangely late | The Kaplan–Meier score. In a test built to fool it, the old score rose from 0% to 37.5% just by waiting. The new one didn't move up |
| **It got lucky.** The best of about 640 plans won on old rounds and lost on new ones | Scoring it on rounds it hadn't seen | A plan now has to win in three separate time periods, even if you're 1.5 seconds early or late |
| **GRID isn't a video.** Positions only arrive when something happens, like a shot or a kill | Measuring the gaps before building on them | A defender only counts if their position is known within four seconds |
| **A feature coaches would love didn't hold up.** I wanted to flag habits that changed recently | It flagged 1.8% of habits. With the matches shuffled at random, it still flagged 0.9% | I left it out |

---

![Accomplishments](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/accomplishments.avif)

## Accomplishments

- 🛫 **Better plans that hold up.** On 10,626 rounds the search never saw, attacks went from **33% to 71%** of the way. The better plan won in **278 of 280** tests.
- 🗺️ **A map that drew itself**, accurate enough to pick out real duels on five maps.
- ⚡ **It feels instant.** An edit is scored against 130 real rounds in about 5 milliseconds.
- 🤝 **Agents that checked each other.** Junie's tests found a bug that Claude Code had missed.
- 📏 **Results I tried to break first.** For the league comparison, I committed the method and the pass rule *before* running the test. Then it passed.
- 📄 **A finished product**, from the first launch to a printed page.

---

![What I learned](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/what-i-learned.avif)

## What I Learned

**My favorite assumption was wrong.** I was sure that a plan tuned on G2 would beat G2 best. So I tested it across 141 teams:

| Plan tuned on... | How far it got on that team's newer rounds |
|---|:---:|
| That team's own rounds | 68% |
| Everyone else's rounds | **70%** |

Tuning on your opponent doesn't help. A good attack is mostly good because of the *map*. It wasn't the answer I wanted, but it made the app better, because it now keeps two things apart: *Improve* finds what works on the map, and *Scout* and *Launch* show what this team really does.

**So is there anything specific to a team?** Yes, but it's small. How a team differs from the league on older rounds does predict how it differs on newer ones, and the error drops by 8%. That's the "5 points harder" you see after a launch.

A few more things I'll take with me:

- **Look at the picture.** A screenshot caught the false sightlines before any test did.
- **Give agents rules, not just tasks.** "Never fake a number" did more for this project than any clever prompt.
- **An honest limit builds trust.** "Without smokes: 66%" makes the 85% next to it easier to believe.

---

![What's next](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/whats-next.avif)

## What's Next

| Next | Why it matters |
|---|---|
| 🧠 **Defenders who react** | Recorded players can't hear you or rotate. Modeling that would make smokes and timing much more realistic |
| 💣 **After the plant** | Reaching the site is only half the round |
| 🎯 **Plans aimed at one opponent** | Improve finds what works on the map. Next, I want it to search for what works on *this team* |
| 💥 **Where abilities land** | The data says where a player stood, not where the smoke went |
| 🗺️ **More maps** | Adding Split and Ascent was one Junie job, so the path is already there |

---

![Try it yourself](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/try-it.avif)

## Try It Yourself

**[Open Crash Test](LIVE_DEMO_URL)** in a recent browser like Chrome on a computer. No account and nothing to install.

| Step | Do this | You'll see |
|:---:|---|---|
| 1 | Press **Launch** | 130 real rounds against your attack, and one number |
| 2 | Press **Improve this attack** | A better plan, with and without its smokes |
| 3 | Open **Scout** and pick **Vyse Razorvine at C Window** | Where G2's player stood to set it, and in how many rounds |
| 4 | Press **Beat this setup** | The trap as a danger zone, and a way around it |
| 5 | Press **Get report** | Your plan on one page |
| 6 | Press the **?** in the corner | How the map drew itself |

In a hurry? Add `?demo=1` to the address and the app plays the whole story by itself in about two and a half minutes.
