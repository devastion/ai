#!/usr/bin/env bash
# Carries the old release's fork patch onto a newly installed Pi release (after scripts/bump-pi-version.ts): prepares the
# new release with `vp pm patch`, applies the old patch file with `patch -p1` (git apply skips paths inside this work
# tree), and lists every hunk that no longer fits (<file>.rej) for a hand edit.
# Usage: .agents/skills/sync-upstream/scripts/reapply-patch.sh <X.Y.Z>
set -euo pipefail

usage() { echo 'usage: .agents/skills/sync-upstream/scripts/reapply-patch.sh <X.Y.Z>' >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
esac
[[ $# -eq 1 && "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { usage; exit 2; }
VERSION="$1"

ROOT="$(git rev-parse --show-toplevel)"
PKG="@earendil-works/pi-coding-agent"
PREFIX="${PKG/\//__}@"
DIR="node_modules/.pnpm_patches/$PKG@$VERSION"

cd "$ROOT"
INSTALLED="$(node -p "require('./node_modules/$PKG/package.json').version")"
[[ "$INSTALLED" == "$VERSION" ]] || {
	echo "error: Pi $INSTALLED is installed, not $VERSION: run scripts/bump-pi-version.ts $VERSION first" >&2
	exit 1
}
OLD=()
for file in patches/"$PREFIX"*.patch; do
	[[ -e "$file" && "$file" != "patches/$PREFIX$VERSION.patch" ]] && OLD+=("$file")
done
[[ ${#OLD[@]} -eq 1 ]] || {
	echo "error: expected one old patch in patches/, found ${#OLD[@]}: ${OLD[*]:-none}" >&2
	exit 1
}

echo "==> preparing $PKG@$VERSION in $DIR"
vp pm patch "$PKG@$VERSION"
echo "==> applying ${OLD[0]}"
STATUS=0
(cd "$DIR" && patch -p1 --forward <"$ROOT/${OLD[0]}") || STATUS=$?

REJECTS="$(cd "$DIR" && find . -name '*.rej' | sort)"
if [[ -n "$REJECTS" ]]; then
	echo "==> hunks that no longer fit: make each change by hand in <file>, then delete <file>.rej (and any .orig):"
	echo "$REJECTS" | sed "s|^\./|    $DIR/|"
	exit 1
fi
[[ $STATUS -eq 0 ]] || { echo "error: patch exited $STATUS" >&2; exit "$STATUS"; }
echo "==> applied cleanly: commit with vp pm patch-commit '$DIR'"
