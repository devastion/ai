#!/usr/bin/env bash
# rotate.bash - keep the newest N files matching a pattern, delete the rest.
set -euo pipefail

dir=${1:?usage: rotate.bash DIR [KEEP]}
keep=${2:-3}

mapfile -t files < <(find "$dir" -maxdepth 1 -type f -name '*.log' -print | sort -r)

if [[ ${#files[@]} -le $keep ]]; then
  echo "nothing to delete"
  exit 0
fi

for f in "${files[@]:$keep}"; do
  echo "deleting $f"
  rm -- "$f"
done
