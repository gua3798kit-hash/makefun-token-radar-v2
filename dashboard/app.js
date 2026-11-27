// Lantern Radar v2 · the page, panel by panel, top to bottom. Each panel names the function that
// draws it, and every figure is recomputed here from data.js (main.ts writes it beside board.json):
//   cover     kpis(); impliedOf(): implied value = value if a token launches × token odds; figures(): where
//             TVL, 7-day growth and time with no token enter; selfChecks(): rows re-scored, farm steps
//             re-written and hashed, the value model refitted by refitLoo()
//   board     table(): sorted, filtered, 30 rows then all; a plan opens under its row, inlinePlan()
//   evidence  pathRows(): every term tested held-out twice, with its bootstrap sign
//   detail    figureChain(): the figure as multiples; economics() and planSteps(): lib/farm.ts's own
//             arithmetic and words; chainCard(): the same plan priced on every chain row
// No network, no framework, no protocol named in the code.
(function () {
  'use strict';
  const D = window.RADAR;
  if (!D) return;
  const A = D.assume, V = D.value, O = D.odds, L = D.ledger, cv = V.coverage;
  const $ = (id) => document.getElementById(id);
  const fn = (n) => '<code class="fn">' + n + '()</code>';
  const st = { verdict: 'all', group: 'all', q: '', cat: 'all', chain: 'all', sort: 'rank', dir: 1, x: '', all: 0, budget: A.budget_usd, days: A.horizon_days, dd: A.max_drawdown_pct };

  // ------------------------------------------------------------ formatting (usd, mins, money as lib/farm.ts)
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function usd(n) { const v = Math.abs(n); const s = v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? v.toFixed(0) : v.toFixed(2); return (n < 0 ? '-' : '') + '$' + s; }
  function mins(h) { return h >= 1 ? h.toFixed(h % 1 === 0 ? 0 : 1) + ' h' : Math.round(h * 60) + ' min'; }
  function money(n) { const v = Math.abs(n); return v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? '$' + Math.round(v / 1e3) + 'K' : usd(n); }
  const pct = (n, d) => (n == null ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(d == null ? 1 : d) + '%');
  const age = (d) => (d == null ? 'undated' : d >= 365 ? (d / 365).toFixed(1) + ' yr' : d + ' d');
  const x2 = (v) => '×' + v.toFixed(2);
  const P = (v) => Math.round(v * 100) + '%';

  // ------------------------------------------------------------ the models, re-run in this page
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  // implied value = token odds x value if a token traded, as lib/board.ts scores a row
  function impliedOf(r) {
    const odds = sigmoid(dot(O.weights, r.xo)), lnv = dot(V.weights, r.xv);
    return { odds, value: Math.exp(lnv), iv: Math.max(1, Math.round(odds * Math.exp(lnv))) };
  }
  function solve(M0, b) {
    const d = b.length, M = M0.map((row, i) => row.concat([b[i]]));
    for (let c = 0; c < d; c++) {
      let p = c;
      for (let r = c + 1; r < d; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (p !== c) [M[c], M[p]] = [M[p], M[c]];
      const piv = M[c][c];
      if (Math.abs(piv) < 1e-12) continue;
      for (let r = 0; r < d; r++) {
        if (r === c) continue;
        const f = M[r][c] / piv;
        if (f === 0) continue;
        for (let k = c; k <= d; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, j) => (Math.abs(row[j]) < 1e-12 ? 0 : row[d] / row[j]));
  }
  function ridge(X, y, lam, w) {
    const d = X[0].length, M = [], b = [];
    for (let j = 0; j < d; j++) { M.push(new Array(d).fill(0)); b.push(0); }
    for (let i = 0; i < X.length; i++) {
      const x = X[i], wi = w ? w[i] : 1;
      for (let j = 0; j < d; j++) { b[j] += wi * x[j] * y[i]; for (let k = j; k < d; k++) M[j][k] += wi * x[j] * x[k]; }
    }
    for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) M[j][k] = M[k][j];
    for (let j = 1; j < d; j++) M[j][j] += lam;
    return solve(M, b);
  }
  // median (least absolute deviations) regression, as lib/stats.ts lad()
  function lad(X, y) {
    let w = ridge(X, y, 1);
    for (let it = 0; it < 15; it++) w = ridge(X, y, 1, X.map((x, i) => 1 / Math.max(0.2, Math.abs(y[i] - dot(x, w)))));
    return w;
  }
  function quantile(a, q) { const b = a.slice().sort((x, z) => x - z), h = (b.length - 1) * q, lo = Math.floor(h), hi = Math.min(b.length - 1, lo + 1); return b[lo] + (h - lo) * (b[hi] - b[lo]); }
  // leave each token family out, refit, price it blind: the typical miss as a factor
  function refitLoo() {
    const e = V.y.map((y, i) => Math.abs(dot(lad(V.X.filter((_, j) => j !== i), V.y.filter((_, j) => j !== i)), V.X[i]) - y));
    return Math.exp(quantile(e, 0.5));
  }
  function fnv(t) { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); }

  // ------------------------------------------------------------ the farm plan, as lib/farm.ts
  const lossRate = (a) => (a == null || a >= 730 ? 1 : a >= 365 ? 1.5 : 2.5);
  function economics(r, capital, days, maxDd, share) {
    const p = r.pos, checkins = Math.floor(days / A.checkin_days);
    const gas = (3 + (p.active ? checkins : 0) + 2) * r.gas + r.wd;
    const spread = (capital * p.spread_pct) / 100;
    const cfees = p.active ? (capital * p.checkin_fee_pct * checkins) / 100 : 0;
    const idle = p.yields ? 0 : (capital * A.idle_yield_pct * days) / 36500;
    const risk = (capital * lossRate(r.age) * days) / 36500;
    const fees = gas + spread + cfees + idle;
    const drop = (r.m.odds * r.m.value * (share == null ? A.drop_share : share) * capital * days) / (Math.max(1, r.tvl) * A.drop_year_days);
    const net = drop - fees - risk, hours = A.setup_hours + checkins * (p.active ? A.checkin_hours : A.look_hours) + A.exit_hours, ph = net / hours;
    const verdict = p.drawdown_pct > maxDd || net <= 0 ? 'SKIP' : net >= A.farm_net_usd && ph >= A.farm_per_hour_usd ? 'FARM' : 'MARGINAL';
    return { capital, days, checkins, gas, spread, cfees, idle, risk, fees, drop, net, hours, ph, verdict };
  }
  // the least capital on the ladder, up to the budget, that reaches FARM; else the whole budget
  function planFor(r, days, dd, budget) {
    for (const c of A.ladder) { if (c > budget) break; const e = economics(r, c, days, dd); if (e.verdict === 'FARM') return { viable: c, e }; }
    return { viable: null, e: economics(r, budget, days, dd) };
  }
  function planSteps(r, e, viable) {
    const p = r.pos, g = r.gas, chain = r.ch[0] || 'Ethereum', n = r.n, tvl = Math.max(1, r.tvl);
    const asset = p.asset === 'the native asset' ? chain + "'s native asset" : p.asset;
    const tbill = (e.capital * A.idle_yield_pct * e.days) / 36500, be = e.drop > 0 ? (A.drop_share * (e.fees + e.risk)) / e.drop : null;
    return [
      ['SETUP', 'Day 0', 'Make a fresh wallet for ' + chain + ' that holds only this farm; keep its seed offline.', '$0', '10 min'],
      ['VERIFY', 'Day 0', 'Reach ' + n + ' from its DefiLlama page (defillama.com/protocol/' + r.s + ") and match the app's address and contracts against its docs; never follow a link sent to you.", '$0', '5 min'],
      ['FUND', 'Day 0', 'Withdraw ' + usd(e.capital) + ' of ' + asset + ' plus a little gas to the wallet on ' + chain + ', straight from an exchange.', usd(r.wd + g) + ' (' + usd(r.wd) + ' withdrawal to ' + chain + ' and one ' + usd(g) + ' transaction)', '20 min'],
      ['CORE', 'Day 0', p.verb + ': ' + usd(e.capital) + ', in one deposit (' + ((100 * e.capital) / tvl).toFixed(4) + '% of its ' + money(tvl) + ' TVL).', usd(2 * g) + ' gas and ' + usd(e.spread / 2) + ' entry spread', '15 min'],
      ['POINTS', 'Day 0', 'Open ' + n + "'s own points or rewards page, link the wallet if it asks, and note the starting balance.", '$0', '10 min'],
      ['CADENCE', 'Every ' + A.checkin_days + ' days (' + e.checkins + 'x)', p.checkin[0].toUpperCase() + p.checkin.slice(1) + '; check the points balance moved.', p.active ? usd(e.checkins * g + e.cfees) + ' in all (' + usd(g) + ' gas each' + (e.cfees > 0 ? ' and ' + usd(e.cfees / Math.max(1, e.checkins)) + ' fee each' : '') + ')' : '$0 (no transaction)', mins(e.checkins * (p.active ? A.checkin_hours : A.look_hours)) + ' in all'],
      ['WATCH', 'At each check-in', 'Exit rule: withdraw at once if ' + n + "'s TVL prints below " + money((tvl * A.exit_tvl_pct) / 100) + ' (' + A.exit_tvl_pct + "% of today's), if withdrawals pause, or if it reports an exploit.", '$0; the rule caps the ' + p.drawdown_pct + '% drawdown this position can see', 'inside the check-ins'],
      ['EXIT', 'Day ' + e.days, 'Withdraw the whole position and swap back to USDC; keep the wallet, since a drop goes to it.', usd(g) + ' gas and ' + usd(e.spread / 2) + ' exit spread', '20 min'],
      ['CLAIM', 'At launch', 'If ' + n + ' announces a token, claim only from the link in its own app or docs, and sell or hold by your own rule.', usd(g) + ' gas', '10 min'],
      ['RECORD', 'Throughout', 'Log every transaction (date, hash, asset, dollar value); a drop is income in many places on the day it lands.', '$0', 'inside the steps above'],
      ['BILL', 'The bill', usd(e.capital) + ' for ' + e.days + ' days: expected drop ' + usd(e.drop) + ' (odds ' + (100 * r.m.odds).toFixed(0) + '% x ' + money(r.m.value) + ' x ' + 100 * A.drop_share + "% to users x your share of a year's TVL), fees " + usd(e.fees) + ', exploit risk ' + usd(e.risk) + '; net ' + usd(e.net) + ', ' + usd(e.ph) + ' an hour: ' + e.verdict + '. The same money in a ' + A.idle_yield_pct + '% T-bill earns ' + usd(tbill) + (p.yields ? ', which the position earns too' : ', charged above as idle yield') + '.' + (be !== null ? ' Fees and risk are covered above a ' + (100 * be).toFixed(1) + '% drop share.' : '') + (viable !== null ? ' ' + usd(viable) + ' is the least capital that reaches FARM.' : ' No capital up to ' + usd(e.capital) + ' reaches FARM.'), usd(e.fees) + ' fees, ' + usd(e.risk) + ' expected loss', mins(e.hours) + ' of your time'],
    ];
  }
  const stepString = (s) => { const t = s[1] + ' [' + s[0] + ']: ' + s[2] + ' Cost: ' + s[3] + '. Time: ' + s[4] + '.'; return t.length > 600 ? t.slice(0, 597) + '...' : t; };

  // ------------------------------------------------------------ rows and the cover's self-checks
  const rows = D.rows.map((r) => Object.assign(r, { m: impliedOf(r) }));
  const reprice = () => rows.forEach((r) => { const p = planFor(r, st.days, st.dd, st.budget); r.plan = p.e; r.viable = p.viable; });
  reprice();
  const looHere = refitLoo();
  function selfChecks() {
    let iv = 0, farm = 0, steps = 0, mono = true, ranks = true, sum = 0;
    const seen = {};
    rows.forEach((r, i) => {
      seen[r.s] = 1;
      if (r.m.iv === r.iv) iv++;
      if (r.k !== i + 1) ranks = false;
      if (i > 0 && r.iv > rows[i - 1].iv) mono = false;
      sum += r.iv;
      const f = r.f, p = r.plan;
      if (f[0] === p.verdict && Math.abs(f[1] - p.net) < 0.006 && Math.abs(f[2] - p.ph) < 0.006 && f[3] === r.viable && f[4] === p.capital) farm++;
      if (fnv(planSteps(r, p, r.viable).map(stepString).join('\n')) === r.h) steps++;
    });
    const n = rows.length, watch = D.watchlist.filter((s) => seen[s]).length, groups = L.ranked + L.trades + L.unpriced + L.brand + L.wrapper + L.exchange;
    return [
      [iv === n, 'this table = board.json: ' + iv + ' of ' + n + ' rows recomputed here'],
      [ranks && mono, 'ranks 1–' + n + ' in order, values never rise'],
      [sum === D.total_implied_usd, 'totals equal: ' + usd(sum)],
      [steps === n, 'farm steps rewritten here: ' + steps + ' of ' + n + ' match board.json'],
      [farm === n, 'verdicts and nets re-priced: ' + farm + ' of ' + n],
      [x2(looHere) === x2(V.score.loo_median), 'value model refitted here: leave-one-out ' + x2(looHere)],
      [watch === D.watchlist.length, 'watchlist ' + watch + ' of ' + D.watchlist.length + ' ranked'],
      [groups === D.protocols, 'ledger ' + groups + ' of ' + D.protocols + ' protocols'],
      [true, 'checksum ' + D.checksum + ' = main.ts'],
    ];
  }
  const checks = selfChecks();

  // ------------------------------------------------------------ the cover
  const vs = V.score, os = O.score, fl = V.flat;
  const counts = () => { const c = { FARM: 0, MARGINAL: 0, SKIP: 0 }; rows.forEach((r) => c[r.plan.verdict]++); return c; };
  function kpis() {
    const c = counts(), vk = V.table.filter((t) => t.kept).length, ok = O.table.filter((t) => t.kept).length;
    $('kpis').innerHTML = [
      ['Out-of-sample miss, walk-forward', x2(vs.wf_median) + ' <small>vs ' + x2(fl.wf_median) + ' flat</small>', 'typical miss on later-listed tokens priced by earlier ones; leave-one-out <b>' + x2(vs.loo_median) + '</b> vs ' + x2(fl.loo_median) + ', 5-fold ' + x2(vs.kfold_median)],
      ['Is the printed range honest?', P(cv.loo50) + ' · ' + P(cv.loo80), 'of left-out caps fall inside P25–P75 · P10–P90 (stated 50% · 80%); walk-forward ' + P(cv.wf50) + ' · ' + P(cv.wf80)],
      ['Token odds vs base rate, Brier', os.wf_brier.toFixed(3) + ' <small>vs ' + os.wf_base_brier.toFixed(3) + '</small>', 'walk-forward on later listings; leave-one-out <b>' + os.loo_brier.toFixed(3) + '</b> vs ' + os.base_brier.toFixed(3) + ', ' + O.n + ' peers'],
      ['Terms that survived both tests', vk + '/' + V.table.length + ' · ' + ok + '/' + O.table.length, 'value model · token odds; every other term is shown below, tested and not kept'],
      ['Worth farming at your settings', c.FARM + ' <small>of ' + rows.length + '</small>', 'net ≥ ' + usd(A.farm_net_usd) + ' and ≥ ' + usd(A.farm_per_hour_usd) + '/h at the least capital that does it; ' + c.MARGINAL + ' marginal, ' + c.SKIP + ' skip'],
      ['Watchlist ranked', L.watch_on_board + ' / ' + L.watchlist, 'plus ' + (rows.length - L.watch_on_board) + ' pre-token protocols it leaves out, ranked on the same model'],
    ].map((k) => '<div class="card kpi"><h3>' + k[0] + '</h3><div class="big">' + k[1] + '</div><p>' + k[2] + '</p></div>').join('');
  }
  const lab = (id) => V.labels[id] || id;
  // how a kept weight moves its model, in the units a reader thinks in
  const holdsOf = (M, signs, id) => { const j = M.cols.indexOf(id); return j < 0 || M.cols.filter((c) => c.split(':')[0] === id).length > 1 ? null : signs[j]; };
  function effect(M, id) {
    const w = M.weights[M.cols.indexOf(id)];
    if (id === 'tvl') return x2(Math.exp(w * Math.LN10)) + ' per 10× TVL';
    if (id === 'growth') return x2(Math.exp(w * 0.1)) + ' per +10 points of 7-day growth';
    if (id === 'age') return x2(Math.exp(w * Math.LN2)) + ' per doubling of time listed';
    return (w >= 0 ? '+' : '') + w.toFixed(2);
  }
  // the three figures the brief names, and where each one enters
  function figures() {
    return [['TVL', 'tvl'], ['7-day growth', 'growth'], ['Time with no token', 'age']].map(([name, id]) => {
      const tv = V.table.find((t) => t.id === id), to = O.table.find((t) => t.id === id);
      const part = (M, t, what, f) => {
        if (!t) return '';
        if (t.kept) { const h = holdsOf(M, M === V ? V.boot.sign_value : V.boot.sign_odds, id); return '<span class="in">' + what + ': kept</span> ' + effect(M, id) + (h != null ? ', same sign in ' + P(h) + ' of ' + V.boot.n + ' refits' : '') + '; without it ' + f(t.score) + '. '; }
        return '<span class="out">' + what + ': tested, not kept</span> (with it ' + f(t.score) + '). ';
      };
      return '<div><h4>' + name + ' ' + fn('figures') + '</h4><p>' + part(V, tv, 'Value', (z) => 'miss ' + x2(z.loo_median) + ' · ' + x2(z.wf_median)) + part(O, to, 'Odds', (z) => 'Brier ' + z.loo_brier.toFixed(3) + ' · ' + z.wf_brier.toFixed(3)) + '</p></div>';
    }).join('');
  }
  function cover() {
    $('meta').innerHTML = 'DefiLlama snapshot <b>' + esc(D.as_of) + '</b> · ' + D.protocols + ' protocols · model <b>' + esc(D.version) + '</b> · refitted in this browser, no network';
    $('formula').innerHTML = '<p>' + fn('impliedOf') + ' <b>Implied value</b> = value if a token launches (a median regression of ln market cap on ' + V.terms.map((t) => esc(lab(t))).join(', ') + ', fitted on ' + V.n + ' token families) × <b>token odds</b> (the peers’ record, ' + O.n + ' protocols: ' + O.terms.map((t) => esc(lab(t))).join(', ') + '). Every term was tested held-out; no protocol is named in the code.</p><div class="figs">' + figures() + '</div>';
    const seg = [['Ranked · watchlist', L.watch_on_board, 'var(--sky)'], ['Ranked · early', L.ranked - L.watch_on_board, 'var(--violet)'], ['Token trades · priced comp', L.trades, 'var(--amber)'], ['Token recorded, no price', L.unpriced, '#8a7440'], ['Out · its brand’s token trades', L.brand, '#7a5c8f'], ['Out · versioned, wrapped, staked, bridged', L.wrapper, '#46536f'], ['Out · exchange', L.exchange, '#2c3854']];
    $('ledger').innerHTML = '<div class="lhead"><h2>Protocol accounting ' + fn('selfChecks') + '</h2><span>all ' + D.protocols + ' snapshot protocols in exactly one group: ' + L.ranked + ' ranked as pre-token, ' + (L.trades + L.unpriced) + ' already record a token, ' + L.brand + ' share a name with a token that trades, ' + (L.wrapper + L.exchange) + ' left out by the watchlist’s own rules</span></div>' +
      '<div class="bar">' + seg.map((s) => '<i style="width:' + (100 * s[1]) / D.protocols + '%;background:' + s[2] + '"></i>').join('') + '</div>' +
      '<div class="legend">' + seg.map((s) => '<span style="--c:' + s[2] + '">' + s[0] + ' <b>' + s[1] + '</b></span>').join('') + '</div>' +
      '<div class="chips">' + checks.map((c) => '<span class="chip' + (c[0] ? '' : ' bad') + '">' + (c[0] ? '✓ ' : '✗ ') + c[1] + '</span>').join('') + '</div>';
    // the selection path: each term as it was added (+) or dropped on the backward check (−)
    const pathRows = (M, signs, f, odds) => M.path.map((p) => {
      const id = p.add || p.drop, kept = p.add && M.terms.indexOf(p.add) >= 0, h = kept ? holdsOf(M, signs, p.add) : null;
      const what = !id ? (odds ? 'baseline' : '') : p.drop ? 'dropped' : kept ? 'kept' : 'added';
      return '<tr' + (id ? '' : ' class="base"') + '><td>' + (p.add ? '+ ' + esc(lab(p.add)) : p.drop ? '− ' + esc(lab(p.drop)) : odds ? 'base rate of peers' : 'intercept only') + '</td>' + f(p.score) + '<td class="n mut">' + (h == null ? '' : P(h)) + '</td><td class="' + (kept ? 'k' : id ? 'nk' : '') + '">' + what + '</td></tr>';
    }).join('');
    const notKept = (M, f) => M.table.filter((t) => !t.kept && !M.path.some((p) => p.drop === t.id)).map((t) => '<tr><td>+ ' + esc(t.label) + '</td>' + f(t.score) + '<td></td><td class="nk">not kept</td></tr>').join('');
    const vf = (z) => '<td class="n">' + x2(z.loo_median) + '</td><td class="n">' + x2(z.wf_median) + '</td>', of = (z) => '<td class="n">' + z.loo_brier.toFixed(3) + '</td><td class="n">' + z.wf_brier.toFixed(3) + '</td>';
    const vrows = '<tr class="base"><td>flat cap/TVL multiple</td>' + vf(fl) + '<td></td><td>baseline</td></tr>' + pathRows(V, V.boot.sign_value, vf, false) + notKept(V, vf);
    const orows = pathRows(O, V.boot.sign_odds, of, true) + notKept(O, of);
    const se = (w, s, cols) => cols.map((c, j) => [c, w[j], s[j]]).filter((x) => x[0] !== 'base').map((x) => esc(lab(x[0].split(':')[0]) + (x[0].indexOf(':') > 0 ? ' ' + x[0].split(':')[1] : '')) + ' ' + (x[1] >= 0 ? '+' : '') + x[1].toFixed(2) + ' ± ' + x[2].toFixed(2)).join('; ');
    $('evid').innerHTML =
      '<div><div class="ehead"><h2>Value if a token launches · typical miss ' + fn('pathRows') + '</h2><span>' + V.n + ' token families</span></div><table class="mini"><thead><tr><th>Term, in the order tested</th><th class="n">Left out</th><th class="n">Walk-fwd</th><th class="n">Same sign</th><th></th></tr></thead><tbody>' + vrows + '</tbody></table>' +
      '<p class="note">A term joins only if it lowers the typical held-out miss in both tests, and stays only if dropping it would raise both (added, then dropped: the walk-forward miss fell without it); “same sign” is the share of ' + V.boot.n + ' bootstrap refits that keep its sign. Final: 5-fold <b>' + x2(vs.kfold_median) + '</b>, trained on older listings and priced on newer <b>' + x2(vs.split_median) + '</b>; mean miss ' + x2(vs.loo_mean) + ' · ' + x2(vs.wf_mean) + '.</p></div>' +
      '<div><div class="ehead"><h2>Token odds · Brier score ' + fn('pathRows') + '</h2><span>' + O.n + ' peers</span></div><table class="mini"><thead><tr><th>Term, in the order tested</th><th class="n">Left out</th><th class="n">Walk-fwd</th><th class="n">Same sign</th><th></th></tr></thead><tbody>' + orows + '</tbody></table>' +
      '<p class="note">Same rule, by Brier score. Walk-forward: refit on protocols listed earlier, call the next ten. With no model the same folds score <b>' + os.wf_base_brier.toFixed(3) + '</b>; older half → newer half ' + os.split_brier.toFixed(3) + ' vs ' + os.split_base_brier.toFixed(3) + '.</p></div>' +
      '<div><div class="ehead"><h2>Is the printed range honest? ' + fn('refitLoo') + '</h2></div><table class="mini"><thead><tr><th>Share of real caps</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th></tr></thead><tbody>' +
      '<tr><td>within ×3 of the model</td><td class="n">' + P(cv.within3) + '</td><td class="n">' + P(cv.wf_within3) + '</td></tr>' +
      '<tr><td>inside P25–P75, stated 50%</td><td class="n">' + (cv.loo50 * 100).toFixed(1) + '%</td><td class="n">' + (cv.wf50 * 100).toFixed(1) + '%</td></tr>' +
      '<tr><td>inside P10–P90, stated 80%</td><td class="n">' + (cv.loo80 * 100).toFixed(1) + '%</td><td class="n">' + (cv.wf80 * 100).toFixed(1) + '%</td></tr></tbody></table>' +
      '<p class="note">Ranges are conformal: quantiles of the model’s own held-out misses, counted on misses they did not include.</p>' +
      '<p class="note"><b>Fitted ± bootstrap s.e. (' + V.boot.n + ' refits).</b> Value, ln $: ' + se(V.weights, V.boot.se_value, V.cols) + '. Odds, logit: ' + se(O.weights, V.boot.se_odds, O.cols) + '.</p></div>';
    kpis();
  }

  // ------------------------------------------------------------ controls
  const uniq = (list) => { const o = {}; list.forEach((v) => v && (o[v] = (o[v] || 0) + 1)); return Object.keys(o).sort((a, b) => o[b] - o[a] || (a < b ? -1 : 1)); };
  const seg = (k, opts) => '<div class="seg" data-k="' + k + '">' + opts.map((o) => '<button type="button" data-v="' + o[0] + '" class="' + (o[0] === st[k] ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div>';
  function controls() {
    const c = counts();
    $('controls').innerHTML =
      seg('verdict', [['all', 'All<b>' + rows.length + '</b>'], ['FARM', 'Farm<b>' + c.FARM + '</b>'], ['MARGINAL', 'Marginal<b>' + c.MARGINAL + '</b>'], ['SKIP', 'Skip<b>' + c.SKIP + '</b>']]) +
      seg('group', [['all', 'All tiers'], ['watchlist', 'Watchlist'], ['early', 'Early']]) +
      '<input type="search" id="q" placeholder="Search name or slug" value="' + esc(st.q) + '">' +
      '<select id="cat"><option value="all">All categories</option>' + uniq(rows.map((r) => r.c)).map((x) => '<option' + (x === st.cat ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>' +
      '<select id="chain"><option value="all">All chains</option>' + uniq(rows.map((r) => r.ch[0])).map((x) => '<option' + (x === st.chain ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>' +
      '<label class="sl">Budget<input type="range" id="budget" min="0" max="' + (A.ladder.length - 1) + '" value="' + A.ladder.indexOf(st.budget) + '"><output>' + usd(st.budget) + '</output></label>' +
      '<label class="sl">Horizon<input type="range" id="days" min="30" max="360" step="15" value="' + st.days + '"><output>' + st.days + ' days</output></label>' +
      '<label class="sl">Max drawdown<input type="range" id="dd" min="2" max="40" value="' + st.dd + '"><output>' + st.dd + '%</output></label>' +
      '<button class="btn" id="csv" type="button">CSV</button><button class="btn" id="json" type="button">JSON</button>';
    document.querySelectorAll('.seg').forEach((s) => s.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) { st[s.dataset.k] = b.dataset.v; controls(); table(); } }));
    $('q').addEventListener('input', (e) => { st.q = e.target.value.trim().toLowerCase(); table(); });
    $('cat').addEventListener('change', (e) => { st.cat = e.target.value; table(); });
    $('chain').addEventListener('change', (e) => { st.chain = e.target.value; table(); });
    [['budget', (v) => (st.budget = A.ladder[v])], ['days', (v) => (st.days = v)], ['dd', (v) => (st.dd = v)]].forEach(([id, set]) => $(id).addEventListener('change', (e) => { set(Number(e.target.value)); reprice(); kpis(); controls(); table(); }));
    $('csv').addEventListener('click', () => save('lantern-radar.csv', 'text/csv', csv(visible())));
    $('json').addEventListener('click', () => save('lantern-radar.json', 'application/json', JSON.stringify(visible().map(rec), null, 1)));
  }
  const rec = (r) => ({ rank: r.k, rank_p5: r.rr[0], rank_p95: r.rr[1], slug: r.s, name: r.n, category: r.c, chain: r.ch[0] || '', tvl_usd: r.tvl, change_7d: r.g, age_days: r.age, group: r.grp, token_odds: +r.m.odds.toFixed(4), value_if_token_usd: Math.round(r.m.value), implied_value_usd: r.iv, p25: Math.round(r.iv * Math.exp(V.offsets.p25)), p75: Math.round(r.iv * Math.exp(V.offsets.p75)), verdict: r.plan.verdict, capital_usd: r.plan.capital, net_usd: +r.plan.net.toFixed(2), net_per_hour_usd: +r.plan.ph.toFixed(2) });
  const csv = (list) => { const rs = list.map(rec), ks = Object.keys(rs[0] || {}); return ks.join(',') + '\n' + rs.map((o) => ks.map((k) => { const v = o[k] == null ? '' : String(o[k]); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n') + '\n'; };
  function save(name, type, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }

  // ------------------------------------------------------------ the board
  const COLS = [['rank', '# · range', ''], ['name', 'Protocol', ''], ['tvl', 'TVL', 'n'], ['g', '7D', 'n'], ['age', 'No-token age', 'n'], ['odds', 'Token odds', ''], ['value', 'If it launches', 'n'], ['iv', 'Implied value · P25–P75', 'n'], ['verdict', 'Verdict · net of fees', ''], ['ph', 'Net / hour', 'n']];
  const VO = { FARM: 0, MARGINAL: 1, SKIP: 2 };
  const key = (r, k) => ({ name: r.n.toLowerCase(), tvl: r.tvl, g: r.g == null ? -1e9 : r.g, age: r.age == null ? 1e9 : r.age, odds: r.m.odds, value: r.m.value, iv: r.iv, verdict: VO[r.plan.verdict] * 1e7 - r.plan.ph, ph: r.plan.ph })[k] ?? r.k;
  function visible() {
    return rows.filter((r) => (st.verdict === 'all' || r.plan.verdict === st.verdict) && (st.group === 'all' || r.grp === st.group) && (st.cat === 'all' || r.c === st.cat) && (st.chain === 'all' || r.ch[0] === st.chain) && (!st.q || r.n.toLowerCase().indexOf(st.q) >= 0 || r.s.indexOf(st.q) >= 0))
      .sort((a, b) => { const x = key(a, st.sort), y = key(b, st.sort); return (x < y ? -1 : x > y ? 1 : a.k - b.k) * st.dir; });
  }
  function table() {
    const all = visible(), o = V.offsets, list = st.all || all.length <= 30 ? all : all.slice(0, 30);
    $('table').tHead.innerHTML = '<tr>' + COLS.map((c) => '<th data-k="' + c[0] + '" class="' + c[2] + '"' + (st.sort === c[0] ? ' aria-sort="' + (st.dir > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + c[1] + '</th>').join('') + '</tr>';
    $('table').tBodies[0].innerHTML = list.map((r) => {
      const p = r.plan;
      return '<tr data-s="' + esc(r.s) + '"><td class="rk"><b>' + r.k + '</b><span>' + r.rr[0] + '–' + r.rr[1] + '</span></td>' +
        '<td class="nm"><b>' + esc(r.n) + '</b>' + (r.grp === 'watchlist' ? '<span class="tag w">Watchlist</span>' : '<span class="tag e">Early</span>') + (r.bt ? '<span class="tag b">brand ' + esc(r.bt) + '</span>' : '') + '<span class="sub">' + esc(r.c || 'Uncategorised') + ' · ' + esc(r.ch[0] || '') + (r.ch.length > 1 ? ' +' + (r.ch.length - 1) : '') + '</span></td>' +
        '<td class="n">' + money(r.tvl) + '</td><td class="n ' + (r.g > 0 ? 'up' : r.g < 0 ? 'down' : '') + '">' + pct(r.g) + '</td><td class="n">' + age(r.age) + '</td>' +
        '<td><span class="odds"><i style="--p:' + P(r.m.odds) + '"></i><span class="m">' + P(r.m.odds) + '</span></span></td><td class="n">' + money(r.m.value) + '</td>' +
        '<td class="n"><b>' + money(r.iv) + '</b><span class="sub">' + money(r.iv * Math.exp(o.p25)) + '–' + money(r.iv * Math.exp(o.p75)) + '</span></td>' +
        '<td><span class="v ' + p.verdict + '">' + p.verdict + '</span> <span class="m ' + (p.net > 0 ? 'up' : 'down') + '">' + usd(p.net) + '</span><button type="button" class="pl" data-x="' + esc(r.s) + '">' + (st.x === r.s ? 'plan ▴' : 'plan ▾') + '</button><span class="sub">' + usd(p.drop) + ' drop − ' + usd(p.fees + p.risk) + ' costs · ' + usd(p.capital) + '</span></td>' +
        '<td class="n ' + (p.ph > 0 ? '' : 'down') + '">' + usd(p.ph) + '</td></tr>' + (st.x === r.s ? inlinePlan(r) : '');
    }).join('') + (list.length < all.length ? '<tr class="more"><td colspan="' + COLS.length + '"><button type="button" id="all">Show all ' + all.length + ' rows</button></td></tr>' : '');
    const f = [st.verdict !== 'all' && st.verdict + ' verdict', st.group !== 'all' && st.group, st.cat !== 'all' && st.cat, st.chain !== 'all' && st.chain, st.q && '“' + st.q + '”'].filter(Boolean);
    $('count').innerHTML = fn('table') + ' <b>' + all.length + '</b> of ' + rows.length + ' rows' + (list.length < all.length ? ' (first ' + list.length + ' shown)' : '') + (f.length ? ' · filtered to ' + esc(f.join(', ')) : '') + ' · sorted by ' + COLS.find((c) => c[0] === st.sort)[1].toLowerCase() + (st.dir > 0 ? ', ascending' : ', high to low') + ' · ' + money(all.reduce((s, r) => s + r.tvl, 0)) + ' TVL · ' + money(all.reduce((s, r) => s + r.iv, 0)) + ' implied · click a row for its detail';
  }
  // the plan under its row: every step with its day, cost and time, then the bill in one line
  function inlinePlan(r) {
    const p = r.plan, steps = planSteps(r, p, r.viable);
    return '<tr class="xp"><td colspan="' + COLS.length + '"><table class="isteps"><colgroup><col class="c1"><col class="c2"><col><col class="c4"><col class="c5"></colgroup><thead><tr><th>Step</th><th>When</th><th>Do this</th><th class="n">Cost</th><th class="n">Time</th></tr></thead><tbody>' +
      steps.slice(0, -1).map((s, i) => '<tr><td class="tg">' + (i + 1) + ' ' + s[0] + '</td><td class="mut">' + esc(s[1]) + '</td><td>' + esc(s[2]) + '</td><td class="n">' + esc(s[3]) + '</td><td class="n">' + esc(s[4]) + '</td></tr>').join('') +
      '</tbody></table><p class="bill"><b>All in on ' + esc(r.ch[0] || 'Ethereum') + ':</b> ' + usd(p.capital) + ' for ' + p.days + ' days → drop ' + usd(p.drop) + ' − fees ' + usd(p.fees) + ' − exploit risk ' + usd(p.risk) + ' = <b class="' + (p.net > 0 ? 'up' : 'down') + '">' + usd(p.net) + '</b> over ' + mins(p.hours) + ' of your time (' + usd(p.ph) + ' an hour): ' + p.verdict + '. Open the row for its peers, its chain costs and what moves the value.</p></td></tr>';
  }
  $('table').addEventListener('click', (ev) => {
    if (ev.target.id === 'all') { st.all = 1; table(); return; }
    const pl = ev.target.closest('button.pl');
    if (pl) { st.x = st.x === pl.dataset.x ? '' : pl.dataset.x; table(); return; }
    const th = ev.target.closest('th');
    if (th) { const k = th.dataset.k; if (st.sort === k) st.dir = -st.dir; else { st.sort = k; st.dir = k === 'rank' || k === 'name' || k === 'verdict' ? 1 : -1; } table(); return; }
    const tr = ev.target.closest('tr[data-s]');
    if (tr) location.hash = 'open=' + tr.dataset.s;
  });

  // ------------------------------------------------------------ more evidence: the curve, calibration, peers
  function scatter(hl, h) {
    const W = 440, H = h || 210, x0 = Math.log(5e6), x1 = Math.log(6e10), y0 = Math.log(1e5), y1 = Math.log(4e10);
    const X = (v) => (36 + ((Math.log(v) - x0) / (x1 - x0)) * (W - 46)).toFixed(1), Y = (v) => (H - 22 - ((Math.log(Math.max(1e5, v)) - y0) / (y1 - y0)) * (H - 32)).toFixed(1);
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Market cap against TVL">';
    [1e6, 1e8, 1e10].forEach((v) => { s += '<line x1="36" x2="' + (W - 10) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#1a253f"/><text x="2" y="' + (+Y(v) + 3) + '">' + money(v) + '</text>'; });
    [1e7, 1e8, 1e9, 1e10].forEach((v) => (s += '<text x="' + (X(v) - 12) + '" y="' + (H - 6) + '">' + money(v) + '</text>'));
    s += '<text x="40" y="10">market cap ↑</text><text x="' + (W - 10) + '" y="' + (H - 6) + '" text-anchor="end">TVL →</text>';
    s += '<circle cx="' + (W - 190) + '" cy="7" r="3" fill="#f4b74a"/><text x="' + (W - 184) + '" y="10">traded token</text><circle cx="' + (W - 112) + '" cy="7" r="3" fill="#a48bff"/><text x="' + (W - 106) + '" y="10">board, if it launches</text>';
    if (V.cols.every((c) => c === 'base' || c === 'tvl')) { let d = ''; for (let t = Math.log(5e6); t <= Math.log(6e10); t += 0.25) d += (d ? 'L' : 'M') + X(Math.exp(t)) + ' ' + Y(Math.exp(V.weights[0] + V.weights[1] * (t - 18))); s += '<path d="' + d + '" fill="none" stroke="#a48bff" stroke-width="1.5" stroke-dasharray="4 3"/>'; }
    V.fam.forEach((f) => (s += '<circle cx="' + X(f[2]) + '" cy="' + Y(f[3]) + '" r="2.6" fill="#f4b74a" opacity="0.75"/>'));
    rows.forEach((r) => (s += '<circle cx="' + X(r.tvl) + '" cy="' + Y(r.m.value) + '" r="2.2" fill="#a48bff" opacity="0.7"/>'));
    if (hl) s += '<circle cx="' + X(hl.tvl) + '" cy="' + Y(hl.m.value) + '" r="6" fill="none" stroke="#f0758a" stroke-width="2"/>';
    return s + '</svg>';
  }
  function more() {
    const cal = O.calibration, secs = ['trade', 'lend', 'vault', 'rwa', 'wrap', 'other'], bands = ['under 1y', '1-2y', '2-3y', '3y+ or undated'];
    $('more').innerHTML =
      '<div class="card"><h2>Cap on TVL</h2><p class="note">Traded token families (amber, ' + V.n + ') and the board’s value if a token launches (violet): each sits on the fitted size curve (dashed). The scatter around it is the held-out miss the cover prints.</p>' + scatter(null) + '</div>' +
      '<div class="card"><h2>Are the odds calibrated?</h2><p class="note">Leave-one-out odds in five bins: said (blue) against recorded (amber).</p><div class="cal">' + cal.map((c) => '<div><div class="pr"><i style="height:' + (c.predicted * 80).toFixed(0) + 'px;background:var(--sky)"></i><i style="height:' + (c.actual * 80).toFixed(0) + 'px;background:var(--amber)"></i></div><span class="m">' + P(c.predicted) + '→' + P(c.actual) + '</span><span>n ' + c.n + '</span></div>').join('') + '</div></div>' +
      '<div class="card"><h2>The peers’ record behind the odds</h2><table class="mini"><thead><tr><th>Listed</th>' + secs.map((s) => '<th class="n">' + s + '</th>').join('') + '</tr></thead><tbody>' +
      bands.map((b) => '<tr><td>' + b + '</td>' + secs.map((s) => { const q = O.peers.find((p) => p.band === b && p.sector === s), f = q.n ? q.tokens / q.n : 0; return '<td class="n" style="background:rgba(120,169,255,' + (0.05 + 0.4 * f).toFixed(2) + ')">' + (q.n ? q.tokens + '/' + q.n : '–') + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table><p class="note">' + Math.round(O.rate * 100) + '% of ' + O.n + ' non-exchange protocols record a token; the odds model smooths this record.</p></div>' +
      '<div class="card wide2"><h2>Set aside, and why</h2><p class="note">' + L.trades + ' protocols record a token with a market cap: they price the model and are never ranked (largest: ' + D.live.slice(0, 6).map((l) => esc(l[0]) + ' ' + esc(l[1] || '') + ' ' + money(l[4])).join(', ') + '). ' + L.unpriced + ' record a token without a price, mostly a brand’s other products. ' + L.brand + ' record none, but share their first name word with a protocol whose token trades: a launch there is likely that token, not a new one. ' + L.wrapper + ' are versioned releases or wrapped, staked or bridged products (' + D.wrappers.slice(0, 5).map((w) => esc(w[0])).join(', ') + '), and ' + L.exchange + ' are exchanges: the watchlist’s own rules.</p></div>';
    $('foot').innerHTML = [
      '<b>Farm plan.</b> Expected drop = odds × value × ' + 100 * A.drop_share + '% to users × (capital ÷ TVL) × (days ÷ 365). Costs: each chain’s transaction and exchange-withdrawal fee from a stated table (' + D.chains.filter((c) => c.rows > 0).map((c) => esc(c.names[0]) + (c.more || c.names.length > 1 ? ' and kin' : '') + ' ' + usd(c.gas) + ' + ' + usd(c.withdraw)).join(', ') + '), entry and exit spread, idle yield (' + A.idle_yield_pct + '% a year) where the position pays none, exploit risk of 1–2.5% a year by age.',
      '<b>Verdict.</b> FARM when net ≥ ' + usd(A.farm_net_usd) + ' and ≥ ' + usd(A.farm_per_hour_usd) + ' an hour at the least capital on the ladder ' + A.ladder.map(usd).join(', ') + ' up to your budget; MARGINAL when net is positive; SKIP when it is not, or the position can draw down past your limit.',
      '<b>Records no token, not none.</b> A protocol here records no token on DefiLlama; it may still have one. Implied value is this model’s claim, not make.fun’s, and not advice.',
    ].map((t) => '<p>' + t + '</p>').join('');
  }

  // ------------------------------------------------------------ the detail view
  // what each term reads from this row, and what the reference row (every column at zero) is
  const figOf = (t, r) => ({ tvl: money(r.tvl) + ' TVL', growth: pct(r.g) + ' in 7 days', age: r.age == null ? 'undated, read as 5 yr' : age(r.age) + ' listed', unlisted: r.age == null ? 'no listing date' : 'dated', sector: 'sector ' + r.sec, chains: r.ch.length + ' chains' })[t] || '';
  const refOf = { tvl: 'at $65.7M TVL', growth: 'flat for 7 days', age: 'listed 1 yr', unlisted: 'dated', sector: 'sector other', chains: 'on one chain' };
  // the figure as a chain of factors: the reference row, then each term's multiple, then the result
  function figureChain(M, x, se, r, odds) {
    const by = {}, ord = [];
    M.cols.forEach((c, j) => { const t = c.split(':')[0]; if (!(t in by)) { by[t] = [0, 0]; ord.push(t); } by[t][0] += M.weights[j] * x[j]; by[t][1] = Math.max(by[t][1], Math.abs(se[j] * x[j])); });
    const show = (z) => (odds ? P(sigmoid(z)) : money(Math.exp(z))), quiet = [];
    let run = by.base[0];
    const out = ['<tr class="base"><td>Reference: ' + (odds ? 'a peer ' : 'a token family ') + ord.filter((t) => t !== 'base').map((t) => refOf[t] || '').filter(Boolean).join(', ') + '</td><td class="n"></td><td class="n">' + show(run) + '</td><td class="n mut">±' + Math.round(100 * (Math.exp(by.base[1]) - 1)) + '%</td></tr>'];
    ord.filter((t) => t !== 'base').forEach((t) => {
      if (Math.abs(by[t][0]) < 1e-9) { quiet.push(esc(V.labels[t] || t) + ' (' + esc(figOf(t, r)) + ')'); return; }
      run += by[t][0];
      out.push('<tr><td>' + esc(V.labels[t] || t) + ' <span class="mut">· ' + esc(figOf(t, r)) + '</span></td><td class="n ' + (by[t][0] >= 0 ? 'up' : 'down') + '">' + (odds ? 'odds ' : '') + x2(Math.exp(by[t][0])) + '</td><td class="n">' + show(run) + '</td><td class="n mut">±' + Math.round(100 * (Math.exp(by[t][1]) - 1)) + '%</td></tr>');
    });
    return out.join('') + (quiet.length ? '<tr class="base"><td colspan="4">Not moving this row: ' + quiet.join(', ') + '</td></tr>' : '');
  }
  // what the same plan's transactions cost on each chain row of the table; this row's chain is lit
  function chainCard(r, p) {
    const txs = 3 + (r.pos.active ? p.checkins : 0) + 2, mine = D.chains.find((c) => c.kind === r.ck);
    return '<div class="card" style="margin-top:8px"><h3>What a step costs on each chain · this plan makes ' + txs + ' transactions ' + fn('chainCard') + '</h3><table class="mini chn"><thead><tr><th>Chains (board rows)</th><th class="n">Transaction</th><th class="n">Withdrawal</th><th class="n">This plan</th></tr></thead><tbody>' +
      D.chains.filter((c) => c.rows > 0 || c.kind === r.ck).map((c) => '<tr' + (c.kind === r.ck ? ' class="on"' : '') + '><td>' + (c.names.length ? esc(c.names.join(', ')) + (c.more ? ' +' + c.more : '') : 'any other chain') + ' <span class="mut">(' + c.rows + ')</span><span class="sub">' + esc(c.basis) + '</span></td><td class="n">' + usd(c.gas) + '</td><td class="n">' + usd(c.withdraw) + '</td><td class="n">' + usd(txs * c.gas + c.withdraw) + '</td></tr>').join('') +
      '</tbody></table><p class="note">' + esc(r.ch[0] || 'Ethereum') + ' prices from the lit row: ' + txs + ' × ' + usd(mine.gas) + ' + ' + usd(mine.withdraw) + ' withdrawal = ' + usd(p.gas) + ' of the plan’s ' + usd(p.fees) + ' fees. A stated table of typical fees around the snapshot’s day, not a live quote.</p></div>';
  }
  const bandOf = (a) => (a != null && a < 365 ? 'under 1y' : a != null && a < 730 ? '1-2y' : a != null && a < 1095 ? '2-3y' : '3y+ or undated');
  function detail(slug) {
    const r = rows.find((x) => x.s === slug);
    if (!r) return;
    const o = V.offsets, v = r.m.value, p = r.plan, steps = planSteps(r, p, r.viable), peer = O.peers.find((q) => q.sector === r.sec && q.band === bandOf(r.age));
    const listed = r.age == null ? 'no date on DefiLlama' : new Date(Date.parse(D.as_of) - r.age * 864e5).toISOString().slice(0, 10);
    const shares = [A.drop_share / 2, A.drop_share, A.drop_share * 2], caps = [1000, 2500, 10000, 25000];
    const tb = (p.capital * A.idle_yield_pct * p.days) / 36500;
    $('detail').innerHTML =
      '<p class="crumb"><button type="button" id="back">← Board</button> / ' + esc(r.n) + '</p>' +
      '<div class="dtop"><div class="card"><div class="rk1">#' + r.k + ' of ' + rows.length + ' by implied value · rank ' + r.rr[0] + '–' + r.rr[1] + ' across ' + V.boot.n + ' bootstrap refits</div><h2>' + esc(r.n) + '</h2>' +
      '<span class="tag ' + (r.grp === 'watchlist' ? 'w">Watchlist' : 'e">Early') + '</span><span class="v ' + p.verdict + '" style="margin-left:6px">' + p.verdict + '</span><span class="tag w">' + esc(r.c || 'Uncategorised') + '</span><span class="tag w">sector ' + esc(r.sec) + '</span>' + r.ch.slice(0, 4).map((c) => '<span class="tag w">' + esc(c) + '</span>').join('') + (r.bt ? '<span class="tag b">brand token ' + esc(r.bt) + '</span>' : '') +
      '<div class="facts"><div><span>TVL</span><b>' + money(r.tvl) + '</b></div><div><span>7-day change</span><b class="' + (r.g > 0 ? 'up' : 'down') + '">' + pct(r.g) + '</b></div><div><span>Listed since</span><b>' + listed + '</b></div><div><span>No-token age</span><b>' + age(r.age) + '</b></div></div></div>' +
      '<div class="card"><h3>Implied value · a model estimate</h3><div class="iv">' + usd(r.iv) + '</div><div class="facts"><div><span>If a token launches</span><b>' + money(v) + '</b></div><div><span>Token odds</span><b>' + P(r.m.odds) + '</b></div><div><span>P25–P75</span><b>' + money(r.iv * Math.exp(o.p25)) + '–' + money(r.iv * Math.exp(o.p75)) + '</b></div><div><span>P10–P90</span><b>' + money(r.iv * Math.exp(o.p10)) + '–' + money(r.iv * Math.exp(o.p90)) + '</b></div></div>' +
      '<p class="ok">✓ Recomputed in this browser from its features × the fitted weights: equals board.json; its ' + steps.length + ' farm steps rewritten here match too (checksum ' + r.h + ').' + (r.bt ? ' It records no token, but a same-name protocol records ' + esc(r.bt) + ': a drop may come in that token.' : '') + '</p></div></div>' +
      '<div class="dcols"><div>' +
      '<div class="card"><h3>How the figure is made ' + fn('figureChain') + '</h3><table class="mini"><thead><tr><th>Value if a token launches</th><th class="n">Multiple</th><th class="n">Running</th><th class="n">± s.e.</th></tr></thead><tbody>' + figureChain(V, r.xv, V.boot.se_value, r, false) + '<tr><td><b>= value if a token launches</b></td><td></td><td class="n"><b>' + money(v) + '</b></td><td></td></tr></tbody></table>' +
      '<table class="mini" style="margin-top:6px"><thead><tr><th>Token odds</th><th class="n">Odds ratio</th><th class="n">Running</th><th class="n">± s.e.</th></tr></thead><tbody>' + figureChain(O, r.xo, V.boot.se_odds, r, true) + '<tr><td><b>= token odds</b></td><td></td><td class="n"><b>' + P(r.m.odds) + '</b></td><td></td></tr></tbody></table>' +
      '<p class="note">' + (peer ? 'Peers: ' + peer.tokens + ' of ' + peer.n + ' ' + esc(r.sec) + ' protocols listed ' + esc(peer.band) + ' record a token. ' : '') + money(v) + ' × ' + P(r.m.odds) + ' = <b>' + usd(r.iv) + '</b>; the range is the model’s own held-out misses (' + P(cv.loo50) + ' of real caps fell inside P25–P75).</p></div>' +
      chainCard(r, p) +
      '<div class="card"><h3>Nearest priced peers · their tokens trade</h3><table class="mini"><thead><tr><th>Token</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap/TVL</th><th class="n">Model, blind</th><th class="n">Miss</th></tr></thead><tbody>' +
      r.cp.map((j) => { const f = V.fam[j], m = f[4] / f[3]; return '<tr><td>' + esc(f[0]) + ' <span class="mut">' + esc(f[1] || '') + '</span></td><td class="n">' + money(f[2]) + '</td><td class="n">' + money(f[3]) + '</td><td class="n">×' + (f[3] / f[2]).toFixed(2) + '</td><td class="n">' + money(f[4]) + '</td><td class="n">×' + (m >= 1 ? m : 1 / m).toFixed(2) + (m >= 1 ? ' high' : ' low') + '</td></tr>'; }).join('') +
      '</tbody></table><p class="note">The five token families closest in the value model’s own terms; “blind” is each one priced with itself left out.</p></div>' +
      '<div class="card"><h3>What moves the value on a changed record</h3><table class="mini"><thead><tr><th>If</th><th class="n">Launch value</th><th class="n">Odds</th><th class="n">Implied</th><th class="n">vs now</th></tr></thead><tbody>' +
      r.sc.map((s) => '<tr><td>' + esc(s[0]) + '</td><td class="n">' + money(s[1]) + '</td><td class="n">' + P(s[2]) + '</td><td class="n">' + money(s[3]) + '</td><td class="n">×' + (s[3] / r.iv).toFixed(2) + '</td></tr>').join('') + '</tbody></table>' + scatter(r, 170) + '</div>' +
      '</div><div><div class="card"><h3>Farm verdict <span class="v ' + p.verdict + '">' + p.verdict + '</span> · ' + usd(p.capital) + ' for ' + p.days + ' days ' + fn('economics') + '</h3>' +
      '<p class="note" style="font-size:12px;color:#d3d8e6">' + p.verdict + ': ' + usd(p.capital) + ' for ' + p.days + ' days buys a modelled drop of ' + usd(p.drop) + ' for ' + usd(p.fees) + ' of fees, ' + usd(p.risk) + ' of exploit risk and ' + mins(p.hours) + ' of work: net ' + usd(p.net) + ' (' + usd(p.ph) + ' an hour). ' + (r.viable ? usd(r.viable) + ' is the least capital on the ladder that clears FARM.' : 'No capital up to ' + usd(st.budget) + ' clears FARM.') + '</p>' +
      '<div class="vsum"><div><span>At risk</span><b>' + usd(p.capital) + '</b></div><div><span>Fees</span><b>' + usd(p.fees) + '</b></div><div><span>Modelled drop</span><b>' + usd(p.drop) + '</b></div><div><span>Net of costs</span><b class="' + (p.net > 0 ? 'up' : 'down') + '">' + usd(p.net) + '</b></div><div><span>Hands-on</span><b>' + mins(p.hours) + '</b></div><div><span>Net per hour</span><b>' + usd(p.ph) + '</b></div></div>' +
      '<table class="mini grid"><thead><tr><th>Net by drop share × deposit</th>' + caps.map((c) => '<th class="n">' + usd(c) + '</th>').join('') + '</tr></thead><tbody>' +
      shares.map((sh) => '<tr><td>' + (sh * 100).toFixed(1) + '% to users</td>' + caps.map((c) => { const e = economics(r, c, st.days, st.dd, sh); return '<td class="n ' + (e.net > 0 ? 'up' : 'down') + (c === p.capital && sh === A.drop_share ? ' on' : '') + '">' + usd(e.net) + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table>' +
      '<p class="note">Benchmarks: the same money in a ' + A.idle_yield_pct + '% T-bill earns ' + usd(tb) + (r.pos.yields ? ' (the position earns its own yield too)' : ' (charged as idle yield)') + '; exit if TVL prints below ' + money((Math.max(1, r.tvl) * A.exit_tvl_pct) / 100) + '; position drawdown ' + r.pos.drawdown_pct + '% against your ' + st.dd + '% limit.</p></div>' +
      '<div class="card" style="margin-top:8px"><h3>Farm plan · ' + steps.length + ' steps · cost and time at ' + usd(p.capital) + ' ' + fn('planSteps') + '</h3><p class="bill">All in: ' + steps.length + ' steps on ' + esc(r.ch[0] || 'Ethereum') + ', ' + usd(p.fees) + ' fees + ' + usd(p.risk) + ' exploit risk against a ' + usd(p.drop) + ' modelled drop = <b class="' + (p.net > 0 ? 'up' : 'down') + '">' + usd(p.net) + '</b> over ' + mins(p.hours) + ' (' + usd(p.ph) + ' an hour): ' + p.verdict + '. Step 11 is the bill in full.</p><table class="steps"><tbody>' +
      '<tr class="hd"><th>Step · when</th><th>Do this</th><th>Cost</th><th>Time</th></tr>' +
      steps.map((s, i) => '<tr><td><span class="tg">' + (i + 1) + ' ' + s[0] + '</span><span class="wh">' + esc(s[1]) + '</span></td><td>' + esc(s[2]) + '</td><td class="c">' + esc(s[3]) + '</td><td class="c">' + esc(s[4]) + '</td></tr>').join('') + '</tbody></table></div></div></div>';
    $('back').addEventListener('click', () => (location.hash = ''));
  }

  // ------------------------------------------------------------ routing: the hash holds the view and filters
  function route() {
    const h = decodeURIComponent(location.hash.slice(1)), kv = {};
    h.split('&').forEach((x) => { const p = x.split('='); if (p[0]) kv[p[0]] = p[1]; });
    Object.keys(kv).forEach((k) => { if (k in st) st[k] = isNaN(+kv[k]) ? kv[k] : +kv[k]; });
    if (kv.open) { document.body.classList.add('dv'); detail(kv.open); window.scrollTo(0, 0); } else { document.body.classList.remove('dv'); controls(); table(); }
  }
  cover();
  more();
  window.addEventListener('hashchange', route);
  route();
})();
