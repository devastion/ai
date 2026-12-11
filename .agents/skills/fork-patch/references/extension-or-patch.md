# Extension or fork patch?

Default to an extension (`.agents/skills/add-extension/SKILL.md`). Patch Pi only for what the extension API cannot reach.
Every patch is rework on each sync.

| Need                                                       | Choice                                                                   | Example in this repo                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------- |
| Commands, tools, event handlers, UI, providers             | Extension                                                                | `/plan` (`packages/plan-mode`)                 |
| Where Pi resolves user directories                         | Fork patch                                                               | XDG resolvers (`xdg-dirs`)                     |
| CLI help text, `--version`, startup before extensions load | Fork patch                                                               | Resolved paths in `--help` (`xdg-dirs`)        |
| Product name, config dir, `bin`                            | Build output (`scripts/build-bin.ts` brands each agent's `package.json`) | `apps/agents/agent.config.ts`                  |
| Settings Pi needs before extensions load                   | Fork patch                                                               | Bundled defaults layer (`bundled-defaults`)    |
| Which project files need project trust                     | Fork patch                                                               | `extensions.json` (`project-extensions-trust`) |
| Extension options                                          | Extension: `defineExtensionConfig` (`extensions.json`)                   | `packages/plan-mode/src/config.ts`             |
| Packaging and build                                        | Change `scripts/build-bin.ts` first; patch only if Pi itself must change | —                                              |

Before patching: check the extension API (`node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`), upstream
issues, and newer Pi releases; the fix may already exist.
