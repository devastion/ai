import { expect, test } from 'vitest';

import {
  classifyTask,
  editedThisTurn,
  isNewTask,
  isProvider,
  isThinkingOverride,
  phaseForBranch,
  pinnedPhaseForBranch,
  readOnlyTools,
  routeStateForBranch,
  successUsage,
} from '../../lib/router-logic.ts';

test('classifies lightweight questions and implementation work locally', () => {
  expect(classifyTask('What does this setting do?')).toBe('simple');
  expect(classifyTask('Fix the router and add tests')).toBe('complex');
  expect(isNewTask('Also update the docs')).toBe(false);
  expect(isNewTask('Start a new feature')).toBe(true);
});

test('recognizes only successful edits after the latest user request', () => {
  // Partial message fixtures; the router reads only role, toolName and isError.
  const messages = [
    { role: 'toolResult', toolName: 'edit', isError: false },
    { role: 'user', content: 'New task' },
    { role: 'toolResult', toolName: 'write', isError: true },
    { role: 'toolResult', toolName: 'bash', isError: false },
  ];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  expect(editedThisTurn(messages as never)).toBe(false);
  expect(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    editedThisTurn([
      ...messages,
      { role: 'toolResult', toolName: 'edit', isError: false },
    ] as never),
  ).toBe(true);
});

test('restores valid router and review phase from the active branch', () => {
  const branch = [
    { type: 'custom', customType: 'review', data: 'implement' },
    { type: 'custom', customType: 'review', data: 'plan' },
    {
      type: 'custom',
      customType: 'router',
      data: {
        provider: 'anthropic',
        phase: 'implementation',
        selectedThinking: 'low',
      },
    },
  ];
  expect(phaseForBranch(branch, 'review')).toBe('planning');
  expect(routeStateForBranch(branch, 'router')).toEqual({
    provider: 'anthropic',
    phase: 'implementation',
    selectedThinking: 'low',
  });
  expect(
    routeStateForBranch(
      [
        {
          type: 'custom',
          customType: 'router',
          data: { provider: 'invalid', phase: 'planning' },
        },
      ],
      'router',
    ),
  ).toBeUndefined();
});

test('validates provider/thinking choices and keeps review tool allowlist narrow', () => {
  expect(isProvider('openai')).toBe(true);
  expect(isProvider('missing')).toBe(false);
  expect(isThinkingOverride('xhigh')).toBe(true);
  expect(isThinkingOverride('auto')).toBe(true);
  expect(readOnlyTools).toEqual(new Set(['read', 'grep', 'find', 'ls']));
});

test('aggregates recorded assistant usage without inventing missing responses', () => {
  expect(
    successUsage([
      {
        type: 'message',
        message: {
          role: 'assistant',
          usage: {
            input: 10,
            output: 5,
            totalTokens: 15,
            cost: { total: 0.02 },
          },
        },
      },
      { type: 'message', message: { role: 'user' } },
      { type: 'usage' },
    ]),
  ).toEqual({ requests: 1, input: 10, output: 5, tokens: 15, cost: 0.02 });
});

test('reads the latest explicit phase pin and clears it on release', () => {
  const pin = (data: string) => ({ type: 'custom', customType: 'pin', data });
  expect(pinnedPhaseForBranch([], 'pin')).toBeUndefined();
  expect(pinnedPhaseForBranch([pin('plan')], 'pin')).toBe('planning');
  expect(pinnedPhaseForBranch([pin('plan'), pin('implement')], 'pin')).toBe(
    'implementation',
  );
  expect(
    pinnedPhaseForBranch([pin('implement'), pin('release')], 'pin'),
  ).toBeUndefined();
  expect(
    pinnedPhaseForBranch([pin('implement'), { type: 'message' }], 'pin'),
  ).toBe('implementation');
});
