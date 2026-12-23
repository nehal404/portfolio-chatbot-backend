// Claude, the backup for when Groq's free tier is at its limit. Off unless ANTHROPIC_API_KEY is
// set, and never spends more than today's share of the monthly credit (_lib/budget.js).
// Both functions return null when Claude can't or shouldn't answer, so the caller moves on to
// its next option.

import Anthropic from '@anthropic-ai/sdk';
import { reserve } from './budget.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-5-5';

// Dollars per million tokens, which is the same as micro-dollars per token.
const PRICES = {
  'claude-haiku-5-5': { input: 0.1, write: 0.125, read: 0.01, output: 0.5 },
  'claude-sonnet-5-6': { input: 2, write: 2.5, read: 0.1, output: 10 },
  'claude-opus-5-6': { input: 4, write: 5, read: 0.2, output: 20 },
};
const PRICE = PRICES[MODEL] || PRICES['claude-opus-5-6']; // an unlisted model is counted at the highest price here

let client;
const claude = () => (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 }));

export const claudeOn = () => Boolean(process.env.ANTHROPIC_API_KEY);

const costOf = (u) =>
  (u.input_tokens || 0) * PRICE.input +
  (u.cache_creation_input_tokens || 0) * PRICE.write +
  (u.cache_read_input_tokens || 0) * PRICE.read +
  (u.output_tokens || 0) * PRICE.output;

// The most a request can cost. A token is at least ~2 bytes of text, in English or Arabic.
const mostFor = (body) => (Buffer.byteLength(JSON.stringify(body)) / 2) * PRICE.write + body.max_tokens * PRICE.output;

// The API answered with an error status before producing anything: nothing was charged.
const refused = (err) => err instanceof Anthropic.APIError && Boolean(err.status);

/** The parts every request shares. Tools and system prompt are cached: they never change between visitors. */
const base = ({ system, messages, maxTokens }) => ({
  model: MODEL,
  max_tokens: maxTokens,
  system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
  messages,
});

/**
 * One answer as JSON. With `schema` the API holds it to that shape; without one, the prompt
 * describes the JSON. maxTokens includes Claude's own thinking, so leave it room.
 */
export async function claudeJSON({ system, messages, schema, maxTokens, timeout = 25000 }) {
  if (!claudeOn() || timeout < 5000) return null;
  const body = {
    ...base({ system, messages, maxTokens }),
    output_config: { effort: 'low', ...(schema && { format: { type: 'json_schema', schema } }) },
  };
  const settle = await reserve(mostFor(body));
  if (!settle) return null;
  const t0 = Date.now();
  try {
    const res = await claude().messages.create(body, { timeout });
    await settle(costOf(res.usage));
    if (res.stop_reason !== 'end_turn') throw new Error(`stopped: ${res.stop_reason}`);
    const text = res.content.filter((b) => b.type === 'text').at(-1)?.text || '';
    const data = JSON.parse(schema ? text : text.match(/\{[\s\S]*\}/)?.[0] || '');
    return { data, model: res.model, ms: Date.now() - t0 };
  } catch (err) {
    if (refused(err)) await settle(0); // a timeout keeps the reservation: it may have been charged
    console.error('Claude error', err.status || '', String(err.message).slice(0, 200));
    return null;
  }
}

/**
 * A streamed chat answer, in the same line format the AI SDK sends for Groq, so the site can't
 * tell the difference: 0 = text, 9 = tool call, a = tool result, 3 = error.
 * `tools` are the AI SDK tools from _lib/agentTools.js. At most one tool runs, and it ends the turn.
 */
export async function claudeChat({ system, messages, tools, maxTokens = 2000, headers }) {
  if (!claudeOn()) return null;
  // Claude needs the conversation to start with the visitor; a trimmed history may not.
  const turns = messages.filter((m) => m.content.trim());
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const body = {
    ...base({ system, messages: turns, maxTokens }),
    tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, input_schema: t.parameters.jsonSchema })),
    tool_choice: { type: 'auto', disable_parallel_tool_use: true },
    output_config: { effort: 'low' },
  };
  const settle = await reserve(mostFor(body));
  if (!settle) return null;

  const stream = claude().messages.stream(body, { timeout: 25000 });
  const events = stream[Symbol.asyncIterator]();
  let first;
  try {
    first = await events.next(); // an error status arrives here, while there's still time to use another model
  } catch (err) {
    if (refused(err)) await settle(0);
    console.error('Claude error', err.status || '', String(err.message).slice(0, 200));
    return null;
  }

  const enc = new TextEncoder();
  const out = new ReadableStream({
    async start(controller) {
      const send = (type, value) => controller.enqueue(enc.encode(`${type}:${JSON.stringify(value)}\n`));
      try {
        for (let e = first; !e.done; e = await events.next()) {
          const { type, delta } = e.value;
          if (type === 'content_block_delta' && delta.type === 'text_delta') send('0', delta.text);
        }
        const msg = await stream.finalMessage();
        await settle(costOf(msg.usage));
        if (msg.stop_reason === 'tool_use') {
          const call = msg.content.find((b) => b.type === 'tool_use');
          const tool = call && tools[call.name];
          if (tool) {
            send('9', { toolCallId: call.id, toolName: call.name, args: call.input });
            send('a', { toolCallId: call.id, result: await tool.execute(call.input) });
          }
        } else if (msg.stop_reason === 'refusal') {
          send('0', "I can't help with that one, but ask me anything about Nehal's work.");
        }
      } catch (err) {
        console.error('Claude stream error', String(err.message).slice(0, 200));
        try {
          send('3', 'The assistant is temporarily unavailable. Please try again later.');
        } catch {
          /* the visitor has left */
        }
      }
      try {
        controller.close();
      } catch {
        /* already closed */
      }
    },
    cancel() {
      stream.abort(); // the visitor left: stop generating
    },
  });
  return new Response(out, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Vercel-AI-Data-Stream': 'v1', ...headers } });
}
