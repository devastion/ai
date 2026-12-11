---
sidebarTitle: Config library
---

# @devastion/config

Typed configuration for this repo's agents and extensions. TypeScript source, no build step.

| Entry                         | Contents                                                                                        | Loads Pi |
| ----------------------------- | ----------------------------------------------------------------------------------------------- | -------- |
| `@devastion/config`           | `defineConfig`, the config types, `resolveAgents`, `deepMerge`, the `ExtensionConfigs` registry | no       |
| `@devastion/config/extension` | `defineExtensionConfig`: an extension's options from `extensions.json`, reloaded live           | yes      |

The library knows nothing about the agents: they are defined in `apps/agents/agent.config.ts`. Each first-party
extension adds its options type to `ExtensionConfigs` from its `src/config.ts`, so `defineConfig` rejects unknown
extension names and wrong option types. See `.agents/skills/add-extension/references/extension-config.md`.
