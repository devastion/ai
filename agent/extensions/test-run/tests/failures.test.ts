/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, vitest/prefer-to-be -- booleans are asserted strictly with toStrictEqual, per AGENTS.md */
import { describe, expect, it } from 'vitest';

import { result, VITEST_REPO } from './fake-pi.ts';
import { fixture, harnessWith, PASSING_VITEST, textOf } from './helpers.ts';

describe('test_run failures', () => {
  it('10: runs targets in different roots separately and combines the result', async () => {
    const files = {
      '/repo/.git/HEAD': '',
      '/repo/a/vitest.config.ts': '',
      '/repo/a/x.test.ts': '',
      '/repo/b/pytest.ini': '',
      '/repo/b/test_y.py': '',
    };
    const h = harnessWith({ files, bins: ['/bin/python', '/bin/npx'] }, (call) =>
      call.args.some((a) => a.startsWith('--junitxml'))
        ? { report: fixture('pytest-failures.xml'), exec: result('', 1) }
        : { report: PASSING_VITEST },
    );
    const r = await h.run({ targets: ['a/x.test.ts', 'b/test_y.py'] });
    expect(h.calls.map((c) => c.options?.cwd)).toStrictEqual(['/repo/a', '/repo/b']);
    expect(h.calls[0]?.args).toContain('x.test.ts');
    expect(r.details.runner).toBe('vitest + pytest');
    expect(r.details.roots).toStrictEqual(['/repo/a', '/repo/b']);
    expect(r.details.summary).toMatchObject({ failed: 2, passed: 2 });
    expect(r.details.failures[0]?.file).toBe('b/tests/test_math.py');
  });

  it('11: stops at 20 failures and points at the full report', async () => {
    const assertionResults = Array.from({ length: 25 }, (_, i) => ({
      title: `t${String(i)}`,
      ancestorTitles: [],
      status: 'failed',
      failureMessages: ['E'],
    }));
    const report = JSON.stringify({ testResults: [{ name: '/repo/a.test.ts', status: 'failed', assertionResults }] });
    const h = harnessWith(VITEST_REPO, () => ({ report, exec: result('', 1) }));
    const r = await h.run();
    expect(textOf(r).match(/^FAIL /gmu)).toHaveLength(20);
    expect(textOf(r)).toContain(`5 more failures; full report: ${r.details.reportPaths[0] ?? ''}`);
    expect(r.details.failures).toHaveLength(25);
  });

  it('12: times out as an error even when a report exists, with the output tail', async () => {
    const h = harnessWith(VITEST_REPO, () => ({
      report: PASSING_VITEST,
      exec: { stdout: 'still going', stderr: '', code: 143, killed: true, truncated: false },
    }));
    const r = await h.run({ timeoutSec: 5 });
    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toBe('still going\nno report produced (timed out after 5s)');
    expect(h.calls[0]?.options?.timeout).toBe(5000);
  });

  it('13: reports a crash without a report as an error with the last 40 lines', async () => {
    const stdout = Array.from({ length: 60 }, (_, i) => `\u001B[31mline ${String(i)}\u001B[39m`).join('\n');
    const h = harnessWith(VITEST_REPO, () => ({ exec: result(stdout, 1) }));
    const r = await h.run();
    const lines = textOf(r).split('\n');
    expect(r.isError).toStrictEqual(true);
    expect(lines).toHaveLength(41);
    expect(lines[0]).toBe('line 20');
    expect(lines.at(-1)).toBe('no report produced (exit 1, report missing or unreadable)');
  });

  it('14: marks a file that failed to load as an error while still listing it', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: fixture('vitest-failures.json'), exec: result('', 1) }));
    const r = await h.run();
    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toContain('FAIL src/broken.test.ts file failed to load');
  });

  it('15: returns an aborted error, not a timeout, when the signal aborts', async () => {
    const controller = new AbortController();
    const h = harnessWith(VITEST_REPO, () => {
      controller.abort();
      return { exec: { stdout: '', stderr: '', code: 1, killed: true, truncated: false } };
    });
    const r = await h.run({}, controller.signal);
    expect(textOf(r)).toBe('test run aborted');
    expect(r.isError).toStrictEqual(true);
    expect(h.calls[0]?.options?.signal).toBe(controller.signal);
  });

  it('16: publishes the result event and a metric', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: fixture('vitest-failures.json'), exec: result('', 1) }));
    await h.run();
    const event = h.published.find((p) => p.channel === 'test-run/result/v1')?.data;
    expect(event).toMatchObject({ runner: 'vitest', failed: 3, passed: 1, skipped: 1 });
    expect((event as { failures: unknown[] }).failures[1]).toStrictEqual({
      file: 'src/math.test.ts',
      line: 7,
      name: 'math › subtracts wrongly',
    });
    const metric = h.published.find((p) => p.channel === 'metrics/event/v1')?.data;
    expect(metric).toStrictEqual({
      ext: 'test-run',
      name: 'result',
      data: { runner: 'vitest', failed: 3, passed: 1, durationMs: 0 },
    });
  });

  it('uses the registered description and clamps the timeout to 1800 seconds', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST }));
    expect(h.core.tools.get('test_run')?.description).toContain('Prefer this over running test commands through bash.');
    await h.run({ timeoutSec: 99_999 });
    expect(h.calls[0]?.options?.timeout).toBe(1_800_000);
  });

  it('never reads a stale report: the file is removed before the run', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ exec: result('', 1) }));
    h.reports.set('/tmp/pi-test-run/sess/1-id1.json', PASSING_VITEST);
    const r = await h.run();
    expect(h.prepared).toStrictEqual(['/tmp/pi-test-run/sess/1-id1.json']);
    expect(r.isError).toStrictEqual(true);
  });

  it('treats a partial report as no report', async () => {
    const h = harnessWith(VITEST_REPO, () => ({ report: PASSING_VITEST.slice(0, 20), exec: result('', 1) }));
    const r = await h.run();
    expect(textOf(r)).toContain('no report produced');
  });

  it('is an error when no tests ran and the exit code is not zero', async () => {
    const h = harnessWith(VITEST_REPO, () => ({
      report: '{"testResults":[]}',
      exec: result('No test files found', 1),
    }));
    const r = await h.run();
    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toContain('no report produced (no tests ran, exit 1)');
  });

  it('names the missing binary instead of a bare exit code', async () => {
    const h = harnessWith({ ...VITEST_REPO, bins: [] }, () => ({ report: PASSING_VITEST }));
    const r = await h.run();
    expect(r.isError).toStrictEqual(true);
    expect(textOf(r)).toBe('no report produced (pnpm (and no node_modules/.bin/vitest) not found)');
    expect(h.calls).toHaveLength(0);
  });

  it('shares one deadline across roots', async () => {
    const files = { '/repo/.git/HEAD': '', '/repo/a/vitest.config.ts': '', '/repo/b/vitest.config.ts': '' };
    const h = harnessWith({ files, bins: ['/bin/npx'] }, () => {
      h.clock.t += 8000;
      return { report: PASSING_VITEST };
    });
    const r = await h.run({ targets: ['a', 'b'], timeoutSec: 10 });
    expect(h.calls.map((c) => c.options?.timeout)).toStrictEqual([10_000, 2000]);
    expect(r.isError).toStrictEqual(false);
    h.clock.t += 0;
    const late = await h.run({ targets: ['a', 'b'], timeoutSec: 5 });
    expect(textOf(late)).toContain('no report produced (timed out after 5s)');
  });
});
