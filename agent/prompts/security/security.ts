import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const securityPrompt: Doc = doc(
  {
    description: 'Security-review the current branch or a diff against a base',
    'argument-hint': '[base]',
  },
  p(`<base>\${1:-main}</base>`),
  p("Don't modify files."),
  p(`Run the ${code('security-reviewer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "security-reviewer"')}) with the base. It runs in the background by default. Call ${code('get_subagent_result')} with ${code('wait: true')} and report only after the result arrives.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    `Show: a one-line outcome, the findings by severity with the exploit scenario and fix for each, and the areas checked with no findings. Not the raw ${code('<result>')} block.`,
  ),
);
