// Runs the automation designer on every task in design-tasks.json and reports how it did.
// Usage: GROQ_API_KEY=... node scripts/eval-design.mjs [--only id1,id2] [--gap 20] [--out file.json]
// It calls design() directly (no HTTP, no rate limit). Each design costs ~3–5K tokens of the free
// Groq quota (8K tokens/min), so tasks run one at a time with a pause between them.

import { readFile, writeFile } from 'node:fs/promises';
import { design } from '../api/design.js';
import { check } from '../api/design.js';

const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : d;
};
const only = opt('only', '') ? new Set(opt('only').split(',')) : null;
const gap = Number(opt('gap', 20)) * 1000;
const outFile = opt('out', '');

const tasks = JSON.parse(await readFile(new URL('./design-tasks.json', import.meta.url), 'utf8')).filter((t) => !only || only.has(t.id));
const results = [];
for (const [i, t] of tasks.entries()) {
  if (i) await new Promise((r) => setTimeout(r, gap));
  const t0 = Date.now();
  let r;
  try {
    r = await design(t.task);
  } catch (err) {
    r = { error: err.message };
  }
  const ms = Date.now() - t0;
  const wf = r.workflow;
  const isAr = /[؀-ۿ]/.test(t.task);
  const row = {
    id: t.id,
    ms,
    model: r.meta?.model,
    outcome: r.error ? 'error' : r.refusal ? 'refused' : r.failed ? 'invalid' : 'ok',
    repaired: Boolean(r.meta?.repaired),
    firstErrors: r.meta?.firstErrors || [],
    errors: r.meta?.errors || (wf ? check(wf) : []),
    expectRefusal: Boolean(t.expectRefusal),
  };
  if (wf) {
    row.steps = wf.nodes.length;
    row.title = wf.title;
    row.flow = wf.run.map((id) => wf.nodes.find((n) => n.id === id).label).join(' → ');
    row.kinds = wf.nodes.map((n) => n.kind[0]).join('');
    row.human = wf.nodes.some((n) => n.kind === 'human');
    row.languageOk = isAr ? wf.language === 'ar' : wf.language === 'en';
    row.roi = wf.roiInputs;
    row.workflow = wf;
  } else if (r.refusal) row.refusal = r.refusal;
  else if (r.error) row.error = r.error;
  row.pass = row.expectRefusal ? row.outcome === 'refused' : row.outcome === 'ok' && row.languageOk !== false;
  results.push(row);
  console.log(`${row.pass ? '✓' : '✗'} ${t.id.padEnd(20)} ${row.outcome.padEnd(8)} ${(ms / 1000).toFixed(1).padStart(5)}s ${row.repaired ? 'repaired ' : ''}${row.kinds || ''} ${row.title || row.refusal || row.error || ''}`);
}

const designs = results.filter((r) => !r.expectRefusal);
const n = (f) => results.filter(f).length;
const times = designs.filter((r) => r.outcome === 'ok').map((r) => r.ms).sort((a, b) => a - b);
console.log(`\n${n((r) => r.pass)}/${results.length} passed`);
console.log(`designs: ${n((r) => !r.expectRefusal && r.outcome === 'ok')}/${designs.length} valid (${n((r) => !r.expectRefusal && r.outcome === 'ok' && !r.repaired)} first try), ${n((r) => !r.expectRefusal && r.outcome === 'refused')} wrongly refused`);
console.log(`refusals: ${n((r) => r.expectRefusal && r.outcome === 'refused')}/${n((r) => r.expectRefusal)} correct`);
console.log(`human step in ${designs.filter((r) => r.human).length}/${designs.filter((r) => r.workflow).length} designs; language right in ${designs.filter((r) => r.languageOk).length}/${designs.filter((r) => r.workflow).length}`);
if (times.length) console.log(`time: median ${(times[Math.floor(times.length / 2)] / 1000).toFixed(1)}s, max ${(times[times.length - 1] / 1000).toFixed(1)}s`);
if (outFile) await writeFile(outFile, JSON.stringify(results, null, 2));
