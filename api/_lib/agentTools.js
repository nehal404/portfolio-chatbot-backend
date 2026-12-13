// Tools that let Halo (the portfolio agent) act, not just answer.
// UI tools (open_on_site, assess_fit, start_mock_interview) only return an acknowledgement
// here; the site reads the tool call from the stream and performs the action itself.
// contact_nehal runs on the server: it forwards the message to CONTACT_WEBHOOK_URL (for
// example an n8n webhook) when that is set, otherwise it returns a ready email draft that
// the visitor sends from their own mail app.

import { tool, jsonSchema } from 'ai';
import { dailyLimit } from './guard.js';

export const SITE_TARGETS = [
  'AI Automation',
  'This portfolio',
  'AI Recruitment Automation',
  'RoboDoc',
  'Orion AI',
  'PolliBotics',
  'Oxygreen',
  'MNN-Slicer',
  'Smart Collar',
  'About',
  'Journey',
  'Skills',
  'Awards',
];

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export const TOOL_RULES = `TOOLS (you can act on the website, not just answer)
- open_on_site: when the visitor asks to see, show or open a project or section, or when showing it clearly helps. Sections: About, Journey (experience + education timeline), Skills (shown as "Toolkit": tools and where she used them), Awards (shown as "Recognition"). Then reply in one short sentence.
- assess_fit: when the visitor shares a job description or a role and asks whether Nehal fits. Use only the facts above, be honest and include real gaps. Then add one short sentence.
- contact_nehal: to pass a message to Nehal (hiring, a project, collaboration). First collect the visitor's name, email and message. Then show a one-line summary and ask them to confirm. Call the tool ONLY after they clearly confirm, such as "yes, send it". Never invent their details.
- start_mock_interview: when the visitor wants to practise an interview or try the AI interviewer. It opens the interviewer inside her AI Recruitment Automation project (the Saudi German Health hiring platform).
- start_personality_quest: when the visitor wants to play a game, learn about their own personality, or "what kind of Halo" they are. It opens "Halo's lost light": a 3-minute story game (in English or Egyptian Arabic) that ends in a playful Big Five read and their own Halo. It is for fun, not a hiring assessment.
When you call a tool, don't also write out its details: the site shows the result as a card. Call at most one tool per message. Never claim you did something unless the tool was called.`;

// Sending needs an explicit yes in the visitor's latest message: enforced here, not just
// requested in the prompt (a smaller fallback model tried to send with empty fields).
const CONFIRM = /\b(yes|yeah|yep|sure|ok(ay)?|confirm(ed)?|go ahead|send( it)?|please do|do it)\b/i;

export function makeTools(req, lastUserMessage = '') {
  return {
    open_on_site: tool({
      description: 'Open a project case study or scroll to a section of the portfolio for the visitor.',
      parameters: jsonSchema({
        type: 'object',
        properties: { target: { type: 'string', enum: SITE_TARGETS } },
        required: ['target'],
        additionalProperties: false,
      }),
      execute: async ({ target }) =>
        SITE_TARGETS.includes(target) ? { opened: target } : { error: 'Unknown target' },
    }),

    assess_fit: tool({
      description: "Show the visitor a fit card comparing Nehal's experience with their role.",
      parameters: jsonSchema({
        type: 'object',
        properties: {
          role: { type: 'string', description: 'The role title, short' },
          fit: { type: 'string', enum: ['strong', 'good', 'partial', 'weak'] },
          matches: {
            type: 'array',
            maxItems: 5,
            items: {
              type: 'object',
              properties: {
                requirement: { type: 'string' },
                evidence: { type: 'string', description: 'Concrete evidence from her background, max 18 words' },
              },
              required: ['requirement', 'evidence'],
            },
          },
          gaps: { type: 'array', maxItems: 3, items: { type: 'string' } },
          summary: { type: 'string', description: 'One sentence' },
        },
        required: ['role', 'fit', 'matches', 'gaps', 'summary'],
      }),
      execute: async () => ({ shown: true }),
    }),

    contact_nehal: tool({
      description: 'Send the visitor’s message to Nehal. Only after the visitor explicitly confirmed sending.',
      parameters: jsonSchema({
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' },
          reason: { type: 'string', enum: ['hiring', 'project', 'collaboration', 'other'] },
          message: { type: 'string' },
        },
        required: ['name', 'email', 'reason', 'message'],
      }),
      execute: async (args) => {
        const lead = {
          name: clip(args.name, 80),
          email: clip(args.email, 254),
          reason: ['hiring', 'project', 'collaboration', 'other'].includes(args.reason) ? args.reason : 'other',
          message: clip(args.message, 1500),
        };
        if (!lead.name || !EMAIL.test(lead.email) || lead.message.length < 5) {
          return { delivered: false, error: 'Missing or invalid name, email or message. Ask the visitor for it.' };
        }
        if (!CONFIRM.test(lastUserMessage) || lastUserMessage.length > 200) {
          return { delivered: false, needsConfirmation: true, error: 'Not confirmed yet. Show the visitor a one-line summary and ask them to confirm.' };
        }
        const limited = await dailyLimit(req, 'contact', 3, 'limit');
        if (limited) return { delivered: false, error: 'Daily limit for messages reached. Suggest emailing Nehal directly.' };

        const subject = `[${lead.reason}] Message from ${lead.name} via nehalalaa.com`;
        const body = `${lead.message}\n\n— ${lead.name} (${lead.email})`;
        const url = process.env.CONTACT_WEBHOOK_URL;
        if (url) {
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...lead, subject, source: 'nehalalaa.com · Halo', at: new Date().toISOString() }),
            });
            if (res.ok) return { delivered: true, lead: { name: lead.name, reason: lead.reason } };
            console.error('Contact webhook status', res.status);
          } catch (err) {
            console.error('Contact webhook error:', err.message);
          }
        }
        // No delivery channel: hand the visitor a ready email draft instead.
        return { delivered: false, draft: { subject, body }, lead: { name: lead.name, reason: lead.reason } };
      },
    }),

    start_personality_quest: tool({
      description: "Open \"Halo's lost light\", the story game that ends in a playful personality read.",
      parameters: jsonSchema({ type: 'object', properties: {}, additionalProperties: false }),
      execute: async () => ({ started: true }),
    }),
    start_mock_interview: tool({
      description: 'Open the mock AI interview in the recruitment project (upload a CV, get matched, get interviewed).',
      parameters: jsonSchema({ type: 'object', properties: {}, additionalProperties: false }),
      execute: async () => ({ started: true }),
    }),
  };
}
