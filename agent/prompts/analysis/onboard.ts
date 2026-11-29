import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const onboardPrompt: Doc = doc(
  {
    description: 'Map an unfamiliar repo: layout, commands, conventions, and a proposed AGENTS.md',
    'argument-hint': '[path]',
  },
  p(`<path>\${1:-.}</path>`),
  p("Don't modify files. Never write `AGENTS.md` yourself. Propose it for me to apply."),
  p(`Run the ${code('scout')} subagent with the ${code('Agent')} tool (${code('subagent_type: "scout"')}, ${code('run_in_background: false')}) for the layout. If it returns ${code('<status>blocked</status>')}, show the reason and stop.
Then read ${code('README')}, ${code('package.json')} or ${code('pyproject.toml')}, the CI config and the ${code('Makefile')}. Find the build, test, lint and run commands. Confirm each command in a config file. Never guess one.`),
  p(`Show: a one-line outcome, then what the project does, the layout (top-level directories, one line each), the commands, the conventions and the risks.
Then show a proposed ${code('AGENTS.md')}, or a diff against the existing one, for me to apply.`),
);
