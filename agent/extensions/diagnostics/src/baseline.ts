import type { Diagnostic } from './diagnostic.ts';

/** Line and column are left out on purpose: they shift as the file changes. */
export function baselineKey(d: Diagnostic): string {
  return [d.checker, d.file, d.code, d.message].join('\u0000');
}

function budgetOf(baseline: readonly Diagnostic[]): Map<string, number> {
  const budget = new Map<string, number>();
  for (const d of baseline) {
    const key = baselineKey(d);
    budget.set(key, (budget.get(key) ?? 0) + 1);
  }
  return budget;
}

/**
 * Diagnostics in `current` that exceed the baseline, compared as multisets: two identical errors in
 * the baseline and three now means one is new. Order of `current` is kept.
 */
export function newDiagnostics(
  baseline: readonly Diagnostic[],
  current: readonly Diagnostic[],
): Diagnostic[] {
  const budget = budgetOf(baseline);
  const fresh: Diagnostic[] = [];
  for (const d of current) {
    const key = baselineKey(d);
    const left = budget.get(key) ?? 0;
    if (left > 0) {
      budget.set(key, left - 1);
    } else {
      fresh.push(d);
    }
  }
  return fresh;
}
