#!/usr/bin/env bash
# Builds the branded binary: deploys @devastion/plugins, builds the Pi fork, fetches the Pi-Bolt runtime that matches
# the vendor/pi-bolt tag, compiles Pi with the plugins ahead of time, and renames the executable to the brand name.
# Usage: scripts/build-bin.sh [--stable]     --stable: build with stock Bun instead of the Pi-Bolt runtime (no AOT)
set -euo pipefail

usage() { echo "usage: scripts/build-bin.sh [--stable]" >&2; }

STABLE=()
case "${1:-}" in
"") ;;
--stable) STABLE=(--stable) ;;
-h | --help) usage; exit 0 ;;
*) usage; exit 2 ;;
esac
[[ $# -le 1 ]] || { usage; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
BOLT="$ROOT/vendor/pi-bolt"
STAGE="$ROOT/.stage/plugins"
OUT="$ROOT/apps/cli/dist"
NAME="$(node -p 'require(process.argv[1]).name' "$ROOT/brand.config.json")"
step() { printf '\n==> %s\n' "$*"; }

step "deploying @devastion/plugins to .stage/plugins"
rm -rf "$STAGE"
# `vp pm` does not forward `deploy` (vp 1.10: "Command 'deploy' not found"), so this one step calls pnpm directly.
# Hoisted: real folders, because Pi-Bolt copies the plugins with `rsync -a`, which would keep pnpm's symlinks.
(cd "$ROOT" && pnpm deploy --filter @devastion/plugins --prod --node-linker hoisted "$STAGE")
links="$(find "$STAGE/node_modules" -type l)"
if [[ -n "$links" ]]; then
	printf 'error: symlinks in .stage/plugins/node_modules (Pi-Bolt would copy them broken):\n%s\n' "$links" >&2
	exit 1
fi

step "checking the brand"
"$ROOT/scripts/apply-brand.sh" --check

step "building the Pi fork"
# The model catalog (packages/ai/src/providers/data) is not in upstream's git: fetch it once, then build offline.
REFRESH=()
[[ -d "$PI/packages/ai/src/providers/data" ]] || REFRESH=(--refresh-models)
PIBOLT_PI="$PI" "$BOLT/scripts/prepare-pi.sh" "${REFRESH[@]}"

if [[ ${#STABLE[@]} -eq 0 ]]; then
	TAG="bolt-v$(cat "$BOLT/VERSION")"
	step "fetching the Pi-Bolt runtime $TAG"
	# fetch-runtime.sh defaults to the latest release; pin the one matching the submodule.
	"$BOLT/scripts/fetch-runtime.sh" --version "$TAG"
fi

step "compiling $NAME"
# build-pi.sh runs the new binary (darwin_hot_pages.py) with PI_CODING_AGENT_DIR pointing at a scratch home, which a
# branded binary ignores: give it a scratch <NAME>_CODING_AGENT_DIR so it never touches the real user directories.
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
# (The same name as config.ts ENV_AGENT_DIR: APP_NAME.toUpperCase(), so a "-" stays.)
AGENT_DIR_VAR="$(printf '%s' "$NAME" | tr '[:lower:]' '[:upper:]')_CODING_AGENT_DIR"
env "$AGENT_DIR_VAR=$SCRATCH" "$BOLT/scripts/build-pi.sh" --pi "$PI" --plugins "$STAGE/plugins.ts" \
	--profile "$BOLT/profiles/pi-$(node -p 'require(process.argv[1]).version' "$PI/packages/coding-agent/package.json")" \
	--out "$OUT" "${STABLE[@]}"

# On macOS `pi` is a launcher that finds pi-bin, pi-bin.hot and pi-spawn by those fixed names
# (vendor/pi-bolt/scripts/lib/darwin-launcher.c), so only the entry point is renamed.
[[ "$NAME" = pi ]] || mv "$OUT/pi" "$OUT/$NAME"
step "done: $OUT/$NAME"
