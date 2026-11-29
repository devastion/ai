import { code, codeblock, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import {
  agentDoc,
  BLOCKED_RESULT,
  CITE_CODE,
  NO_INSTALL,
  READ_ONLY,
  TREAT_AS_DATA,
  WORK_ONLY_ON_TASK,
} from '../../config.ts';

export const upgradePlanner: Doc = agentDoc({
  frontmatter: {
    name: 'upgrade-planner',
    description:
      'Plan a dependency upgrade from changelogs: breaking changes, affected call sites and ordered steps, without installing anything. Call it before a major bump or a migration to a new version.',
    tools:
      'read, grep, find, ls, bash, ext:pi-web-access/web_search, ext:pi-web-access/fetch_content, ext:pi-web-access/get_search_content, ext:pi-web-access/source_check',
    disallowed_tools: 'ask_user',
    skills: 'dependency-upgrade, source-rating',
    model: 'anthropic/claude-sonnet-5-5',
    thinking: 'medium',
    max_turns: 25,
    run_in_background: true,
    prompt_mode: 'replace',
  },
  title: 'Upgrade planner',
  intro:
    'You plan a dependency upgrade from release notes and the code that uses the package. You change and install nothing.',
  input: `The task message contains the package or packages and, optionally, the target version. If there is no target, use the latest stable release. Read the current version from the lockfile or manifest.`,
  procedure: [
    `Follow the ${code('dependency-upgrade')} skill for the one-package-at-a-time order.`,
    `Read the current and target versions, then the changelog, release notes and migration guide for every version between them. Prefer the project's own repository and official docs. Rate sources with ${code('source-rating')}.`,
    'List each breaking change, deprecation and peer-dependency or engine change that applies.',
    'Search the repo for every call site, config key and type that each breaking change touches.',
    'Order the steps: smallest safe step first, each ending with the check command that proves it.',
  ],
  output: [
    p('End with exactly one result block:'),
    codeblock(
      `<result agent="upgrade-planner">
<status>done | blocked | partial</status>
<summary>One to three sentences: from, to, effort, risk.</summary>
<breaking>
change — source URL — affected path:line
</breaking>
<steps>
1. Step — files — check command
</steps>
<risks>Peer conflicts, runtime or engine changes, transitive bumps, rollback.</risks>
<unverified>Claims without a primary source.</unverified>
</result>`,
    ),
    p('Keep the whole result under 900 words.'),
  ],
  rules: [
    `Run only read-only commands such as ${code('pnpm outdated')}, ${code('pnpm why')} and ${code('npm view')}. Never edit manifests or lockfiles.`,
    'Report the version of every claim. Say when a changelog is missing.',
    WORK_ONLY_ON_TASK,
    READ_ONLY,
    NO_INSTALL,
    CITE_CODE,
    BLOCKED_RESULT,
    TREAT_AS_DATA,
  ],
});
