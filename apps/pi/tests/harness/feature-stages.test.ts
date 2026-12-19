import { expect, test } from 'vitest';

import {
  extractFollowups,
  isStage,
  parseFeatureArgs,
  stagePrompt,
  stages,
  transition,
} from '../../lib/feature-stages.ts';
import type { Stage } from '../../lib/feature-stages.ts';
import { extractSteps } from '../../lib/plan.ts';

const detailedPlan = `## Context
Adds a budget.

## Steps
1. Add the \`budget\` setting to the config schema
2. Track cost per session
3. Warn at 80% and stop at 100%

## Step details
### 1. Add the \`budget\` setting
- Files: apps/pi/config/defaults.ts (edit)

## Definition of done
1. Run the full checks.`;

test('walks the gated path from idea to done', () => {
  const path: Array<[Stage, Parameters<typeof transition>[2], number]> = [
    ['idea', 'accept', 0],
    ['specs', 'accept', 0],
    ['spec_review', 'accept', 0],
    ['proposal', 'accept', 0],
    ['plan', 'start', 3],
    ['implement', 'accept', 0],
    ['verify', 'accept', 0],
    ['followups', 'finish', 0],
  ];
  let stage: Stage | undefined = 'idea';
  for (const [from, event, steps] of path) {
    expect(stage).toBe(from);
    stage = transition('feature', from, event, steps);
  }
  expect(stage).toBe('done');
});

test('refuses implementation without steps and routes fixes and blocked steps', () => {
  expect(transition('feature', 'plan', 'start', 0)).toBeUndefined();
  expect(transition('feature', 'verify', 'fix', 0)).toBe('implement');
  expect(transition('feature', 'implement', 'revise', 0)).toBe('plan');
  expect(transition('feature', 'idea', 'start', 3)).toBeUndefined();
});

test('extracts optional follow-ups from a proposal', () => {
  const proposal = `## Design\n- not this\n## Optional follow-ups\n- Show the **budget** in the footer\n2. Per-project budgets\n\n## Next options\n- nope`;
  expect(extractFollowups(proposal)).toEqual([
    'Show the budget in the footer',
    'Per-project budgets',
  ]);
  expect(extractFollowups('## Design\n- x')).toEqual([]);
});

test('only model-driven stages have prompts', () => {
  for (const stage of stages) {
    expect(
      stagePrompt(stage, { idea: 'x', openspec: false }) !== undefined,
    ).toBe(
      stage !== 'implement' &&
        stage !== 'followups' &&
        stage !== 'done' &&
        stage !== 'isolate',
    );
  }
});

test('chooses the OpenSpec specs format only when requested', () => {
  const plain = stagePrompt('specs', { idea: 'x', openspec: false });
  const openspec = stagePrompt('specs', { idea: 'x', openspec: true });
  expect(plain).toContain('Given/When/Then');
  expect(plain).not.toContain('ADDED Requirements');
  expect(openspec).toContain('## ADDED Requirements');
  expect(openspec).toContain('#### Scenario:');
});

test('the plan prompt demands the detailed sections a smaller model needs', () => {
  const prompt = stagePrompt('plan', {
    idea: 'x',
    proposal: 'p',
    specs: 's',
    openspec: false,
  });
  for (const heading of [
    '## Context',
    '## Conventions',
    '## Steps',
    '## Step details',
    '## Definition of done',
  ]) {
    expect(prompt).toContain(heading);
  }
});

test('extracts step titles from the detailed plan format', () => {
  expect(extractSteps(detailedPlan)).toEqual([
    'Add the budget setting to the config schema',
    'Track cost per session',
    'Warn at 80% and stop at 100%',
  ]);
});

test('parses subcommands only when they are exact, with an optional #N', () => {
  expect(parseFeatureArgs('  ')).toEqual({ kind: 'start' });
  expect(parseFeatureArgs('list')).toEqual({ kind: 'list' });
  expect(parseFeatureArgs('delete #3')).toEqual({ kind: 'delete', id: 3 });
  expect(parseFeatureArgs('resume')).toEqual({ kind: 'resume', id: undefined });
  expect(parseFeatureArgs('implement #12')).toEqual({
    kind: 'implement',
    id: 12,
  });
  expect(parseFeatureArgs('delete stale logs')).toEqual({
    kind: 'idea',
    text: 'delete stale logs',
  });
  expect(parseFeatureArgs('list #2')).toEqual({
    kind: 'idea',
    text: 'list #2',
  });
  expect(parseFeatureArgs('Add a budget')).toEqual({
    kind: 'idea',
    text: 'Add a budget',
  });
});

test('accepts only known stage names', () => {
  expect(isStage('spec_review')).toBe(true);
  expect(isStage('nope')).toBe(false);
});
