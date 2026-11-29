import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import { diagnose } from './diagnose.ts';
import type { DiagCapture } from './diagnose.ts';
import { summaryLines } from './render.ts';
import { branchSummaries, readRequest } from './session.ts';

const PAIR = 2;

/** The last summary, then the cache diagnosis over the last two captures. */
export async function describeLast(ctx: ExtensionContext): Promise<string> {
  const summaries = branchSummaries(ctx);
  const latest = summaries.at(-1);
  if (latest === undefined) {
    return 'debug-provider: no captures in this session';
  }
  const recent = await Promise.all(
    summaries.slice(-PAIR).map(async (summary): Promise<DiagCapture> => {
      const request = await readRequest(summary.requestFile);
      return { summary, request };
    }),
  );
  return [...summaryLines(latest), diagnose(recent).text].join('\n');
}
