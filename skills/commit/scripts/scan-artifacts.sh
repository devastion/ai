#!/usr/bin/env bash
set -euo pipefail

max_bytes=1048576

patterns=(
  'debugger statement|^[[:space:]]*debugger;?[[:space:]]*$'
  'console call|console\.(log|debug|trace|dir)\('
  'focused test|(^|[^A-Za-z0-9_])((it|test|describe|context)\.only|fit|fdescribe)\('
  'Python debugger|(^|[^A-Za-z0-9_.])breakpoint\(\)|import i?pdb|i?pdb\.set_trace\(\)'
  'Ruby debugger|binding\.(pry|irb)|(^|[^A-Za-z0-9_])byebug([^A-Za-z0-9_]|$)'
  'Rust dbg! macro|dbg!\('
)

risky_files='(^|/)(\.env(\..*)?|id_(rsa|ed25519|ecdsa|dsa)|.*\.(pem|key|p12|pfx|jks|keystore|sqlite3?|log|orig|rej|swp)|\.DS_Store)$'
safe_env='(^|/)\.env\.(example|sample|template|dist)$'

[[ $# -eq 0 ]] && set -- --cached

found=0
report() { printf '%s: %s\n' "$1" "$2"; found=1; }

while IFS= read -r line; do
  [[ $line =~ ^([^:]+:[0-9]+):[[:space:]]*(.*)$ ]] && report "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
done < <(git diff --check "$@" || true)

added=$(git diff --no-color --unified=0 "$@" | awk '
  /^\+\+\+ / { file = substr($0, 7); next }
  /^@@ / { split($3, a, ","); line = substr(a[1], 2) + 0; next }
  /^\+/ { print file "\t" line "\t" substr($0, 2); line++ }
')

for entry in "${patterns[@]}"; do
  kind=${entry%%|*}
  while IFS= read -r hit; do
    [[ -n $hit ]] && report "$hit" "$kind"
  done < <(PATTERN=${entry#*|} awk -F '\t' '
    { content = substr($0, length($1) + length($2) + 3) }
    content ~ ENVIRON["PATTERN"] { print $1 ":" $2 }
  ' <<<"$added")
done

while IFS=$'\t' read -r added_lines _ file; do
  [[ $added_lines == - ]] && report "$file" 'binary file'
done < <(git diff --numstat --diff-filter=AM "$@")

while IFS= read -r file; do
  [[ -z $file ]] && continue
  if [[ $file =~ $risky_files && ! $file =~ $safe_env ]]; then
    report "$file" 'file usually kept out of version control'
  fi
  if [[ -f $file ]]; then
    size=$(wc -c <"$file" | tr -d ' ')
    (( size > max_bytes )) && report "$file" "large file ($size bytes)"
  fi
done < <(git diff --name-only --diff-filter=AM "$@")

exit "$found"
