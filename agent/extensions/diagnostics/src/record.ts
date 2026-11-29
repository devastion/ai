/* oxlint-disable eslint/no-param-reassign -- KeyState is a mutable holder that recordRun updates */
import { relative, resolve } from 'node:path';

import { newDiagnostics } from './baseline.ts';
import type { CheckerSpec } from './checkers.ts';
import type { Diagnostic } from './diagnostic.ts';
import { posixRelative } from './paths.ts';
import type { RunRequest } from './run.ts';
import type { KeyState, Target } from './state.ts';

export function normalizeAll(diagnostics: readonly Diagnostic[], target: Target): Diagnostic[] {
  return diagnostics.map((d) => ({
    ...d,
    file: posixRelative(target.cwd, resolve(target.root, d.file)),
  }));
}

function countByFile(diagnostics: readonly Diagnostic[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const d of diagnostics) {
    counts.set(d.file, (counts.get(d.file) ?? 0) + 1);
  }
  return counts;
}

export function toRequest(
  target: Target,
  batch: ReadonlySet<string>,
  extras: { readonly tmpDir: string; readonly signal: AbortSignal },
): RunRequest {
  const { spec, root, cwd } = target;
  return {
    checker: spec.id,
    binPath: target.binPath,
    args: spec.args({
      root,
      files: [...batch].map((f) => relative(root, resolve(cwd, f))),
      tmpDir: extras.tmpDir,
    }),
    cwd: root,
    parser: spec.parser,
    timeoutMs: spec.timeoutMs,
    signal: extras.signal,
  };
}

type Recorded = {
  readonly spec: CheckerSpec;
  readonly batch: ReadonlySet<string>;
  readonly diagnostics: readonly Diagnostic[];
};

function recordProject(
  keyState: KeyState,
  batch: ReadonlySet<string>,
  diagnostics: readonly Diagnostic[],
): readonly Diagnostic[] {
  keyState.errorFiles = countByFile(diagnostics);
  if (keyState.baseline === undefined) {
    // The first run of an agent run is the baseline, so it reports no "new elsewhere".
    keyState.baseline = diagnostics;
    return [];
  }
  return newDiagnostics(
    keyState.baseline,
    diagnostics.filter((d) => !batch.has(d.file)),
  );
}

/** Updates the per-key error counts and baseline; returns the diagnostics that are new elsewhere. */
export function recordRun(keyState: KeyState, run: Recorded): readonly Diagnostic[] {
  const { spec, batch, diagnostics } = run;
  if (spec.scope === 'project') {
    return recordProject(keyState, batch, diagnostics);
  }
  const counts = countByFile(diagnostics);
  for (const f of batch) {
    keyState.errorFiles.set(f, counts.get(f) ?? 0);
  }
  return [];
}
