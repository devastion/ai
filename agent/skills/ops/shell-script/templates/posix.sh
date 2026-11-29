#!/bin/sh
# NAME - one-line description.
#
# Target: POSIX sh (dash, BusyBox ash, bash in POSIX mode).
# Assumption: none of the code below needs `local`.

set -eu
# pipefail is POSIX.1-2024. Enable it only where the shell supports it.
# shellcheck disable=SC3040
(set -o pipefail) 2>/dev/null && set -o pipefail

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
  [ "$verbose" -gt 0 ] || return 0
  printf '%s: %s\n' "$PROG" "$*" >&2
}

cleanup() {
  [ -n "${tmpdir-}" ] && rm -rf -- "$tmpdir"
  return 0
}

main() {
  verbose=0
  output=
  while getopts 'hvo:' opt; do
    case $opt in
    h)
      usage
      exit 0
      ;;
    v) verbose=$((verbose + 1)) ;;
    o) output=$OPTARG ;;
    *)
      usage >&2
      exit 2
      ;;
    esac
  done
  shift $((OPTIND - 1))
  [ "$#" -gt 0 ] || {
    usage >&2
    exit 2
  }

  tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/$PROG.XXXXXX") || die 'cannot create temporary directory'
  trap cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM

  result=$tmpdir/result
  : >"$result"
  for file in "$@"; do
    [ -f "$file" ] || die "not a file: $file"
    log "processing $file"
    lines=$(wc -l <"$file") || die "cannot read: $file"
    printf '%s\t%s\n' "$((lines + 0))" "$file" >>"$result"
  done

  if [ -n "$output" ]; then
    cp -- "$result" "$output" || die "cannot write: $output"
  else
    cat -- "$result"
  fi
}

main "$@"
