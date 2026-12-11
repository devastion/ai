#!/usr/bin/env bash
# Scans the lines a diff adds for likely secrets and prints file:line and the
# kind of secret, never the value. Exits 1 when it finds one.
# Usage: scan-secrets.sh [git diff arguments]   (default: --cached)
set -euo pipefail

patterns=(
  'AWS access key|AKIA[0-9A-Z]{16}'
  'private key|-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'GitHub token|(ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,}'
  'Slack token|xox[abprs]-[A-Za-z0-9-]{10,}'
  'API key (sk-)|sk-[A-Za-z0-9_-]{20,}'
  'Google API key|AIza[0-9A-Za-z_-]{35}'
  'credential assignment|(password|passwd|secret|token|api[_-]?key)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'[:space:]]{8,}'
)

[[ $# -eq 0 ]] && set -- --cached

# Emit file:line:text for every added line.
added=$(git diff --no-color --unified=0 "$@" | awk '
  /^\+\+\+ / { file = substr($0, 7); next }
  /^@@ / { split($3, a, ","); line = substr(a[1], 2) + 0; next }
  /^\+/ { print file ":" line ":" substr($0, 2); line++ }
')

found=0
for entry in "${patterns[@]}"; do
  kind=${entry%%|*}
  regex=${entry#*|}
  while IFS= read -r hit; do
    [[ -z $hit ]] && continue
    printf '%s: possible %s\n' "$(cut -d: -f1-2 <<<"$hit")" "$kind"
    found=1
  done < <(grep -iE -- "^[^:]*:[0-9]+:.*($regex)" <<<"$added" || true)
done

exit "$found"
