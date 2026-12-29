![Crash Test](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/hero.avif)

> **Crash Test** lets VALORANT teams test an attack against every round their opponent defended on that map. It shows where they would get spotted, suggests a better plan and scouts the opponent.

| Live Demo | Project Code | Bonus Prize |
|:---:|:---:|:---:|
| [**Open Crash Test**](https://crash-test-cloud9.vercel.app) | [GitHub Repository](https://github.com/vlww/Crash-Test) | [AI Workflow Story](https://github.com/vlww/Crash-Test/blob/main/AI_SHOWCASE.md) |

![Launching an attack](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/launch.avif)
*Testing an attack on Haven against 130 rounds G2 defended*

---

![Inspiration](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/inspiration.avif)

## Inspiration

VALORANT coaches spend hours watching an opponent's matches before they play them. They use what they see to plan attacks on a whiteboard, but they don't find out if a plan works until the match starts.

The data to check a plan already exists. G2 has 130 recorded rounds defending Haven, and those rounds show where the players were and what abilities they used. Most tools turn that data into stats. I wanted to use it to test a plan before the match.

The name comes from car crash tests, where engineers find problems before anyone drives the car. The airplanes and clouds are there because the hackathon is called Sky's The Limit.

If you haven't played VALORANT, two teams of five take turns attacking and defending. The attackers try to plant a bomb at a site called A, B or C, and the defenders try to stop them. Getting spotted early often means losing players before you reach the site.

---

![What it does](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/what-it-does.avif)

## What It Does

Crash Test has three pages.

| Page | What it's for | What you see |
|---|---|---|
| **Lab** | Testing and improving an attack | How far you get, where you get spotted and a better plan |
| **Scout** | Learning how a team plays | Their traps, their habits and how they use the Operator |
| **Black Box** | Reviewing a team's own attacks | The places where their attacks get spotted most |

### Testing an attack

You pick a map, a route and an opponent, then press **Launch**. Crash Test runs your route against every round that team defended on that map. Each round stops as soon as one of their players could have seen you.

These are the results for attacking C on Haven through Garage against G2.

| Result | Value |
|---|---|
| Average distance before getting spotted | **28%** of the way to the site |
| League average for the same route | **36%** |
| Where G2 usually spots you | **Mid Doors**, in 55 of 130 rounds |
| Rounds where two or more defenders see you | **22** of 130 |

### Editing the plan

You can drag the route, change the timing, add teammates or place smokes. The score updates after every change.

![Placing two smokes](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/live-edit.avif)
*Adding two smokes raises the score from 28% to 36%*

### Finding a better plan

**Improve this attack** tries hundreds of routes, timings and smokes. It picks the best plan using G2's older rounds, then scores it on their 42 newest rounds, which it never used during the search. For this attack, the plan went from 27% to 85% of the way. Without the smokes it's 66%.

![Improving an attack](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/improve.avif)
*Searching for a better plan and comparing it with the original*

### Scouting the opponent

Scout lists what a team does most often and how many rounds each habit appeared in. For example, G2's Vyse used Razorvine at C Window in 59 of 130 rounds. It also covers the Operator, the strongest sniper rifle in the game. You can see how often they have it, who uses it and where that player stands during the round.

![Scouting G2](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/scout.avif)
*G2's habits, Operator positions and a round replay*

If a trap is in your way, select it and press **Beat this setup**. The Lab marks that area as dangerous and searches for a plan that avoids it.

![Beating a trap](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/beat-setup.avif)
*Finding a route around G2's Razorvine*

---

![How I built it](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/how-i-built-it.avif)

## How I Built It

![Architecture](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/img/architecture.jpg)

GRID provided official VALORANT match data for this hackathon. A Python pipeline cleans it up and builds the files for each map. The app itself is written in TypeScript with React, and all of the calculations run in the browser.

### Learning the map

The app needs to know where players can walk and which spots can see each other. I didn't have that information, so Crash Test works it out from the match data.

![Building the map from fights](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/learned-map.avif)
*Real fights being used to build the map of Haven*

- The floor comes from everywhere players have stood.
- The sites come from where the bomb was planted.
- The sightlines come from more than 500,000 shots that hit or killed someone.

A few unusual shots can make two spots look connected when they aren't. To fix that, the app also uses more than 3,600 hours of opponents standing in two spots at the same time without fighting. Two spots count as connected when there are enough fights between them for the time players spent there.

$$\frac{\mathrm{fights}(a,b)}{\mathrm{seconds}(a,b) + 10} \ge \frac{1}{10}$$

### Calculating the score

Some rounds end before your attack would have reached the site. You weren't spotted in those rounds, but you didn't reach the site either, so counting them as a success or a failure would be wrong.

I used a Kaplan–Meier curve, which is common in medical studies where some patients leave early. At each distance *d*, it uses the number of rounds that spotted you there, *s*, and the number of rounds still running, *n*.

$$S(x) = \prod_{d \le x} \left( 1 - \frac{s(d)}{n(d)} \right)$$

The score is the average of that curve over the full route length *L*. It tells you how much of the route you cover before getting spotted.

$$\mathrm{score} = \frac{1}{L} \int_{0}^{L} S(x) dx$$

### Comparing a team to the league

A team with only 40 rounds can look very good or very bad by chance. To avoid that, the app shrinks the difference between a team and the league average when there are fewer rounds, *n*.

$$\mathrm{shown} = \frac{n}{n + 80} \times (\mathrm{team} - \mathrm{league})$$

On the C attack, G2's difference was 8 points. With 130 rounds, the app shows it as 5.

---

![Technology](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/technology.avif)

## Technological Implementation

I built Crash Test in **WebStorm**. I used **JetBrains Air** to run Claude Code, which wrote most of the code from my instructions. **Junie** worked on separate tasks at the same time.

![Agents in JetBrains Air](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/jetbrains-air.avif)
*Claude Code and Junie working on the project in JetBrains Air*

### How I used the JetBrains tools

| Tool | What it did | Where to find it |
|---|---|---|
| **JetBrains Air** | Ran Claude Code on the main branch and gave each Junie task its own git worktree | The merge history on `main` |
| **Junie** | Completed three tasks, each with its own commit | `ccc1fca`, `f18fd4b`, `9efb02d` |
| **WebStorm** | Held the app, the pipeline and seven shared run configurations | `.run/` |
| **Junie guidelines** | Listed the project rules for data, testing and wording | `.junie/guidelines.md` |

### What Junie built

| Task | What Junie added | Result |
|---|---|---|
| **Copy link** | A link that saves and reopens a full plan | Passed 15 checks in a real browser, plus 4 tests with broken links |
| **Split and Ascent** | Two more maps | Rebuilding the data gave the same accuracy Junie reported |
| **UI tests** | A test suite for every page and menu at five screen sizes | Found a menu in Scout that didn't work with a keyboard, which is now fixed |

### Project details

| Item | Value |
|---|---|
| Match data | 857 series, about 2,080 maps |
| Rounds processed | **26,154** across five maps |
| Time to score a change against 130 rounds | About **5 ms** |
| Frame rate | 120 fps on my laptop |
| Engine check | The TypeScript and Python versions give the same results on shared test cases |
| Interface checks | Layout, contrast, keyboard use, broken links and reports |
| Number checks | `npm run numbers` reruns the tests and fails if the docs don't match |

### Results

I tested Improve on 280 attacks against the 50 teams with the most rounds. The search only used older rounds, and every score below comes from newer ones. The [methodology page](https://github.com/vlww/Crash-Test/blob/main/docs/methodology.md) explains how each number was tested.

![Results](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/img/results.jpg)
*Average distance reached on rounds the search never used*

I also tested the sightlines on newer matches. AUC measures how well the app can tell a real fight from two other opponents who were on the map at the same moment. A random guess would score 0.5 and a perfect score is 1.

| Test | Haven | Lotus | Pearl | Split | Ascent |
|---|:---:|:---:|:---:|:---:|:---:|
| AUC on newer matches | 0.930 | 0.932 | 0.924 | 0.940 | 0.919 |
| Real fights covered by a sightline | 97.5% | 96.9% | 97.3% | 98.1% | 96.8% |

---

![Design](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/design.avif)

## Design

I wanted a coach to be able to open the app and understand it without a tutorial. Each page answers one question and shows the most important number first.

| Choice | Reason |
|---|---|
| Settings are written as a sentence | You can read exactly what you're testing |
| Orange marks show where you get spotted | The result is visible on the map right away |
| The sky changes as the attack gets further | It gives feedback while the rounds are running |
| Habits show their round counts | You can judge how reliable each one is |
| The map and results share one screen on a laptop | You can edit the plan and see the score change |

The pages are connected too. You can find a trap in Scout, test an attack against it in the Lab, improve the plan and download a report.

![Reports](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/img/reports.jpg)
*The attack report and the scouting report*

The app works with a keyboard, meets contrast guidelines and supports reduced motion.

---

![Impact](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/impact.avif)

## Potential Impact

Crash Test is for VALORANT coaches, analysts and players who are preparing for a specific opponent. They already have hours of video to go through, and they still can't test a plan before the match.

| Who | How it helps |
|---|---|
| **Coaches** | Compare different attacks before choosing one |
| **Analysts** | Find a team's habits and the rounds that show them |
| **In-game leaders** | See the exact route, timing and smokes for a plan |
| **Smaller teams** | Scout an opponent without a full-time analyst |

### Time saved

Scout picks a small number of rounds that show a team's main habits, so you know where to start.

| Team | Full matches | Recommended rounds |
|---|:---:|:---:|
| G2 on Haven | 9 hours | **3 minutes** |
| Average across 239 team and map pairs | 5.6 hours | **3.8 minutes** |

### Findings for Cloud9

| Finding | Data |
|---|---|
| Cloud9 GC's Cypher often places a trapwire from C Site on Haven | 30 of 38 defense rounds, which is a small sample |
| Cloud9's attacks on Lotus get spotted most at A Lobby | 167 of 584 attack paths |

An opponent could prepare for the first one. For the second, the team could open those attacks in the Lab and try different timing or smokes.

![Black Box](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/clips/black-box.avif)
*Where Sentinels' attacks get spotted on Lotus*

### Feedback from a player

I interviewed a player from my university's esports club, who asked to stay anonymous. He had two main suggestions, and I added both.

| Suggestion | What I added |
|---|---|
| Show what's different about the team you're facing | Launch now compares the opponent to the league average |
| Treat getting seen by two defenders as worse than getting seen by one | Launch now counts the rounds where two or more defenders can see you |

### Limitations

- Crash Test measures how far an attack gets before it's spotted. It doesn't predict who wins the round.
- The defenders are recordings, so they can't react to your attack.
- Smokes are simulated. Improve also shows the score without the smokes it added.
- The test ends when you reach the site, so planting and holding aren't included yet.

---

![Innovation](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/innovation.avif)

## Quality of the Idea

Teams already have tools for drawing strategies and tools for looking at stats. [ValoPlant](https://overwolf.com/app/valoplant) lets you draw a plan and replay your own matches. [statsIQ](https://statsiq.net/) shows how an opponent plays. Crash Test combines the two by running your plan inside the opponent's real rounds.

| Feature | Strategy board | Stats platform | **Crash Test** |
|---|:---:|:---:|:---:|
| Draw an attack | ✅ | ❌ | ✅ |
| See how an opponent plays | Your own matches | ✅ | ✅ |
| **Test your attack on their real rounds** | ❌ | ❌ | ✅ |
| **Get an improved attack tested on newer rounds** | ❌ | ❌ | ✅ |

*Based on the tools I looked at and their public descriptions*

The way it learns the map is also different. I didn't trace walls or import a map file. The floor, sites and sightlines all come from match data, which is how Junie was able to add two more maps without drawing anything.

---

![Demo](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/demo.avif)

## Presentation

The video follows one attack against G2 from the first test to the final report.

| Step | What the video shows |
|:---:|---|
| 1 | Launching the attack against G2's 130 rounds |
| 2 | Using Scout to find the trap that's in the way |
| 3 | Searching for a plan that avoids the trap |
| 4 | Comparing the original plan with the improved one |
| 5 | Downloading the report |
| 6 | Looking at G2's own attacks in Black Box |
| 7 | How the map was built from match data |

---

![Challenges](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/challenges.avif)

## Challenges

Most of my challenges came from numbers that looked right but weren't.

| Problem | Cause | Fix |
|---|---|---|
| G2 spotted the attacker within two seconds in 91 of 130 rounds | Some sightlines were wrong | I added the time players spent near each other without fighting |
| The search picked plans that waited for rounds to end | Those rounds were being dropped from the score | I switched to the Kaplan–Meier score |
| The best plan on old rounds did worse on new ones | It was the luckiest of about 640 plans | A plan now has to improve in three separate time periods |
| Player positions had gaps | GRID only records a position when something happens | A defender only counts if their position is known within four seconds |

---

![Accomplishments](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/accomplishments.avif)

## Accomplishments

- Improved attacks went from **33% to 71%** of the way to the site across 10,626 rounds the search never used.
- The improved plan did better in **278 of 280** tests.
- The app learned five maps from match data alone.
- Changes to a plan are scored in about 5 milliseconds.
- You can go from picking an opponent to a printable report in one app.
- Junie and Claude Code worked on the project at the same time in separate worktrees.

---

![What I learned](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/what-i-learned.avif)

## What I Learned

- **Test on data the app hasn't seen.** Early versions looked great on the rounds they were built from and got worse on new ones. Splitting each team's rounds by date made the results much more reliable.
- **Look at the output early.** I found the sightline problem from the first screenshot of a launch, before any test caught it.
- **Give each agent a small, clear task.** Junie's work was easy to review because each task had its own branch and its own tests.
- **Show the sample size.** A habit from 59 of 130 rounds means a lot more than one from 3 of 4, so the app shows both numbers.
- **Maps and teams both matter.** A strong attack tends to work against most teams on a map. Scout and Launch add what's specific to the opponent you're about to play.

---

![What's next](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/whats-next.avif)

## What's Next

| Plan | Reason |
|---|---|
| Defenders that react | Real players would hear you and rotate, which recordings can't do |
| Planting and holding the site | Reaching the site is only part of the round |
| Plans built for one opponent | The search could focus on a team's specific weaknesses |
| Where abilities land | The data only shows where the player was standing |
| More maps | The pipeline already supports adding them |

---

![Try it yourself](https://raw.githubusercontent.com/vlww/Crash-Test/main/devpost/banners/try-it.avif)

## Try It Yourself

**[Open Crash Test](https://crash-test-cloud9.vercel.app)** in Chrome on a computer. You don't need an account.

| Step | What to do | What you'll see |
|:---:|---|---|
| 1 | Press **Launch** | Your attack tested against 130 rounds |
| 2 | Press **Improve this attack** | A better plan and its score |
| 3 | Open **Scout** and select **Vyse Razorvine at C Window** | Where G2's Vyse stands to place it |
| 4 | Press **Beat this setup** | A plan that avoids the trap |
| 5 | Press **Get report** | A one-page PDF of the plan |
| 6 | Press **?** in the top right | How the map was built |
