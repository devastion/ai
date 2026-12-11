#!/usr/bin/env node
// Sets the exact @earendil-works/pi-coding-agent peer dependency version in every packages/*/package.json that has one,
// and the `typebox` version (the fork's own, from vendor/pi/packages/coding-agent/package.json) in the pnpm-workspace.yaml
// catalog and every `typebox` peer dependency, then runs `vp install`. The link: dev dependencies follow the fork and are
// not touched. Idempotent.
// Usage: scripts/bump-pi-version.ts <version>     e.g. 1.9.0
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isJsonObject,
  jsonText,
  parseArgs,
  readJsonObject,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../apps/agents/scripts/cli.ts';

const USAGE = 'usage: scripts/bump-pi-version.ts <version>';
const EXACT = /^\d+\.\d+\.\d+$/;

runMain(() => {
  const { positionals } = parseArgs(USAGE, { allowPositionals: true });
  const [version] = positionals;
  if (version === undefined || positionals.length > 1) {
    throw new ScriptError(USAGE, 2);
  }
  if (!EXACT.test(version)) {
    throw new ScriptError(
      `expected an exact version like 1.9.0, got ${version}`,
      2,
    );
  }

  const forkPackage = join(
    ROOT,
    'vendor/pi/packages/coding-agent/package.json',
  );
  const forkDeps = readJsonObject(forkPackage).dependencies;
  const typebox = isJsonObject(forkDeps) ? forkDeps.typebox : undefined;
  if (typeof typebox !== 'string' || !EXACT.test(typebox)) {
    throw new ScriptError(`${forkPackage}: no exact typebox version`);
  }
  const pins: Array<[string, string]> = [
    ['@earendil-works/pi-coding-agent', version],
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
  const at = lines.findIndex((line) => line.startsWith('  typebox: '));
  if (at === -1) {
    throw new ScriptError(`${workspace}: no typebox catalog entry`);
  }
  if (lines[at] !== `  typebox: ${typebox}`) {
    lines[at] = `  typebox: ${typebox}`;
    writeFileSync(workspace, lines.join('\n'));
    process.stdout.write(`${workspace}: catalog typebox ${typebox}\n`);
  }
  run('vp', ['install']);
});
