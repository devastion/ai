import type { SettingsManager } from '@earendil-works/pi-coding-agent';

import { models } from './models.ts';

type PiSettings = ReturnType<SettingsManager['getSettings']>;

const settings: PiSettings = {
  quietStartup: 'header',
  defaultProvider: 'router',
  defaultModel: 'auto',
  theme: 'system',
  enabledModels: [
    'router/auto',
    'router/review',
    'claude-fable-5-2',
    'claude-haiku-5-5',
    'claude-sonnet-5-5',
    'claude-opus-5-5',
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.1-terra',
    'gpt-6-luna',
  ],
  modelThinkingLevels: Object.fromEntries(
    models.map(({ provider, model, reasoning }) => [
      `${provider}/${model}`,
      reasoning,
    ]),
  ),
  showHardwareCursor: true,
  extensions: ['extensions/*'],
  prompts: ['prompts/*'],
  skills: ['skills/*'],
  warnings: {
    anthropicExtraUsage: false,
  },
  npmCommand: ['pnpm', '--ignore-scripts'],
};

export default settings;
