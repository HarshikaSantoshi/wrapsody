/**
 * A stand-in for OpenAI, used only for local testing (WRAPSODY_MOCK_AI=1).
 * It writes a generic but real analysis script, and with WRAPSODY_MOCK_FAIL_FIRST=1
 * the first script is broken on purpose, to exercise the "fix your code" loop.
 */

const GENERIC = String.raw`
import json, csv, os, collections, datetime, re
D = '/tmp/wrapsody/data'
rows = []
for f in sorted(os.listdir(D)):
    p = os.path.join(D, f)
    try:
        if f.lower().endswith('.csv'):
            with open(p, newline='', encoding='utf-8', errors='replace') as fh:
                rows += list(csv.DictReader(fh))
        else:
            with open(p, encoding='utf-8', errors='replace') as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                lists = [v for v in data.values() if isinstance(v, list) and v and isinstance(v[0], dict)]
                data = max(lists, key=len) if lists else [data]
            rows += [r for r in data if isinstance(r, dict)]
    except Exception:
        pass

def parse_date(v):
    if not isinstance(v, str) or not v.strip(): return None
    t = v.strip()
    try: return datetime.datetime.fromisoformat(t.replace('Z', '+00:00')).replace(tzinfo=None)
    except Exception: pass
    for fmt in ('%m/%d/%Y', '%b %d, %Y', '%d %b %Y'):
        try: return datetime.datetime.strptime(t, fmt)
        except Exception: continue
    return None

keys = list(rows[0].keys()) if rows else []
sample = rows[:60]
date_key = next((k for k in keys if sum(1 for r in sample if parse_date(r.get(k))) > len(sample) * 0.6), None)
year = None
if date_key:
    years = collections.Counter(d.year for d in (parse_date(r.get(date_key)) for r in rows) if d)
    year = max(years) if years else None
    rows = [r for r in rows if (parse_date(r.get(date_key)) or datetime.datetime(1, 1, 1)).year == year]

def text_score(k):
    vals = [r.get(k) for r in rows if isinstance(r.get(k), str) and r.get(k).strip()]
    if not vals or k == date_key: return -1
    distinct = len(set(vals))
    if distinct < 2 or distinct == len(vals) and len(vals) > 20: return 0
    return len(vals) / distinct
text_key = max(keys, key=text_score) if keys else None
num_key = next((k for k in keys if k not in (date_key, text_key) and sum(1 for r in rows[:60] if re.fullmatch(r'-?\d+(\.\d+)?', str(r.get(k, '')).strip())) > 40), None)

stats = [{'label': 'Entries this year' if year else 'Entries', 'value': len(rows)}]
top = []
timeline = None
if text_key:
    c = collections.Counter(r[text_key] for r in rows if isinstance(r.get(text_key), str) and r[text_key].strip())
    top.append({'title': 'Top ' + text_key, 'items': [{'name': n, 'value': v} for n, v in c.most_common(5)]})
    stats.append({'label': 'Different ' + text_key, 'value': len(c)})
if num_key:
    nums = [float(r[num_key]) for r in rows if re.fullmatch(r'-?\d+(\.\d+)?', str(r.get(num_key, '')).strip())]
    if nums:
        stats.append({'label': 'Total ' + num_key, 'value': round(sum(nums), 1)})
        stats.append({'label': 'Biggest single ' + num_key, 'value': round(max(nums), 1)})
if date_key:
    dates = sorted(d for d in (parse_date(r.get(date_key)) for r in rows) if d)
    months = collections.Counter(d.strftime('%b') for d in dates)
    order = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    timeline = {'title': 'Month by month', 'items': [{'label': m, 'value': months.get(m, 0)} for m in order]}
    if months: stats.append({'label': 'Busiest month', 'value': months.most_common(1)[0][0]})
    days = sorted(set(d.date() for d in dates))
    best = run = 1
    for a, b in zip(days, days[1:]):
        run = run + 1 if (b - a).days == 1 else 1
        best = max(best, run)
    if days: stats.append({'label': 'Longest streak', 'value': best, 'unit': 'days'})
    wd = collections.Counter(d.strftime('%A') for d in dates)
    if wd: stats.append({'label': 'Favorite day', 'value': wd.most_common(1)[0][0]})
eras = None
night_owl = None
taste_age = None
if date_key and text_key:
    chapters = [('Jan–Mar', (1, 3)), ('Apr–Jun', (4, 6)), ('Jul–Sep', (7, 9)), ('Oct–Dec', (10, 12))]
    eras = []
    for label, (a, b) in chapters:
        c = collections.Counter(r[text_key] for r in rows if (d := parse_date(r.get(date_key))) and a <= d.month <= b and r.get(text_key))
        if c:
            name, n = c.most_common(1)[0]
            eras.append({'period': label, 'top': name, 'count': n})
if date_key:
    stamped = [d for d in (parse_date(r.get(date_key)) for r in rows) if d and (d.hour or d.minute)]
    if len(stamped) > len(rows) * 0.5:
        hours = collections.Counter(d.hour for d in stamped)
        late = [r for r in rows if (d := parse_date(r.get(date_key))) and d.hour < 5]
        night_owl = {'peak_hour': hours.most_common(1)[0][0], 'late_share': round(len(late) / max(1, len(rows)), 2),
                     'late_top': collections.Counter(r.get(text_key) for r in late).most_common(1)[0][0] if late and text_key else ''}
year_key = next((k for k in keys if k.lower() in ('year', 'release year', 'year published', 'original publication year')), None)
if year_key:
    ys = [(r.get(text_key), int(r[year_key])) for r in rows if re.fullmatch(r'\d{4}', str(r.get(year_key, '')).strip())]
    if ys:
        taste_age = {'average_year': round(sum(y for _, y in ys) / len(ys)), 'basis': 'release year',
                     'oldest': {'name': min(ys, key=lambda t: t[1])[0], 'year': min(y for _, y in ys)},
                     'newest': {'name': max(ys, key=lambda t: t[1])[0], 'year': max(y for _, y in ys)}}
print(json.dumps({'dataset': 'Your export', 'year': year, 'stats': stats, 'top': top, 'timeline': timeline, 'eras': eras, 'taste_age': taste_age, 'night_owl': night_owl}))
`;

let failedOnce = false;

export async function mockChat(messages) {
  const system = messages[0].content;
  const user = messages[1].content;
  if (system.includes("Python 3 script")) {
    if (process.env.WRAPSODY_MOCK_FAIL_FIRST === "1" && !failedOnce && !user.includes("previous script failed")) {
      failedOnce = true;
      return { dataset_guess: "Your export", code: "import json\nprint(json.dumps(undefined_name))\n" };
    }
    return { dataset_guess: "Your export", code: GENERIC };
  }
  const facts = JSON.parse(user.slice(user.indexOf("{")));
  const roast = user.includes("ROAST MODE");
  const slides = [{ kind: "intro", title: roast ? "Oh, we need to talk." : `Your ${facts.year ?? "year"}, Wrapped`, subtitle: roast ? "Your data told us everything." : "Press play on the highlights." }];
  if (facts.eras) slides.push({ kind: "eras", eyebrow: "Your eras", title: "Your year in chapters", items: facts.eras.map((e) => ({ label: e.period, name: `The ${e.top} era` })) });
  if (facts.taste_age) slides.push({ kind: "number", eyebrow: "Taste age", value: String(facts.taste_age.average_year), label: `You watch like it's ${facts.taste_age.average_year}`, caption: roast ? "Nostalgic, or just stuck?" : "Vintage, in the best way." });
  if (facts.night_owl) slides.push({ kind: "clock", eyebrow: "The 3 a.m. club", value: `${facts.night_owl.peak_hour % 12 || 12} ${facts.night_owl.peak_hour < 12 ? "a.m." : "p.m."}`, hour: facts.night_owl.peak_hour, label: "your peak hour", caption: roast ? "Your alarm clock files complaints." : "Right on schedule." });
  for (const s of facts.stats.slice(0, 3)) slides.push({ kind: "number", eyebrow: s.label, value: String(s.value), label: s.unit || s.label, caption: "That's a lot of you." });
  if (facts.top[0]) slides.push({ kind: "list", eyebrow: "On repeat", title: facts.top[0].title, items: facts.top[0].items.map((i) => ({ name: i.name, value: String(i.value) })) });
  if (facts.timeline) slides.push({ kind: "bars", eyebrow: "Your rhythm", title: facts.timeline.title, items: facts.timeline.items });
  slides.push({ kind: "persona", eyebrow: "Your type", title: "The Steady Encore", caption: "You keep coming back to what you love." });
  slides.push({ kind: "outro", title: "That's a wrap.", caption: "Same time next year?" });
  return { title: `Your ${facts.year ?? "year"}, Wrapped`, slides, share: { headline: "The Steady Encore", facts: facts.stats.slice(0, 3).map((s) => `${s.label}: ${s.value}`) } };
}
