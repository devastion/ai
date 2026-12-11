#!/usr/bin/env bash
# Checks the fork's `brand` branch against its base (the Pi-Bolt tag vendor/pi-bolt is at): whitespace errors, the diff
# stat, a Fork-Patch trailer on every commit, and trailer ids matching the docs/fork-patches.md headings both ways.
# Usage: .agents/skills/fork-patch/scripts/check.sh
set -euo pipefail

usage() { echo "usage: .agents/skills/fork-patch/scripts/check.sh" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") ;;
*) usage; exit 2 ;;
esac

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
DOC="$ROOT/docs/fork-patches.md"
BASE="$(git -C "$ROOT/vendor/pi-bolt" describe --tags --exact-match)"
FAILED=0

echo "==> base $BASE..brand"
if git -C "$PI" diff --check "$BASE" brand; then echo "ok   no whitespace errors"; else echo "FAIL whitespace errors above"; FAILED=1; fi
git -C "$PI" diff --stat "$BASE" brand | tail -n 1

missing="$(git -C "$PI" log --format='%h%x09%s%x09%(trailers:key=Fork-Patch,valueonly,separator=%x2C)' "$BASE..brand" | awk -F'\t' '$3 == ""')"
if [[ -z "$missing" ]]; then echo "ok   every commit has a Fork-Patch trailer"; else printf 'FAIL commits without a Fork-Patch trailer:\n%s\n' "$missing"; FAILED=1; fi

trailers="$(git -C "$PI" log --format='%(trailers:key=Fork-Patch,valueonly)' "$BASE..brand" | sed '/^$/d' | sort -u)"
headings="$(sed -n 's/^## \([a-z0-9-]*\)$/\1/p' "$DOC" | sort -u)"
no_heading="$(comm -23 <(echo "$trailers") <(echo "$headings"))"
no_commit="$(comm -13 <(echo "$trailers") <(echo "$headings"))"
if [[ -z "$no_heading" ]]; then echo "ok   every trailer id has a heading"; else printf 'FAIL ids without a heading in docs/fork-patches.md:\n%s\n' "$no_heading"; FAILED=1; fi
if [[ -z "$no_commit" ]]; then echo "ok   every heading has a commit"; else printf 'FAIL headings without a commit:\n%s\n' "$no_commit"; FAILED=1; fi
exit "$FAILED"
