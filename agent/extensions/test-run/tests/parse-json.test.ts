import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseJsonReport } from '../src/parse-json.ts';

function fixture(name: string): string {
  return readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');
}

describe('parseJsonReport', () => {
  it('reads a real vitest report: counts, locations and frames', () => {
    const parsed = parseJsonReport(fixture('vitest-failures.json'), '/repo');
    expect(parsed).toMatchObject({ failed: 3, passed: 1, skipped: 1 });
    const names = parsed?.failures.map(({ file, line, name, loadError }) => ({ file, line, name, loadError }));
    expect(names).toStrictEqual([
      { file: 'src/broken.test.ts', line: undefined, name: 'file failed to load', loadError: true },
      { file: 'src/math.test.ts', line: 7, name: 'math › subtracts wrongly', loadError: false },
      { file: 'src/math.test.ts', line: 12, name: 'math › nested › throws', loadError: false },
    ]);
  });

  it('keeps the project frames and drops node_modules ones', () => {
    const parsed = parseJsonReport(fixture('vitest-failures.json'), '/repo');
    const failure = parsed?.failures.find((item) => item.title === 'subtracts wrongly');
    expect(failure?.frames).toStrictEqual(['src/math.test.ts:8:19']);
    expect(failure?.message).toBe('AssertionError: expected 2 to be 5 // Object.is equality');
    expect(failure?.fullName).toBe('math subtracts wrongly');
  });

  it('reports a file that failed to load as a failure with its path and message', () => {
    const parsed = parseJsonReport(fixture('vitest-failures.json'), '/repo');
    const failure = parsed?.failures.find((item) => item.loadError);
    expect(failure?.file).toBe('src/broken.test.ts');
    expect(failure?.message).toContain('PARSE_ERROR');
  });

  it('reads a hand-written jest report, counting todo and pending as skipped', () => {
    const parsed = parseJsonReport(fixture('jest-failures.json'), '/repo');
    expect(parsed).toMatchObject({ failed: 1, passed: 1, skipped: 2 });
    expect(parsed?.failures[0]).toMatchObject({
      file: 'src/sum.test.ts',
      line: 8,
      name: 'sum › adds wrongly',
      frames: ['src/sum.test.ts:9:19'],
    });
  });

  it('reads a jest suite that failed to run as a load error', () => {
    const parsed = parseJsonReport(fixture('jest-load-error.json'), '/repo');
    expect(parsed?.failures).toHaveLength(1);
    expect(parsed?.failures[0]).toMatchObject({ file: 'src/broken.test.ts', loadError: true });
  });

  it('falls back to the first frame that names the file when there is no location', () => {
    const report = JSON.stringify({
      testResults: [
        {
          name: '/repo/a.test.ts',
          status: 'failed',
          assertionResults: [
            {
              ancestorTitles: [],
              title: 't',
              status: 'failed',
              failureMessages: ['Error: x\n    at /repo/b.ts:1:1\n    at /repo/a.test.ts:12:5'],
            },
          ],
        },
      ],
    });
    expect(parseJsonReport(report, '/repo')?.failures[0]?.line).toBe(12);
  });

  it('returns undefined for text that is not a report', () => {
    expect(parseJsonReport('{"testRes', '/repo')).toBeUndefined();
    expect(parseJsonReport('{}', '/repo')).toBeUndefined();
    expect(parseJsonReport('[]', '/repo')).toBeUndefined();
  });
});
