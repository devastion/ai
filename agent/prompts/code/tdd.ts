import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const tddPrompt: Doc = doc(
  {
    description: 'Build a behaviour test-first: failing test, implementation, then refactor',
    'argument-hint': '<behaviour>',
  },
  p('<behaviour>$@</behaviour>'),
  p(
    'If <behaviour> is empty, ask me for the behaviour and stop.\nThis command writes files. Never commit.',
  ),
  p(`Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}):`),
  ol([
    `${code('test-writer')}: tests for the behaviour.`,
    `${code('verifier')}: the new tests must fail for the right reason. If they pass, or fail for another reason, show why and stop.`,
    `${code('implementer')}: the smallest change that makes them pass.`,
    `${code('verifier')}: all checks green.`,
    `Offer ${code('/simplify')} on the touched code.`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    'Show: a one-line outcome, the tests, the implementation changes, and the red to green evidence.',
  ),
);
