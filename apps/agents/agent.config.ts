import { defineConfig } from '@devastion/config';

export default defineConfig({
  scope: '@devastion',
  defaults: {
    extensions: [
      'plan-mode',
      'safety-gate',
      'tools',
      'todo',
      'question',
      'subagents',
      'notify',
      'resources',
      'npm:pi-web-access',
      '@ff-labs/pi-fff',
      'redact',
      'npm:context-mode',
      'tmux',
      'telemetry',
      'vim',
      'statusline',
      'banner',
      'ssh',
      'checkpoint',
      'answer',
      'btw',
      'review',
      'goal',
      'system-prompt',
      'session-name',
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
      theme: 'system',
      codemode: { inlineBudget: 3000 },
      warnings: { anthropicExtraUsage: false },
      showHardwareCursor: true,
      websocketConnectTimeoutMs: 15_000,
      retry: { provider: { maxRetries: 0 } },
      contextMode: { excludeTools: ['subagent'] },
    },
    keybindings: {
      'tui.select.up': ['up', 'ctrl+k'],
      'tui.select.down': ['down', 'ctrl+j'],
    },
    extensionSettings: {
      subagents: {
        models: {
          fast: 'anthropic/claude-haiku-5-5',
          strong: 'anthropic/claude-opus-5-5',
        },
      },
    },
  },
  agents: [
    {
      name: 'agent',
      configDir: '.agent',
    },
  ],
});
