# Wrapsody

**Wrapped for anything.**

Spotify gets a Wrapped. Your films, books, runs and code don't. Drop in an export from any app (Netflix, Letterboxd, Goodreads, Strava, Spotify's full history, X, LinkedIn, YouTube, Kindle, DoorDash, or your calendar for Luma and Partiful events) or just type a GitHub username, and get your year back as a story, one "track" at a time:

- **Your eras:** your year in chapters, each named after what defined it ("The *Past Lives* era").
- **Taste age:** like Spotify's listening age, from release or publication years ("You watch like it's 2004").
- **The 3 a.m. club:** your peak hour on a clock face, and what you were up to.
- Big numbers, top fives, your busiest month, and a playful persona, ending with a share card.
- **Roast mode:** flip one switch and the story gets gently savage. Or flip it after, without rerunning anything.
- **It looks like the app it came from:** a LinkedIn story is a feed of posts written in LinkedIn-speak, Netflix is black and red with Top 10 rankings, GitHub draws your year as contribution squares, DoorDash comes as a receipt, and your Luma and Partiful events get a neon party theme. Colors and vibe only, no logos.

**Try it:** <your-vercel-url>

DELETE THIS LINE AND ADD A DEMO GIF

## Why

<!-- Write this in your own words. Starter: -->
Every December, everyone posts their Spotify Wrapped, and it's the most fun data most of us ever look at. But the apps I actually care about (the films I watch, the books I read, the runs I go on) either don't do a Wrapped, or do a boring one. They all let you export your data, though. So I built one Wrapped that works on all of them.

## How it works

```mermaid
flowchart LR
  B["Your browser"] -->|"file shape only: columns + a few rows"| P["AI writes Python"]
  P -->|"script"| S["Daytona sandbox, internet off"]
  B -->|"full file, gzipped"| S
  S -->|"computed facts only"| T["AI writes the story"]
  T --> V["Story player + share card"]
```

1. **Your browser reads the file's shape:** column names, row count, and five sample rows. That's all the AI ever sees of your data.
2. **The AI writes a Python script** (standard library only) to find the most interesting facts: totals, top fives, busiest month, longest streak.
3. **The script runs in a fresh Daytona sandbox** with your full file. The sandbox has its internet switched off, so AI-written code can't send your data anywhere, and it's deleted the moment the run ends.
4. **If the script crashes, the AI sees the error and fixes it** once, automatically.
5. **The AI turns the facts into 6 to 8 slides,** and the player shows them Wrapped-style, ending with a shareable image card made in your browser.

You can watch every step happen, and open **"See the code it ran."**

## Why Daytona

Running AI-generated code on someone's personal data is exactly the thing you shouldn't do on your own server. Daytona sandboxes make it safe and cheap:

- **Isolated and throwaway:** one sandbox per Wrapped, created in a moment, deleted right after.
- **No network:** created with `networkBlockAll`, so the only way out is the JSON the script prints.
- **Backstops:** auto-stop after 5 idle minutes and auto-delete on stop, in case cleanup ever fails.
- **Cheap:** a run takes seconds on a small sandbox, so Daytona's free credits cover thousands of Wrapsodies.

## Privacy

- The AI (OpenAI) sees only the file's shape and, later, the computed facts. Never the full file.
- The full file exists only inside the sandbox, which is deleted when the run ends.
- Nothing is stored: no accounts, no database of stories, no tracking.
- Rate limits (per visitor and per day) keep it free for everyone.

## Results

- A typical Wrapsody: about 17 seconds end to end. The AI writes the analysis in about 11 seconds, the Daytona sandbox spins up and runs it in about 1.4 seconds, and the story takes about 5.

## Run it yourself

```bash
npm install
cp .env.example .env.local   # add your keys
npm run dev                   # http://localhost:3000
```

No keys yet? Run it with stand-ins for both the AI and the sandbox:

```bash
WRAPSODY_MOCK_AI=1 LOCAL_SANDBOX=1 npm run dev
```

| Variable | What it's for |
|---|---|
| `OPENAI_API_KEY` | Writes the analysis code and the story |
| `OPENAI_MODEL` | Optional, defaults to `gpt-5.4-mini` |
| `DAYTONA_API_KEY` | Runs the code in sandboxes |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Optional: Upstash Redis for rate limits across instances |
| `GITHUB_TOKEN` | Optional: higher GitHub API limits for the GitHub option |

## What I'd change

- Combine several apps into one Wrapped (films and books and runs together).
- Compare with last year, when the export covers more than one.
- A Spotify-style video export of the story, not just the image card.

## License

MIT
