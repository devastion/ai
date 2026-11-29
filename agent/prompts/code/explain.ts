import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const explainPrompt: Doc = doc(
  {
    description: "Explain a module's responsibilities, data flow and non-obvious decisions",
    'argument-hint': '<path> [question]',
  },
  p(`<path>$1</path>
<question>\${@:2}</question>`),
  p("If <path> is empty, ask me for the path and stop.\nDon't modify files."),
  p(`If <path> is a directory with more than about 20 files, run the ${code('scout')} subagent with the ${code('Agent')} tool (${code('subagent_type: "scout"')}, ${code('run_in_background: false')}) and explain from its map. If it returns ${code('<status>blocked</status>')}, show the reason and stop.
Otherwise read the code directly.`),
  p(
    'Show: a one-line outcome, then the purpose, the main components and how they connect (a Mermaid diagram only if structure matters), the data flow, and the non-obvious decisions and trade-offs.\nIf <question> is not empty, answer it last.',
  ),
);
