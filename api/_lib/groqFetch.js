// A fetch wrapper for the Groq provider (createGroq({ fetch: groqFetch })).
// - Sets reasoning_effort "low" on gpt-oss models: fewer tokens per answer, which matters
//   because the free tier allows only ~8,000 tokens per minute per model.
// - On a rate limit (429), retries once with the fallback model, which has its own quota.

const FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b';

export async function groqFetch(url, init = {}) {
  if (!String(url).includes('/chat/completions') || typeof init.body !== 'string') return fetch(url, init);

  let body;
  try {
    body = JSON.parse(init.body);
  } catch {
    return fetch(url, init);
  }
  const send = (b) => {
    if (String(b.model).startsWith('openai/gpt-oss')) b.reasoning_effort = 'low';
    return fetch(url, { ...init, body: JSON.stringify(b) });
  };

  const res = await send(body);
  if (res.status !== 429 || body.model === FALLBACK_MODEL) return res;
  console.error(`Groq 429 on ${body.model}; falling back to ${FALLBACK_MODEL}`);
  return send({ ...body, model: FALLBACK_MODEL });
}
