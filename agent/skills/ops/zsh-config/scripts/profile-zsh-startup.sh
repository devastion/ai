#!/usr/bin/env bash
# profile-zsh-startup.sh - profile interactive zsh startup without editing user files.
#
# Method: a temporary ZDOTDIR holds a shim .zshenv. The shim enables profiling, sets
# ZDOTDIR back to the real directory, and sources the real .zshenv. zsh then reads the
# real .zprofile and .zshrc. /etc/zshenv runs before the shim and is not traced.

set -eu

prog=${0##*/}

usage() {
  cat <<USAGE
usage: $prog [-l] [zprof|trace] [TOP]
  zprof  run zprof and print the function table (default TOP: 30)
  trace  run xtrace with timestamps and print the TOP slowest lines (default TOP: 25)
  -l     profile a login shell (macOS Terminal.app opens login shells)
  -h, --help  print this help
USAGE
}

die() {
  printf '%s: %s\n' "$prog" "$*" >&2
  exit 1
}

case ${1-} in
-h | --help)
  usage
  exit 0
  ;;
esac

login=()
if [[ ${1-} == -l ]]; then
  login=(-l)
  shift
fi
mode=${1:-trace}
case $mode in
zprof) top=${2:-30} ;;
trace) top=${2:-25} ;;
*)
  usage >&2
  exit 2
  ;;
esac
case $top in
'' | *[!0-9]*)
  printf '%s: TOP must be a number\n' "$prog" >&2
  exit 2
  ;;
esac

command -v zsh >/dev/null 2>&1 || die 'zsh not found'

for f in /etc/zshenv /etc/zsh/zshenv; do
  if [[ -r $f ]] && grep -q 'ZDOTDIR' "$f"; then
    printf '%s: warning: %s sets ZDOTDIR. The shim may be bypassed.\n' "$prog" "$f" >&2
  fi
done

tmp=$(mktemp -d "${TMPDIR:-/tmp}/zsh-profile.XXXXXX")
cleanup() { rm -rf -- "$tmp"; }
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Shim: values arrive through ZP_* environment variables. The heredoc is quoted,
# so this shell expands nothing in it.
cat >"$tmp/.zshenv" <<'SHIM'
if [[ $ZP_MODE == zprof ]]; then
  zmodload zsh/zprof
else
  PS4='+%D{%s.%6.} %N:%i> '
  exec 2>"$ZP_TRACE"
  setopt xtrace
fi
ZDOTDIR=$ZP_REAL
unset ZP_MODE ZP_REAL ZP_TRACE
[[ -r $ZDOTDIR/.zshenv ]] && source $ZDOTDIR/.zshenv
SHIM

real=${ZDOTDIR:-$HOME}

if [[ $mode == zprof ]]; then
  # zsh -i -c zprof reads the startup files, then runs zprof.
  ZDOTDIR=$tmp ZP_MODE=zprof ZP_REAL=$real \
    zsh -i ${login[@]+"${login[@]}"} -c zprof </dev/null | head -n "$top"
  exit 0
fi

trace=$tmp/trace
ZDOTDIR=$tmp ZP_MODE=trace ZP_REAL=$real ZP_TRACE=$trace \
  zsh -i ${login[@]+"${login[@]}"} -c exit </dev/null >/dev/null || true

if [[ ! -s $trace ]]; then
  die 'no trace written. Check the warnings above.'
fi

# Each traced line is charged with the time until the next traced line.
# Lines without a timestamp (multi-line strings) are skipped.
awk '/^\+[0-9]/ {
       sub(/^\++/, ""); ts = $1; $1 = ""
       if (seen) printf "%9.3f ms %s\n", (ts - prev) * 1000, line
       prev = ts; line = $0; seen = 1
     }' "$trace" | sort -rn | head -n "$top"

total=$(awk '/^\+[0-9]/ { sub(/^\++/, ""); if (!first) first = $1; last = $1 }
             END { if (first) printf "%.1f", (last - first) * 1000 }' "$trace")
printf '\ntraced span: %s ms (from the shim to the last traced line)\n' "${total:-0}"
