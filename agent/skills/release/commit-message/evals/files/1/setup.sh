#!/usr/bin/env bash
set -euo pipefail
git init -q
c() { git -c user.name=t -c user.email=t@t commit -q "$@"; }
mkdir -p src
cat >src/util.py <<'EOF'
def total(items):
    return sum(items)


def label(name):
    return name.strip()
EOF
printf '# Changelog\n\n## Unreleased\n\n## 1.0.0\n- Initial release\n' >CHANGELOG.md
git add . && c -m "feat: add total helper"
echo "# notes" >NOTES.md
git add NOTES.md && c -m "docs: add notes"
echo "x" >a.txt && git add a.txt && c -m "fix: add a"
git rm -q a.txt && c -m "chore: drop a"
cat >src/util.py <<'EOF'
def total(items):
    if not items:
        return 0
    return sum(items)


def label(name):
    return name.strip().title()
EOF
