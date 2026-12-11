#!/usr/bin/env bash
# Sets the exact @earendil-works/pi-coding-agent peer dependency version in every packages/*/package.json that has one,
# then runs `vp install`. The link: dev dependencies follow the fork and are not touched. Idempotent.
# Usage: scripts/bump-pi-version.sh <version>     e.g. 1.9.0
set -euo pipefail

usage() { echo "usage: scripts/bump-pi-version.sh <version>" >&2; }
case "${1:-}" in
-h | --help) usage; exit 0 ;;
"") usage; exit 2 ;;
esac
[[ $# -eq 1 ]] || { usage; exit 2; }
VERSION="$1"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "error: expected an exact version like 1.9.0, got $VERSION" >&2; exit 2; }

ROOT="$(git rev-parse --show-toplevel)"
node - "$VERSION" "$ROOT"/packages/*/package.json <<'NODE'
const fs = require("node:fs");
const [version, ...files] = process.argv.slice(2);
const name = "@earendil-works/pi-coding-agent";
for (const file of files) {
	const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
	if (!pkg.peerDependencies?.[name] || pkg.peerDependencies[name] === version) continue;
	pkg.peerDependencies[name] = version;
	fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
	console.log(`${file}: ${name} ${version}`);
}
NODE
(cd "$ROOT" && vp install)
