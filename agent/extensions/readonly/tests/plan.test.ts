import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { renderPlanMarkdown, slugOf, stamp, writePlanFile } from '../src/plan.ts';
import type { Plan } from '../src/plan.ts';

const PLAN: Plan = {
  goal: 'Add a --plan flag!',
  steps: [{ title: 'Edit the parser', files: ['src/a.ts', 'src/b.ts'], verify: 'pnpm test' }, { title: 'Document it' }],
  risks: ['Breaks the CLI'],
  acceptance: ['Flag works'],
  questions: ['Short name?'],
};

describe('renderPlanMarkdown', () => {
  it('renders goal, steps with files and verify, risks, acceptance and questions', () => {
    expect(renderPlanMarkdown(PLAN)).toBe(`# Plan: Add a --plan flag!

## Steps

1. Edit the parser
   - Files: \`src/a.ts\`, \`src/b.ts\`
   - Verify: pnpm test
2. Document it

## Risks

- Breaks the CLI

## Acceptance

- Flag works

## Questions

- Short name?
`);
  });

  it('leaves out empty sections', () => {
    const text = renderPlanMarkdown({ goal: 'g', steps: [{ title: 't' }] });

    expect(text).not.toContain('Risks');
    expect(text).not.toContain('Questions');
  });
});

describe('slugOf and stamp', () => {
  it('makes a short ASCII slug', () => {
    expect(slugOf('Add a --plan flag!')).toBe('add-a-plan-flag');
    expect(slugOf('!!!')).toBe('plan');
    expect(slugOf('x'.repeat(80))).toHaveLength(50);
  });

  it('formats local time as YYYY-MM-DD-HHmm', () => {
    expect(stamp(new Date(2026, 0, 5, 7, 3))).toBe('2026-01-05-0703');
  });
});

describe('writePlanFile', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      dirs.splice(0).map(async (dir) => {
        await rm(dir, { recursive: true, force: true });
      }),
    );
  });

  async function tmp(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'readonly-'));
    dirs.push(dir);
    return dir;
  }

  it('creates the directory and never overwrites', async () => {
    const cwd = await tmp();
    const now = new Date(2026, 0, 5, 7, 3);
    const first = await writePlanFile(cwd, '.pi/plans', PLAN, now);
    const second = await writePlanFile(cwd, '.pi/plans', PLAN, now);
    const third = await writePlanFile(cwd, '.pi/plans', PLAN, now);

    expect(first).toBe(join(cwd, '.pi/plans', '2026-01-05-0703-add-a-plan-flag.md'));
    expect(second).toBe(join(cwd, '.pi/plans', '2026-01-05-0703-add-a-plan-flag-2.md'));
    expect(third).toBe(join(cwd, '.pi/plans', '2026-01-05-0703-add-a-plan-flag-3.md'));
    await expect(readdir(join(cwd, '.pi/plans'))).resolves.toHaveLength(3);
    await expect(readFile(first, 'utf8')).resolves.toBe(renderPlanMarkdown(PLAN));
  });
});
