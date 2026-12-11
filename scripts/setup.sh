#!/usr/bin/env bash
set -euo pipefail

usage() { echo "usage: scripts/setup.sh [--frozen-lockfile]" >&2; }
INSTALL_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --) ;;
    --frozen-lockfile) INSTALL_ARGS+=("$arg") ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage
      exit 2
      ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
step() { printf '\n==> %s\n' "$*"; }

step "installing dependencies"
vp install "${INSTALL_ARGS[@]}"

step "ready: run \`vp run check\`"
