import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ExecCall } from '@devastion/pi-lib/testing';
import type { ExecResult } from '@earendil-works/pi-coding-agent';

import { createHarness, reportPathOf, result } from './fake-pi.ts';
import type { Harness, HarnessOptions } from './fake-pi.ts';

export function fixture(name: string): string {
  return readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');
}

export type Reply = { report?: string; exec?: ExecResult };

/** A harness whose runner writes `report(call)` and exits with `exec`. */
export function harnessWith(options: HarnessOptions, reply: (call: ExecCall) => Reply): Harness {
  const h: Harness = createHarness({
    ...options,
    respond: (call) => {
      const { report, exec } = reply(call);
      if (report !== undefined) {
        h.reports.set(reportPathOf(call), report);
      }
      return exec ?? result('', report === undefined ? 1 : 0);
    },
  });
  return h;
}

export const PASSING_VITEST = JSON.stringify({
  testResults: [
    {
      name: '/repo/a.test.ts',
      status: 'passed',
      assertionResults: [{ title: 't', status: 'passed', ancestorTitles: [] }],
    },
  ],
});

export const NODE_REPO = {
  files: {
    '/repo/.git/HEAD': '',
    '/repo/package.json': JSON.stringify({ scripts: { test: 'node --test "test/**/*.test.js"' } }),
  },
  bins: ['/bin/node'],
};

export const PYTEST_REPO = {
  files: { '/repo/.git/HEAD': '', '/repo/pytest.ini': '', '/repo/uv.lock': '' },
  bins: ['/bin/uv'],
};

export function textOf(r: { content: Array<{ text: string }> }): string {
  return r.content.map((part) => part.text).join('\n');
}
