#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
printf 'mytool v1\n' > mytool.py
printf '# Changelog\n\n## [1.2.0] - 2024-05-01\n### Added\n- Initial export command.\n' > CHANGELOG.md
git add .; c -m "feat: export command"
git tag v1.2.0
printf 'flag --verbose\nflag --legacy-output\n' > flags.txt
git add .; c -m "chore: add progress bar to long exports"
printf 'flag --verbose\n' > flags.txt
git add .; c -m "fix: tidy output options" -m "Removes the --legacy-output flag; scripts using it will now error."
printf 'pretty\n' > fmt.txt
git add .; c -m "style: reformat"
printf 'test\n' > t.txt
git add .; c -m "test: add export tests"
