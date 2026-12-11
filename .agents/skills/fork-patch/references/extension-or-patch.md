# Extension or fork patch?

Default to an extension (`.agents/skills/add-extension/SKILL.md`). Patch the fork only for what the extension API cannot
reach. Every patch is rebase cost on each sync.

| Need                                                       | Choice                                                                   | Example in this repo                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Commands, tools, event handlers, UI, providers             | Extension                                                                | `/hello` (`packages/hello-world`)                              |
| Where Pi resolves user directories                         | Fork patch                                                               | XDG resolvers (`xdg-dirs`)                                     |
| CLI help text, `--version`, startup before extensions load | Fork patch                                                               | Resolved paths in `--help` (`xdg-dirs`)                        |
| Product name, config dir, `bin`                            | Build output (`scripts/build-bin.sh` brands each agent's `package.json`) | `apps/agents/agent.config.ts`; `brand-names` (Pi-Bolt's names) |
| Settings Pi needs before extensions load                   | Fork patch                                                               | Bundled defaults layer (`bundled-defaults`)                    |
| Which project files need project trust                     | Fork patch                                                               | `extensions.json` (`project-extensions-trust`)                 |
| Extension options                                          | Extension: `defineExtensionConfig` (`extensions.json`)                   | `packages/hello-world/src/config.ts`                           |
| Packaging and build                                        | Change `scripts/build-bin.sh` first; patch only if Pi itself must change | —                                                              |

Before patching: check the extension API (`vendor/pi/packages/coding-agent/docs/extensions.md`), upstream issues, and
newer tags of Pi and Pi-Bolt; the fix may already exist.
