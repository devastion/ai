# AI workspace

`@devastion/ai` is a pnpm workspace containing Dimitar Banev's Pi setup and related AI development tools. The Pi application exports resources and configuration to `dist/agent/`, then links them into `~/.config/pi/agent`.

[Build the workspace locally or preview these docs →](./getting-started.md)

## Where to make changes

| To change                                 | Start here                                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Pi settings or keyboard shortcuts         | `apps/pi/config/settings.ts` or `apps/pi/config/keybindings.ts`                                                                         |
| Models, thinking levels and the router    | `apps/pi/config/models.ts`                                                                                                              |
| Global instructions and system prompt     | `apps/pi/instructions/`                                                                                                                 |
| Extensions shared across domains          | `apps/pi/extensions/`                                                                                                                   |
| Helpers shared by extensions              | `apps/pi/lib/`                                                                                                                          |
| Skills, prompts and agents for one domain | `domains/<name>/`                                                                                                                       |
| Resource registry and discovery           | `packages/resources/` (discovery and validation); `domains/registry.ts` (domain dependencies); `apps/pi/config/domains.ts` (enablement) |
| Skill evaluation CLI and engine           | `apps/evals/` and `packages/evals/`                                                                                                     |
| Session telemetry                         | `packages/telemetry/`                                                                                                                   |

Do not edit `dist/agent/` or the linked files in `~/.config/pi/agent`. They are generated or linked from the sources above.

## Resource dependencies

Check `requires` in `domains/registry.ts` and `apps/pi/config/domains.ts` before disabling a domain. For example, `testing` requires `code` and `git`, while `debugging` also includes `testing`.

## Documentation map

| Page                                      | Covers                                                      |
| ----------------------------------------- | ----------------------------------------------------------- |
| [Getting started](./getting-started.md)   | Building, linking and previewing the docs                   |
| [Repository](./repository.md)             | Workspace layout, tooling and checks                        |
| [Agent directory](./agent/index.md)       | How the Pi application is built and linked                  |
| [Configuration](./agent/configuration.md) | Settings, models, router, keybindings, MCP and instructions |
| [Packages](./agent/packages.md)           | Resource registry and formats                               |
| [Package catalog](./agent/catalog.md)     | What each domain bundle contains                            |
| [Extensions](./agent/extensions.md)       | Extensions, commands, tools and helpers                     |
| [Skill evaluations](./evals.md)           | The evaluation harness                                      |
| [Telemetry](./telemetry.md)               | Local run history and OpenTelemetry export                  |
| [Terminal screenshots](./screenshots.md)  | Screenshot gallery and regeneration                         |
