#!/usr/bin/env bash
# Creates packages/<name> from templates/extension/, adds it to @devastion/plugins and to packages/plugins/plugins.ts,
# then runs vp install and vp run check.
# Usage: .agents/skills/add-extension/scripts/add.sh <name>     <name>: kebab-case, no prefix (package @<scope>/<name>)
set -euo pipefail

usage() { echo "usage: .agents/skills/add-extension/scripts/add.sh <name>" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") usage; exit 2 ;;
esac
[[ $# -eq 1 ]] || { usage; exit 2; }
NAME="$1"

ROOT="$(git rev-parse --show-toplevel)"
SKILL="$ROOT/.agents/skills/add-extension"
TARGET="$ROOT/packages/$NAME"
PLUGINS="$ROOT/packages/plugins"
[[ "$NAME" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "error: name must be kebab-case: $NAME" >&2; exit 2; }
[[ "$NAME" != plugins ]] || { echo "error: plugins is the manifest package" >&2; exit 2; }
[[ ! -e "$TARGET" ]] || { echo "error: $TARGET already exists" >&2; exit 1; }

brand() { node -p "require(process.argv[1]).$1" "$ROOT/brand.config.json"; }
SCOPE="$(brand scope)"
APP_NAME="$(brand name)"
PI_VERSION="$(node -p 'require(process.argv[1]).version' "$ROOT/vendor/pi/packages/coding-agent/package.json")"
PACKAGE="$SCOPE/$NAME"
IDENTIFIER="$(node -p 'process.argv[1].replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())' "$NAME")"

echo "==> rendering $PACKAGE into packages/$NAME"
while IFS= read -r template; do
	relative="${template#"$SKILL/templates/extension/"}"
	out="$TARGET/${relative%.tmpl}"
	mkdir -p "$(dirname "$out")"
	sed -e "s|{{packageName}}|$PACKAGE|g" -e "s|{{name}}|$NAME|g" -e "s|{{scope}}|$SCOPE|g" \
		-e "s|{{appName}}|$APP_NAME|g" -e "s|{{piVersion}}|$PI_VERSION|g" "$template" >"$out"
done < <(find "$SKILL/templates/extension" -type f -name '*.tmpl')

echo "==> adding $PACKAGE to @devastion/plugins"
# Written directly: with the workspace's `catalogMode: prefer`, `vp add <pkg>@workspace:*` saves it as a broken catalog: entry.
node - "$PLUGINS/package.json" "$PACKAGE" <<'NODE'
const fs = require("node:fs");
const [file, name] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
pkg.dependencies = { ...pkg.dependencies, [name]: "workspace:*" };
fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
NODE
node - "$PLUGINS/plugins.ts" "$PACKAGE" "$NAME" "$IDENTIFIER" <<'NODE'
const fs = require("node:fs");
const [file, pkg, name, id] = process.argv.slice(2);
let source = fs.readFileSync(file, "utf8");
for (const marker of ["// @extensions:imports", "// @extensions:list"]) {
	if (!source.includes(marker)) throw new Error(`${file}: marker ${marker} not found`);
}
source = source.replace(/^(\s*)\/\/ @extensions:imports\n/m, (line, indent) => `${line}${indent}import ${id} from '${pkg}';\n`);
source = source.replace(/^(\s*)\/\/ @extensions:list\n/m, (line, indent) => `${line}${indent}{ name: '${name}', factory: ${id} },\n`);
fs.writeFileSync(file, source);
NODE

cd "$ROOT"
vp install
vp run check
echo "==> $PACKAGE added. Fill in packages/$NAME/src/index.ts, then run .agents/skills/build-and-verify/scripts/run.sh"
