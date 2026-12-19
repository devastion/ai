import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

import {
  changeFiles,
  changeIsValid,
  changeName,
  hasOpenSpecRoot,
  renderTasks,
  writeChangeFiles,
} from '../../lib/feature-openspec.ts';
import type { Run } from '../../lib/feature-openspec.ts';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'feature-openspec-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function fakeRun(stdout: string, code = 0): Run {
  return async () => ({ code, stdout });
}

test('derives kebab-case change names with a fallback', () => {
  expect(changeName('Add a per-session token budget, warn at 80%!', 4)).toBe(
    'add-a-per-session-token-budget',
  );
  expect(changeName('???', 9)).toBe('feature-9');
});

test('renders tasks with done and skipped steps ticked', () => {
  expect(
    renderTasks([
      { title: 'Add setting', status: 'done' },
      { title: 'Track cost', status: 'skipped' },
      { title: 'Warn', status: 'pending' },
    ]),
  ).toBe(
    '## 1. Implementation\n- [x] 1.1 Add setting\n- [x] 1.2 Track cost\n- [ ] 1.3 Warn\n',
  );
});

test('maps feature artifacts to OpenSpec change files and skips empty ones', () => {
  expect(
    changeFiles({
      name: 'budget',
      idea: 'idea text',
      specs: '',
      design: 'design text',
      steps: [{ title: 'Add setting', status: 'pending' }],
    }).map((file) => file.path),
  ).toEqual(['proposal.md', 'design.md', 'tasks.md']);
});

test('writes change files under the change root, creating folders', () => {
  writeChangeFiles(directory, [
    { path: 'specs/budget/spec.md', text: 'spec' },
    { path: 'tasks.md', text: 'tasks' },
  ]);
  expect(readFileSync(join(directory, 'specs/budget/spec.md'), 'utf8')).toBe(
    'spec\n',
  );
  expect(readFileSync(join(directory, 'tasks.md'), 'utf8')).toBe('tasks\n');
});

test('treats a project as OpenSpec only when list reports a root object', async () => {
  expect(
    await hasOpenSpecRoot(
      fakeRun(JSON.stringify({ root: { path: '/p' }, changes: [] })),
      '/p',
    ),
  ).toBe(true);
  expect(
    await hasOpenSpecRoot(
      fakeRun(JSON.stringify({ root: null, status: [] }), 1),
      '/p',
    ),
  ).toBe(false);
  expect(await hasOpenSpecRoot(fakeRun('not json'), '/p')).toBe(false);
  expect(
    await hasOpenSpecRoot(async () => {
      throw new Error('openspec: command not found');
    }, '/p'),
  ).toBe(false);
});

test('reads validity from the validate report', async () => {
  expect(
    await changeIsValid(
      fakeRun(JSON.stringify({ items: [{ valid: true }] })),
      '/p',
      'x',
    ),
  ).toBe(true);
  expect(
    await changeIsValid(
      fakeRun(JSON.stringify({ items: [{ valid: false }] }), 1),
      '/p',
      'x',
    ),
  ).toBe(false);
  expect(await changeIsValid(fakeRun('{}'), '/p', 'x')).toBeUndefined();
});
