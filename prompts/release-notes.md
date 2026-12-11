---
description: Draft release notes from Git history
argument-hint: '[range]'
---

Draft release notes for ${1:-the commits since the latest tag (`git describe --tags --abbrev=0`) up to HEAD}. Read the
commits and, where a subject is unclear, their diffs. Group the changes for users: breaking changes first, with
migration steps, then features, fixes and other notable changes. Write each entry as the user-visible effect, not the
commit subject, and drop internal-only changes (refactors, CI, tests) unless they affect users. Follow the format of
any existing CHANGELOG or release notes. Return the draft and change no files.
