// The Claude budget: spreads a monthly credit over the month, so one busy day can't use it up.
//
//   today's cap = (monthly budget - spent before today) / days left until the credit renews
//
// What isn't spent one day is shared out over the days that are left, and unused credit isn't
// wasted: it expires on the renewal day, so the cap grows as that day gets closer.
//
// Money is counted in micro-dollars (1,000,000 = $1). Each call first reserves the most it could
// cost, and the real cost replaces that when it ends, so visitors arriving together can't
// overspend. Previews share these counts with production, because they spend the same credit.

import { REDIS_URL, redis } from './guard.js';

const DAY = 86400000;
const BUDGET = Math.max(0, Number(process.env.CLAUDE_MONTHLY_BUDGET ?? 95) || 0) * 1e6; // dollars; a little under the $100 credit
const RENEWS_ON = Math.min(28, Math.max(1, Math.round(Number(process.env.CLAUDE_RENEWS_ON) || 1))); // day of the month

/** The credit period `now` falls in: when it started, and how many days are left, today included. */
export function period(now = new Date(), renewsOn = RENEWS_ON) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const today = Date.UTC(y, m, now.getUTCDate());
  const past = now.getUTCDate() >= renewsOn;
  const start = Date.UTC(y, past ? m : m - 1, renewsOn);
  const end = Date.UTC(y, past ? m + 1 : m, renewsOn);
  return { start: new Date(start).toISOString().slice(0, 10), daysLeft: Math.round((end - today) / DAY) };
}

/** Today's cap, given everything spent in this period before today. */
export const capFor = (spentBefore, daysLeft, budget = BUDGET) => Math.max(0, budget - spentBefore) / daysLeft;

const memory = new Map(); // only when no Redis is set up (local runs)

async function add(keys, amount) {
  if (!REDIS_URL) {
    return keys.map(([key]) => {
      memory.set(key, (memory.get(key) || 0) + amount);
      return memory.get(key);
    });
  }
  const out = await redis(keys.flatMap(([key, ttl]) => [['INCRBY', key, amount], ['EXPIRE', key, ttl]]));
  return keys.map((_, i) => Number(out[i * 2].result));
}

/**
 * Reserve `most` micro-dollars. Returns settle(actual), to call once with the real cost, or null
 * when today's money is used up. If the counts can't be read it returns null too: no count, no spending.
 */
export async function reserve(most, now = new Date()) {
  if (!BUDGET) return null;
  const { start, daysLeft } = period(now);
  const keys = [
    [`ai-spend:${start}`, 40 * 86400],
    [`ai-spend:${start}:${now.toISOString().slice(0, 10)}`, 3 * 86400],
  ];
  const amount = Math.ceil(most);
  const change = async (n) => {
    try {
      return await add(keys, Math.round(n));
    } catch (err) {
      console.error('Budget store error:', err.message);
      return null;
    }
  };
  const totals = await change(amount);
  if (!totals) return null;
  const [all, today] = totals;
  if (today > capFor(all - today, daysLeft)) {
    await change(-amount);
    console.log('Claude budget for today is used up');
    return null;
  }
  let settled = false;
  return async (actual) => {
    if (settled) return;
    settled = true;
    await change(actual - amount);
  };
}
