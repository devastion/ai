import type { Kind, NotifyConfig } from './types.ts';

const MS_PER_SECOND = 1000;

export type SuppressState = {
  /** Epoch ms of the decision. */
  readonly now: number;
  /** `/notify off` clears it, `/notify on` sets it. Not persisted. */
  readonly enabled: boolean;
  /** Epoch ms until which everything is muted. */
  readonly mutedUntil: number | undefined;
  /** `undefined` while unknown; unknown counts as not focused. */
  readonly focused: boolean | undefined;
  /** Epoch ms of the last notification sent, per kind. */
  readonly lastSent: Readonly<Partial<Record<Kind, number>>>;
  /** Run length in seconds; `undefined` when `agent_start` was not seen. */
  readonly durationSec: number | undefined;
};

function isTimed(kind: Kind): boolean {
  return kind === 'done' || kind === 'aborted' || kind === 'error';
}

function muted(state: SuppressState): boolean {
  return !state.enabled || (state.mutedUntil !== undefined && state.now < state.mutedUntil);
}

function tooShort(kind: Kind, state: SuppressState, config: NotifyConfig): boolean {
  return (
    isTimed(kind) && state.durationSec !== undefined && state.durationSec < config.minDurationSec
  );
}

function rateLimited(kind: Kind, state: SuppressState, config: NotifyConfig): boolean {
  const last = state.lastSent[kind];
  return last !== undefined && state.now - last < config.rateLimitSec * MS_PER_SECOND;
}

/** Applies the five suppression rules in order; the first match suppresses. */
export function shouldNotify(kind: Kind, state: SuppressState, config: NotifyConfig): boolean {
  return !(
    muted(state) ||
    !config.events[kind] ||
    tooShort(kind, state, config) ||
    (config.onlyWhenUnfocused && state.focused === true) ||
    rateLimited(kind, state, config)
  );
}
