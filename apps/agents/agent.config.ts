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
    ],
    settings: { defaultTools: ['+tool_search'] },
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
