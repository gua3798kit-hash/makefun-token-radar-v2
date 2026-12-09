// The radar's two models, each fitted on the snapshot's own record and kept only where it predicts
// what it did not see.
//
//   value model   ln(market cap) of a token family = w . x(subject), a Huber regression fitted on
//                 every token family with a market cap above zero (exchanges left out)
//   odds model    P(the record carries a token) = logistic(v . z(subject)), fitted on every peer the
//                 board could hold (no exchange, no bridge or staking category): the share of peers
//                 like it, by years listed, size, growth and category, whose record carries a token
//
// Each candidate term is tested out of sample twice: left out (leave-one-out for the value model, ten
// folds for the odds model) and walk-forward (refit on the protocols DefiLlama listed earlier,
// predict the next ones). A term joins only when it lowers the error in both, and stays only while
// dropping it would raise both; every other term, a placebo of pure noise among them, is reported as
// tested, not kept.

import { auc, dot, huber, lad, logistic, mean, median, prob, quantile, round, type Mat, type Vec } from './stats.ts';
import { isBoardLike, recordsToken, SECTORS, type Family, type Protocol, type Subject, Universe } from './universe.ts';

export interface Term {
  id: string;
  label: string;
  why: string;
  cols: (s: Subject, u: Ctx) => number[];
}

/** Snapshot-wide figures a term may read. */
export interface Ctx {
  catTotal: Map<string, number>;
  vcats: string[]; // categories with 3+ priced token families: the value model's category columns
  ocats: string[]; // categories with 6+ peers: the odds model's category columns
  ochains: string[]; // chains with 10+ peers: the odds model's chain ecosystem columns
}

const clip = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const lnTvl = (s: Subject): number => Math.log(s.tvl) - 18;
const sectorCols = (s: Subject): number[] => SECTORS.slice(0, 5).map((k) => (s.sector === k ? 1 : 0));
/** Pure noise, the same on every run: FNV-1a of the slug, scaled to -0.5..0.5. */
function noise(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) h = Math.imul(h ^ slug.charCodeAt(i), 16777619) >>> 0;
  return h / 4294967296 - 0.5;
}

const TERMS: Record<string, Term> = {
  tvl: { id: 'tvl', label: 'TVL (log)', why: 'size: what the market prices first', cols: (s) => [lnTvl(s)] },
  growth: { id: 'growth', label: '7-day TVL growth', why: 'momentum, clipped to -50%..+100%', cols: (s) => [clip(s.change ?? 0, -50, 100) / 100] },
  age: { id: 'age', label: 'Years listed, no token', why: 'linear years without a token (capped at 6y; undated floored at first dated day)', cols: (s) => [Math.min(6, s.age / 365) - 1] },
  unlisted: { id: 'unlisted', label: 'No listing date', why: 'DefiLlama gives no start day (tracked before dated listings)', cols: (s) => [s.dated ? 0 : 1] },
  chains: { id: 'chains', label: 'Chain count (log)', why: 'reach across chains', cols: (s) => [Math.log(s.chains)] },
  sector: { id: 'sector', label: 'Sector (6 groups)', why: 'trade, lend, vault, RWA, wrapper, other', cols: sectorCols },
  vcat: { id: 'vcat', label: 'Category, shrunk', why: 'one effect per category with 3+ priced families, pulled toward zero', cols: (s, u) => u.vcats.map((c) => (s.category === c ? 1 : 0)) },
  ocat: { id: 'ocat', label: 'Category, shrunk', why: 'one effect per category with 6+ peers, pulled toward the base rate', cols: (s, u) => u.ocats.map((c) => (s.category === c ? 1 : 0)) },
  ochain: { id: 'ochain', label: 'Chain ecosystem, shrunk', why: 'normalized presence on chains with 10+ peers, pulled toward the base rate', cols: (s, u) => u.ochains.map((c) => (s.chainsList.includes(c) ? 1 / Math.sqrt(s.chains) : 0)) },
  catrank: { id: 'catrank', label: 'TVL rank in category', why: 'leader or follower among its peers', cols: (s) => [s.catRank - 0.5] },
  tvl2: { id: 'tvl2', label: 'TVL curvature', why: 'lets value bend at the ends of the size range', cols: (s) => [lnTvl(s) ** 2 / 4] },
  catshare: { id: 'catshare', label: 'Share of category TVL (log)', why: 'its TVL over its whole category', cols: (s, u) => [Math.log(s.tvl / (u.catTotal.get(s.category ?? '(none)') ?? s.tvl))] },
  placebo: { id: 'placebo', label: 'Placebo: noise from the slug', why: 'a column of pure noise; a fair test must reject it', cols: (s) => [noise(s.slug)] },
};

export const VALUE_CANDIDATES = ['tvl', 'vcat', 'growth', 'age', 'unlisted', 'chains', 'sector', 'catrank', 'catshare', 'tvl2', 'placebo'];
export const ODDS_CANDIDATES = ['age', 'ocat', 'ochain', 'tvl', 'growth', 'unlisted', 'chains', 'sector', 'placebo'];
/** Ridge penalties: every term's columns get the model's base penalty; category and chain dummies
 *  get stronger shrinkage so small groups stay pulled toward the global curve. */
export const PENALTY = { value: { base: 1, vcat: 20 }, odds: { base: 2, ocat: 3, ochain: 4 } } as const;

export function termInfo(id: string): { id: string; label: string; why: string } {
  const t = TERMS[id]!;
  return { id: t.id, label: t.label, why: t.why };
}

/** A label for each design column: the intercept, then each term's columns. */
export function columnNames(terms: string[], u: Ctx): string[] {
  const out = ['base'];
  for (const t of terms) {
    if (t === 'sector') out.push(...SECTORS.slice(0, 5).map((k) => `sector:${k}`));
    else if (t === 'vcat') out.push(...u.vcats.map((c) => `vcat:${c}`));
    else if (t === 'ocat') out.push(...u.ocats.map((c) => `ocat:${c}`));
    else if (t === 'ochain') out.push(...u.ochains.map((c) => `ochain:${c}`));
    else out.push(t);
  }
  return out;
}

export function design(terms: string[], s: Subject, u: Ctx): number[] {
  const x = [1];
  for (const t of terms) x.push(...TERMS[t]!.cols(s, u));
  return x;
}

/** Each design column's penalty, from its term: the intercept's is 0. */
export function penalties(terms: string[], u: Ctx, model: 'value' | 'odds'): Vec {
  const P = PENALTY[model] as Record<string, number>;
  return columnNames(terms, u).map((c) => (c === 'base' ? 0 : P[c.split(':')[0]!] ?? P.base!));
}

// ---------------------------------------------------------------- generic out-of-sample machinery

export interface Sample {
  subject: Subject;
  y: number;
}

type Fitter = (X: Mat, y: Vec) => Vec;
type Predictor = (w: Vec, x: Vec) => number;

/** Walk-forward order: undated listings first (the oldest), then by listing day, then slug. */
function forwardOrder(samples: Sample[]): number[] {
  return samples.map((_, i) => i).sort((a, b) => samples[a]!.subject.listedOrder - samples[b]!.subject.listedOrder || (samples[a]!.subject.slug < samples[b]!.subject.slug ? -1 : 1));
}

export interface OutOfSample {
  left: Vec; // each sample predicted with itself left out (alone, or with its fold)
  wfIndex: number[]; // samples predicted walk-forward, in order
  wf: Vec; // their predictions
  wfBase: Vec; // the training fold's mean y, the no-model baseline
  kfold: Vec; // 5-fold prediction for each sample (value model only; else empty)
  split: { index: number[]; pred: Vec; base: Vec }; // trained on the older half, tested on the newer
}

interface Plan {
  folds: number; // 0: leave-one-out; k: k folds, sample i in fold i % k
  wfStart: number;
  wfStep: number;
  five: boolean; // also score five folds
  warm?: (w: Vec) => Fitter;
}

function crossPredict(samples: Sample[], X: Mat, fit: Fitter, predict: Predictor, plan: Plan): OutOfSample {
  const y = samples.map((s) => s.y);
  const n = samples.length;
  const full = fit(X, y);
  const quick = plan.warm ? plan.warm(full) : fit;
  const foldPredict = (k: number): Vec => {
    const out: Vec = new Array<number>(n).fill(0);
    for (let f = 0; f < k; f++) {
      const tr = samples.map((_, i) => i).filter((i) => i % k !== f);
      const w = quick(tr.map((i) => X[i]!), tr.map((i) => y[i]!));
      for (let i = f; i < n; i += k) out[i] = predict(w, X[i]!);
    }
    return out;
  };
  let left: Vec;
  if (plan.folds === 0) {
    left = [];
    for (let i = 0; i < n; i++) {
      const Xi: Mat = [];
      const yi: Vec = [];
      for (let j = 0; j < n; j++) if (j !== i) (Xi.push(X[j]!), yi.push(y[j]!));
      left.push(predict(quick(Xi, yi), X[i]!));
    }
  } else left = foldPredict(plan.folds);
  const order = forwardOrder(samples);
  const wfIndex: number[] = [];
  const wf: Vec = [];
  const wfBase: Vec = [];
  for (let t = Math.floor(n * plan.wfStart); t < n; t += plan.wfStep) {
    const train = order.slice(0, t);
    const w = fit(train.map((j) => X[j]!), train.map((j) => y[j]!));
    const base = mean(train.map((j) => y[j]!));
    for (const j of order.slice(t, t + plan.wfStep)) (wfIndex.push(j), wf.push(predict(w, X[j]!)), wfBase.push(base));
  }
  const kfold = plan.five ? foldPredict(5) : [];
  const half = Math.floor(n / 2);
  const old = order.slice(0, half);
  const recent = order.slice(half);
  const ws = fit(old.map((j) => X[j]!), old.map((j) => y[j]!));
  const sb = mean(old.map((j) => y[j]!));
  const split = { index: recent, pred: recent.map((j) => predict(ws, X[j]!)), base: recent.map(() => sb) };
  return { left, wfIndex, wf, wfBase, kfold, split };
}

// ---------------------------------------------------------------- the value model

/** Huber's knee, in ln dollars: misses within a factor of e count squared, wider ones linearly. */
export const HUBER_DELTA = 1;
const valueFitter = (pen: Vec): Fitter => (X, y) => huber(X, y, pen, HUBER_DELTA, 15);
const ladFitter = (pen: Vec): Fitter => (X, y) => lad(X, y, pen, 15);
const linear: Predictor = (w, x) => dot(w, x);
const VALUE_PLAN: Plan = { folds: 0, wfStart: 0.4, wfStep: 1, five: true };

export interface ValueScore {
  loo_median: number; // exp(median |ln error|): the typical miss, as a factor
  loo_mean: number; // exp(mean |ln error|)
  loo_rmse10: number; // RMSE in log10 dollars
  wf_median: number;
  wf_mean: number;
  kfold_median: number;
  split_median: number;
}

function valueScore(samples: Sample[], o: OutOfSample): ValueScore {
  const e = (pred: Vec, idx: number[]) => pred.map((p, k) => Math.abs(p - samples[idx[k]!]!.y));
  const all = samples.map((_, i) => i);
  const L = e(o.left, all);
  const W = e(o.wf, o.wfIndex);
  return {
    loo_median: Math.exp(median(L)),
    loo_mean: Math.exp(mean(L)),
    loo_rmse10: Math.sqrt(mean(L.map((v) => v * v))) / Math.LN10,
    wf_median: Math.exp(median(W)),
    wf_mean: Math.exp(mean(W)),
    kfold_median: o.kfold.length ? Math.exp(median(e(o.kfold, all))) : 0,
    split_median: Math.exp(median(e(o.split.pred, o.split.index))),
  };
}

// ---------------------------------------------------------------- the odds model

const oddsFitter = (pen: Vec): Fitter => (X, y) => logistic(X, y, pen);
const oddsWarm = (pen: Vec) => (w0: Vec): Fitter => (X, y) => logistic(X, y, pen, w0, 6);

export interface OddsScore {
  tenfold_brier: number;
  tenfold_auc: number;
  wf_brier: number;
  wf_auc: number;
  wf_base_brier: number; // the walk-forward fold's own token rate, no model
  base_brier: number; // the whole population's token rate, no model
  split_brier: number;
  split_base_brier: number;
}

function oddsScore(samples: Sample[], o: OutOfSample): OddsScore {
  const b = (pred: Vec, idx: number[]) => mean(pred.map((p, k) => (p - samples[idx[k]!]!.y) ** 2));
  const all = samples.map((_, i) => i);
  const rate = mean(samples.map((s) => s.y));
  return {
    tenfold_brier: b(o.left, all),
    tenfold_auc: auc(o.left, samples.map((s) => s.y)),
    wf_brier: b(o.wf, o.wfIndex),
    wf_auc: auc(o.wf, o.wfIndex.map((i) => samples[i]!.y)),
    wf_base_brier: b(o.wfBase, o.wfIndex),
    base_brier: rate * (1 - rate),
    split_brier: b(o.split.pred, o.split.index),
    split_base_brier: b(o.split.base, o.split.index),
  };
}

// ---------------------------------------------------------------- term selection

export interface TermRow {
  id: string;
  label: string;
  why: string;
  kept: boolean;
  step: number | null; // the forward step that added it, or null
  loo: number; // the model's left-out error with this term toggled (dropped if kept, added if not)
  wf: number;
  final_loo: number;
  final_wf: number;
  verdict: string;
  score: unknown; // every out-of-sample figure of the toggled model
}

interface Selection<S> {
  terms: string[];
  path: { add: string | null; drop?: string; score: S }[]; // the intercept alone, then each term as it was added or dropped
  table: TermRow[];
  score: S;
  oos: OutOfSample;
}

/**
 * Forward selection from a spine: the spine (the size curve for value, the clock for the odds) must
 * first beat the intercept alone in both tests, and stays. Then try each remaining term; among those
 * that lower both the left-out and the walk-forward error, add the one with the lowest left-out
 * error; stop when none lowers both. Then every candidate is toggled against the final model for the
 * table.
 */
function select<S>(spine: string, candidates: string[], evaluate: (terms: string[]) => { oos: OutOfSample; score: S }, loo: (s: S) => number, wf: (s: S) => number): Selection<S> {
  const cache = new Map<string, { oos: OutOfSample; score: S }>();
  const ev = (t: string[]) => {
    const k = [...t].sort().join('+');
    if (!cache.has(k)) cache.set(k, evaluate(t));
    return cache.get(k)!;
  };
  const none = ev([]);
  let terms: string[] = [spine];
  let cur = ev(terms);
  if (!(loo(cur.score) < loo(none.score) && wf(cur.score) < wf(none.score))) throw new Error(`the spine ${spine} does not beat the intercept in both tests`);
  const path: { add: string | null; drop?: string; score: S }[] = [{ add: null, score: none.score }, { add: spine, score: cur.score }];
  const dropped = new Set<string>(); // a term dropped on the way back is not tried again
  for (;;) {
    let best: { t: string; r: { oos: OutOfSample; score: S } } | null = null;
    for (const t of candidates) {
      if (terms.includes(t) || dropped.has(t)) continue;
      const r = ev([...terms, t]);
      if (loo(r.score) < loo(cur.score) * 0.995 && wf(r.score) < wf(cur.score) * 0.995) {
        if (best === null || loo(r.score) < loo(best.r.score)) best = { t, r };
      }
    }
    if (best === null) break;
    terms = [...terms, best.t];
    cur = best.r;
    path.push({ add: best.t, score: cur.score });
    // Then the same test backwards: a kept term must still lower both errors by at least 0.5%
    // against the model without it. One that no longer does is dropped.
    for (;;) {
      let drop: { t: string; r: { oos: OutOfSample; score: S } } | null = null;
      for (const t of terms) {
        if (t === spine) continue;
        const r = ev(terms.filter((x) => x !== t));
        const earns = loo(cur.score) < loo(r.score) * 0.995 && wf(cur.score) < wf(r.score) * 0.995;
        if (!earns && (drop === null || loo(r.score) < loo(drop.r.score))) drop = { t, r };
      }
      if (drop === null) break;
      terms = terms.filter((x) => x !== drop!.t);
      cur = drop.r;
      dropped.add(drop.t);
      path.push({ add: null, drop: drop.t, score: cur.score });
    }
  }
  const allCands = [spine, ...candidates.filter((t) => t !== spine)];
  const table: TermRow[] = allCands.map((id) => {
    const kept = terms.includes(id);
    const other = ev(kept ? terms.filter((t) => t !== id) : [...terms, id]);
    const lo = loo(other.score);
    const w = wf(other.score);
    const fl = loo(cur.score);
    const fw = wf(cur.score);
    const verdict = id === spine
      ? 'the spine: beats the intercept in both tests, and stays'
      : kept
      ? 'kept: dropping it raises both errors'
      : dropped.has(id)
        ? 'added, then dropped: the model did better without it in one test'
        : lo < fl && w >= fw
          ? 'tested, not kept: helps left-out, hurts walk-forward'
          : lo >= fl && w < fw
            ? 'tested, not kept: helps walk-forward, hurts left-out'
            : 'tested, not kept: raises both errors';
    return { ...termInfo(id), kept, step: kept ? terms.indexOf(id) + 1 : null, loo: lo, wf: w, final_loo: fl, final_wf: fw, verdict, score: other.score };
  });
  return { terms, path, table, score: cur.score, oos: cur.oos };
}

// ---------------------------------------------------------------- fitting both models

export interface AgeBand {
  band: string;
  lo: number; // years
  hi: number;
  peers: number;
  tokens: number; // peers in the band whose record carries a token
  odds: number; // the model's mean odds over them, ten-fold (each scored by a fit that left it out)
}

export interface Models {
  ctx: Ctx;
  boot?: { n: number; se_value: Vec; se_odds: Vec; sign_value: Vec; sign_odds: Vec };
  value: {
    terms: string[];
    pen: Vec;
    weights: Vec;
    samples: Sample[];
    families: Family[];
    selection: Selection<ValueScore>;
    lad: ValueScore; // the same terms fitted to the median instead (v2's loss), for comparison
    offsets: { p10: number; p25: number; p75: number; p90: number };
    coverage: { loo50: number; loo80: number; wf50: number; wf80: number; n_loo: number; n_wf: number; within3: number; wf_within3: number };
    flat: ValueScore; // the no-model baseline: one market-cap-to-TVL multiple for every token
    looPred: Vec; // each family's leave-one-out prediction, ln $
  };
  odds: {
    terms: string[];
    pen: Vec;
    weights: Vec;
    samples: Sample[];
    selection: Selection<OddsScore>;
    calibration: { lo: number; hi: number; n: number; predicted: number; actual: number }[];
    ages: AgeBand[];
  };
}

export function fitModels(u: Universe): Models {
  const snap = u.snap;
  const catTotal = new Map<string, number>();
  for (const p of snap.protocols) catTotal.set(p.category ?? '(none)', (catTotal.get(p.category ?? '(none)') ?? 0) + p.tvl_usd);
  const families = u.families.filter((f) => f.mcap > 0);
  const oPop = snap.protocols.filter(isBoardLike);
  const countCats = (cats: (string | null)[], min: number) => {
    const n = new Map<string, number>();
    for (const c of cats) if (c !== null) n.set(c, (n.get(c) ?? 0) + 1);
    return [...n].filter(([, k]) => k >= min).map(([c]) => c).sort();
  };
  const chCnt = new Map<string, number>();
  for (const p of oPop) for (const c of p.chains) chCnt.set(c, (chCnt.get(c) ?? 0) + 1);
  const ochains = [...chCnt].filter(([, k]) => k >= 10).map(([c]) => c).sort();
  const ctx: Ctx = { catTotal, vcats: countCats(families.map((f) => f.subject.category), 3), ocats: countCats(oPop.map((p) => p.category), 6), ochains };

  // Value: every non-exchange token family with a market cap above zero.
  const vSamples: Sample[] = families.map((f) => ({ subject: f.subject, y: Math.log(f.mcap) }));
  const vEvalWith = (fitterOf: (pen: Vec) => Fitter) => (terms: string[]) => {
    const X = vSamples.map((s) => design(terms, s.subject, ctx));
    const oos = crossPredict(vSamples, X, fitterOf(penalties(terms, ctx, 'value')), linear, VALUE_PLAN);
    return { oos, score: valueScore(vSamples, oos) };
  };
  const vSel = select('tvl', VALUE_CANDIDATES.filter((t) => t !== 'tvl'), vEvalWith(valueFitter), (s) => s.loo_median, (s) => s.wf_median); // the typical miss, as the page shows it
  const vPen = penalties(vSel.terms, ctx, 'value');
  const vX = vSamples.map((s) => design(vSel.terms, s.subject, ctx));
  const vW = valueFitter(vPen)(vX, vSamples.map((s) => s.y));
  const ladScore = vEvalWith(ladFitter)(vSel.terms).score;

  // Conformal ranges: the signed leave-one-out residuals give the offsets; coverage is measured on
  // residuals the offsets did not include (each left out in turn, and walk-forward from the past).
  const res = vSamples.map((s, i) => s.y - vSel.oos.left[i]!);
  const offsets = { p10: quantile(res, 0.1), p25: quantile(res, 0.25), p75: quantile(res, 0.75), p90: quantile(res, 0.9) };
  let in50 = 0;
  let in80 = 0;
  for (let i = 0; i < res.length; i++) {
    const others = res.filter((_, j) => j !== i);
    const r = res[i]!;
    if (r >= quantile(others, 0.25) && r <= quantile(others, 0.75)) in50++;
    if (r >= quantile(others, 0.1) && r <= quantile(others, 0.9)) in80++;
  }
  const wfRes = vSel.oos.wf.map((p, k) => vSamples[vSel.oos.wfIndex[k]!]!.y - p);
  let w50 = 0;
  let w80 = 0;
  let nw = 0;
  for (let k = 20; k < wfRes.length; k++) {
    const past = wfRes.slice(0, k);
    const r = wfRes[k]!;
    nw++;
    if (r >= quantile(past, 0.25) && r <= quantile(past, 0.75)) w50++;
    if (r >= quantile(past, 0.1) && r <= quantile(past, 0.9)) w80++;
  }
  const ln3 = Math.log(3);
  const coverage = {
    loo50: in50 / res.length,
    loo80: in80 / res.length,
    wf50: w50 / nw,
    wf80: w80 / nw,
    n_loo: res.length,
    n_wf: nw,
    within3: res.filter((r) => Math.abs(r) <= ln3).length / res.length,
    wf_within3: wfRes.filter((r) => Math.abs(r) <= ln3).length / wfRes.length,
  };

  // The baseline every term must beat: one flat market-cap-to-TVL multiple (its median), refitted
  // on each training fold exactly as the model is.
  const flatFit: Fitter = (X, y) => [median(y.map((v, i) => v - X[i]![1]!))];
  const flatX = vSamples.map((s) => [1, Math.log(s.subject.tvl)]);
  const flat = valueScore(vSamples, crossPredict(vSamples, flatX, flatFit, (w, x) => w[0]! + x[1]!, VALUE_PLAN));

  // Odds: every peer the board could hold; the label is whether its record carries a token.
  const oSamples: Sample[] = oPop.map((p) => ({ subject: u.subject(p), y: recordsToken(p) ? 1 : 0 }));
  const oEval = (terms: string[]) => {
    const X = oSamples.map((s) => design(terms, s.subject, ctx));
    const pen = penalties(terms, ctx, 'odds');
    const oos = crossPredict(oSamples, X, oddsFitter(pen), prob, { folds: 10, wfStart: 0.5, wfStep: 10, five: false, warm: oddsWarm(pen) });
    return { oos, score: oddsScore(oSamples, oos) };
  };
  const oSel = select('age', ODDS_CANDIDATES.filter((t) => t !== 'age'), oEval, (s) => s.tenfold_brier, (s) => s.wf_brier);
  const oPen = penalties(oSel.terms, ctx, 'odds');
  const oX = oSamples.map((s) => design(oSel.terms, s.subject, ctx));
  const oW = oddsFitter(oPen)(oX, oSamples.map((s) => s.y));

  const calibration: Models['odds']['calibration'] = [];
  for (const [lo, hi] of [[0, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.0001]] as const) {
    const idx = oSel.oos.left.map((p, i) => [p, i] as const).filter(([p]) => p >= lo && p < hi);
    calibration.push({ lo, hi: Math.min(1, hi), n: idx.length, predicted: round(mean(idx.map(([p]) => p)), 3), actual: round(mean(idx.map(([, i]) => oSamples[i]!.y)), 3) });
  }
  // The record behind the odds, by years listed: how many peers record a token, and what the model
  // said of them when each was left out.
  const ages: AgeBand[] = [];
  for (const [band, lo, hi] of [['under 6 months', 0, 0.5], ['6-12 months', 0.5, 1], ['1-2 years', 1, 2], ['2-3 years', 2, 3], ['3-4 years', 3, 4], ['4+ years or undated', 4, 99]] as const) {
    const g = oSamples.map((s, i) => [s, i] as const).filter(([s]) => s.subject.age / 365 >= lo && s.subject.age / 365 < hi);
    ages.push({ band, lo, hi, peers: g.length, tokens: g.filter(([s]) => s.y === 1).length, odds: round(mean(g.map(([, i]) => oSel.oos.left[i]!)), 4) });
  }

  return {
    ctx,
    value: { terms: vSel.terms, pen: vPen, weights: vW, samples: vSamples, families, selection: vSel, lad: ladScore, offsets, coverage, flat, looPred: vSel.oos.left },
    odds: { terms: oSel.terms, pen: oPen, weights: oW, samples: oSamples, selection: oSel, calibration, ages },
  };
}

/** A seeded generator (mulberry32): the bootstrap draws the same samples on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bootstrap refits: both models refitted on `n` resamples (drawn with replacement, seeded) with the
 * kept terms. Gives each weight a standard error and lets the board show a rank range.
 */
export function bootstrap(m: Models, n: number): { value: Vec[]; odds: Vec[]; se_value: Vec; se_odds: Vec } {
  const r = rng(20261114);
  const draw = (samples: Sample[], terms: string[]) => {
    const idx = samples.map(() => Math.floor(r() * samples.length));
    return { X: idx.map((i) => design(terms, samples[i]!.subject, m.ctx)), y: idx.map((i) => samples[i]!.y) };
  };
  const value: Vec[] = [];
  const odds: Vec[] = [];
  for (let b = 0; b < n; b++) {
    const v = draw(m.value.samples, m.value.terms);
    value.push(valueFitter(m.value.pen)(v.X, v.y));
    const o = draw(m.odds.samples, m.odds.terms);
    odds.push(logistic(o.X, o.y, m.odds.pen, m.odds.weights, 8));
  }
  const se = (reps: Vec[]) => reps[0]!.map((_, j) => Math.sqrt(mean(reps.map((w) => (w[j]! - mean(reps.map((z) => z[j]!))) ** 2))));
  return { value, odds, se_value: se(value), se_odds: se(odds) };
}

/** One subject's two predictions: market cap if a token traded, and the peer odds of a token. */
export function score(m: Models, s: Subject): { xv: number[]; xo: number[]; lnValue: number; odds: number } {
  const xv = design(m.value.terms, s, m.ctx);
  const xo = design(m.odds.terms, s, m.ctx);
  return { xv, xo, lnValue: dot(m.value.weights, xv), odds: prob(m.odds.weights, xo) };
}

export type { Protocol };
