import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const scriptPrompt: Doc = doc(
  {
    description: 'Write or fix a shell script or Makefile in the right dialect',
    'argument-hint': '<description> [dialect: sh|bash|zsh|make]',
  },
  p('<task>$@</task>'),
  p(
    'If <task> is empty, ask me for the task and stop.\nNever run a script that deletes, deploys or uses the network without a dry-run flag.',
  ),
  ol([
    `Run the ${code('shell-scripter')} subagent with the ${code('Agent')} tool (${code('subagent_type: "shell-scripter"')}, ${code('run_in_background: false')}) with the task. If I named no dialect, pass that it must infer one.`,
    `If it returns ${code('<status>blocked</status>')}, show the reason and stop.`,
  ]),
  p(
    'Show: a one-line outcome, the files written, the dialect, the shellcheck and dry-run results, and the macOS or BSD differences.',
  ),
);
