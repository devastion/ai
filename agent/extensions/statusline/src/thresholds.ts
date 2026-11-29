/** Colour thresholds. Constants, not configuration (spec §6). */

/** Context bar and rate limit, in percent used. Below `USAGE_WARN_PCT` is fine. */
export const USAGE_WARN_PCT = 60;
export const USAGE_ERROR_PCT = 85;

/** Cache hit rate, in percent. At or above `CACHE_GOOD_PCT` is good. */
export const CACHE_GOOD_PCT = 70;
export const CACHE_WARN_PCT = 30;

/** Session cost in dollars. Below `COST_WARN_USD` is dim. */
export const COST_WARN_USD = 1;
export const COST_ERROR_USD = 5;

/** Compaction reserve when neither settings entry names one (pi's own default). */
export const DEFAULT_RESERVE_TOKENS = 16_384;
