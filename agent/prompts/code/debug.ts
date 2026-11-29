import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const debugPrompt: Doc = doc(
  {
    description: 'Diagnose an error and propose a fix, then stop before applying it',
    'argument-hint': '<symptom>',
  },
  p('<symptom>$@</symptom>'),
  p(
    "If <symptom> is empty, ask me for the error, stack trace, failing test or description and stop.\nDon't modify files until I approve the fix.",
  ),
  p(`Run the ${code('debugger')} subagent with the ${code('Agent')} tool (${code('subagent_type: "debugger"')}, ${code('run_in_background: false')}) with the symptom.
If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`Show: a one-line outcome, the reproduction, the root cause with evidence, the ruled-out hypotheses (one line each), the proposed fix and the confidence. Not the raw ${code('<result>')} block.
End with: ${code('Apply this fix?')}
Approval step: on approval, apply the fix yourself in this conversation, then run the reproduction again and report whether it passes.`),
);
