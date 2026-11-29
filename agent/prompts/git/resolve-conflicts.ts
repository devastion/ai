import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const resolveConflictsPrompt: Doc = doc(
  {
    description: 'Resolve merge or rebase conflicts, with an explanation per file',
  },
  p("Don't modify files until I approve the resolutions."),
  p(
    `List the conflicted files with ${code('git diff --name-only --diff-filter=U')}. For each file, read both sides and the merge base, and propose a resolution with a one-line reason.`,
  ),
  p(`Show: a one-line outcome, then per file the conflict, the proposed resolution and the reason.
End with: ${code('Apply these resolutions?')}
Approval step: on approval, write them, run the ${code('verifier')} subagent with the ${code('Agent')} tool (${code('run_in_background: false')}), and stop.
Never run ${code('git add')}, ${code('git commit')}, ${code('git rebase --continue')} or ${code('git merge --continue')}. Tell me the command to run.`),
);
