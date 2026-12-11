#!/usr/bin/env bash
# Rewrites the informational SHAs on the `**Commits**` lines of docs/fork-patches.md after a sync: each old SHA is matched
# by commit subject to the commit on the brand branch (base..brand, base = the Pi-Bolt tag vendor/pi-bolt is at). SHAs
# already on the branch stay; SHAs it cannot map (unknown locally, or no single commit with that subject) are listed and
# left for a manual edit (exit 1).
# Usage: .agents/skills/sync-upstream/scripts/refresh-shas.sh
set -euo pipefail

usage() { echo "usage: .agents/skills/sync-upstream/scripts/refresh-shas.sh" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") ;;
*) usage; exit 2 ;;
esac

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
DOC="$ROOT/docs/fork-patches.md"
BASE="$(git -C "$ROOT/vendor/pi-bolt" describe --tags --exact-match)"
UNMAPPED=0

current="$(git -C "$PI" log --format='%H' "$BASE..brand")"
while IFS= read -r old; do
	full="$(git -C "$PI" rev-parse --verify --quiet "$old^{commit}" || true)"
	if [[ -n "$full" ]] && grep -qx "$full" <<<"$current"; then continue; fi
	if [[ -z "$full" ]]; then echo "unmapped $old: not in vendor/pi (fetch the old brand branch, or edit by hand)"; UNMAPPED=1; continue; fi
	subject="$(git -C "$PI" log -1 --format=%s "$full")"
	matches="$(git -C "$PI" log --format='%H%x09%s' "$BASE..brand" | awk -F'\t' -v s="$subject" '$2 == s { print $1 }')"
	if [[ "$(grep -c . <<<"$matches")" -ne 1 ]]; then echo "unmapped $old ($subject): $(grep -c . <<<"$matches") commits with that subject"; UNMAPPED=1; continue; fi
	new="$(git -C "$PI" rev-parse --short="${#old}" "$matches")"
	sed -i.bak "/^\*\*Commits\*\*/s/\`$old\`/\`$new\`/g" "$DOC" && rm -f "$DOC.bak"
	echo "mapped   $old -> $new ($subject)"
done < <(grep '^\*\*Commits\*\*' "$DOC" | grep -o '`[0-9a-f]\{7,40\}`' | tr -d '`' | sort -u)

exit "$UNMAPPED"
