import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const fixPrompt: Doc = doc(
  {
    description: 'Diagnose and fix a small, well-defined bug in one go, then verify',
    'argument-hint': '<bug>',
  },
  p('<bug>$@</bug>'),
  p(`If <bug> is empty, ask me for the symptom and stop.
This command writes files. Never commit. ${code('checkpoint')} makes the change undoable with ${code('/undo')}.`),
  p(`Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}):`),
  ol([
    `${code('debugger')} with the bug.`,
    `If its confidence is low, or the fix touches more than 3 files or a public interface, show the diagnosis and stop. Suggest ${code('/debug')} and ${code('/plan')}.`,
    'Otherwise apply the fix yourself and rerun the reproduction.',
    `${code('verifier')}.`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    'Show: a one-line outcome, the root cause, the fix (files changed), the reproduction now passing, and the verification result.',
  ),
);
