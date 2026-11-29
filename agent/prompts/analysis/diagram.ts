import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const diagramPrompt: Doc = doc(
  {
    description: 'Draw a Mermaid diagram of a module, flow or system from the code',
    'argument-hint': '<subject> [kind: flowchart|sequence|class|state|er]',
  },
  p(`<subject>$1</subject>
<kind>\${2}</kind>`),
  p("If <subject> is empty, ask me for the subject and stop.\nDon't modify files."),
  p(`If the scope is large, run the ${code('scout')} subagent with the ${code('Agent')} tool (${code('subagent_type: "scout"')}, ${code('run_in_background: false')}) first. If it returns ${code('<status>blocked</status>')}, show the reason and stop.
Read the code and draw from the code, not from names. If <kind> is empty, choose the kind that fits.`),
  p(
    'Show: a one-line outcome, one Mermaid block with at most 25 nodes, then three lines on what the diagram leaves out.',
  ),
);
