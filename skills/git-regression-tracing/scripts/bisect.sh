#!/usr/bin/env bash
set -euo pipefail

if (($# < 3)); then
  echo 'usage: bisect.sh <good-ref> <bad-ref> <probe> [args...]' >&2
  echo 'probe: exit 0 good, 125 cannot test, other 1-127 bad; runs at the root of each tested checkout,' >&2
  echo 'where untracked files from earlier steps (build output) stay unless the probe cleans them' >&2
  exit 2
fi

good=$(git rev-parse --verify "$1^{commit}")
bad=$(git rev-parse --verify "$2^{commit}")
git merge-base --is-ancestor "$good" "$bad" || { echo "$1 is not an ancestor of $2" >&2; exit 1; }
shift 2

top=$(git rev-parse --show-toplevel)
tree=$(mktemp -d "${TMPDIR:-/tmp}/bisect.XXXXXX")
log=$tree.log
cleanup() {
  cd "$top"
  git -C "$tree" bisect reset >/dev/null 2>&1 || true
  git worktree remove --force "$tree" >/dev/null 2>&1 || rm -rf "$tree"
  git worktree prune
  rm -f "$log"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP PIPE

git worktree add --quiet --detach "$tree" "$bad"
echo "bisecting $(git rev-list --count "$good..$bad") commits between ${good:0:12} and ${bad:0:12} in a temporary worktree"

cd "$tree"
probe_at() {
  git checkout --quiet --detach "$1"
  local status=0
  "${probe[@]}" >"$log" 2>&1 || status=$?
  echo "$status"
}
probe=("$@")
if [[ $(probe_at "$bad") == 0 ]]; then
  echo "the probe passes at ${bad:0:12}: it does not reproduce the failure; last output:"
  tail -n 20 "$log"
  exit 1
fi
status=$(probe_at "$good")
if [[ $status != 0 ]]; then
  echo "the probe fails at ${good:0:12} (exit $status): pick an older good commit or fix the probe; last output:"
  tail -n 20 "$log"
  exit 1
fi

git bisect start "$bad" "$good" >/dev/null
found="is the first '?bad'? commit"
status=0
if git bisect run "$@" >"$log" 2>&1 && grep -Eq "$found" "$log"; then
  awk -v found="$found" '$0 ~ found { on = 1 } on && !/^bisect found first/' "$log"
else
  echo 'bisect did not finish; last output:'
  tail -n 40 "$log"
  status=1
fi
echo '== steps (good/bad/skip per commit)'
git bisect log | grep '^# \(good\|bad\|skip\)'
exit "$status"
