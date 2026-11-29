import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const designPrompt: Doc = doc(
  {
    description: 'Compare designs for a problem and recommend one, with a decision record draft',
    'argument-hint': '<problem>',
  },
  p('<problem>$@</problem>'),
  p("If <problem> is empty, ask me for the problem and stop.\nDon't modify files."),
  p(`Run the ${code('architect')} subagent with the ${code('Agent')} tool (${code('subagent_type: "architect"')}, ${code('run_in_background: false')}) with the problem.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`Show: a one-line outcome, the options (one line each), the recommendation and why, the first step, and the Mermaid diagram if ${code('architect')} returned one. Not the raw ${code('<result>')} block.
Then ask: ${code('Save the decision record? Give me a path.')}
Approval step: write the decision record only if I agree, and only at the path I give.`),
);
