import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const refactorPrompt: Doc = doc(
  {
    description: 'Refactor toward a stated goal without changing behaviour',
    'argument-hint':
      '<target> <goal: extract|inline|rename|types|errors|comments|invariants|free text>',
  },
  p(`<target>$1</target>
<goal>\${@:2}</goal>`),
  p(
    'If <target> or <goal> is empty, ask me for it and stop.\nThis command writes files and keeps behaviour unchanged. Never commit.',
  ),
  p(`Goals:
- ${code('extract')}, ${code('inline')}, ${code('rename')}: the named move.
- ${code('types')}: tighten types and remove ${code('any')}.
- ${code('errors')}: typed errors, no silent catch, add ${code('cause')}.
- ${code('comments')}: remove stale or obvious comments. Keep comments that explain why.
- ${code('invariants')}: list the invariants the code must keep, then stop. Don't modify files.`),
  ol([
    `Run the relevant tests first. If there are none, stop and suggest ${code('/test')}.`,
    `For ${code('invariants')}, list them and stop.`,
    `Otherwise refactor in small steps. If more than 3 files change, run the ${code('implementer')} subagent with the ${code('Agent')} tool (${code('run_in_background: false')}).`,
    `Run the ${code('verifier')} subagent with the ${code('Agent')} tool (${code('run_in_background: false')}).`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p('Show: a one-line outcome, the changes, the invariants kept, and the verification result.'),
);
