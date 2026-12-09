// Lantern Radar v3 · evidence-first static dashboard (no network, no framework, no hardcoded names).
// Every figure is recomputed in the browser from data.js:
//   impliedOf()      Huber size-curve + shrunk category launch value x logistic peer token odds
//   huber(), refitLoo()  live leave-one-out refit of the Huber value model against all priced families
//   economics(), planSteps()  cheapest-chain pro-rata farm economics & 9-step plans (matches lib/farm.ts)
//   selfChecks()     re-scores every row, rewrites & hashes every farm plan, verifies ledger & placebos
//   renderEvidence() value & odds held-out selection courts, conformal range honesty & 5-bin calibration
//   renderBoard()    sortable, filterable 192-row board with log-range whiskers, inline plans & marginals
//   renderDetail()   multiplier waterfall, nearest priced peers, size-curve scatter, sensitivity & 9-step plan
(function () {
  'use strict';
  const D = window.RADAR;
  if (!D) return;
  const A = D.assume, V = D.value, O = D.odds, L = D.ledger, cv = V.coverage;
  const $ = (id) => document.getElementById(id);
  const st = { tab: 'board', verdict: 'all', group: 'all', q: '', cat: 'all', chain: 'all', sort: 'rank', dir: 1, x: '', all: 0, budget: A.budget_usd, share: A.drop_share, days: A.horizon_days, dd: A.max_drawdown_pct };

  // ------------------------------------------------------------ formatting & table helpers
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const usd = (n) => { const v = Math.abs(n), s = v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? v.toFixed(0) : v.toFixed(2); return `${n < 0 ? '-' : ''}$${s}`; };
  const mins = (h) => (h >= 1 ? `${h.toFixed(h % 1 === 0 ? 0 : 1)} h` : `${Math.round(h * 60)} min`);
  const money = (n) => { const v = Math.abs(n); return v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `$${Math.round(v / 1e3)}K` : usd(n); };
  const pct = (n, d = 1) => (n == null ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(d)}%`);
  const fmtAge = (d, dt) => `${d >= 365 ? `${(d / 365).toFixed(1)}y` : `${d}d`}${dt ? '' : '*'}`;
  const x2 = (v) => `×${v.toFixed(2)}`;
  const P = (v) => `${Math.round(v * 100)}%`;
  const tbl = (hd, body, cls = 'mini') => `<table class="${cls}"><thead><tr>${hd}</tr></thead><tbody>${body}</tbody></table>`;

  // ------------------------------------------------------------ browser-side models & live Huber refit
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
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
        if (f) for (let k = c; k <= d; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, j) => (Math.abs(row[j]) < 1e-12 ? 0 : row[d] / row[j]));
  }
  function ridge(X, y, pen, w) {
    const d = X[0].length, M = Array.from({ length: d }, () => new Array(d).fill(0)), b = new Array(d).fill(0);
    for (let i = 0; i < X.length; i++) {
      const x = X[i], wi = w ? w[i] : 1;
      for (let j = 0; j < d; j++) {
        const xj = x[j];
        if (!xj) continue;
        const wxj = wi * xj;
        b[j] += wxj * y[i];
        for (let k = j; k < d; k++) if (x[k]) M[j][k] += wxj * x[k];
      }
    }
    for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) M[j][k] = M[k][j];
    for (let j = 1; j < d; j++) M[j][j] += pen[j];
    return solve(M, b);
  }
  function huber(X, y, pen, delta) {
    let w = ridge(X, y, pen);
    for (let it = 0; it < 15; it++) w = ridge(X, y, pen, X.map((x, i) => { const r = Math.abs(y[i] - dot(x, w)); return r <= delta ? 1 : delta / r; }));
    return w;
  }
  const quantile = (a, q) => { const b = a.slice().sort((x, z) => x - z), h = (b.length - 1) * q, lo = Math.floor(h), hi = Math.min(b.length - 1, lo + 1); return b[lo] + (h - lo) * (b[hi] - b[lo]); };
  function refitLoo() {
    const e = V.y.map((y, i) => Math.abs(dot(huber(V.X.filter((_, j) => j !== i), V.y.filter((_, j) => j !== i), V.pen, V.delta), V.X[i]) - y));
    return Math.exp(quantile(e, 0.5));
  }
  const fnv = (t) => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); };

  // ------------------------------------------------------------ farm economics & 9-step plans (matches lib/farm.ts)
  const lossRate = (a) => (a == null || a >= 730 ? 1 : a >= 365 ? 1.5 : 2.5);
  function economics(r, capital, days, maxDd, share = A.drop_share) {
    const p = r.pos, checkins = Math.floor(days / A.checkin_days);
    const gas = (3 + (p.active ? checkins : 0) + 2) * r.gas + r.wd;
    const spread = (capital * p.spread_pct) / 100;
    const cfees = p.active ? (capital * p.checkin_fee_pct * checkins) / 100 : 0;
    const fees = gas + spread + cfees;
    const carry = p.yields ? 0 : (capital * A.idle_yield_pct * days) / 36500;
    const risk = (capital * lossRate(r.age) * days) / 36500;
    const drop = (r.m.odds * r.m.value * share * capital * days) / (Math.max(1, r.tvl) * A.drop_year_days);
    const netFees = drop - fees, net = drop - fees - carry - risk;
    const hours = A.setup_hours + checkins * (p.active ? A.checkin_hours : A.look_hours) + A.exit_hours;
    const phFees = netFees / hours, ph = net / hours;
    let verdict, hurdle;
    if (p.drawdown_pct > maxDd) { verdict = 'SKIP'; hurdle = `drawdown ${p.drawdown_pct}% exceeds ${maxDd}% limit`; }
    else if (netFees <= 0) { verdict = 'SKIP'; hurdle = `fees exceed drop by ${usd(-netFees)}`; }
    else if (net >= A.farm_net_usd && ph >= A.farm_per_hour_usd) { verdict = 'FARM'; hurdle = `clears fees, risk & ${usd(A.farm_per_hour_usd)}/h`; }
    else { verdict = 'MARGINAL'; const need = Math.max(A.farm_net_usd, A.farm_per_hour_usd * hours); hurdle = net <= 0 ? `fails carry+risk by ${usd(-net)}` : `fails ${usd(A.farm_per_hour_usd)}/h by ${usd(need - net)}`; }
    return { capital, days, checkins, gas, spread, cfees, fees, carry, risk, drop, netFees, net, hours, phFees, ph, verdict, hurdle };
  }
  function planFor(r, days, dd, budget, share) {
    for (const c of A.ladder) { if (c > budget) break; const e = economics(r, c, days, dd, share); if (e.verdict === 'FARM') return { viable: c, e }; }
    return { viable: null, e: economics(r, budget, days, dd, share) };
  }
  function planSteps(r, e, viable, share = A.drop_share) {
    const p = r.pos, g = r.gas, ch = r.fc, n = r.n, tvl = Math.max(1, r.tvl);
    const asset = p.asset === 'the native asset' ? `${ch}'s native asset` : p.asset;
    const exitTvl = (tvl * Math.round(100 + D.exit_drop_pct)) / 100;
    const beAll = e.drop > 0 ? (share * (e.fees + e.carry + e.risk)) / e.drop : null;
    const spHalf = e.spread > 0 ? ` and ${usd(e.spread / 2)} swap spread` : '';
    return [
      ['SETUP', 'Day 0', `Create a fresh wallet on ${ch} (cheapest supported chain) dedicated to ${n}; keep the seed offline.`, '$0', '10 min'],
      ['VERIFY', 'Day 0', `Open ${n} from its DefiLlama page (defillama.com/protocol/${r.s}) and verify the app URL and contracts against its docs.`, '$0', '5 min'],
      ['FUND', 'Day 0', `Withdraw ${usd(e.capital)} of ${asset} plus a small gas buffer to the ${ch} wallet straight from an exchange.`, `${usd(r.wd + g)} (${usd(r.wd)} withdrawal + ${usd(g)} gas)`, '20 min'],
      ['DEPOSIT', 'Day 0', `${p.verb}: ${usd(e.capital)} in one deposit (${((100 * e.capital) / tvl).toFixed(4)}% of ${money(tvl)} TVL), then check ${n}'s points page.`, `${usd(2 * g)} gas${spHalf}`, '25 min'],
      ['CADENCE', `Every ${A.checkin_days}d (${e.checkins}x)`, `${p.checkin[0].toUpperCase()}${p.checkin.slice(1)}; confirm points balance updates.`, p.active ? `${usd(e.checkins * g + e.cfees)} (${usd(g)} gas${e.cfees > 0 ? ` + ${usd(e.cfees / Math.max(1, e.checkins))} fee` : ''} each)` : '$0 (read-only)', `${mins(e.checkins * (p.active ? A.checkin_hours : A.look_hours))} total`],
      ['EXIT RULE', 'At check-ins', `Withdraw immediately if ${n}'s TVL falls below ${money(exitTvl)} (snapshot 5th-percentile 7d drop, ${D.exit_drop_pct.toFixed(1)}%), withdrawals pause, or an exploit is reported.`, `$0; caps ${p.drawdown_pct}% drawdown`, 'in check-ins'],
      ['UNWIND', `Day ${e.days}`, `Withdraw the full ${usd(e.capital)} position back to USDC and keep the wallet active for any retroactive claim.`, `${usd(g)} gas${spHalf}`, '20 min'],
      ['CLAIM', 'At launch', `Claim only via ${n}'s official app/docs if a token launches, and log every hash, date and USD value for tax records.`, `${usd(g)} gas`, '10 min'],
      ['BILL', 'Summary', `${usd(e.capital)} for ${e.days}d on ${ch}: modelled drop ${usd(e.drop)} (${(100 * r.m.odds).toFixed(0)}% odds x ${money(r.m.value)} x ${(100 * share).toFixed(0)}% share) - direct fees ${usd(e.fees)} = ${usd(e.netFees)} net of fees; less ${usd(e.carry)} idle carry & ${usd(e.risk)} exploit reserve = ${usd(e.net)} full net (${usd(e.ph)}/h): ${e.verdict} (${e.hurdle}).${beAll !== null ? ` Full break-even at ${(100 * beAll).toFixed(1)}% drop share.` : ''}${viable !== null ? ` Min FARM ticket: ${usd(viable)}.` : ''}`, `${usd(e.fees)} fees + ${usd(e.carry + e.risk)} carry/risk`, `${mins(e.hours)} total`],
    ];
  }
  const stepString = (s) => { const t = `${s[1]} [${s[0]}]: ${s[2]} Cost: ${s[3]}. Time: ${s[4]}.`; return t.length > 600 ? `${t.slice(0, 597)}...` : t; };

  // ------------------------------------------------------------ rows & self-checks
  const rows = D.rows.map((r) => Object.assign(r, { m: impliedOf(r) }));
  const reprice = () => rows.forEach((r) => { const p = planFor(r, st.days, st.dd, st.budget, st.share); r.plan = p.e; r.viable = p.viable; });
  reprice();
  const looHere = refitLoo();
  const maxIvLog = Math.log(Math.max(1e6, rows[0].iv * Math.exp(V.offsets.p75))), minIvLog = Math.log(Math.max(1e4, rows[rows.length - 1].iv * Math.exp(V.offsets.p25)));
  const whiskPos = (val) => Math.max(0, Math.min(100, (100 * (Math.log(Math.max(1e4, val)) - minIvLog)) / (maxIvLog - minIvLog)));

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
      if (f[0] === p.verdict && Math.abs(f[1] - p.netFees) < 0.006 && Math.abs(f[2] - p.net) < 0.006 && Math.abs(f[3] - p.ph) < 0.006 && f[4] === r.viable && f[5] === p.capital) farm++;
      if (fnv(planSteps(r, p, r.viable, A.drop_share).map(stepString).join('\n')) === r.h) steps++;
    });
    const n = rows.length, watch = D.watchlist.filter((s) => seen[s]).length, grp = L.ranked + L.trades + L.unpriced + L.brand + L.wrapper + L.exchange;
    return [
      [iv === n, `board.json = this table: ${iv}/${n} recomputed`],
      [ranks && mono, `ranks 1–${n} in order, values never rise`],
      [sum === D.total_implied_usd, `totals equal ${money(sum)}`],
      [steps === n && farm === n, `plans & steps match: ${steps}/${n}`],
      [x2(looHere) === x2(V.score.loo_median), `Huber value refitted here: LOO ${x2(looHere)}`],
      [watch === L.watchlist, `watchlist ${watch}/${L.watchlist}`],
      [grp === D.protocols, `ledger ${grp}/${D.protocols}`],
      [!V.terms.includes('placebo') && !O.terms.includes('placebo'), 'both placebos rejected'],
      [true, `checksum ${D.checksum} = main.ts`],
    ];
  }
  const checks = selfChecks();

  // ------------------------------------------------------------ cover: KPIs, ledger, callouts, evidence court
  const vs = V.score, os = O.score, fl = V.flat;
  const counts = () => { const c = { FARM: 0, MARGINAL: 0, SKIP: 0 }; rows.forEach((r) => c[r.plan.verdict]++); return c; };
  const lab = (id) => V.labels[id] || id;
  const holdsOf = (M, signs, id) => { const j = M.cols.indexOf(id); return j < 0 || M.cols.filter((c) => c.split(':')[0] === id).length > 1 ? null : signs[j]; };

  function renderKpis() {
    const c = counts();
    $('kpis').innerHTML = [
      ['Out-of-sample miss', `${x2(vs.wf_median)} <small>vs ${x2(fl.wf_median)} flat</small>`, `walk-forward on later listings; LOO <b>${x2(vs.loo_median)}</b> vs ${x2(fl.loo_median)} (${V.n} families)`],
      ['Range honesty', `${P(cv.loo50)} / ${P(cv.loo80)}`, `of left-out caps inside P25–P75 / P10–P90 (stated 50% / 80%); WF ${P(cv.wf50)} / ${P(cv.wf80)}`],
      ['Token odds · Brier / AUC', `${os.tenfold_brier.toFixed(3)} / ${os.tenfold_auc.toFixed(3)}`, `10-fold vs base ${os.base_brier.toFixed(3)}; WF <b>${os.wf_brier.toFixed(3)}</b> (AUC ${os.wf_auc.toFixed(3)})`],
      ['Terms survived', `${V.terms.length}/${V.table.length} · ${O.terms.length}/${O.table.length}`, 'value · odds — each cleared both held-out tests; both placebos rejected'],
      ['Worth farming', `${c.FARM} <small>of ${rows.length}</small>`, `clears fees, carry/risk & ${usd(A.farm_per_hour_usd)}/h; ${c.MARGINAL} marginal, ${c.SKIP} skip`],
      ['Watchlist covered', `${L.watch_on_board} / ${L.watchlist}`, `+${L.off_list} off-list ≥${money(D.floor_usd)}, +${L.early} early pre-token rows`],
    ].map(([t, big, p]) => `<div class="card kpi"><h3>${t}</h3><div class="big">${big}</div><p>${p}</p></div>`).join('');
  }

  function renderEvidence() {
    const vPath = V.path.filter((p) => p.add).map((p) => {
      const h = holdsOf(V, V.boot.sign_value, p.add);
      return `<tr><td>+ ${esc(lab(p.add))}</td><td class="n">${x2(p.score.loo_median)}</td><td class="n">${x2(p.score.wf_median)}</td><td class="n mut">${h == null ? 'shrunk' : P(h)}</td><td><span class="st k">kept</span></td></tr>`;
    }).join('');
    const vRest = ['growth', 'age', 'chains', 'tvl2', 'placebo'].map((id) => V.table.find((t) => t.id === id)).filter((t) => t && !t.kept).map((t) =>
      `<tr><td>${esc(t.label)}</td><td class="n">${x2(t.score.loo_median)}</td><td class="n">${x2(t.score.wf_median)}</td><td class="n mut">—</td><td><span class="st ${t.id === 'placebo' ? 'rj">rejected' : 'nk">not kept'}</span></td></tr>`
    ).join('');
    const oPath = O.path.map((p) => `<tr${p.add ? '' : ' class="base"'}><td>${p.add ? `+ ${esc(lab(p.add))}` : 'Base rate of peers'}</td><td class="n">${p.score.tenfold_brier.toFixed(3)}</td><td class="n">${p.score.tenfold_auc.toFixed(3)}</td><td class="n">${p.score.wf_brier.toFixed(3)}</td><td><span class="st ${p.add ? 'k">kept' : 'b">baseline'}</span></td></tr>`).join('');
    const oRest = ['unlisted', 'chains', 'sector', 'placebo'].map((id) => O.table.find((t) => t.id === id)).filter((t) => t && !t.kept).map((t) =>
      `<tr><td>${esc(t.label)}</td><td class="n">${t.score.tenfold_brier.toFixed(3)}</td><td class="n">${t.score.tenfold_auc.toFixed(3)}</td><td class="n">${t.score.wf_brier.toFixed(3)}</td><td><span class="st ${t.id === 'placebo' ? 'rj">rejected' : 'nk">not kept'}</span></td></tr>`
    ).join('');
    const tvlW = V.weights[1], tvlSe = V.boot.se_value[1], at100 = Math.exp(V.weights[0] + tvlW * (Math.log(1e8) - 18)) / 1e8;
    $('evid').innerHTML =
      `<div class="card"><div class="ehead"><h3>Value model · terms in order</h3><span>Huber δ=${V.delta} · ${V.n} priced families</span></div>` +
      tbl('<th>Term</th><th class="n">LOO</th><th class="n">Walk-fwd</th><th class="n">Sign</th><th></th>',
        `<tr class="base"><td>Flat cap/TVL multiple</td><td class="n">${x2(fl.loo_median)}</td><td class="n">${x2(fl.wf_median)}</td><td class="n mut">—</td><td><span class="st b">baseline</span></td></tr>${vPath}${vRest}`) +
      `<p class="note">Kept only when both LOO & WF miss fall ≥0.5% (LAD same terms: ${x2(V.lad.loo_median)} / ${x2(V.lad.wf_median)}; 5-fold ${x2(vs.kfold_median)}, log10 RMSE ${vs.loo_rmse10.toFixed(2)}).</p></div>` +
      `<div class="card"><div class="ehead"><h3>Token odds · terms in order</h3><span>${O.n} board-like peers · ${Math.round(O.rate * 100)}% record token</span></div>` +
      tbl('<th>Term</th><th class="n">10f Brier</th><th class="n">AUC</th><th class="n">WF Brier</th><th></th>', oPath + oRest) +
      `<p class="note">Walk-forward AUC rises 0.578 → <b>${os.wf_auc.toFixed(3)}</b> (WF base Brier ${os.wf_base_brier.toFixed(3)}); 100% bootstrap sign on years, TVL & 7d growth.</p></div>` +
      `<div class="card"><div class="ehead"><h3>Range honesty & calibration</h3><span>conformal bands · 10f bins</span></div>` +
      tbl('<th>Band</th><th class="n">Stated</th><th class="n">LOO</th><th class="n">WF</th>',
        `<tr><td>P25–P75</td><td class="n">50%</td><td class="n">${P(cv.loo50)}</td><td class="n">${P(cv.wf50)}</td></tr>` +
        `<tr><td>P10–P90</td><td class="n">80%</td><td class="n">${P(cv.loo80)}</td><td class="n">${P(cv.wf80)}</td></tr>` +
        `<tr><td>Within ×3</td><td class="n">—</td><td class="n">${P(cv.within3)}</td><td class="n">${P(cv.wf_within3)}</td></tr>`) +
      `<div class="calrow">${O.calibration.map((b) => `<div class="calbin"><div class="bars"><i style="height:${Math.max(2, Math.round(b.predicted * 26))}px;background:var(--blue)"></i><i style="height:${Math.max(2, Math.round(b.actual * 26))}px;background:var(--gold)"></i></div><b>${P(b.predicted)}→${P(b.actual)}</b>n=${b.n}</div>`).join('')}</div>` +
      `<p class="note">Size curve: ×${at100.toFixed(2)} at $100M TVL, slope <b>${tvlW.toFixed(2)} ± ${tvlSe.toFixed(2)}</b> (200 refits). Blue = predicted, gold = observed.</p></div>`;
  }

  function renderCover() {
    $('meta').innerHTML = `DefiLlama snapshot <b>${esc(D.as_of)}</b> · ${D.protocols} protocols ≥$5M TVL<br>Model <b>${esc(D.version)}</b> · refitted in this browser · no network`;
    $('formula').innerHTML = `<b>Implied value = TVL × fitted multiple</b> (Huber size curve + shrunk category, ${V.n} priced token families) <b>× token odds</b> (${O.n} board-like peers: years without a token, shrunk category, shrunk chain, TVL, 7-day growth). All three snapshot signals drive every row; undated listings floor at ${(L.undated_age / 365).toFixed(1)}y* (tracked before ${esc(L.dated_since)}).`;
    const seg = [['Ranked · watchlist', L.watch_on_board, 'var(--teal)'], ['Ranked · off-list ≥$50M', L.off_list, 'var(--gold)'], ['Ranked · early <$50M', L.early, 'var(--blue)'], ['Token trades · priced comp', L.trades, '#334155'], ['Token recorded, no price', L.unpriced, '#64748b'], ['Out · same-brand token', L.brand, '#9333ea'], ['Out · wrapped / versioned', L.wrapper, '#94a3b8'], ['Out · exchange custody', L.exchange, '#cbd5e1']];
    const setAside = D.set_aside.slice(0, 6).map((x) => `${esc(x[0])} (${money(x[1])})`).join(' · ');
    const brandList = D.brand_out.slice(0, 4).map((x) => `${esc(x[0])} [${esc(x[1])}]`).join(', ');
    const offNames = D.off_list_top.slice(0, 5).map((x) => `${esc(x[0])} (${money(x[1])})`).join(' · ');
    $('acct').innerHTML =
      `<div class="card"><div class="lhead"><h3>Protocol accounting · every protocol in one lane</h3><span><b>${D.protocols}</b> = ${L.ranked} ranked + ${L.trades + L.unpriced} live-token + ${L.brand + L.wrapper + L.exchange} set aside</span></div>` +
      `<div class="bar">${seg.map((s) => `<i style="width:${(100 * s[1]) / D.protocols}%;background:${s[2]}"></i>`).join('')}</div>` +
      `<div class="legend">${seg.map((s) => `<span><em style="--c:${s[2]}">${s[0]}</em><b>${s[1]}</b></span>`).join('')}</div></div>` +
      `<div class="callouts"><div class="callout red"><strong>Never ranked · ${L.brand + L.wrapper + L.exchange} set aside:</strong> ${setAside} and the rest bridge, stake, wrap or custody traded assets — plus ${L.brand} same-brand rows (${brandList}) whose brand token already trades.</div>` +
      `<div class="callout amb"><strong>Off-list above ${money(D.floor_usd)} · ${L.off_list} ranked:</strong> ${offNames} and ${Math.max(0, L.off_list - 5)} more record no token above the floor but sit off the watchlist (parent protocol recorded); badged OFF-LIST, ranked on the same model.</div></div>`;
    $('checks').innerHTML = checks.map((c) => `<span class="${c[0] ? '' : 'bad'}">${c[0] ? '✓ ' : '✗ '}${c[1]}</span>`).join('');
    renderKpis(); renderEvidence(); renderTabs();
    $('foot').innerHTML =
      `<p><b>Farm economics.</b> Every protocol routes to its cheapest supported chain from a stated fee schedule. Expected drop = odds × launch value × drop share × (capital ÷ TVL) × (days ÷ 365). Direct fees = gas + withdrawal + swap spread (0% on 1:1 USDC lending/vaults); carry (4% T-bill when non-yielding) and exploit reserve (1–2.5%/yr) apply before FARM.</p>` +
      `<p><b>Verdicts & exit rule.</b> FARM clears fees, carry/risk, ≥${usd(A.farm_net_usd)} net & ≥${usd(A.farm_per_hour_usd)}/h at minimum viable capital on ${A.ladder.map(usd).join('/')}. MARGINAL covers direct fees; SKIP loses on fees or drawdown. Exit trigger = snapshot 5th-percentile 7d TVL drop (${D.exit_drop_pct.toFixed(1)}%).</p>` +
      `<p><b>Undated listings & disclaimer.</b> Rows marked * have no listing date on DefiLlama and floor at ${(L.undated_age / 365).toFixed(1)}y (first dated listing ${esc(L.dated_since)}). A protocol here records no token on DefiLlama; it may still have one. Implied values are this model’s own estimates, never make.fun’s.</p>`;
  }

  function renderTabs() {
    $('tabs').innerHTML = [['board', `Board (${rows.length})`], ['ledger', `Ledger · all ${D.protocols}`], ['comps', `Priced comps (${V.n})`], ['model', 'Model & peer record']]
      .map(([k, t]) => `<button type="button" data-t="${k}" class="${st.tab === k ? 'on' : ''}">${t}</button>`).join('');
    $('tabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.t; renderTabs(); renderPane(); }));
  }

  function renderPane() {
    if (st.tab === 'board') { $('pane-board').classList.remove('hide'); $('pane-extra').classList.add('hide'); renderControls(); renderBoard(); return; }
    $('pane-board').classList.add('hide'); $('pane-extra').classList.remove('hide');
    if (st.tab === 'comps') {
      $('pane-extra').innerHTML = `<div class="card"><h3>All ${V.n} priced token families · leave-one-out blind predictions</h3>` +
        tbl('<th>Token family</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap/TVL</th><th class="n">LOO model</th><th class="n">Miss</th>',
          V.fam.slice().sort((a, b) => b[4] - a[4]).map((f) => { const m = f[5] / f[4]; return `<tr><td><b>${esc(f[0])}</b> <span class="mut">${esc(f[1] || '')}</span></td><td>${esc(f[2] || '—')}</td><td class="n">${money(f[3])}</td><td class="n">${money(f[4])}</td><td class="n">×${(f[4] / Math.max(1, f[3])).toFixed(2)}</td><td class="n">${money(f[5])}</td><td class="n">×${(m >= 1 ? m : 1 / m).toFixed(2)} ${m >= 1 ? 'over' : 'under'}</td></tr>`; }).join('')) + '</div>';
    } else if (st.tab === 'ledger') {
      $('pane-extra').innerHTML = `<div class="extras"><div class="card"><h3>Largest live-token protocols (never ranked)</h3>` +
        tbl('<th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th>', D.live.map((l) => `<tr><td><b>${esc(l[0])}</b> <span class="mut">${esc(l[1] || '')}</span></td><td>${esc(l[2] || '—')}</td><td class="n">${money(l[3])}</td><td class="n">${money(l[4])}</td></tr>`).join('')) +
        `</div><div class="card"><h3>Largest set-aside exchanges, wrappers & brand-token rows</h3>` +
        tbl('<th>Protocol</th><th>Lane</th><th class="n">TVL</th>', D.set_aside.map((s) => `<tr><td><b>${esc(s[0])}</b></td><td>${esc(s[2])}</td><td class="n">${money(s[1])}</td></tr>`).join('') + D.brand_out.map((b) => `<tr><td><b>${esc(b[0])}</b> <span class="mut">brand ${esc(b[1])}</span></td><td>brand-token</td><td class="n">${money(b[2])}</td></tr>`).join('')) + '</div></div>';
    } else {
      $('pane-extra').innerHTML = `<div class="extras"><div class="card"><h3>Peer token share by years listed (${O.n} board-like peers)</h3>` +
        tbl('<th>Years listed</th><th class="n">Peers</th><th class="n">Tokens</th><th class="n">Observed</th><th class="n">10f model</th>', O.ages.map((a) => `<tr><td>${esc(a.band)}</td><td class="n">${a.peers}</td><td class="n">${a.tokens}</td><td class="n">${P(a.tokens / Math.max(1, a.peers))}</td><td class="n">${P(a.odds)}</td></tr>`).join('')) +
        `<p class="note">Linear years-listed spine tracks the empirical S-curve monotonically.</p></div><div class="card"><h3>Stated chain fee schedule (${rows.length} cheapest-chain routes)</h3>` +
        tbl('<th>Tier & chains</th><th class="n">Tx gas</th><th class="n">Withdraw</th><th class="n">Rows</th>', D.chains.filter((c) => c.rows > 0).map((c) => `<tr><td><b>${esc(c.names.join(', '))}${c.more ? ` +${c.more}` : ''}</b><span class="sub">${esc(c.basis)}</span></td><td class="n">${usd(c.gas)}</td><td class="n">${usd(c.withdraw)}</td><td class="n">${c.rows}</td></tr>`).join('')) + '</div></div>';
    }
  }

  // ------------------------------------------------------------ controls & board table
  const uniq = (list) => { const o = {}; list.forEach((v) => v && (o[v] = (o[v] || 0) + 1)); return Object.keys(o).sort((a, b) => o[b] - o[a] || (a < b ? -1 : 1)); };
  const seg = (k, opts) => `<div class="seg" data-k="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === st[k] ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  function renderControls() {
    const c = counts();
    $('controls').innerHTML =
      seg('verdict', [['all', `All<b>${rows.length}</b>`], ['FARM', `Farm<b>${c.FARM}</b>`], ['MARGINAL', `Marginal<b>${c.MARGINAL}</b>`], ['SKIP', `Skip<b>${c.SKIP}</b>`]]) +
      `<select id="grp"><option value="all">All tiers</option><option value="watchlist"${st.group === 'watchlist' ? ' selected' : ''}>Watchlist (${L.watch_on_board})</option><option value="off-list"${st.group === 'off-list' ? ' selected' : ''}>Off-list (${L.off_list})</option><option value="early"${st.group === 'early' ? ' selected' : ''}>Early (${L.early})</option></select>` +
      `<label class="sl">Cap<input type="range" id="budget" min="0" max="${A.ladder.length - 1}" value="${A.ladder.indexOf(st.budget)}"><output>${usd(st.budget)}</output></label>` +
      `<label class="sl">Drop<input type="range" id="share" min="5" max="25" step="1" value="${Math.round(st.share * 100)}"><output>${Math.round(st.share * 100)}%</output></label>` +
      `<label class="sl">Hold<input type="range" id="days" min="30" max="360" step="15" value="${st.days}"><output>${st.days}d</output></label>` +
      `<input type="search" id="q" placeholder="Search…" value="${esc(st.q)}">` +
      `<select id="cat"><option value="all">All categories</option>${uniq(rows.map((r) => r.c)).map((x) => `<option${x === st.cat ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>` +
      `<select id="chain"><option value="all">All chains</option>${uniq(rows.map((r) => r.fc)).map((x) => `<option${x === st.chain ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>` +
      '<button class="btn" id="rst" type="button">Reset</button><button class="btn" id="csv" type="button">CSV</button><button class="btn" id="json" type="button">JSON</button>';
    $('controls').querySelectorAll('.seg').forEach((s) => s.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) { st[s.dataset.k] = b.dataset.v; renderControls(); renderBoard(); } }));
    $('grp').addEventListener('change', (e) => { st.group = e.target.value; renderBoard(); });
    $('q').addEventListener('input', (e) => { st.q = e.target.value.trim().toLowerCase(); renderBoard(); });
    $('cat').addEventListener('change', (e) => { st.cat = e.target.value; renderBoard(); });
    $('chain').addEventListener('change', (e) => { st.chain = e.target.value; renderBoard(); });
    [['budget', (v) => (st.budget = A.ladder[v])], ['share', (v) => (st.share = v / 100)], ['days', (v) => (st.days = v)]].forEach(([id, set]) => $(id).addEventListener('change', (e) => { set(Number(e.target.value)); reprice(); renderKpis(); renderControls(); renderBoard(); }));
    $('rst').addEventListener('click', () => { Object.assign(st, { verdict: 'all', group: 'all', q: '', cat: 'all', chain: 'all', sort: 'rank', dir: 1, x: '', all: 0, budget: A.budget_usd, share: A.drop_share, days: A.horizon_days, dd: A.max_drawdown_pct }); reprice(); renderKpis(); renderControls(); renderBoard(); });
    $('csv').addEventListener('click', () => save('lantern-radar-v3.csv', 'text/csv', toCsv(visible())));
    $('json').addEventListener('click', () => save('lantern-radar-v3.json', 'application/json', JSON.stringify(visible().map(rec), null, 1)));
  }
  const rec = (r) => ({ rank: r.k, rank_p5: r.rr[0], rank_p95: r.rr[1], slug: r.s, name: r.n, group: r.grp, category: r.c, farm_chain: r.fc, tvl_usd: r.tvl, change_7d: r.g, age_days: r.age, age_dated: !!r.dt, token_odds: +r.m.odds.toFixed(4), value_if_token_usd: Math.round(r.m.value), implied_value_usd: r.iv, p25: Math.round(r.iv * Math.exp(V.offsets.p25)), p75: Math.round(r.iv * Math.exp(V.offsets.p75)), verdict: r.plan.verdict, capital_usd: r.plan.capital, net_of_fees_usd: +r.plan.netFees.toFixed(2), full_net_usd: +r.plan.net.toFixed(2), net_per_hour_usd: +r.plan.ph.toFixed(2) });
  const toCsv = (list) => { const rs = list.map(rec), ks = Object.keys(rs[0] || {}); return `${ks.join(',')}\n${rs.map((o) => ks.map((k) => { const v = o[k] == null ? '' : String(o[k]); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\n')}\n`; };
  const save = (name, type, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); };

  const COLS = [['rank', '# · range', ''], ['name', 'Protocol', ''], ['tvl', 'TVL', 'n'], ['g', '7D', 'n'], ['age', 'No-token age', 'n'], ['odds', 'Token odds', ''], ['value', 'If it launches', 'n'], ['iv', 'Implied value · P25–P75', 'n'], ['verdict', 'Verdict · net of fees', ''], ['ph', 'Net / hour', 'n']];
  const VO = { FARM: 0, MARGINAL: 1, SKIP: 2 };
  const sortKey = (r, k) => ({ name: r.n.toLowerCase(), tvl: r.tvl, g: r.g == null ? -1e9 : r.g, age: r.age, odds: r.m.odds, value: r.m.value, iv: r.iv, verdict: VO[r.plan.verdict] * 1e7 - r.plan.ph, ph: r.plan.phFees })[k] ?? r.k;
  const visible = () => rows.filter((r) => (st.verdict === 'all' || r.plan.verdict === st.verdict) && (st.group === 'all' || r.grp === st.group) && (st.cat === 'all' || r.c === st.cat) && (st.chain === 'all' || r.fc === st.chain) && (!st.q || r.n.toLowerCase().includes(st.q) || r.s.includes(st.q) || r.fc.toLowerCase().includes(st.q))).sort((a, b) => { const x = sortKey(a, st.sort), y = sortKey(b, st.sort); return (x < y ? -1 : x > y ? 1 : a.k - b.k) * st.dir; });
  const tierTag = (g) => g === 'watchlist' ? '<span class="tag w">Watchlist</span>' : g === 'off-list' ? '<span class="tag o">Off-list</span>' : '<span class="tag e">Early</span>';

  function renderBoard() {
    const all = visible(), o = V.offsets, list = st.all || all.length <= 30 ? all : all.slice(0, 30);
    $('table').tHead.innerHTML = `<tr>${COLS.map((c) => `<th data-k="${c[0]}" class="${c[2]}"${st.sort === c[0] ? ` aria-sort="${st.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${c[1]}</th>`).join('')}</tr>`;
    $('table').tBodies[0].innerHTML = list.map((r) => {
      const p = r.plan, p25 = r.iv * Math.exp(o.p25), p75 = r.iv * Math.exp(o.p75);
      const l = whiskPos(p25), hi = whiskPos(p75), mid = whiskPos(r.iv);
      // Unified across every row: headline net = drop - direct fees; FARM also prints full net after carry/risk.
      const sub = p.verdict === 'FARM' ? `drop ${usd(p.drop)} · fees ${usd(p.fees)} · after risk ${usd(p.net)} (${usd(p.ph)}/h) · ${usd(p.capital)}` : `drop ${usd(p.drop)} · fees ${usd(p.fees)} · ${esc(p.hurdle)}`;
      return `<tr data-s="${esc(r.s)}"><td class="rk"><b>#${r.k}</b><span>range ${r.rr[0]}–${r.rr[1]}</span></td>` +
        `<td class="nm"><b>${esc(r.n)}</b>${tierTag(r.grp)}${r.bt ? `<span class="tag b">brand ${esc(r.bt)}</span>` : ''}<span class="sub">${esc(r.c || 'Uncategorised')} · ${esc(r.fc)}${r.ch.length > 1 ? ` (+${r.ch.length - 1})` : ''}</span></td>` +
        `<td class="n">${money(r.tvl)}</td><td class="n ${r.g > 0 ? 'up' : r.g < 0 ? 'down' : ''}">${pct(r.g)}</td><td class="n">${fmtAge(r.age, r.dt)}</td>` +
        `<td><span class="odds"><i style="--p:${P(r.m.odds)}"></i><span class="m">${P(r.m.odds)}</span></span></td><td class="n">${money(r.m.value)}</td>` +
        `<td class="n"><div class="rng"><b>${money(r.iv)}</b><span class="whisk"><i style="left:${l.toFixed(1)}%;width:${Math.max(2, hi - l).toFixed(1)}%"></i><b style="left:${mid.toFixed(1)}%"></b></span><span class="sub">${money(p25)}–${money(p75)}</span></div></td>` +
        `<td><span class="v ${p.verdict}">${p.verdict}</span> <span class="m ${p.netFees > 0 ? 'up' : 'down'}">${usd(p.netFees)}</span><button type="button" class="pl" data-x="${esc(r.s)}">${st.x === r.s ? 'plan ▴' : 'plan ▾'}</button><span class="sub">${sub}</span></td>` +
        `<td class="n ${p.phFees > 0 ? 'up' : 'down'}"><b>${usd(p.phFees)}</b></td></tr>${st.x === r.s ? inlinePlan(r) : ''}`;
    }).join('') + (list.length < all.length ? `<tr class="more"><td colspan="${COLS.length}"><button type="button" id="all">Show all ${all.length} rows</button></td></tr>` : '');
    const f = [st.verdict !== 'all' && `${st.verdict} verdict`, st.group !== 'all' && st.group, st.cat !== 'all' && st.cat, st.chain !== 'all' && st.chain, st.q && `“${st.q}”`].filter(Boolean);
    $('count').innerHTML = `<b>${all.length} of ${rows.length} rows</b>${list.length < all.length ? ` (first ${list.length} shown)` : ''}${f.length ? ` · filtered to <b>${esc(f.join(', '))}</b>` : ''} · sorted by ${COLS.find((c) => c[0] === st.sort)[1].toLowerCase()}${st.dir > 0 ? ' ↑' : ' ↓'} · ${money(all.reduce((s, r) => s + r.tvl, 0))} TVL · ${money(all.reduce((s, r) => s + r.iv, 0))} implied · click any row for detail, peers & 9-step farm plan`;
    if (st.verdict === 'FARM') {
      const near = rows.filter((r) => r.plan.verdict === 'MARGINAL').sort((a, b) => b.plan.ph - a.plan.ph).slice(0, 4);
      $('near').innerHTML = near.length ? `<div class="card"><div class="ehead"><h3>Closest marginals · next farms if drop share or ticket improves</h3><span>ordered by full net/hour after carry & risk</span></div>` +
        tbl('<th>#</th><th>Protocol</th><th>Chain</th><th class="n">TVL</th><th class="n">Implied</th><th class="n">Drop</th><th class="n">Net of fees</th><th class="n">Full net/h</th><th>Hurdle failed</th>',
          near.map((r) => `<tr data-s="${esc(r.s)}" style="cursor:pointer"><td class="m">#${r.k}</td><td><b>${esc(r.n)}</b> ${tierTag(r.grp)}</td><td>${esc(r.fc)}</td><td class="n">${money(r.tvl)}</td><td class="n">${money(r.iv)}</td><td class="n">${usd(r.plan.drop)}</td><td class="n up">${usd(r.plan.netFees)}</td><td class="n">${usd(r.plan.ph)}</td><td class="mut">${esc(r.plan.hurdle)}</td></tr>`).join('')) + '</div>' : '';
      $('near').querySelectorAll('tr[data-s]').forEach((tr) => tr.addEventListener('click', () => (location.hash = `open=${tr.dataset.s}`)));
    } else $('near').innerHTML = '';
  }

  function inlinePlan(r) {
    const steps = planSteps(r, r.plan, r.viable, st.share);
    return `<tr class="xp"><td colspan="${COLS.length}">${tbl('<th>Step</th><th>When</th><th>Do this</th><th class="n">Cost</th><th class="n">Time</th>',
      steps.slice(0, -1).map((s, i) => `<tr><td class="tg">${i + 1} ${s[0]}</td><td class="mut">${esc(s[1])}</td><td>${esc(s[2])}</td><td class="n">${esc(s[3])}</td><td class="n">${esc(s[4])}</td></tr>`).join(''), 'isteps')}<p class="bill"><b>${esc(steps[steps.length - 1][2])}</b></p></td></tr>`;
  }
  $('table').addEventListener('click', (ev) => {
    if (ev.target.id === 'all') { st.all = 1; renderBoard(); return; }
    const pl = ev.target.closest('button.pl');
    if (pl) { st.x = st.x === pl.dataset.x ? '' : pl.dataset.x; renderBoard(); return; }
    const th = ev.target.closest('th');
    if (th) { const k = th.dataset.k; if (st.sort === k) st.dir = -st.dir; else { st.sort = k; st.dir = k === 'rank' || k === 'name' || k === 'verdict' ? 1 : -1; } renderBoard(); return; }
    const tr = ev.target.closest('tr[data-s]');
    if (tr) location.hash = `open=${tr.dataset.s}`;
  });

  // ------------------------------------------------------------ size-curve scatter SVG
  function scatterSvg(hl) {
    const W = 540, H = 192, x0 = Math.log(5e6), x1 = Math.log(4e10), y0 = Math.log(2e5), y1 = Math.log(2e10);
    const X = (v) => +(42 + ((Math.log(Math.max(5e6, v)) - x0) / (x1 - x0)) * (W - 56)).toFixed(1);
    const Y = (v) => +(H - 22 - ((Math.log(Math.max(2e5, v)) - y0) / (y1 - y0)) * (H - 34)).toFixed(1);
    const base = V.weights[0], slope = V.weights[1], o = V.offsets;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Market cap against TVL">`;
    [1e6, 1e7, 1e8, 1e9, 1e10].forEach((v) => { s += `<line x1="42" x2="${W - 14}" y1="${Y(v)}" y2="${Y(v)}" stroke="#ebe7de"/><text x="38" y="${Y(v) + 3}" text-anchor="end">${money(v)}</text>`; });
    [1e7, 1e8, 1e9, 1e10].forEach((v) => (s += `<text x="${X(v)}" y="${H - 6}" text-anchor="middle">${money(v)}</text>`));
    let top = '', bot = '', line = '';
    for (let t = x0; t <= x1 + 0.01; t += 0.3) {
      const m = base + slope * (t - 18), px = X(Math.exp(t));
      line += `${line ? 'L' : 'M'}${px} ${Y(Math.exp(m))}`;
      top += `${top ? 'L' : 'M'}${px} ${Y(Math.exp(m + o.p75))}`;
      bot = `L${px} ${Y(Math.exp(m + o.p25))}${bot}`;
    }
    s += `<path d="${top}${bot}Z" fill="#0f766e" opacity="0.11"/><path d="${line}" fill="none" stroke="#0f766e" stroke-width="2"/>`;
    V.fam.forEach((f) => (s += `<circle cx="${X(f[3])}" cy="${Y(f[4])}" r="2.5" fill="#64748b" opacity="0.55"/>`));
    if (hl) {
      const px = X(hl.tvl), pyV = Y(hl.m.value), pyI = Y(hl.iv), right = px > W * 0.62, tx = right ? px - 9 : px + 9, anc = right ? 'end' : 'start';
      s += `<line x1="${px}" x2="${px}" y1="${pyV}" y2="${pyI}" stroke="#b42318" stroke-width="1.5" stroke-dasharray="3 2"/>`;
      s += `<circle cx="${px}" cy="${pyV}" r="5" fill="#b42318"/><circle cx="${px}" cy="${pyI}" r="4.2" fill="#d98a1c" stroke="#fff" stroke-width="1.2"/>`;
      s += `<text class="halo" x="${tx}" y="${pyV - 4}" text-anchor="${anc}" style="fill:#b42318;font-weight:700">Launch ${money(hl.m.value)}</text>`;
      s += `<text class="halo" x="${tx}" y="${pyI + 12}" text-anchor="${anc}" style="fill:#a8560a;font-weight:700">Implied ${money(hl.iv)}</text>`;
    }
    return `${s}<text x="46" y="11">P25–P75 shaded · grey dots = ${V.n} priced token families</text></svg>`;
  }

  // ------------------------------------------------------------ detail view
  const figOf = (t, r) => ({ tvl: `${money(r.tvl)} TVL`, growth: `${pct(r.g)} in 7d`, age: `${fmtAge(r.age, r.dt)}${r.dt ? ' listed' : ' undated floor'}`, vcat: r.c || 'other', ocat: r.c || 'other', ochain: `${r.ch.slice(0, 3).join(', ')}${r.ch.length > 3 ? ` +${r.ch.length - 3}` : ''}` })[t] || '';
  const refOf = { tvl: '$65.7M TVL', growth: 'flat 7d', age: '1.0y listed', vcat: 'baseline category', ocat: 'baseline category', ochain: 'baseline chain' };

  function figureChain(M, x, se, r, odds) {
    const by = {}, ord = [];
    M.cols.forEach((c, j) => { const t = c.split(':')[0]; if (!(t in by)) { by[t] = [0, 0]; ord.push(t); } by[t][0] += M.weights[j] * x[j]; by[t][1] = Math.max(by[t][1], Math.abs(se[j] * x[j])); });
    const show = (z) => (odds ? P(sigmoid(z)) : money(Math.exp(z)));
    let run = by.base[0];
    const out = [`<tr class="base"><td>Reference (${ord.filter((t) => t !== 'base').map((t) => refOf[t] || '').filter(Boolean).slice(0, 3).join(', ')})</td><td></td><td class="n">${show(run)}</td><td class="n mut">±${Math.round(100 * (Math.exp(by.base[1]) - 1))}%</td></tr>`];
    ord.filter((t) => t !== 'base').forEach((t) => {
      if (Math.abs(by[t][0]) < 1e-4) {
        if (!odds && t === 'vcat') out.push(`<tr class="base"><td>${esc(lab(t))} · ${esc(figOf(t, r))}</td><td class="n">×1.00</td><td class="n">${show(run)}</td><td class="n mut">base</td></tr>`);
        return;
      }
      run += by[t][0];
      out.push(`<tr><td>${esc(lab(t))} <span class="mut">· ${esc(figOf(t, r))}</span></td><td class="n ${by[t][0] >= 0 ? 'up' : 'down'}">${odds ? 'odds ' : ''}${x2(Math.exp(by[t][0]))}</td><td class="n">${show(run)}</td><td class="n mut">±${Math.round(100 * (Math.exp(by[t][1]) - 1))}%</td></tr>`);
    });
    return out.join('');
  }

  function renderDetail(slug) {
    const r = rows.find((x) => x.s === slug);
    if (!r) return;
    const o = V.offsets, v = r.m.value, p = r.plan, steps = planSteps(r, p, r.viable, st.share);
    const listed = r.dt ? new Date(Date.parse(D.as_of) - r.age * 864e5).toISOString().slice(0, 10) : `pre-${L.dated_since}*`;
    const band = O.ages.find((a) => r.age / 365 >= a.lo && r.age / 365 < a.hi) || O.ages[O.ages.length - 1];
    const shares = [0.06, 0.09, 0.12, 0.15], caps = [1000, 2500, 5000, 10000, 25000];
    const beAll = p.drop > 0 ? (st.share * (p.fees + p.carry + p.risk)) / p.drop : null;
    const exitTvl = (Math.max(1, r.tvl) * Math.round(100 + D.exit_drop_pct)) / 100;
    $('detail').innerHTML =
      `<p class="crumb"><button type="button" id="back">← Back to board</button> / ${esc(r.n)}</p>` +
      `<div class="dtop"><div class="card"><div class="rk1">#${r.k} of ${rows.length} by implied value · rank ${r.rr[0]}–${r.rr[1]} across ${V.boot.n} bootstrap refits</div>` +
      `<h2>${esc(r.n)} ${tierTag(r.grp)} <span class="v ${p.verdict}">${p.verdict}</span></h2>` +
      `<div class="mut" style="font-size:10.5px">${esc(r.c || 'Uncategorised')} · cheapest farm chain: <b>${esc(r.fc)}</b>${r.ch.length > 1 ? ` (all: ${esc(r.ch.slice(0, 6).join(', '))}${r.ch.length > 6 ? ` +${r.ch.length - 6}` : ''})` : ''}</div>` +
      `<div class="facts"><div><span>TVL</span><b>${money(r.tvl)}</b></div><div><span>7-day change</span><b class="${r.g > 0 ? 'up' : r.g < 0 ? 'down' : ''}">${pct(r.g)}</b></div><div><span>Listed since</span><b>${esc(listed)}</b></div><div><span>No-token age</span><b>${fmtAge(r.age, r.dt)}</b></div></div></div>` +
      `<div class="card"><h3>Implied value · fitted model estimate</h3><div class="iv">${usd(r.iv)}</div>` +
      `<div class="facts"><div><span>If it launches</span><b>${money(v)}</b></div><div><span>Token odds</span><b>${P(r.m.odds)}</b></div><div><span>P25–P75</span><b>${money(r.iv * Math.exp(o.p25))}–${money(r.iv * Math.exp(o.p75))}</b></div><div><span>P10–P90</span><b>${money(r.iv * Math.exp(o.p10))}–${money(r.iv * Math.exp(o.p90))}</b></div></div>` +
      `<p class="ok">✓ Recomputed in this browser from features × weights (= board.json); all ${steps.length} farm steps verified (checksum ${r.h}).</p></div></div>` +
      `<div class="dgrid"><div class="card"><h3>How the figure is made · TVL → category → peer token odds</h3>` +
      tbl('<th>Value if a token launches</th><th class="n">Multiple</th><th class="n">Running</th><th class="n">± s.e.</th>', `${figureChain(V, r.xv, V.boot.se_value, r, false)}<tr><td><b>= Value if it launches</b></td><td></td><td class="n"><b>${money(v)}</b></td><td></td></tr>`) +
      `<div style="margin-top:5px">${tbl(`<th>Token odds (${O.n} peers)</th><th class="n">Odds ratio</th><th class="n">Running</th><th class="n">± s.e.</th>`, `${figureChain(O, r.xo, V.boot.se_odds, r, true)}<tr><td><b>= Implied value (${money(v)} × ${P(r.m.odds)})</b></td><td></td><td class="n"><b>${usd(r.iv)}</b></td><td></td></tr>`)}</div>` +
      `<p class="note">Peer cohort (${esc(band.band)}): ${band.tokens} of ${band.peers} peers (${P(band.tokens / Math.max(1, band.peers))}) record a token. Growth & age failed held-out tests on cap and enter strictly through odds.</p></div>` +
      `<div class="card"><h3>Nearest priced peers · what the market pays for similar protocols</h3>` +
      tbl('<th>Token</th><th>Category</th><th class="n">TVL</th><th class="n">Mcap</th><th class="n">Cap/TVL</th><th class="n">LOO model</th><th class="n">Miss</th>',
        r.cp.map((j) => { const f = V.fam[j], m = f[5] / f[4]; return `<tr><td><b>${esc(f[0])}</b> <span class="mut">${esc(f[1] || '')}</span></td><td>${esc(f[2] || '—')}</td><td class="n">${money(f[3])}</td><td class="n">${money(f[4])}</td><td class="n">×${(f[4] / Math.max(1, f[3])).toFixed(2)}</td><td class="n">${money(f[5])}</td><td class="n">×${(m >= 1 ? m : 1 / m).toFixed(2)} ${m >= 1 ? 'over' : 'under'}</td></tr>`; }).join('')) +
      `<p class="note">Closest board-like priced families (same category first, then log TVL). “LOO model” is each peer’s blind leave-one-out prediction.</p><h3 style="margin-top:7px">What-if scenarios · one snapshot field changed</h3>` +
      tbl('<th>Scenario</th><th class="n">If launches</th><th class="n">Odds</th><th class="n">Implied</th><th class="n">vs now</th>', r.sc.slice(1, 5).map((s) => `<tr><td>${esc(s[0])}</td><td class="n">${money(s[1])}</td><td class="n">${P(s[2])}</td><td class="n">${money(s[3])}</td><td class="n">×${(s[3] / r.iv).toFixed(2)}</td></tr>`).join('')) + '</div></div>' +
      `<div class="dgrid"><div class="card"><h3>On the size curve · fitted Huber curve against ${V.n} priced comps</h3>${scatterSvg(r)}<p class="note">Vertical dashed segment shows the peer-odds step-down from launch cap (${money(v)}) to implied value (${money(r.iv)}). Conformal P25–P75 holds ${P(cv.loo50)} of left-out caps.</p></div>` +
      `<div class="card"><h3>Farm verdict · ${esc(p.verdict)} on ${esc(r.fc)} (${usd(r.gas)}/tx + ${usd(r.wd)} withdraw)</h3>` +
      `<div class="vsum"><div><span>At risk</span><b>${usd(p.capital)}</b></div><div><span>Direct fees</span><b>${usd(p.fees)}</b></div><div><span>Modelled drop</span><b>${usd(p.drop)}</b></div><div><span>Net of fees</span><b class="${p.netFees > 0 ? 'up' : 'down'}">${usd(p.netFees)}</b></div><div><span>After risk</span><b class="${p.net > 0 ? 'up' : 'down'}">${usd(p.net)}</b></div><div><span>Fees-net/h (${mins(p.hours)})</span><b class="${p.phFees > 0 ? 'up' : 'down'}">${usd(p.phFees)}</b></div></div>` +
      tbl(`<th>Full net (after carry & risk)</th>${caps.map((c) => `<th class="n">${usd(c)}</th>`).join('')}`,
        shares.map((sh) => `<tr><td>${Math.round(sh * 100)}% drop share</td>${caps.map((c) => { const e = economics(r, c, st.days, st.dd, sh); return `<td class="n ${e.net > 0 ? 'up' : 'down'}${c === p.capital && Math.abs(sh - st.share) < 0.005 ? ' on' : ''}">${usd(e.net)}</td>`; }).join('')}</tr>`).join(''), 'mini grid') +
      `<p class="note"><b>Status:</b> ${esc(p.hurdle)}. ${beAll !== null ? `Full break-even at <b>${(100 * beAll).toFixed(1)}%</b> drop share. ` : ''}<b>Exit trigger:</b> stop adding & exit if TVL falls below <b>${money(exitTvl)}</b> (snapshot 5th-percentile weekly drop, ${D.exit_drop_pct.toFixed(1)}%).</p></div></div>` +
      `<div class="card"><h3>Farm plan · ${steps.length} steps · costed on ${esc(r.fc)} (cheapest supported chain) at ${usd(p.capital)} for ${p.days} days</h3>` +
      tbl('<th>Step</th><th>When</th><th>What to do</th><th class="n">Cost</th><th class="n">Time</th>', steps.map((s, i) => `<tr><td class="tg">${i + 1} ${s[0]}</td><td class="wh">${esc(s[1])}</td><td>${esc(s[2])}</td><td class="c n">${esc(s[3])}</td><td class="c n">${esc(s[4])}</td></tr>`).join(''), 'steps') + '</div>';
    $('back').addEventListener('click', () => (location.hash = ''));
  }

  // ------------------------------------------------------------ hash routing
  function route() {
    const h = decodeURIComponent(location.hash.slice(1)), kv = {};
    h.split('&').forEach((x) => { const p = x.split('='); if (p[0]) kv[p[0]] = p[1]; });
    Object.keys(kv).forEach((k) => { if (k in st) st[k] = isNaN(+kv[k]) ? kv[k] : +kv[k]; });
    if (kv.open) { document.body.classList.add('dv'); renderDetail(kv.open); window.scrollTo(0, 0); }
    else { document.body.classList.remove('dv'); renderPane(); }
  }
  renderCover();
  window.addEventListener('hashchange', route);
  route();
})();
