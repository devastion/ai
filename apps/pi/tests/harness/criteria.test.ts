import { describe, expect, it } from 'vitest';

import {
  acBlock,
  criteria,
  evidenceGate,
  issueProblems,
  mergeResults,
  parseMarkers,
  parseResults,
} from '../../lib/criteria.ts';

const issue =
  '## Intent\nFix.\n## Acceptance criteria\n- [ ] AC-1: boundary\n- AC-2: after\nAC-9: prose\n## Verification plan\npnpm test\n## Checks\n- AC-1: `pnpm test`\n- AC-2: `pnpm lint`\n## Next options\n- x';

describe('criteria', () => {
  it('reads each criteria format', () => {
    expect(criteria('issue', issue, false).map((item) => item.n)).toEqual([
      1, 2,
    ]);
    expect(
      criteria(
        'feature',
        '### R1 Store\nsee R8 to R10\n### R2 Lookup',
        false,
      ).map((item) => item.n),
    ).toEqual([1, 2]);
    const spec =
      '## ADDED Requirements\n### Requirement: A\n## REMOVED Requirements\n### Requirement: B\n## MODIFIED Requirements\n### Requirement: C';
    expect(criteria('feature', spec, true).map((item) => item.text)).toEqual([
      'A',
      'C',
    ]);
  });

  it('reports issue problems', () => {
    expect(issueProblems(issue)).toEqual([]);
    expect(issueProblems('## Intent\nx')).toHaveLength(2);
    expect(
      issueProblems(
        '## Acceptance criteria\n- AC-1: a\n- AC-3: b\n## Verification plan\nrun\n## Checks\n- AC-1: `x`\n- AC-3: `y`',
      ),
    ).toEqual(['Number acceptance criteria AC-1 to AC-k without gaps.']);
    expect(
      issueProblems(
        '## Acceptance criteria\n- AC-1: a\n## Verification plan\nrun\n## Checks\n- AC-1: `x`\n- AC-4: `y`',
      ),
    ).toEqual(['Check for AC-4 names no acceptance criterion.']);
    expect(
      issueProblems(
        '## Acceptance criteria\n- AC-1: a\n## Verification plan\nrun',
      ),
    ).toEqual(['Add a "## Checks" line for AC-1.']);
  });

  it('parses only markers with evidence and gates on revision', () => {
    expect(
      parseMarkers('[AC:1:PASS] t → ok\n[AC:2:FAIL]\n[AC:3:PASS]   '),
    ).toHaveLength(1);
    const list = criteria('issue', issue, false);
    const merged = mergeResults(
      [],
      parseMarkers('[AC:1:PASS] t → ok\n[AC:2:PASS] t → ok\n[AC:7:PASS] t → x'),
      list,
      'b',
      1,
    );
    expect(merged.map((entry) => entry.n)).toEqual([1, 2]);
    expect(evidenceGate(merged, list, 'b')).toBe(true);
    expect(evidenceGate(merged, list, 'c')).toBe(false);
    expect(evidenceGate([], [])).toBe(false);
    expect(parseResults(JSON.stringify(merged))).toEqual(merged);
    expect(parseResults('oops')).toEqual([]);
    expect(acBlock(list, merged.slice(0, 1))).toContain(
      'AC-2 [no result] after',
    );
  });
});
