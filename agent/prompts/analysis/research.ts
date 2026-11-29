import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const researchPrompt: Doc = doc(
  {
    description: 'Answer a library, API or version question with cited sources',
    'argument-hint': '<question>',
  },
  p('<question>$@</question>'),
  p("If <question> is empty, ask me for the question and stop.\nDon't modify files."),
  p(`Run the ${code('researcher')} subagent with the ${code('Agent')} tool (${code('subagent_type: "researcher"')}) with the question. It runs in the background by default. Call ${code('get_subagent_result')} with ${code('wait: true')} and answer only after the result arrives.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    `Show: a one-line outcome, the answer, then the facts with their sources and versions. Say clearly what is uncertain. Not the raw ${code('<result>')} block.`,
  ),
);
