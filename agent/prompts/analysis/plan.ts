import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const planPrompt: Doc = doc(
  {
    description:
      'Plan a task without editing, with scout, planner and plan-critic, then stop for approval',
    'argument-hint': '<task>',
  },
  p('<task>$@</task>'),
  p(
    "If <task> is empty, ask me for the task and stop.\nDon't modify files. Never start implementing.",
  ),
  p(
    `Run each subagent with the ${code('Agent')} tool (${code('run_in_background: false')}), one after the other:`,
  ),
  ol([
    `${code('scout')} with the task.`,
    `${code('planner')} with the task and the ${code('scout')} result.`,
    `${code('plan-critic')} with the plan and the task.`,
  ]),
  p(`If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.
If the verdict is ${code('rethink')}, show why and stop.
If the verdict is ${code('proceed with changes')}, revise the plan yourself with the critic's changes.`),
  p(`Show: a one-line outcome, then the steps, risks, acceptance criteria, open questions and the critic's verdict, condensed. Not the raw ${code('<result>')} blocks.
If the ${code('submit_plan')} tool is available, call it with the plan instead of showing it, and stop.
Otherwise end with: ${code('Implement this plan? (/implement)')}`),
);
