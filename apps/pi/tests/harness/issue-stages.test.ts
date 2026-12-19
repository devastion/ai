import { describe, expect, it } from 'vitest';

import {
  parseFeatureArgs,
  parseIssueArgs,
  stagePrompt,
  transition,
} from '../../lib/feature-stages.ts';

describe('issue track', () => {
  it('keeps the feature table and follows the issue table', () => {
    expect(transition('feature', 'idea', 'accept')).toBe('specs');
    expect(transition('feature', 'plan', 'start', 0)).toBeUndefined();
    expect(transition('feature', 'verify', 'accept')).toBe('followups');
    expect(transition('feature', 'issue', 'accept')).toBeUndefined();
    expect(transition('issue', 'issue', 'accept')).toBe('isolate');
    expect(transition('issue', 'isolate', 'start')).toBe('plan');
    expect(transition('issue', 'verify', 'accept')).toBe('feedback');
    expect(transition('issue', 'feedback', 'accept')).toBe('integrate');
    expect(transition('issue', 'integrate', 'finish')).toBe('done');
    expect(transition('issue', 'integrate', 'fix')).toBe('implement');
    expect(transition('issue', 'specs', 'accept')).toBeUndefined();
  });

  it('parses /issue arguments', () => {
    expect(parseIssueArgs('cancel #3')).toEqual({ kind: 'cancel', id: 3 });
    expect(parseIssueArgs('list #3')).toEqual({
      kind: 'idea',
      text: 'list #3',
    });
    expect(parseFeatureArgs('cancel #3')).toEqual({
      kind: 'idea',
      text: 'cancel #3',
    });
  });

  it('writes issue prompts', () => {
    expect(
      stagePrompt('issue', { idea: 'x', openspec: false, kind: 'issue' }),
    ).toContain('## Acceptance criteria');
    expect(
      stagePrompt('plan', {
        idea: 'x',
        openspec: false,
        kind: 'issue',
        issue: 'ISSUE',
      }),
    ).toContain('Issue:\nISSUE');
    expect(
      stagePrompt('isolate', { idea: 'x', openspec: false }),
    ).toBeUndefined();
    expect(
      stagePrompt('verify', {
        idea: 'x',
        openspec: false,
        results: 'AC-1 no result',
      }),
    ).toContain('AC-1 no result');
  });
});
