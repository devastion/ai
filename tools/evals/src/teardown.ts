import { join } from 'node:path';
import {
  appendHistory,
  EVAL_DIR,
  isErrored,
  readResults,
  summarise,
} from './history.ts';

export function setup(): void {
  process.env.EVAL_RUN_ID ??= new Date().toISOString().replaceAll(/[:.]/g, '-');
}

export async function teardown(): Promise<void> {
  const runId = process.env.EVAL_RUN_ID;
  if (!runId) {
    return;
  }
  const results = readResults(join(EVAL_DIR, runId));
  const errored = results.filter((r) => isErrored(r));
  if (errored.length > 0) {
    console.error(
      `${errored.length} errored run(s) left out of the history (no model output, a non-zero exit or a provider error):\n${errored
        .map(
          (r) =>
            `  ${r.case}${r.variant ? ` ${r.variant}` : ''} run ${r.run}: exit ${r.exitCode}, ${r.usage.totalTokens} tokens`,
        )
        .join('\n')}`,
    );
  }
  for (const [skill, entry] of summarise(runId, results)) {
    await appendHistory(skill, entry);
  }
}
