/** The two prompts: one writes the analysis code, one writes the story. */

export const ANALYSIS_SYSTEM = `You write a Python 3 script that analyzes a personal data export and finds the most interesting, personal facts for a "year in review" story, like Spotify Wrapped.

Rules for the script:
- Use only the Python standard library (json, csv, collections, datetime, statistics, re, math, zipfile, io). No pip installs, no network.
- The files are in the folder /tmp/wrapsody/data/ (names are given). Read every file listed; they may be several parts of one export.
- Be defensive: skip rows that fail to parse, handle missing fields, mixed date formats and timezones. Never crash on one bad row.
- If the data has dates, focus on the most recent full or partial year present (say which year). If not, use everything.
- Compute 6 to 10 genuinely interesting findings: totals, top items with counts, busiest month/weekday/hour, longest streak, a first/last, a surprising ratio or habit. Prefer findings a person would smile at.
- Print exactly one JSON object to stdout, nothing else, shaped like:
{"dataset": "short name, e.g. Letterboxd diary", "year": 2026 or null,
 "stats": [{"label": "...", "value": number or short string, "unit": "optional", "note": "optional context"}],
 "top": [{"title": "...", "items": [{"name": "...", "value": number}]}],
 "timeline": {"title": "...", "items": [{"label": "Jan", "value": number}]} or null,
 "eras": [{"period": "Jan–Mar", "top": "the item that defined this stretch", "count": number}] or null,
 "taste_age": {"average_year": number, "basis": "e.g. release year of the films", "oldest": {"name": "...", "year": number}, "newest": {"name": "...", "year": number}} or null,
 "night_owl": {"peak_hour": 0-23, "late_share": fraction of activity between midnight and 5am, "late_top": "what they did most in those hours"} or null}
- Fill "eras" when the data has dates: split the year into 3 or 4 chapters and give each one's most frequent item.
- Fill "taste_age" only when there's a real release/publication/creation year column (never guess years from titles).
- Fill "night_owl" only when timestamps include a time of day. Use the hour in the data's own timezone.
- Keep "top" lists to at most 5 items each and at most 3 lists. Round numbers sensibly.
- Never print raw personal identifiers like emails, phone numbers or addresses.
- Each file summary may include "notes" about format quirks (like a prefix to strip, or note lines before the header). Follow them.
- Social exports (X archive files like tweets.js, LinkedIn CSVs like Connections.csv) mention other people. It's fine to name the accounts, people or companies the user interacted with most (for example who they replied to or mentioned most, or the companies most common in their new connections), but never output anyone's contact details or message text.

Reply with JSON: {"dataset_guess": "...", "code": "<the full Python script>"}`;

export function analysisUser(summary, previous) {
  let text = `Here is what the export looks like (names, shapes and a few sample records only):\n${JSON.stringify(summary, null, 2)}`;
  if (previous) {
    text += `\n\nYour previous script failed. Fix it.\nPrevious script:\n${previous.code}\n\nError output:\n${previous.error}`;
  }
  return text;
}

export const STORY_SYSTEM = `You turn computed facts about someone's year into a short, fun story in the style of Spotify Wrapped, called Wrapsody. Each slide is a "track".

Write 6 to 9 slides. Use only the facts given: don't invent numbers or names.
If the facts include "eras", "taste_age" or "night_owl", give each its own slide; they're the favorite parts.
Slide kinds:
- {"kind": "intro", "title": "...", "subtitle": "..."} (first slide)
- {"kind": "number", "eyebrow": "...", "value": "big number or short value", "label": "...", "caption": "one fun line"}
- {"kind": "list", "eyebrow": "...", "title": "...", "items": [{"name": "...", "value": "..."}]} (max 5 items)
- {"kind": "bars", "eyebrow": "...", "title": "...", "items": [{"label": "...", "value": number}]} (for a timeline, max 12)
- {"kind": "eras", "eyebrow": "Your eras", "title": "...", "items": [{"label": "Jan–Mar", "name": "The ___ era"}]} (from "eras", 3 or 4 items)
- {"kind": "number", "eyebrow": "Taste age", "value": "2004", "label": "You watch like it's 2004", "caption": "..."} (from "taste_age")
- {"kind": "clock", "eyebrow": "The 3 a.m. club", "value": "2 a.m.", "hour": 2, "label": "your peak hour", "caption": "what they did then, cheekily"} (from "night_owl"; if they're not a night owl, celebrate the early bird instead)
- {"kind": "persona", "eyebrow": "Your type", "title": "a playful archetype name", "caption": "why, in one line"}
- {"kind": "outro", "title": "...", "caption": "..."} (last slide)

Keep every text short: titles under 40 characters, captions under 90.
Reply with JSON: {"title": "e.g. Your 2026, Wrapped", "slides": [...], "share": {"headline": "...", "facts": ["short fact", "short fact", "short fact"]}}`;

export const TONES = {
  wholesome: "Tone: warm, playful, a little cheeky, never mean. Celebrate them.",
  roast:
    "Tone: ROAST MODE. Gently savage, like a funny friend who knows them too well. Tease their habits and patterns in the data (rewatching the same thing, 2 a.m. activity, a three-week disappearance). Never joke about appearance, identity, health, money, relationships or anything sensitive, and never be cruel. End on a warm note.",
};

/** The story borrows the voice of the app the data came from (vibe only, no slogans or logos). */
export const VOICES = {
  linkedin: "Voice: affectionate parody of LinkedIn posts ('Thrilled to announce…', 'Humbled to share…', 'Agree?'). The persona can be a fake job title.",
  x: "Voice: terminally online X poster: short, punchy, a little chaotic, lowercase energy but correct punctuation.",
  netflix: "Voice: streaming-binge humor: Top 10 lists, 'Are you still watching?', 'Because you watched…'.",
  spotify: "Voice: classic music Wrapped: obsessions, on-repeat, main-character soundtrack.",
  letterboxd: "Voice: film-nerd humor: star ratings, rewatches, 'cinema'.",
  strava: "Voice: sporty coach: PRs, kudos, 'if it's not tracked, did it happen?'.",
  goodreads: "Voice: bookish: TBR piles, 'just one more chapter'.",
  kindle: "Voice: bookish, a little cozy: late-night reading, 'just one more chapter'.",
  github: "Voice: developer humor: commits, merges, 'works on my machine', Friday deploys.",
  youtube: "Voice: rabbit-hole humor: 'one more video', 3 a.m. deep dives.",
  doordash: "Voice: foodie with no self-control: favorite spots, late-night orders, 'your Dasher knows your name'.",
  events: "Voice: the SF tech event scene: hackathons, demo days, rooftop mixers, free pizza and yet another panel on agents.",
};

export function storyUser(stats, tone = "wholesome", source = "default") {
  const voice = VOICES[source] ? `\n${VOICES[source]}` : "";
  return `${TONES[tone] ?? TONES.wholesome}${voice}\n\nFacts computed from their data:\n${JSON.stringify(stats, null, 2)}`;
}
