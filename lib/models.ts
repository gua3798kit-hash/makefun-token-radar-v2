// The radar's two models, each fitted on the snapshot's own record and kept only where it predicts
// what it did not see.
//
//   value model   ln(market cap) of a token family = w . x(subject), a median (LAD) regression
//                 fitted on every token family with a market cap above zero (exchanges left out)
//   odds model    P(records a token) = logistic(v . z(subject)), fitted on every non-exchange
//                 protocol: the share of peers like it whose record carries a token
//
// Each candidate term is tested out of sample twice: leave-one-out (refit without the subject, predict
// it) and walk-forward (refit on the protocols DefiLlama listed earlier, predict the next ones). A
// term joins only when it lowers the error in both, and stays only while dropping it would raise both;
// every other term is reported as tested, not kept.

import { dot, lad, logistic, mean, median, prob, quantile, round, type Mat, type Vec } from './stats.ts';
import { recordsToken, isExchange, SECTORS, type Family, type Protocol, type Subject, Universe } from './universe.ts';

export interface Term {
  id: string;
  label: string;
  why: string;
  cols: (s: Subject, u: Ctx) => number[];
}

/** Snapshot-wide figures a term may read: the market's median 7-day change per sector. */
export interface Ctx {
  sectorChange: Map<string, number>;
  catTotal: Map<string, number>;
  brandToken: (s: Subject) => number;
}

const clip = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const AGE_UNKNOWN = 1825;
const lnTvl = (s: Subject): number => Math.log(s.tvl) - 18;
const sectorCols = (s: Subject): number[] => SECTORS.slice(0, 5).map((k) => (s.sector === k ? 1 : 0));

const TERMS: Record<string, Term> = {
  tvl: { id: 'tvl', label: 'TVL (log)', why: 'size: what the market prices first', cols: (s) => [lnTvl(s)] },
  growth: { id: 'growth', label: '7-day TVL growth', why: 'momentum, clipped to -50%..+100%', cols: (s) => [clip(s.change ?? 0, -50, 100) / 100] },
  relgrowth: {
    id: 'relgrowth',
    label: 'Growth vs its sector',
    why: '7-day growth less the sector median',
    cols: (s, u) => [clip((s.change ?? 0) - (u.sectorChange.get(s.sector) ?? 0), -50, 100) / 100],
  },
  age: { id: 'age', label: 'Time on DefiLlama (log)', why: 'how long it has run; unknown read as 5 years', cols: (s) => [Math.log(Math.max(30, s.age ?? AGE_UNKNOWN) / 365)] },
  unlisted: { id: 'unlisted', label: 'No listing date', why: 'DefiLlama gives no start day (an older listing)', cols: (s) => [s.age === null ? 1 : 0] },
  chains: { id: 'chains', label: 'Chain count (log)', why: 'reach across chains', cols: (s) => [Math.log(s.chains)] },
  sector: { id: 'sector', label: 'Sector (6 groups)', why: 'trade, lend, vault, RWA, wrapper, other', cols: sectorCols },
  catrank: { id: 'catrank', label: 'TVL rank in category', why: 'leader or follower among its peers', cols: (s) => [s.catRank - 0.5] },
  tvl2: { id: 'tvl2', label: 'TVL curvature', why: 'lets value bend at the ends of the size range', cols: (s) => [lnTvl(s) ** 2 / 4] },
  brand: { id: 'brand', label: 'Brand products (log)', why: 'protocols sharing its name stem', cols: (s) => [Math.log(s.brand)] },
  catshare: { id: 'catshare', label: 'Share of category TVL (log)', why: 'its TVL over its whole category', cols: (s, u) => [Math.log(s.tvl / (u.catTotal.get(s.category ?? '(none)') ?? s.tvl))] },
  young: { id: 'young', label: 'Listed under a year', why: 'a newer listing, under 365 days', cols: (s) => [s.age !== null && s.age < 365 ? 1 : 0] },
  brandtoken: { id: 'brandtoken', label: 'Same-name protocol records a token', why: 'another protocol sharing its first name word records a token', cols: (s, u) => [u.brandToken(s)] },
};

export const VALUE_CANDIDATES = ['tvl', 'growth', 'relgrowth', 'age', 'unlisted', 'young', 'chains', 'sector', 'catrank', 'catshare', 'tvl2'];
export const ODDS_CANDIDATES = ['age', 'unlisted', 'tvl', 'growth', 'chains', 'sector', 'brandtoken', 'brand'];

export function termInfo(id: string): { id: string; label: string; why: string } {
  const t = TERMS[id]!;
  return { id: t.id, label: t.label, why: t.why };
}

/** A label for each design column: the intercept, then each term's columns. */
export function columnNames(terms: string[]): string[] {
  const out = ['base'];
  for (const t of terms) {
    if (t === 'sector') out.push(...SECTORS.slice(0, 5).map((k) => `sector:${k}`));
    else out.push(t);
  }
  return out;
}

export function design(terms: string[], s: Subject, u: Ctx): number[] {
  const x = [1];
  for (const t of terms) x.push(...TERMS[t]!.cols(s, u));
  return x;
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
  loo: Vec; // prediction for each sample with itself left out
  wfIndex: number[]; // samples predicted walk-forward, in order
  wf: Vec; // their predictions
  wfBase: Vec; // the training fold's mean y, the no-model baseline
  kfold: Vec; // 5-fold prediction for each sample
  split: { index: number[]; pred: Vec; base: Vec }; // trained on the older half, tested on the newer
}

function crossPredict(samples: Sample[], X: Mat, fit: Fitter, predict: Predictor, wfStart: number, wfStep: number, warm?: (w: Vec) => Fitter): OutOfSample {
  const y = samples.map((s) => s.y);
  const n = samples.length;
  const full = fit(X, y);
  const quick = warm ? warm(full) : fit;
  const loo: Vec = [];
  for (let i = 0; i < n; i++) {
    const Xi: Mat = [];
    const yi: Vec = [];
    for (let j = 0; j < n; j++) if (j !== i) (Xi.push(X[j]!), yi.push(y[j]!));
    loo.push(predict(quick(Xi, yi), X[i]!));
  }
  const order = forwardOrder(samples);
  const wfIndex: number[] = [];
  const wf: Vec = [];
  const wfBase: Vec = [];
  for (let t = Math.floor(n * wfStart); t < n; t += wfStep) {
    const train = order.slice(0, t);
    const w = fit(train.map((j) => X[j]!), train.map((j) => y[j]!));
    const base = mean(train.map((j) => y[j]!));
    for (const j of order.slice(t, t + wfStep)) (wfIndex.push(j), wf.push(predict(w, X[j]!)), wfBase.push(base));
  }
  const kfold: Vec = new Array<number>(n).fill(0);
  for (let f = 0; f < 5; f++) {
    const tr = samples.map((_, i) => i).filter((i) => i % 5 !== f);
    const w = quick(tr.map((i) => X[i]!), tr.map((i) => y[i]!));
    for (let i = f; i < n; i += 5) kfold[i] = predict(w, X[i]!);
  }
  const half = Math.floor(n / 2);
  const old = order.slice(0, half);
  const recent = order.slice(half);
  const ws = fit(old.map((j) => X[j]!), old.map((j) => y[j]!));
  const sb = mean(old.map((j) => y[j]!));
  const split = { index: recent, pred: recent.map((j) => predict(ws, X[j]!)), base: recent.map(() => sb) };
  return { loo, wfIndex, wf, wfBase, kfold, split };
}

// ---------------------------------------------------------------- the value model

const VALUE_LAMBDA = 1;
const valueFit: Fitter = (X, y) => lad(X, y, VALUE_LAMBDA, 15);
const linear: Predictor = (w, x) => dot(w, x);

export interface ValueScore {
  loo_median: number; // exp(median |ln error|): the typical miss, as a factor
  loo_mean: number; // exp(mean |ln error|)
  wf_median: number;
  wf_mean: number;
  kfold_median: number;
  split_median: number;
}

function valueScore(samples: Sample[], o: OutOfSample): ValueScore {
  const e = (pred: Vec, idx: number[]) => pred.map((p, k) => Math.abs(p - samples[idx[k]!]!.y));
  const all = samples.map((_, i) => i);
  const L = e(o.loo, all);
  const W = e(o.wf, o.wfIndex);
  return {
    loo_median: Math.exp(median(L)),
    loo_mean: Math.exp(mean(L)),
    wf_median: Math.exp(median(W)),
    wf_mean: Math.exp(mean(W)),
    kfold_median: Math.exp(median(e(o.kfold, all))),
    split_median: Math.exp(median(e(o.split.pred, o.split.index))),
  };
}

// ---------------------------------------------------------------- the odds model

const ODDS_LAMBDA = 2;
const oddsFit: Fitter = (X, y) => logistic(X, y, ODDS_LAMBDA);
const oddsWarm = (w0: Vec): Fitter => (X, y) => logistic(X, y, ODDS_LAMBDA, w0, 3);

export interface OddsScore {
  loo_brier: number;
  wf_brier: number;
  wf_base_brier: number; // the walk-forward fold's own token rate, no model
  base_brier: number; // the whole population's token rate, no model
  kfold_brier: number;
  split_brier: number;
  split_base_brier: number;
}

function oddsScore(samples: Sample[], o: OutOfSample): OddsScore {
  const b = (pred: Vec, idx: number[]) => mean(pred.map((p, k) => (p - samples[idx[k]!]!.y) ** 2));
  const all = samples.map((_, i) => i);
  const rate = mean(samples.map((s) => s.y));
  return {
    loo_brier: b(o.loo, all),
    wf_brier: b(o.wf, o.wfIndex),
    wf_base_brier: b(o.wfBase, o.wfIndex),
    base_brier: rate * (1 - rate),
    kfold_brier: b(o.kfold, all),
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
  loo: number; // the model's LOO error with this term toggled (dropped if kept, added if not)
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
 * Forward selection: from the intercept alone, try each remaining term; among those that lower both
 * the leave-one-out and the walk-forward error, add the one with the lowest leave-one-out error;
 * stop when none lowers both. Then every candidate is toggled against the final model for the table.
 */
function select<S>(candidates: string[], evaluate: (terms: string[]) => { oos: OutOfSample; score: S }, loo: (s: S) => number, wf: (s: S) => number): Selection<S> {
  let terms: string[] = [];
  let cur = evaluate(terms);
  const path: { add: string | null; drop?: string; score: S }[] = [{ add: null, score: cur.score }];
  const dropped = new Set<string>(); // a term dropped on the way back is not tried again
  const cache = new Map<string, { oos: OutOfSample; score: S }>();
  const ev = (t: string[]) => {
    const k = [...t].sort().join('+');
    if (!cache.has(k)) cache.set(k, evaluate(t));
    return cache.get(k)!;
  };
  for (;;) {
    let best: { t: string; r: { oos: OutOfSample; score: S } } | null = null;
    for (const t of candidates) {
      if (terms.includes(t) || dropped.has(t)) continue;
      const r = ev([...terms, t]);
      if (loo(r.score) < loo(cur.score) * 0.999 && wf(r.score) < wf(cur.score) * 0.999) {
        if (best === null || loo(r.score) < loo(best.r.score)) best = { t, r };
      }
    }
    if (best === null) break;
    terms = [...terms, best.t];
    cur = best.r;
    path.push({ add: best.t, score: cur.score });
    // Then the same test backwards: a kept term must still lower both errors against the model
    // without it. One that no longer does is dropped (the one whose removal leaves the lowest
    // leave-one-out error first), and the search goes on from there.
    for (;;) {
      let drop: { t: string; r: { oos: OutOfSample; score: S } } | null = null;
      for (const t of terms) {
        const r = ev(terms.filter((x) => x !== t));
        const earns = loo(cur.score) < loo(r.score) * 0.999 && wf(cur.score) < wf(r.score) * 0.999;
        if (!earns && (drop === null || loo(r.score) < loo(drop.r.score))) drop = { t, r };
      }
      if (drop === null) break;
      terms = terms.filter((x) => x !== drop!.t);
      cur = drop.r;
      dropped.add(drop.t);
      path.push({ add: null, drop: drop.t, score: cur.score });
    }
  }
  const table: TermRow[] = candidates.map((id) => {
    const kept = terms.includes(id);
    const other = ev(kept ? terms.filter((t) => t !== id) : [...terms, id]);
    const lo = loo(other.score);
    const w = wf(other.score);
    const fl = loo(cur.score);
    const fw = wf(cur.score);
    const verdict = kept
      ? 'kept: dropping it raises both errors'
      : dropped.has(id)
        ? 'added, then dropped: the model did better without it in one test'
        : lo < fl && w >= fw
        ? 'tested, not kept: helps leave-one-out, hurts walk-forward'
        : lo >= fl && w < fw
          ? 'tested, not kept: helps walk-forward, hurts leave-one-out'
          : 'tested, not kept: raises both errors';
    return { ...termInfo(id), kept, step: kept ? terms.indexOf(id) + 1 : null, loo: lo, wf: w, final_loo: fl, final_wf: fw, verdict, score: other.score };
  });
  return { terms, path, table, score: cur.score, oos: cur.oos };
}

// ---------------------------------------------------------------- fitting both models

export interface Models {
  ctx: Ctx;
  boot?: { n: number; se_value: Vec; se_odds: Vec; sign_value: Vec; sign_odds: Vec };
  value: {
    terms: string[];
    weights: Vec;
    samples: Sample[];
    families: Family[];
    selection: Selection<ValueScore>;
    offsets: { p10: number; p25: number; p75: number; p90: number };
    coverage: { loo50: number; loo80: number; wf50: number; wf80: number; n_loo: number; n_wf: number; within3: number; wf_within3: number };
    flat: ValueScore; // the no-model baseline: one market-cap-to-TVL multiple for every token
    looPred: Vec; // each family's leave-one-out prediction, ln $
  };
  odds: {
    terms: string[];
    weights: Vec;
    samples: Sample[];
    selection: Selection<OddsScore>;
    calibration: { lo: number; hi: number; n: number; predicted: number; actual: number }[];
    peers: { band: string; sector: string; n: number; tokens: number }[];
  };
}

export function fitModels(u: Universe): Models {
  const snap = u.snap;
  const sectorChange = new Map<string, number>();
  for (const sec of SECTORS) {
    const ch = snap.protocols.filter((p) => u.subject(p).sector === sec && p.change_7d !== null).map((p) => p.change_7d!);
    sectorChange.set(sec, ch.length ? median(ch) : 0);
  }
  const brandOf = new Map<string, number>();
  for (const p of snap.protocols) brandOf.set(p.slug, u.siblings(p).some((q) => recordsToken(q) && !isExchange(q)) ? 1 : 0);
  const catTotal = new Map<string, number>();
  for (const p of snap.protocols) catTotal.set(p.category ?? '(none)', (catTotal.get(p.category ?? '(none)') ?? 0) + p.tvl_usd);
  const ctx: Ctx = { sectorChange, catTotal, brandToken: (s) => brandOf.get(s.slug) ?? 0 };

  // Value: every non-exchange token family with a market cap above zero.
  const families = u.families.filter((f) => f.mcap > 0);
  const vSamples: Sample[] = families.map((f) => ({ subject: f.subject, y: Math.log(f.mcap) }));
  const vEval = (terms: string[]) => {
    const X = vSamples.map((s) => design(terms, s.subject, ctx));
    const oos = crossPredict(vSamples, X, valueFit, linear, 0.4, 1);
    return { oos, score: valueScore(vSamples, oos) };
  };
  const vSel = select(VALUE_CANDIDATES, vEval, (s) => s.loo_median, (s) => s.wf_median); // the typical miss, as the page shows it
  const vX = vSamples.map((s) => design(vSel.terms, s.subject, ctx));
  const vW = valueFit(vX, vSamples.map((s) => s.y));

  // Conformal ranges: the signed leave-one-out residuals give the offsets; coverage is measured on
  // residuals the offsets did not include (each left out in turn, and walk-forward from the past).
  const res = vSamples.map((s, i) => s.y - vSel.oos.loo[i]!);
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
  const flat = valueScore(vSamples, crossPredict(vSamples, flatX, flatFit, (w, x) => w[0]! + x[1]!, 0.4, 1));

  // Odds: every protocol that is not an exchange; the label is whether its record carries a token.
  const oPop = snap.protocols.filter((p) => !isExchange(p));
  const oSamples: Sample[] = oPop.map((p) => ({ subject: u.subject(p), y: recordsToken(p) ? 1 : 0 }));
  const oEval = (terms: string[]) => {
    const X = oSamples.map((s) => design(terms, s.subject, ctx));
    const oos = crossPredict(oSamples, X, oddsFit, prob, 0.5, 10, oddsWarm);
    return { oos, score: oddsScore(oSamples, oos) };
  };
  const oSel = select(ODDS_CANDIDATES, oEval, (s) => s.loo_brier, (s) => s.wf_brier);
  const oX = oSamples.map((s) => design(oSel.terms, s.subject, ctx));
  const oW = oddsFit(oX, oSamples.map((s) => s.y));

  const calibration: Models['odds']['calibration'] = [];
  for (const [lo, hi] of [[0, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.0001]] as const) {
    const idx = oSel.oos.loo.map((p, i) => [p, i] as const).filter(([p]) => p >= lo && p < hi);
    calibration.push({ lo, hi: Math.min(1, hi), n: idx.length, predicted: round(mean(idx.map(([p]) => p)), 3), actual: round(mean(idx.map(([, i]) => oSamples[i]!.y)), 3) });
  }
  const bands: [string, (a: number | null) => boolean][] = [
    ['under 1y', (a) => a !== null && a < 365],
    ['1-2y', (a) => a !== null && a >= 365 && a < 730],
    ['2-3y', (a) => a !== null && a >= 730 && a < 1095],
    ['3y+ or undated', (a) => a === null || a >= 1095],
  ];
  const peers: Models['odds']['peers'] = [];
  for (const [band, test] of bands) {
    for (const sec of SECTORS) {
      const g = oSamples.filter((s) => s.subject.sector === sec && test(s.subject.age));
      peers.push({ band, sector: sec, n: g.length, tokens: g.filter((s) => s.y === 1).length });
    }
  }

  return {
    ctx,
    value: { terms: vSel.terms, weights: vW, samples: vSamples, families, selection: vSel, offsets, coverage, flat, looPred: vSel.oos.loo },
    odds: { terms: oSel.terms, weights: oW, samples: oSamples, selection: oSel, calibration, peers },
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
    value.push(valueFit(v.X, v.y));
    const o = draw(m.odds.samples, m.odds.terms);
    odds.push(logistic(o.X, o.y, ODDS_LAMBDA, m.odds.weights, 8));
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
