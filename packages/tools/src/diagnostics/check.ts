import { statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import type { CheckerName, DiagnosticsOptions } from '../config.ts';
import { CHECKER_SPECS } from './checkers.ts';
import { runChecker } from './run.ts';
import type { CheckerRun } from './run.ts';
import { isTarget } from './targets.ts';

export interface CheckRequest {
  cwd: string;
  targets: ReadonlyArray<string>;
  options: DiagnosticsOptions;
  wanted: ReadonlyArray<CheckerName> | undefined;
  skip: ReadonlySet<CheckerName>;
  trusted: boolean;
  signal: AbortSignal | undefined;
}

export async function runCheckers(
  request: CheckRequest,
): Promise<Array<CheckerRun>> {
  const { cwd, targets, options: opts, trusted, signal } = request;
  const wanted =
    request.wanted ?? (opts.checkers.length > 0 ? opts.checkers : undefined);
  const specs = CHECKER_SPECS.filter(
    (spec) =>
      !request.skip.has(spec.name) &&
      (wanted ? wanted.includes(spec.name) : spec.detect(cwd)),
  );
  const runs: Array<CheckerRun> = [];
  for (const spec of specs) {
    const files = targets.filter(
      (t) =>
        spec.extensions.includes(extname(t)) ||
        (spec.filesOnly !== true &&
          statSync(t, { throwIfNoEntry: false })?.isDirectory() === true),
    );
    if (files.length === 0) {
      continue;
    }
    if (!trusted && spec.loadsProjectCode === true) {
      runs.push({
        name: spec.name,
        status: 'incomplete',
        exitCode: null,
        diagnostics: [],
        note: `skipped: the project is not trusted, and ${spec.name} loads project config that runs code`,
      });
      continue;
    }
    const argv = [
      ...(opts.commands[spec.name] ?? spec.command(cwd, trusted)),
      ...(spec.takesFiles ? files : []),
    ];
    const run = await runChecker(
      spec.name,
      argv,
      cwd,
      opts.timeoutSeconds * 1000,
      signal,
    );
    run.diagnostics = run.diagnostics
      .map((d) => ({ ...d, file: resolve(cwd, d.file) }))
      .filter((d) => isTarget(d.file, targets));
    runs.push(run);
  }
  return runs;
}
