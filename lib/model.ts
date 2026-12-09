// The token radar's model: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol that records no token and is not a wrapped, staked, bridged or
// exchange product of one that trades. The product tests are the watchlist's own, applied to the
// whole snapshot at any size: the watchlist is the floor (every one of its 40 slugs is on the
// board), and the 158 pre-token protocols below its $50M line are the early rows the radar
// exists to find. Protocols whose token already trades are never ranked; the dashboard sets
// them aside with the market caps the snapshot records.
//
// Implied value is calibrated from the snapshot itself, not asserted. The snapshot's token-bearing
// protocols say what the market pays per dollar of TVL: for each of them, ratio = mcap_usd /
// tvl_usd. A pre-token protocol's base multiple is the median ratio of the live protocols in its
// own category, shrunk toward the global median by the peer count, so a category with two wild
// peers cannot dominate the board:
//
//   peers(c)        = live, non-CEX protocols in category c with a recorded market cap
//   multiple(c)     = clamp( (n * median(peers(c)) + SHRINK * global_median) / (n + SHRINK),
//                            MULT_MIN, MULT_MAX )          (n = 0: the global median itself)
//   growth_mult     = 1 + clamp(change_7d, -60, 120) / 100 * GROWTH_WEIGHT
//   maturity_mult   = 0.6 + min(age_days, 1095) / 1095 * 0.4
//   implied_value   = round( tvl_usd * multiple(category) * growth_mult * maturity_mult )
//
// Age is the days since DefiLlama first tracked the protocol: how long it has run with no token.
// A protocol with no listed date is scored at the board's own median age, computed from the
// snapshot, never at a flattering guess. No protocol name is special-cased anywhere: one function
// scores every row, and the dashboard prints the calibration so a reader can check it.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  shrink_peers: number;
  multiple_min: number;
  multiple_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
}

export const MODEL: ModelConstants = {
  shrink_peers: 6,
  multiple_min: 0.04,
  multiple_max: 1.2,
  growth_weight: 0.6,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
};

/** The model's version label: the dashboard names it and board rows carry it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's "already trading" strip carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's calibration: how many live peers priced it, and the multiple they imply. */
export interface CategoryCalibration {
  category: string | null;
  peers: number;
  peer_median: number | null;
  multiple: number;
}

/** The whole calibration the snapshot produced: one global median and a multiple per category. */
export interface Calibration {
  global_median: number;
  live_peers: number;
  by_category: CategoryCalibration[];
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  tier: 'watchlist' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: everything the page renders, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  tier: 'watchlist' | 'early';
  peer_multiple: number;
  peer_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied_value_usd: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

/** Everything the dashboard needs: the board, the calibration, the live set, the counts. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  live_peers: number;
  categories: CategoryCalibration[];
  scanned_size: number;
  live_size: number;
  product_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list, or null for an empty one. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of a token that already trades, never a launch of their own. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names a product may not begin with: the product is the exchange's, not a launch. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Whether a protocol is a wrapped, staked, bridged or exchange product of a token that already
 * trades: the watchlist's own product tests, applied at any size. A product is not a token that
 * does not exist yet, so the board never ranks one.
 */
export function isProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((name) => p.name.startsWith(name));
}

/** Whether a protocol is one the board may rank: pre-token and not a product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isProduct(p);
}

/**
 * The calibration: what the market pays per dollar of TVL, read off the snapshot's own live
 * protocols. Centralised exchanges are left out of the peer set: an exchange token's price is not
 * evidence about a protocol launch. Every other token-bearing protocol with a TVL counts.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const peers = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.tvl_usd > 0 && p.category !== 'CEX');
  const ratios = peers.map((p) => p.mcap_usd! / p.tvl_usd);
  const globalMedian = median(ratios) ?? 0;
  const groups = new Map<string, number[]>();
  for (const p of peers) {
    const key = p.category ?? '';
    const list = groups.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    groups.set(key, list);
  }
  const byCategory: CategoryCalibration[] = [...groups.entries()]
    .map(([key, list]) => {
      const med = median(list)!;
      const n = list.length;
      const shrunk = (n * med + model.shrink_peers * globalMedian) / (n + model.shrink_peers);
      return {
        category: key === '' ? null : key,
        peers: n,
        peer_median: round4(med),
        multiple: round4(Math.min(model.multiple_max, Math.max(model.multiple_min, shrunk))),
      };
    })
    .sort((a, b) => b.peers - a.peers || String(a.category).localeCompare(String(b.category)));
  return { global_median: round4(globalMedian), live_peers: peers.length, by_category: byCategory };
}

/** A category's calibrated multiple and peer count; a category with no live peers gets the global median. */
function multipleFor(calibration: Calibration, category: string | null, model: ModelConstants): { multiple: number; peers: number } {
  const found = calibration.by_category.find((c) => c.category === category);
  if (found !== undefined) return { multiple: found.multiple, peers: found.peers };
  return { multiple: Math.min(model.multiple_max, Math.max(model.multiple_min, calibration.global_median)), peers: 0 };
}

/** The multipliers and the implied value one protocol gets under `model` and `calibration`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  calibration: Calibration,
  unknownAgeDays: number,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; multiple: number; peers: number } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? unknownAgeDays;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const { multiple, peers } = multipleFor(calibration, protocol.category, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, growthPct, growthMult, maturityMult, age, multiple, peers };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, calibration: Calibration = calibrate(snapshot, model)): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  // The board: every rankable protocol in the snapshot. The watchlist is guaranteed first, so a
  // slug the snapshot somehow no longer carries would be caught by boardIssue, never silently lost.
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  // The age an undated protocol is scored at: the median age of the board's dated protocols.
  const datedAges = [...chosen.values()].map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null);
  const unknownAgeDays = Math.round(median(datedAges) ?? 365);

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model, calibration, unknownAgeDays) }));
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    tier: watchlist.has(s.p.slug) ? ('watchlist' as const) : ('early' as const),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: s.multiple,
      peer_count: s.peers,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The second chain a protocol names, when it has one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** What one transaction costs in gas, from the chain: Ethereum mainnet is dear, the rest are not. */
function gasFor(chain: string): { one: string; weekly: string } {
  if (chain === 'Ethereum') return { one: 'about $9 of gas', weekly: 'about $6 of gas a week' };
  return { one: 'about $1 of gas', weekly: 'about $1 of gas a week' };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 250;
  if (p.tvl_usd >= 50_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's two working actions: the position to open, and the second leg that makes it count. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { open: string; second: string; weekly: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager')) {
    return {
      open: `Deposit $${capital} of USDC into a ${name} vault on ${chain}; curator vaults are where the protocol's own accounting starts, so the deposit is the position that counts.`,
      second: `Split a second $${Math.round(capital / 2)} into a different ${name} vault on ${chain}, so the wallet shows range across the curator's strategies, not one deposit.`,
      weekly: `Check the vault's yield against the curator's other vaults and move the smaller position if it lags for two weeks running.`,
    };
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized')) {
    return {
      open: `Supply $${capital} of USDC to ${name} on ${chain} as collateral and keep the supply open.`,
      second: `Borrow about $${Math.round(capital / 3)} of a stablecoin against the supply, then supply the borrowed funds back once, so the wallet shows both sides of the market.`,
      weekly: `Check the position's health factor and top up or repay a little to keep it safely above liquidation.`,
    };
  }
  if (c.includes('dex') || c.includes('swap')) {
    return {
      open: `Swap $${capital} across ${name}'s main pairs on ${chain} in three or four trades over two days, not one block, so the volume reads as use.`,
      second: `Provide $${Math.round(capital / 2)} of liquidity to ${name}'s busiest pool on ${chain} and keep the LP position open.`,
      weekly: `Make two or three swaps a week through ${name} and rebalance the LP position if it drifts out of range.`,
    };
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('interest rate')) {
    return {
      open: `Deposit $${capital} of USDC as margin on ${name} and open one small position, about $${Math.round(capital / 2)} of notional, hedged or near-flat.`,
      second: `Place and cancel a few limit orders away from the market price, so the wallet shows order-book use as well as a position.`,
      weekly: `Roll or adjust the position once a week and keep the margin topped up above the maintenance line.`,
    };
  }
  if (c.includes('bridge') || c.includes('cross chain')) {
    return {
      open: `Bridge $${capital} of USDC from ${chain} to a second chain through ${name} and use the bridged funds in one app at the far end.`,
      second: `Bridge a smaller $${Math.round(capital / 3)} back a week later, so the wallet shows the route used in both directions.`,
      weekly: `Make one crossing a week, alternating direction, and keep a note of each route and fee.`,
    };
  }
  if (c.includes('staking') || c.includes('restak') || c.includes('anchor') || c.includes('btc')) {
    return {
      open: `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the staking receipt in the wallet.`,
      second: `Use the receipt once: deposit it as collateral or into the protocol's own second product, so the position is not idle.`,
      weekly: `Claim any staking rewards and restake them, so the balance compounds in the protocol's own records.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      open: `Fund $${capital} on ${name} and take one position in its most liquid market.`,
      second: `Take a second, smaller position in a different market, so the wallet shows breadth, not one bet.`,
      weekly: `Settle or roll each market as it closes and keep one position open at all times.`,
    };
  }
  if (c.includes('rwa') || c.includes('stable') || c.includes('basis')) {
    return {
      open: `Mint or deposit $${capital} of the protocol's asset through ${name} on ${chain} and hold the minted position.`,
      second: `Deposit half the minted asset into the protocol's own yield or collateral market, so it works in two of its products.`,
      weekly: `Check the asset's price against its backing and add a small top-up if it holds its peg.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      open: `Buy $${capital} of cover from ${name} on ${chain} for the longest term it offers and keep the policy.`,
      second: `Stake a smaller $${Math.round(capital / 3)} into ${name}'s capital pool if it takes outside capital, so the wallet is on both sides.`,
      weekly: `Check the cover is still active and renew it before it lapses.`,
    };
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('leveraged')) {
    return {
      open: `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and keep the vault shares.`,
      second: `Open a second, smaller position in a different ${name} vault, so the wallet is not riding on one strategy.`,
      weekly: `Harvest any yield the vault pays and redeposit it into the same vault.`,
    };
  }
  return {
    open: `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`,
    second: `Repeat a second, smaller $${Math.round(capital / 2)} deposit a week later from the same wallet, so the record shows returning use.`,
    weekly: `Make one qualifying action a week in ${name}'s app, such as a deposit, a withdrawal and re-deposit, or a vote.`,
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names: the category picks the two working actions, the first chain prices the gas, the TVL sizes
 * the capital, a second chain earns a bridging step, and the age sets the hold.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const actions = actionsFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Set up a fresh wallet for ${p.name} alone, fund it from an exchange in one transfer, and keep its seed phrase offline.`,
      cost: 'under $3 to fund, no fee to create',
      time: '10 minutes',
    },
    { text: actions.open, cost: `$${capital} of capital and ${gas.one}`, time: '15 minutes to set up' },
    { text: actions.second, cost: `about $${Math.round(capital / 2)} more capital and ${gas.one}`, time: '15 minutes' },
  ];
  if (second !== null) {
    steps.push({
      text: `Bridge about $${Math.round(capital / 3)} to ${second} and repeat the smaller position there, so the wallet is active on two of ${p.name}'s chains.`,
      cost: 'about $3 of bridge and gas fees',
      time: '20 minutes',
    });
  }
  steps.push(
    { text: actions.weekly, cost: gas.weekly, time: '10 minutes a week' },
    {
      text: `Open ${p.name}'s own points or rewards page from inside its app, confirm the wallet is enrolled, and screenshot the balance for your log.`,
      cost: 'nothing to check, and never pay anyone to claim for you',
      time: '10 minutes',
    },
    {
      text: `Hold every position for at least ${hold} days, then keep holding until the protocol announces a launch or a snapshot of its own; unwind in two or three tranches, not one sale.`,
      cost: `the $${capital} stays in the positions until the hold ends`,
      time: `${hold} days minimum`,
    },
    {
      text: `Log the wallet, the dates, the amounts and every transaction hash in a farm log, so the whole campaign can be repeated or unwound without guesswork.`,
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  );
  return steps.slice(0, 8);
}

/** The live-token protocols, by market cap, for the dashboard's "already trading" strip. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

/** A board row's form for data.js: everything the page renders, the farm plan included. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    tier: row.tier,
    peer_multiple: row.model.peer_multiple,
    peer_count: row.model.peer_count,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    implied_value_usd: row.implied_value_usd,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const calibration = calibrate(snapshot, model);
  const board = buildBoard(snapshot, model, calibration);
  const live = liveRows(snapshot);
  const early = board.filter((r) => r.tier === 'early').length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: calibration.global_median,
    live_peers: calibration.live_peers,
    categories: calibration.by_category,
    scanned_size: snapshot.protocols.length,
    live_size: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    product_size: snapshot.protocols.filter((p) => isPreToken(p) && isProduct(p)).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
