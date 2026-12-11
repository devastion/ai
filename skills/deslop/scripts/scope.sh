#!/usr/bin/env bash
set -euo pipefail

default_branch() {
  local ref
  ref=$(git symbolic-ref -q --short refs/remotes/origin/HEAD 2>/dev/null || true)
  for ref in ${ref#origin/} main master $ref; do
    git rev-parse -q --verify "$ref" >/dev/null && { echo "$ref"; return; }
  done
}

base=${1:-}
if [[ -z $base ]]; then
  trunk=$(default_branch)
  head=$(git rev-parse HEAD)
  fork=''
  [[ -n $trunk ]] && fork=$(git merge-base HEAD "$trunk" 2>/dev/null || true)
  if [[ -n $fork && $fork != "$head" ]]; then
    base=$fork
    echo "scope: branch since its merge base with $trunk ($(git log -1 --format='%h %s' "$base")), plus uncommitted changes"
  else
    base=HEAD
    echo 'scope: uncommitted changes against HEAD'
  fi
else
  echo "scope: changes since $base ($(git log -1 --format='%h %s' "$base")), plus uncommitted changes"
fi

git diff --stat "$base" | tail -n 1

ranges() {
  awk '
    /^\+\+\+ / { file = substr($0, 7); next }
    /^@@ / {
      split($3, added, ",")
      start = substr(added[1], 2)
      count = (2 in added) ? added[2] : 1
      if (count > 0) list[file] = list[file] " " (count == 1 ? start : start "-" start + count - 1)
    }
    END { for (f in list) print f ":" list[f] }
  '
}

{
  git diff -U0 --no-color --diff-filter=AM "$base" | ranges
  git ls-files --others --exclude-standard | while IFS= read -r file; do
    lines=$(wc -l <"$file" | tr -d ' ')
    echo "$file: 1-$lines (untracked)"
  done
} | sort

deleted=$(git diff --name-only --diff-filter=D "$base")
[[ -n $deleted ]] && printf 'deleted: %s\n' $deleted
exit 0
