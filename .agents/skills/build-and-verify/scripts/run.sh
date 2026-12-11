#!/usr/bin/env bash
# Preflight, then vp install --frozen-lockfile, vp run check, scripts/build-bin.ts and scripts/verify-bin.ts (for every
# agent in apps/agents/agent.config.ts, or the ones given). On a failure: the failing step, the end of its log, and the
# matching entries of references/troubleshooting.md.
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
	local step="$1" log="$2"
	printf '\nFAIL %s (log: %s)\n--- last 40 lines ---\n' "$step" "$log"
	tail -n 40 "$log"
	printf -- '--- matching entries in references/troubleshooting.md ---\n'
	local found=""
	while IFS=$'\t' read -r heading pattern; do
		if grep -qE -- "$pattern" "$log" 2>/dev/null; then
			found=1
			awk -v h="$heading" '$0 == h {p = 1; print; next} /^### / {p = 0} p' "$SKILL/references/troubleshooting.md"
		fi
	done < <(awk '/^### / {h = $0} /^Match: `/ {m = $0; sub(/^Match: `/, "", m); sub(/`$/, "", m); print h "\t" m}' \
		"$SKILL/references/troubleshooting.md")
	[[ -n "$found" ]] || echo "(none; see references/troubleshooting.md)"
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
	for tool in vp node git pnpm "${BUN_BIN:-bun}"; do command -v "$tool" >/dev/null || { echo "missing: $tool"; return 1; }; done
	node_version="$(node -p 'process.versions.node')"
	node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' ||
		{ echo "Node.js $node_version is older than 22.19"; return 1; }
}

# The agents: a valid apps/agents/agent.config.ts.
agents() {
	node apps/agents/scripts/resolve-config.ts "${AGENT_ARGS[@]}" | tee "$LOGS/resolved.json"
}

step preflight preflight
[[ -n "$SKIP_INSTALL" ]] || step install vp install --frozen-lockfile
step agents agents
step check vp run check
step build scripts/build-bin.ts "${AGENT_ARGS[@]}"
printf '==> verify\n'
scripts/verify-bin.ts "${AGENT_ARGS[@]}" | tee "$LOGS/verify.log" || triage verify "$LOGS/verify.log"
echo "==> all steps passed"
