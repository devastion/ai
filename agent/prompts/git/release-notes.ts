import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const releaseNotesPrompt: Doc = doc(
  {
    description: 'Draft release notes between two refs',
    'argument-hint': '[from] [to]',
  },
  p(`<from>\${1}</from>
<to>\${2:-HEAD}</to>`),
  p("Don't modify files until I approve saving. If <from> is empty, use the latest tag."),
  p(
    `Run ${code('git log <from>..<to>')}. Group the commits by type: features, fixes, breaking changes. Follow the ${code('release-notes')} skill.`,
  ),
  p(`Show: a one-line outcome, then the notes in the conversation.
End with: ${code('Save or prepend to CHANGELOG.md?')}
Approval step: write only on approval.`),
);
