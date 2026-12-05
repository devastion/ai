import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createHarness } from './fake-pi.ts';

describe('submit_plan with savePlans', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 5, 7, 3));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes the plan on Execute and never overwrites', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'readonly-save-'));
    try {
      const h = await createHarness({
        cwd,
        config: { savePlans: true, plansDir: 'plans' },
        selectAnswers: ['Execute', 'Execute'],
      });
      await h.start();
      await h.command('on');
      const first = await h.submit();
      await h.command('on');
      await h.submit();
      const listed = await readdir(join(cwd, 'plans'));
      const files = listed.toSorted();

      expect(files).toHaveLength(2);
      expect(files).toStrictEqual(['2026-01-05-0703-add-a-flag-2.md', '2026-01-05-0703-add-a-flag.md']);
      expect(first.content[0]?.text).toContain(`Saved the plan to ${join(cwd, 'plans')}`);

      const text = await readFile(join(cwd, 'plans', files[0] ?? ''), 'utf8');

      expect(text).toContain('# Plan: Add a flag');
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it('does not write on Cancel or when savePlans is off', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'readonly-save-'));
    try {
      const off = await createHarness({ cwd, selectAnswers: ['Execute'] });
      await off.start();
      await off.command('on');
      await off.submit();
      const cancel = await createHarness({
        cwd,
        config: { savePlans: true, plansDir: 'plans' },
        selectAnswers: ['Cancel'],
      });
      await cancel.start();
      await cancel.command('on');
      await cancel.submit();

      await expect(readdir(cwd)).resolves.toStrictEqual([]);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it('still approves when the file cannot be written, and says so', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'readonly-save-'));
    try {
      const h = await createHarness({
        cwd: join(cwd, 'missing', '\0bad'),
        config: { savePlans: true },
        selectAnswers: ['Execute'],
      });
      await h.start();
      await h.command('on');
      const result = await h.submit();

      expect(result.content[0]?.text).toContain('The plan could not be saved');
      expect(result.content[0]?.text).toMatch(/^Approved\./u);
      expect(h.status()).toBeUndefined();
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
