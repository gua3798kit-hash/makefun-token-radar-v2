// Scratch experiments for the token-odds model: logistic terms, LOO and walk-forward Brier.
import { readFileSync } from 'node:fs';
const s = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const P = s.protocols;
const EXC = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const rule = (p) => !EXC.has(p.category) && !VER.test(p.name) && !/\b(wrapped|staked|staking)\b/i.test(p.name) && !/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/.test(p.name);
const tok = (p) => !!(p.gecko_id || p.symbol);
const asOf = Date.parse(s.as_of);
const age = (p) => (p.listed_at ? (asOf - Date.parse(p.listed_at)) / 864e5 : null);
const stem = (p) => p.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/)[0];
const stems = new Map();
for (const p of P) { const k = stem(p); (stems.get(k) ?? stems.set(k, []).get(k)).push(p); }
const pop = P.filter(rule);
const none = P.filter((p) => !tok(p));
const sib = (p) => (stems.get(stem(p)) ?? []).filter((q) => q !== p);
console.log('no-token', none.length, 'with token sibling', none.filter((p) => sib(p).some(tok)).length, 'with any sibling', none.filter((p) => sib(p).length).length);
console.log(none.filter((p) => sib(p).some(tok)).slice(0, 30).map((p) => p.name + ' <- ' + sib(p).filter(tok).map((q) => q.name).join('/')).join('\n'));
const SECT = (c) => { c = c ?? ''; if (/Dex|Derivativ|Options|Prediction|Synthetic/.test(c)) return 0; if (/Lending|CDP|Collateral/.test(c)) return 1; if (/Curator|Allocator/.test(c)) return 2; if (/Yield|Basis|Liquidity Manager|Farm|Indexes/.test(c)) return 3; if (/RWA|Stable|Reserve|Dual|Algo/.test(c)) return 4; return 5; };
const F = {
  age: (p) => { const a = age(p); return a === null ? 0 : Math.log(a / 365); },
  ageUnknown: (p) => (age(p) === null ? 1 : 0),
  tvl: (p) => Math.log(p.tvl_usd) - 17.5,
  growth: (p) => Math.max(-50, Math.min(100, p.change_7d ?? 0)) / 100,
  chains: (p) => Math.log(p.chains.length),
  curator: (p) => (SECT(p.category) === 2 ? 1 : 0),
  trade: (p) => (SECT(p.category) === 0 ? 1 : 0),
  lend: (p) => (SECT(p.category) === 1 ? 1 : 0),
  rwa: (p) => (SECT(p.category) === 4 ? 1 : 0),
  sibTok: (p) => (sib(p).some(tok) ? 1 : 0),
  sibAny: (p) => (sib(p).length ? 1 : 0),
};
function logit(X, y, lam = 1) {
  const d = X[0].length; let w = new Array(d).fill(0);
  for (let it = 0; it < 25; it++) {
    const H = Array.from({ length: d }, () => new Array(d).fill(0)), g = new Array(d).fill(0);
    for (let i = 0; i < X.length; i++) { const z = X[i].reduce((a, x, k) => a + x * w[k], 0); const pr = 1 / (1 + Math.exp(-z)); const r = pr - y[i]; const v = pr * (1 - pr); for (let j = 0; j < d; j++) { g[j] += r * X[i][j]; for (let k = 0; k < d; k++) H[j][k] += v * X[i][j] * X[i][k]; } }
    for (let j = 1; j < d; j++) { g[j] += lam * w[j]; H[j][j] += lam; }
    // solve H dx = g
    const A = H.map((r, i) => [...r, g[i]]);
    for (let c = 0; c < d; c++) { let pv = c; for (let r = c + 1; r < d; r++) if (Math.abs(A[r][c]) > Math.abs(A[pv][c])) pv = r; [A[c], A[pv]] = [A[pv], A[c]]; for (let r = 0; r < d; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= d; k++) A[r][k] -= f * A[c][k]; } }
    w = w.map((v, j) => v - A[j][d] / A[j][j]);
  }
  return w;
}
function ev(feats, popn = pop) {
  const y = popn.map((p) => (tok(p) ? 1 : 0));
  const X = popn.map((p) => [1, ...feats.map((f) => F[f](p))]);
  const pr = (w, x) => 1 / (1 + Math.exp(-x.reduce((a, v, k) => a + v * w[k], 0)));
  // 10-fold-ish LOO approximation: exact LOO on 442 is fine
  let bl = 0;
  for (let i = 0; i < popn.length; i++) { const idx = X.map((_, j) => j).filter((j) => j !== i); const w = logit(idx.map((j) => X[j]), idx.map((j) => y[j])); bl += (pr(w, X[i]) - y[i]) ** 2; }
  const order = popn.map((_, i) => i).sort((a, b) => (age(popn[b]) ?? 1e5) - (age(popn[a]) ?? 1e5));
  let bw = 0, nw = 0, base = 0;
  const step = 20;
  for (let t = Math.floor(popn.length * 0.5); t < order.length; t += step) {
    const tr = order.slice(0, t); const w = logit(tr.map((j) => X[j]), tr.map((j) => y[j]));
    const rate = tr.reduce((a, j) => a + y[j], 0) / tr.length;
    for (const j of order.slice(t, t + step)) { bw += (pr(w, X[j]) - y[j]) ** 2; base += (rate - y[j]) ** 2; nw++; }
  }
  const m = y.reduce((a, b) => a + b, 0) / y.length;
  return { loo: bl / popn.length, wf: bw / nw, base: m * (1 - m), wfBase: base / nw };
}
const show = (n, r) => console.log(n.padEnd(36), 'LOO', r.loo.toFixed(3), 'WF', r.wf.toFixed(3), 'base', r.base.toFixed(3), 'wfbase', r.wfBase.toFixed(3));
show('const', ev([]));
for (const f of Object.keys(F)) show(f, ev([f]));
const core = ['age', 'ageUnknown', 'tvl', 'chains', 'curator', 'trade', 'lend', 'rwa'];
show('core', ev(core));
show('core+growth', ev([...core, 'growth']));
show('core+sibTok', ev([...core, 'sibTok']));
show('core+sibTok+sibAny', ev([...core, 'sibTok', 'sibAny']));
show('ALL', ev(Object.keys(F)));
