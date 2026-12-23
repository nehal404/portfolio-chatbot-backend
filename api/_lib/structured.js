// One call to Groq that must come back as JSON matching a schema.
// Uses strict json_schema output (supported on the gpt-oss models), so the shape is guaranteed
// by the API rather than hoped for. Returns { data, model, ms }.
//
// Keys: GROQ_API_KEYS may hold several comma-separated keys (each from its own account, with its
// own quota); GROQ_API_KEY alone works too. Each call starts on a random key, and on a rate
// limit moves to the next one. When every key is limited, Claude answers if it's set up and
// today's budget allows (_lib/claude.js). If not, it waits, then falls back to the smaller Groq
// model, which has a separate quota.

import { claudeJSON } from './claude.js';

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function groqKeys() {
  return (process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY || '').split(',').map((k) => k.trim()).filter(Boolean);
}

export async function groqStructured({ system, user, schema, name, maxTokens = 3000, temperature = 0.4, messages, deadline = Date.now() + 45000 }) {
  const keys = groqKeys();
  const first = Math.floor(Math.random() * keys.length);
  // every key on the big model, then one more try after a short wait, then the small model
  const plan = [...keys.map((_, i) => [MODEL, keys[(first + i) % keys.length]]), [MODEL, keys[first]], [FALLBACK_MODEL, keys[first]]];
  const t0 = Date.now();
  let lastError = 'no attempt';
  let wait = 0;
  for (let attempt = 0; attempt < plan.length; attempt++) {
    const [model, key] = plan[attempt];
    if (attempt === keys.length) {
      const chat = messages || [{ role: 'system', content: system }, { role: 'user', content: user }];
      const answer = await claudeJSON({
        system: chat[0].content,
        messages: chat.slice(1),
        schema,
        maxTokens: maxTokens * 2, // room for its thinking
        timeout: Math.min(35000, deadline - Date.now() - 8000), // leaves time for the small model
      });
      if (answer) return { ...answer, ms: Date.now() - t0 };
      if (wait) await sleep(wait * 1000);
    }
    const body = {
      model,
      messages: messages || [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
      temperature,
      max_completion_tokens: maxTokens,
    };
    if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';

    let res;
    try {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      lastError = err.message;
      continue;
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      lastError = `${res.status} ${detail.slice(0, 200)}`;
      console.error('Groq error', model, `key ${keys.indexOf(key) + 1}/${keys.length}`, lastError.slice(0, 120));
      if (res.status === 429) {
        wait = Math.min(Number(res.headers.get('retry-after')) || 2, 6);
        continue;
      }
      continue; // 400: schema validation failed upstream; 401 or 404: a dead key or a retired model
    }
    const out = await res.json();
    const content = out?.choices?.[0]?.message?.content || '';
    try {
      return { data: JSON.parse(content), model, ms: Date.now() - t0 };
    } catch {
      lastError = 'unparsable JSON';
    }
  }
  throw new Error(`No valid JSON from the model (${lastError})`);
}
