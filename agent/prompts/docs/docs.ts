import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const docsPrompt: Doc = doc(
  {
    description: 'Write or update documentation for a target and audience',
    'argument-hint': '<what> [audience] [where]',
  },
  p(`<what>$1</what>
<audience>\${2:-developers}</audience>
<where>\${3}</where>`),
  p(
    'If <what> is empty, ask me what to document and stop.\nThis command writes documentation files only. Change no code.',
  ),
  p(`Run the ${code('docs-writer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "docs-writer"')}, ${code('run_in_background: false')}) with the target, audience and location.
If <where> is empty, first have it propose a location. Approval step: confirm the location with me before anything is written.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    `Show: a one-line outcome, the files changed, what was documented, and anything marked unverified. Not the raw ${code('<result>')} block.`,
  ),
);
