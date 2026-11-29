/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be -- booleans are asserted strictly with toStrictEqual, per AGENTS.md */
import { describe, expect, it } from 'vitest';

import { createHarness, NOW, result, VITEST_REPO } from './fake-pi.ts';
import { fixture, harnessWith, PASSING_VITEST, textOf } from './helpers.ts';

describe('project override', () => {
  const OVERRIDE = JSON.stringify({
    runner: 'pytest',
    command: ['tools/t', '--junitxml={report}', '{targets}'],
    cwd: 'svc',
    env: { LANG_X: '1' },
  });
  const overrideFiles = {
    ...VITEST_REPO.files,
    '/repo/.pi/test-run.json': OVERRIDE,
    '/repo/svc/tools/t': '',
  };

  it('replaces detection when the project is trusted', async () => {
    const h = harnessWith({ files: overrideFiles, bins: ['/repo/svc/tools/t'] }, () => ({
      report: fixture('pytest-failures.xml'),
      exec: result('', 1),
    }));
    const r = await h.run({ targets: ['svc/tests'], name: 'sub' });
    const args = h.calls[0]?.args ?? [];
    expect(h.calls[0]?.options?.cwd).toBe('/repo/svc');
    expect(args.slice(0, 4)).toStrictEqual(['CI=1', 'FORCE_COLOR=0', 'NO_COLOR=1', 'LANG_X=1']);
    expect(args.slice(-3)).toStrictEqual(['tests', '-k', 'sub']);
    expect(r.details.runner).toBe('pytest');
  });

  it('is ignored when the project is not trusted', async () => {
    const h = harnessWith({ files: overrideFiles, bins: VITEST_REPO.bins, trusted: false }, () => ({
      report: PASSING_VITEST,
    }));
    const r = await h.run();
    expect(r.details.runner).toBe('vitest');
  });

  it('is an explicit error when an env key is not a variable name', async () => {
    const bad = JSON.stringify({ runner: 'jest', command: ['jest'], env: { 'A B': 'x' } });
    const h = createHarness({ files: { ...overrideFiles, '/repo/.pi/test-run.json': bad } });
    const r = await h.run();
    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toBe('.pi/test-run.json: env key "A B" is not a valid variable name');
    expect(h.calls).toHaveLength(0);
  });
});

describe('session and commands', () => {
  it('deletes reports older than 7 days on session_start and keeps newer ones', async () => {
    const day = 24 * 60 * 60 * 1000;
    const h = createHarness({
      ...VITEST_REPO,
      oldReports: { '/tmp/pi-test-run/old/1.json': NOW - 8 * day, '/tmp/pi-test-run/new/1.json': NOW - day },
    });
    await h.start();
    expect(h.removed).toStrictEqual(['/tmp/pi-test-run/old/1.json']);
  });

  it('/test-run shows the last result, /test-run detect shows the command', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    await h.start();
    await h.command('');
    await h.run();
    await h.command('');
    await h.command('detect');
    await h.command('bogus');
    expect(h.notifications.map((n) => n.message)).toStrictEqual([
      'test-run: no run yet',
      'vitest · 1 passed · 0.0s',
      "runner: vitest\nroot: /repo\ncommand: pnpm exec vitest run --reporter=json '--outputFile=<report>' --includeTaskLocation",
      'usage: /test-run [detect]',
    ]);
  });
});
