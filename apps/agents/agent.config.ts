// The agents this repo builds: the only place their names, config directories, runtimes, extensions and default
// settings live. Read by apps/agents/scripts/resolve-config.ts (validation and merging) and scripts/build-bin.ts.
// Extensions: a bare name is the first-party package <scope>/<name>; "@scope/name" or "npm:<name>" is third-party.
// Every extension must be a dependency of @devastion/plugins. Fields: packages/config/src/types.ts; extension options:
// docs/configuration.md.
import { defineConfig } from '@devastion/config';

export default defineConfig({
  scope: '@devastion',
  defaults: {
    runtime: 'pi-bolt',
    extensions: [
      'hello-world',
      'safety-gate',
      'tools',
      'plan-mode',
      'todo',
      'question',
      'subagents',
      'notify',
    ],
    // Pi settings shipped with the binary, below the user's and the project's settings.json (model, provider, …).
    // tool_search loads the tools of MCP servers with `"exposure": "deferred"` (docs/configuration.md, Web access).
    settings: { defaultTools: ['+tool_search'] },
    // Each extension's options, shipped as the binary's extensions.json defaults.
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
