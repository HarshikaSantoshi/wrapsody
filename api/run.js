import { gunzipSync } from "node:zlib";
import { runAnalysis } from "../lib/sandbox.js";
import { allowHourly } from "../lib/limit.js";
import { clientIp, clip, readBody, send } from "../lib/http.js";

const MAX_TOTAL_BYTES = 60_000_000;

/**
 * Step 2: run the AI's script on the user's files inside a throwaway Daytona
 * sandbox. Files arrive gzipped from the browser, exist only inside the sandbox,
 * and the sandbox is deleted when the run ends. Returns the computed facts.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  try {
    if (!(await allowHourly("run", clientIp(req), 24))) return send(res, 429, { error: "Too many runs. Try again in a bit." });
    const body = await readBody(req);
    const code = clip(body.code, 20_000);
    if (!code.trim()) return send(res, 400, { error: "Missing the analysis code." });
    const incoming = Array.isArray(body.files) ? body.files.slice(0, 12) : [];
    if (!incoming.length) return send(res, 400, { error: "No files to analyze." });

    let total = 0;
    const files = [];
    for (const [i, f] of incoming.entries()) {
      const name = safeName(f.name, i);
      let data;
      try {
        data = gunzipSync(Buffer.from(String(f.b64gz ?? ""), "base64"), { maxOutputLength: MAX_TOTAL_BYTES });
      } catch {
        return send(res, 400, { error: `Couldn't read ${name}.` });
      }
      total += data.length;
      if (total > MAX_TOTAL_BYTES) return send(res, 413, { error: "That export is too big. Try just the last year of it." });
      files.push({ name, data });
    }

    const result = await runAnalysis(files, code);
    const stats = result.exitCode === 0 ? parseStats(result.output) : null;
    if (!stats) {
      return send(res, 200, { ok: false, error: clip(result.output.slice(-2500), 2500) || "The script printed nothing.", ms: result.ms, where: result.where });
    }
    return send(res, 200, { ok: true, stats, ms: result.ms, where: result.where });
  } catch (e) {
    console.error("[run]", e?.message ?? e);
    return send(res, e.status ?? 500, { error: e.status ? e.message : "The sandbox couldn't start. Try again." });
  }
}

function safeName(name, i) {
  const base = String(name ?? `file-${i}`).split(/[\\/]/).pop().replace(/[^\w.\- ]+/g, "_").slice(0, 80);
  return base && !base.startsWith(".") ? base : `file-${i}`;
}

/** Take the last JSON object the script printed, and keep only the expected shape. */
function parseStats(output) {
  const lines = String(output).trim().split("\n").reverse();
  for (const line of [String(output).trim(), ...lines]) {
    const start = line.indexOf("{");
    if (start < 0) continue;
    try {
      return clean(JSON.parse(line.slice(start)));
    } catch {
      // keep looking
    }
  }
  return null;
}

const str = (v, n = 80) => (typeof v === "string" ? v.slice(0, n) : typeof v === "number" ? v : "");
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

function clean(raw) {
  if (!raw || typeof raw !== "object") return null;
  const stats = (Array.isArray(raw.stats) ? raw.stats : []).slice(0, 12).map((s) => ({
    label: str(s?.label),
    value: typeof s?.value === "number" ? s.value : str(s?.value, 60),
    unit: str(s?.unit, 30),
    note: str(s?.note, 120),
  })).filter((s) => s.label);
  const top = (Array.isArray(raw.top) ? raw.top : []).slice(0, 3).map((t) => ({
    title: str(t?.title),
    items: (Array.isArray(t?.items) ? t.items : []).slice(0, 5).map((it) => ({ name: str(it?.name), value: typeof it?.value === "number" ? it.value : str(it?.value, 30) })),
  })).filter((t) => t.items.length);
  const tl = raw.timeline && Array.isArray(raw.timeline.items) ? {
    title: str(raw.timeline.title),
    items: raw.timeline.items.slice(0, 24).map((it) => ({ label: str(it?.label, 20), value: num(it?.value) })),
  } : null;
  const eras = Array.isArray(raw.eras)
    ? raw.eras.slice(0, 4).map((e) => ({ period: str(e?.period, 30), top: str(e?.top, 60), count: num(e?.count) })).filter((e) => e.period && e.top)
    : null;
  const ta = raw.taste_age && typeof raw.taste_age === "object" && num(raw.taste_age.average_year) > 1000
    ? {
        average_year: Math.round(num(raw.taste_age.average_year)),
        basis: str(raw.taste_age.basis, 60),
        oldest: raw.taste_age.oldest ? { name: str(raw.taste_age.oldest.name, 60), year: num(raw.taste_age.oldest.year) } : null,
        newest: raw.taste_age.newest ? { name: str(raw.taste_age.newest.name, 60), year: num(raw.taste_age.newest.year) } : null,
      }
    : null;
  const no = raw.night_owl && typeof raw.night_owl === "object" && Number.isInteger(num(raw.night_owl.peak_hour))
    ? { peak_hour: Math.min(23, Math.max(0, num(raw.night_owl.peak_hour))), late_share: Math.min(1, Math.max(0, num(raw.night_owl.late_share))), late_top: str(raw.night_owl.late_top, 60) }
    : null;
  if (!stats.length && !top.length) return null;
  return { dataset: str(raw.dataset), year: typeof raw.year === "number" ? raw.year : null, stats, top, timeline: tl, eras: eras?.length ? eras : null, taste_age: ta, night_owl: no };
}
