import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const readyPrompt: Doc = doc(
  {
    description: 'Check the branch is ready to push: checks, review, secrets, stray files',
    'argument-hint': '[base]',
  },
  p(`<base>\${1:-main}</base>`),
  p("Don't modify files. Never push."),
  p(`Run the ${code('verifier')} subagent and the ${code('reviewer')} subagent (on ${code('<base>...HEAD')}) with the ${code('Agent')} tool (${code('run_in_background: false')}). If either returns ${code('<status>blocked</status>')}, show the reason and stop.
Then check yourself:
- uncommitted or untracked files;
- secrets in the diff (${code('rg')} for keys and tokens);
- debug leftovers (${code('console.log')}, ${code('print(')}, ${code('debugger')}, ${code('.only(')});
- large files;
- commit messages against the ${code('commit-message')} skill.`),
  p(
    `Show: a one-line outcome, one line per check (pass or fail, with details), the blocking review findings, and a verdict: ${code('ready')} or ${code('not ready')}.`,
  ),
);
