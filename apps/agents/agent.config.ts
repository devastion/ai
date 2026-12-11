import { defineConfig } from '@devastion/config';

export default defineConfig({
  scope: '@devastion',
  defaults: {
    extensions: [
      'hello-world',
      'safety-gate',
      'tools',
      'plan-mode',
      'todo',
      'question',
      'subagents',
      'notify',
      'resources',
      'npm:pi-web-access',
      '@ff-labs/pi-fff',
      'npm:context-mode',
      'tmux',
      'hammerspoon',
      'telemetry',
      'checkpoint',
      'answer',
      'btw',
      'review',
      'goal',
    ],
    settings: {
      defaultTools: ['+tool_search'],
      defaultProvider: 'anthropic',
      defaultModel: 'claude-opus-5-5',
      defaultThinkingLevel: 'medium',
      enabledModels: [
        'anthropic/claude-haiku-5-5',
        'anthropic/claude-opus-5-5',
        'anthropic/claude-sonnet-5-5',
      ],
      modelThinkingLevels: {
        'anthropic/claude-haiku-5-5': 'high',
        'anthropic/claude-opus-5-5': 'medium',
        'anthropic/claude-sonnet-5-5': 'medium',
      },
      theme: 'tokyonight-night',
      codemode: { inlineBudget: 3000 },
      warnings: { anthropicExtraUsage: false },
      showHardwareCursor: true,
      websocketConnectTimeoutMs: 15_000,
      retry: { provider: { maxRetries: 0 } },
    },
    extensionSettings: {
      'hello-world': { greeting: 'Hello' },
    },
  },
  agents: [
    {
      name: 'agent',
      configDir: '.agent',
    },
  ],
});
