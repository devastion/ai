import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const finishPrompt: Doc = doc(
  {
    description: 'Finish the current task: remaining steps, checks, a short report',
    'argument-hint': '[notes]',
  },
  p('<notes>$@</notes>'),
  p('This command writes files. Never commit.'),
  ol([
    'From this conversation, list what is left of the current task: open steps, TODOs added in this session, failing checks.',
    'Do the remaining work.',
    `Run the ${code('verifier')} subagent with the ${code('Agent')} tool (${code('subagent_type: "verifier"')}, ${code('run_in_background: false')}). If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    'Stop at anything that needs a decision from me. Approval step: ask before you continue.',
  ]),
  p(
    'Show: a one-line outcome, what was left, what was done, the verification result, and anything still open with the reason.',
  ),
);
