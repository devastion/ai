import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

import { isTier } from './types.ts';
import type { Tier } from './types.ts';

export type PresetConfig = {
  readonly shortcut: string;
  /** Frontmatter `model:` short names that stand for a tier. */
  readonly agentTierAliases: Readonly<Record<string, Tier>>;
};

export function defaultConfig(): PresetConfig {
  return {
    shortcut: 'ctrl+shift+u',
    agentTierAliases: { opus: 'strong', sonnet: 'mid', haiku: 'cheap' },
  };
}

export function configPath(): string {
  return agentConfigPath('preset.json');
}

function readAliases(raw: unknown, warnings: string[]): PresetConfig['agentTierAliases'] {
  if (raw === undefined) {
    return defaultConfig().agentTierAliases;
  }
  if (!isRecord(raw)) {
    warnings.push('preset: agentTierAliases must be an object; using defaults');
    return defaultConfig().agentTierAliases;
  }
  const out: Record<string, Tier> = {};
  for (const [alias, tier] of Object.entries(raw)) {
    if (isTier(tier)) {
      out[alias] = tier;
    } else {
      warnings.push(`preset: agentTierAliases.${alias} must be strong, mid or cheap; ignored`);
    }
  }
  return out;
}

export const loadConfig = createConfigLoader<PresetConfig>({
  name: 'preset',
  defaultPath: configPath,
  defaults: defaultConfig,
  parse: (value, path) => {
    if (!isRecord(value)) {
      return {
        config: defaultConfig(),
        warnings: [`preset: ${path} must be an object; using defaults`],
      };
    }
    const warnings: string[] = [];
    let { shortcut } = defaultConfig();
    if (value['shortcut'] !== undefined) {
      if (typeof value['shortcut'] === 'string' && value['shortcut'] !== '') {
        ({ shortcut } = value);
      } else {
        warnings.push('preset: shortcut must be a non-empty string; using the default');
      }
    }
    return {
      config: { shortcut, agentTierAliases: readAliases(value['agentTierAliases'], warnings) },
      warnings,
    };
  },
});
