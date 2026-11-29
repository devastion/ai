import { p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const STEPS: readonly string[] = [
  '1. Record current and target versions. Run the checks on the clean tree first, so you know the baseline.',
  '2. Read the changelog for every version between current and target, not just the latest.',
  '3. List breaking changes, deprecations, and peer or runtime requirement changes.',
  '4. Search the project for each affected API with exact identifiers. Note the call sites.',
  '5. Upgrade this one package with the package manager.',
  '6. Fix call sites and configuration for the breaking changes.',
  '7. Run the checks. Fix failures and run again.',
  '8. Report the result, then move to the next package.',
];

export const dependencyUpgrade: Doc = skillDoc({
  name: 'dependency-upgrade',
  description:
    'Upgrades dependencies one package at a time with changelog review and checks after each step. Use when the user asks to upgrade, bump, update, or migrate a package or library, or to fix outdated or vulnerable dependencies.',
  title: 'Dependency upgrade',
  intro: [
    p(
      'Move each dependency to a newer version without breaking the project, with evidence from its changelog and the project checks.',
    ),
  ],
  defaults: [
    ul([
      "Use the project's own package manager and its upgrade command. Detect it from the lockfile.",
      "Use the project's existing check command (test, typecheck, lint, build). Find it in the task runner or manifest scripts.",
      'If the changelog is not in the repo or registry page, read the release notes on the source host.',
    ]),
  ],
  workflow: [
    // The source has no blank line between the lead-in and the list, so both live in one paragraph.
    p(['Copy this checklist per package:', ...STEPS.map((step) => `- [ ] ${step}`)].join('\n')),
    p(
      'When several packages must move together (a framework and its plugins, shared peer ranges), treat them as one step.',
    ),
  ],
  validation: [
    ul([
      'Proceed to the next package only when the checks pass and match or beat the baseline.',
      'If a check was already failing at baseline, say so and compare against it. Do not fix unrelated failures.',
      'After the final package, run the full check suite once.',
    ]),
  ],
  gotchas: [
    ul([
      'Never edit the lockfile by hand. Change it only through the package manager command.',
      'Ask before adding a new dependency, including a replacement for a dropped one. State its purpose, license, maintenance, and size.',
      'Do not batch-upgrade everything in one command. A failure then has no single cause.',
      'Skipping major versions skips their migration notes. Read each one.',
      "A transitive-only vulnerability is fixed with the manager's override or resolution feature or by upgrading the parent. Do not add the transitive package as a direct dependency.",
      'Do not loosen version ranges, silence deprecation warnings, or delete failing tests to get green.',
      'Changelogs omit behavior changes. When checks pass but a changelog mentions defaults, serialization, or runtime support, verify those by hand.',
      'Pin exactly where the project pins. Match its range style.',
    ]),
  ],
});
