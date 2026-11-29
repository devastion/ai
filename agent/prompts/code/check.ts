import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const checkPrompt: Doc = doc(
  {
    description: 'Run typecheck, lint and tests, and offer to fix failures',
    'argument-hint': '[commands]',
  },
  p('<commands>$@</commands>'),
  p(
    "Don't modify files until I approve fixes. If <commands> is empty, use the project's own checks.",
  ),
  ol([
    `Run the ${code('verifier')} subagent with the ${code('Agent')} tool (${code('subagent_type: "verifier"')}, ${code('run_in_background: false')}) with the commands.`,
    'If all checks pass, say so and stop.',
    `Otherwise show the failures and ask: ${code('Fix these?')}`,
    `Approval step: on approval, run ${code('implementer')} with the failures, then ${code('verifier')} again. Repeat at most twice.`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    `Show: a one-line outcome, pass or fail per command, the failures with ${code('path:line')}, and after fixing, what changed.`,
  ),
);
