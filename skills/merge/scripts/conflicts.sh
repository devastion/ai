#!/usr/bin/env bash
# Describes an operation stopped on conflicts: which operation, and for each
# conflicted file the commits on each side since their merge base.
set -euo pipefail

head_of() { git rev-parse -q --verify "$1" 2>/dev/null || true; }

theirs=''
if [[ -n $(head_of MERGE_HEAD) ]]; then
  operation=merge theirs=MERGE_HEAD
elif [[ -d $(git rev-parse --git-path rebase-merge) || -d $(git rev-parse --git-path rebase-apply) ]]; then
  operation=rebase theirs=REBASE_HEAD
elif [[ -n $(head_of CHERRY_PICK_HEAD) ]]; then
  operation=cherry-pick theirs=CHERRY_PICK_HEAD
elif [[ -n $(head_of REVERT_HEAD) ]]; then
  operation=revert theirs=REVERT_HEAD
elif [[ -n $(head_of 'stash@{0}') ]]; then
  operation='stash apply (assumed)' theirs='stash@{0}'
else
  operation=none
fi

files=$(git diff --name-only --diff-filter=U)
echo "operation: $operation"
if [[ -z $files ]]; then
  echo 'no conflicted files'
  exit 0
fi
[[ $operation == rebase ]] && echo 'in a rebase, HEAD is the branch being rebased onto and REBASE_HEAD the commit being replayed'

base=''
if [[ -n $theirs && -n $(head_of "$theirs") ]]; then
  base=$(git merge-base HEAD "$theirs" || true)
  echo "ours: HEAD ($(git log -1 --format='%h %s' HEAD))"
  echo "theirs: $theirs ($(git log -1 --format='%h %s' "$theirs"))"
fi

while IFS= read -r file; do
  echo
  echo "== $file"
  if [[ -n $base ]]; then
    echo '-- ours'
    git log --oneline "$base..HEAD" -- "$file"
    echo '-- theirs'
    git log --oneline "$base..$theirs" -- "$file"
  fi
done <<<"$files"
