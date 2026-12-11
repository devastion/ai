import { join } from 'node:path';
import { EVAL_DIR, isErrored, readResults } from './run.ts';

export function setup(): void {
  process.env.EVAL_RUN_ID ??= new Date().toISOString().replaceAll(/[:.]/g, '-');
}

export function teardown(): void {
  const runId = process.env.EVAL_RUN_ID;
  if (!runId) {
    return;
  }
  const errored = readResults(join(EVAL_DIR, runId)).filter((r) =>
    isErrored(r),
  );
  if (errored.length > 0) {
    console.error(
      `${errored.length} errored run(s) (no model output, a non-zero exit or a provider error):\n${errored
        .map(
          (r) =>
            `  ${r.case} run ${r.run}: exit ${r.exitCode}, ${r.usage.totalTokens} tokens`,
        )
        .join('\n')}`,
    );
  }
}
