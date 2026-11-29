#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
echo a > a.txt; git add .; c -m "feat: add init command"
echo b > b.txt; git add .; c -m "feat: add sync command (#4)"
echo c > c.txt; git add .; c -m "fix: sync crashed on empty folders (#7)"
echo d > d.txt; git add .; c -m "feat: add dry-run mode (#9)"
git rm -q d.txt; c -m "Revert \"feat: add dry-run mode (#9)\""
echo e > e.txt; git add .; c -m "ci: cache dependencies"
