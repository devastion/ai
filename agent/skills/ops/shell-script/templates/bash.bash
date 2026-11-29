#!/usr/bin/env bash
# NAME - one-line description.
#
# Target: bash 5.0 or later. Raise the version in main() before using newer features
# (for example 5 3 for ${ cmd; }).

set -Eeuo pipefail
shopt -s inherit_errexit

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

require_bash() {
  local major=$1 minor=$2
  if ((BASH_VERSINFO[0] < major || (\
    BASH_VERSINFO[0] == major && BASH_VERSINFO[1] < minor))); then
    die "needs bash ${major}.${minor} or later, found ${BASH_VERSION}"
  fi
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
    -v | --verbose) ((++verbose)) ;;
    -o | --output)
      (($# >= 2)) || die "$1 needs a value"
      output=$2
      shift
      ;;
    --output=*) output=${1#*=} ;;
    --)
      shift
      args+=("$@")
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
  require_bash 5 0
  trap on_err ERR
  trap cleanup EXIT

  parse_args "$@"
  ((${#args[@]})) || {
    usage >&2
    exit 2
  }

  tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/${PROG}.XXXXXX")

  local file lines
  local -a results=()
  for file in "${args[@]}"; do
    [[ -f $file ]] || die "not a file: $file"
    log "processing $file"
    lines=$(wc -l <"$file")
    results+=("$((lines))"$'\t'"$file")
  done

  if [[ -n $output ]]; then
    printf '%s\n' "${results[@]}" >"$output"
  else
    printf '%s\n' "${results[@]}"
  fi
}

main "$@"
