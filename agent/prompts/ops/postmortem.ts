import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const postmortemPrompt: Doc = doc(
  {
    description: 'Write a blameless postmortem from incident notes',
    'argument-hint': '<notes or file>',
  },
  p('<notes>$@</notes>'),
  p(
    "If <notes> is empty, ask me for the incident notes or timeline and stop.\nDon't modify files until I approve the save path.",
  ),
  p(`Follow the ${code('incident-postmortem')} skill. A file path means read that file.
Ask for missing facts (impact, detection time, resolution time). Never invent them.`),
  p(`Show: a one-line outcome, then the postmortem in the conversation.
End with: ${code('Where should I save it?')}
Approval step: save only on approval, at the path I give.`),
);
