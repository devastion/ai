#!/usr/bin/env bash
# Starts a fork patch: checks vendor/pi is on a clean `brand` and the id is new, appends the docs/fork-patches.md entry
# from templates/patch-entry.md, and prints the trailer for the commits.
# Usage: .agents/skills/fork-patch/scripts/start.sh <id> "<title>"     <id>: kebab-case, e.g. xdg-dirs
set -euo pipefail

usage() { echo 'usage: .agents/skills/fork-patch/scripts/start.sh <id> "<title>"' >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
esac
[[ $# -eq 2 && -n "$2" ]] || { usage; exit 2; }
ID="$1"
TITLE="$2"

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
DOC="$ROOT/docs/fork-patches.md"
TEMPLATE="$ROOT/.agents/skills/fork-patch/templates/patch-entry.md"
[[ "$ID" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "error: id must be kebab-case: $ID" >&2; exit 2; }
[[ "$(git -C "$PI" branch --show-current)" == brand ]] || { echo "error: vendor/pi is not on branch brand" >&2; exit 1; }
[[ -z "$(git -C "$PI" status --porcelain --untracked-files=no)" ]] || { echo "error: vendor/pi has uncommitted changes" >&2; exit 1; }
! grep -qx "## $ID" "$DOC" || { echo "error: $ID already has an entry in docs/fork-patches.md" >&2; exit 1; }
BASE="$(git -C "$ROOT/vendor/pi-bolt" describe --tags --exact-match)"
if git -C "$PI" log --format='%(trailers:key=Fork-Patch,valueonly)' "$BASE..brand" | grep -qx "$ID"; then
	echo "error: commits with Fork-Patch: $ID already exist" >&2
	exit 1
fi

TITLE_ESCAPED="$(printf '%s' "$TITLE" | sed 's/[|&\\]/\\&/g')"
{
	echo
	sed -e "s|{{id}}|$ID|g" -e "s|{{title}}|$TITLE_ESCAPED|g" -e "s|{{date}}|$(date +%F)|g" "$TEMPLATE"
} >>"$DOC"
echo "Added '## $ID' to docs/fork-patches.md: fill in the TODOs."
echo "End every commit message for this patch with the trailer:"
echo
echo "Fork-Patch: $ID"
