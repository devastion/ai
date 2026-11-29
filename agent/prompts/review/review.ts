import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const reviewPrompt: Doc = doc(
  {
    description: 'Review the current branch or a diff against a base',
    'argument-hint': '[base] [focus]',
  },
  p(`<base>\${1:-main}</base>
<focus>\${@:2}</focus>`),
  p("Don't modify files until I approve fixes."),
  p(`Run the ${code('reviewer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "reviewer"')}, ${code('run_in_background: false')}) with the base and focus.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`Show: a one-line outcome, then the findings grouped blocking, should-fix, nit. Give each ${code('path:line')} and a fix. Then list what was not reviewed. Not the raw ${code('<result>')} block.
End with: ${code('Fix the blocking and should-fix findings?')}
Approval step: fix only after I approve.`),
);
