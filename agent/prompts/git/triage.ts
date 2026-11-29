import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const triagePrompt: Doc = doc(
  {
    description:
      'Turn the review comments on a PR into a list of changes and apply the approved ones',
    'argument-hint': '<pr>',
  },
  p('<pr>$1</pr>'),
  p(
    "If <pr> is empty, ask me for the PR number and stop.\nDon't modify files until I approve. Never push, comment or resolve threads.",
  ),
  ol([
    `Run the ${code('review-triager')} subagent with the ${code('Agent')} tool (${code('subagent_type: "review-triager"')}, ${code('run_in_background: false')}) with the PR.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    'For each actionable comment, read the code at its `path:line` and propose a concrete change, or a reason to decline.',
    `Show the list numbered and ask: ${code('Which of these should I apply?')}`,
    `Approval step: apply only the numbered changes I approve, run the ${code('verifier')} subagent, and stop.`,
  ]),
  p(
    'Show: a one-line outcome, then per comment the request, the proposed change and your recommendation.',
  ),
);
