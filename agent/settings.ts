import { packages, piBolt } from './config.ts';
import { enabledModels, modelThinkingLevels } from './models.ts';
import type { PiSettings } from './types/settings.ts';

export const settings: PiSettings = {
  $schema: 'https://pi.dev/schemas/settings.schema.json',
  defaultProvider: 'anthropic',
  defaultModel: 'claude-sonnet-5-5',
  transport: 'auto',
  sessionShareDestination: 'auto',
  steeringMode: 'one-at-a-time',
  followUpMode: 'one-at-a-time',
  compaction: {
    enabled: true,
    reserveTokens: 60_000,
    keepRecentTokens: 40_960,
  },
  branchSummary: {
    reserveTokens: 16_384,
    skipPrompt: true,
  },
  retry: {
    enabled: true,
    maxRetries: 3,
    baseDelayMs: 2000,
    maxAgentDelayMs: 60_000,
    provider: {
      maxRetryDelayMs: 60_000,
    },
  },
  hideThinkingBlock: false,
  quietStartup: 'header',
  defaultProjectTrust: 'ask',
  collapseChangelog: true,
  enableAnalytics: false,
  enableSkillCommands: true,
  terminal: {
    showImages: true,
    imageWidthCells: 60,
    clearOnShrink: false,
    showTerminalProgress: false,
  },
  images: {
    autoResize: true,
    blockImages: false,
  },
  defaultTools: ['read', 'bash', 'edit', 'write', 'grep', 'find', 'codemode'],
  enableInstallTelemetry: false,
  enabledModels,
  modelThinkingLevels,
  packages,
  piBolt,
  prompts: ['prompts'],
  remoteControl: { enabled: true, tunnel: 'off' },
  theme: 'tokyonight',
  doubleEscapeAction: 'tree',
  treeFilterMode: 'default',
  editorPaddingX: 0,
  outputPad: 1,
  autocompleteMaxVisible: 5,
  markdown: {
    codeBlockIndent: '  ',
    mermaid: 'final',
  },
  warnings: {
    anthropicExtraUsage: false,
  },
  notices: {
    cacheMisses: false,
    cacheWarming: false,
    compactionCosts: false,
    reasoningDrops: false,
  },
  codemode: {
    mode: 'on',
    inlineBudget: 3000,
  },
  cacheWarming: 'idle',
  tuiMode: 'fullscreen',
  fullscreenExitOutput: 'transcript',
  fullscreenScrollbar: 'auto',
  fullscreenCopyOnSelect: true,
  fullscreenWheelScrollLines: 'auto',
};
