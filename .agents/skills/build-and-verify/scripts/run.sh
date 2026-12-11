#!/usr/bin/env bash
# Preflight, then vp install --frozen-lockfile, vp run check, scripts/build-bin.sh and scripts/verify-bin.sh. On a failure:
# the failing step, the end of its log (and of Pi-Bolt's prepare-pi.log for the build), and the matching entries of
# references/troubleshooting.md.
# Usage: .agents/skills/build-and-verify/scripts/run.sh [--skip-install] [--stable]
set -euo pipefail

usage() { echo "usage: .agents/skills/build-and-verify/scripts/run.sh [--skip-install] [--stable]" >&2; }
SKIP_INSTALL=""
BUILD_ARGS=()
for arg in "$@"; do
	case "$arg" in
	--skip-install) SKIP_INSTALL=1 ;;
	--stable) BUILD_ARGS=(--stable) ;;
	-h | --help) usage; exit 0 ;;
	*) usage; exit 2 ;;
	esac
done

ROOT="$(git rev-parse --show-toplevel)"
SKILL="$ROOT/.agents/skills/build-and-verify"
LOGS="$ROOT/.stage/logs"
mkdir -p "$LOGS"
cd "$ROOT"

# triage STEP LOG: what failed, the end of its log, and the troubleshooting entries whose `Match:` pattern is in it.
triage() {
	local step="$1" log="$2" extra="$ROOT/vendor/pi-bolt/.work/prepare-pi.log"
	printf '\nFAIL %s (log: %s)\n--- last 40 lines ---\n' "$step" "$log"
	tail -n 40 "$log"
	if [[ "$step" == build && -f "$extra" ]]; then
		printf -- '--- last 40 lines of %s ---\n' "$extra"
		tail -n 40 "$extra" 2>/dev/null || true
	fi
	printf -- '--- matching entries in references/troubleshooting.md ---\n'
	local found=""
	while IFS=$'\t' read -r heading pattern; do
		if grep -qE -- "$pattern" "$log" "$extra" 2>/dev/null; then
			found=1
			awk -v h="$heading" '$0 == h {p = 1; print; next} /^### / {p = 0} p' "$SKILL/references/troubleshooting.md"
		fi
	done < <(awk '/^### / {h = $0} /^Match: `/ {m = $0; sub(/^Match: `/, "", m); sub(/`$/, "", m); print h "\t" m}' \
		"$SKILL/references/troubleshooting.md")
	[[ -n "$found" ]] || echo "(none; see references/troubleshooting.md and references/pi-bolt.md)"
	exit 1
}
step() { # step NAME COMMAND...
	local name="$1" log="$LOGS/$1.log"
	shift
	printf '==> %s\n' "$name"
	"$@" >"$log" 2>&1 || triage "$name" "$log"
}

preflight() {
	local node_version
	for tool in vp node git python3 rsync curl; do command -v "$tool" >/dev/null || { echo "missing: $tool"; return 1; }; done
	node_version="$(node -p 'process.versions.node')"
	node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' ||
		{ echo "Node.js $node_version is older than 22.19"; return 1; }
	if [[ "$(uname -s)" == Darwin ]]; then xcrun clang --version >/dev/null || { echo "missing: Xcode clang"; return 1; }; fi
	# Submodules initialised and at the commits the superproject records (no leading - or +).
	local status
	status="$(git submodule status)"
	echo "$status"
	if grep -q '^[-+U]' <<<"$status"; then
		echo "submodules not initialised or not at the recorded commits: git submodule update --init"
		return 1
	fi
	scripts/apply-brand.sh --check
	# Type checks resolve @earendil-works/pi-coding-agent to the fork's dist: build it once in a fresh clone.
	if [[ ! -f vendor/pi/packages/coding-agent/dist/index.d.ts ]]; then
		PIBOLT_PI="$ROOT/vendor/pi" vendor/pi-bolt/scripts/prepare-pi.sh
	fi
}

step preflight preflight
[[ -n "$SKIP_INSTALL" ]] || step install vp install --frozen-lockfile
step check vp run check
step build scripts/build-bin.sh "${BUILD_ARGS[@]}"
printf '==> verify\n'
scripts/verify-bin.sh | tee "$LOGS/verify.log" || triage verify "$LOGS/verify.log"
echo "==> all steps passed"
