import { expect, test } from 'vitest';

import { compareReports } from './analysis.ts';

function report(fingerprint: string, selected: Array<boolean | null>) {
  return {
    command: 'triggers',
    model: 'test/offline',
    status: 'complete',
    settings: { fixtureHash: fingerprint },
    sections: selected.map((readSkill, index) => ({
      evidence: {
        skill: 'test-design',
        case: { query: `Test request ${index + 1}`, should_trigger: true },
        repetitions: 1,
        attempts: [
          {
            outcome: {
              status: readSkill === null ? 'timeout' : 'ok',
              durationMs: 20,
            },
            selected: readSkill ? ['test-design'] : [],
          },
        ],
      },
    })),
  };
}

test('counts paired regressions and gains while excluding timeouts', () => {
  const baseline = report('v2:matched', [true, false, true]);
  const candidate = report('v2:matched', [false, true, null]);
  const result = compareReports(baseline, candidate);

  expect(result).toContain('Regressions: 1; new passes: 1; inconclusive: 1');
  expect(result).toContain('Regression: test-design: Test request 1');
  expect(result).toContain('New pass: test-design: Test request 2');
  expect(result).toContain('Inconclusive: test-design: Test request 3');
});

test('refuses to compare changed fixtures or missing cases', () => {
  const baseline = report('v2:baseline', [true, false]);
  expect(() =>
    compareReports(baseline, report('v2:other', [true, false])),
  ).toThrow('Fixture fingerprints differ');
  expect(() => compareReports(baseline, report('v2:baseline', [true]))).toThrow(
    'No comparable case set',
  );
});
