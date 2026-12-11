import { join } from 'node:path';
import { appendHistory, EVAL_DIR, readResults, summarise } from './history.ts';

export function setup(): void {
  process.env.EVAL_RUN_ID ??= new Date().toISOString().replaceAll(/[:.]/g, '-');
}

export async function teardown(): Promise<void> {
  const runId = process.env.EVAL_RUN_ID;
  if (!runId) {
    return;
  }
  const results = readResults(join(EVAL_DIR, runId));
  for (const [skill, entry] of summarise(runId, results)) {
    await appendHistory(skill, entry);
  }
}
