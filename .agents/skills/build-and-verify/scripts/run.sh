#!/usr/bin/env bash
# Preflight, then vp install --frozen-lockfile, vp run check, scripts/build-bin.ts and scripts/verify-bin.ts (for every
# agent in apps/agents/agent.config.ts, or the ones given). On a failure: the failing step, the end of its log (and of
# Pi-Bolt's prepare-pi.log for the build), and the matching entries of references/troubleshooting.md.
# Usage: .agents/skills/build-and-verify/scripts/run.sh [--skip-install] [--agent <name>]...
set -euo pipefail

usage() { echo "usage: .agents/skills/build-and-verify/scripts/run.sh [--skip-install] [--agent <name>]..." >&2; }
SKIP_INSTALL=""
AGENT_ARGS=()
while [[ $# -gt 0 ]]; do
	case "$1" in
	--skip-install) SKIP_INSTALL=1 ;;
	--agent)
		[[ $# -ge 2 && "$2" != -* ]] || { usage; exit 2; }
		AGENT_ARGS+=(--agent "$2")
		shift
		;;
	-h | --help) usage; exit 0 ;;
	*) usage; exit 2 ;;
	esac
	shift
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
	# Pi-Bolt's log only belongs to the build: a normal build's log matches some entries, which would mislead other steps.
	local logs=("$log")
	[[ "$step" != build ]] || logs+=("$extra")
	local found=""
	while IFS=$'\t' read -r heading pattern; do
		if grep -qE -- "$pattern" "${logs[@]}" 2>/dev/null; then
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
	# Type checks resolve @earendil-works/pi-coding-agent to the fork's dist: build it once in a fresh clone.
	if [[ ! -f vendor/pi/packages/coding-agent/dist/index.d.ts ]]; then
		scripts/build-fork.sh
	fi
}

# The agents: a valid apps/agents/agent.config.ts, and stock Bun when an agent uses the "pi" runtime.
agents() {
	node apps/agents/scripts/resolve-config.ts "${AGENT_ARGS[@]}" | tee "$LOGS/resolved.json"
	if node -e 'process.exit(require(process.argv[1]).agents.some((a) => a.runtime === "pi") ? 0 : 1)' "$LOGS/resolved.json"; then
		command -v "${PIBOLT_STABLE_BUN:-bun}" >/dev/null ||
			{ echo "missing: stock Bun (${PIBOLT_STABLE_BUN:-bun}), needed by the \"pi\" runtime"; return 1; }
	fi
}

step preflight preflight
[[ -n "$SKIP_INSTALL" ]] || step install vp install --frozen-lockfile
step agents agents
step check vp run check
step build scripts/build-bin.ts "${AGENT_ARGS[@]}"
printf '==> verify\n'
scripts/verify-bin.ts "${AGENT_ARGS[@]}" | tee "$LOGS/verify.log" || triage verify "$LOGS/verify.log"
echo "==> all steps passed"
