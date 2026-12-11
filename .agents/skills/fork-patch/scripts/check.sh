#!/usr/bin/env bash
# Checks the fork patches: the install applies them (`vp install --frozen-lockfile`), and the patched files match the
# patches/README.md entries both ways (every file an entry names is in its patch, every patched file is named by an entry).
# Usage: .agents/skills/fork-patch/scripts/check.sh
set -euo pipefail

usage() { echo "usage: .agents/skills/fork-patch/scripts/check.sh" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") ;;
*) usage; exit 2 ;;
esac

ROOT="$(git rev-parse --show-toplevel)"
DOC="$ROOT/apps/docs/development/fork-patches.md"
cd "$ROOT"
FAILED=0

echo "==> vp install --frozen-lockfile"
if vp install --frozen-lockfile >/dev/null; then echo "ok   the patches apply"; else echo "FAIL the install (run it to see why)"; FAILED=1; fi

# "<patch file> <path>" for every file an entry's **Files:** paragraph names (paths without dist/ or src/ are under
# dist/).
named="$(awk '
	/^## / { patch = "" }
	/^\*\*Patch:\*\*/ { match($0, /`[^`]+`/); patch = substr($0, RSTART + 1, RLENGTH - 2) }
	/^\*\*Files:\*\*/ { files = 1 }
	/^$/ { files = 0 }
	files {
		line = $0
		while (match(line, /`[^`]+\.(js|ts)`/)) {
			path = substr(line, RSTART + 1, RLENGTH - 2)
			if (path !~ /^(dist|src)\//) path = "dist/" path
			print patch, path
			line = substr(line, RSTART + RLENGTH)
		}
	}' "$DOC" | sort -u)"
# The same for every file each patch changes.
patched="$(for file in patches/*.patch; do
	sed -n 's|^diff --git a/\([^ ]*\) .*|\1|p' "$file" | sed "s|^|${file#patches/} |"
done | sed "s|@[0-9][0-9.]*\.patch |@<version>.patch |" | sort -u)"
named="$(echo "$named" | sed "s|@[0-9][0-9.]*\.patch |@<version>.patch |" | sort -u)"

unpatched="$(comm -23 <(echo "$named") <(echo "$patched"))"
unnamed="$(comm -13 <(echo "$named") <(echo "$patched"))"
if [[ -z "$unpatched" ]]; then echo "ok   every file an entry names is patched"; else printf 'FAIL named in apps/docs/development/fork-patches.md, not in the patch:\n%s\n' "$unpatched"; FAILED=1; fi
if [[ -z "$unnamed" ]]; then echo "ok   every patched file is named by an entry"; else printf 'FAIL patched, named by no entry in apps/docs/development/fork-patches.md:\n%s\n' "$unnamed"; FAILED=1; fi
exit "$FAILED"
