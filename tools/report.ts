// Prints both models' selection path, term tables and out-of-sample scores (a development aid).
import { readFileSync } from 'node:fs';
import { parseSnapshot, Universe } from '../lib/universe.ts';
import { fitModels } from '../lib/models.ts';
const t0 = Date.now();
const u = new Universe(parseSnapshot(readFileSync(process.argv[2] ?? 'input/snapshot.json', 'utf8')));
const m = fitModels(u);
console.log('ledger', u.ledger.counts, 'families w/ mcap', m.value.samples.length, 'odds pop', m.odds.samples.length, (Date.now() - t0) + 'ms');
console.log('VALUE terms', m.value.terms, m.value.selection.score);
for (const r of m.value.selection.table) console.log(' ', r.id.padEnd(10), r.kept ? 'KEEP' : '    ', 'loo', r.loo.toFixed(3), 'wf', r.wf.toFixed(3), '|', r.verdict);
console.log('offsets', m.value.offsets, 'coverage', m.value.coverage);
console.log('ODDS terms', m.odds.terms, m.odds.selection.score);
for (const r of m.odds.selection.table) console.log(' ', r.id.padEnd(10), r.kept ? 'KEEP' : '    ', 'loo', r.loo.toFixed(4), 'wf', r.wf.toFixed(4), '|', r.verdict);
console.log('calibration', m.odds.calibration);
