import { chatJSON } from "../lib/openai.js";
import { STORY_SYSTEM, storyUser } from "../lib/prompts.js";
import { allowHourly } from "../lib/limit.js";
import { clientIp, readBody, send } from "../lib/http.js";

const KINDS = new Set(["intro", "number", "list", "bars", "eras", "clock", "persona", "outro"]);
const s = (v, n) => (typeof v === "string" ? v.slice(0, n) : typeof v === "number" ? String(v) : "");

/** Step 3: turn the computed facts (only the facts, never the raw data) into story slides. */
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  try {
    if (!(await allowHourly("story", clientIp(req), 20))) return send(res, 429, { error: "Too many stories. Try again in a bit." });
    const body = await readBody(req, 100_000);
    if (!body.stats || typeof body.stats !== "object") return send(res, 400, { error: "Missing the facts." });
    const answer = await chatJSON([
      { role: "system", content: STORY_SYSTEM },
      { role: "user", content: storyUser(body.stats, body.tone === "roast" ? "roast" : "wholesome", typeof body.source === "string" ? body.source : "default") },
    ]);
    const slides = (Array.isArray(answer.slides) ? answer.slides : [])
      .filter((x) => KINDS.has(x?.kind))
      .slice(0, 10)
      .map((x) => ({
        kind: x.kind,
        eyebrow: s(x.eyebrow, 40),
        title: s(x.title, 60),
        subtitle: s(x.subtitle, 100),
        value: s(x.value, 24),
        label: s(x.label, 60),
        caption: s(x.caption, 140),
        hour: Number.isInteger(x.hour) && x.hour >= 0 && x.hour <= 23 ? x.hour : null,
        items: (Array.isArray(x.items) ? x.items : []).slice(0, 12).map((it) => ({
          name: s(it?.name ?? it?.label, 50),
          label: s(it?.label ?? it?.name, 20),
          value: typeof it?.value === "number" ? it.value : s(it?.value, 24),
        })),
      }));
    if (slides.length < 3) return send(res, 502, { error: "The story came out too short. Try again." });
    const share = answer.share ?? {};
    return send(res, 200, {
      title: s(answer.title, 60) || "Your Wrapsody",
      slides,
      share: { headline: s(share.headline, 60), facts: (Array.isArray(share.facts) ? share.facts : []).slice(0, 3).map((f) => s(f, 60)) },
    });
  } catch (e) {
    return send(res, e.status ?? 500, { error: e.status ? e.message : "Something went wrong. Try again." });
  }
}
