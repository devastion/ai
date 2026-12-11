#!/usr/bin/env bash
# Prepares a clone for development: initialises the submodules that are not yet checked out (it never moves one that
# is), installs the workspace dependencies, then builds the Pi fork, whose dist/*.d.ts files `vp run check` needs.
# Rerun it after pulling.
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

step "initialising submodules"
# `git submodule status` marks a submodule that is not checked out with a leading "-".
mapfile -t MISSING < <(git submodule status | sed -n 's/^-[^ ]* \([^ ]*\).*/\1/p')
if [[ ${#MISSING[@]} -eq 0 ]]; then
  echo "    all checked out"
else
  git submodule update --init -- "${MISSING[@]}"
fi

step "installing dependencies"
vp install "${INSTALL_ARGS[@]}"

step "building the Pi fork"
scripts/build-fork.sh

step "ready: run \`vp run check\`"
