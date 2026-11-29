import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const critiquePrompt: Doc = doc(
  {
    description:
      'Critique a plan or design from text, a file, or the last plan in this conversation',
    'argument-hint': '[plan]',
  },
  p('<plan>$@</plan>'),
  p(
    "If <plan> is a file path, read the file. If <plan> is empty, use the last plan or design in this conversation. If there is none, ask me for one and stop.\nDon't modify files.",
  ),
  p(`Run the ${code('plan-critic')} subagent with the ${code('Agent')} tool (${code('subagent_type: "plan-critic"')}, ${code('run_in_background: false')}) with the plan and its goal.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`Show: a one-line outcome, the findings ordered by impact, the simpler alternative if any, and the verdict. Not the raw ${code('<result>')} block.
End with: ${code('Revise the plan with these findings?')}`),
);
