// The farm plan: what one position in a protocol costs, what it may earn, and the steps to run it.
// The same arithmetic runs in the dashboard (dashboard/app.js, function economics), so the page's
// sliders recompute a plan exactly as main.ts wrote it into board.json.

import type { Sector } from './universe.ts';

/** The plan's stated assumptions. Every figure a plan shows follows from these and the row. */
export const ASSUME = {
  budget_usd: 10000, // the most the reader puts into one protocol (the page's slider)
  horizon_days: 120, // how long the position is held (the page's slider)
  max_drawdown_pct: 35, // the largest price drawdown the reader accepts (the page's slider)
  drop_share: 0.15, // users' drop as a share of the value if the token launched
  drop_year_days: 365, // the drop is split pro rata over one year of the protocol's TVL
  checkin_days: 14, // one qualifying action every 14 days
  setup_hours: 1, // wallet, check, fund, deposit, points page: 10 + 5 + 20 + 15 + 10 minutes
  checkin_hours: 0.15, // an active check-in (a transaction)
  look_hours: 0.05, // a passive check-in (a look at the points page)
  exit_hours: 0.5,
  farm_net_usd: 25, // FARM needs at least this net...
  farm_per_hour_usd: 30, // ...and at least this per hour of the reader's time
  idle_yield_pct: 4, // what the capital would earn idle (a T-bill), charged when the position pays no yield
  exit_tvl_pct: 70, // leave early if TVL prints below this share of today's
  ladder: [250, 500, 1000, 2500, 5000, 10000, 25000],
};

export interface Position {
  verb: string;
  asset: string;
  checkin: string;
  spread_pct: number; // entry plus exit, per cent of capital
  drawdown_pct: number; // price drawdown the position can see
  yields: boolean; // whether the position earns its own yield (no idle charge)
  checkin_fee_pct: number; // fee per check-in, per cent of capital
  active: boolean; // whether a check-in is a transaction (activity points) or only a look (balance points)
}

/** The position a sector's plan takes: the action, its asset, its spread, its drawdown. */
export function positionFor(sector: Sector, category: string | null, name: string): Position {
  const c = category ?? '';
  if (sector === 'trade' && /Dexs/.test(c))
    return { verb: `Add liquidity to ${name}'s deepest stablecoin pair`, asset: 'USDC and USDT', checkin: 'confirm the position is in range and its points are counting (no transaction)', spread_pct: 0.2, drawdown_pct: 8, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'trade')
    return { verb: `Deposit USDC as margin on ${name} and hold a small hedged position (long and short the same market)`, asset: 'USDC', checkin: 'roll the hedged position once, at the smallest size the venue allows', spread_pct: 0.3, drawdown_pct: 15, yields: false, checkin_fee_pct: 0.05, active: true };
  if (sector === 'lend')
    return { verb: `Supply USDC to ${name}'s main market and borrow nothing`, asset: 'USDC', checkin: 'confirm the supply still shows on the points page (no transaction)', spread_pct: 0.1, drawdown_pct: 3, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'vault')
    return { verb: `Deposit USDC into ${name}'s largest USDC vault`, asset: 'USDC', checkin: 'check the vault curator and cap have not changed and its points are counting (no transaction)', spread_pct: 0.1, drawdown_pct: 3, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'rwa')
    return { verb: `Mint or subscribe to ${name}'s yield token with USDC (finish its KYC first if it asks)`, asset: 'USDC', checkin: 'confirm the holding and its points on the issuer page (no transaction)', spread_pct: 0.1, drawdown_pct: 2, yields: true, checkin_fee_pct: 0, active: false };
  if (sector === 'wrap' && /Bridge/.test(c))
    return { verb: `Bridge USDC across ${name} to its destination chain and use it there`, asset: 'USDC', checkin: `bridge the position back and forth once through ${name}`, spread_pct: 0.2, drawdown_pct: 3, yields: false, checkin_fee_pct: 0.06, active: true };
  if (sector === 'wrap')
    return { verb: `Stake the chain's native asset through ${name} and keep the receipt token`, asset: 'the native asset', checkin: 'confirm the receipt token and its points are counting (no transaction)', spread_pct: 0.3, drawdown_pct: 30, yields: true, checkin_fee_pct: 0, active: false };
  return { verb: `Deposit USDC into ${name}'s main product`, asset: 'USDC', checkin: 'make one qualifying action in the app (a deposit top-up or a claim)', spread_pct: 0.2, drawdown_pct: 10, yields: false, checkin_fee_pct: 0, active: true };
}

/**
 * What a transaction and an exchange withdrawal cost on each chain, in dollars: a stated table of
 * typical fees around the snapshot's day, not a live quote. A chain the table does not name is
 * charged the 'other' row and says so.
 */
export interface ChainCost {
  kind: string; // the table row it prices from
  gas: number; // one transaction (an approve, a deposit, a claim)
  withdraw: number; // an exchange's withdrawal fee for USDC to this chain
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

/** Yearly chance of losing the position to an exploit, by how long the protocol has run. */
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
  idle: number;
  risk: number;
  fees: number; // gas + spread + check-in fees + idle
  drop: number; // expected drop: odds x value x share x your share of a year's TVL
  net: number;
  hours: number;
  per_hour: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

export interface FarmInput {
  tvl: number;
  odds: number;
  value: number;
  gas: number; // one transaction on its chain
  withdraw: number; // the exchange withdrawal to its chain
  age: number | null;
  pos: Position;
}

/** The plan's money and time for `capital` held `days`: every figure the steps quote. */
export function economics(r: FarmInput, capital: number, days: number, maxDrawdown: number, dropShare: number = ASSUME.drop_share): Economics {
  const a = ASSUME;
  const checkins = Math.floor(days / a.checkin_days);
  const txs = 3 + (r.pos.active ? checkins : 0) + 2; // fund + approve + deposit, active check-ins, withdraw + claim
  const gas = txs * r.gas + r.withdraw; // and one exchange withdrawal to its chain
  const spread = (capital * r.pos.spread_pct) / 100;
  const checkinFees = r.pos.active ? (capital * r.pos.checkin_fee_pct * checkins) / 100 : 0;
  const idle = r.pos.yields ? 0 : (capital * a.idle_yield_pct * days) / 36500;
  const risk = (capital * lossRatePct(r.age) * days) / 36500;
  const fees = gas + spread + checkinFees + idle;
  const drop = (r.odds * r.value * dropShare * capital * days) / (r.tvl * a.drop_year_days);
  const net = drop - fees - risk;
  const hours = a.setup_hours + checkins * (r.pos.active ? a.checkin_hours : a.look_hours) + a.exit_hours;
  const perHour = net / hours;
  const verdict = r.pos.drawdown_pct > maxDrawdown || net <= 0 ? 'SKIP' : net >= a.farm_net_usd && perHour >= a.farm_per_hour_usd ? 'FARM' : 'MARGINAL';
  return { capital, days, checkins, txs, gas, spread, checkin_fees: checkinFees, idle, risk, fees, drop, net, hours, per_hour: perHour, verdict };
}

/** The smallest capital on the ladder, up to the budget, at which the plan earns FARM, or null. */
export function minViable(r: FarmInput, days: number, maxDrawdown: number, budget: number): number | null {
  for (const c of ASSUME.ladder) if (c <= budget && economics(r, c, days, maxDrawdown).verdict === 'FARM') return c;
  return null;
}

/** The plan a reader runs: at its minimum viable capital, else at the whole budget. */
export function planFor(r: FarmInput, days: number, maxDrawdown: number, budget: number): { viable: number | null; e: Economics } {
  const viable = minViable(r, days, maxDrawdown, budget);
  return { viable, e: economics(r, viable ?? budget, days, maxDrawdown) };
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

/** The plan as tagged, dated steps: what to do, what it costs, how long it takes; the last is the bill. */
export function planSteps(slug: string, name: string, chain: string, r: FarmInput, e: Economics, viable: number | null): StepRow[] {
  const p = r.pos;
  const g = r.gas;
  const a = ASSUME;
  const asset = p.asset === 'the native asset' ? `${chain}'s native asset` : p.asset;
  const tbill = (e.capital * a.idle_yield_pct * e.days) / 36500;
  const breakEven = e.drop > 0 ? (a.drop_share * (e.fees + e.risk)) / e.drop : null;
  return [
    { tag: 'SETUP', when: 'Day 0', action: `Make a fresh wallet for ${chain} that holds only this farm; keep its seed offline.`, cost: '$0', time: '10 min' },
    { tag: 'VERIFY', when: 'Day 0', action: `Reach ${name} from its DefiLlama page (defillama.com/protocol/${slug}) and match the app's address and contracts against its docs; never follow a link sent to you.`, cost: '$0', time: '5 min' },
    { tag: 'FUND', when: 'Day 0', action: `Withdraw ${usd(e.capital)} of ${asset} plus a little gas to the wallet on ${chain}, straight from an exchange.`, cost: `${usd(r.withdraw + g)} (${usd(r.withdraw)} withdrawal to ${chain} and one ${usd(g)} transaction)`, time: '20 min' },
    { tag: 'CORE', when: 'Day 0', action: `${p.verb}: ${usd(e.capital)}, in one deposit (${((100 * e.capital) / r.tvl).toFixed(4)}% of its ${money(r.tvl)} TVL).`, cost: `${usd(2 * g)} gas and ${usd(e.spread / 2)} entry spread`, time: '15 min' },
    { tag: 'POINTS', when: 'Day 0', action: `Open ${name}'s own points or rewards page, link the wallet if it asks, and note the starting balance.`, cost: '$0', time: '10 min' },
    {
      tag: 'CADENCE',
      when: `Every ${a.checkin_days} days (${e.checkins}x)`,
      action: `${p.checkin[0]!.toUpperCase()}${p.checkin.slice(1)}; check the points balance moved.`,
      cost: p.active ? `${usd(e.checkins * g + e.checkin_fees)} in all (${usd(g)} gas each${e.checkin_fees > 0 ? ` and ${usd(e.checkin_fees / Math.max(1, e.checkins))} fee each` : ''})` : '$0 (no transaction)',
      time: `${mins(e.checkins * (p.active ? a.checkin_hours : a.look_hours))} in all`,
    },
    { tag: 'WATCH', when: 'At each check-in', action: `Exit rule: withdraw at once if ${name}'s TVL prints below ${money((r.tvl * a.exit_tvl_pct) / 100)} (${a.exit_tvl_pct}% of today's), if withdrawals pause, or if it reports an exploit.`, cost: `$0; the rule caps the ${p.drawdown_pct}% drawdown this position can see`, time: 'inside the check-ins' },
    { tag: 'EXIT', when: `Day ${e.days}`, action: 'Withdraw the whole position and swap back to USDC; keep the wallet, since a drop goes to it.', cost: `${usd(g)} gas and ${usd(e.spread / 2)} exit spread`, time: '20 min' },
    { tag: 'CLAIM', when: 'At launch', action: `If ${name} announces a token, claim only from the link in its own app or docs, and sell or hold by your own rule.`, cost: `${usd(g)} gas`, time: '10 min' },
    { tag: 'RECORD', when: 'Throughout', action: 'Log every transaction (date, hash, asset, dollar value); a drop is income in many places on the day it lands.', cost: '$0', time: 'inside the steps above' },
    {
      tag: 'BILL',
      when: 'The bill',
      action: `${usd(e.capital)} for ${e.days} days: expected drop ${usd(e.drop)} (odds ${(100 * r.odds).toFixed(0)}% x ${money(r.value)} x ${100 * a.drop_share}% to users x your share of a year's TVL), fees ${usd(e.fees)}, exploit risk ${usd(e.risk)}; net ${usd(e.net)}, ${usd(e.per_hour)} an hour: ${e.verdict}. The same money in a ${a.idle_yield_pct}% T-bill earns ${usd(tbill)}${p.yields ? ', which the position earns too' : ', charged above as idle yield'}.${breakEven !== null ? ` Fees and risk are covered above a ${(100 * breakEven).toFixed(1)}% drop share.` : ''}${viable !== null ? ` ${usd(viable)} is the least capital that reaches FARM.` : ` No capital up to ${usd(e.capital)} reaches FARM.`}`,
      cost: `${usd(e.fees)} fees, ${usd(e.risk)} expected loss`,
      time: `${mins(e.hours)} of your time`,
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
