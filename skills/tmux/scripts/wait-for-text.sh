#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: wait-for-text.sh -S socket -t target -p pattern [-F] [-T seconds] [-i interval] [-l lines]" >&2
  exit 2
}

socket=""
target=""
pattern=""
grep_mode=-E
timeout=15
interval=0.5
lines=1000

while getopts ":S:t:p:FT:i:l:" opt; do
  case $opt in
    S) socket=$OPTARG ;;
    t) target=$OPTARG ;;
    p) pattern=$OPTARG ;;
    F) grep_mode=-F ;;
    T) timeout=$OPTARG ;;
    i) interval=$OPTARG ;;
    l) lines=$OPTARG ;;
    *) usage ;;
  esac
done

[[ -n $socket && -n $target && -n $pattern ]] || usage

deadline=$((SECONDS + timeout))
while :; do
  screen=$(tmux -S "$socket" capture-pane -p -J -t "$target" -S "-$lines")
  if grep -q "$grep_mode" -- "$pattern" <<<"$screen"; then
    exit 0
  fi
  if ((SECONDS >= deadline)); then
    printf '%s\n' "$screen" >&2
    exit 1
  fi
  sleep "$interval"
done
