// The snapshot, read and sorted into a ledger: every one of its protocols lands in exactly one group,
// and the subjects the two models learn from and score are built from the snapshot's own fields.

import { quantile } from './stats.ts';

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export function parseSnapshot(text: string): Snapshot {
  const o = JSON.parse(text) as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) throw new Error('snapshot.json lacks as_of, protocols or watchlist');
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const protocols = (o.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug),
    name: String(p.name),
    category: str(p.category),
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: num(p.tvl_usd) ?? 0,
    change_7d: num(p.change_7d),
    mcap_usd: num(p.mcap_usd),
    listed_at: str(p.listed_at),
    gecko_id: str(p.gecko_id),
    symbol: str(p.symbol),
  }));
  return { as_of: o.as_of, source: String(o.source), floor_usd: Number(o.floor_usd), protocols, watchlist: o.watchlist as string[] };
}

/** Sectors: DefiLlama's 50-odd categories folded into six groups the models can learn from. */
export type Sector = 'trade' | 'lend' | 'vault' | 'rwa' | 'wrap' | 'other';
const SECTOR_OF: Record<string, Sector> = {};
const put = (s: Sector, names: string) => names.split(',').forEach((n) => (SECTOR_OF[n.trim()] = s));
put('trade', 'Dexs, Derivatives, Options, Prediction Market, Synthetics, Interest Rate Derivatives, NFT Marketplace, OTC Marketplace');
put('lend', 'Lending, CDP, CDP Manager, Uncollateralized Lending, Collateral Management, Collateral Markets');
put('vault', 'Risk Curators, Onchain Capital Allocator, Yield, Yield Aggregator, Liquidity Manager, Leveraged Farming, Farm, Indexes, Options Vault, Basis Trading');
put('rwa', 'RWA, Dual-Token Stablecoin, Algo-Stables, Stablecoin Issuer, Stablecoin Wrapper, Reserve Currency, CeDeFi');
put('wrap', 'Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, Restaking, Staking Pool, Anchor BTC, Decentralized BTC, Chain');
export const SECTORS: Sector[] = ['trade', 'lend', 'vault', 'rwa', 'wrap', 'other'];
export const sectorOf = (category: string | null): Sector => (category === null ? 'other' : SECTOR_OF[category] ?? 'other');

export const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
export const recordsToken = (p: Protocol): boolean => p.gecko_id !== null || p.symbol !== null;
export const isExchange = (p: Protocol): boolean => p.category === 'CEX' || EXCHANGE_NAME.test(p.name);
/** The watchlist's own product rule: a wrapped, staked or bridged product of another asset. */
export const WRAPPER_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
/** A name ending in a version marker (a space, then V2, v3, 2.0 and the like): one release of a wider protocol. */
export const VERSIONED = /\s(v\d+(\.\d+)?|\d+\.\d+)$/i;
export const isWrapper = (p: Protocol): boolean => (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) || /\b(wrapped|staked|staking)\b/i.test(p.name) || VERSIONED.test(p.name);
/** A peer the board could hold: not an exchange, and not in a category the watchlist's rule never
 *  lists (bridges, liquid staking and restaking, restaked BTC). The odds model learns from these. */
export const isBoardLike = (p: Protocol): boolean => !isExchange(p) && !(p.category !== null && WRAPPER_CATEGORIES.has(p.category));

/** A brand stem: the name's first word, lower-cased letters and digits (three or more of them). */
export function stemOf(name: string): string | null {
  const w = name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/)[0] ?? '';
  return w.length >= 3 ? w : null;
}

/** Whole days from `listed` to `asOf`, or null when DefiLlama gives no listing day. */
export function ageDays(asOf: string, listed: string | null): number | null {
  if (listed === null) return null;
  const d = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listed}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

/** What the models see of one subject: a pre-token protocol, or a token family it is compared with. */
export interface Subject {
  slug: string;
  name: string;
  category: string | null;
  sector: Sector;
  chainsList: string[];
  tvl: number;
  change: number | null;
  chains: number;
  age: number; // days on DefiLlama with no token recorded; an undated listing gets its floor (undatedAge)
  dated: boolean; // false when DefiLlama gives no listing day
  brand: number;
  catRank: number;
  listedOrder: number;
}

/** The six disjoint groups of the protocol ledger: their counts add up to the snapshot's count. 'brand'
 *  records no token, but another protocol sharing its first name word records one that trades: a
 *  launch there is likely that token, not a new one, so it is set aside unless the watchlist names it. */
export type Group = 'ranked' | 'trades' | 'unpriced' | 'exchange' | 'wrapper' | 'brand';

export interface Ledger {
  group: Map<string, Group>;
  counts: Record<Group, number>;
  brandToken: Map<string, string>;
}

export interface Family {
  key: string;
  symbol: string | null;
  mcap: number;
  members: Protocol[];
  subject: Subject;
}

export class Universe {
  readonly snap: Snapshot;
  readonly bySlug: Map<string, Protocol>;
  readonly stems = new Map<string, Protocol[]>();
  readonly catRank = new Map<string, number>();
  readonly ledger: Ledger;
  readonly families: Family[];
  /** The snapshot's first dated listing. DefiLlama gives no day for protocols it tracked before it
   *  began dating listings, so an undated protocol has run at least from then: undatedAge days. */
  readonly datedSince: string;
  readonly undatedAge: number;
  /** The snapshot's empirical 5th-percentile 7-day TVL change (negative percent, e.g. -17.0): drives the exit rule. */
  readonly exitDropPct: number;

  constructor(snap: Snapshot) {
    this.snap = snap;
    this.datedSince = snap.protocols.map((p) => p.listed_at).filter((d): d is string => d !== null).sort()[0] ?? snap.as_of;
    this.undatedAge = ageDays(snap.as_of, this.datedSince) ?? 0;
    const ch7 = snap.protocols.map((p) => p.change_7d).filter((x): x is number => x !== null);
    this.exitDropPct = ch7.length >= 20 ? Math.min(-10, Math.max(-35, quantile(ch7, 0.05))) : -20;
    this.bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
    for (const p of snap.protocols) {
      const s = stemOf(p.name);
      if (s !== null) (this.stems.get(s) ?? this.stems.set(s, []).get(s)!).push(p);
    }
    // TVL rank inside the category, 0 (smallest) to 1 (largest), over the whole snapshot.
    const byCat = new Map<string, Protocol[]>();
    for (const p of snap.protocols) {
      const k = p.category ?? '(none)';
      (byCat.get(k) ?? byCat.set(k, []).get(k)!).push(p);
    }
    for (const list of byCat.values()) {
      const sorted = [...list].sort((a, b) => a.tvl_usd - b.tvl_usd || cmp(a.slug, b.slug));
      sorted.forEach((p, i) => this.catRank.set(p.slug, sorted.length === 1 ? 0.5 : i / (sorted.length - 1)));
    }
    this.ledger = this.buildLedger();
    this.families = this.buildFamilies();
  }

  /** Protocols sharing this one's brand stem, itself excluded. */
  siblings(p: Protocol): Protocol[] {
    const s = stemOf(p.name);
    return s === null ? [] : (this.stems.get(s) ?? []).filter((q) => q.slug !== p.slug);
  }

  private buildLedger(): Ledger {
    const group = new Map<string, Group>();
    const counts: Record<Group, number> = { ranked: 0, trades: 0, unpriced: 0, exchange: 0, wrapper: 0, brand: 0 };
    const watch = new Set(this.snap.watchlist);
    const brandToken = new Map<string, string>();
    for (const p of this.snap.protocols) {
      let g: Group;
      if (recordsToken(p)) g = (p.mcap_usd ?? 0) > 0 ? 'trades' : 'unpriced';
      else if (isExchange(p)) g = 'exchange';
      else if (isWrapper(p)) g = 'wrapper';
      else {
        const sib = this.siblings(p).find((q) => recordsToken(q) && !isExchange(q));
        if (sib !== undefined) brandToken.set(p.slug, sib.symbol ?? sib.gecko_id ?? sib.name);
        g = sib !== undefined && !watch.has(p.slug) ? 'brand' : 'ranked';
      }
      group.set(p.slug, g);
      counts[g]++;
    }
    return { group, counts, brandToken };
  }

  /** Above the floor with no token, yet off the watchlist: the house rule left it out for a reason the
   *  snapshot's ten fields do not show, a parent protocol DefiLlama names. Ranked, and badged. */
  offList(p: Protocol): boolean {
    return this.ledger.group.get(p.slug) === 'ranked' && p.tvl_usd >= this.snap.floor_usd && !this.snap.watchlist.includes(p.slug);
  }

  /** Days with no token on record: from the listing day, or the undated floor. */
  ageOf(p: Protocol): number {
    return ageDays(this.snap.as_of, p.listed_at) ?? this.undatedAge;
  }

  /** A protocol as a subject of the models. */
  subject(p: Protocol): Subject {
    return {
      slug: p.slug,
      name: p.name,
      category: p.category,
      sector: sectorOf(p.category),
      chainsList: p.chains,
      tvl: Math.max(1, p.tvl_usd),
      change: p.change_7d,
      chains: Math.max(1, p.chains.length),
      age: this.ageOf(p),
      dated: p.listed_at !== null,
      brand: 1 + this.siblings(p).length,
      catRank: this.catRank.get(p.slug) ?? 0.5,
      listedOrder: p.listed_at === null ? 0 : Date.parse(`${p.listed_at}T00:00:00Z`) / 86_400_000,
    };
  }

  /**
   * Token families: every protocol that records a token, grouped by CoinGecko id (a ticker-only entry
   * joins the id that carries its ticker). A family's market cap is its token's; its TVL is the sum
   * of its members', so a token is weighed against everything it stands behind. Exchanges are left out.
   */
  private buildFamilies(): Family[] {
    const tickerToId = new Map<string, string>();
    for (const p of this.snap.protocols) if (p.gecko_id !== null && p.symbol !== null) tickerToId.set(p.symbol.toUpperCase(), p.gecko_id);
    const groups = new Map<string, Protocol[]>();
    for (const p of this.snap.protocols) {
      if (!recordsToken(p)) continue;
      const key = p.gecko_id ?? tickerToId.get(p.symbol!.toUpperCase()) ?? `ticker:${p.symbol!.toUpperCase()}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
    }
    const out: Family[] = [];
    for (const [key, members] of [...groups].sort((a, b) => cmp(a[0], b[0]))) {
      const mcap = Math.max(0, ...members.map((p) => p.mcap_usd ?? 0));
      const biggest = [...members].sort((a, b) => b.tvl_usd - a.tvl_usd || cmp(a.slug, b.slug))[0]!;
      if (members.some(isExchange)) continue;
      const tvl = members.reduce((s, p) => s + p.tvl_usd, 0);
      const known = members.filter((p) => p.change_7d !== null);
      const knownTvl = known.reduce((s, p) => s + p.tvl_usd, 0);
      const change = knownTvl > 0 ? known.reduce((s, p) => s + p.tvl_usd * p.change_7d!, 0) / knownTvl : null;
      const dated = members.every((p) => p.listed_at !== null);
      const base = this.subject(biggest);
      const famChains = [...new Set(members.flatMap((p) => p.chains))];
      const subject: Subject = {
        ...base,
        slug: biggest.slug,
        chainsList: famChains,
        tvl: Math.max(1, tvl),
        change,
        chains: Math.max(1, famChains.length),
        age: Math.max(...members.map((p) => this.ageOf(p))),
        dated,
        listedOrder: dated ? Math.min(...members.map((p) => Date.parse(`${p.listed_at}T00:00:00Z`) / 86_400_000)) : 0,
      };
      out.push({ key, symbol: members.find((p) => p.symbol !== null)?.symbol ?? null, mcap, members, subject });
    }
    return out;
  }
}

export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
