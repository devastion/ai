/**
 * Rate limit parsers, one per provider. Each reads response headers from
 * `after_provider_response`. Anthropic and the OpenAI API return all observed windows, ranked
 * by display preference; Codex returns its plan windows in header order.
 *
 * Header names SOURCE: ported from the previous footer extension (compiled copy found at
 * `~/.config/pi/agent/cache/jiti/src-ratelimit.273656b4.mjs`). pi-bolt and `node_modules` hold no
 * other implementation. The names are NOT verified against live responses in this change:
 * - Anthropic subscription: `anthropic-ratelimit-unified-{5h,7d}-{utilization,reset}` and
 *   `anthropic-ratelimit-unified-representative-claim` (`five_hour` | `seven_day`).
 *   Utilization is a 0 to 1 fraction, reset is a Unix time in seconds.
 * - Codex plan: `x-codex-{primary,secondary}-{used-percent,window-minutes,reset-at}`, with
 *   `reset-at` a Unix time in seconds. VERIFIED against the Codex CLI parser
 *   (`codex-rs/codex-api/src/rate_limits.rs` in openai/codex). The older
 *   `x-codex-{primary,secondary}-reset-after-seconds` (a duration) is kept as a fallback.
 * - OpenAI API: `x-ratelimit-{limit,remaining,reset}-{requests,tokens}`, documented at
 *   https://platform.openai.com/docs/guides/rate-limits#rate-limits-in-headers (reset is a duration
 *   such as `6m0s`).
 */

export type RateLimit = {
  readonly label: string;
  /** Codex slot identity is independent of the reported window length. */
  readonly slot?: string;
  readonly usedPct: number;
  /** Unix time in milliseconds. */
  readonly resetAt?: number;
  /** The usage starts again from zero at `resetAt`, so the window is stale and hidden after it. */
  readonly expiresAtReset?: boolean;
  /** Absolute freshness deadline of a cached observation, assigned on ingestion. */
  readonly freshUntil?: number;
};

type HeaderMap = Readonly<Record<string, string>>;

const PERCENT = 100;
const MS_PER_SECOND = 1000;
// Six hours: bridge ordinary response gaps, without retaining observations indefinitely.
export const RATE_MAX_AGE_MS = 21_600_000;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;
const UNIT_MS: Readonly<Record<string, number>> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

function lower(headers: HeaderMap): HeaderMap {
  const result: Record<string, string> = {};
  for (const key of Object.keys(headers)) {
    result[key.toLowerCase()] = headers[key] ?? '';
  }
  return result;
}

function num(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Parses durations such as `6m0s`, `1.5s`, `20ms` and `1h2m3s` to milliseconds. */
export function parseDuration(text: string | undefined): number | undefined {
  if (text === undefined || !/^(?:\d+(?:\.\d+)?(?:ms|h|m|s))+$/u.test(text.trim())) {
    return undefined;
  }
  let total = 0;
  for (const match of text.matchAll(/(?<value>\d+(?:\.\d+)?)(?<unit>ms|h|m|s)/gu)) {
    total += Number(match.groups?.['value']) * (UNIT_MS[match.groups?.['unit'] ?? ''] ?? 0);
  }
  return total;
}

function windowLabel(minutes: number): string {
  if (minutes >= MINUTES_PER_DAY && minutes % MINUTES_PER_DAY === 0) {
    return `${String(minutes / MINUTES_PER_DAY)}d`;
  }
  if (minutes >= MINUTES_PER_HOUR && minutes % MINUTES_PER_HOUR === 0) {
    return `${String(minutes / MINUTES_PER_HOUR)}h`;
  }
  return `${String(minutes)}m`;
}

const CLAIM_WINDOWS: Readonly<Record<string, string>> = { five_hour: '5h', seven_day: '7d' };

function rankWindows(windows: readonly RateLimit[], preferred?: string): RateLimit[] {
  return windows.toSorted((a, b) => {
    const preference = Number(b.label === preferred) - Number(a.label === preferred);
    return preference === 0 ? b.usedPct - a.usedPct || a.label.localeCompare(b.label) : preference;
  });
}

function anthropicClaim(headers: HeaderMap): string | undefined {
  return CLAIM_WINDOWS[headers['anthropic-ratelimit-unified-representative-claim'] ?? ''];
}

export function parseAnthropic(raw: HeaderMap): readonly RateLimit[] {
  const h = lower(raw);
  const windows = ['5h', '7d'].flatMap((label): RateLimit[] => {
    const used = num(h[`anthropic-ratelimit-unified-${label}-utilization`]);
    if (used === undefined) {
      return [];
    }
    const reset = num(h[`anthropic-ratelimit-unified-${label}-reset`]);
    return [
      {
        label,
        usedPct: used * PERCENT,
        ...(reset === undefined ? {} : { resetAt: reset * MS_PER_SECOND }),
      },
    ];
  });
  return rankWindows(windows, anthropicClaim(h));
}

/**
 * A valid `reset-at` (a positive Unix time) wins, even when it is already past: the window has
 * reset and is hidden. `reset-after-seconds` is read only when `reset-at` is missing or invalid.
 */
function codexReset(h: HeaderMap, name: string, now: number): number | undefined {
  const at = num(h[`x-codex-${name}-reset-at`]);
  if (at !== undefined && at > 0) {
    return at * MS_PER_SECOND;
  }
  const after = num(h[`x-codex-${name}-reset-after-seconds`]);
  return after !== undefined && after >= 0 ? now + after * MS_PER_SECOND : undefined;
}

/** Both plan windows in header order (primary first), each with its own reset. */
export function parseCodex(raw: HeaderMap, now: number): readonly RateLimit[] {
  const h = lower(raw);
  return ['primary', 'secondary'].flatMap((name): RateLimit[] => {
    const used = num(h[`x-codex-${name}-used-percent`]);
    if (used === undefined) {
      return [];
    }
    const minutes = num(h[`x-codex-${name}-window-minutes`]);
    const resetAt = codexReset(h, name, now);
    // Same rule as the Codex CLI: a zero window with no length and no reset carries no data.
    if (used === 0 && (minutes === undefined || minutes === 0) && resetAt === undefined) {
      return [];
    }
    return [
      {
        label: minutes === undefined || minutes <= 0 ? name : windowLabel(minutes),
        slot: name,
        usedPct: used,
        ...(resetAt === undefined ? {} : { resetAt, expiresAtReset: true }),
      },
    ];
  });
}

export function parseOpenAi(raw: HeaderMap, now: number): readonly RateLimit[] {
  const h = lower(raw);
  const windows = ['requests', 'tokens'].flatMap((kind): RateLimit[] => {
    const limit = num(h[`x-ratelimit-limit-${kind}`]);
    const remaining = num(h[`x-ratelimit-remaining-${kind}`]);
    if (limit === undefined || remaining === undefined || limit <= 0) {
      return [];
    }
    const reset = parseDuration(h[`x-ratelimit-reset-${kind}`]);
    return [
      {
        label: kind === 'requests' ? 'req' : 'tok',
        usedPct: (1 - remaining / limit) * PERCENT,
        ...(reset === undefined ? {} : { resetAt: now + reset }),
      },
    ];
  });
  return rankWindows(windows);
}

/**
 * The windows to cache. Provider ids as pi names them; any other provider, or a
 * response without rate limit headers, gives an empty list.
 */
export function parseRateLimit(
  provider: string,
  headers: HeaderMap,
  now: number,
): readonly RateLimit[] {
  switch (provider) {
    case 'anthropic': {
      return parseAnthropic(headers);
    }
    case 'openai-codex': {
      return parseCodex(headers, now);
    }
    case 'openai': {
      return parseOpenAi(headers, now);
    }
    default: {
      return [];
    }
  }
}

/** A reset is not a new observation: hide old usage rather than showing it as current or zero. */
function cacheRateLimits(windows: readonly RateLimit[], now: number): RateLimit[] {
  const maxAge = now + RATE_MAX_AGE_MS;
  return windows.map((limit) => ({
    ...limit,
    freshUntil: Math.min(maxAge, limit.resetAt ?? maxAge),
  }));
}

export function isRateLimitFresh(limit: RateLimit, now: number): boolean {
  return (
    (limit.freshUntil === undefined || limit.freshUntil > now) &&
    (limit.expiresAtReset !== true || limit.resetAt === undefined || limit.resetAt > now)
  );
}

function windowKey(limit: RateLimit): string {
  return limit.slot ?? limit.label;
}

/** A partial response observes only the windows it reports; others keep their original deadlines. */
export function mergeRateLimits(
  provider: string,
  headers: HeaderMap,
  previous: readonly RateLimit[],
  now: number,
): readonly RateLimit[] {
  const observed = parseRateLimit(provider, headers, now);
  if (observed.length === 0) {
    return previous;
  }
  const merged = new Map(
    previous
      .filter((limit) => isRateLimitFresh(limit, now))
      .map((limit) => [windowKey(limit), limit]),
  );
  for (const limit of cacheRateLimits(observed, now)) {
    merged.set(windowKey(limit), limit);
  }
  const windows = [...merged.values()];
  if (provider === 'openai-codex') {
    return windows.toSorted((a, b) => windowKey(a).localeCompare(windowKey(b)));
  }
  return rankWindows(
    windows,
    provider === 'anthropic' ? anthropicClaim(lower(headers)) : undefined,
  );
}

/** Render for a running countdown or a deadline crossed since the last check (even after sleep). */
export function needsRateRender(
  windows: readonly RateLimit[],
  since: number,
  now: number,
): boolean {
  return windows.some(
    (limit) =>
      isRateLimitFresh(limit, since) &&
      (!isRateLimitFresh(limit, now) || (limit.resetAt !== undefined && limit.resetAt > since)),
  );
}

/** Codex shows both windows; other providers show the highest-ranked fresh observation. */
export function visibleRateLimits(
  provider: string,
  windows: readonly RateLimit[],
  now: number,
): readonly RateLimit[] {
  const live = windows.filter((limit) => isRateLimitFresh(limit, now));
  return provider === 'openai-codex'
    ? live.toSorted((a, b) => b.usedPct - a.usedPct)
    : live.slice(0, 1);
}
