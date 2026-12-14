// Delivering a visitor's message to Nehal. Shared by the contact endpoint and Halo's
// contact_nehal tool.
//
// Delivery goes to every channel that is set up (in the Vercel project, never in code), in
// parallel, and counts as delivered if any of them took it:
// - CONTACT_WEBHOOK_URL: POSTs the lead as JSON. Today that's a Google Apps Script web app that
//   adds a row to a Google Sheet (docs/google-sheet-contact-log.gs); an n8n / Make / Zapier
//   webhook works the same way (docs/n8n-contact-workflow.json). CONTACT_WEBHOOK_SECRET, if
//   set, goes along in an X-Contact-Secret header.
// - RESEND_API_KEY (+ CONTACT_TO, the inbox to deliver to): sends an email through Resend.
// With neither set, nothing is delivered and the caller hands the visitor a ready email draft.

export const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
export const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export function channelConfigured() {
  return Boolean(process.env.CONTACT_WEBHOOK_URL || (process.env.RESEND_API_KEY && process.env.CONTACT_TO));
}

/** Returns true when the message reached Nehal through at least one configured channel. */
export async function deliverLead(lead, subject, source) {
  const results = await Promise.all([toWebhook(lead, subject, source), toEmail(lead, subject, source)]);
  return results.some(Boolean);
}

async function toWebhook(lead, subject, source) {
  const hook = process.env.CONTACT_WEBHOOK_URL;
  if (!hook) return false;
  try {
    const res = await fetch(hook, {
      method: 'POST',
      headers: {
        // text/plain keeps Apps Script happy; n8n and others still parse the JSON body
        'Content-Type': 'text/plain;charset=utf-8',
        // optional shared secret, checked by the webhook (n8n: Header Auth) so only this API can post
        ...(process.env.CONTACT_WEBHOOK_SECRET ? { 'X-Contact-Secret': process.env.CONTACT_WEBHOOK_SECRET } : {}),
      },
      body: JSON.stringify({ ...lead, subject, source, at: new Date().toISOString() }),
      redirect: 'follow',
    });
    if (res.ok) return true;
    console.error('Contact webhook status', res.status);
  } catch (err) {
    console.error('Contact webhook error:', err.message);
  }
  return false;
}

async function toEmail(lead, subject, source) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_TO;
  if (!key || !to) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.CONTACT_FROM || 'Halo <onboarding@resend.dev>',
        to: [to],
        reply_to: lead.email,
        subject,
        text: `${lead.message}\n\n— ${lead.name} (${lead.email})\nvia ${source}${lead.context ? `\n\nContext: ${lead.context}` : ''}`,
      }),
    });
    if (res.ok) return true;
    console.error('Resend status', res.status, (await res.text()).slice(0, 200));
  } catch (err) {
    console.error('Resend error:', err.message);
  }
  return false;
}
