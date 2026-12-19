import { describe, expect, it } from 'vitest';

import { changeName } from '../../lib/feature-openspec.ts';
import { issueBranch, issuePath, renderIssue } from '../../lib/issue-record.ts';

describe('issue record', () => {
  it('names branch and file from the title', () => {
    expect(issueBranch(7, 'Handle expired sessions!')).toBe(
      'issue/7-handle-expired-sessions',
    );
    expect(issuePath(7, '!!!')).toBe('docs/issues/7.md');
    expect(changeName('!!!', 7)).toBe('feature-7');
  });

  it('renders the IFD record without next options', () => {
    const text = renderIssue({
      id: 7,
      title: 'T',
      branch: 'issue/7-t',
      baseRev: 'abc',
      outcome: '',
      issue:
        '## Intent\nI\n## Acceptance criteria\n- [ ] AC-1: a\n- [ ] AC-2: b\n## Next options\n- x',
      steps: [{ title: 'Do', status: 'done' }],
      results: [{ n: 1, result: 'PASS', evidence: 'ok', rev: 'r', at: 1 }],
    });
    expect(text).toContain('- [x] AC-1: a');
    expect(text).toContain('- [ ] AC-2: b');
    expect(text).not.toContain('Next options');
    expect(text).toContain('## Outcome and evidence\nPending.');
  });
});
