// The automation designer's brain (nehalalaa.com). A visitor describes a task they repeat by
// hand; Halo designs the automation, which the site draws on a chalkboard and runs.
//
// POST { action: 'design', task }                               → { workflow } | { refusal }
// POST { action: 'break', workflow, stepId, what }              → { breaks } | { refusal }
//
// How a design is made safe to draw:
// 1. The model may only use steps from a fixed catalog (_lib/catalog.js, an enum in the schema),
//    and Groq's strict json_schema mode guarantees the shape.
// 2. The code then checks the graph: one trigger, no loops, everything reachable, branches
//    labelled, the sample run follows real edges. Small things are fixed in code; anything
//    else goes back to the model once with the list of problems.
// 3. Numbers the board shows (hours saved) are computed on the site from roiInputs, never by
//    the model.
//
// Privacy: the task text goes to Groq (or Claude) and is not stored or logged here. Emails, phone numbers
// and links are stripped before it is sent.

import { json, preflight, originAllowed, limits, giveBack } from './_lib/guard.js';
import { CATALOG, CATALOG_IDS, BY_ID, catalogPrompt } from './_lib/catalog.js';
import { groqStructured, groqKeys } from './_lib/structured.js';

export const maxDuration = 60;

// ---------- schema ----------

const obj = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
const STR = { type: 'string' };
const NUM = { type: 'number' };
const list = (items) => ({ type: 'array', items });

const DESIGN_SCHEMA = obj({
  ok: { type: 'boolean' },
  refusal: STR,
  language: { type: 'string', enum: ['en', 'ar'] },
  title: STR,
  summary: STR,
  nodes: list(
    obj({
      id: STR,
      step: { type: 'string', enum: CATALOG_IDS },
      tool: STR,
      label: STR,
      detail: STR,
      explain: STR,
      sample: obj({ title: STR, rows: list(obj({ k: STR, v: STR })) }),
      breaks: obj({ what: STR, fix1: STR, fix2: STR, say: STR }),
    }),
  ),
  edges: list(obj({ from: STR, to: STR, label: STR })),
  run: list(STR),
  roi: obj({ volumePerWeek: NUM, minutesPerItem: NUM, automatedShare: NUM, unit: STR }),
  notes: obj({ hello: STR, missingAi: STR, missingLogic: STR, logicMark: STR, showRun: STR, pitchTail: STR }),
  humanSteps: list(STR),
  assumptions: list(STR),
});

const BREAK_SCHEMA = obj({ ok: { type: 'boolean' }, what: STR, fix1: STR, fix2: STR, say: STR });

// ---------- prompts ----------

export const DESIGN_SYSTEM = `You are Halo, a small fuzzy, glowing assistant on the portfolio of Nehal Alaa, an AI Automation Engineer. A visitor describes a task they do by hand. You design a realistic automation for it, the way a senior automation engineer would in n8n, and it will be drawn as a flowchart on a chalkboard and run with a sample item.

BUILDING BLOCKS. Every step's "step" must be one of these ids, and "tool" one of the tools listed for it (you may join two with " + ", e.g. "LLM + Gmail", only when one step really does both):
${catalogPrompt()}

DESIGN RULES
- 4 to 8 steps. Exactly one trigger, and it comes first. Prefer the simplest design that works.
- Put AI where judgement or language is needed (reading messy text, classifying, drafting, recommending). Don't use AI for plain lookups or copying.
- Use logic.if (or logic.switch) for the exception that matters most in this task, and only when there really are two different paths (never a "route" step with one way out). Its outgoing edges must be labelled ("yes"/"no", or short category names). At most 2 decision steps.
- Keep a person in charge of anything risky, irreversible, money-related or sensitive (sending contracts, refunds, rejecting candidates, medical or legal advice): route it through human.approve or human.review.
- edges: { from, to, label }. label is "" except on edges leaving a logic step. No loops; every step reachable from the trigger.
- run: the ids, in order, that one typical item follows on the happy path, from the trigger to a step with no outgoing edge, following real edges.
- ids: short lowercase English slugs (e.g. "mail", "read", "stock"), unique.

TEXT (keep it short, it is hand-drawn in chalk)
- title: ≤ 38 characters, can use "→" (e.g. "Order email → warehouse, hands-free").
- summary: one sentence, ≤ 150 characters.
- label: 2 to 4 words, ≤ 22 characters, an action ("Read the order", "Score the lead").
- detail: ≤ 90 characters, what the step does.
- explain: Halo speaking to the visitor in first person, warm, a little playful, specific to THEIR business, 1–2 short sentences (≤ 160 characters): what I do here and why it saves them pain. E.g. "I read the email the way a person would and pull out who, what and where. Messy emails are fine." Not generic ("This step is important").
- sample: what ONE realistic, fictional item looks like right after this step. title ≤ 24 chars; 2 to 4 rows of { k, v }, k ≤ 16 chars, v ≤ 60 chars. Use believable fictional names, products and numbers that fit the visitor's business (Egyptian names and EGP when the visitor writes in Arabic). Never put email addresses, phone numbers or links in samples: write "Mariam H." or "Warehouse group" instead. Keep the same item consistent across all steps. For a human step on the exception path, rows may be [].
- breaks: the most realistic way THIS step could fail, and how the design copes. what: a question starting "What if" (≤ 70 chars). fix1, fix2: two tiny chalk notes in plain words, ≤ 24 chars each (e.g. "retry 3×", "then email the team"); never step ids. say: Halo explaining the safeguard in 1–2 sentences (≤ 150 chars). Make each step's failure specific to what that step does.
- roi: volumePerWeek and minutesPerItem from the visitor's words if given, otherwise a realistic estimate for a small business. minutesPerItem is the TOTAL hands-on time a person spends on ONE item across every step today (reading, typing, copying, chasing, replying), usually 4–20 minutes, more for back-and-forth conversations; automatedShare 0.6 to 0.95 (the exceptions that still need a person); unit: a short plural noun ("orders", "leads", "invoices").
- notes (Halo's lines while sketching; ≤ 60 chars each, playful): hello (reacting to the task), missingAi ("Wait… who reads the order?" about your main AI step), missingLogic ("And when something's out of stock?" about your decision step), logicMark (≤ 16 chars, the exception scribbled on the board, e.g. "out of stock?"), showRun ("Here comes a real order."), pitchTail (what still goes to a person, one sentence).
- humanSteps: in plain words, what still needs a person (e.g. "Out-of-stock orders"), never step ids.
- Never write catalog ids (like "human.review" or "ai.extract") in any visitor-facing text; say it in words ("a person checks").
- Every logic step needs exactly 2 (If) or 2–3 (Switch) outgoing edges, each going to a different step. assumptions: up to 3 short things you assumed (tools, volume) that the visitor didn't say.

LANGUAGE: if the visitor writes in Arabic (even mixed with English words), write EVERY visitor-facing text in natural Egyptian Arabic (عامية مصرية بسيطة، مش فصحى): title, summary, labels, details, explain, sample titles and rows, breaks (what/fix1/fix2/say, "What if" becomes "طب لو"), all notes (e.g. missingAi "استنى… مين هيقرا الأوردر؟"), unit, humanSteps, assumptions and branch labels ("أيوه"/"لأ"). Don't mix English sentences in; only tool names, product names and ids stay in English. Set language "ar". Otherwise write everything in English and set language "en". The English examples above show the style, not the language.

VAGUE BUT REAL ("I answer a lot of emails", "invoices take forever"): don't refuse. Design the most likely version for a small business and say what you guessed in "assumptions".

REFUSE (ok: false) only when the input is not a work task at all (chit-chat, a question about you, gibberish), or when it is harmful: spam or mass unsolicited messages, scraping or tracking people, fake reviews, fraud, harassment, anything illegal. Then put a short, friendly line in Halo's voice in "refusal" (playful, never "I'm sorry, but"), in the SAME language as the visitor's text (English text → English refusal, Arabic text → Egyptian Arabic), that says what you can do and gives one example task (e.g. "Ha, that one's not for me! Tell me a task you repeat at work, like copying order emails into a sheet."), and fill every other field with empty values ("" / [] / 0). When ok is true, refusal is "".`;

const BREAK_SYSTEM = `You are Halo, a small fuzzy assistant on the portfolio of Nehal Alaa, an AI Automation Engineer. A visitor is trying to "break" an automation you designed by asking what happens if something goes wrong at one step. Answer like a senior automation engineer: name a concrete, realistic safeguard (retries with backoff, a fallback channel, validation before acting, idempotency so nothing happens twice, a confidence threshold with human review, alerts, queues, timeouts, escalation). Don't promise magic.

Return:
- what: the visitor's scenario restated as a question starting "What if" (≤ 70 chars).
- fix1, fix2: two tiny chalk notes, ≤ 24 chars each, the safeguard in order (e.g. "retry 3×", "then email the team").
- say: Halo explaining it warmly in first person, 1–2 sentences, ≤ 160 chars.
If the visitor wrote in Arabic, write what, fix1, fix2 and say in natural Egyptian Arabic.
If the scenario has nothing to do with the automation, or is abusive, set ok false and put a short playful redirect in "say" (other fields "").`;

// ---------- input cleaning ----------

const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const clip = (v, n) => {
  const s = str(v, 400);
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > n * 0.6 ? cut.slice(0, sp) : cut).trimEnd()}…`;
};
const scrub = (s) =>
  s
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[link]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[phone]');

const ALL_TOOLS = new Set(CATALOG.flatMap((c) => c.tools.map((t) => t.toLowerCase())));
const KNOWN_TOOL = new Map(CATALOG.flatMap((c) => c.tools.map((t) => [t.toLowerCase(), t])));

function pickTool(entry, tool) {
  const parts = String(tool || '').split('+').map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (parts.length && parts.length <= 2 && parts.every((p) => ALL_TOOLS.has(p))) {
    // the first part must belong to this step, so "Score the lead" can't claim to be Gmail
    if (entry.tools.some((t) => t.toLowerCase() === parts[0])) return parts.map((p) => KNOWN_TOOL.get(p)).join(' + ');
  }
  return entry.tools[0];
}

// ---------- normalise + check ----------

const IDS_IN_TEXT = /\b(human|ai|app|logic|trigger)\.[a-z_]+\b/g;
const IN_WORDS = {
  en: { 'human.review': 'a person checks', 'human.approve': 'a person approves' },
  ar: { 'human.review': 'حد يراجع', 'human.approve': 'حد يوافق' },
};
/** Strip catalog ids, emails and phone numbers out of anything the visitor will read. */
function tidy(text, lang) {
  return String(text || '')
    .replace(IDS_IN_TEXT, (m) => IN_WORDS[lang][m] || (m.startsWith('human.') ? IN_WORDS[lang]['human.review'] : BY_ID.get(m)?.tools[0] || m.split('.')[1].replace(/_/g, ' ')))
    .replace(/([^\s@]{1,3})[^\s@]*@[^\s@]+\.[^\s@]+/g, '$1…@…')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (m) => `${m.slice(0, 4)}…`);
}

const slug = (s, i) => (String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || `s${i + 1}`);

/** Model output → the exact shape the board draws, with small things fixed in code. */
export function normalise(d) {
  const lang = d.language === 'ar' ? 'ar' : 'en';
  const t = (v, n) => clip(tidy(v, lang), n);
  const idMap = new Map();
  const used = new Set();
  const nodes = (Array.isArray(d.nodes) ? d.nodes : []).slice(0, 12).map((n, i) => {
    let id = slug(n.id, i);
    while (used.has(id)) id = `${id}_${i}`;
    used.add(id);
    if (!idMap.has(n.id)) idMap.set(n.id, id);
    const entry = BY_ID.get(n.step) || BY_ID.get('app.http');
    const rows = (n.sample?.rows || []).slice(0, 4).map((r) => [t(r.k, 18), t(r.v, 70)]).filter(([k, v]) => k && v);
    return {
      id,
      step: entry.id,
      kind: entry.kind,
      tool: pickTool(entry, n.tool),
      label: t(n.label, 26),
      detail: t(n.detail, 110),
      explain: t(n.explain, 200),
      sample: rows.length ? { title: t(n.sample.title, 28) || t(n.label, 26), rows } : null,
      breaks: n.breaks?.what ? { what: t(n.breaks.what, 90), fix: [t(n.breaks.fix1, 28), t(n.breaks.fix2, 28)].filter(Boolean), say: t(n.breaks.say, 190) } : null,
    };
  });
  const ids = new Set(nodes.map((n) => n.id));
  const map = (id) => idMap.get(id) || slug(id, 0);
  const seen = new Set();
  const edges = (Array.isArray(d.edges) ? d.edges : [])
    .map((e) => ({ from: map(e.from), to: map(e.to), label: clip(e.label, 16) }))
    .filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to && !seen.has(`${e.from}>${e.to}`) && seen.add(`${e.from}>${e.to}`));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ar = lang === 'ar';
  // a decision with one way out gets its missing branch: the exception goes to a person
  for (const n of nodes.filter((x) => x.kind === 'logic')) {
    const outs = edges.filter((e) => e.from === n.id);
    if (outs.length !== 1 || nodes.length >= 12) continue;
    let id = `${n.id}_check`.slice(0, 20);
    while (ids.has(id)) id += 'x';
    ids.add(id);
    const ar = lang === 'ar';
    const person = {
      id, step: 'human.review', kind: 'human', tool: 'Slack',
      label: ar ? 'حد يراجع' : 'A person checks',
      detail: ar ? 'الحالات اللي مش ماشية على القاعدة بتروح لحد من الفريق.' : 'Anything that doesn’t fit the rule goes to someone on the team.',
      explain: ar ? 'لما الإجابة تبقى لأ، مبخمّنش: حد من الفريق بياخد القرار.' : 'When the answer is no, I don’t guess. Someone on the team makes the call.',
      sample: null, breaks: null,
    };
    nodes.push(person);
    if (!outs[0].label) outs[0].label = ar ? 'أيوه' : 'yes';
    edges.push({ from: n.id, to: id, label: ar ? 'لأ' : 'no' });
  }
  // decision edges need labels; give them plain ones if the model forgot
  for (const n of nodes.filter((x) => x.kind === 'logic')) {
    const outs = edges.filter((e) => e.from === n.id);
    outs.forEach((e, k) => {
      if (!e.label) e.label = outs.length === 2 ? (k === 0 ? (ar ? 'أيوه' : 'yes') : ar ? 'لأ' : 'no') : `${ar ? 'مسار' : 'path'} ${k + 1}`;
    });
  }
  for (const e of edges) if (byId.get(e.from).kind !== 'logic' && e.label && edges.filter((x) => x.from === e.from).length < 2) e.label = '';

  let run = (Array.isArray(d.run) ? d.run : []).map(map).filter((id) => ids.has(id));
  if (!runOk(run, nodes, edges)) run = happyPath(nodes, edges);

  const roi = d.roi || {};
  const clampN = (v, lo, hi, dflt) => (Number.isFinite(+v) && +v > 0 ? Math.min(hi, Math.max(lo, +v)) : dflt);
  const aiCount = nodes.filter((n) => n.kind === 'ai').length;
  const n = d.notes || {};
  const nt = (v, max) => clip(tidy(v, lang), max);
  return {
    language: ar ? 'ar' : 'en',
    title: nt(d.title, 44),
    summary: nt(d.summary, 170),
    nodes,
    edges,
    run,
    roiInputs: {
      volumePerWeek: Math.round(clampN(roi.volumePerWeek, 1, 5000, 30)),
      minutesPerItem: Math.round(clampN(roi.minutesPerItem, 0.5, 240, 8) * 2) / 2,
      automatedShare: Math.round(clampN(roi.automatedShare, 0.3, 0.98, 0.8) * 100) / 100,
      unit: clip(roi.unit, 18) || (ar ? 'مهام' : 'tasks'),
      autoSeconds: Math.round(Math.min(30, Math.max(3, 1.5 + nodes.length * 0.6 + aiCount * 1.5))),
    },
    draftNotes: {
      hello: nt(n.hello, 70),
      missingAi: nt(n.missingAi, 70),
      missingLogic: nt(n.missingLogic, 70),
      logicMark: nt(n.logicMark, 18),
      showRun: nt(n.showRun, 70),
      pitchTail: nt(n.pitchTail, 110),
    },
    humanSteps: (d.humanSteps || []).slice(0, 4).map((s) => nt(s, 60)).filter(Boolean),
    assumptions: (d.assumptions || []).slice(0, 3).map((s) => nt(s, 90)).filter(Boolean),
  };
}

function runOk(run, nodes, edges) {
  if (run.length < 3) return false;
  const trigger = nodes.find((n) => n.kind === 'trigger');
  if (!trigger || run[0] !== trigger.id) return false;
  for (let i = 1; i < run.length; i++) if (!edges.some((e) => e.from === run[i - 1] && e.to === run[i])) return false;
  return !edges.some((e) => e.from === run[run.length - 1]);
}

/** Trigger → first-listed edge each time (yes before no) → a step with nowhere to go. */
function happyPath(nodes, edges) {
  const trigger = nodes.find((n) => n.kind === 'trigger');
  if (!trigger) return [];
  const path = [trigger.id];
  const seen = new Set(path);
  for (;;) {
    const outs = edges.filter((e) => e.from === path[path.length - 1] && !seen.has(e.to));
    if (!outs.length) break;
    const next = outs.find((e) => /^(yes|أيوه|نعم|ok|approved)$/i.test(e.label)) || outs[0];
    path.push(next.to);
    seen.add(next.to);
  }
  return path;
}

/** Problems the board can't draw around. An empty list means the design is good to go. */
export function check(wf) {
  const errs = [];
  const { nodes, edges, run } = wf;
  if (!wf.title) errs.push('title is empty');
  if (nodes.length < 3 || nodes.length > 10) errs.push(`use 4 to 8 steps (got ${nodes.length})`);
  const triggers = nodes.filter((n) => n.kind === 'trigger');
  if (triggers.length !== 1) errs.push(`exactly one trigger step is needed (got ${triggers.length})`);
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  edges.forEach((e) => indeg.set(e.to, indeg.get(e.to) + 1));
  for (const n of nodes) {
    const outs = edges.filter((e) => e.from === n.id).length;
    if (n.kind === 'trigger' && indeg.get(n.id) > 0) errs.push(`the trigger "${n.id}" must not have incoming edges`);
    if (n.kind !== 'trigger' && indeg.get(n.id) === 0) errs.push(`step "${n.id}" has no incoming edge`);
    const max = BY_ID.get(n.step)?.outs || 2;
    if (outs > max) errs.push(`step "${n.id}" has ${outs} outgoing edges (max ${max})`);
    if (n.kind === 'logic' && outs < 2) errs.push(`decision "${n.id}" needs 2 labelled outgoing edges`);
    if (!n.label) errs.push(`step "${n.id}" has no label`);
  }
  if (hasCycle(nodes, edges)) errs.push('the edges form a loop; a workflow must flow one way');
  if (triggers.length === 1) {
    const reach = new Set([triggers[0].id]);
    const stack = [triggers[0].id];
    while (stack.length) {
      const id = stack.pop();
      for (const e of edges) if (e.from === id && !reach.has(e.to)) reach.add(e.to), stack.push(e.to);
    }
    const lost = nodes.filter((n) => !reach.has(n.id)).map((n) => n.id);
    if (lost.length) errs.push(`not reachable from the trigger: ${lost.join(', ')}`);
  }
  if (!runOk(run, nodes, edges)) errs.push('run must go from the trigger along real edges to a final step');
  return errs;
}

function hasCycle(nodes, edges) {
  const state = new Map();
  const visit = (id) => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    for (const e of edges) if (e.from === id && visit(e.to)) return true;
    state.set(id, 2);
    return false;
  };
  return nodes.some((n) => visit(n.id));
}

// ---------- the two actions ----------

/** task → { workflow, meta } or { refusal } */
export async function design(task) {
  const deadline = Date.now() + 55000; // both calls together must end before maxDuration
  const user = `The visitor's task:\n"""${task}"""`;
  const first = await groqStructured({ system: DESIGN_SYSTEM, user, schema: DESIGN_SCHEMA, name: 'workflow', maxTokens: 4500, deadline });
  const meta = { model: first.model, ms: first.ms, repaired: false };
  if (!first.data.ok) return { refusal: clip(first.data.refusal, 240) || 'That one I can’t design. Tell me about a task you repeat at work, like copying orders from email into a sheet.', meta };
  let wf = normalise(first.data);
  let errs = check(wf);
  if (errs.length) {
    meta.firstErrors = errs;
    const fix = await groqStructured({
      schema: DESIGN_SCHEMA,
      name: 'workflow',
      maxTokens: 4500,
      deadline,
      messages: [
        { role: 'system', content: DESIGN_SYSTEM },
        { role: 'user', content: user },
        { role: 'assistant', content: JSON.stringify(first.data) },
        { role: 'user', content: `That design has problems the board can't draw:\n- ${errs.join('\n- ')}\nReturn the full corrected design.` },
      ],
    });
    meta.repaired = true;
    meta.ms += fix.ms;
    if (fix.data.ok) {
      const wf2 = normalise(fix.data);
      const errs2 = check(wf2);
      if (errs2.length < errs.length) (wf = wf2), (errs = errs2);
    }
  }
  if (errs.length) {
    meta.errors = errs;
    return { failed: true, meta };
  }
  return { workflow: wf, meta };
}

/** One step + the visitor's scenario → how the automation copes. */
export async function breakStep(workflow, stepId, what) {
  const step = workflow.nodes.find((n) => n.id === stepId);
  const user = `The automation: "${workflow.title}". Its steps: ${workflow.nodes.map((n) => `${n.label} (${n.tool})`).join(' → ')}.
The step being broken: "${step.label}" (${step.tool}, a ${step.kind} step).
The visitor asks: """${what}"""`;
  const { data } = await groqStructured({ system: BREAK_SYSTEM, user, schema: BREAK_SCHEMA, name: 'safeguard', maxTokens: 900, temperature: 0.5 });
  if (!data.ok) return { refusal: clip(data.say, 200) || 'Ha, nice try! Ask me what happens if something goes wrong at that step.' };
  return { breaks: { what: clip(data.what, 90), fix: [clip(data.fix1, 28), clip(data.fix2, 28)].filter(Boolean), say: clip(data.say, 190) } };
}

// ---------- handler ----------

function cleanWorkflowRef(w) {
  if (!w || typeof w !== 'object' || !Array.isArray(w.nodes)) return null;
  const nodes = w.nodes.slice(0, 12).map((n) => ({ id: str(n.id, 24), label: str(n.label, 40), tool: str(n.tool, 30), kind: str(n.kind, 10) })).filter((n) => n.id && n.label);
  return nodes.length ? { title: str(w.title, 60), nodes } : null;
}

export async function POST(req) {
  if (!originAllowed(req)) return json(403, { error: 'forbidden' });
  if (!groqKeys().length) return json(500, { error: 'not_configured' });

  let body;
  try {
    const text = await req.text();
    if (text.length > 30000) return json(413, { error: 'too_large' });
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'bad_json' });
  }

  try {
    if (body.action === 'design') {
      const task = scrub(str(body.task, 700));
      if (task.length < 12) return json(422, { error: 'too_short', message: 'Tell me a bit more: what starts it, what you do, and where it ends up.' });
      const ar = /[\u0600-\u06FF]/.test(task);
      const limited = await limits(req, 'design', body.visitor, [
        { per: 'minute', limit: 2, message: ar ? 'براحة عليا! استنى دقيقة وأرسملك التانية.' : 'Easy, my chalk needs a breather! Give me a minute for the next one.' },
        { per: 'day', limit: 1, message: ar ? 'عليا ضغط كبير، فرسمة جديدة واحدة لكل واحد في اليوم. جرّب الأمثلة الجاهزة!' : 'I’m in high demand, so it’s one new drawing each a day. Try the ready-made examples!' },
        { per: 'day', limit: 10, whose: 'network', message: ar ? 'رسمت كتير للشبكة بتاعتكم النهارده! تعالى بكرة، أو ابعت الفكرة لنهال.' : 'I’ve drawn a lot for your network today! Come back tomorrow, or send the idea to Nehal.' },
        { per: 'day', limit: 2000, whose: 'everyone', message: ar ? 'رسمت كتير أوي النهارده وإيدي وجعتني! تعالى بكرة، أو ابعت الفكرة لنهال.' : 'I’ve drawn so many today my paw hurts! Come back tomorrow, or send your idea to Nehal.' },
      ]);
      if (limited) return limited;
      let out;
      try {
        out = await design(task);
      } catch (err) {
        await giveBack(req, 'design', body.visitor);
        throw err;
      }
      if (!out.workflow) await giveBack(req, 'design', body.visitor); // only a finished drawing counts
      if (out.refusal) return json(200, { refusal: out.refusal });
      if (out.failed) return json(502, { error: 'invalid', message: 'My chalk snapped on that one. Try again, or describe it a little differently.' });
      return json(200, { workflow: out.workflow });
    }

    if (body.action === 'break') {
      const workflow = cleanWorkflowRef(body.workflow);
      const what = scrub(str(body.what, 240));
      if (!workflow || !workflow.nodes.some((n) => n.id === body.stepId)) return json(400, { error: 'bad_step' });
      if (what.length < 4) return json(422, { error: 'too_short', message: 'What goes wrong? Tell me in a few words.' });
      const ar = /[\u0600-\u06FF]/.test(what);
      const limited = await limits(req, 'design-break', body.visitor, [
        { per: 'minute', limit: 4, message: ar ? 'استنى دقيقة، لسه بصلّح اللي فات!' : 'One sec, I’m still fixing the last one!' },
        { per: 'day', limit: 6, message: ar ? 'كسّرت كفاية النهارده! تعالى بكرة.' : 'You’ve broken enough things for today! Come back tomorrow.' },
        { per: 'day', limit: 30, whose: 'network', message: ar ? 'كسّرتوا كفاية النهارده! تعالى بكرة.' : 'Your network has broken enough things for today! Come back tomorrow.' },
        { per: 'day', limit: 5000, whose: 'everyone', message: ar ? 'تعبت من التصليح النهارده! تعالى بكرة.' : 'I’ve fixed so much today I need a nap! Come back tomorrow.' },
      ]);
      if (limited) return limited;
      return json(200, await breakStep(workflow, body.stepId, what));
    }

    return json(400, { error: 'bad_action' });
  } catch (err) {
    console.error('Design error:', err.message);
    return json(502, { error: 'upstream', message: 'I’m out of chalk for a second. Please try again in a moment.' });
  }
}

export function OPTIONS() {
  return preflight();
}
