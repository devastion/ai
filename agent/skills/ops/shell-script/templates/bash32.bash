#!/bin/bash
# NAME - one-line description.
#
# Target: bash 3.2 (macOS /bin/bash) and every later version.
# Not available: associative arrays, mapfile, ${v,,}, inherit_errexit, namerefs.

set -Eeuo pipefail

readonly PROG=${0##*/}

usage() {
  printf 'usage: %s [-h] [-v] [-o FILE] FILE...\n' "$PROG"
  printf '\nPrint the line count of each FILE.\n'
}

die() {
  printf '%s: %s\n' "$PROG" "$*" >&2
  exit 1
}

log() {
  ((verbose > 0)) || return 0
  printf '%s: %s\n' "$PROG" "$*" >&2
}

on_err() {
  local status=$?
  printf '%s: line %s: %s: exit %s\n' \
    "$PROG" "${BASH_LINENO[0]}" "$BASH_COMMAND" "$status" >&2
}

tmpdir=
cleanup() {
  [[ -n $tmpdir ]] && rm -rf -- "$tmpdir"
  return 0
}

verbose=0
output=
args=()

parse_args() {
  while (($#)); do
    case $1 in
    -h | --help)
      usage
      exit 0
      ;;
    -v | --verbose) verbose=$((verbose + 1)) ;;
    -o | --output)
      (($# >= 2)) || die "$1 needs a value"
      output=$2
      shift
      ;;
    --output=*) output=${1#*=} ;;
    # Empty "$@" with set -u fails in bash < 4.4, so guard the expansion.
    --)
      shift
      args+=(${@+"$@"})
      break
      ;;
    -*)
      usage >&2
      exit 2
      ;;
    *) args+=("$1") ;;
    esac
    shift
  done
}

main() {
  trap on_err ERR
  trap cleanup EXIT

  parse_args ${@+"$@"}
  ((${#args[@]})) || {
    usage >&2
    exit 2
  }

  # No inherit_errexit in bash 3.2: check command substitutions explicitly.
  tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/${PROG}.XXXXXX") || die 'cannot create temporary directory'

  local file lines
  local -a results=()
  for file in "${args[@]}"; do
    [[ -f $file ]] || die "not a file: $file"
    log "processing $file"
    lines=$(wc -l <"$file") || die "cannot read: $file"
    results+=("$((lines))"$'\t'"$file")
  done

  if [[ -n $output ]]; then
    printf '%s\n' "${results[@]}" >"$output"
  else
    printf '%s\n' "${results[@]}"
  fi
}

main ${@+"$@"}
