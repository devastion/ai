import { code, doc, ol, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const nixPrompt: Doc = doc(
  {
    description: 'Write or change Nix code, then check it; diagnose a failure once',
    'argument-hint': '<task>',
  },
  p('<task>$@</task>'),
  p(
    'If <task> is empty, ask me for the task and stop.\nNever run a `switch` command or `nix profile install`.',
  ),
  ol([
    `Run the ${code('nix-builder')} subagent with the ${code('Agent')} tool (${code('subagent_type: "nix-builder"')}, ${code('run_in_background: false')}) with the task.`,
    `Run ${code('nix flake check --no-build')}.`,
    `On failure, run the ${code('nix-debugger')} subagent once with the error. Show its diagnosis and ask: ${code('Apply this fix?')} Approval step: on approval, run ${code('nix-builder')} with the fix, then repeat step 2 once.`,
  ]),
  p(
    `If any subagent returns ${code('<status>blocked</status>')}, show the reason and stop.\nShow: a one-line outcome, the files changed, the check result, and any hash or input that changed.`,
  ),
);
