// Builds the automation studio's library of ready-made designs: the site shows them for its
// example buttons, and as a fallback when the AI is down or a visitor has used up their limit.
// Usage: GROQ_API_KEY=... node scripts/build-library.mjs <out.json> [--only id1,id2] [--gap 45]
// Runs one design at a time (the free Groq tier fits about one a minute). Re-running with
// --only rebuilds just those entries and keeps the rest of <out.json>.

import { readFile, writeFile } from 'node:fs/promises';
import { design } from '../api/design.js';

const [out, ...args] = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : d;
};
const only = opt('only', '') ? new Set(opt('only').split(',')) : null;
const gap = Number(opt('gap', 45)) * 1000;
const tasks = JSON.parse(await readFile(new URL('./library-tasks.json', import.meta.url), 'utf8')).filter((t) => !only || only.has(t.id));
let lib = [];
try {
  lib = JSON.parse(await readFile(out, 'utf8'));
} catch {
  /* new file */
}
for (const [i, t] of tasks.entries()) {
  if (i) await new Promise((r) => setTimeout(r, gap));
  try {
    const r = await design(t.task);
    if (!r.workflow) throw new Error(r.refusal || JSON.stringify(r.meta?.errors || r.meta));
    const entry = { id: t.id, label: t.label, keywords: t.keywords, task: t.task, workflow: r.workflow };
    lib = lib.filter((e) => e.id !== t.id).concat(entry);
    await writeFile(out, JSON.stringify(lib, null, 1));
    console.log(`✓ ${t.id.padEnd(22)} ${(r.meta.ms / 1000).toFixed(1)}s ${r.workflow.nodes.length} steps  ${r.workflow.title}`);
  } catch (err) {
    console.log(`✗ ${t.id.padEnd(22)} ${err.message.slice(0, 160)}`);
  }
}
console.log(`${lib.length} designs in ${out}`);
