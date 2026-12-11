#!/usr/bin/env bash
# After a sync: pins the extensions' Pi and typebox peer dependencies and the typebox catalog entry to the fork's versions
# (scripts/bump-pi-version.ts <version>), then runs the full build-and-verify.
# Usage: .agents/skills/sync-upstream/scripts/finish.sh <version>     e.g. 1.9.0
set -euo pipefail

usage() { echo "usage: .agents/skills/sync-upstream/scripts/finish.sh <version>" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") usage; exit 2 ;;
esac
[[ $# -eq 1 ]] || { usage; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
FORK_VERSION="$(node -p 'require(process.argv[1]).version' "$ROOT/vendor/pi/packages/coding-agent/package.json")"
[[ "$1" == "$FORK_VERSION" ]] || { echo "error: vendor/pi is Pi $FORK_VERSION, not $1" >&2; exit 1; }
"$ROOT/scripts/bump-pi-version.ts" "$1"
"$ROOT/.agents/skills/build-and-verify/scripts/run.sh"
