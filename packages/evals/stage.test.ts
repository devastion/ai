import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, vi } from 'vitest';

import { stageSkills } from './stage.ts';

function stagedSettings(): unknown {
  const workspace = stageSkills([]);
  try {
    return JSON.parse(
      readFileSync(join(workspace.agentDir, 'settings.json'), 'utf8'),
    );
  } finally {
    workspace.close();
  }
}

test('staged settings keep two provider retries by default', () => {
  expect(stagedSettings()).toMatchObject({
    retry: { enabled: false, provider: { maxRetries: 2 } },
  });
});

test('EVAL_MAX_RETRIES sets the provider retries', () => {
  vi.stubEnv('EVAL_MAX_RETRIES', '0');
  expect(stagedSettings()).toMatchObject({
    retry: { provider: { maxRetries: 0 } },
  });
});

test('an out-of-range EVAL_MAX_RETRIES is refused', () => {
  vi.stubEnv('EVAL_MAX_RETRIES', '11');
  expect(() => stageSkills([])).toThrow(/EVAL_MAX_RETRIES must be/);
});
