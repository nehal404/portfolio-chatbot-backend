// Checks the limits, the Claude budget and the order of the models, without spending anything:
// Groq, Claude and Redis are all faked here. Usage: node scripts/test-limits.mjs
import assert from 'node:assert/strict';

process.env.GROQ_API_KEY = 'test';
process.env.ANTHROPIC_API_KEY = 'test';
process.env.CLAUDE_MONTHLY_BUDGET = '95';
process.env.CLAUDE_RENEWS_ON = '3';
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'test';

// ---------- the fakes ----------
const store = new Map();
let groq = {}; // model → status
let claude = 'ok'; // 'ok' | 'tool' | an error status
let redisDown = false;
let asked = [];
let lastClaude;
const usage = { input_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 6000, output_tokens: 300 };
const COST = 500 * 0.1 + 6000 * 0.01 + 300 * 0.5; // micro-dollars on Haiku
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'retry-after': '0.01' } });

globalThis.fetch = async (url, init) => {
  const href = String(url?.url || url);
  const body = JSON.parse(init.body);
  if (href.startsWith('https://redis.test')) {
    if (redisDown) return reply({}, 500);
    return reply(body.map(([cmd, key, n]) => {
      const by = { INCR: 1, DECR: -1, INCRBY: Number(n) }[cmd];
      if (by === undefined) return { result: 1 };
      store.set(key, (store.get(key) || 0) + by);
      return { result: store.get(key) };
    }));
  }
  asked.push(body.model);
  if (href.includes('api.groq.com')) {
    const status = groq[body.model] ?? 200;
    if (status !== 200) return reply({ error: { message: 'limited' } }, status);
    if (!body.stream) return reply({ choices: [{ message: { content: '{"from":"groq"}' } }] });
    const chunk = { id: 'x', created: 1, model: body.model };
    return new Response(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content: 'Hi from Groq' } }] })}\n\ndata: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  }
  assert.match(href, /api\.anthropic\.com/);
  lastClaude = body;
  if (typeof claude === 'number') return reply({ type: 'error', error: { type: 'x', message: 'no' } }, claude);
  const msg = { id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null, usage };
  if (!body.stream) return reply({ ...msg, content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '{"from":"claude"}' }] });
  const tool = claude === 'tool';
  return sse([
    { type: 'message_start', message: { ...msg, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi from Claude' } },
    { type: 'content_block_stop', index: 0 },
    ...(tool ? [
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'open_on_site', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"target":"RoboDoc"}' } },
      { type: 'content_block_stop', index: 1 },
    ] : []),
    { type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 300 } },
    { type: 'message_stop' },
  ]);
};

const { period, capFor, reserve } = await import('../api/_lib/budget.js');
const { limits, giveBack } = await import('../api/_lib/guard.js');
const { groqStructured } = await import('../api/_lib/structured.js');
const chat = await import('../api/chat.js');
const design = await import('../api/design.js');

const quiet = { log: console.log, error: console.error };
const BIG = 'openai/gpt-oss-120b';
const SMALL = 'openai/gpt-oss-20b';
const HAIKU = 'claude-haiku-5-5';
const req = (body, ip = '1.1.1.1') => new Request('https://api.test/', { method: 'POST', headers: { 'x-forwarded-for': ip }, body: JSON.stringify(body) });
const id = (n) => `browser-id-number-${String(n).padStart(4, '0')}`;
const spent = () => [...store].filter(([k]) => /^ai-spend:[\d-]+$/.test(k)).reduce((n, [, v]) => n + v, 0);
const reset = () => {
  store.clear();
  asked = [];
  groq = {};
  claude = 'ok';
  redisDown = false;
};
const test = async (name, fn) => {
  reset();
  console.log = console.error = () => {};
  try {
    await fn();
  } finally {
    Object.assign(console, quiet);
  }
  console.log(`✓ ${name}`);
};
const D = (s) => new Date(`${s}T12:00:00Z`);

// ---------- the budget ----------
await test('the period runs from the 3rd to the 3rd, across the new year', () => {
  assert.deepEqual(period(D('2026-12-23'), 3), { start: '2026-12-03', daysLeft: 11 });
  assert.deepEqual(period(D('2027-01-02'), 3), { start: '2026-12-03', daysLeft: 1 });
  assert.deepEqual(period(D('2027-01-03'), 3), { start: '2027-01-03', daysLeft: 31 });
});
await test('today’s cap is what is left, shared over the days left', () => {
  assert.equal(Math.round(capFor(0, 11) / 1e4) / 100, 8.64);
  assert.equal(Math.round(capFor(0, 31) / 1e4) / 100, 3.06);
  assert.equal(capFor(200e6, 5), 0);
});
await test('a day stops at its cap; the next day shares out the rest', async () => {
  const now = D('2026-12-23');
  let n = 0;
  while (await reserve(1e6, now)) n++;
  assert.equal(n, 8); // $8.64 today
  assert.equal(spent(), 8e6); // the refused call was put back
  n = 0;
  while (await reserve(1e6, D('2026-12-24'))) n++;
  assert.equal(n, 8); // (95 - 8) / 10 = $8.70
});
await test('a whole month of heavy use never passes the budget', async () => {
  for (let d = 3; d < 34; d++) while (await reserve(0.05e6, new Date(Date.UTC(2027, 0, d, 12))));
  assert.ok(spent() <= 95e6 && spent() > 93e6, `spent ${spent()}`);
});
await test('100 visitors at the same moment can’t overspend', async () => {
  const got = await Promise.all(Array.from({ length: 100 }, () => reserve(1e6, D('2026-12-23'))));
  assert.ok(got.filter(Boolean).length <= 8);
});
await test('if the counts can’t be read, no money is spent', async () => {
  redisDown = true;
  assert.equal(await reserve(1), null);
});

// ---------- the order of the models ----------
const ask = (extra) => groqStructured({ system: 's', user: 'u', schema: { type: 'object' }, name: 'x', ...extra });
await test('JSON: Groq answers when it can, and Claude costs nothing', async () => {
  assert.equal((await ask()).data.from, 'groq');
  assert.deepEqual(asked, [BIG]);
  assert.equal(spent(), 0);
});
await test('JSON: Claude steps in on a rate limit, at its real cost', async () => {
  groq = { [BIG]: 429 };
  assert.equal((await ask()).data.from, 'claude');
  assert.deepEqual(asked, [BIG, HAIKU]);
  assert.equal(spent(), COST);
});
await test('JSON: no credit left → the small Groq model, nothing counted as spent', async () => {
  groq = { [BIG]: 429 };
  claude = 400;
  assert.equal((await ask()).data.from, 'groq');
  assert.deepEqual(asked, [BIG, HAIKU, BIG, SMALL]);
  assert.equal(spent(), 0);
});

const say = async (messages = [{ role: 'user', content: 'Hi' }], visitor = id(1), ip) => {
  const res = await chat.POST(req({ messages, visitor }, ip));
  return { status: res.status, text: await res.text() };
};
await test('chat: Groq first', async () => {
  assert.match((await say()).text, /0:"Hi from Groq"/);
  assert.deepEqual(asked, [BIG]);
});
await test('chat: Claude on a rate limit, starting from the visitor’s own message', async () => {
  groq = { [BIG]: 429 };
  const long = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` })).concat({ role: 'user', content: 'last' });
  assert.match((await say(long)).text, /0:"Hi from Claude"/);
  assert.equal(lastClaude.messages[0].role, 'user');
  assert.equal(lastClaude.messages.at(-1).content, 'last');
  assert.equal(spent(), COST);
});
await test('chat: Claude’s tool call reaches the site as a card', async () => {
  groq = { [BIG]: 429 };
  claude = 'tool';
  const { text } = await say();
  assert.match(text, /9:\{"toolCallId":"t1","toolName":"open_on_site","args":\{"target":"RoboDoc"\}\}/);
  assert.match(text, /a:\{"toolCallId":"t1","result":\{"opened":"RoboDoc"\}\}/);
});
await test('chat: Claude down too → the small Groq model', async () => {
  groq = { [BIG]: 429 };
  claude = 529;
  assert.match((await say()).text, /Hi from Groq/);
  assert.deepEqual(asked, [BIG, HAIKU, SMALL]);
  assert.equal(spent(), 0);
});

// ---------- the visitor limits ----------
const RULES = [{ per: 'day', limit: 2, message: 'you' }, { per: 'day', limit: 5, whose: 'network', message: 'network' }];
const use = async (browser, ip) => {
  const r = await limits(req({}, ip), 'demo', browser, RULES);
  return r ? (await r.json()).message : 'ok';
};
await test('2 per browser, a looser limit per network', async () => {
  assert.deepEqual([await use(id(1)), await use(id(1)), await use(id(1))], ['ok', 'ok', 'you']);
  assert.deepEqual([await use(id(2)), await use(id(2)), await use(id(3)), await use(id(3))], ['ok', 'ok', 'ok', 'network']);
  assert.equal(await use(id(9), '2.2.2.2'), 'ok');
});
await test('no id, or a made-up one, counts by address', async () => {
  assert.deepEqual([await use(), await use('x'), await use({})], ['ok', 'ok', 'you']);
});
await test('a use can be given back', async () => {
  await use(id(1));
  await use(id(1));
  await giveBack(req({}), 'demo', id(1));
  assert.deepEqual([await use(id(1)), await use(id(1))], ['ok', 'you']);
});
await test('chat: at most 4 messages a minute', async () => {
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await say()).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 429]);
});
await test('design: a drawing that failed doesn’t use up one of the 2', async () => {
  const r = await design.POST(req({ action: 'design', task: 'I copy orders from email into a sheet', visitor: id(1) }));
  assert.equal((await r.json()).workflow, undefined); // the fake model's JSON isn't a design
  assert.equal([...store].find(([k]) => k.includes(':design:day:') && !k.includes('net-') && !k.endsWith(':all'))[1], 0);
});
console.log('All good.');
