import { chatJSON } from "../lib/openai.js";
import { ANALYSIS_SYSTEM, analysisUser } from "../lib/prompts.js";
import { allowWrap, allowHourly } from "../lib/limit.js";
import { clientIp, clip, readBody, send } from "../lib/http.js";

/**
 * Step 1: the AI looks at the export's shape (file names, columns, a few sample
 * records, never the whole file) and writes a Python script to analyze it.
 * Called again with the error if the first script fails.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  try {
    const body = await readBody(req, 200_000);
    const ip = clientIp(req);
    const retry = body.previous && typeof body.previous.code === "string";
    if (!retry) {
      const gate = await allowWrap(ip);
      if (!gate.ok) return send(res, 429, { error: gate.reason });
    } else if (!(await allowHourly("fix", ip, 20))) {
      return send(res, 429, { error: "Too many retries. Try again in a bit." });
    }
    const summary = body.summary;
    if (!summary || !Array.isArray(summary.files) || !summary.files.length) return send(res, 400, { error: "Missing the file summary." });

    const previous = retry ? { code: clip(body.previous.code, 20_000), error: clip(body.previous.error, 3_000) } : null;
    const answer = await chatJSON([
      { role: "system", content: ANALYSIS_SYSTEM },
      { role: "user", content: analysisUser(summary, previous) },
    ]);
    const code = typeof answer.code === "string" ? answer.code : "";
    if (!code.trim()) return send(res, 502, { error: "The AI didn't write any code. Try again." });
    return send(res, 200, { code: code.slice(0, 20_000), datasetGuess: clip(answer.dataset_guess, 80) });
  } catch (e) {
    return send(res, e.status ?? 500, { error: e.status ? e.message : "Something went wrong. Try again." });
  }
}
