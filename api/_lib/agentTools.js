// Tools that let Halo (the portfolio agent) act, not just answer.
// UI tools (open_on_site, assess_fit, start_mock_interview, design_automation) only return an acknowledgement
// here; the site reads the tool call from the stream and performs the action itself.
// contact_nehal runs on the server: it delivers the message through _lib/contact.js (a
// webhook or Resend, whichever is configured), otherwise it returns a ready email draft that
// the visitor sends from their own mail app.

import { tool, jsonSchema } from 'ai';
import { dailyLimit } from './guard.js';
import { EMAIL, clip, deliverLead } from './contact.js';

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
  'Automation studio',
  'Journey',
  'Skills',
  'Cabinet',
  'Awards',
];


export const TOOL_RULES = `TOOLS (you can act on the website, not just answer)
- open_on_site: when the visitor asks to see, show or open a project or section, or when showing it clearly helps. Sections: About, Automation studio (the chalkboard where you design automations), Journey (experience + education timeline), Skills (shown as "Toolkit": tools and where she used them), Cabinet (her prototypes in 3D on shelves), Awards (the list under the cabinet). RoboDoc, Orion AI, PolliBotics, Oxygreen, MNN-Slicer and Smart Collar open in the cabinet, where the site picks them up. Then reply in one short sentence.
- assess_fit: when the visitor shares a job description or a role and asks whether Nehal fits. Use only the facts above, be honest and include real gaps. Then add one short sentence.
- contact_nehal: to pass a message to Nehal (hiring, a project, collaboration). First collect the visitor's name, email and message. Then show a one-line summary and ask them to confirm. Call the tool ONLY after they clearly confirm, such as "yes, send it". Never invent their details.
- design_automation: ONLY when the visitor has described a real task they do by hand (what they do, with what) and wants it automated or designed. If they only ask about the studio or whether you can do it, answer in words and invite them to describe a task. If they want it but haven't said the task yet, ask in one short question what starts it, what they do, and where it ends up. Never call it with a placeholder or a question as the task. Pass the task in their own words and language (rewrite it as one clear first-person description if it's spread over several messages). It opens the Automation studio and you draw the design on the chalkboard there, so don't describe the design in the chat; reply in one short sentence.
- start_mock_interview: when the visitor wants to practise an interview or try the AI interviewer. It opens the interviewer inside her AI Recruitment Automation project (the Saudi German Health hiring platform).
When you call a tool, don't also write out its details: the site shows the result as a card. Call at most one tool per message. Never claim you did something unless the tool was called.`;

// Sending needs an explicit yes in the visitor's latest message: enforced here, not just
// requested in the prompt (a smaller fallback model tried to send with empty fields).
const CONFIRM = /\b(yes|yeah|yep|sure|ok(ay)?|confirm(ed)?|go ahead|send( it)?|please do|do it)\b/i;

// A design_automation task must come from what the visitor wrote, not be made up by the model
// (asked "can you design automations?", a model once called it with a placeholder task).
const words = (s) => (String(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
function fromVisitor(task, userText) {
  const said = new Set(words(userText));
  const w = words(task);
  return w.length >= 3 && w.filter((x) => said.has(x)).length / w.length >= 0.5;
}

export function makeTools(req, lastUserMessage = '', userText = lastUserMessage) {
  return {
    open_on_site: tool({
      description: 'Open a project case study, pick a prototype up in the cabinet, or scroll to a section of the portfolio for the visitor.',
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
        if (await deliverLead(lead, subject, 'nehalalaa.com · Halo')) return { delivered: true, lead: { name: lead.name, reason: lead.reason } };
        // No delivery channel: hand the visitor a ready email draft instead.
        return { delivered: false, draft: { subject, body }, lead: { name: lead.name, reason: lead.reason } };
      },
    }),

    design_automation: tool({
      description: "Take the visitor's manual task to the Automation studio, where Halo designs and draws its automation on a chalkboard.",
      parameters: jsonSchema({
        type: 'object',
        properties: {
          task: { type: 'string', description: 'The task in the visitor’s words and language: what starts it, what they do by hand, where it ends up. Max 600 characters.' },
        },
        required: ['task'],
        additionalProperties: false,
      }),
      // The design itself happens on the site (POST /api/design), under the studio's own limits.
      execute: async ({ task }) => {
        const t = clip(task, 700);
        if (t.length >= 12 && fromVisitor(t, userText)) return { task: t };
        return { error: 'needs_task' };
      },
    }),

    start_mock_interview: tool({
      description: 'Open the mock AI interview in the recruitment project (upload a CV, get matched, get interviewed).',
      parameters: jsonSchema({ type: 'object', properties: {}, additionalProperties: false }),
      execute: async () => ({ started: true }),
    }),
  };
}
