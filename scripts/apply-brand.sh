#!/usr/bin/env bash
# Applies brand.config.json to vendor/pi/packages/coding-agent/package.json (piConfig.name, piConfig.configDir, bin).
# The package name is never changed: Pi-Bolt and Pi's own packages refer to it by its upstream name.
set -euo pipefail

usage() { echo "usage: scripts/apply-brand.sh [--check]" >&2; }

CHECK=""
case "${1:-}" in
"") ;;
--check) CHECK=1 ;;
-h | --help) usage; exit 0 ;;
*) usage; exit 2 ;;
esac
[[ $# -le 1 ]] || { usage; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
BRAND="$ROOT/brand.config.json"
TARGET="$ROOT/vendor/pi/packages/coding-agent/package.json"
[[ -f "$BRAND" ]] || { echo "error: $BRAND not found" >&2; exit 1; }
[[ -f "$TARGET" ]] || { echo "error: $TARGET not found (run: git submodule update --init vendor/pi)" >&2; exit 1; }

node - "$BRAND" "$TARGET" "$CHECK" <<'EOF'
const fs = require("node:fs");
const [brandPath, targetPath, check] = process.argv.slice(2);
const brand = JSON.parse(fs.readFileSync(brandPath, "utf8"));
const fail = (message) => {
	console.error(`error: ${message}`);
	process.exit(1);
};

if (typeof brand.name !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(brand.name)) {
	fail(`brand.config.json: name must be kebab-case, got ${JSON.stringify(brand.name)}`);
}
if (
	typeof brand.configDir !== "string" ||
	!/^\.[^/]+$/.test(brand.configDir) ||
	brand.configDir === ".pi" ||
	brand.configDir === "." ||
	brand.configDir === ".."
) {
	fail(`brand.config.json: configDir must start with ".", contain no "/" and not be ".pi", got ${JSON.stringify(brand.configDir)}`);
}

const original = fs.readFileSync(targetPath, "utf8");
const pkg = JSON.parse(original);
pkg.piConfig = { ...pkg.piConfig, name: brand.name, configDir: brand.configDir };
pkg.bin = { [brand.name]: "dist/bundle/cli.js" };
const updated = `${JSON.stringify(pkg, null, "\t")}\n`;

if (check) {
	if (updated !== original) {
		fail("brand.config.json and vendor/pi are out of sync: run scripts/apply-brand.sh and commit on brand");
	}
} else if (updated !== original) {
	fs.writeFileSync(targetPath, updated);
	console.log(`updated ${targetPath}`);
}
EOF
