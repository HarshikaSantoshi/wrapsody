/**
 * Rate limits, so a public post can't burn through the OpenAI and Daytona credits.
 * Uses Upstash Redis over its REST API when configured (works across serverless
 * instances); otherwise falls back to a per-instance counter.
 */

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const memory = new Map();

async function incr(key, windowSeconds) {
  if (!url || !token) {
    const now = Date.now();
    const entry = memory.get(key);
    if (!entry || entry.until < now) {
      memory.set(key, { count: 1, until: now + windowSeconds * 1000 });
      return 1;
    }
    entry.count++;
    return entry.count;
  }
  try {
    const res = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, String(windowSeconds), "NX"],
      ]),
    });
    if (!res.ok) return 1;
    const [first] = await res.json();
    return Number(first?.result ?? 1);
  } catch {
    return 1; // never block people because the limiter itself had a hiccup
  }
}

/** Count one Wrapped for this visitor; returns ok: false once over the limits. */
export async function allowWrap(ip) {
  const perHour = Number(process.env.WRAPS_PER_HOUR || 8);
  const perDay = Number(process.env.WRAPS_PER_DAY || 400);
  const [mine, everyone] = await Promise.all([
    incr(`wrapsody:ip:${ip}:${new Date().toISOString().slice(0, 13)}`, 3600),
    incr(`wrapsody:day:${new Date().toISOString().slice(0, 10)}`, 86400),
  ]);
  if (everyone > perDay) return { ok: false, reason: "Wrapsody hit its daily limit. Try again tomorrow!" };
  if (mine > perHour) return { ok: false, reason: "That's a lot of Wrapped for one hour. Try again in a bit." };
  return { ok: true };
}

/** A general hourly limit per visitor for one kind of request. */
export async function allowHourly(name, ip, perHour) {
  const n = await incr(`wrapsody:${name}:${ip}:${new Date().toISOString().slice(0, 13)}`, 3600);
  return n <= perHour;
}
