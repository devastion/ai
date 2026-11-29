import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const simplifyPrompt: Doc = doc(
  {
    description: 'Simplify code without changing behaviour, then verify',
    'argument-hint': '<target> [focus]',
  },
  p(`<target>$1</target>
<focus>\${@:2}</focus>`),
  p(
    'If <target> is empty, ask me for the target and stop.\nUse apply mode and write files in scope, except focus dependencies is recommendation-only and must not modify files. Behaviour must not change. Never commit.',
  ),
  p(`Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}):`),
  ol([
    `${code('simplifier')} with the target and focus, explicitly in ${code('apply')} mode except ${code('dependencies')}, which is read-only.`,
    `${code('verifier')} only for apply mode; never run it for read-only ${code('dependencies')}.`,
  ]),
  p(`If ${code('simplifier')} stops because the target has no tests, show that and suggest ${code('/test')} first. Then stop.
If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    `For ${code('dependencies')}, show the recommendations and supporting evidence, and state that no files were changed and verification was not run. Otherwise show a one-line outcome, the simplifications applied, the ones skipped and why, and the verification result. Not the raw ${code('<result>')} blocks.`,
  ),
);
