import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

import { nvim, nvimVersion } from '../harness/nvim.ts';
import { cases } from './cases.ts';

const results = new Map<string, Record<string, string>>();
const queue = cases.entries();

async function work() {
  for (const [, { state, keys }] of queue) {
    const result = await nvim(state, keys);
    const recorded = results.get(state) ?? {};
    recorded[keys] = result;
    results.set(state, recorded);
  }
}

const started = performance.now();
await Promise.all(Array.from({ length: availableParallelism() }, work));

const ordered: Record<string, Record<string, string>> = {};
for (const { state, keys } of cases) {
  const result = results.get(state)?.[keys];
  if (result !== undefined) {
    (ordered[state] ??= {})[keys] = result;
  }
}
await writeFile(
  join(import.meta.dirname, 'golden.json'),
  `${JSON.stringify({ nvim: await nvimVersion(), cases: ordered }, null, 2)}\n`,
);
process.stdout.write(
  `Recorded ${cases.length} cases in ${((performance.now() - started) / 1000).toFixed(1)} s\n`,
);
