#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
echo 1 > f.txt; git add .; c -m "feat: initial release"
git tag v2.0.0
echo 2 > f.txt; git add .; c -m "Merge PR #31: misc improvements" -m "* Add --json output to the list command
* Rename env var APP_TOKEN to APP_API_TOKEN (old name no longer read)
* Fix path traversal when unpacking archives (reported privately, CVE pending)
* Bump lint config"
echo 3 > f.txt; git add .; c -m "docs: fix typo in README"
