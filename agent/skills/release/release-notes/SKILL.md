---
name: release-notes
description: Builds a changelog and picks the next SemVer version from a commit range. Use when the user asks for release notes, a changelog entry, what changed since a tag, the next version number, or a breaking-change list.
---

# Release notes

Turn a commit range into a Keep a Changelog entry and a justified SemVer bump.

## Defaults

- Run `python3 scripts/list-commits.py [RANGE]` (resolve `scripts/` against this skill's directory). Without RANGE it uses `<last-tag>..HEAD`, or the full history when no tag exists.
- If the user names a range or two refs, pass that range.
- The script output is a reading list with a provisional bump. It trusts commit prefixes, which can lie.

## Workflow

1. Run the script. It checks both ends of the range, groups non-merge commits by type and marks `BREAKING` and `READ` commits. Exit 1 means an empty range, exit 2 a bad ref.
2. Read the body of each `READ` commit with `git show --stat <sha>`. Read its diff if the body does not explain it.
3. Drop noise: formatting, CI-only, test-only, internal refactors, dependency bumps with no user effect, reverts of changes inside the same range.
4. Map each remaining change to one section: Added, Changed, Deprecated, Removed, Fixed, Security. Order sections in that sequence and omit empty ones.
5. Write each entry as one line from the user's view. Say what changed for them, not which file moved. Add the PR or issue number if the commit has one.
6. Pick the bump:
   - Any breaking change: major (minor while the version is below 1.0.0, if the project follows that practice).
   - Else any Added or user-visible Changed: minor.
   - Else: patch.
7. Put breaking changes first under a `### Breaking` line or the project's existing convention, each with the migration step.
8. If `CHANGELOG.md` exists, match its heading format and insert the entry. Do not rewrite older entries.

## Validation

- Every commit in the range is either represented by an entry or on a noise list you can name.
- The chosen bump follows from the highest-impact entry. State that entry in the report.
- Run `git diff --stat` on `CHANGELOG.md`. Only the new entry changed.

## Gotchas

- Subject prefixes lie. A `fix:` that changes behavior callers rely on is breaking. A `feat:` hidden in a `chore:` is still Added.
- Squash and merge commits hide the real changes in their body. Read the body.
- Do not copy commit subjects verbatim. They are written for developers.
- Do not create tags or push. Report the version and stop.
- Removing or renaming a CLI flag, config key, exported symbol, or environment variable is breaking even without a marker.
- Security fixes go under Security with no exploit detail beyond what the advisory allows.
