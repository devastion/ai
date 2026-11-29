#!/usr/bin/env bash
set -euo pipefail

tmp=
readonly DEFAULT_PATTERN='error|fatal|panic|exception|traceback|fail(ed|ure)?|denied|timed? ?out|exit code [1-9]'

usage() {
  cat <<EOF
Usage: ${0##*/} [-p REGEX] [-C LINES] [-n TOP] FILE

Print a bounded first-pass summary of a log, never the whole file:
size and time span, the first match with context, and the most repeated
matching lines with numbers normalized. Reads .gz files with gzip -dc.
Masks values after password, secret, token, key and authorization.

  -p REGEX  extended regex, case-insensitive (default: $DEFAULT_PATTERN)
  -C LINES  context lines around the first match (default: 10)
  -n TOP    number of repeated signatures to show (default: 10)

Exit codes: 0 match found, 1 no match, 2 usage, read, or regex error.
EOF
}

die() {
  printf '%s: %s\n' "${0##*/}" "$1" >&2
  exit 2
}

read_log() {
  case $1 in
  *.gz) gzip -dc -- "$1" ;;
  *) cat -- "$1" ;;
  esac
}

redact() {
  sed -E 's/((password|passwd|secret|token|api[_-]?key|authorization|bearer)["'\'']?[[:space:]]*[:=]?[[:space:]]*["'\'']?)[^[:space:]"'\'',;&]+/\1***/Ig'
}

section() {
  printf '\n== %s ==\n' "$1"
}

main() {
  local pattern=$DEFAULT_PATTERN context=10 top=10 option
  if [[ ${1:-} == --help ]]; then
    usage
    exit 0
  fi
  while getopts ':p:C:n:h' option; do
    case $option in
    p) pattern=$OPTARG ;;
    C) context=$OPTARG ;;
    n) top=$OPTARG ;;
    h)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
    esac
  done
  shift $((OPTIND - 1))
  [[ $# -eq 1 ]] || {
    usage >&2
    exit 2
  }
  [[ $context =~ ^[0-9]+$ && $top =~ ^[0-9]+$ ]] || die "-C and -n take whole numbers"

  local file=$1
  [[ -r $file ]] || die "cannot read log file: $file"

  tmp=$(mktemp)
  trap 'rm -f "$tmp"' EXIT
  read_log "$file" >"$tmp" || die "cannot decompress: $file"

  local total matches grep_status
  total=$(wc -l <"$tmp" | tr -d ' ')
  if matches=$(grep -c -i -E -e "$pattern" "$tmp"); then
    :
  else
    grep_status=$?
    [[ $grep_status -eq 1 ]] || die "grep failed (invalid pattern or read error)"
  fi

  section "size"
  printf '%s: %s lines, %s matching /%s/i\n' "$file" "$total" "$matches" "$pattern"

  section "first 3 lines (format, timezone, start)"
  sed -n 1,3p "$tmp" | cut -c1-300 | redact
  section "last 3 lines (end)"
  tail -n 3 "$tmp" | cut -c1-300 | redact

  if [[ $matches -eq 0 ]]; then
    section "result"
    printf 'no line matches the pattern\n'
    exit 1
  fi

  local first
  first=$(grep -n -m 1 -i -E -e "$pattern" "$tmp" | cut -d: -f1)
  local start=$((first > context ? first - context : 1))
  local end=$((first + context))

  section "first match at line $first (context $start-$end, '>' marks it)"
  awk -v start="$start" -v end="$end" -v hit="$first" \
    'NR >= start && NR <= end { printf "%s%6d  %s\n", (NR == hit ? ">" : " "), NR, substr($0, 1, 300) } NR > end { exit }' \
    "$tmp" | redact

  section "top $top repeated signatures (count, first line)"
  grep -n -i -E -e "$pattern" "$tmp" |
    awk -F: '{
      line = $1
      text = substr($0, length($1) + 2)
      signature = tolower(text)
      gsub(/0x[0-9a-f]+/, "HEX", signature)
      gsub(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, "UUID", signature)
      gsub(/[0-9]+/, "N", signature)
      if (!(signature in count)) { first[signature] = line; sample[signature] = substr(text, 1, 200) }
      count[signature]++
    }
    END { for (s in count) printf "%7d  line %-7d %s\n", count[s], first[s], sample[s] }' |
    sort -k1,1nr -k3,3n | sed -n "1,${top}p" | redact
}

main "$@"
