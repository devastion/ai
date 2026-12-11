#!/usr/bin/env bash
# Sets the exact @earendil-works/pi-coding-agent peer dependency version in every packages/*/package.json that has one,
# and the `typebox` version (the fork's own, from vendor/pi/packages/coding-agent/package.json) in the pnpm-workspace.yaml
# catalog and every `typebox` peer dependency, then runs `vp install`. The link: dev dependencies follow the fork and are
# not touched. Idempotent.
# Usage: scripts/bump-pi-version.sh <version>     e.g. 1.9.0
set -euo pipefail

usage() { echo "usage: scripts/bump-pi-version.sh <version>" >&2; }
case "${1:-}" in
  -h | --help)
    usage
    exit 0
    ;;
  "")
    usage
    exit 2
    ;;
esac
[[ $# -eq 1 ]] || {
  usage
  exit 2
}
VERSION="$1"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || {
  echo "error: expected an exact version like 1.9.0, got $VERSION" >&2
  exit 2
}

ROOT="$(git rev-parse --show-toplevel)"
node - "$VERSION" "$ROOT/vendor/pi/packages/coding-agent/package.json" "$ROOT/pnpm-workspace.yaml" "$ROOT"/packages/*/package.json << 'NODE'
const fs = require("node:fs");
const [version, forkPackage, workspace, ...files] = process.argv.slice(2);
const typebox = JSON.parse(fs.readFileSync(forkPackage, "utf8")).dependencies?.typebox;
if (!/^\d+\.\d+\.\d+$/.test(typebox ?? "")) throw new Error(`${forkPackage}: no exact typebox version`);
const pins = { "@earendil-works/pi-coding-agent": version, typebox };
for (const file of files) {
	const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
	let changed = false;
	for (const [name, pin] of Object.entries(pins)) {
		if (!pkg.peerDependencies?.[name] || pkg.peerDependencies[name] === pin) continue;
		pkg.peerDependencies[name] = pin;
		changed = true;
		console.log(`${file}: ${name} ${pin}`);
	}
	if (changed) fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}
const yaml = fs.readFileSync(workspace, "utf8");
const lines = yaml.split("\n");
const at = lines.findIndex((line) => /^  typebox: /.test(line));
if (at === -1) throw new Error(`${workspace}: no typebox catalog entry`);
if (lines[at] !== `  typebox: ${typebox}`) {
	lines[at] = `  typebox: ${typebox}`;
	fs.writeFileSync(workspace, lines.join("\n"));
	console.log(`${workspace}: catalog typebox ${typebox}`);
}
NODE
(cd "$ROOT" && vp install)
