#!/usr/bin/env node
// Refreshes the vendored types/hammerspoon.d.ts from the installed Hammerspoon 2, so type checks match that release
// on any machine. Run after updating Hammerspoon 2, then rebuild the Spoon.
// usage: node integrations/hammerspoon/scripts/update-types.ts [--app <path to Hammerspoon 2.app>]
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  output,
  parseArgs,
  runMain,
  ScriptError,
} from '../../../apps/agents/scripts/cli.ts';

const USAGE =
  'usage: node integrations/hammerspoon/scripts/update-types.ts [--app <path to Hammerspoon 2.app>]';
const BUNDLE_ID = 'net.tenshu.Hammerspoon-2';
const DECLARATIONS = 'Contents/Resources/hammerspoon.d.ts';
const TARGET = join(import.meta.dirname, '../types/hammerspoon.d.ts');

runMain(() => {
  const { values } = parseArgs(USAGE, {
    options: { app: { type: 'string' } },
  });
  // Spotlight finds the app wherever it is installed (/Applications or a user's Applications folder).
  const app =
    values.app ??
    output('mdfind', [`kMDItemCFBundleIdentifier == '${BUNDLE_ID}'`]).split(
      '\n',
    )[0];
  if (!app) {
    throw new ScriptError(
      `Hammerspoon 2 (${BUNDLE_ID}) not found; pass --app <path>`,
    );
  }
  const source = join(app, DECLARATIONS);
  if (!existsSync(source)) {
    throw new ScriptError(`no ${DECLARATIONS} in ${app}`);
  }
  copyFileSync(source, TARGET);
  console.error(`copied ${source}`);
});
