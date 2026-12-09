// The farm plan: what one position in a protocol costs on its cheapest supported chain, what it may
// earn pro rata, and the concrete steps to run it. The same arithmetic runs in dashboard/app.js
// (economics, planSteps), so the page's sliders recompute every plan identically to board.json.

import type { Sector } from './universe.ts';

/** The plan's stated assumptions. Every figure a plan shows follows from these and the row. */
export const ASSUME = {
  budget_usd: 10000, // the most the reader puts into one protocol (the page's slider)
  horizon_days: 120, // how long the position is held (the page's slider)
  max_drawdown_pct: 35, // the largest price drawdown the reader accepts (the page's slider)
  drop_share: 0.12, // users' drop as a share of the value if the token launched (slider)
  drop_year_days: 365, // the drop is split pro rata over one year of the protocol's TVL
  checkin_days: 14, // one qualifying check-in every 14 days
  setup_hours: 1, // wallet, verify, fund, deposit, points page: 10 + 5 + 20 + 15 + 10 min
  checkin_hours: 0.15, // an active check-in (an on-chain transaction)
  look_hours: 0.05, // a passive check-in (reading the points page)
  exit_hours: 0.5, // withdraw + claim
  farm_net_usd: 25, // FARM needs at least this net after fees, carry and risk...
  farm_per_hour_usd: 25, // ...and at least this per hour of the reader's time
  idle_yield_pct: 4, // 4% T-bill opportunity cost when the position earns no yield of its own
  ladder: [500, 1000, 2500, 5000, 10000, 25000],
};

export interface Position {
  verb: string;
  asset: string;
  checkin: string;
  spread_pct: number; // entry plus exit swap/slippage cost, per cent of capital (0 for 1:1 USDC vaults/lending)
  drawdown_pct: number; // price drawdown the position can see
  yields: boolean; // whether the position earns its own yield (no idle T-bill charge)
  checkin_fee_pct: number; // fee per active check-in, per cent of capital
  active: boolean; // whether a check-in is a transaction or only a read
}

/** The position a sector's plan takes: action, asset, direct swap spread, drawdown, yield, cadence. */
export function positionFor(sector: Sector, category: string | null, name: string): Position {
  const c = category ?? '';
  if (sector === 'trade' && /Dexs/.test(c))
    return { verb: `Add liquidity to ${name}'s deepest stablecoin pair`, asset: 'USDC and USDT', checkin: 'confirm the position is in range and its points are counting (no transaction)', spread_pct: 0.2, drawdown_pct: 8, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'trade')
    return { verb: `Deposit USDC as margin on ${name} and hold a small hedged position (long and short the same market)`, asset: 'USDC', checkin: 'roll the hedged position once at the smallest size the venue allows', spread_pct: 0.3, drawdown_pct: 15, yields: false, checkin_fee_pct: 0.05, active: true };
  if (sector === 'lend')
    return { verb: `Supply USDC to ${name}'s main lending market and borrow nothing`, asset: 'USDC', checkin: 'confirm the supply still shows on the points page (no transaction)', spread_pct: 0, drawdown_pct: 3, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'vault')
    return { verb: `Deposit USDC into ${name}'s largest USDC vault`, asset: 'USDC', checkin: 'check the vault curator and cap have not changed and its points are counting (no transaction)', spread_pct: 0, drawdown_pct: 3, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'rwa')
    return { verb: `Mint or subscribe to ${name}'s yield token with USDC (finish its KYC first if it asks)`, asset: 'USDC', checkin: 'confirm the holding and its points on the issuer page (no transaction)', spread_pct: 0, drawdown_pct: 2, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'wrap' && /Bridge/.test(c))
    return { verb: `Bridge USDC across ${name} to its destination chain and use it there`, asset: 'USDC', checkin: `bridge the position back and forth once through ${name}`, spread_pct: 0.2, drawdown_pct: 3, yields: false, checkin_fee_pct: 0.06, active: true };
  if (sector === 'wrap')
    return { verb: `Stake the chain's native asset through ${name} and keep the receipt token`, asset: 'the native asset', checkin: 'confirm the receipt token and its points are counting (no transaction)', spread_pct: 0.3, drawdown_pct: 30, yields: true, checkin_fee_pct: 0, active: false };
  return { verb: `Deposit USDC into ${name}'s main product`, asset: 'USDC', checkin: 'make one qualifying action in the app (a small top-up or a claim)', spread_pct: 0.1, drawdown_pct: 10, yields: false, checkin_fee_pct: 0, active: true };
}

/**
 * Typical per-transaction gas and exchange USDC withdrawal fees by chain tier around the snapshot
 * date (a stated schedule, not a live quote). Unlisted chains price from 'other' and say so.
 */
export interface ChainCost {
  kind: string;
  gas: number;
  withdraw: number;
  basis: string;
}
export const CHAIN_KINDS: Record<string, { gas: number; withdraw: number; basis: string; chains: string[] }> = {
  ethereum: { gas: 1.5, withdraw: 4, basis: 'L1; about 150k gas a step', chains: ['Ethereum'] },
  bitcoin: { gas: 2, withdraw: 2, basis: 'L1; one typical transaction', chains: ['Bitcoin'] },
  tron: { gas: 1, withdraw: 1, basis: 'energy for a token transfer', chains: ['Tron'] },
  rollup: { gas: 0.03, withdraw: 0.5, basis: 'Ethereum rollup; blob-priced', chains: ['Base', 'Arbitrum', 'OP Mainnet', 'Optimism', 'zkSync Era', 'Starknet', 'Linea', 'Scroll', 'Ink', 'Mantle', 'Morph', 'World Chain', 'Unichain', 'Blast', 'Manta', 'X Layer', 'Plume Mainnet', 'Robinhood Chain', 'Taiko', 'Soneium', 'Mode', 'Zircuit', 'Abstract', 'Lisk', 'Fraxtal', 'Reya Network', 'RISE', 'Katana'] },
  fastl1: { gas: 0.05, withdraw: 0.5, basis: 'fast EVM chain or sidechain', chains: ['Binance', 'BSC', 'Polygon', 'Avalanche', 'Monad', 'Hyperliquid L1', 'Berachain', 'Plasma', 'Sonic', 'Kava', 'Ronin', 'Flare', 'Klaytn', 'Kaia', 'Chiliz', 'Stable', 'Arc', 'Tempo', 'Gnosis', 'Celo', 'Core', 'Sei', 'Mezo', 'RSK', 'BSquared', 'Bifrost Network', 'WEMIX', 'Pharos', 'Fluent', 'BOT Chain', 'Cronos', 'Metis', 'Rootstock'] },
  subcent: { gas: 0.01, withdraw: 0.2, basis: 'sub-cent fees', chains: ['Solana', 'Sui', 'Aptos', 'TON', 'Stellar', 'Algorand', 'Ripple', 'Near', 'Injective', 'Cardano', 'Hedera', 'Canton', 'Stacks', 'Provenance', 'Noble', 'XION', 'Proton', 'Qubic', 'Bittensor', 'Strato', 'Anubis'] },
  other: { gas: 0.1, withdraw: 1, basis: 'not in the table: assumed', chains: [] },
};
export function chainCost(chain: string): ChainCost {
  for (const [kind, k] of Object.entries(CHAIN_KINDS)) if (k.chains.includes(chain)) return { kind, gas: k.gas, withdraw: k.withdraw, basis: k.basis };
  const o = CHAIN_KINDS.other!;
  return { kind: 'other', gas: o.gas, withdraw: o.withdraw, basis: o.basis };
}

/** Pick the protocol's cheapest supported chain from the fee schedule (tie-broken by snapshot order). */
export function cheapestChain(chains: string[]): string {
  if (chains.length === 0) return 'Ethereum';
  let best = chains[0]!;
  let bestCost = Infinity;
  for (const ch of chains) {
    const cc = chainCost(ch);
    const total = 5 * cc.gas + cc.withdraw;
    if (total < bestCost) {
      bestCost = total;
      best = ch;
    }
  }
  return best;
}

/** Yearly expected exploit loss rate by how long the protocol has run. */
export function lossRatePct(age: number | null): number {
  if (age === null || age >= 730) return 1;
  if (age >= 365) return 1.5;
  return 2.5;
}

export interface Economics {
  capital: number;
  days: number;
  checkins: number;
  txs: number;
  gas: number;
  spread: number;
  checkin_fees: number;
  fees: number; // direct out-of-pocket fees: gas + swap spread + active check-in fees
  carry: number; // 4% T-bill opportunity cost when the position pays no yield of its own
  risk: number; // age-tiered smart-contract exploit reserve
  drop: number; // pro-rata expected drop: odds x value x drop_share x (capital / TVL) x (days / 365)
  net_of_fees: number; // drop - fees
  net: number; // drop - fees - carry - risk
  hours: number;
  per_hour_fees: number; // net_of_fees / hours
  per_hour: number; // net / hours
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  hurdle: string;
}

export interface FarmInput {
  tvl: number;
  odds: number;
  value: number;
  gas: number;
  withdraw: number;
  age: number | null;
  exitDropPct: number; // empirical 5th-percentile 7d drop from snapshot (e.g. -17.0)
  pos: Position;
}

/** The plan's direct fees, carry, exploit risk, drop and verdict for `capital` held `days`. */
export function economics(r: FarmInput, capital: number, days: number, maxDrawdown: number, dropShare: number = ASSUME.drop_share): Economics {
  const a = ASSUME;
  const checkins = Math.floor(days / a.checkin_days);
  const txs = 3 + (r.pos.active ? checkins : 0) + 2; // fund + approve + deposit, active check-ins, withdraw + claim
  const gas = txs * r.gas + r.withdraw;
  const spread = (capital * r.pos.spread_pct) / 100;
  const checkinFees = r.pos.active ? (capital * r.pos.checkin_fee_pct * checkins) / 100 : 0;
  const fees = gas + spread + checkinFees;
  const carry = r.pos.yields ? 0 : (capital * a.idle_yield_pct * days) / 36500;
  const risk = (capital * lossRatePct(r.age) * days) / 36500;
  const drop = (r.odds * r.value * dropShare * capital * days) / (r.tvl * a.drop_year_days);
  const netOfFees = drop - fees;
  const net = drop - fees - carry - risk;
  const hours = a.setup_hours + checkins * (r.pos.active ? a.checkin_hours : a.look_hours) + a.exit_hours;
  const perHourFees = netOfFees / hours;
  const perHour = net / hours;
  let verdict: Economics['verdict'];
  let hurdle: string;
  if (r.pos.drawdown_pct > maxDrawdown) {
    verdict = 'SKIP';
    hurdle = `drawdown ${r.pos.drawdown_pct}% exceeds ${maxDrawdown}% limit`;
  } else if (netOfFees <= 0) {
    verdict = 'SKIP';
    hurdle = `fees exceed drop by ${usd(-netOfFees)}`;
  } else if (net >= a.farm_net_usd && perHour >= a.farm_per_hour_usd) {
    verdict = 'FARM';
    hurdle = `clears fees, risk & ${usd(a.farm_per_hour_usd)}/h`;
  } else {
    verdict = 'MARGINAL';
    const needNet = Math.max(a.farm_net_usd, a.farm_per_hour_usd * hours);
    hurdle = net <= 0 ? `fails carry+risk by ${usd(-net)}` : `fails ${usd(a.farm_per_hour_usd)}/h by ${usd(needNet - net)}`;
  }
  return { capital, days, checkins, txs, gas, spread, checkin_fees: checkinFees, fees, carry, risk, drop, net_of_fees: netOfFees, net, hours, per_hour_fees: perHourFees, per_hour: perHour, verdict, hurdle };
}

/** The smallest capital on the ladder, up to the budget, at which the plan earns FARM, or null. */
export function minViable(r: FarmInput, days: number, maxDrawdown: number, budget: number, dropShare: number = ASSUME.drop_share): number | null {
  for (const c of ASSUME.ladder) if (c <= budget && economics(r, c, days, maxDrawdown, dropShare).verdict === 'FARM') return c;
  return null;
}

/** The plan a reader runs: at its minimum viable capital for FARM, else at the whole budget. */
export function planFor(r: FarmInput, days: number, maxDrawdown: number, budget: number, dropShare: number = ASSUME.drop_share): { viable: number | null; e: Economics } {
  const viable = minViable(r, days, maxDrawdown, budget, dropShare);
  return { viable, e: economics(r, viable ?? budget, days, maxDrawdown, dropShare) };
}

const usd = (n: number): string => {
  const v = Math.abs(n);
  const s = v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? v.toFixed(0) : v.toFixed(2);
  return `${n < 0 ? '-' : ''}$${s}`;
};
const mins = (h: number): string => (h >= 1 ? `${h.toFixed(h % 1 === 0 ? 0 : 1)} h` : `${Math.round(h * 60)} min`);

export interface StepRow {
  tag: string;
  when: string;
  action: string;
  cost: string;
  time: string;
}

/** Nine concrete, costed, timed steps; Step 9 is the full bill reconciling fees, carry, risk and net. */
export function planSteps(slug: string, name: string, chain: string, r: FarmInput, e: Economics, viable: number | null, dropShare: number = ASSUME.drop_share): StepRow[] {
  const p = r.pos;
  const g = r.gas;
  const a = ASSUME;
  const asset = p.asset === 'the native asset' ? `${chain}'s native asset` : p.asset;
  const exitPct = Math.round(100 + r.exitDropPct);
  const exitTvl = (r.tvl * exitPct) / 100;
  const beAll = e.drop > 0 ? (dropShare * (e.fees + e.carry + e.risk)) / e.drop : null;
  const spreadHalf = e.spread > 0 ? ` and ${usd(e.spread / 2)} swap spread` : '';
  return [
    { tag: 'SETUP', when: 'Day 0', action: `Create a fresh wallet on ${chain} (cheapest supported chain) dedicated to ${name}; keep the seed offline.`, cost: '$0', time: '10 min' },
    { tag: 'VERIFY', when: 'Day 0', action: `Open ${name} from its DefiLlama page (defillama.com/protocol/${slug}) and verify the app URL and contracts against its docs.`, cost: '$0', time: '5 min' },
    { tag: 'FUND', when: 'Day 0', action: `Withdraw ${usd(e.capital)} of ${asset} plus a small gas buffer to the ${chain} wallet straight from an exchange.`, cost: `${usd(r.withdraw + g)} (${usd(r.withdraw)} withdrawal + ${usd(g)} gas)`, time: '20 min' },
    { tag: 'DEPOSIT', when: 'Day 0', action: `${p.verb}: ${usd(e.capital)} in one deposit (${((100 * e.capital) / r.tvl).toFixed(4)}% of ${money(r.tvl)} TVL), then check ${name}'s points page.`, cost: `${usd(2 * g)} gas${spreadHalf}`, time: '25 min' },
    {
      tag: 'CADENCE',
      when: `Every ${a.checkin_days}d (${e.checkins}x)`,
      action: `${p.checkin[0]!.toUpperCase()}${p.checkin.slice(1)}; confirm points balance updates.`,
      cost: p.active ? `${usd(e.checkins * g + e.checkin_fees)} (${usd(g)} gas${e.checkin_fees > 0 ? ` + ${usd(e.checkin_fees / Math.max(1, e.checkins))} fee` : ''} each)` : '$0 (read-only)',
      time: `${mins(e.checkins * (p.active ? a.checkin_hours : a.look_hours))} total`,
    },
    { tag: 'EXIT RULE', when: 'At check-ins', action: `Withdraw immediately if ${name}'s TVL falls below ${money(exitTvl)} (snapshot 5th-percentile 7d drop, ${r.exitDropPct.toFixed(1)}%), withdrawals pause, or an exploit is reported.`, cost: `$0; caps ${p.drawdown_pct}% drawdown`, time: 'in check-ins' },
    { tag: 'UNWIND', when: `Day ${e.days}`, action: `Withdraw the full ${usd(e.capital)} position back to USDC and keep the wallet active for any retroactive claim.`, cost: `${usd(g)} gas${spreadHalf}`, time: '20 min' },
    { tag: 'CLAIM', when: 'At launch', action: `Claim only via ${name}'s official app/docs if a token launches, and log every hash, date and USD value for tax records.`, cost: `${usd(g)} gas`, time: '10 min' },
    {
      tag: 'BILL',
      when: 'Summary',
      action: `${usd(e.capital)} for ${e.days}d on ${chain}: modelled drop ${usd(e.drop)} (${(100 * r.odds).toFixed(0)}% odds x ${money(r.value)} x ${(100 * dropShare).toFixed(0)}% share) - direct fees ${usd(e.fees)} = ${usd(e.net_of_fees)} net of fees; less ${usd(e.carry)} idle carry & ${usd(e.risk)} exploit reserve = ${usd(e.net)} full net (${usd(e.per_hour)}/h): ${e.verdict} (${e.hurdle}).${beAll !== null ? ` Full break-even at ${(100 * beAll).toFixed(1)}% drop share.` : ''}${viable !== null ? ` Min FARM ticket: ${usd(viable)}.` : ''}`,
      cost: `${usd(e.fees)} fees + ${usd(e.carry + e.risk)} carry/risk`,
      time: `${mins(e.hours)} total`,
    },
  ];
}

/** A dollar figure for prose: $1.2B, $34.5M, $820K. */
export function money(n: number): string {
  const v = Math.abs(n);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e4) return `$${Math.round(v / 1e3)}K`;
  return usd(n);
}

/** One step as a board.json string, 20 to 600 characters. */
export function stepString(s: StepRow): string {
  const t = `${s.when} [${s.tag}]: ${s.action} Cost: ${s.cost}. Time: ${s.time}.`;
  return t.length > 600 ? `${t.slice(0, 597)}...` : t;
}
