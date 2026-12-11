#!/usr/bin/env bash
# Prepares a clone for development: installs the workspace dependencies, which brings in Pi from npm with the fork
# patches applied (patches/). Rerun it after pulling.
# Usage: scripts/setup.sh [--frozen-lockfile]
set -euo pipefail

usage() { echo "usage: scripts/setup.sh [--frozen-lockfile]" >&2; }
INSTALL_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --) ;; # `vp run setup -- --frozen-lockfile` passes the -- on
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
