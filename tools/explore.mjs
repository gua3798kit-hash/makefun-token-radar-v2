// Scratch experiments for the value model: token families, features, LOO and walk-forward error.
import { readFileSync } from 'node:fs';
const s = JSON.parse(readFileSync(process.argv[2] ?? 'input/snapshot.json', 'utf8'));
const P = s.protocols;
const EXC = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const asOf = Date.parse(s.as_of);
const age = (p) => (p.listed_at ? (asOf - Date.parse(p.listed_at)) / 864e5 : null);
const key = (p) => p.gecko_id ?? (p.symbol ? 'sym:' + p.symbol.toUpperCase() : null);
const fam = new Map();
for (const p of P) { const k = key(p); if (!k) continue; (fam.get(k) ?? fam.set(k, []).get(k)).push(p); }
// merge symbol-only groups into gecko groups that share the symbol
const symToGecko = new Map();
for (const p of P) if (p.gecko_id && p.symbol) symToGecko.set(p.symbol.toUpperCase(), p.gecko_id);
for (const [k, v] of [...fam]) if (k.startsWith('sym:') && symToGecko.has(k.slice(4))) { fam.get(symToGecko.get(k.slice(4))).push(...v); fam.delete(k); }
const rows = [];
for (const [k, v] of fam) {
  const m = Math.max(...v.map((p) => p.mcap_usd ?? 0));
  if (!(m > 0)) continue;
  const head = v.find((p) => p.mcap_usd === m);
  const big = [...v].sort((a, b) => b.tvl_usd - a.tvl_usd)[0];
  const tvl = v.reduce((a, p) => a + p.tvl_usd, 0);
  const ch = v.reduce((a, p) => a + p.tvl_usd * (p.change_7d ?? 0), 0) / tvl;
  const ages = v.map(age).filter((x) => x !== null);
  const chains = new Set(v.flatMap((p) => p.chains)).size;
  rows.push({ k, n: v.length, name: head.name, cat: big.category, mcap: m, tvl, ch, age: ages.length ? Math.max(...ages) : null, chains, listed: ages.length ? Math.max(...ages) : 99999 });
}
const T = process.env.ALL ? rows.filter((r) => r.cat !== "CEX") : rows.filter((r) => !EXC.has(r.cat));
console.log('families with mcap', rows.length, 'train', T.length);
const y = T.map((r) => Math.log(r.mcap));
const lt = T.map((r) => Math.log(r.tvl));
const resid0 = y.map((v, i) => v - lt[i]);
const sd = (a) => { const m = a.reduce((x, z) => x + z, 0) / a.length; return Math.sqrt(a.reduce((x, z) => x + (z - m) ** 2, 0) / a.length); };
console.log('sd ln(mcap/tvl)', sd(resid0).toFixed(2), 'sd ln mcap', sd(y).toFixed(2));

function solve(X, y, lam) {
  const n = X.length, d = X[0].length;
  const A = Array.from({ length: d }, () => new Array(d).fill(0)), b = new Array(d).fill(0);
  for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) { b[j] += X[i][j] * y[i]; for (let k = 0; k < d; k++) A[j][k] += X[i][j] * X[i][k]; }
  for (let j = 1; j < d; j++) A[j][j] += lam;
  // gaussian elimination
  for (let c = 0; c < d; c++) { let p = c; for (let r = c + 1; r < d; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < d; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < d; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
  return b.map((v, j) => v / A[j][j]);
}
const catList = [...new Set(T.map((r) => r.cat))];
const F = {
  tvl: (r) => Math.log(r.tvl) - 18,
  growth: (r) => Math.max(-50, Math.min(100, r.ch)) / 100,
  chains: (r) => Math.log(r.chains),
  age: (r) => Math.log((r.age ?? 1500) / 365),
  ageKnown: (r) => (r.age === null ? 1 : 0),
  members: (r) => Math.log(r.n),
};
function design(rs, feats) { return rs.map((r) => [1, ...feats.map((f) => F[f](r))]); }
const med = (a) => { const b = [...a].sort((x, z) => x - z); return b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2; };
function evalFeats(feats, lam = 1, useCat = false) {
  const errsL = [];
  const fit = (idx) => {
    const X = design(idx.map((i) => T[i]), feats); const yy = idx.map((i) => y[i]);
    const w = solve(X, yy, lam);
    let catAdj = new Map();
    if (useCat) { const res = new Map(); idx.forEach((i, j) => { const r = yy[j] - X[j].reduce((a, x, k) => a + x * w[k], 0); const c = T[i].cat; const e = res.get(c) ?? [0, 0]; e[0] += r; e[1]++; res.set(c, e); }); for (const [c, [s1, n]] of res) catAdj.set(c, s1 / (n + 4)); }
    return (r) => [1, ...feats.map((f) => F[f](r))].reduce((a, x, k) => a + x * w[k], 0) + (catAdj.get(r.cat) ?? 0);
  };
  for (let i = 0; i < T.length; i++) { const f = fit(T.map((_, j) => j).filter((j) => j !== i)); errsL.push(Math.abs(f(T[i]) - y[i])); }
  const order = T.map((_, i) => i).sort((a, b) => T[b].listed - T[a].listed);
  const start = Math.floor(T.length * 0.4); const errsW = [];
  for (let t = start; t < order.length; t++) { const f = fit(order.slice(0, t)); errsW.push(Math.abs(f(T[order[t]]) - y[order[t]])); }
  return { loo: Math.exp(med(errsL)), looMean: Math.exp(errsL.reduce((a, b) => a + b, 0) / errsL.length), wf: Math.exp(med(errsW)), wfMean: Math.exp(errsW.reduce((a, b) => a + b, 0) / errsW.length) };
}
const show = (n, r) => console.log(n.padEnd(40), 'LOO med x' + r.loo.toFixed(2), 'mean x' + r.looMean.toFixed(2), '| WF med x' + r.wf.toFixed(2), 'mean x' + r.wfMean.toFixed(2));
show('const', evalFeats([]));
for (const f of Object.keys(F)) show(f, evalFeats([f]));
show('tvl+growth', evalFeats(['tvl', 'growth']));
show('tvl+chains', evalFeats(['tvl', 'chains']));
show('tvl+age', evalFeats(['tvl', 'age', 'ageKnown']));
show('tvl+cat', evalFeats(['tvl'], 1, true));
show('tvl+chains+age', evalFeats(['tvl', 'chains', 'age', 'ageKnown']));
show('all', evalFeats(Object.keys(F)));
show('all+cat', evalFeats(Object.keys(F), 1, true));

// ---- round 2: robust fits and sector groups
const SECT = (c) => {
  c = c ?? '';
  if (/Dex|Derivativ|Options|Prediction|Synthetic|Perp/.test(c)) return 'trade';
  if (/Lending|CDP|Collateral|Uncollateral/.test(c)) return 'lend';
  if (/Yield|Curator|Allocator|Basis|Liquidity Manager|Farm|Indexes|Vault/.test(c)) return 'yield';
  if (/RWA|Stable|Reserve|Dual-Token|Algo/.test(c)) return 'rwa';
  return 'infra';
};
const sectors = ['trade', 'lend', 'yield', 'rwa'];
for (const s2 of sectors) F['sec_' + s2] = (r) => (SECT(r.cat) === s2 ? 1 : 0);
const mktMed = med(T.map((r) => r.ch));
F.relGrowth = (r) => Math.max(-0.5, Math.min(1, (r.ch - mktMed) / 100));
F.tvl2 = (r) => (Math.log(r.tvl) - 18) ** 2 / 4;
F.young = (r) => (r.age !== null && r.age < 365 ? 1 : 0);
function lad(X, yy, lam, iters = 40) {
  let w = solve(X, yy, lam);
  for (let it = 0; it < iters; it++) {
    const wt = yy.map((v, i) => 1 / Math.max(0.15, Math.abs(v - X[i].reduce((a, x, k) => a + x * w[k], 0))));
    const Xw = X.map((row, i) => row.map((x) => x * Math.sqrt(wt[i])));
    const yw = yy.map((v, i) => v * Math.sqrt(wt[i]));
    w = solve(Xw, yw, lam);
  }
  return w;
}
function ev2(feats, { lam = 1, robust = true } = {}) {
  const fit = (idx) => { const X = design(idx.map((i) => T[i]), feats); const yy = idx.map((i) => y[i]); const w = robust ? lad(X, yy, lam) : solve(X, yy, lam); return (r) => [1, ...feats.map((f) => F[f](r))].reduce((a, x, k) => a + x * w[k], 0); };
  const eL = T.map((r, i) => Math.abs(fit(T.map((_, j) => j).filter((j) => j !== i))(r) - y[i]));
  const order = T.map((_, i) => i).sort((a, b) => T[b].listed - T[a].listed);
  const eW = []; for (let t = Math.floor(T.length * 0.4); t < order.length; t++) eW.push(Math.abs(fit(order.slice(0, t))(T[order[t]]) - y[order[t]]));
  return { loo: Math.exp(med(eL)), looMean: Math.exp(eL.reduce((a, b) => a + b, 0) / eL.length), wf: Math.exp(med(eW)), wfMean: Math.exp(eW.reduce((a, b) => a + b, 0) / eW.length) };
}
console.log('--- robust (LAD)');
show('R const', ev2([]));
show('R tvl', ev2(['tvl']));
const base = ['tvl'];
const cands = ['growth', 'relGrowth', 'chains', 'age', 'ageKnown', 'young', 'members', 'tvl2', 'sec_trade', 'sec_lend', 'sec_yield', 'sec_rwa'];
for (const c of cands) show('R tvl+' + c, ev2([...base, c]));
show('R tvl+chains+ageKnown', ev2(['tvl', 'chains', 'ageKnown']));
show('R tvl+chains+ageKnown+secs', ev2(['tvl', 'chains', 'ageKnown', 'sec_trade', 'sec_lend', 'sec_yield', 'sec_rwa']));
for (const lam of [0.3, 3, 10]) show('R tvl+chains+ageKnown lam' + lam, ev2(['tvl', 'chains', 'ageKnown'], { lam }));

// ---- round 3: kNN peers, first-chain flags, populations
F.eth1 = (r) => (r.first === 'Ethereum' ? 1 : 0);
F.sol = (r) => (r.allChains.includes('Solana') ? 1 : 0);
for (const r of rows) { const v = fam.get(r.k); const big = [...v].sort((a, b) => b.tvl_usd - a.tvl_usd)[0]; r.first = big.chains[0]; r.allChains = [...new Set(v.flatMap((p) => p.chains))]; }
show('R tvl+eth1', ev2(['tvl', 'eth1']));
show('R tvl+sol', ev2(['tvl', 'sol']));
show('R tvl+chains+secs', ev2(['tvl', 'chains', 'sec_trade', 'sec_lend', 'sec_yield', 'sec_rwa']));
show('R tvl+chains+members', ev2(['tvl', 'chains', 'members']));
show('R tvl+chains+members+ageKnown', ev2(['tvl', 'chains', 'members', 'ageKnown']));
// kNN on standardized (ltvl, chains, age) predicting median ln ratio
function knn(k, wts) {
  const fv = (r) => [Math.log(r.tvl) * wts[0], Math.log(r.chains) * wts[1], Math.log((r.age ?? 1500) / 365) * wts[2], (SECT(r.cat) === 'trade') * wts[3]];
  const pred = (idx, r) => { const v = fv(r); const d = idx.map((i) => [fv(T[i]).reduce((a, x, j) => a + (x - v[j]) ** 2, 0), y[i] - Math.log(T[i].tvl)]).sort((a, b) => a[0] - b[0]).slice(0, k); return Math.log(r.tvl) + med(d.map((x) => x[1])); };
  const eL = T.map((r, i) => Math.abs(pred(T.map((_, j) => j).filter((j) => j !== i), r) - y[i]));
  const order = T.map((_, i) => i).sort((a, b) => T[b].listed - T[a].listed);
  const eW = []; for (let t = Math.floor(T.length * 0.4); t < order.length; t++) eW.push(Math.abs(pred(order.slice(0, t), T[order[t]]) - y[order[t]]));
  return { loo: Math.exp(med(eL)), looMean: Math.exp(eL.reduce((a, b) => a + b, 0) / eL.length), wf: Math.exp(med(eW)), wfMean: Math.exp(eW.reduce((a, b) => a + b, 0) / eW.length) };
}
for (const k of [9, 15, 25]) show('knn' + k, knn(k, [1, 1, 1, 1]));
show('knn15 tvl only', knn(15, [1, 0, 0, 0]));
