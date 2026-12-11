#!/usr/bin/env node
// Moves the workspace to another Pi release: sets the @earendil-works/pi-coding-agent catalog entry in
// pnpm-workspace.yaml, the exact peer dependency in every packages/*/package.json that has one, and the `typebox`
// version (that release's own, from the npm registry) in the catalog and every `typebox` peer dependency. It drops the
// old release's patchedDependencies entry but keeps its patch file, which the sync-upstream skill re-applies to the new
// release; then runs `vp install`. Idempotent.
// Usage: scripts/bump-pi-version.ts <version>     e.g. 1.9.1
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isJsonObject,
  jsonText,
  parseArgs,
  parseJson,
  readJsonObject,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../apps/agents/scripts/cli.ts';

const USAGE = 'usage: scripts/bump-pi-version.ts <version>';
const EXACT = /^\d+\.\d+\.\d+$/;
const PI = '@earendil-works/pi-coding-agent';
const REGISTRY = 'https://registry.npmjs.org';

/** The exact typebox version a Pi release depends on, from its registry metadata. */
async function piTypebox(version: string): Promise<string> {
  const url = `${REGISTRY}/${PI}/${version}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new ScriptError(`${url}: ${response.status} ${response.statusText}`);
  }
  const manifest = parseJson(await response.text());
  const deps = isJsonObject(manifest) ? manifest.dependencies : undefined;
  const typebox = isJsonObject(deps) ? deps.typebox : undefined;
  if (typeof typebox !== 'string' || !EXACT.test(typebox)) {
    throw new ScriptError(`${url}: no exact typebox version`);
  }
  return typebox;
}

/** Replaces the one line starting with `prefix` by `line`; reports whether it changed. */
function setLine(lines: Array<string>, prefix: string, line: string): boolean {
  const at = lines.findIndex((candidate) => candidate.startsWith(prefix));
  if (at === -1) {
    throw new ScriptError(
      `pnpm-workspace.yaml: no line starting with ${prefix.trim()}`,
    );
  }
  if (lines[at] === line) {
    return false;
  }
  lines[at] = line;
  return true;
}

runMain(async () => {
  const { positionals } = parseArgs(USAGE, { allowPositionals: true });
  const [version] = positionals;
  if (version === undefined || positionals.length > 1) {
    throw new ScriptError(USAGE, 2);
  }
  if (!EXACT.test(version)) {
    throw new ScriptError(
      `expected an exact version like 1.9.1, got ${version}`,
      2,
    );
  }

  const typebox = await piTypebox(version);
  const pins: Array<[string, string]> = [
    [PI, version],
    ['typebox', typebox],
  ];

  const packages = join(ROOT, 'packages');
  for (const dir of readdirSync(packages).toSorted()) {
    const file = join(packages, dir, 'package.json');
    if (!existsSync(file)) {
      continue;
    }
    const pkg = readJsonObject(file);
    const peers = pkg.peerDependencies;
    if (!isJsonObject(peers)) {
      continue;
    }
    let changed = false;
    for (const [name, pin] of pins) {
      if (peers[name] === undefined || peers[name] === pin) {
        continue;
      }
      peers[name] = pin;
      changed = true;
      process.stdout.write(`${file}: ${name} ${pin}\n`);
    }
    if (changed) {
      writeFileSync(file, jsonText(pkg));
    }
  }

  const workspace = join(ROOT, 'pnpm-workspace.yaml');
  const lines = readFileSync(workspace, 'utf8').split('\n');
  let changed = false;
  if (setLine(lines, `  '${PI}': `, `  '${PI}': ${version}`)) {
    changed = true;
    process.stdout.write(`${workspace}: catalog ${PI} ${version}\n`);
  }
  if (setLine(lines, '  typebox: ', `  typebox: ${typebox}`)) {
    changed = true;
    process.stdout.write(`${workspace}: catalog typebox ${typebox}\n`);
  }
  // A patch applies to one release only: the old entry would fail the install.
  const stale = lines.findIndex(
    (line) =>
      line.startsWith(`  '${PI}@`) && !line.startsWith(`  '${PI}@${version}'`),
  );
  if (stale !== -1) {
    process.stdout.write(`${workspace}: dropped ${lines[stale]?.trim()}\n`);
    lines.splice(stale, 1);
    changed = true;
    const header = lines.indexOf('patchedDependencies:');
    if (header !== -1 && !lines[header + 1]?.startsWith('  ')) {
      lines.splice(header, 1);
    }
  }
  if (changed) {
    writeFileSync(workspace, lines.join('\n'));
  }
  run('vp', ['install']);
});
