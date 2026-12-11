export interface CheckOutcome {
  errors: number;
  report: string;
  missing: ReadonlyArray<string>;
  cancelled: boolean;
}

export type Check = (
  files: ReadonlyArray<string>,
  skip: ReadonlySet<string>,
  signal: AbortSignal | undefined,
) => Promise<CheckOutcome>;

export type SettleDecision =
  | { kind: 'settle' }
  | { kind: 'continue'; message: string; attempt: number; errors: number }
  | { kind: 'give-up'; attempts: number; errors: number };

export interface SettleResult {
  decision: SettleDecision;
  newlyMissing: ReadonlyArray<string>;
}

export interface SettleCheck {
  changed(path: string): void;
  promptStarted(): void;
  reset(): void;
  beforeSettle(signal: AbortSignal | undefined): Promise<SettleResult>;
}

const SETTLE: SettleDecision = { kind: 'settle' };

export function createSettleCheck(options: {
  maxAttempts: () => number;
  check: Check;
}): SettleCheck {
  const files = new Set<string>();
  const missing = new Set<string>();
  let attempts = 0;

  return {
    changed(path) {
      files.add(path);
    },
    promptStarted() {
      files.clear();
      attempts = 0;
    },
    reset() {
      files.clear();
      missing.clear();
      attempts = 0;
    },
    async beforeSettle(signal) {
      if (files.size === 0) {
        return { decision: SETTLE, newlyMissing: [] };
      }
      const outcome = await options.check([...files].sort(), missing, signal);
      const newlyMissing = outcome.missing.filter((name) => !missing.has(name));
      for (const name of newlyMissing) {
        missing.add(name);
      }
      if (outcome.cancelled || outcome.errors === 0) {
        return { decision: SETTLE, newlyMissing };
      }
      attempts += 1;
      const max = options.maxAttempts();
      if (attempts >= max) {
        return {
          decision: { kind: 'give-up', attempts, errors: outcome.errors },
          newlyMissing,
        };
      }
      return {
        decision: {
          kind: 'continue',
          attempt: attempts,
          errors: outcome.errors,
          message: `Settle check ${attempts} of ${max}: the checks found errors in the files you changed. Fix them, then finish.\n${outcome.report}`,
        },
        newlyMissing,
      };
    },
  };
}
