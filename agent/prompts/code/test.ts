import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const testPrompt: Doc = doc(
  { description: 'Write tests for a target, then run them', 'argument-hint': '<target> [focus]' },
  p(`<target>$1</target>
<focus>\${@:2}</focus>`),
  p(
    'If <target> is empty, ask me for the target and stop.\nThis command writes test files only. Change no production code.',
  ),
  p(`Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}):`),
  ol([
    `${code('test-writer')} with the target and focus.`,
    `${code('verifier')} on the new tests.`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.
If a new test reveals a bug, show it. Don't fix it.`),
  p(
    `Show: a one-line outcome, the test files changed, what is covered, what is not covered, and the results. Not the raw ${code('<result>')} blocks.`,
  ),
);
