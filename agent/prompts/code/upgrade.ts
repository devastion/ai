import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const upgradePrompt: Doc = doc(
  {
    description: 'Upgrade a dependency against its changelog, then verify',
    'argument-hint': '<package> [version]',
  },
  p(`<package>$1</package>
<version>\${2:-latest}</version>`),
  p(
    'If <package> is empty, ask me for the package and stop.\nThis command writes files, including the lockfile. Never publish. Never commit.',
  ),
  p(`Follow the ${code('dependency-upgrade')} skill: read the changelog between the versions, find the affected usages, make the upgrade, fix the breakages.
Then run the ${code('verifier')} subagent with the ${code('Agent')} tool (${code('subagent_type: "verifier"')}, ${code('run_in_background: false')}). If it returns ${code('<status>blocked</status>')}, show the reason and stop.`),
  p(
    'Show: a one-line outcome, from and to versions, the breaking changes and where they hit, the changes made, and the verification result.',
  ),
);
