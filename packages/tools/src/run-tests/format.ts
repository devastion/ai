// The run_tests text for the model: counts first, then up to maxItems failures, then a truncation note.
import { relative } from 'node:path';
import type { TestFailure, TestReport } from './parse.ts';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function displayPath(cwd: string, file: string): string {
  const shown = relative(cwd, file);
  return shown === '' || shown.startsWith('..') ? file : shown;
}

export function locationText(cwd: string, failure: TestFailure): string {
  const { location } = failure;
  if (!location) {
    return displayPath(cwd, failure.file);
  }
  const column = location.column ? `:${location.column}` : '';
  return `${displayPath(cwd, location.file)}:${location.line}${column}`;
}

export function formatReport(options: {
  cwd: string;
  report: TestReport;
  description: string;
  maxItems: number;
}): string {
  const { cwd, report, description, maxItems } = options;
  const total = report.passed + report.failed + report.skipped;
  const counts = `${report.failed} failed, ${report.passed} passed, ${report.skipped} skipped`;
  const lines = [
    `run_tests: ${counts} (${plural(total, 'test')} in ${plural(report.files, 'file')}; ${description})`,
  ];
  for (const failure of report.failures.slice(0, maxItems)) {
    lines.push(`FAIL ${locationText(cwd, failure)} ${failure.test}`);
    if (failure.message !== '') {
      lines.push(...failure.message.split('\n').map((line) => `  ${line}`));
    }
  }
  if (report.failures.length > maxItems) {
    lines.push(
      `[truncated: showing ${maxItems} of ${report.failures.length} failures; fix these and run run_tests again]`,
    );
  }
  return lines.join('\n');
}
