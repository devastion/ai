#!/usr/bin/env node
// Compiles the Spoon's init.ts to the init.js and init.d.ts that Hammerspoon 2 loads, both committed so the Spoon works
// straight from a clone.
// usage: node integrations/hammerspoon/scripts/build.ts [--check]
//        --check: fail when the committed output differs from a fresh build (part of `vp run check`)
import {
  existsSync,
  mkdtempSync,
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
const SPOON = join(PACKAGE, 'Pi.spoon2');
const OUTPUTS = ['init.js', 'init.d.ts'];
const HEADER = '// Generated from init.ts by scripts/build.ts: do not edit.\n';

runMain(() => {
  const { values } = parseArgs(USAGE, {
    options: { check: { type: 'boolean', default: false } },
  });
  const out = mkdtempSync(join(tmpdir(), 'pi-spoon-'));
  try {
    run(join(ROOT, 'node_modules/.bin/tsc'), [
      '-p',
      join(PACKAGE, 'tsconfig.json'),
      '--outDir',
      out,
    ]);
    const stale: Array<string> = [];
    for (const file of OUTPUTS) {
      const built = HEADER + readFileSync(join(out, file), 'utf8');
      const target = join(SPOON, file);
      if (values.check) {
        if (!existsSync(target) || readFileSync(target, 'utf8') !== built) {
          stale.push(relative(ROOT, target));
        }
      } else {
        writeFileSync(target, built);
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
