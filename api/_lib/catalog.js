// The building blocks the automation designer may use. The model picks a step id from this
// list (an enum in the schema) and one of its tools; kind and the final tool name come from
// here, so every step renders on the board and maps to a real n8n node.
//
// kind: trigger | ai | logic | app | human   (what the board draws and colours)
// tools: the first is the default when the model names something that isn't listed.
// outs: how many outgoing edges the step may have (logic branches; everything else 1).

export const CATALOG = [
  // ---- triggers: what starts it ----
  { id: 'trigger.email', kind: 'trigger', tools: ['Gmail', 'Outlook'], does: 'a new email arrives (optionally matching a label or sender)' },
  { id: 'trigger.form', kind: 'trigger', tools: ['Website form', 'Google Forms', 'Typeform'], does: 'someone submits a form' },
  { id: 'trigger.chat', kind: 'trigger', tools: ['Website chat', 'WhatsApp', 'Telegram', 'Instagram DM'], does: 'a customer starts a chat or sends a message' },
  { id: 'trigger.sheet_row', kind: 'trigger', tools: ['Google Sheets', 'Airtable', 'Excel'], does: 'a new or updated row in a sheet or table' },
  { id: 'trigger.schedule', kind: 'trigger', tools: ['Schedule'], does: 'a fixed time (every morning, every Monday, end of month)' },
  { id: 'trigger.file', kind: 'trigger', tools: ['Google Drive', 'Dropbox', 'OneDrive'], does: 'a new file lands in a folder (CVs, invoices, receipts)' },
  { id: 'trigger.crm', kind: 'trigger', tools: ['HubSpot', 'Pipedrive', 'Salesforce'], does: 'a new lead or deal stage change in a CRM' },
  { id: 'trigger.calendar', kind: 'trigger', tools: ['Google Calendar', 'Calendly'], does: 'a new booking or an upcoming meeting' },
  { id: 'trigger.payment', kind: 'trigger', tools: ['Stripe', 'Paymob', 'Shopify'], does: 'a new payment or order in a shop' },
  { id: 'trigger.webhook', kind: 'trigger', tools: ['Webhook'], does: 'another system sends an event' },

  // ---- AI: where the model does the reading and writing ----
  { id: 'ai.extract', kind: 'ai', tools: ['LLM'], does: 'turn free text (email, message, form) into clean fields' },
  { id: 'ai.classify', kind: 'ai', tools: ['LLM'], does: 'label or route an item (intent, urgency, category, language)' },
  { id: 'ai.score', kind: 'ai', tools: ['LLM'], does: 'score or rank against criteria (lead quality, CV fit, risk)' },
  { id: 'ai.summarize', kind: 'ai', tools: ['LLM'], does: 'summarise long text or many items into a short brief' },
  { id: 'ai.draft', kind: 'ai', tools: ['LLM'], does: 'write a reply, message, post or document draft' },
  { id: 'ai.translate', kind: 'ai', tools: ['LLM'], does: 'translate or rewrite into another language or tone' },
  { id: 'ai.read_doc', kind: 'ai', tools: ['OCR + LLM'], does: 'read a PDF, scan or photo (invoice, receipt, ID, CV)' },
  { id: 'ai.answer', kind: 'ai', tools: ['RAG'], does: 'answer a question from the company documents or FAQ' },
  { id: 'ai.agent', kind: 'ai', tools: ['AI agent'], does: 'hold a short conversation to qualify, advise or recommend' },

  // ---- logic: decisions ----
  { id: 'logic.if', kind: 'logic', tools: ['If'], outs: 2, does: 'a yes/no decision (in stock? score above 7? amount over limit?)' },
  { id: 'logic.switch', kind: 'logic', tools: ['Switch'], outs: 3, does: 'route to one of up to 3 paths by category' },

  // ---- apps: where things get written or sent ----
  { id: 'app.sheet_add', kind: 'app', tools: ['Google Sheets', 'Airtable', 'Excel'], does: 'add or update a row' },
  { id: 'app.sheet_lookup', kind: 'app', tools: ['Google Sheets', 'Airtable', 'Excel'], does: 'look something up (stock, price list, customer history)' },
  { id: 'app.crm', kind: 'app', tools: ['HubSpot', 'Pipedrive', 'Salesforce'], does: 'create or update a contact, lead or deal' },
  { id: 'app.notion', kind: 'app', tools: ['Notion'], does: 'add a page or database item' },
  { id: 'app.email', kind: 'app', tools: ['Gmail', 'Outlook'], does: 'send an email' },
  { id: 'app.whatsapp', kind: 'app', tools: ['WhatsApp'], does: 'send a WhatsApp message' },
  { id: 'app.chat', kind: 'app', tools: ['Slack', 'Microsoft Teams', 'Telegram'], does: 'post to a team channel' },
  { id: 'app.sms', kind: 'app', tools: ['SMS'], does: 'send a text message' },
  { id: 'app.calendar', kind: 'app', tools: ['Google Calendar', 'Calendly'], does: 'book or move a meeting' },
  { id: 'app.drive', kind: 'app', tools: ['Google Drive', 'Dropbox', 'OneDrive'], does: 'save or move a file' },
  { id: 'app.doc', kind: 'app', tools: ['Google Docs', 'PDF'], does: 'fill a template (quote, contract, certificate, report)' },
  { id: 'app.invoice', kind: 'app', tools: ['QuickBooks', 'Xero', 'Zoho Books'], does: 'create an invoice or a bill' },
  { id: 'app.ticket', kind: 'app', tools: ['Zendesk', 'Jira', 'Trello'], does: 'open or update a ticket or card' },
  { id: 'app.social', kind: 'app', tools: ['LinkedIn', 'Instagram', 'Facebook'], does: 'publish or schedule a post' },
  { id: 'app.http', kind: 'app', tools: ['HTTP request'], does: 'call any other system with an API' },
  { id: 'app.report', kind: 'app', tools: ['Dashboard', 'Google Sheets', 'Looker Studio'], does: 'update a report or dashboard' },
  { id: 'app.wait', kind: 'app', tools: ['Wait'], does: 'wait (a day, until a reply) before the next step' },

  // ---- people: where a human stays in charge ----
  { id: 'human.approve', kind: 'human', tools: ['Slack', 'Email', 'Microsoft Teams'], does: 'a person approves or rejects with one click' },
  { id: 'human.review', kind: 'human', tools: ['Review queue', 'Slack', 'Email'], does: 'a person handles the exception or edge case' },
];

export const CATALOG_IDS = CATALOG.map((c) => c.id);
export const BY_ID = new Map(CATALOG.map((c) => [c.id, c]));

/** The catalog as compact lines for the prompt. */
export function catalogPrompt() {
  return CATALOG.map((c) => `- ${c.id} [${c.tools.join(' | ')}]: ${c.does}`).join('\n');
}
