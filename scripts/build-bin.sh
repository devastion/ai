#!/usr/bin/env bash
# Builds the agents defined in apps/agents/agent.config.ts. Resolves and validates the config, deploys @devastion/plugins
# once, builds the Pi fork, then per agent: generates its plugin manifest, compiles it with its runtime (pi-bolt: Pi-Bolt's
# ahead-of-time build; pi: stock Bun, build-pi.sh --stable) into apps/agents/dist/<name>/, brands the output package.json
# (piConfig.name, piConfig.configDir, bin), writes defaults/settings.json, defaults/extensions.json and
# extensions.schema.json, and renames the executable. Never writes to vendor/pi.
# Usage: scripts/build-bin.sh [--agent <name>]... [--all]     (default: every agent)
set -euo pipefail

usage() { echo "usage: scripts/build-bin.sh [--agent <name>]... [--all]" >&2; }

AGENT_ARGS=()
ALL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --) ;; # `vp run build -- --agent x` passes the -- on
    --agent)
      [[ $# -ge 2 && "$2" != -* ]] || {
        usage
        exit 2
      }
      AGENT_ARGS+=(--agent "$2")
      shift
      ;;
    --all) ALL=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage
      exit 2
      ;;
  esac
  shift
done
[[ -z "$ALL" || ${#AGENT_ARGS[@]} -eq 0 ]] || {
  echo "error: --all and --agent exclude each other" >&2
  exit 2
}

ROOT="$(git rev-parse --show-toplevel)"
PI="$ROOT/vendor/pi"
BOLT="$ROOT/vendor/pi-bolt"
STAGE="$ROOT/.stage"
DEPLOY="$STAGE/plugins"
DIST="$ROOT/apps/agents/dist"
HELPERS="$ROOT/apps/agents/scripts"
RESOLVED="$STAGE/resolved.json"
step() { printf '\n==> %s\n' "$*"; }
# field EXPR [NAME]: a value from the resolved config (EXPR is JavaScript over `r`, the resolved JSON, and `a`, agent NAME).
field() {
  node -e 'const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const a = r.agents.find((x) => x.name === process.argv[3]);
const v = eval(process.argv[2]);
console.log(Array.isArray(v) ? v.join("\n") : typeof v === "object" ? JSON.stringify(v, null, 2) : v);' "$RESOLVED" "$@"
}

FORK_STATUS="$(git -C "$PI" status --porcelain)"
check_fork() {
  if [[ "$(git -C "$PI" status --porcelain)" != "$FORK_STATUS" ]]; then
    echo "error: the build changed vendor/pi:" >&2
    git -C "$PI" status --porcelain >&2
    exit 1
  fi
}

step "resolving apps/agents/agent.config.ts"
mkdir -p "$STAGE"
node "$HELPERS/resolve-config.ts" "${AGENT_ARGS[@]}" > "$RESOLVED.tmp"
mv "$RESOLVED.tmp" "$RESOLVED"
mapfile -t NAMES < <(field 'r.agents.map((x) => x.name)')
mapfile -t RUNTIMES < <(field 'r.agents.map((x) => x.runtime)')
for i in "${!NAMES[@]}"; do printf '    %s (%s)\n' "${NAMES[$i]}" "${RUNTIMES[$i]}"; done

STABLE_BUN="${PIBOLT_STABLE_BUN:-bun}"
if [[ " ${RUNTIMES[*]} " == *" pi "* ]]; then
  step "checking stock Bun for the pi runtime"
  command -v "$STABLE_BUN" > /dev/null || {
    echo "error: stock Bun not found ($STABLE_BUN): install Bun >= 1.4.2 or set PIBOLT_STABLE_BUN (needed by runtime \"pi\")" >&2
    exit 1
  }
  BUN_VERSION="$("$STABLE_BUN" --version)"
  node -e 'const [a, b, c] = process.argv[1].split(".").map(Number); process.exit(a > 1 || (a === 1 && (b > 4 || (b === 4 && c >= 2))) ? 0 : 1)' "$BUN_VERSION" ||
    {
      echo "error: stock Bun $BUN_VERSION is older than 1.4.2 (Pi-Bolt's CI version)" >&2
      exit 1
    }
  echo "    stock Bun $BUN_VERSION"
fi

step "deploying @devastion/plugins to .stage/plugins"
rm -rf "$DEPLOY"
# `vp pm` does not forward `deploy` (vp 1.10: "Command 'deploy' not found"), so this one step calls pnpm directly.
# Hoisted: real folders, because Pi-Bolt copies the plugins with `rsync -a`, which would keep pnpm's symlinks.
(cd "$ROOT" && pnpm deploy --filter @devastion/plugins --prod --node-linker hoisted "$DEPLOY")
links="$(find "$DEPLOY/node_modules" -type l)"
if [[ -n "$links" ]]; then
  printf 'error: symlinks in .stage/plugins/node_modules (Pi-Bolt would copy them broken):\n%s\n' "$links" >&2
  exit 1
fi

step "building the Pi fork"
# The model catalog (packages/ai/src/providers/data) is not in upstream's git: fetch it once, then build offline.
REFRESH=()
[[ -d "$PI/packages/ai/src/providers/data" ]] || REFRESH=(--refresh-models)
PIBOLT_PI="$PI" "$BOLT/scripts/prepare-pi.sh" "${REFRESH[@]}"
check_fork

if [[ " ${RUNTIMES[*]} " == *" pi-bolt "* ]]; then
  TAG="bolt-v$(cat "$BOLT/VERSION")"
  step "fetching the Pi-Bolt runtime $TAG"
  # fetch-runtime.sh defaults to the latest release; pin the one matching the submodule.
  "$BOLT/scripts/fetch-runtime.sh" --version "$TAG"
fi

PI_VERSION="$(node -p 'require(process.argv[1]).version' "$PI/packages/coding-agent/package.json")"
# build-pi.sh runs the new binary (darwin_hot_pages.py) with the agent-dir variable of the name the fork's package.json
# gives it (PI_CODING_AGENT_DIR upstream): point it, and that of the fork's name, at a scratch home, never the real one.
FORK_NAME="$(node -p 'require(process.argv[1]).piConfig?.name || "pi"' "$PI/packages/coding-agent/package.json")"
FORK_AGENT_DIR_VAR="$(printf '%s' "$FORK_NAME" | tr '[:lower:]' '[:upper:]')_CODING_AGENT_DIR"
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
# A dist/ from before per-agent builds held one binary and its assets directly: remove it.
[[ ! -f "$DIST/package.json" ]] || rm -rf "$DIST"

BUILT=()
for i in "${!NAMES[@]}"; do
  NAME="${NAMES[$i]}"
  RUNTIME="${RUNTIMES[$i]}"
  OUT="$DIST/$NAME"
  PLUGINS="$STAGE/$NAME/plugins"

  step "$NAME: plugin manifest"
  rm -rf "${STAGE:?}/${NAME:?}"
  mkdir -p "$STAGE/$NAME"
  # Hard links: the deploy is shared. The manifest is removed first, so the new one is a new file, not the deploy's.
  cp -al "$DEPLOY" "$PLUGINS"
  rm -f "$PLUGINS/plugins.ts"
  node "$HELPERS/gen-plugins.ts" --agent "$NAME" --out "$PLUGINS/plugins.ts"
  sed 's/^/    /' "$PLUGINS/plugins.ts"

  step "$NAME: compiling ($RUNTIME)"
  RUNTIME_ARGS=(--profile "$BOLT/profiles/pi-$PI_VERSION")
  [[ "$RUNTIME" == pi-bolt ]] || RUNTIME_ARGS=(--stable)
  rm -rf "$OUT"
  env "PI_CODING_AGENT_DIR=$SCRATCH" "$FORK_AGENT_DIR_VAR=$SCRATCH" PIBOLT_STABLE_BUN="$STABLE_BUN" \
    "$BOLT/scripts/build-pi.sh" --pi "$PI" --plugins "$PLUGINS/plugins.ts" --out "$OUT" "${RUNTIME_ARGS[@]}"
  check_fork

  step "$NAME: branding, defaults and schema"
  # Pi reads piConfig from the package.json beside the executable at startup (getPackageDir()).
  node - "$OUT/package.json" "$NAME" "$(field 'a.configDir' "$NAME")" <<- 'NODE'
		const fs = require("node:fs");
		const [file, name, configDir] = process.argv.slice(2);
		const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
		pkg.piConfig = { ...pkg.piConfig, name, configDir };
		pkg.bin = { [name]: "dist/bundle/cli.js" };
		fs.writeFileSync(file, `${JSON.stringify(pkg, null, "\t")}\n`);
	NODE
  mkdir -p "$OUT/defaults"
  field 'a.settings' "$NAME" > "$OUT/defaults/settings.json"
  field 'a.extensionOverrides' "$NAME" > "$OUT/defaults/extensions.json"
  node "$HELPERS/gen-extensions-schema.ts" --agent "$NAME" --out "$OUT/extensions.schema.json"
  # On macOS a pi-bolt `pi` is a launcher that finds pi-bin, pi-bin.hot and pi-spawn by those fixed names
  # (vendor/pi-bolt/scripts/lib/darwin-launcher.c), so only the entry point is renamed.
  mv "$OUT/pi" "$OUT/$NAME"
  BUILT+=("$NAME ($RUNTIME): ${OUT#"$ROOT/"}/$NAME")
done

step "built"
printf '    %s\n' "${BUILT[@]}"
