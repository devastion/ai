import type { Diagnostic } from './parse.ts';

function sameProblem(d: Diagnostic): string {
  return JSON.stringify([d.file, d.line, d.column, d.severity, d.message]);
}

export function mergeDuplicates(
  diagnostics: ReadonlyArray<Diagnostic>,
): Array<Diagnostic> {
  const merged = new Map<string, Diagnostic>();
  for (const diagnostic of diagnostics) {
    const key = sameProblem(diagnostic);
    const first = merged.get(key);
    if (first === undefined) {
      merged.set(key, diagnostic);
      continue;
    }
    const others = first.alsoFrom ?? [];
    if (
      diagnostic.checker !== first.checker &&
      !others.includes(diagnostic.checker)
    ) {
      merged.set(key, { ...first, alsoFrom: [...others, diagnostic.checker] });
    }
  }
  return [...merged.values()];
}
