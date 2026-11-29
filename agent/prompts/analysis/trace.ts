import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const tracePrompt: Doc = doc(
  {
    description: 'Trace a request, event or value through the code, end to end',
    'argument-hint': '<start> [end]',
  },
  p(`<start>$1</start>
<end>\${@:2}</end>`),
  p(
    "If <start> is empty, ask me for the entry point, route, event or value and stop.\nDon't modify files.",
  ),
  p(`Run the ${code('scout')} subagent with the ${code('Agent')} tool (${code('subagent_type: "scout"')}, ${code('run_in_background: false')}) from <start>. If it returns ${code('<status>blocked</status>')}, show the reason and stop.
Then follow the calls in the code, step by step, until <end> or the last consumer.`),
  p(`Show: a one-line outcome, then numbered hops. Write each hop as ${code('path:line')} — what happens — what is passed on.
Add the branches and error paths. If there are more than 5 hops, add a Mermaid sequence diagram.`),
);
