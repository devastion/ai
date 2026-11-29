/* oxlint-disable vitest/prefer-to-be-falsy, vitest/prefer-to-be -- booleans are asserted strictly with toStrictEqual, per AGENTS.md */
import type { ExecCall } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import type { RunCall } from './fake-pi.ts';
import { createHarness, reportPathOf, result, VITEST_REPO } from './fake-pi.ts';
import { fixture, harnessWith, NODE_REPO, PASSING_VITEST, PYTEST_REPO, textOf } from './helpers.ts';

describe('test_run', () => {
  it('1: reports the summary and each failure with its location, as a non-error', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: fixture('vitest-failures.json'), exec: result('', 1) }));
    const r = await h.run();
    const text = textOf(r);
    expect(text).toContain('vitest · 3 failed · 1 passed · 1 skipped · 0.0s');
    expect(text).toContain('FAIL src/math.test.ts:7 math › subtracts wrongly');
    expect(text).toContain('  AssertionError: expected 2 to be 5 // Object.is equality');
    expect(text).toContain('  at src/math.test.ts:8:19');
    expect(r.details.summary).toMatchObject({ failed: 3, passed: 1, skipped: 1 });
    expect(r.details.failures[1]).toMatchObject({
      file: 'src/math.test.ts',
      line: 7,
      name: 'math › subtracts wrongly',
    });
  });

  it('2: gives only the summary when every test passes', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    const r = await h.run();
    expect(textOf(r)).toBe('vitest · 1 passed · 0.0s');
    expect(r.isError).toStrictEqual(false);
    expect(r.details.failures).toStrictEqual([]);
  });

  it('3: runs vitest through env with CI variables and the real binary in node_modules/.bin', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    await h.run();
    const call = h.calls[0] as RunCall | undefined;
    expect(call?.command).toBe('env');
    expect(call?.args.slice(0, 5)).toStrictEqual([
      'CI=1',
      'FORCE_COLOR=0',
      'NO_COLOR=1',
      '/repo/node_modules/.bin/vitest',
      'run',
    ]);
    expect(call?.args).toContain('--reporter=json');
    expect(call?.options).toMatchObject({ cwd: '/repo', timeout: 600_000 });
    expect(call?.options?.maxBuffer).toBeGreaterThan(0);
    expect(reportPathOf(call as ExecCall)).toMatch(/^\/tmp\/pi-test-run\/sess\/1-id1\.json$/u);
  });

  it('4: runs node:test with the globs of the test script and reads its JUnit report', async () => {
    const h = harnessWith(NODE_REPO, () => ({ report: fixture('node-failures.xml'), exec: result('', 1) }));
    const r = await h.run();
    expect(h.calls[0]?.args.slice(3, 5)).toStrictEqual(['/bin/node', '--test']);
    expect(h.calls[0]?.args.at(-1)).toBe('test/**/*.test.js');
    expect(textOf(r)).toContain('FAIL n.test.js:5 suite <a&b> › fails "quoted"');
    expect(r.details.runner).toBe('node');
  });

  it('5: runs pytest through uv run and reads its JUnit report', async () => {
    const h = harnessWith(PYTEST_REPO, () => ({ report: fixture('pytest-failures.xml'), exec: result('', 1) }));
    const r = await h.run();
    expect(h.calls[0]?.args.slice(3, 6)).toStrictEqual(['/bin/uv', 'run', 'pytest']);
    expect(textOf(r)).toContain('FAIL tests/test_math.py:10 TestSub › test_sub_fails');
    expect(r.isError).toStrictEqual(false);
  });

  it('6: passes name and targets as the runner flags', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    await h.run({ targets: ['src/a.test.ts'], name: 'adds' });
    expect(h.calls[0]?.args.slice(-3)).toStrictEqual(['-t', 'adds', 'src/a.test.ts']);
  });

  it('7: failed: true re-runs only the files and names that failed', async () => {
    const h = harnessWith(VITEST_REPO, (call) =>
      call.args.includes('-t')
        ? { report: PASSING_VITEST }
        : { report: fixture('vitest-failures.json'), exec: result('', 1) },
    );
    await h.run();
    await h.run({ failed: true });
    const args = h.calls[1]?.args ?? [];
    expect(args).toContain('src/math.test.ts');
    expect(args).toContain('src/broken.test.ts');
    expect(args).not.toContain('-t');
  });

  it('7b: failed: true limits a vitest re-run to the failing names when none is a load error', async () => {
    const report = JSON.stringify({
      testResults: [
        {
          name: '/repo/a.test.ts',
          status: 'failed',
          assertionResults: [
            { title: 'x.y', fullName: 's x.y', ancestorTitles: ['s'], status: 'failed', failureMessages: ['E'] },
          ],
        },
      ],
    });
    const h = harnessWith(VITEST_REPO, () => ({ report, exec: result('', 1) }));
    await h.run();
    await h.run({ failed: true });
    expect(h.calls[1]?.args.slice(-3)).toStrictEqual(['-t', String.raw`(?:s x\.y)`, 'a.test.ts']);
  });

  it('8: says nothing to re-run when nothing failed last time', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    expect(textOf(await h.run({ failed: true }))).toBe('nothing to re-run');
    await h.run();
    const r = await h.run({ failed: true });
    expect(textOf(r)).toBe('nothing to re-run');
    expect(r.isError).toStrictEqual(false);
    expect(h.calls).toHaveLength(1);
  });

  it('9: answers unsupported, not an error, when no runner is detected', async () => {
    const h = createHarness({ files: { '/repo/.git/HEAD': '' } });
    const r = await h.run();
    expect(textOf(r)).toBe('unsupported: no test runner detected in /repo. Use bash.');
    expect(r.isError).toStrictEqual(false);
    expect(h.calls).toHaveLength(0);
  });
});
