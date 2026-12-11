#!/usr/bin/env bash
# Starts a fork patch: appends the patches/README.md entry for a new id (templates/patch-entry.md), then prepares Pi for
# editing with `vp pm patch`, which applies the current patch, and prints the folder to edit.
# Usage: .agents/skills/fork-patch/scripts/start.sh <id>     <id>: kebab-case, e.g. xdg-dirs; an existing id edits it
set -euo pipefail

usage() { echo 'usage: .agents/skills/fork-patch/scripts/start.sh <id>' >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
esac
[[ $# -eq 1 && -n "$1" ]] || { usage; exit 2; }
ID="$1"
[[ "$ID" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "error: id must be kebab-case: $ID" >&2; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
DOC="$ROOT/apps/docs/development/fork-patches.md"
TEMPLATE="$ROOT/.agents/skills/fork-patch/templates/patch-entry.md"
PKG="@earendil-works/pi-coding-agent"
VERSION="$(node -p "require('$ROOT/node_modules/$PKG/package.json').version")"
PATCH="${PKG/\//__}@$VERSION.patch"

if grep -qx "## $ID" "$DOC"; then
	echo "==> editing $ID (apps/docs/development/fork-patches.md has its entry)"
else
	{
		echo
		sed -e "s|{{id}}|$ID|g" -e "s|{{patch}}|$PATCH|g" "$TEMPLATE"
	} >>"$DOC"
	echo "==> added '## $ID' to apps/docs/development/fork-patches.md: fill in the TODOs"
fi

cd "$ROOT"
vp pm patch "$PKG@$VERSION"
