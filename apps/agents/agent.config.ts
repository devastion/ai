// The agents this repo builds: the only place their names, config directories, runtimes, extensions and default
// settings live. Read by apps/agents/scripts/resolve-config.ts (validation and merging) and scripts/build-bin.sh.
// Extensions: a bare name is the first-party package <scope>/<name>; "@scope/name" or "npm:<name>" is third-party.
// Every extension must be a dependency of @devastion/plugins. Docs: AGENTS.md ("Configuration"), docs/configuration.md.
import { defineConfig } from '@devastion/config';

export default defineConfig({
  scope: '@devastion',
  defaults: {
    runtime: 'pi-bolt',
    extensions: ['hello-world'],
    // Pi settings shipped with the binary, below the user's and the project's settings.json (model, provider, …).
    settings: {},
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
