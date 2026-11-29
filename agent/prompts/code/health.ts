import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const healthPrompt: Doc = doc(
  {
    description: 'Audit code health by lens, and remove findings only after approval',
    'argument-hint':
      '[scope] [lens: complexity|dead-code|duplicates|speculative|unused-deps|todos]',
  },
  p(`<scope>\${1:-.}</scope>
<lens>\${2}</lens>`),
  p("Don't modify files until I approve."),
  p(`Lenses: ${code('complexity')}, ${code('dead-code')}, ${code('duplicates')}, ${code('speculative')} (unused abstractions, options nobody passes), ${code('unused-deps')}, ${code('todos')}. If <lens> is empty, use all.
Run the ${code('scout')} subagent with the ${code('Agent')} tool (${code('subagent_type: "scout"')}, ${code('run_in_background: false')}) on the scope. If it returns ${code('<status>blocked</status>')}, show the reason and stop.
Analyse each lens with read-only commands: ${code('rg')}, ${code('git log')}, and the project's own tools if configured.`),
  p(`Show: a one-line outcome, then findings per lens, ranked by benefit of fixing. Give each ${code('path:line')}, evidence and a suggested action.
End with: ${code('Remove or fix any of these?')}
Approval step: on approval, change only the approved items, then run the ${code('verifier')} subagent.`),
);
