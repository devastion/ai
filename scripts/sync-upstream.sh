#!/usr/bin/env bash
# Rebases the fork's `brand` branch (vendor/pi) onto a new Pi-Bolt release tag. `brand` is based on Pi-Bolt's tree
# (Pi plus Pi-Bolt's patches), the same tag vendor/pi-bolt is checked out at. Never pushes.
# Usage: scripts/sync-upstream.sh <bolt-tag>     e.g. bolt-v1.4.2 (.agents/skills/sync-upstream/scripts/preflight.sh
#        <pi-tag> prints the Pi-Bolt tag that pins a Pi release)
set -euo pipefail

usage() { echo "usage: scripts/sync-upstream.sh <bolt-tag>" >&2; }
case "${1:-}" in
  -h | --help)
    usage
    exit 0
    ;;
  "")
    usage
    exit 2
    ;;
esac
[[ $# -eq 1 ]] || {
  usage
  exit 2
}
TAG="$1"
[[ "$TAG" =~ ^bolt-v[0-9]+\.[0-9]+\.[0-9]+$ ]] || {
  echo "error: expected a Pi-Bolt tag like bolt-v1.4.2, got $TAG" >&2
  exit 2
}

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
OLD="$(git -C "$ROOT/vendor/pi-bolt" describe --tags --exact-match)"

[[ "$(git -C "$PI" branch --show-current)" == brand ]] || {
  echo "error: vendor/pi is not on branch brand" >&2
  exit 1
}
[[ -z "$(git -C "$PI" status --porcelain --untracked-files=no)" ]] || {
  echo "error: vendor/pi has uncommitted changes" >&2
  exit 1
}

# The `upstream` remote is Pi-Bolt (the base of brand); add it in a fresh clone.
if ! git -C "$PI" remote get-url upstream > /dev/null 2>&1; then
  git -C "$PI" remote add upstream "$(git -C "$ROOT" config -f .gitmodules submodule.vendor/pi-bolt.url)"
fi
git -C "$PI" fetch upstream tag "$TAG" --no-tags
git -C "$PI" fetch upstream tag "$OLD" --no-tags

echo "==> rebasing brand from $OLD onto $TAG"
if ! git -C "$PI" rebase --onto "$TAG" "$OLD" brand; then
  echo "Rebase stopped on a conflict. Resolve it in vendor/pi (see \"Expected conflicts on rebase\" in docs/fork-patches.md)," >&2
  echo "then: git -C vendor/pi add <files> && git -C vendor/pi rebase --continue" >&2
  echo "and:  .agents/skills/sync-upstream/scripts/finish.sh $TAG" >&2
  exit 1
fi

cat << NEXT
==> brand is now based on $TAG. Next: .agents/skills/sync-upstream/scripts/finish.sh $TAG
Nothing was pushed.
NEXT
