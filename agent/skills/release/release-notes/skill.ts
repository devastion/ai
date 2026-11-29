// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, item, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const releaseNotes: Doc = skillDoc({
  name: 'release-notes',
  description:
    'Builds a changelog and picks the next SemVer version from a commit range. Use when the user asks for release notes, a changelog entry, what changed since a tag, the next version number, or a breaking-change list.',
  title: 'Release notes',
  intro: [p('Turn a commit range into a Keep a Changelog entry and a justified SemVer bump.')],
  defaults: [
    ul([
      `Run ${code('python3 scripts/list-commits.py [RANGE]')} (resolve ${code('scripts/')} against this skill's directory). Without RANGE it uses ${code('<last-tag>..HEAD')}, or the full history when no tag exists.`,
      'If the user names a range or two refs, pass that range.',
      'The script output is a reading list with a provisional bump. It trusts commit prefixes, which can lie.',
    ]),
  ],
  workflow: [
    ol([
      `Run the script. It checks both ends of the range, groups non-merge commits by type and marks ${code('BREAKING')} and ${code('READ')} commits. Exit 1 means an empty range, exit 2 a bad ref.`,
      `Read the body of each ${code('READ')} commit with ${code('git show -s --format=full <sha>')}. Read its diff if the body does not explain it.`,
      'Drop noise: formatting, CI-only, test-only, internal refactors, dependency bumps with no user effect, reverts of changes inside the same range.',
      'Map each remaining change to one section: Added, Changed, Deprecated, Removed, Fixed, Security. Order sections in that sequence and omit empty ones.',
      "Write each entry as one line from the user's view. Say what changed for them, not which file moved. Add the PR or issue number if the commit has one.",
      item(
        'Pick the bump:',
        ul([
          'Any breaking change: major (minor while the version is below 1.0.0, if the project follows that practice).',
          'Else any Added or user-visible Changed: minor.',
          'Else: patch.',
        ]),
      ),
      `Put breaking changes first under a ${code('### Breaking')} line or the project's existing convention, each with the migration step.`,
      `Draft the entry for review. Only after explicit user approval, if ${code('CHANGELOG.md')} exists, insert the approved entry in its heading format; do not rewrite older entries.`,
    ]),
  ],
  validation: [
    ul([
      'Every commit in the range is either represented by an entry or on a noise list you can name.',
      'The chosen bump follows from the highest-impact entry. State that entry in the report.',
      `After an approved insertion, inspect ${code('git diff -- CHANGELOG.md')} and confirm only the approved entry changed.`,
    ]),
  ],
  gotchas: [
    ul([
      `Subject prefixes lie. A ${code('fix:')} that changes behavior callers rely on is breaking. A ${code('feat:')} hidden in a ${code('chore:')} is still Added.`,
      'Squash and merge commits hide the real changes in their body. Read the body.',
      'Do not copy commit subjects verbatim. They are written for developers.',
      'Do not create tags or push. Report the version and stop.',
      'Removing or renaming a CLI flag, config key, exported symbol, or environment variable is breaking even without a marker.',
      'Security fixes go under Security with no exploit detail beyond what the advisory allows.',
    ]),
  ],
});
