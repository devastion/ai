export type DecideInput = {
  readonly enabled: boolean;
  readonly aborted: boolean;
  readonly changed: boolean;
  readonly checks: number;
  /** `undefined` before the checks ran. */
  readonly outcome: 'pass' | 'fail' | undefined;
  /** Continuations done so far in this user turn. */
  readonly round: number;
  readonly maxRounds: number;
};

/**
 * - `nothing`: do not run, do not touch the settle.
 * - `run`: run the checks, then decide again with the outcome.
 * - `pass`: settle and show ✓.
 * - `continue`: ask the model to fix the failure.
 * - `give-up`: settle, show ✗ and tell the user.
 */
export type Decision = 'nothing' | 'run' | 'pass' | 'continue' | 'give-up';

export function decide(input: DecideInput): Decision {
  if (!input.enabled || input.aborted || !input.changed || input.checks === 0) {
    return 'nothing';
  }
  if (input.outcome === undefined) {
    return 'run';
  }
  if (input.outcome === 'pass') {
    return 'pass';
  }
  return input.round < input.maxRounds ? 'continue' : 'give-up';
}
