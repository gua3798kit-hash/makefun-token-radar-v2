// The board: every protocol in the ledger's ranked group, scored by both models, routed to its
// cheapest chain for a costed farm plan, ranked by implied value. Plus the dashboard's data: model
// evidence, protocol accounting ledger, set-aside giants, and self-check checksums.

import { ASSUME, CHAIN_KINDS, chainCost, cheapestChain, planFor, planSteps, positionFor, stepString, type Economics, type FarmInput, type StepRow } from './farm.ts';
import { bootstrap, columnNames, fitModels, HUBER_DELTA, score, termInfo, type Models } from './models.ts';
import { dot, quantile, round } from './stats.ts';
import { cmp, type Protocol, Universe, WRAPPER_CATEGORIES } from './universe.ts';

export const MODEL_VERSION = 'lantern-v3';

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  sector: string;
  chains: string[];
  farm_chain: string;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number; // days with no token on record; undated listings get the snapshot's dated floor
  age_dated: boolean;
  group: 'watchlist' | 'off-list' | 'early';
  token_status: 'pre-token' | 'brand token recorded';
  brand_token: string | null;
  token_odds: number; // share of board-like peers (years listed, category, chain, TVL, 7d growth) with a token
  value_if_token_usd: number;
  value_range_usd: { p10: number; p25: number; p75: number; p90: number };
  implied_value_usd: number;
  implied_range_usd: { p25: number; p75: number };
  farm: {
    verdict: Economics['verdict'];
    hurdle: string;
    capital_usd: number;
    days: number;
    net_of_fees_usd: number;
    net_per_hour_fees_usd: number;
    net_usd: number;
    net_per_hour_usd: number;
    fees_usd: number;
    carry_usd: number;
    risk_usd: number;
    drop_usd: number;
    hours: number;
    min_viable_usd: number | null;
    drawdown_pct: number;
  };
  rank_range: { p5: number; p95: number }; // 5th-95th percentile rank across 200 bootstrap refits
  comparables: { name: string; symbol: string | null; category: string | null; tvl_usd: number; mcap_usd: number; blind_usd: number }[];
  scenarios: { label: string; value_usd: number; odds: number; implied_usd: number }[];
  farm_table: StepRow[];
  farm_steps: string[];
}

interface Scored {
  p: Protocol;
  odds: number;
  lnValue: number;
  implied: number;
  xv: number[];
  xo: number[];
  range: [number, number];
  comps: number[];
  scen: [string, number, number, number][];
}

const BOOT = 200;

/** FNV-1a over a string's UTF-16 units: the page recomputes it over the farm steps it writes. */
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildBoard(u: Universe): { board: BoardRow[]; models: Models; scored: Scored[] } {
  const models = fitModels(u);
  const watch = new Set(u.snap.watchlist);
  const scored: Scored[] = u.snap.protocols
    .filter((p) => u.ledger.group.get(p.slug) === 'ranked')
    .map((p) => {
      const s = score(models, u.subject(p));
      return { p, odds: s.odds, lnValue: s.lnValue, implied: Math.max(1, Math.round(s.odds * Math.exp(s.lnValue))), xv: s.xv, xo: s.xo, range: [0, 0] as [number, number], comps: [] as number[], scen: [] as [string, number, number, number][] };
    })
    .sort((a, b) => b.implied - a.implied || cmp(a.p.slug, b.p.slug));

  // Rank ranges: rank every row again under each bootstrap refit of both models.
  const boot = bootstrap(models, BOOT);
  const ranks: number[][] = scored.map(() => []);
  for (let b = 0; b < BOOT; b++) {
    const iv = scored.map((s) => (1 / (1 + Math.exp(-Math.max(-30, Math.min(30, dot(boot.odds[b]!, s.xo)))))) * Math.exp(dot(boot.value[b]!, s.xv)));
    const order = iv.map((v, i) => [v, i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
    order.forEach(([, i], k) => ranks[i]!.push(k + 1));
  }
  scored.forEach((s, i) => (s.range = [Math.round(quantile(ranks[i]!, 0.05)), Math.round(quantile(ranks[i]!, 0.95))]));
  const holds = (reps: number[][], w: number[]) => w.map((wj, j) => reps.filter((r) => Math.sign(r[j]!) === Math.sign(wj)).length / reps.length);
  models.boot = { n: BOOT, se_value: boot.se_value, se_odds: boot.se_odds, sign_value: holds(boot.value, models.value.weights), sign_odds: holds(boot.odds, models.odds.weights) };

  // Nearest traded comparables: prefer board-like families (same category first, then closest log TVL).
  const famLogTvl = models.value.families.map((f) => Math.log(f.subject.tvl));
  for (const s of scored) {
    const lt = Math.log(Math.max(1, s.p.tvl_usd));
    s.comps = models.value.families
      .map((f, j) => {
        const isWrap = f.subject.category !== null && WRAPPER_CATEGORIES.has(f.subject.category) ? 4 : 0;
        const sameCat = f.subject.category !== null && f.subject.category === s.p.category ? 0 : 1.1;
        const dist = Math.abs(famLogTvl[j]! - lt) + sameCat + isWrap;
        return [dist, j] as const;
      })
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .slice(0, 5)
      .map(([, j]) => j);
    const base = u.subject(s.p);
    const alt = (label: string, change: Partial<typeof base>): [string, number, number, number] => {
      const r = score(models, { ...base, ...change });
      return [label, Math.exp(r.lnValue), r.odds, Math.max(1, Math.round(r.odds * Math.exp(r.lnValue)))];
    };
    s.scen = [
      alt('as recorded', {}),
      alt('TVL 30% lower', { tvl: base.tvl * 0.7 }),
      alt('TVL 50% higher', { tvl: base.tvl * 1.5 }),
      alt('7-day change 0%', { change: 0 }),
      alt('+1 year, no token', { age: base.age + 365 }),
      alt('+2 years, no token', { age: base.age + 730 }),
    ];
  }
  const o = models.value.offsets;
  const board = scored.map((s, i): BoardRow => {
    const p = s.p;
    const value = Math.exp(s.lnValue);
    const subj = u.subject(p);
    const chain = cheapestChain(p.chains);
    const cc = chainCost(chain);
    const input: FarmInput = { tvl: subj.tvl, odds: s.odds, value, gas: cc.gas, withdraw: cc.withdraw, age: subj.age, exitDropPct: u.exitDropPct, pos: positionFor(subj.sector, p.category, p.name) };
    const { viable, e } = planFor(input, ASSUME.horizon_days, ASSUME.max_drawdown_pct, ASSUME.budget_usd, ASSUME.drop_share);
    const table = planSteps(p.slug, p.name, chain, input, e, viable, ASSUME.drop_share);
    const brand = u.ledger.brandToken.get(p.slug) ?? null;
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      sector: subj.sector,
      chains: p.chains,
      farm_chain: chain,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: subj.age,
      age_dated: subj.dated,
      group: watch.has(p.slug) ? 'watchlist' : u.offList(p) ? 'off-list' : 'early',
      token_status: brand === null ? 'pre-token' : 'brand token recorded',
      brand_token: brand,
      token_odds: round(s.odds, 4),
      value_if_token_usd: Math.round(value),
      value_range_usd: { p10: Math.round(value * Math.exp(o.p10)), p25: Math.round(value * Math.exp(o.p25)), p75: Math.round(value * Math.exp(o.p75)), p90: Math.round(value * Math.exp(o.p90)) },
      implied_value_usd: s.implied,
      implied_range_usd: { p25: Math.round(s.implied * Math.exp(o.p25)), p75: Math.round(s.implied * Math.exp(o.p75)) },
      farm: {
        verdict: e.verdict,
        hurdle: e.hurdle,
        capital_usd: e.capital,
        days: e.days,
        net_of_fees_usd: round(e.net_of_fees, 2),
        net_per_hour_fees_usd: round(e.per_hour_fees, 2),
        net_usd: round(e.net, 2),
        net_per_hour_usd: round(e.per_hour, 2),
        fees_usd: round(e.fees, 2),
        carry_usd: round(e.carry, 2),
        risk_usd: round(e.risk, 2),
        drop_usd: round(e.drop, 2),
        hours: round(e.hours, 2),
        min_viable_usd: viable,
        drawdown_pct: input.pos.drawdown_pct,
      },
      rank_range: { p5: s.range[0], p95: s.range[1] },
      comparables: s.comps.map((j) => {
        const f = models.value.families[j]!;
        return { name: f.subject.name, symbol: f.symbol, category: f.subject.category, tvl_usd: Math.round(f.subject.tvl), mcap_usd: Math.round(f.mcap), blind_usd: Math.round(Math.exp(models.value.looPred[j]!)) };
      }),
      scenarios: s.scen.map(([label, v, od, iv]) => ({ label, value_usd: Math.round(v), odds: round(od, 4), implied_usd: iv })),
      farm_table: table,
      farm_steps: table.map(stepString),
    };
  });
  return { board, models, scored };
}

/** Why a board is not one the gate takes, or null. */
export function boardIssue(board: BoardRow[], u: Universe): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = u.snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `misses watchlist ${missing.join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `${board.length} rows`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${r.rank} at row ${i + 1}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} rises`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1) return `${r.slug} implied ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} step of ${s.length} chars`;
    if (!u.bySlug.has(r.slug)) return `${r.slug} not in snapshot`;
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all implied values equal';
  return null;
}

/** Everything the page renders, compact; the page recomputes each row from xv, xo and the weights. */
export function radarData(u: Universe, board: BoardRow[], models: Models, scored: Scored[]): unknown {
  const bySlug = new Map(scored.map((s) => [s.p.slug, s]));
  const v = models.value;
  const od = models.odds;
  const c = u.ledger.counts;
  const watchOnBoard = u.snap.watchlist.filter((s) => board.some((r) => r.slug === s)).length;
  const setAsideTop = u.snap.protocols
    .filter((p) => {
      const g = u.ledger.group.get(p.slug);
      return g === 'exchange' || g === 'wrapper' || g === 'brand';
    })
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 8)
    .map((p) => [p.name, p.tvl_usd, u.ledger.group.get(p.slug)]);
  const brandOut = u.snap.protocols
    .filter((p) => u.ledger.group.get(p.slug) === 'brand')
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => [p.name, u.ledger.brandToken.get(p.slug) ?? '', p.tvl_usd]);
  const offListTop = board
    .filter((r) => r.group === 'off-list')
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 7)
    .map((r) => [r.name, r.tvl_usd]);
  const live = u.snap.protocols
    .filter((p) => u.ledger.group.get(p.slug) === 'trades')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 20)
    .map((p) => [p.name, p.symbol, p.category, p.tvl_usd, p.mcap_usd]);
  return {
    version: MODEL_VERSION,
    as_of: u.snap.as_of,
    source: u.snap.source,
    floor_usd: u.snap.floor_usd,
    protocols: u.snap.protocols.length,
    exit_drop_pct: round(u.exitDropPct, 2),
    ledger: {
      ...c,
      watchlist: u.snap.watchlist.length,
      watch_on_board: watchOnBoard,
      off_list: board.filter((r) => r.group === 'off-list').length,
      early: board.filter((r) => r.group === 'early').length,
      dated_since: u.datedSince,
      undated_age: u.undatedAge,
    },
    set_aside: setAsideTop,
    brand_out: brandOut,
    off_list_top: offListTop,
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    checksum: fnv(board.map((r) => `${r.rank}|${r.slug}|${r.implied_value_usd}|${r.farm_steps.join('\n')}`).join('\n')),
    assume: ASSUME,
    value: {
      terms: v.terms,
      cols: columnNames(v.terms, models.ctx),
      pen: v.pen,
      delta: HUBER_DELTA,
      labels: Object.fromEntries([...v.selection.table, ...od.selection.table].map((t) => [t.id, termInfo(t.id).label])),
      weights: v.weights,
      score: v.selection.score,
      lad: v.lad,
      table: v.selection.table,
      path: v.selection.path,
      offsets: v.offsets,
      coverage: v.coverage,
      n: v.samples.length,
      y: v.samples.map((s) => s.y),
      X: v.samples.map((_, i) => designRow(models, i)),
      fam: v.families.map((f, j) => [f.subject.name, f.symbol, f.subject.category, Math.round(f.subject.tvl), Math.round(f.mcap), Math.round(Math.exp(v.looPred[j]!))]),
      flat: v.flat,
      boot: models.boot,
    },
    odds: {
      terms: od.terms,
      cols: columnNames(od.terms, models.ctx),
      weights: od.weights,
      score: od.selection.score,
      table: od.selection.table,
      path: od.selection.path,
      calibration: od.calibration,
      ages: od.ages,
      pen: od.pen,
      n: od.samples.length,
      rate: od.samples.filter((s) => s.y === 1).length / od.samples.length,
    },
    live,
    chains: Object.entries(CHAIN_KINDS).map(([kind, k]) => {
      const on = board.filter((r) => chainCost(r.farm_chain).kind === kind);
      const names = [...new Set(on.map((r) => r.farm_chain))].sort((a, b) => on.filter((r) => r.farm_chain === b).length - on.filter((r) => r.farm_chain === a).length || (a < b ? -1 : 1));
      return { kind, gas: k.gas, withdraw: k.withdraw, basis: k.basis, rows: on.length, names: names.slice(0, 4), more: Math.max(0, names.length - 4) };
    }),
    watchlist: u.snap.watchlist,
    rows: board.map((r) => {
      const s = bySlug.get(r.slug)!;
      const pos = positionFor(r.sector as never, r.category, r.name);
      const cc = chainCost(r.farm_chain);
      return {
        k: r.rank,
        s: r.slug,
        n: r.name,
        c: r.category,
        sec: r.sector,
        ch: r.chains,
        fc: r.farm_chain,
        tvl: r.tvl_usd,
        g: r.change_7d,
        age: r.age_days,
        dt: r.age_dated ? 1 : 0,
        grp: r.group,
        bt: r.brand_token,
        iv: r.implied_value_usd,
        xv: s.xv,
        xo: s.xo,
        pos,
        gas: cc.gas,
        wd: cc.withdraw,
        ck: cc.kind,
        rr: [r.rank_range.p5, r.rank_range.p95],
        h: fnv(r.farm_steps.join('\n')),
        cp: s.comps,
        sc: s.scen,
        f: [r.farm.verdict, r.farm.net_of_fees_usd, r.farm.net_usd, r.farm.net_per_hour_usd, r.farm.min_viable_usd, r.farm.capital_usd],
      };
    }),
  };
}

function designRow(m: Models, i: number): number[] {
  const s = m.value.samples[i]!;
  return score(m, s.subject).xv;
}
