import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const prPrompt: Doc = doc(
  {
    description: 'Draft a PR title and body, then open the PR after approval',
    'argument-hint': '[base]',
  },
  p(`<base>\${1:-main}</base>`),
  p("Never push. If the branch is not pushed, say so and stop.\nDon't modify files."),
  ol([
    `Run the ${code('committer')} subagent with the ${code('Agent')} tool (${code('subagent_type: "committer"')}, ${code('run_in_background: false')}) in ${code('pr')} mode against the base.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    `Show the title and body and ask: ${code('Open this PR?')}`,
    `Approval step: on approval, run ${code('gh pr create --base <base> --title "<title>" --body-file -')} with the body on stdin. The guard asks again. That is expected.`,
  ]),
  p('Show: a one-line outcome, the title, the body, then the PR URL after creating it.'),
);
