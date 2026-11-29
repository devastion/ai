import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const reviewPrompt: Doc = doc(
  {
    description: 'Review the current branch against a base or review working-tree changes',
    'argument-hint': '[base|working-tree] [focus]',
  },
  p(`<base>\${1:-main}</base>
<focus>\${@:2}</focus>`),
  p("Don't modify files until I approve fixes."),
  p(`Run the ${code('reviewer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "reviewer"')}, ${code('run_in_background: false')}) with an explicit target and focus: ${code('working-tree')} selects the working tree; otherwise select branch with the given base (default ${code('main')}). The working-tree target includes staged and unstaged changes and relevant untracked files.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`For focus ${code('summary')}, preserve and show the reviewer's change summary and scope, including what was not reviewed; do not reduce it to a findings-only report. For other focuses, show: a one-line outcome, then the findings grouped blocking, should-fix, nit. Give each ${code('path:line')} and a fix. Then list what was not reviewed. Not the raw ${code('<result>')} block.
End with: ${code('Fix the blocking and should-fix findings?')}
Approval step: fix only after I approve.`),
);
