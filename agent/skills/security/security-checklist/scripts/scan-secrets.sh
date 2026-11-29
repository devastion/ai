#!/usr/bin/env bash
set -euo pipefail

readonly KEYWORDS='(secret|passw(or)?d|token|api[_-]?key|private[_-]?key|client[_-]?secret|access[_-]?key)'
readonly ASSIGNMENT="${KEYWORDS}[\"']?[[:space:]]*[:=][[:space:]]*[\"']?[^[:space:]\"'\$<{]{8,}"
readonly KEY_HEADER='-----BEGIN ([A-Z]+ )?PRIVATE KEY-----'

usage() {
  cat << EOF
Usage: ${0##*/} [REPO_DIR]

Look for committed secrets in a Git repository and print locations only,
never values. Runs gitleaks with --redact when it is installed. Otherwise
it falls back to keyword searches of the working tree and the history.
The fallback finds candidates: read each location before you rate it.

Exit codes: 0 no candidate, 1 candidates found, 2 usage error.
EOF
}

die() {
  printf '%s: %s\n' "${0##*/}" "$1" >&2
  exit 2
}

section() {
  printf '\n== %s ==\n' "$1"
}

scan_with_gitleaks() {
  section "gitleaks (working tree and history, redacted)"
  local status=0
  if gitleaks git --help > /dev/null 2>&1; then
    gitleaks git --redact --no-banner --exit-code 1 . || status=$?
  else
    gitleaks detect --redact --no-banner --exit-code 1 --source . || status=$?
  fi
  return "$status"
}

scan_tree() {
  local pattern=$1
  { git grep -n -I -i -E -o -e "$pattern" -- . ':(exclude)*.lock' ':(exclude)*lock.json' || true; } |
    awk -F: '/ENC\[/ { next } { match(tolower($3), /(secret|passw(or)?d|token|api[_-]?key|private[_-]?key|client[_-]?secret|access[_-]?key|begin)/)
      printf "%s:%s  keyword=%s\n", $1, $2, substr(tolower($3), RSTART, RLENGTH) }'
}

scan_history() {
  local pattern=$1
  git log --all -i -E -G "$pattern" --format='commit %h %ad' --date=short --name-only |
    awk 'NF { print }'
}

main() {
  if [[ ${1:-} == -h || ${1:-} == --help ]]; then
    usage
    exit 0
  fi
  [[ $# -le 1 ]] || {
    usage >&2
    exit 2
  }
  cd -- "${1:-.}" || die "cannot enter ${1:-.}"
  git rev-parse --is-inside-work-tree > /dev/null 2>&1 || die "not a Git work tree: $(pwd)"

  if command -v gitleaks > /dev/null 2>&1; then
    if scan_with_gitleaks; then
      printf 'no leaks reported\n'
      exit 0
    fi
    exit 1
  fi

  printf 'gitleaks not found: using keyword fallback (candidates only, more false positives)\n'
  local found=0 output

  section "working tree: keyword assignments with a value of 8+ characters"
  output=$(scan_tree "$ASSIGNMENT")
  [[ -z $output ]] || {
    printf '%s\n' "$output"
    found=1
  }

  section "working tree: private key headers"
  output=$(scan_tree "$KEY_HEADER")
  [[ -z $output ]] || {
    printf '%s\n' "$output"
    found=1
  }

  section "history: commits whose diff adds or removes such lines (files listed)"
  output=$(scan_history "$ASSIGNMENT|$KEY_HEADER")
  [[ -z $output ]] || {
    printf '%s\n' "$output"
    found=1
  }

  section "tracked files that usually hold secrets"
  output=$(git ls-files -- '*.env' '.env*' '*.pem' '*.key' '*.p12' '*.pfx' 'id_rsa*' 'id_ed25519*' '*.tfstate' |
    grep -v -E '\.(example|sample|template)$' || true)
  [[ -z $output ]] || {
    printf '%s\n' "$output"
    found=1
  }

  [[ $found -eq 1 ]] || printf '\nno candidate found\n'
  exit "$found"
}

main "$@"
