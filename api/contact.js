// POST /api/contact: a visitor leaves Nehal a message from the site (a form, not the chat).
// Body: { name, email, message, context?, website? }   ("website" is a honeypot: humans leave it empty)
// → { delivered: true } or { delivered: false, draft: { subject, body } } when no channel is set
//   up, so the site can open a ready email instead. Limited to 3 messages a visitor a day.

import { json, preflight, originAllowed, dailyLimit } from './_lib/guard.js';
import { EMAIL, clip, deliverLead } from './_lib/contact.js';

export async function POST(req) {
  if (!originAllowed(req)) return json(403, { error: 'forbidden' });
  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'bad-json' });
  }
  const lead = {
    name: clip(body?.name, 80),
    email: clip(body?.email, 254),
    reason: 'project',
    message: clip(body?.message, 2000),
    context: clip(body?.context, 300),
  };
  const subject = `[project] Message from ${lead.name || 'a visitor'} via nehalalaa.com`;
  const draft = { subject, body: `${lead.message}\n\n— ${lead.name}` };
  // bots fill every field; pretend it worked
  if (clip(body?.website, 200)) return json(200, { delivered: true });
  if (!lead.name || !EMAIL.test(lead.email) || lead.message.length < 5) {
    return json(400, { error: 'invalid', message: 'Please add your name, a valid email and a short message.' });
  }
  const limited = await dailyLimit(req, 'contact', 3, 'You’ve sent 3 messages today. Please email Nehal directly.');
  if (limited) return limited;
  const delivered = await deliverLead(lead, subject, 'nehalalaa.com · message form');
  return json(200, delivered ? { delivered: true } : { delivered: false, draft });
}

export function OPTIONS() {
  return preflight();
}
