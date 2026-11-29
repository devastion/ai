import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const implementPrompt: Doc = doc(
  {
    description: 'Implement an approved plan or spec, then verify and review it',
    'argument-hint': '<plan, spec, file path or last>',
  },
  p('<plan>$@</plan>'),
  p(`If <plan> is empty, ask me for the plan and stop.
${code('last')} means the last approved plan in this conversation. A file path means read that file.
If the plan has no steps or no acceptance criteria, say what is missing and stop.
This command writes files. Never commit.`),
  p(`Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}):`),
  ol([
    `${code('implementer')} with the plan.`,
    `${code('verifier')}.`,
    `If ${code('verifier')} reports failures, run ${code('implementer')} once more with the failures, then ${code('verifier')} again. Stop after this second round.`,
    `${code('reviewer')} on the working-tree changes.`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`Show: a one-line outcome, changes (one line per file), the verification result, review findings (blocking and should-fix only, and the count of nits), deviations from the plan, remaining steps. Not the raw ${code('<result>')} blocks.
If verification passed and there are no blocking findings, end with: ${code('Commit? (/commit)')}`),
);
