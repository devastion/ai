#!/usr/bin/env bash
# Builds vendor/pi in place with Pi-Bolt's prepare-pi.sh: its dist/ holds the .d.ts files the type checks need.
# Usage: scripts/build-fork.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PI="$ROOT/vendor/pi"
# The model catalog (packages/ai/src/providers/data) is not in upstream's git: fetch it once, then build offline.
REFRESH=()
[[ -d "$PI/packages/ai/src/providers/data" ]] || REFRESH=(--refresh-models)
PIBOLT_PI="$PI" "$ROOT/vendor/pi-bolt/scripts/prepare-pi.sh" "${REFRESH[@]}"
