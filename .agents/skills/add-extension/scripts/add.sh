#!/usr/bin/env bash
# Creates packages/<name> from templates/extension/ (src/index.ts, src/config.ts), adds it to @devastion/plugins, adds it
# to apps/agents/agent.config.ts (defaults.extensions, or the agents given with --agent) with
# apps/agents/scripts/edit-config.ts, regenerates packages/plugins/plugins.ts, then runs vp install and vp run check.
# Usage: .agents/skills/add-extension/scripts/add.sh <name> [--agent <agent>]...
#        <name>: kebab-case, no prefix (package <scope>/<name>, scope from agent.config.ts)
set -euo pipefail

usage() { echo "usage: .agents/skills/add-extension/scripts/add.sh <name> [--agent <agent>]..." >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"" | -*) usage; exit 2 ;;
esac
NAME="$1"
shift
AGENT_ARGS=()
while [[ $# -gt 0 ]]; do
	case "$1" in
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
SKILL="$ROOT/.agents/skills/add-extension"
HELPERS="$ROOT/apps/agents/scripts"
TARGET="$ROOT/packages/$NAME"
PLUGINS="$ROOT/packages/plugins"
[[ "$NAME" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "error: name must be kebab-case: $NAME" >&2; exit 2; }
[[ "$NAME" != plugins && "$NAME" != config ]] || { echo "error: $NAME is a reserved package name" >&2; exit 2; }
[[ ! -e "$TARGET" ]] || { echo "error: $TARGET already exists" >&2; exit 1; }

SCOPE="$(node "$HELPERS/resolve-config.ts" | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => console.log(JSON.parse(s).scope))')"
FORK_PACKAGE="$ROOT/vendor/pi/packages/coding-agent/package.json"
PI_VERSION="$(node -p 'require(process.argv[1]).version' "$FORK_PACKAGE")"
TYPEBOX_VERSION="$(node -p 'require(process.argv[1]).dependencies.typebox' "$FORK_PACKAGE")"
PACKAGE="$SCOPE/$NAME"

echo "==> rendering $PACKAGE into packages/$NAME"
while IFS= read -r template; do
	relative="${template#"$SKILL/templates/extension/"}"
	out="$TARGET/${relative%.tmpl}"
	mkdir -p "$(dirname "$out")"
	sed -e "s|{{packageName}}|$PACKAGE|g" -e "s|{{name}}|$NAME|g" -e "s|{{scope}}|$SCOPE|g" \
		-e "s|{{piVersion}}|$PI_VERSION|g" -e "s|{{typeboxVersion}}|$TYPEBOX_VERSION|g" "$template" >"$out"
done < <(find "$SKILL/templates/extension" -type f -name '*.tmpl')

echo "==> adding $PACKAGE to @devastion/plugins"
# Written directly: with the workspace's `catalogMode: prefer`, `vp add <pkg>@workspace:*` saves it as a broken catalog: entry.
node - "$PLUGINS/package.json" "$PACKAGE" <<'NODE'
const fs = require("node:fs");
const [file, name] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
pkg.dependencies = Object.fromEntries(Object.entries({ ...pkg.dependencies, [name]: "workspace:*" }).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
NODE

cd "$ROOT"
vp install

echo "==> adding $NAME to apps/agents/agent.config.ts"
status=0
node "$HELPERS/edit-config.ts" --extension "$NAME" "${AGENT_ARGS[@]}" || status=$?
node "$HELPERS/gen-plugins.ts" --all
if [[ "$status" -eq 3 ]]; then
	echo "==> make the edit above by hand, then run: vp run check" >&2
	exit 3
fi
[[ "$status" -eq 0 ]] || exit "$status"
vp run check
echo "==> $PACKAGE added. Fill in packages/$NAME/src/{config,index}.ts, then run .agents/skills/build-and-verify/scripts/run.sh"
