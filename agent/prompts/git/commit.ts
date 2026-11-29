import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const commitPrompt: Doc = doc(
  {
    description: 'Draft a commit message for the staged changes, then commit after approval',
    'argument-hint': '[hint]',
  },
  p('<hint>$@</hint>'),
  p(`Stage nothing yourself. Never push. Never amend.
If nothing is staged, run ${code('git status --short')}, show the output and stop.`),
  ol([
    `Run the ${code('committer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "committer"')}, ${code('run_in_background: false')}) in ${code('commit')} mode with the hint.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    `Show the message and ask: ${code('Commit with this message?')}`,
    `Approval step: on approval, run ${code('git commit -F -')} with the message on stdin.`,
  ]),
  p('Show: a one-line outcome, the message, then the commit hash after committing.'),
);
