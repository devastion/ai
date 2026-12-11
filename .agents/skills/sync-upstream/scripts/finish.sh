#!/usr/bin/env bash
# After the brand branch is rebased onto a Pi-Bolt tag: checks vendor/pi-bolt out at that tag, pins the extensions' Pi
# and typebox peer dependencies and the typebox catalog entry to the fork's versions (scripts/bump-pi-version.ts), runs
# the full build-and-verify, refreshes the SHAs in docs/fork-patches.md (refresh-shas.sh), runs the fork-patch check
# and adds the sync's row to references/version-matrix.md.
# Usage: .agents/skills/sync-upstream/scripts/finish.sh <bolt-tag>     e.g. bolt-v1.4.2
set -euo pipefail

usage() { echo "usage: .agents/skills/sync-upstream/scripts/finish.sh <bolt-tag>" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") usage; exit 2 ;;
esac
[[ $# -eq 1 ]] || { usage; exit 2; }
TAG="$1"
[[ "$TAG" =~ ^bolt-v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "error: expected a Pi-Bolt tag like bolt-v1.4.2, got $TAG" >&2; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
BOLT="$ROOT/vendor/pi-bolt"
SKILL="$ROOT/.agents/skills/sync-upstream"
MATRIX="$SKILL/references/version-matrix.md"

[[ ! -d "$(git -C "$PI" rev-parse --git-path rebase-merge)" && ! -d "$(git -C "$PI" rev-parse --git-path rebase-apply)" ]] ||
	{ echo "error: a rebase is in progress in vendor/pi: finish it first" >&2; exit 1; }
git -C "$PI" merge-base --is-ancestor "$TAG" brand 2>/dev/null ||
	{ echo "error: brand is not based on $TAG: run scripts/sync-upstream.sh $TAG first" >&2; exit 1; }

echo "==> vendor/pi-bolt at $TAG"
git -C "$BOLT" fetch -q origin tag "$TAG" --no-tags
git -C "$BOLT" checkout -q "$TAG"

PI_TAG="$(git -C "$BOLT" show "$TAG:sources.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).pi.tag))')"
VERSION="${PI_TAG#v}"
FORK_VERSION="$(node -p 'require(process.argv[1]).version' "$PI/packages/coding-agent/package.json")"
[[ "$VERSION" == "$FORK_VERSION" ]] || { echo "error: vendor/pi is Pi $FORK_VERSION, but $TAG pins $PI_TAG" >&2; exit 1; }

"$ROOT/scripts/bump-pi-version.ts" "$VERSION"
"$ROOT/.agents/skills/build-and-verify/scripts/run.sh"

echo "==> docs/fork-patches.md SHAs"
REFRESHED=0
"$SKILL/scripts/refresh-shas.sh" || REFRESHED=1
"$ROOT/.agents/skills/fork-patch/scripts/check.sh"

if grep -Eq "\| $TAG +\|" "$MATRIX"; then
	echo "==> version matrix already has $TAG"
else
	printf '| %s | %s | pi-%s | %s |\n' "$PI_TAG" "$TAG" "$VERSION" "$(date +%F)" >>"$MATRIX"
	(cd "$ROOT" && vp fmt "$MATRIX" >/dev/null)
	echo "==> version matrix: added $PI_TAG / $TAG"
fi

[[ "$REFRESHED" -eq 0 ]] || { echo "Edit the unmapped SHAs above in docs/fork-patches.md by hand." >&2; exit 1; }
echo "==> sync finished: commit in the monorepo (.agents/skills/fork-patch/references/submodule-commits.md). Nothing was pushed."
