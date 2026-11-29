import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const specPrompt: Doc = doc(
  {
    description: 'Write an agent-facing spec for a feature or extension',
    'argument-hint': '<feature>',
  },
  p('<feature>$@</feature>'),
  p(
    "If <feature> is empty, ask me for the feature and stop.\nDon't modify files until I approve the save location.",
  ),
  p(
    `Read the relevant code. Follow the ${code('docs-write')} skill and its ${code('templates/spec.md')}. Mark each unconfirmed fact with ${code('VERIFY')}. End with open questions.`,
  ),
  p(`Show: a one-line outcome, then the spec in the conversation.
End with: ${code('Where should I save it?')}
Approval step: write the file only on approval, at the path I give.`),
);
