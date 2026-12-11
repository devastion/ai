import { statSync } from 'node:fs';
import type { Language } from '../config.ts';
import type { CheckName, Diagnostic } from '../diagnostics/parse.ts';
import type { CheckerRun } from '../diagnostics/run.ts';
import type { LspFailure, LspManager } from './manager.ts';
import type { LspDiagnostic } from './protocol.ts';
import { detectLanguage } from './servers.ts';

const CONCURRENCY = 8;
const SEVERITY_ERROR = 1;
const SEVERITY_WARNING = 2;

type FileCheck =
  | { status: 'checked'; diagnostics: Array<Diagnostic> }
  | { status: 'incomplete' }
  | { status: 'failed'; failure: LspFailure };

export type LspCheck = (
  files: ReadonlyArray<string>,
  skip: ReadonlySet<string>,
  signal: AbortSignal | undefined,
) => Promise<Array<CheckerRun>>;

export function checkName(language: Language): CheckName {
  return `lsp:${language}`;
}

function toDiagnostic(
  file: string,
  checker: CheckName,
  item: LspDiagnostic,
): Diagnostic | undefined {
  if (item.severity !== SEVERITY_ERROR && item.severity !== SEVERITY_WARNING) {
    return undefined;
  }
  return {
    file,
    line: item.range.start.line + 1,
    column: item.range.start.character + 1,
    severity: item.severity === SEVERITY_ERROR ? 'error' : 'warning',
    rule: item.code || item.source || 'lsp',
    message: item.message,
    checker,
  };
}

async function inBatches<T, R>(
  items: ReadonlyArray<T>,
  run: (item: T) => Promise<R>,
): Promise<Array<R>> {
  const results: Array<R> = [];
  for (let start = 0; start < items.length; start += CONCURRENCY) {
    results.push(
      ...(await Promise.all(items.slice(start, start + CONCURRENCY).map(run))),
    );
  }
  return results;
}

async function checkFile(
  manager: LspManager,
  file: string,
  checker: CheckName,
  waitMs: number,
  signal: AbortSignal | undefined,
): Promise<FileCheck> {
  const result = await manager.withFile(file, signal, async (open) =>
    open.server.client.waitForDiagnostics(open.uri, waitMs),
  );
  if (!result.ok) {
    return { status: 'failed', failure: result.failure };
  }
  if (result.value === undefined) {
    return { status: 'incomplete' };
  }
  return {
    status: 'checked',
    diagnostics: result.value.flatMap(
      (item) => toDiagnostic(file, checker, item) ?? [],
    ),
  };
}

function toRun(
  name: CheckName,
  checks: ReadonlyArray<FileCheck>,
  waitMs: number,
): CheckerRun {
  const diagnostics = checks.flatMap((check) =>
    check.status === 'checked' ? check.diagnostics : [],
  );
  const failure = checks.find((check) => check.status === 'failed');
  if (failure?.status === 'failed') {
    const { kind, message, hint } = failure.failure;
    return {
      name,
      status: kind === 'missing' ? 'missing' : 'failed',
      exitCode: null,
      diagnostics,
      note: hint === undefined ? message : `${message}. ${hint}`,
    };
  }
  const incomplete = checks.filter(
    (check) => check.status === 'incomplete',
  ).length;
  if (incomplete > 0) {
    return {
      name,
      status: 'incomplete',
      exitCode: null,
      diagnostics,
      note: `${incomplete} of ${checks.length} file(s) not validated: the server sent no diagnostics within ${waitMs} ms; this is not a clean result`,
    };
  }
  return { name, status: 'ok', exitCode: null, diagnostics };
}

export function createLspCheck(
  manager: LspManager,
  waitMs: () => number,
): LspCheck {
  return async (files, skip, signal) => {
    const byLanguage = new Map<Language, Array<string>>();
    for (const file of files) {
      const language = detectLanguage(file);
      if (
        language !== undefined &&
        !skip.has(checkName(language)) &&
        statSync(file, { throwIfNoEntry: false })?.isFile() === true
      ) {
        byLanguage.set(language, [...(byLanguage.get(language) ?? []), file]);
      }
    }
    const wait = waitMs();
    const runs: Array<CheckerRun> = [];
    for (const [language, languageFiles] of [...byLanguage].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const name = checkName(language);
      const checks = await inBatches(languageFiles, async (file) =>
        checkFile(manager, file, name, wait, signal),
      );
      runs.push(toRun(name, checks, wait));
    }
    return runs;
  };
}
