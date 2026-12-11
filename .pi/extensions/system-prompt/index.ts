import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import {
  DEFAULT_CONFIG,
  PI_PACKAGE,
  buildRules,
  extractRules,
  parseConfig,
  parseVersion,
  repoPiSection,
} from './prompt.ts';
import type { Config } from './prompt.ts';

const NAME = 'system-prompt';

function readConfig(ctx: ExtensionContext): Config {
  const file = join(
    ctx.cwd,
    CONFIG_DIR_NAME,
    'extensions',
    NAME,
    'config.json',
  );
  const text = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  const { config, error } = parseConfig(text);
  if (error) {
    ctx.ui.notify(`${file}: ${error}; using defaults`, 'warning');
  }
  return config;
}

function readPiVersion(packageDir: string): string | undefined {
  const file = join(packageDir, 'package.json');
  if (!existsSync(file)) {
    return undefined;
  }
  return parseVersion(readFileSync(file, 'utf8'));
}

export default function systemPrompt(pi: ExtensionAPI): void {
  let config = DEFAULT_CONFIG;

  pi.on('session_start', (_event, ctx) => {
    config = readConfig(ctx);
  });

  pi.on('before_agent_start', (event, ctx) => {
    const options = event.systemPromptOptions;
    const rules = extractRules(event.systemPrompt);
    if (rules) {
      options.sections.rules = buildRules(rules, options.selectedTools, config);
    }
    if (config.repoPi) {
      const packageDir = join(ctx.cwd, PI_PACKAGE);
      options.sections.repo_pi = repoPiSection(
        packageDir,
        readPiVersion(packageDir),
      );
    }
    return undefined;
  });
}
