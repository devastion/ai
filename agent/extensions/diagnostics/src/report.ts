import type { CheckerSpec } from './checkers.ts';
import type { Config } from './config.ts';
import type { Block, FormatLimits } from './format.ts';
import type { RunOutcome } from './run.ts';
import type { Run } from './scheduler.ts';
import type { RunResult } from './state.ts';

const MAX_BYTES = 4096;
const MS_PER_SECOND = 1000;

export function limitsFor(config: Config): FormatLimits {
  return {
    maxPerFile: config.maxPerFile,
    maxElsewhere: config.maxElsewhere,
    maxBytes: MAX_BYTES,
  };
}

export function statusBlock(spec: CheckerSpec, outcome: RunOutcome): Block | undefined {
  if (outcome.kind === 'timeout') {
    return {
      kind: 'status',
      checker: spec.id,
      status: 'timeout',
      text: `Not checked: ${spec.id} exceeded ${outcome.timeoutMs / MS_PER_SECOND} s.`,
    };
  }
  if (outcome.kind === 'failed') {
    return {
      kind: 'status',
      checker: spec.id,
      status: 'failed',
      text: `Not checked: ${outcome.reason}.`,
    };
  }
  return undefined;
}

/** The blocks one tool result gets from one finished run. */
export function blocksFor(
  spec: CheckerSpec,
  where: { readonly file: string; readonly run: Run<RunResult> },
  result: RunResult,
): Block[] {
  const { file, run } = where;
  if (result.outcome.kind !== 'ok') {
    const status = statusBlock(spec, result.outcome);
    return status === undefined ? [] : [status];
  }
  const blocks: Block[] = [
    {
      kind: 'file',
      checker: spec.id,
      file,
      diagnostics: result.diagnostics.filter((d) => d.file === file),
      hadErrors: result.hadErrors.has(file),
    },
  ];
  if (spec.scope === 'project' && run.claim()) {
    blocks.push({
      kind: 'scope',
      checker: spec.id,
      scope: 'new-elsewhere',
      diagnostics: result.elsewhere,
    });
  }
  return blocks;
}
