#!/usr/bin/env bash
set -euo pipefail

subject_target=50
line_limit=72

usage() { echo 'usage: check-message.sh [--conventional] <message file>' >&2; exit 2; }

conventional=0
if [[ ${1:-} == --conventional ]]; then
  conventional=1
  shift
fi
(( $# == 1 )) || usage
[[ -f $1 ]] || { echo "no such file: $1" >&2; exit 2; }

status=0
error() { printf 'error: %s\n' "$1"; status=1; }
warn() { printf 'warning: %s\n' "$1"; }

lines=()
while IFS= read -r line || [[ -n $line ]]; do lines+=("$line"); done <"$1"

subject=${lines[0]:-}
if [[ -z ${subject//[[:space:]]/} ]]; then
  error 'subject line is empty'
  exit 1
fi
(( ${#subject} <= line_limit )) || error "subject is ${#subject} characters (limit $line_limit)"
(( ${#subject} <= subject_target || ${#subject} > line_limit )) || warn "subject is ${#subject} characters (aim for $subject_target)"
[[ $subject == *. ]] && error 'subject ends with a period'
[[ $subject =~ ^[[:space:]] || $subject =~ [[:space:]]$ ]] && error 'subject has leading or trailing whitespace'
if (( conventional )) && ! [[ $subject =~ ^[a-z]+(\([^\)]+\))?!?:\ [^[:space:]] ]]; then
  error "subject does not match 'type(scope): description'"
fi

if (( ${#lines[@]} > 1 )) && [[ -n ${lines[1]} ]]; then
  error 'line 2 must be blank to separate the subject from the body'
fi

for (( i = 0; i < ${#lines[@]}; i++ )); do
  line=${lines[i]}
  number=$((i + 1))
  if [[ $line =~ ^\<.*\>$ ]]; then
    error "line $number is an unfilled template placeholder"
    continue
  fi
  (( i == 0 )) && continue
  (( ${#line} <= line_limit )) && continue
  [[ $line == *://* || $line =~ ^[A-Za-z-]+:\  ]] && continue
  error "line $number is ${#line} characters (limit $line_limit)"
done

exit "$status"
