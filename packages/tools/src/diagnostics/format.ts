// The diagnostics tool's text for the model: counts first, then up to maxItems diagnostics, then checker problems.
import { relative } from 'node:path';
import type { Diagnostic } from './parse.ts';
import type { CheckerRun } from './run.ts';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function formatReport(options: {
  cwd: string;
  targets: ReadonlyArray<string>;
  runs: ReadonlyArray<CheckerRun>;
  diagnostics: ReadonlyArray<Diagnostic>;
  maxItems: number;
}): string {
  const { cwd, targets, runs, diagnostics, maxItems } = options;
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const files = new Set(diagnostics.map((d) => d.file)).size;
  const ran = runs.filter((r) => r.status === 'ok').map((r) => r.name);
  const lines = [
    `diagnostics: ${plural(errors, 'error')}, ${plural(diagnostics.length - errors, 'warning')} in ${plural(files, 'file')} (${plural(targets.length, 'target file')}; ran ${ran.length > 0 ? ran.join(', ') : 'no checker'})`,
  ];
  const sorted = [...diagnostics].sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.column - b.column,
  );
  for (const d of sorted.slice(0, maxItems)) {
    lines.push(
      `${relative(cwd, d.file) || d.file}:${d.line}:${d.column} ${d.severity} ${d.rule} (${d.checker}): ${d.message}`,
    );
  }
  if (sorted.length > maxItems) {
    lines.push(
      `[truncated: showing ${maxItems} of ${sorted.length}; fix these and run diagnostics again]`,
    );
  }
  for (const run of runs.filter((r) => r.status !== 'ok')) {
    lines.push(
      `${run.name}: ${run.status}${run.exitCode === null ? '' : ` (exit ${run.exitCode})`}: ${run.note ?? ''}`,
    );
  }
  return lines.join('\n');
}
