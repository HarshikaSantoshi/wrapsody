/**
 * Reads an export in the browser and describes only its shape: column names,
 * row counts, and a few sample rows with contact details removed. This summary
 * is all the AI ever sees of the file.
 */

export function parseCsvLine(line, sep) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

// Other people's contact details never go to the AI, even in a sample row.
const redact = (s) =>
  s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    // Real phone formats only, so dates and times stay intact: +1 555 123 4567, (555) 123-4567, 555-123-4567
    .replace(/\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}\b|\(\d{3}\)\s?\d{3}-\d{4}\b|\b\d{3}[-.]\d{3}[-.]\d{4}\b/g, "[phone]");

const clipValue = (v) => {
  if (v === null || v === undefined) return v;
  if (typeof v === "string") return redact(v.length > 80 ? `${v.slice(0, 80)}…` : v);
  if (typeof v === "object") {
    const s = redact(JSON.stringify(v));
    if (s.length > 120) return `${s.slice(0, 120)}…`;
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  }
  return v;
};

const clipRecord = (r) =>
  r && typeof r === "object" && !Array.isArray(r) ? Object.fromEntries(Object.entries(r).slice(0, 25).map(([k, v]) => [k, clipValue(v)])) : clipValue(r);

export async function describe(file) {
  const name = file.name;
  let text = await file.text();
  const lower = name.toLowerCase();
  const notes = [];
  if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
    const sep = lower.endsWith(".tsv") ? "\t" : text.slice(0, 2000).split(";").length > text.slice(0, 2000).split(",").length ? ";" : ",";
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    // Some exports (LinkedIn's connections) start with a few note lines before the real header.
    const width = (l) => parseCsvLine(l, sep).length;
    const widest = Math.max(...lines.slice(0, 12).map(width));
    const headerAt = Math.max(0, lines.slice(0, 12).findIndex((l) => width(l) === widest && widest >= 2));
    if (headerAt > 0) notes.push(`The file starts with note lines. The real header is the first line that begins with "${lines[headerAt].slice(0, 40)}"; skip every line before it (including blank ones).`);
    const columns = parseCsvLine(lines[headerAt] ?? "", sep);
    const sample = lines.slice(headerAt + 1, headerAt + 6).map((l) => Object.fromEntries(parseCsvLine(l, sep).map((v, i) => [columns[i] ?? `col${i}`, clipValue(v)])));
    return { name, type: "csv", separator: sep, columns, rows: Math.max(0, lines.length - 1 - headerAt), sample, notes };
  }
  if (lower.endsWith(".ics") || /^BEGIN:VCALENDAR/m.test(text.slice(0, 200))) {
    const events = text.split("BEGIN:VEVENT").slice(1);
    const field = (ev, key) => (ev.match(new RegExp(`^${key}[^:]*:(.*)$`, "m"))?.[1] ?? "").trim();
    const sample = events.slice(0, 4).map((ev) => ({
      SUMMARY: clipValue(field(ev, "SUMMARY")),
      DTSTART: field(ev, "DTSTART"),
      LOCATION: clipValue(field(ev, "LOCATION")),
      URL: clipValue(field(ev, "URL")),
      has_luma_link: /lu\.ma|luma\.com/i.test(ev),
      has_partiful_link: /partiful\.com/i.test(ev),
    }));
    notes.push("A calendar export (.ics). Parse VEVENT blocks line by line (fold continuation lines that start with a space). Events whose text mentions lu.ma / luma.com or partiful.com came from Luma or Partiful; if there are any, make the story about their event life: events attended, Luma vs Partiful, busiest week and month, the venue (LOCATION) they returned to most, and how many events mention AI.");
    return { name, type: "ics calendar", events: events.length, sample, notes };
  }
  // X (Twitter) archives store data as JavaScript: window.YTD.tweets.part0 = [ ... ]
  const ytd = text.match(/^\s*window\.YTD\.[\w.]+\s*=\s*/);
  if (ytd) {
    notes.push("This is an X archive file: strip everything up to and including the first '=' before parsing it as JSON.");
    text = text.slice(ytd[0].length);
  }
  if (lower.endsWith(".jsonl")) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const sample = lines.slice(0, 3).map((l) => {
      try {
        return clipRecord(JSON.parse(l));
      } catch {
        return clipValue(l);
      }
    });
    return { name, type: "jsonl", rows: lines.length, sample };
  }
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data)) {
      const keys = [...new Set(data.slice(0, 50).flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])))].slice(0, 40);
      return { name, type: "json array", rows: data.length, keys, sample: data.slice(0, 3).map(clipRecord), notes };
    }
    const shape = Object.fromEntries(
      Object.entries(data ?? {}).slice(0, 25).map(([k, v]) =>
        Array.isArray(v) ? [k, { list_of: v.length, sample: v.slice(0, 2).map(clipRecord) }] : [k, clipValue(v)],
      ),
    );
    return { name, type: "json object", shape, notes };
  } catch {
    const lines = text.split(/\r?\n/);
    return { name, type: "text", rows: lines.length, sample: lines.slice(0, 5).map(clipValue) };
  }
}


/**
 * Guess which app an export came from, so the story can look (and sound) like it.
 * Colors and vibe only: no logos or trademarks.
 */
export function detectSource(summaries) {
  const blob = JSON.stringify(summaries).toLowerCase();
  const names = summaries.map((s) => s.name.toLowerCase()).join(" ");
  const has = (...words) => words.some((w) => blob.includes(w));
  if (names.includes("tweets.js") || has("window.ytd", "x archive file")) return "x";
  if (has("connected on", "\"sharecommentary\"", "sharelink") || /connections\.csv|shares\.csv|reactions\.csv/.test(names)) return "linkedin";
  if (names.includes("netflix") || (has('"title"', '"date"') && summaries.some((s) => s.columns?.length === 2))) return "netflix";
  if (has("ms_played", "msplayed", "master_metadata", "endtime") || names.includes("streaming")) return "spotify";
  if (has("letterboxd") || names.includes("diary.csv") || names.includes("letterboxd")) return "letterboxd";
  if (has("activity type", "moving time") || names.includes("strava") || names.includes("activities.csv")) return "strava";
  if (has("exclusive shelf", "book id", "bookshelves")) return "goodreads";
  if (names.startsWith("github-") || has("github public profile")) return "github";
  if (has("youtube.com/watch", "titleurl") || names.includes("watch-history")) return "youtube";
  if (has("asin", "kindle", "reading session")) return "kindle";
  if (names.includes("doordash") || has("store_name", "restaurant", "dasher")) return "doordash";
  if (summaries.some((s) => s.type === "ics calendar")) return "events";
  return "default";
}
