// Aggregates repeated eval runs: one agent run is noisy, so --runs N reports a pass rate per case.
export type CaseOutcome = {
  skill: string;
  evalSlug: string;
  mode: string;
  passed: boolean;
};

export type CaseRate = {
  skill: string;
  evalSlug: string;
  mode: string;
  passes: number;
  runs: number;
};

const PERCENT = 100;

/** A case passes a run only when it has assertions and none failed. */
export function casePassed(summary: { failed: number; total: number }): boolean {
  return summary.total > 0 && summary.failed === 0;
}

export function aggregate(outcomes: readonly CaseOutcome[]): CaseRate[] {
  const rates = new Map<string, CaseRate>();
  for (const o of outcomes) {
    const key = `${o.skill}\u0000${o.evalSlug}\u0000${o.mode}`;
    const rate = rates.get(key) ?? {
      skill: o.skill,
      evalSlug: o.evalSlug,
      mode: o.mode,
      passes: 0,
      runs: 0,
    };
    rate.runs += 1;
    if (o.passed) {
      rate.passes += 1;
    }
    rates.set(key, rate);
  }
  return [...rates.values()];
}

export function formatRates(rates: readonly CaseRate[]): string {
  const lines = rates.map((r) => {
    const pct = Math.round((r.passes / r.runs) * PERCENT);
    return `  ${r.skill}/${r.evalSlug} [${r.mode}]: ${r.passes}/${r.runs} (${pct}%)`;
  });
  return `skill-evals: pass rate per case over repeated runs\n${lines.join('\n')}\n`;
}
