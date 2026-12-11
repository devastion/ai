#!/usr/bin/env node
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  parseArgs,
  ROOT,
  run,
  runMain,
  ScriptError,
} from '../../../apps/agents/scripts/cli.ts';

const USAGE = 'usage: node integrations/hammerspoon/scripts/build.ts [--check]';
const PACKAGE = join(import.meta.dirname, '..');
const SPOON_SUFFIX = '.spoon2';
const HEADER = '// Generated from init.ts by scripts/build.ts: do not edit.\n';

function isOutput(file: string): boolean {
  return file.endsWith('.js') || file.endsWith('.d.ts');
}

runMain(() => {
  const { values } = parseArgs(USAGE, {
    options: { check: { type: 'boolean', default: false } },
  });
  const spoons = readdirSync(PACKAGE).filter((entry) =>
    entry.endsWith(SPOON_SUFFIX),
  );
  const out = mkdtempSync(join(tmpdir(), 'pi-spoon-'));
  try {
    run(join(ROOT, 'node_modules/.bin/tsc'), [
      '-p',
      join(PACKAGE, 'tsconfig.json'),
      '--outDir',
      out,
    ]);
    const stale: Array<string> = [];
    for (const spoon of spoons) {
      const built = join(out, spoon);
      for (const file of readdirSync(built).filter(isOutput)) {
        const content = HEADER + readFileSync(join(built, file), 'utf8');
        const target = join(PACKAGE, spoon, file);
        if (values.check) {
          if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
            stale.push(relative(ROOT, target));
          }
        } else {
          writeFileSync(target, content);
        }
      }
    }
    if (stale.length > 0) {
      throw new ScriptError(
        `stale: ${stale.join(', ')}; run node integrations/hammerspoon/scripts/build.ts`,
      );
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
