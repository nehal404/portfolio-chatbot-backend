// Shared request guards for every endpoint: CORS, an origin allow-list and a per-visitor
// daily limit. Files under api/_lib are not deployed as routes (underscore prefix).
//
// Daily limit storage:
// - If Upstash Redis is configured (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or
//   the KV_REST_API_URL + KV_REST_API_TOKEN pair Vercel's marketplace integration sets),
//   counts are stored there, so they hold across regions and cold starts.
// - Otherwise counts live in this function instance's memory: a soft limit that resets on
//   cold start. Good enough to stop casual abuse, not a hard cap. Add the env vars to make
//   it hard; no code change needed.

import { createHash } from 'node:crypto';

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

// Browsers always send Origin on cross-site POSTs. Requests from other websites are
// refused so nobody can embed this API (and spend its quota) in their own page.
// Non-browser clients send no Origin; they are still covered by the daily limit.
// Running your own copy? List your site in ALLOWED_ORIGINS (comma-separated).
const EXTRA_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
const ALLOWED_ORIGIN = /^https:\/\/(www\.)?nehalalaa\.com$|^https:\/\/nehal404\.github\.io$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function json(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, ...extraHeaders },
  });
}

export function preflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function originAllowed(req) {
  const origin = req.headers.get('origin');
  return !origin || ALLOWED_ORIGIN.test(origin) || EXTRA_ORIGINS.includes(origin);
}

// Previews count separately, so testing never uses up a real visitor's limit.
const SPACE = `rl:${process.env.VERCEL_ENV || 'local'}`;

/** A visitor as a code that changes every day. The address itself is never stored. */
function visitor(req, day) {
  return createHash('sha256').update(`${day}|${clientIp(req)}|${process.env.GROQ_API_KEY || ''}`).digest('hex').slice(0, 20);
}

function clientIp(req) {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const memory = new Map();

async function incrementRedis(key, ttl = 90000) {
  const res = await fetch(`${REDIS_URL.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([
      ['INCR', key],
      ['EXPIRE', key, ttl, 'NX'],
    ]),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  const [incr] = await res.json();
  return Number(incr.result);
}

function incrementMemory(key) {
  if (memory.size > 5000) memory.clear(); // bounded; this is only the fallback
  const n = (memory.get(key) || 0) + 1;
  memory.set(key, n);
  return n;
}

/**
 * Count one use of `bucket` for this visitor today. Returns null when allowed, or a 429
 * Response when the visitor is over `limit`. A storage failure never blocks the visitor.
 */
export async function dailyLimit(req, bucket, limit, message) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${SPACE}:${bucket}:${day}:${visitor(req, day)}`;
  let count;
  try {
    count = REDIS_URL && REDIS_TOKEN ? await incrementRedis(key) : incrementMemory(key);
  } catch (err) {
    console.error('Rate-limit store error:', err.message);
    count = incrementMemory(key);
  }
  if (count <= limit) return null;
  return json(429, { error: 'limit', message }, { 'Retry-After': '3600' });
}

async function count(key, ttl) {
  try {
    return REDIS_URL && REDIS_TOKEN ? await incrementRedis(key, ttl) : incrementMemory(key);
  } catch (err) {
    console.error('Rate-limit store error:', err.message);
    return incrementMemory(key);
  }
}

/**
 * Several limits at once, checked in order; the first one that is over wins.
 *   { per: 'minute' | 'day', limit, message, everyone?: true }
 * "everyone" counts all visitors together (a site-wide cap that protects the shared quota).
 */
export async function limits(req, bucket, rules) {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const minute = now.toISOString().slice(0, 16);
  const who = visitor(req, day);
  for (const r of rules) {
    const when = r.per === 'minute' ? minute : day;
    const n = await count(`${SPACE}:${bucket}:${r.per}:${when}:${r.everyone ? 'all' : who}`, r.per === 'minute' ? 120 : 90000);
    if (n > r.limit) return json(429, { error: 'limit', message: r.message }, { 'Retry-After': r.per === 'minute' ? '60' : '3600' });
  }
  return null;
}
