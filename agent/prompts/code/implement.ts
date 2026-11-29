import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const implementPrompt: Doc = doc(
  {
    description: 'Implement an approved plan or spec, then verify and review it',
    'argument-hint': '<plan, spec, file path or last>',
  },
  p('<plan>$@</plan>'),
  p(`First resolve the plan:
- A file path: read that file.
- ${code('last')} or empty <plan>: take the plan from this conversation. Do not ask me yet.
- Other text: that text is the plan.
For ${code('last')} or empty <plan>, find the most recent plan, spec or numbered step list you or I wrote, even when questions and answers came after it. Apply every decision from those answers (chosen options, scope changes, rejected steps) on top of the plan. My answers override the earlier plan text.
Write out the final plan in full: goal, ordered steps with files, decisions taken from the Q&A, acceptance criteria. Never replace it with a reference such as „the plan above“.
If no plan exists anywhere in the conversation, ask me for it and stop.
If the plan has no steps or no acceptance criteria, say what is missing and stop.
This command writes files. Never commit.`),
  p(`Subagents do not see this conversation. Put the full resolved plan in the prompt of every subagent that needs it.
Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}):`),
  ol([
    `${code('implementer')} with the full resolved plan.`,
    `${code('verifier')}.`,
    `If ${code('verifier')} reports failures, run ${code('implementer')} once more with the failures, then ${code('verifier')} again. Stop after this second round.`,
    `${code('reviewer')} with explicit target ${code('working-tree')}: staged and unstaged changes plus relevant untracked files.`,
  ]),
  p(
    `If ${code('TaskCreate')} is available, track the phases as tasks. Call ${code('TaskList')} first and reuse a task only when its subject equals a resolved step or phase exactly; leave every other pending task alone. Create one task each for implement, verify, fix (only if verification fails) and review, and chain them with ${code('TaskUpdate')} ${code('addBlockedBy')}. Mark a task ${code('in_progress')} when its subagent starts and ${code('completed')} when it passes. Plan steps the implementer reports as remaining get their own pending tasks. Never set ${code('agentType')} and never call ${code('TaskExecute')}. Build the final summary from the ${code('<result>')} blocks, not from ${code('TaskList')}: finished tasks are cleared automatically.`,
  ),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(`Show: a one-line outcome, changes (one line per file), the verification result, review findings (blocking and should-fix only, and the count of nits), deviations from the plan, remaining steps (the open tasks, if any). Not the raw ${code('<result>')} blocks.
If verification passed and there are no blocking findings, end with: ${code('Commit? (/commit)')}`),
);
