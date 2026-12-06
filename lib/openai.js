/**
 * One small wrapper around OpenAI's Chat Completions API that always returns JSON.
 * The model is configurable with OPENAI_MODEL, so a retired model is a one-line fix.
 */

const MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";

export async function chatJSON(messages, { maxTokens = 4000 } = {}) {
  if (process.env.WRAPSODY_MOCK_AI === "1") return (await import("./mock-ai.js")).mockChat(messages);
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw Object.assign(new Error("OPENAI_API_KEY is not set."), { status: 500 });

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages,
      response_format: { type: "json_object" },
      max_completion_tokens: maxTokens,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[openai]", res.status, body?.error?.message);
    throw Object.assign(new Error("The AI couldn't answer just now."), { status: 502 });
  }
  const text = body.choices?.[0]?.message?.content ?? "";
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("The AI's answer wasn't valid JSON."), { status: 502 });
  }
}
