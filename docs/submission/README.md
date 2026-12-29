# Submission kit

| File | What it is |
|---|---|
| [devpost.md](devpost.md) | Draft Devpost description: the problem, who has it, what it does, how it works, what we learned, what's next |
| [requirements.md](requirements.md) | Every Category 1 requirement and goal, and the screen that covers it |
| [video-script.md](video-script.md) | The 2:40 video, shot by shot with the spoken lines; `?demo=1` plays the same sequence |
| `img/` | Eight screenshots at 3:2 (3000x2000), all from the real app and the real flow: Launch, Scout's habits, Operator and Watch views, Beat this setup, How It Works, Black Box, and both reports. Rebuild them with `node web/scripts/submission-shots.mjs` |
| [../methodology.md](../methodology.md) | The methodology write-up |
| [../../AI_SHOWCASE.md](../../AI_SHOWCASE.md) | How the JetBrains and AI tools were used, with gaps for your own words |

## Only you can do these

- Check `requirements.md` against the Category 1 page and the Submission Specifics tab on Devpost (the pages couldn't be read automatically).
- Fill in the **[Your words]** parts of `AI_SHOWCASE.md`, and what Junie delivered once its work is merged.
- Record the video from `?demo=1` with your voice, and upload it (YouTube, public or unlisted as the rules ask).
- Host the build (`npm run build` in `web/`, then upload `web/dist`, about 86 MB with its data) and put the link in the Devpost form and the README. Check first that the data terms allow hosting the processed data it includes.
- Push, and make the repository public before the deadline.
