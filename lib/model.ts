// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling), adds the
// pre-token protocols below the watchlist floor that pass the same exclusion rule the watchlist uses,
// and adds a third tier: pre-token protocols at or above the floor that are not on the watchlist and
// pass every exclusion check the snapshot allows. That tier is labelled as its own tier, never as
// watchlist: the snapshot carries no parentProtocol field, so the watchlist's parent check cannot be
// replicated for those rows, and the dashboard says so.
// a wrapped, staked or bridged product of a token that already trades is never ranked as a launch.
// A protocol is pre-token when its index entry records no token (no market cap, no CoinGecko id, no
// symbol); the snapshot's live-token protocols are kept apart and shown as the market's own values,
// never mixed into the ranked board. Say "records no token", never "has no token": DefiLlama's record
// is not proof.
//
// Implied value follows only from the snapshot's own figures, and no protocol name is ever
// special-cased: the same function scores every row.
//
//   size multiple  = 10 ^ (SIZE_INTERCEPT + SIZE_SLOPE * log10(tvl_usd)), clamped
//   growth         = clamp(change_7d, -80, 200) per cent; null change_7d counts as 0
//   growthMult     = 1 + (growth / 100) * GROWTH_WEIGHT
//   maturity       = 0.6 + min(age_days, 1460) / 1460 * 0.55   (age_days unknown: 365)
//   implied        = max(1, round(tvl_usd * sizeMultiple * growthMult * maturity))
//   low / high     = implied / INTERVAL_FACTOR, implied * INTERVAL_FACTOR
//   token odds     = the share of peer protocols in the same finer age band that record a token,
//                    with the band and its peer count shown beside the value (peer-2: six bands)
//
// How the size multiple was fitted (see MODEL_VALIDATION below and scratch/analyze.mjs, which
// reproduces every number from the sealed snapshot):
//   - The 144 protocols that record a market cap include 15 with mcap_usd = 0 and 1 with a negative
//     value, leaving 128 usable peer comps (mcap_usd > 0). Their mcap/TVL ratio falls hard with size:
//     median 0.323 below $100M TVL, 0.104 at $100M-$1B, 0.032 at $1B-$10B, 0.013 above $10B.
//   - A log-linear fit, log10(ratio) = 3.0247 - 0.4777 * log10(TVL), explains R² = 0.168 of the
//     log-ratio. Held out it beats a flat multiple: leave-one-out mean absolute error 0.693 log10
//     (median multiple error x3.40) against 0.785 (x5.07) for a flat 0.25; walk-forward (fit on the
//     older half by listed_at, predict the newer half) 0.679 (x3.01) against 0.798 (x5.29).
//     (v3 correction: v1/v2 quoted LOO 0.706 / x3.76 and walk-forward x2.74. Those were the
//     log+growth model's numbers, not this model's: scratch/analyze.mjs dispatched on
//     kind.includes('g'), and 'log' contains the letter g, so its "log" row silently fitted
//     the growth term too. The shipped constants were always the pure-log fit; its true
//     held-out numbers are the ones above, reproduced by the fixed analyze.mjs, by
//     scratch/v3-fit.mjs, and by an independent PRESS check. The interval factor below is
//     the corrected median out-of-sample error, x3.40.)
//   - Growth and age do NOT predict a live token's mcap/TVL among the comps (growth r = -0.15, age
//     r = -0.00; adding either term leaves the leave-one-out error unchanged or worse), so neither
//     is fitted: both are structural terms with modest, stated weights. Growth rewards a hot streak
//     without letting momentum dominate; maturity rewards a protocol that has run a long time with
//     no token, capped at 1.15. The negative growth coefficient a raw fit returns is an outlier
//     artefact (two tiny-TVL protocols with collapsed TVL and huge legacy market caps); it is not
//     used, because a model that pays less for growth would be perverse for a launch radar.
//   - v3 tested five more size terms against this log model (scratch/v3-fit.mjs) and kept none:
//     category offsets (LOO 0.692, walk-forward 0.679 — the walk-forward is exactly tied, so it
//     fails the keep-only-if-both-improve rule), chain count (0.698 / 0.696), size curvature
//     (0.698 / 0.676 — better walk-forward, worse leave-one-out), robust refit dropping the outer
//     2.5% of residuals (0.698 / 0.686). A category x size interaction was not tried because its
//     precondition (category offsets passing) failed. The log-linear size fit stands: it is the
//     best held-out predictor among the families tested, and the extra terms are noise-level.
//   - Token odds are category-aware where the data supports it (peer-3): a protocol takes the
//     token rate of its (category, age band) cell when that cell holds at least 20 peers, else
//     its age band's rate. Only four cells reach 20 peers, and only two can apply to a board row
//     (Liquid Staking and Canonical Bridge are never ranked): Lending over 1095 days, 91.3%
//     (21 of 23 peers, against the band's 79.1%), and Dexs over 1095 days, 79.2% (19 of 24,
//     against 79.1% — no change). Two board rows move: flux-finance and marginfi-lending,
//     79% to 91%. The cell rates beat the age-only rates held out (mean log-loss 0.6132 vs
//     0.6140, Brier 0.2114 vs 0.2119 over all 758 protocols) — a small, real improvement, and
//     the dashboard shows the cell beside the odds wherever one is used.
//   - The interval is the honest one: the median out-of-sample error of the fitted multiple, so a
//     row's true value is typically within 3.40x of its point estimate. Wide, because the comps'
//     ratios span six orders of magnitude; the point estimate is the median relation, not a promise.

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

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  /** log10(size multiple) = size_intercept + size_slope * log10(tvl_usd). */
  size_intercept: number;
  size_slope: number;
  /** The size multiple is clamped to this range. */
  size_min: number;
  size_max: number;
  /** Growth term: 1 + (clamped change_7d / 100) * growth_weight. */
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  /** Maturity term: maturity_floor + min(age, maturity_days) / maturity_days * maturity_range. */
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  /** Age in days assumed when listed_at is null. */
  unknown_age_days: number;
  /** Value interval half-width: low = implied / interval_factor, high = implied * interval_factor. */
  interval_factor: number;
}

export const MODEL: ModelConstants = {
  size_intercept: 3.0247,
  size_slope: -0.4777,
  size_min: 0.005,
  size_max: 0.5,
  growth_weight: 0.5,
  growth_floor: -80,
  growth_cap: 200,
  maturity_floor: 0.6,
  maturity_range: 0.55,
  maturity_days: 1460,
  unknown_age_days: 365,
  interval_factor: 3.4,
};

/** The model's version label: the dashboard names it and the rules quote it. peer-3 keeps the
 * peer-2 size fit (same constants — v3 tested five more size terms and kept none, see the header
 * comment) and changes three things: the validation numbers are the corrected pure-log ones
 * (LOO x3.40, walk-forward x3.01 — v1/v2 quoted the log+growth model's by a harness bug),
 * token odds are category-aware where a (category, age band) cell holds at least 20 peers, and
 * the dashboard accounts for every excluded protocol by name. */
export const MODEL_VERSION = 'peer-3';

/** The fitted model's validation, measured on the sealed snapshot's 128 peer comps. */
export const MODEL_VALIDATION = {
  /** Protocols with mcap_usd > 0 (144 record a market cap; 15 are 0 and 1 is negative). */
  comps: 128,
  /** log-linear size fit: log10(mcap/TVL) = intercept + slope * log10(TVL). */
  size_r2: 0.168,
  /** Leave-one-out, predicting log10(mcap/TVL): mean absolute error, all 128 comps. */
  loo_mae_log10: 0.693,
  /** Leave-one-out median multiple error (10 ^ median |log error|). */
  loo_median_multiple_error: 3.4,
  /** Walk-forward (fit older half by listed_at, predict newer half): mean absolute error. */
  walk_forward_mae_log10: 0.679,
  walk_forward_median_multiple_error: 3.01,
  /** The same errors for a flat 0.25 multiple, for comparison. */
  flat_loo_mae_log10: 0.785,
  flat_loo_median_multiple_error: 5.07,
  flat_walk_forward_mae_log10: 0.798,
  /** Growth and age do not predict the comps' ratios (Pearson r on log10 ratio). */
  growth_correlation: -0.149,
  age_correlation: -0.004,
  /** Peer token rates by finer age band: the share of protocols in the band that record a
   * token, with the peer count, so a row's odds are visibly computed from its peers, not
   * filled in. Rates are raw peer shares, not smoothed: the 90–180d band is small (n=34)
   * and its rate is honestly lower than the <90d band's. Unknown age takes the overall
   * rate (54.9%): the unknown-age bucket is dominated by token protocols, so its raw
   * 78.8% is not a fair peer rate for a protocol that records no token. */
  token_bands: [
    { label: '<90d', rate: 0.302, peers: 53, with_token: 16 },
    { label: '90-180d', rate: 0.206, peers: 34, with_token: 7 },
    { label: '180-365d', rate: 0.397, peers: 73, with_token: 29 },
    { label: '365-730d', rate: 0.384, peers: 185, with_token: 71 },
    { label: '730-1095d', rate: 0.547, peers: 137, with_token: 75 },
    { label: '>1095d', rate: 0.791, peers: 163, with_token: 129 },
  ],
  token_rate_unknown: 0.549,
  /** Category-aware odds (peer-3): the (category, age band) cells that hold at least 20
   * peers, with their token rate. A row takes its cell's rate when one exists, else its
   * age band's rate. Only four cells reach 20 peers; Liquid Staking and Canonical Bridge
   * are never ranked, so only the Lending and Dexs cells over 1095 days can apply to a
   * board row (flux-finance and marginfi-lending move 79% to 91%; the five Dexs rows
   * round to the same 79%). Cell rates beat age-only rates held out over all 758
   * protocols (mean log-loss 0.6132 vs 0.6140, Brier 0.2114 vs 0.2119). */
  token_cells: [
    { category: 'Lending', band: '>1095d', rate: 0.913, peers: 23, with_token: 21 },
    { category: 'Dexs', band: '>1095d', rate: 0.792, peers: 24, with_token: 19 },
    { category: 'Liquid Staking', band: '>1095d', rate: 0.724, peers: 29, with_token: 21 },
    { category: 'Canonical Bridge', band: 'unknown age', rate: 0.565, peers: 23, with_token: 13 },
  ],
};

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 300;

/** How many pre-token protocols at or above the floor, not on the watchlist, the above-floor
 * tier carries, by TVL. Only 20 pass the snapshot-visible exclusion rule, so the cap does not bind. */
export const ABOVE_FLOOR_ROWS = 300;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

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
  /** Which tier of the board this row is: the watchlist, the early radar below the floor,
   * or the above-floor tier of pre-token protocols that are not on the watchlist. */
  tier: 'watchlist' | 'early' | 'above-floor';
  age_days: number | null;
  implied_value_usd: number;
  /** The model's interval: the true value is typically within INTERVAL_FACTOR of the point estimate. */
  value_low_usd: number;
  value_high_usd: number;
  /** Peer token rate: the share of protocols in this row's age band that record a token. */
  token_odds: number;
  /** The age band the odds come from, and how many peers are in it. */
  token_odds_band: string;
  token_odds_peers: number;
  token_odds_with_token: number;
  /** The (category, age band) cell the odds came from, when one with at least 20 peers exists; else null. */
  token_odds_cell: string | null;
  model: {
    size_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    token_odds: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  token_odds: number;
  token_odds_band: string;
  token_odds_peers: number;
  token_odds_with_token: number;
  token_odds_cell: string | null;
  tier: 'watchlist' | 'early' | 'above-floor';
  size_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** What the board left out, and why: the integrity strip's figures. */
export interface Integrity {
  /** Pre-token protocols below the floor that the exclusion rule left out. */
  excluded_early: number;
  /** How many were left out for each reason. */
  excluded_by_reason: Record<string, number>;
  /** Pre-token protocols below the floor that were rankable. */
  rankable_early: number;
  /** Pre-token protocols at or above the floor that are not on the watchlist. */
  above_floor_total: number;
  /** Of those, how many pass the snapshot-visible exclusion rule (the board's above-floor tier). */
  above_floor_ranked: number;
  /** Of those, how many fail a visible rule, and why. */
  above_floor_excluded: number;
  above_floor_excluded_by_reason: Record<string, number>;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  model_validation: typeof MODEL_VALIDATION;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  /** Pre-token rows at or above the floor that are not on the watchlist (the above-floor tier). */
  above_floor_size: number;
  live_size: number;
  integrity: Integrity;
  /** Every pre-token protocol the board left out, by name with its reason (144 rows). */
  excluded: ExcludedRow[];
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

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The fitted size multiple for a TVL: the comps' median mcap/TVL at that size, clamped. */
export function sizeMultiple(tvlUsd: number, model: ModelConstants): number {
  const raw = Math.pow(10, model.size_intercept + model.size_slope * Math.log10(Math.max(1, tvlUsd)));
  return Math.min(model.size_max, Math.max(model.size_min, raw));
}

/**
 * The peer token rate for an age and a category: the share of protocols in the same finer age band
 * that record a token, with the band and its peer count, so the odds are visibly computed from
 * peers' records. Unknown age takes the overall rate (54.9% of all 758 protocols): the
 * unknown-age bucket is dominated by token protocols, so its raw share is not a fair peer
 * rate for a protocol that records no token. Shown beside the value, never folded into it:
 * it is a base rate from peers' records, not a forecast for this protocol.
 * Peer-3: when the protocol's (category, age band) cell holds at least 20 peers, the cell's
 * rate replaces the band's rate — the cell is then named beside the odds, so the reader can
 * see which peer group the number came from. Only four cells reach 20 peers, and only the
 * Lending and Dexs cells over 1095 days can apply to a board row.
 */
export function tokenOddsDetail(age: number | null, category: string | null = null): { odds: number; band: string; peers: number; with_token: number; cell: string | null } {
  if (age === null) {
    const cell = category === null ? undefined : MODEL_VALIDATION.token_cells.find((c) => c.category === category && c.band === 'unknown age');
    if (cell !== undefined) return { odds: cell.rate, band: 'unknown age', peers: cell.peers, with_token: cell.with_token, cell: `${cell.category} · unknown age` };
    return { odds: MODEL_VALIDATION.token_rate_unknown, band: 'unknown age', peers: 758, with_token: 416, cell: null };
  }
  const bands = MODEL_VALIDATION.token_bands;
  const band =
    age < 90 ? bands[0]! :
    age < 180 ? bands[1]! :
    age < 365 ? bands[2]! :
    age <= 730 ? bands[3]! :
    age <= 1095 ? bands[4]! :
    bands[5]!;
  if (category !== null) {
    const cell = MODEL_VALIDATION.token_cells.find((c) => c.category === category && c.band === band.label);
    if (cell !== undefined) return { odds: cell.rate, band: band.label, peers: cell.peers, with_token: cell.with_token, cell: `${cell.category} · ${cell.band}` };
  }
  return { odds: band.rate, band: band.label, peers: band.peers, with_token: band.with_token, cell: null };
}

/** The peer token rate for an age, as a bare number. */
export function tokenOdds(age: number | null): number {
  return tokenOddsDetail(age).odds;
}

/** The multipliers, the interval and the implied value one protocol gets under `model`. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): {
  implied: number;
  low: number;
  high: number;
  sizeMult: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
  odds: number;
  odds_band: string;
  odds_peers: number;
  odds_with_token: number;
  odds_cell: string | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const sizeMult = sizeMultiple(protocol.tvl_usd, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * sizeMult * growthMult * maturityMult));
  const low = Math.max(1, Math.round(implied / model.interval_factor));
  const high = Math.max(implied, Math.round(implied * model.interval_factor));
  const odds = tokenOddsDetail(age, protocol.category);
  return { implied, low, high, sizeMult, growthPct, growthMult, maturityMult, age, odds: odds.odds, odds_band: odds.band, odds_peers: odds.peers, odds_with_token: odds.with_token, odds_cell: odds.cell };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that mark a wrapped, staked or bridged product of a trading token. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names: a protocol starting with one is that exchange's product, not its own launch. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Why a protocol is a wrapped, staked or bridged product of a token that already trades, or null.
 * The same rule the watchlist uses, applied to every row the board ranks: a product of a trading
 * token is restating the market, not finding a launch.
 */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (EXCLUDED_CATEGORIES.has(p.category ?? '')) return `category ${p.category}`;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'name carries wrapped, staked or staking';
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return 'name starts with an exchange name';
  if (VERSIONED.test(p.name)) return 'name ends in a version marker';
  return null;
}

/** Whether a protocol is one the board may rank: pre-token and not a product of a trading token. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  const tierOf = new Map<string, 'watchlist' | 'early' | 'above-floor'>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) {
      chosen.set(slug, p);
      tierOf.set(slug, 'watchlist');
    }
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped, and only those
  // the exclusion rule passes. Never a replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) {
    chosen.set(p.slug, p);
    tierOf.set(p.slug, 'early');
  }
  // The above-floor tier: pre-token protocols at or above the floor that are not on the watchlist
  // and pass every exclusion check the snapshot allows, by TVL. They are a separate tier, not
  // watchlist rows: the snapshot carries no parentProtocol field, so the watchlist's parent
  // check cannot be replicated for them, and the dashboard says so. 20 pass; 72 fail a visible rule.
  const aboveFloor = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd >= snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, ABOVE_FLOOR_ROWS);
  for (const p of aboveFloor) {
    chosen.set(p.slug, p);
    tierOf.set(p.slug, 'above-floor');
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    tier: tierOf.get(s.p.slug) ?? 'early',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    value_low_usd: s.v.low,
    value_high_usd: s.v.high,
    token_odds: s.v.odds,
    token_odds_band: s.v.odds_band,
    token_odds_peers: s.v.odds_peers,
    token_odds_with_token: s.v.odds_with_token,
    token_odds_cell: s.v.odds_cell,
    model: {
      size_multiple: round4(s.v.sizeMult),
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      age_days: s.v.age,
      token_odds: s.v.odds,
    },
    farm_steps: farmSteps(s.p, s.v.age, s.v.implied).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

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

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator')) return `Deposit $${capital} into a ${name} curated vault on ${chain} and keep the vault shares.`;
  if (c.includes('capital allocator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} allocation vault on ${chain} and keep the shares.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('index')) return `Buy $${capital} of the ${name} index on ${chain} and hold it.`;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('yield aggregator') || c.includes('yield')) return `Deposit $${capital} into ${name}'s main yield vault on ${chain} and keep the shares.`;
  if (c.includes('basis trading')) return `Deposit $${capital} of USDC as margin on ${name} and open one small basis position.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('liquidity manager')) return `Deposit $${capital} into a ${name} managed liquidity position on ${chain} and keep it open.`;
  if (c.includes('leveraged farm')) return `Open a $${capital} leveraged farming position through ${name} on ${chain} and keep it open.`;
  if (c.includes('anchor btc') || c.includes('decentralized btc')) return `Lock $${capital} of BTC through ${name} on ${chain} and hold the receipt.`;
  if (c.includes('cedefi')) return `Deposit $${capital} of USDC into ${name}'s CeDeFi vault on ${chain} and keep the position open.`;
  if (c.includes('farm')) return `Deposit $${capital} into ${name}'s farm on ${chain} and keep the position open.`;
  if (c.includes('payment')) return `Fund $${capital} and make one payment through ${name} on ${chain}.`;
  if (c.includes('governance')) return `Deposit $${capital} and cast one vote through ${name} on ${chain}.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name} and use the bridged funds in its app.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** How to unwind the position, in the category's own terms. */
function unwindFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('index')) return `Sell the ${name} index and move the funds back to your main wallet.`;
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm')) return `Remove your liquidity from ${name}'s pool and move the funds back to your main wallet.`;
  if (c.includes('restak') || c.includes('staking')) return `Unstake through ${name}, wait out the unbonding period, then move the funds back.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis trading')) return `Close the hedge on ${name}, withdraw the margin, and move the funds back to your main wallet.`;
  if (c.includes('bridge')) return `Bridge the funds back to your main chain through ${name}'s own route.`;
  if (c.includes('anchor btc') || c.includes('decentralized btc')) return `Redeem the BTC receipt through ${name} and move the funds back to your main wallet.`;
  if (c.includes('stable')) return `Redeem the stable asset through ${name} and move the funds back to your main wallet.`;
  return `Withdraw your position from ${name} and move the funds back to your main wallet.`;
}

/** The costed verdict: what the plan costs in gas and time, and what it must return to break even. */
export function costedVerdict(p: SnapshotProtocol, age: number | null, impliedUsd: number): FarmStep {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks;
  const minutes = 5 + 15 + 10 * weeks + 10 + 5 + 10;
  const hourly = gas / (minutes / 60);
  return {
    text:
      `Total cost about $${gas} of gas and ${minutes} minutes over ${hold} days, about $${hourly.toFixed(2)} an hour of your time. ` +
      `You need an airdrop worth at least $${gas} to cover the gas; the protocol's implied value is $${impliedUsd.toLocaleString('en-US')}, ` +
      `but your share depends on a distribution the snapshot does not carry.`,
    cost: `$${gas} of gas`,
    time: `${minutes} minutes over ${hold} days`,
  };
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. The last step is the costed verdict: the plan's total gas and time, and the airdrop value
 * that would cover the gas.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, impliedUsd: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: unwindFor(p),
      cost: 'about $4 of gas to exit',
      time: '10 minutes',
    },
    costedVerdict(p, age, impliedUsd),
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** What the board left out below the floor, and why — plus the above-floor tier's own account. */
export function integrityOf(snapshot: Snapshot): Integrity {
  const watchSet = new Set(snapshot.watchlist);
  const split = (list: SnapshotProtocol[]): { rankable: number; excluded: number; byReason: Record<string, number> } => {
    const byReason: Record<string, number> = {};
    let rankable = 0;
    for (const p of list) {
      const reason = exclusionReason(p);
      if (reason === null) {
        rankable++;
      } else {
        byReason[reason] = (byReason[reason] ?? 0) + 1;
      }
    }
    return { rankable, excluded: list.length - rankable, byReason };
  };
  const early = snapshot.protocols.filter((p) => !watchSet.has(p.slug) && isPreToken(p) && p.tvl_usd < snapshot.floor_usd);
  const below = split(early);
  const above = snapshot.protocols.filter((p) => !watchSet.has(p.slug) && isPreToken(p) && p.tvl_usd >= snapshot.floor_usd);
  const aboveSplit = split(above);
  return {
    excluded_early: below.excluded,
    excluded_by_reason: below.byReason,
    rankable_early: below.rankable,
    above_floor_total: above.length,
    above_floor_ranked: aboveSplit.rankable,
    above_floor_excluded: aboveSplit.excluded,
    above_floor_excluded_by_reason: aboveSplit.byReason,
  };
}

/** One protocol the board left out, and why: the accountability table's row. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
  /** Whether the protocol sits below the watchlist floor or at/above it. */
  side: 'below floor' | 'above floor';
}

/**
 * Every pre-token protocol not on the watchlist that the exclusion rule leaves out, by TVL:
 * 72 below the floor and 72 at or above it. The integrity strip gives the counts by reason;
 * this is the same set by name, so no protocol in the snapshot is unaccounted for — a reader
 * can check that every pre-token protocol is either on the board, on the live set aside, or
 * listed here with its reason.
 */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  const watchSet = new Set(snapshot.watchlist);
  return snapshot.protocols
    .filter((p) => !watchSet.has(p.slug) && isPreToken(p) && exclusionReason(p) !== null)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: exclusionReason(p)!,
      side: p.tvl_usd < snapshot.floor_usd ? 'below floor' as const : 'above floor' as const,
    }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    value_low_usd: row.value_low_usd,
    value_high_usd: row.value_high_usd,
    token_odds: row.token_odds,
    token_odds_band: row.token_odds_band,
    token_odds_peers: row.token_odds_peers,
    token_odds_with_token: row.token_odds_with_token,
    token_odds_cell: row.token_odds_cell,
    tier: row.tier,
    size_multiple: row.model.size_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => r.tier === 'early').length;
  const aboveFloor = board.filter((r) => r.tier === 'above-floor').length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    model_validation: MODEL_VALIDATION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    above_floor_size: aboveFloor,
    live_size: live.length,
    integrity: integrityOf(snapshot),
    excluded: excludedRows(snapshot),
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
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.value_low_usd > 0 && r.value_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.value_high_usd)) {
      return `${r.slug} has an interval that does not contain its implied value`;
    }
    if (!(r.token_odds >= 0 && r.token_odds <= 1)) return `${r.slug} has token odds ${r.token_odds}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
