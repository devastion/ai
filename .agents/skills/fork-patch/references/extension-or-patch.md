# Extension or fork patch?

Default to an extension (`.agents/skills/add-extension/SKILL.md`). Patch the fork only for what the extension API cannot
reach. Every patch is rebase cost on each sync.

| Need                                                       | Choice                                                                   | Example in this repo                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| Commands, tools, event handlers, UI, providers             | Extension                                                                | `/hello` (`packages/hello-world`)               |
| Where Pi resolves user directories                         | Fork patch                                                               | XDG resolvers (`xdg-dirs`)                      |
| CLI help text, `--version`, startup before extensions load | Fork patch                                                               | Resolved paths in `--help` (`xdg-dirs`)         |
| Product name, config dir, `bin`                            | Fork patch via `scripts/apply-brand.sh`                                  | `brand-config`; `brand-names` (Pi-Bolt's names) |
| Packaging and build                                        | Change `scripts/build-bin.sh` first; patch only if Pi itself must change | —                                               |

Before patching: check the extension API (`vendor/pi/packages/coding-agent/docs/extensions.md`), upstream issues, and
newer tags of Pi and Pi-Bolt; the fix may already exist.
