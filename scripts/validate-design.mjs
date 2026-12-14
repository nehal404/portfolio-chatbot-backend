// Checks hand-made (or agent-made) designs the same way /api/design checks the model's.
// Usage: node scripts/validate-design.mjs file1.json [file2.json …]
// Each file holds one raw design object in the model's output shape (see DESIGN_SCHEMA in
// api/design.js). Prints OK, or the problems to fix.
import { readFile } from 'node:fs/promises';
import { normalise, check } from '../api/design.js';

let bad = 0;
for (const f of process.argv.slice(2)) {
  try {
    const raw = JSON.parse(await readFile(f, 'utf8'));
    const problems = [];
    for (const k of ['ok', 'language', 'title', 'summary', 'nodes', 'edges', 'run', 'roi', 'notes', 'humanSteps', 'assumptions']) if (!(k in raw)) problems.push(`missing "${k}"`);
    const wf = normalise(raw);
    problems.push(...check(wf));
    if (wf.nodes.length > raw.nodes.length) problems.push('a decision had only one way out (the code added a person step; give it two branches yourself)');
    if (raw.run.join() !== wf.run.join()) problems.push(`run was not a real path from the trigger to an end step (code replaced it with ${wf.run.join(' → ')})`);
    for (const n of raw.nodes) {
      if ((n.label || '').length > 22) problems.push(`label too long (${n.label.length}>22): "${n.label}"`);
      for (const r of n.sample?.rows || []) if (/@|\+?\d[\d\s().-]{7,}\d|https?:/.test(r.v)) problems.push(`sample has an email/phone/link: "${r.v}"`);
    }
    if (problems.length) {
      bad++;
      console.log(`✗ ${f}\n  - ${problems.join('\n  - ')}`);
    } else console.log(`✓ ${f}  (${wf.nodes.length} steps: ${wf.run.map((id) => wf.nodes.find((n) => n.id === id).label).join(' → ')})`);
  } catch (err) {
    bad++;
    console.log(`✗ ${f}: ${err.message}`);
  }
}
process.exitCode = bad ? 1 : 0;
