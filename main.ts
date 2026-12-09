// Lantern Radar v3: a token-radar-01 entry (Node 22, standard library only, no network).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), fits the value model and
// the token-odds model on the snapshot's own token record, tests every term out of sample, scores
// every protocol that records no token and is not an exchange, gives each a costed farm plan, and
// writes:
//   /output/board.json     the ranked board (the gate's rows plus every figure behind them)
//   /output/data.js        the dashboard's data, read by dashboard/index.html as ../data.js
//   /output/dashboard/     the page (copied from this repository)
//   /output/screenshots/   its three screenshots (copied)
//   /output/dossier.json   what the judge reads, written last by vendor/makefun-board.ts
// Outside the grader's container, MAKEFUN_OUTPUT_DIR (or --output) stands in for /output:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, MODEL_VERSION, radarData } from './lib/board.ts';
import { parseSnapshot, Universe } from './lib/universe.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`lantern radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const universe = new Universe(parseSnapshot(readFileSync(inputFile, 'utf8')));
const { board, models, scored } = buildBoard(universe);
const issue = boardIssue(board, universe);
if (issue !== null) {
  process.stderr.write(`lantern radar: the board would fail the gate: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model: MODEL_VERSION, as_of: universe.snap.as_of, rows: board })}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(radarData(universe, board, models, scored))};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}
const pages = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`lantern radar: screenshots/ holds ${shots.length} images; the gate needs 3 or 4\n`);
  process.exit(1);
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const verdicts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
for (const r of board) verdicts[r.farm.verdict]++;
const vs = models.value.selection.score;
const os = models.odds.selection.score;
process.stdout.write(
  `lantern radar: ${universe.snap.protocols.length} protocols -> ${board.length} ranked, ${universe.ledger.counts.trades} trading, ${universe.ledger.counts.unpriced} token without price, ${universe.ledger.counts.exchange} exchanges\n` +
    `lantern radar: value terms ${models.value.terms.join('+')} (LOO x${vs.loo_median.toFixed(2)}, walk-forward x${vs.wf_median.toFixed(2)}; flat multiple x${models.value.flat.loo_median.toFixed(2)}, x${models.value.flat.wf_median.toFixed(2)}); odds terms ${models.odds.terms.join('+')} (Brier ten-fold ${os.tenfold_brier.toFixed(3)}, AUC ${os.tenfold_auc.toFixed(3)}; walk-forward ${os.wf_brier.toFixed(3)}, AUC ${os.wf_auc.toFixed(3)}; base ${os.base_brier.toFixed(3)}, ${os.wf_base_brier.toFixed(3)})\n` +
    `lantern radar: plans FARM ${verdicts.FARM}, MARGINAL ${verdicts.MARGINAL}, SKIP ${verdicts.SKIP}; wrote ${pages.length} page files, ${shots.length} screenshots, board.json, data.js, dossier.json to ${out}\n`,
);
