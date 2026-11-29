import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const verifyPrompt: Doc = doc(
  {
    description:
      'Check the changes against the requirements: coverage, scope creep, acceptance criteria',
    'argument-hint': '<requirements, file or plan> [base]',
  },
  p(`<requirements>$1</requirements>
<base>\${2:-main}</base>`),
  p(`If <requirements> is empty, ask me for them and stop.
${code('plan')} means the last plan in this conversation. A file path (spec, issue) means read that file.
Don't modify files.`),
  p(`List each requirement and acceptance criterion. Check each against the diff of <base>...HEAD. Where a check exists, run the ${code('verifier')} subagent with the ${code('Agent')} tool (${code('subagent_type: "verifier"')}, ${code('run_in_background: false')}). If it returns ${code('<status>blocked</status>')}, show the reason and stop.
List the changes that no requirement asks for (scope creep).`),
  p(
    `Show: a one-line outcome, then a table of requirement, met / partly / not met, and evidence (${code('path:line')} or check result). Then the scope creep and the untestable requirements.`,
  ),
);
