import { code, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const githubActions: Doc = skillDoc({
  name: 'github-actions',
  description:
    'Creates, edits and hardens GitHub Actions workflows and Dependabot configuration. Use for workflow permissions, action pinning, secrets, job dependencies, release gates or dependency-update configuration. For diagnosing a failing GitHub Actions run, use ci-investigator; for other CI systems, follow their project conventions.',
  title: 'GitHub Actions',
  intro: [
    p('Change workflows with least privilege and verify both syntax and the intended job graph.'),
  ],
  defaults: [
    ul([
      `Inspect ${code('.github/workflows/')} and existing project tooling before editing. Preserve unrelated jobs, gates and conventions.`,
      'Use tools already provided by the project. If actionlint or another validator is unavailable, report the gap; ask before installing tools or downloading executables.',
      'Do not trigger deployments, publish releases, push tags or modify remote configuration without explicit approval.',
    ]),
  ],
  workflow: [
    ol([
      '**Map.** Identify the event, trust boundary, job dependencies, runner, required checks, credentials and affected workflows. Treat pull request content and event fields as untrusted input.',
      '**Scope permissions.** Set the minimum GITHUB_TOKEN permissions at workflow or job level; grant write access only to the job that needs it. Limit secrets to the consuming step or action, and avoid printing them.',
      '**Pin dependencies.** Prefer full, verified commit SHAs for external actions and reusable workflows, with a version comment. Resolve the SHA from the intended upstream repository and tag; preserve same-repository local action paths and reusable workflow references without a ref. Do not silently upgrade action versions.',
      '**Protect inputs.** Pass untrusted context values through environment variables and quote shell expansions instead of interpolating expressions into scripts. Avoid privileged execution of untrusted pull request code, especially with pull_request_target or workflow_run. Treat artifacts and caches from untrusted runs as untrusted; rebuild executable inputs from a trusted ref before using them in privileged jobs.',
      '**Preserve behavior.** When moving or removing jobs, check needs, conditions, outputs, tool setup and required status checks. For release jobs, validate version derivation and guard against overwriting existing tags or artifacts without changing remote state.',
      '**Dependency updates.** When asked to configure Dependabot, identify the ecosystems and directories actually used, confirm supported options in current documentation, and choose schedules and grouping consistent with project policy.',
    ]),
  ],
  validation: [
    ul([
      `Run the project's workflow checks and ${code('actionlint')} when available against the changed workflows. Report missing tools and any validation not run.`,
      'Inspect event conditions, job dependencies, permission scopes, secret exposure and shell quoting after edits. Verify changed release or version logic with local tests or fixtures; do not claim a live release was tested.',
      'Report changes, checks and remaining risks. Flag any removed quality gate or required check explicitly.',
    ]),
  ],
});
