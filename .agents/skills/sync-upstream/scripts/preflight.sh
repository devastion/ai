#!/usr/bin/env bash
# Checks that a Pi release can be synced: the tag exists upstream, a Pi-Bolt release tag pins it in sources.json, that tag
# has profiles/pi-<version>, and both submodules are clean. Prints the Pi-Bolt tag to pass to scripts/sync-upstream.sh.
# Usage: .agents/skills/sync-upstream/scripts/preflight.sh <pi-tag>     e.g. v1.9.0
set -euo pipefail

usage() { echo "usage: .agents/skills/sync-upstream/scripts/preflight.sh <pi-tag>" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") usage; exit 2 ;;
esac
[[ $# -eq 1 ]] || { usage; exit 2; }
PI_TAG="$1"
[[ "$PI_TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "error: expected a Pi tag like v1.9.0, got $PI_TAG" >&2; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
BOLT="$ROOT/vendor/pi-bolt"
PI_UPSTREAM=https://github.com/earendil-works/pi
FAILED=0
ok() { printf 'ok   %s\n' "$1"; }
no() { printf 'FAIL %s\n' "$1"; FAILED=1; }

if git ls-remote --exit-code --tags "$PI_UPSTREAM" "refs/tags/$PI_TAG" >/dev/null; then ok "$PI_TAG exists in $PI_UPSTREAM"; else no "$PI_TAG not found in $PI_UPSTREAM"; fi

git -C "$BOLT" fetch -q --tags origin
BOLT_TAG=""
while IFS= read -r tag; do
	pinned="$(git -C "$BOLT" show "$tag:sources.json" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).pi.tag)}catch{}})')"
	if [[ "$pinned" == "$PI_TAG" ]]; then BOLT_TAG="$tag"; break; fi
done < <(git -C "$BOLT" tag --list 'bolt-v*' --sort=-version:refname)
if [[ -n "$BOLT_TAG" ]]; then ok "Pi-Bolt $BOLT_TAG pins Pi $PI_TAG"; else no "no Pi-Bolt release tag pins Pi $PI_TAG"; fi

PROFILE="pi-${PI_TAG#v}"
if [[ -n "$BOLT_TAG" ]] && git -C "$BOLT" cat-file -e "$BOLT_TAG:profiles/$PROFILE" 2>/dev/null; then
	ok "profile profiles/$PROFILE exists at $BOLT_TAG"
else
	no "profile profiles/$PROFILE missing"
fi

for sub in vendor/pi vendor/pi-bolt; do
	if [[ -z "$(git -C "$ROOT/$sub" status --porcelain --untracked-files=no)" ]]; then ok "$sub is clean"; else no "$sub has uncommitted changes"; fi
done

[[ "$FAILED" -eq 0 ]] || exit 1
printf 'bolt tag: %s\nprofile: %s\nnext: scripts/sync-upstream.sh %s\n' "$BOLT_TAG" "$PROFILE" "$BOLT_TAG"
