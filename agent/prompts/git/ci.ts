import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const ciPrompt: Doc = doc(
  {
    description: 'Find why a CI run failed and propose a fix',
    'argument-hint': '[run-id or PR]',
  },
  p('<target>$@</target>'),
  p(
    "Don't modify source or existing files until I approve the fix. Allow only private task-owned temporary artifacts outside the repository; clean up only those artifacts and report creation or cleanup failures. If <target> is empty, use the latest failed run on this branch.",
  ),
  ol([
    `Run the ${code('ci-investigator')} subagent with the ${code('Agent')} tool (${code('subagent_type: "ci-investigator"')}, ${code('run_in_background: false')}) with the target.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
    `Show the failing step, the cause and the proposed fix. Ask: ${code('Apply this fix?')}`,
    `Approval step: on approval, make the change in the main session, run the command the investigator named to prove it, and stop. Never push, and never re-run the workflow.`,
  ]),
  p(
    'Show: a one-line outcome, the failing job and step with the quoted first error, the cause, the fix.',
  ),
);
